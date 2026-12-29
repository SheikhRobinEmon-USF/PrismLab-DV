import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { DuckDBInstance, type DuckDBConnection } from "@duckdb/node-api";
import type { Dataset, Filter } from "../src/contracts";
import {
  buildTree, compileDecomposition, decompositionRows, defaultPeriods, flatten, reconcile, seedDecomposition, shareOfChange,
  validateDecomposition, type DecompositionNode, type DecompositionSpec, type Leaf, type Segment, type Totals,
} from "../src/decomposition";
import { defaultQuery } from "../src/query";

// Synthetic fixture. Baseline is January–February 2024 and current is March–April 2024.
// It includes a missing region, a literal "Unknown" region, a segment that disappears (West),
// one that appears (East), refunds, zeros, an invalid amount, rows outside both periods and an invalid date.
const rows: [string, string | null, string | null, string | null, string | null][] = [
  ["2024-01-05", "North", "Online", "100", "1.1"], ["2024-02-10", "North", "Store", "50", "0.2"],
  ["2024-03-03", "North", "Online", "100", "1.1"], ["2024-04-09", "North", "Store", "50", "0.2"],
  ["2024-01-07", "South", "Online", "80", "0.1"], ["2024-02-11", "South", "Store", "0", "0.3"],
  ["2024-03-15", "South", "Online", "140", "0.7"], ["2024-04-20", "South", "Store", "-20", "0.1"],
  ["2024-01-20", "West", "Store", "60", "0.3"], ["2024-02-25", "West", "Online", "40", "0.6"],
  ["2024-03-21", "East", "Online", "75", "0.4"], ["2024-04-02", "East", null, "25", "0.9"],
  ["2024-01-30", null, "Online", "10", "0.1"], ["2024-04-30", null, "Store", "n/a", "0.2"],
  ["2024-03-08", "Unknown", "Store", "5", "0.3"],
  ["2024-05-01", "North", "Online", "999", "9.9"], ["not a date", "North", "Online", "999", "9.9"],
];
const dataset: Dataset = {
  id: "fixture", name: "Decomposition fixture", digest: "1".repeat(64), format: "CSV", rowCount: rows.length, size: 1,
  source: "Synthetic", license: "CC0", columns: [
    { name: "month", type: "date" }, { name: "region", type: "text" }, { name: "channel", type: "text" },
    { name: "sales", type: "number" }, { name: "units", type: "number" },
  ],
};
const periods = { period: "month", baseline: { start: "2024-01-01", end: "2024-02-29" }, current: { start: "2024-03-01", end: "2024-04-30" } };
const spec = (patch: Partial<DecompositionSpec>): DecompositionSpec =>
  ({ aggregate: "sum", measure: "sales", dimensions: ["region"], ...periods, ...patch });
const equals = (field: string, value: string): Filter => ({ field, kind: "equals", value });

let connection: DuckDBConnection;
before(async () => {
  connection = await (await DuckDBInstance.create(":memory:")).connect();
  await connection.run("SET TimeZone='UTC'; CREATE TABLE records(month VARCHAR, region VARCHAR, channel VARCHAR, sales VARCHAR, units VARCHAR)");
  for (const row of rows) {
    const prepared = await connection.prepare("INSERT INTO records VALUES (?, ?, ?, ?, ?)");
    row.forEach((value, index) => value === null ? prepared.bindNull(index + 1) : prepared.bindVarchar(index + 1, value));
    await prepared.run();
  }
});
after(() => connection.closeSync());

async function run(sql: string, params: string[]) {
  const prepared = await connection.prepare(sql);
  params.forEach((value, index) => prepared.bindVarchar(index + 1, value));
  return (await prepared.runAndReadAll()).getRowObjects();
}
const totals = (row: Record<string, unknown>): Totals => ({
  baseline: Number(row.baseline), current: Number(row.current), baselineRows: Number(row.baseline_rows),
  currentRows: Number(row.current_rows), baselineContributing: Number(row.baseline_contributing),
  currentContributing: Number(row.current_contributing),
});
async function decompose(input: DecompositionSpec, filters: Filter[] = [], timezone = "UTC") {
  const compiled = compileDecomposition(dataset, input, filters, timezone);
  const leaves: Leaf[] = (await run(compiled.leaves.sql, compiled.leaves.params)).map(row => ({
    ...totals(row), path: input.dimensions.map((_, index) => row["d" + index] == null ? null : String(row["d" + index]) as Segment),
  }));
  const total = totals((await run(compiled.total.sql, compiled.total.params))[0]);
  const tree = buildTree(leaves, input.dimensions.length);
  return { tree, total, check: reconcile(tree, total) };
}
const find = (tree: DecompositionNode, ...path: Segment[]) =>
  flatten(tree).find(node => JSON.stringify(node.path) === JSON.stringify(path))!;

const fixtures: [string, DecompositionSpec, Filter[]][] = [
  ["sum by region", spec({}), []],
  ["sum by region and channel", spec({ dimensions: ["region", "channel"] }), []],
  ["record count by region", spec({ aggregate: "count", measure: "" }), []],
  ["count of present sales by channel and region", spec({ aggregate: "count", dimensions: ["channel", "region"] }), []],
  ["sum with a shared channel filter", spec({}), [equals("channel", "Online")]],
  ["zero net change", spec({}), [equals("region", "North")]],
  ["negative change from a disappearing segment", spec({ dimensions: ["region", "channel"] }), [equals("region", "West")]],
  ["range filter with refunds", spec({ dimensions: ["region", "channel"] }), [equals("channel", "Store"), { field: "sales", kind: "range", value: "-100", end: "100" }]],
  ["no matching rows", spec({}), [equals("region", "Nowhere")]],
  ["decimal sums by channel and region", spec({ measure: "units", dimensions: ["channel", "region"] }), []],
];

for (const [name, input, filters] of fixtures) {
  test("reconciles: " + name, async () => {
    const { tree, total, check } = await decompose(input, filters);
    assert.ok(check.reconciled, `discrepancy ${check.discrepancy} over tolerance ${check.tolerance}`);
    for (const node of flatten(tree)) {
      if (node.children.length) {
        assert.ok(Math.abs(node.children.reduce((sum, child) => sum + child.change, 0) - node.change) <= check.tolerance);
        assert.equal(node.children.reduce((sum, child) => sum + child.baselineRows + child.currentRows, 0), node.baselineRows + node.currentRows);
        const changes = node.children.map(child => Math.abs(child.change));
        assert.deepEqual(changes, [...changes].sort((a, b) => b - a), "children are ranked by absolute change");
      }
    }
    assert.ok(Math.abs(tree.change - (total.current - total.baseline)) <= check.tolerance);
  });

  test("source filters reproduce every node: " + name, async () => {
    const { tree, check } = await decompose(input, filters);
    for (const node of flatten(tree)) {
      const compiled = compileDecomposition(dataset, input, filters, "UTC", node.path);
      const reproduced = totals((await run(compiled.total.sql, compiled.total.params))[0]);
      assert.ok(Math.abs(reproduced.baseline - node.baseline) <= check.tolerance, node.id);
      assert.ok(Math.abs(reproduced.current - node.current) <= check.tolerance, node.id);
      assert.equal(reproduced.baselineRows, node.baselineRows, node.id);
      assert.equal(reproduced.currentRows, node.currentRows, node.id);
      const records = await run(compiled.records.sql, compiled.records.params);
      assert.equal(records.length, Math.min(100, node.baselineRows + node.currentRows), node.id);
    }
  });
}

test("hand-checked sums, missing segments, zeros and negatives", async () => {
  const { tree } = await decompose(spec({}));
  assert.deepEqual([tree.baseline, tree.current, tree.change], [340, 375, 35]);
  assert.deepEqual(tree.children.map(node => [node.label, node.change]),
    [["East", 100], ["West", -100], ["South", 40], ["Unknown (missing)", -10], ["Unknown", 5], ["North", 0]]);
  // The missing region (null) and the literal "Unknown" region stay separate segments, missing last among ties.
  assert.equal(find(tree, null).change, -10);
  assert.equal(find(tree, "Unknown").change, 5);
  // An invalid amount adds nothing to the sum but is still a matching row.
  assert.deepEqual([find(tree, null).currentRows, find(tree, null).currentContributing], [1, 0]);
  assert.deepEqual([tree.baselineRows, tree.currentRows], [7, 8]);
  assert.equal(shareOfChange(find(tree, "East"), tree), 100 / 35);
});

test("counts, a zero net change and an empty selection", async () => {
  const records = await decompose(spec({ aggregate: "count", measure: "" }));
  assert.deepEqual([records.tree.baseline, records.tree.current], [7, 8]);
  const present = await decompose(spec({ aggregate: "count", measure: "sales" }));
  assert.deepEqual([present.tree.baseline, present.tree.current], [7, 7]);
  const flat = await decompose(spec({}), [equals("region", "North")]);
  assert.equal(flat.tree.change, 0);
  assert.equal(shareOfChange(flat.tree, flat.tree), null);
  const empty = await decompose(spec({}), [equals("region", "Nowhere")]);
  assert.deepEqual([empty.tree.children.length, empty.tree.baseline, empty.total.current], [0, 0, 0]);
  assert.ok(empty.check.reconciled);
});

test("periods use inclusive calendar days in the analysis timezone", async () => {
  // 2024-03-01 in Los Angeles starts at 08:00 UTC, so a value stamped 2024-03-01T03:00Z is still February there.
  const north = [equals("region", "North")];
  const before = { utc: await decompose(spec({}), north, "UTC"), pacific: await decompose(spec({}), north, "America/Los_Angeles") };
  await connection.run("INSERT INTO records VALUES ('2024-03-01T03:00:00Z', 'North', 'Online', '7', '0')");
  try {
    const utc = await decompose(spec({}), north, "UTC");
    const pacific = await decompose(spec({}), north, "America/Los_Angeles");
    assert.deepEqual([utc.tree.baseline - before.utc.tree.baseline, utc.tree.current - before.utc.tree.current], [0, 7]);
    assert.deepEqual([pacific.tree.baseline - before.pacific.tree.baseline, pacific.tree.current - before.pacific.tree.current], [7, 0]);
  } finally {
    await connection.run("DELETE FROM records WHERE month = '2024-03-01T03:00:00Z'");
  }
});

test("only additive, non-overlapping and distinct settings can run", () => {
  assert.equal(validateDecomposition(dataset, spec({})), null);
  assert.match(validateDecomposition(dataset, spec({ measure: "region" }))!, /numeric measure/);
  assert.match(validateDecomposition(dataset, { ...spec({}), aggregate: "average" as never })!, /Complete/);
  assert.match(validateDecomposition(dataset, spec({ current: { start: "2024-02-15", end: "2024-04-30" } }))!, /overlap/);
  assert.match(validateDecomposition(dataset, spec({ baseline: { start: "2024-02-30", end: "2024-02-01" } }))!, /valid calendar dates/);
  assert.match(validateDecomposition(dataset, spec({ baseline: { start: "2024-02-20", end: "2024-02-01" } }))!, /start on or before/);
  assert.match(validateDecomposition(dataset, spec({ dimensions: ["region", "region"] }))!, /different dimensions/);
  assert.match(validateDecomposition(dataset, spec({ dimensions: ["month"] }))!, /period field/);
  assert.match(validateDecomposition(dataset, spec({ dimensions: ["region", "channel", "sales"] }))!, /Complete/);
  assert.match(validateDecomposition(dataset, spec({ period: "region" }))!, /date field/);
  assert.throws(() => compileDecomposition(dataset, spec({}), [], "Not/AZone"), /timezone/);
  assert.throws(() => compileDecomposition(dataset, spec({}), [], "UTC", ["North", "Online"]), /deeper/);
});

test("defaults, seeding and export rows", async () => {
  assert.deepEqual(defaultPeriods("2024-01-01", "2024-12-01"),
    { baseline: { start: "2024-01-01", end: "2024-06-16" }, current: { start: "2024-06-17", end: "2024-12-01" } });
  const seeded = seedDecomposition(dataset, defaultQuery(dataset));
  assert.deepEqual(seeded, { aggregate: "sum", measure: "sales", period: "month", dimensions: ["region"] });
  assert.equal(seedDecomposition(dataset, { ...defaultQuery(dataset), aggregate: "average" })?.aggregate, "sum");
  const { tree } = await decompose(spec({ dimensions: ["region", "channel"] }));
  const exported = decompositionRows(tree, spec({ dimensions: ["region", "channel"] }));
  assert.deepEqual(exported[0].slice(0, 6), ["Level", "region", "channel", "Baseline", "Current", "Change"]);
  assert.deepEqual(exported[1].slice(0, 6), [0, "", "", 340, 375, 35]);
  assert.equal(exported.length, 1 + flatten(tree).length);
  assert.throws(() => buildTree([{ ...tree, path: ["North"] }, { ...tree, path: ["North"] }] as Leaf[], 1), /Duplicate segment/);
});
