import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { DuckDBInstance, type DuckDBConnection } from "@duckdb/node-api";
import type { Dataset, Filter } from "../src/contracts";
import {
  analyze, compileNormalization, finding, normalizationRows, overall, ratioWarnings, readStats, reconcile, relativeSpread,
  repeatsWithinGroups, seedNormalization, validateNormalization, type GroupStats, type NormalizationSpec, type Status,
} from "../src/normalization";
import { defaultQuery } from "../src/query";

// Synthetic normalization fixtures. Columns: group, activity (numerator), eligible (summed denominator),
// population (one value per group, repeated on each row) and a flag used to test shared filters.
type Raw = [group: string | null, activity: string | null, eligible: string | null, population: string | null, flag?: string];
type Fixture = { name: string; rows: Raw[]; spec?: Partial<NormalizationSpec>; filters?: Filter[] };
const sum = { field: "eligible", mode: "sum" } as const;
const constant = { field: "population", mode: "constant" } as const;
const manyGroups: Raw[] = Array.from({ length: 30 }, (_, index) => [`G${String(index).padStart(2, "0")}`, String(1000 - index * 7), String(10 + (index * 13) % 17), "1"]);

const fixtures: Fixture[] = [
  { name: "absolute and normalized leaders differ", spec: { scale: 1000 }, rows: [
    ["Region A", "700", "60000", "1"], ["Region A", "500", "40000", "1"], ["Region B", "600", "30000", "1"], ["Region C", "450", "10000", "1"]] },
  { name: "zero denominator", rows: [["A", "10", "0", "1"], ["A", "5", "0", "1"], ["B", "8", "4", "1"]] },
  { name: "missing denominator", rows: [["A", "10", "5", "1"], ["A", "5", null, "1"], ["B", "8", "4", "1"]] },
  { name: "invalid denominator text", rows: [["A", "10", "n/a", "1"], ["B", "8", "4", "1"], ["B", "1", "", "1"]] },
  { name: "negative denominator", rows: [["A", "10", "-5", "1"], ["A", "4", "9", "1"], ["B", "8", "4", "1"]] },
  { name: "missing numerator", rows: [["A", null, "5", "1"], ["A", "6", "5", "1"], ["B", "bad", "4", "1"], ["C", "3", "3", "1"]] },
  { name: "repeated population per group", spec: { denominators: [constant, { field: "population", mode: "sum" }], scale: 100 }, rows: [
    ["North", "30", "1", "200"], ["North", "30", "1", "200"], ["North", "30", "1", "200"], ["South", "50", "1", "400"]] },
  { name: "conflicting population", spec: { denominators: [constant] }, rows: [
    ["North", "30", "1", "200"], ["North", "30", "1", "250"], ["South", "50", "1", "400"], ["South", "10", "1", "400"]] },
  { name: "missing and literal unknown groups", rows: [[null, "10", "2", "1"], ["Unknown", "9", "3", "1"], ["West", "12", "6", "1"]] },
  { name: "blank group", rows: [["", "4", "2", "1"], ["East", "4", "1", "1"]] },
  { name: "ties break by label", rows: [["Beta", "10", "5", "1"], ["Alpha", "10", "5", "1"], ["Gamma", "20", "10", "1"]] },
  { name: "single group", rows: [["Only", "42", "7", "1"]] },
  { name: "filter matches nothing", filters: [{ field: "flag", kind: "equals", value: "none" }], rows: [["A", "1", "1", "1", "keep"]] },
  { name: "shared filter keeps a subset", filters: [{ field: "flag", kind: "equals", value: "keep" }], rows: [
    ["A", "100", "10", "1", "keep"], ["A", "900", "1", "1", "drop"], ["B", "60", "3", "1", "keep"], ["C", "5", "0", "1", "drop"]] },
  { name: "rate per 100", spec: { scale: 100 }, rows: [["A", "3", "40", "1"], ["B", "7", "200", "1"], ["C", "1", "8", "1"]] },
  { name: "rate per 100,000 with decimals", spec: { scale: 100000 }, rows: [
    ["A", "12.5", "250000.5", "1"], ["B", "3.25", "41000", "1"], ["B", "0.75", "9000", "1"]] },
  { name: "small decimals", rows: [["A", "0.1", "0.3", "1"], ["A", "0.2", "0.3", "1"], ["B", "0.3", "0.2", "1"]] },
  { name: "large magnitudes", rows: [["A", "1200000000000", "3000000", "1"], ["B", "990000000000", "1100000", "1"]] },
  { name: "negative numerator", rows: [["A", "-40", "10", "1"], ["A", "10", "10", "1"], ["B", "5", "5", "1"]] },
  { name: "zero numerator", rows: [["A", "0", "10", "1"], ["B", "0", "5", "1"], ["C", "2", "4", "1"]] },
  { name: "two summed denominators", spec: { denominators: [sum, { field: "population", mode: "sum" }] }, rows: [
    ["A", "100", "50", "10"], ["B", "80", "10", "40"], ["C", "40", "4", "4"]] },
  { name: "all denominators zero", rows: [["A", "5", "0", "1"], ["B", "3", "0", "1"]] },
  { name: "infinite denominator", rows: [["A", "5", "Infinity", "1"], ["B", "3", "1", "1"]] },
  { name: "thirty groups", rows: manyGroups },
  { name: "rankings agree", spec: { scale: 1000 }, rows: [["A", "300", "10", "1"], ["B", "200", "10", "1"], ["C", "100", "10", "1"]] },
];

const dataset: Dataset = {
  id: "fixture", name: "Normalization fixture", digest: "2".repeat(64), format: "CSV", rowCount: 0, size: 1,
  source: "Synthetic", license: "CC0", columns: [
    { name: "fixture", type: "text" }, { name: "region", type: "text" }, { name: "activity", type: "number" },
    { name: "eligible", type: "number" }, { name: "population", type: "number" }, { name: "flag", type: "text" },
  ],
};
const specFor = (fixture: Fixture): NormalizationSpec =>
  ({ dimension: "region", numerator: "activity", denominators: [sum], scale: 1, ...fixture.spec });
const filtersFor = (fixture: Fixture): Filter[] => [{ field: "fixture", kind: "equals", value: fixture.name }, ...fixture.filters ?? []];

let connection: DuckDBConnection;
before(async () => {
  connection = await (await DuckDBInstance.create(":memory:")).connect();
  await connection.run("CREATE TABLE records(fixture VARCHAR, region VARCHAR, activity VARCHAR, eligible VARCHAR, population VARCHAR, flag VARCHAR)");
  for (const fixture of fixtures) {
    for (const row of fixture.rows) {
      const prepared = await connection.prepare("INSERT INTO records VALUES (?, ?, ?, ?, ?, ?)");
      [fixture.name, ...row.slice(0, 4), row[4] ?? "keep"].forEach((value, index) =>
        value === null ? prepared.bindNull(index + 1) : prepared.bindVarchar(index + 1, value as string));
      await prepared.run();
    }
  }
});
after(() => connection.closeSync());

async function run(sql: string, params: string[]) {
  const prepared = await connection.prepare(sql);
  params.forEach((value, index) => prepared.bindVarchar(index + 1, value));
  return (await prepared.runAndReadAll()).getRowObjects();
}
async function query(spec: NormalizationSpec, filters: Filter[]) {
  const compiled = compileNormalization(dataset, spec, filters, "UTC");
  const groups = (await run(compiled.groups.sql, compiled.groups.params)).map(row => readStats(row, spec.denominators.length));
  const total = readStats((await run(compiled.total.sql, compiled.total.params))[0], spec.denominators.length);
  return { groups, total };
}

// Independent reference: plain TypeScript over the raw strings, sharing no code with the SQL path.
const parse = (value: string | null) => {
  if (value === null || value.trim() === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};
type Expected = { label: string; absoluteRank: number; numerator: number; rates: { status: Status; rate: number | null; rank: number | null }[] };
function reference(fixture: Fixture) {
  const spec = specFor(fixture);
  const kept = fixture.rows.filter(row => !fixture.filters?.length || fixture.filters.every(filter => (row[4] ?? "keep") === filter.value));
  const groups = new Map<string, Raw[]>();
  for (const row of kept) groups.set(JSON.stringify(row[0]), [...groups.get(JSON.stringify(row[0])) ?? [], row]);
  const column = { activity: 1, eligible: 2, population: 3 } as const;
  const results = [...groups.values()].map(rows => {
    const group = rows[0][0];
    const numerators = rows.map(row => parse(row[1]));
    const numerator = numerators.reduce<number>((total, value) => total + (value ?? 0), 0);
    const rates = spec.denominators.map(({ field, mode }) => {
      const values = rows.map(row => parse(row[column[field as keyof typeof column]]));
      const fail = (status: Status) => ({ status, rate: null, rank: null as number | null });
      if (values.some(value => value === null)) return fail("missing-denominator");
      const present = values as number[];
      if (mode === "constant" && new Set(present).size > 1) return fail("conflicting-denominator");
      if (present.some(value => value < 0)) return fail("negative-denominator");
      const denominator = mode === "sum" ? present.reduce((total, value) => total + value, 0) : present[0];
      if (denominator === 0) return fail("zero-denominator");
      if (numerators.some(value => value === null)) return fail("missing-numerator");
      return { status: "valid" as Status, rate: numerator / denominator * spec.scale, rank: null as number | null };
    });
    return { group, label: group === null ? "Unknown (missing)" : group === "" ? "(blank)" : group, numerator, rates, absoluteRank: 0 };
  });
  const order = (a: typeof results[number], b: typeof results[number]) =>
    (a.group === null ? 1 : 0) - (b.group === null ? 1 : 0) || a.label.localeCompare(b.label, "en");
  [...results].sort((a, b) => b.numerator - a.numerator || order(a, b)).forEach((result, index) => { result.absoluteRank = index + 1; });
  spec.denominators.forEach((_, index) => {
    results.filter(result => result.rates[index].rate !== null)
      .sort((a, b) => b.rates[index].rate! - a.rates[index].rate! || order(a, b))
      .forEach((result, position) => { result.rates[index].rank = position + 1; });
  });
  return results.sort((a, b) => a.absoluteRank - b.absoluteRank) satisfies Expected[];
}
const close = (actual: number | null, expected: number | null, message: string) => {
  if (expected === null || actual === null) return assert.equal(actual, expected, message);
  assert.ok(Math.abs(actual - expected) <= 1e-9 * Math.max(1, Math.abs(expected)), `${message}: ${actual} vs ${expected}`);
};

test("there are 25 synthetic normalization fixtures", () => {
  assert.equal(fixtures.length, 25);
  assert.equal(new Set(fixtures.map(fixture => fixture.name)).size, 25);
});

for (const fixture of fixtures) {
  test(`fixture matches the independent calculation: ${fixture.name}`, async () => {
    const spec = specFor(fixture);
    assert.equal(validateNormalization(dataset, spec), null);
    const { groups, total } = await query(spec, filtersFor(fixture));
    const results = analyze(groups, spec);
    const expected = reference(fixture);
    assert.deepEqual(results.map(result => result.label), expected.map(result => result.label));
    results.forEach((result, index) => {
      const want = expected[index];
      assert.equal(result.absoluteRank, want.absoluteRank, result.label + " absolute rank");
      close(result.numerator, want.numerator, result.label + " numerator");
      result.rates.forEach((rate, position) => {
        assert.equal(rate.status, want.rates[position].status, result.label + " status");
        close(rate.rate, want.rates[position].rate, result.label + " rate");
        assert.equal(rate.rank, want.rates[position].rank, result.label + " rate rank");
        assert.equal(rate.shift, rate.rank === null ? null : result.absoluteRank - rate.rank);
        // Missing, zero, negative and conflicting denominators can never yield a rate.
        if (rate.status !== "valid") assert.equal(rate.rate, null);
      });
    });
    const check = reconcile(groups, total, spec);
    assert.ok(check.reconciled, `${fixture.name}: off by ${check.discrepancy}`);
    const all = overall(results, total, spec);
    all.rates.forEach((rate, index) => {
      const valid = results.length > 0 && results.every(result => result.rates[index].status === "valid");
      assert.equal(rate.status === "valid", valid, "overall rate is valid only when every group is");
      if (valid && spec.denominators[index].mode === "sum") {
        const denominator = groups.reduce((value, stats) => value + stats.denominators[index].sum!, 0);
        close(rate.rate, all.numerator / denominator * spec.scale, "overall rate");
      }
    });
  });

  test(`every group's source filter reproduces its totals: ${fixture.name}`, async () => {
    const spec = specFor(fixture);
    const { groups } = await query(spec, filtersFor(fixture));
    for (const stats of groups) {
      const compiled = compileNormalization(dataset, spec, filtersFor(fixture), "UTC", stats.group);
      const again = readStats((await run(compiled.total.sql, compiled.total.params))[0], spec.denominators.length);
      assert.deepEqual({ ...again, group: stats.group }, stats);
      const records = await run(compiled.records.sql, compiled.records.params);
      assert.equal(records.length, Math.min(100, stats.rows));
      assert.ok(records.every(record => record.region === stats.group));
    }
  });
}

test("the illustrative regions reverse their order after normalization", async () => {
  const fixture = fixtures[0];
  const spec = specFor(fixture);
  const { groups } = await query(spec, filtersFor(fixture));
  const results = analyze(groups, spec);
  assert.deepEqual(results.map(result => [result.label, result.numerator, result.rates[0].rate, result.rates[0].rank, result.rates[0].shift]), [
    ["Region A", 1200, 12, 3, -2], ["Region B", 600, 20, 2, 0], ["Region C", 450, 45, 1, 2],
  ]);
  assert.equal(finding(results, spec, 0),
    "Region A leads in absolute activity, while Region C leads in activity per 1,000 eligible. 2 of 3 ranked groups change position.");
  assert.equal(relativeSpread(results, 0), 45 / 12 - 1);
});

test("a repeated group attribute is flagged when summed and resolved when used once per group", async () => {
  const fixture = fixtures.find(item => item.name === "repeated population per group")!;
  const spec = specFor(fixture);
  const { groups, total } = await query(spec, filtersFor(fixture));
  const results = analyze(groups, spec);
  assert.deepEqual(results.map(result => result.rates.map(rate => rate.rate)), [[90 / 200 * 100, 90 / 600 * 100], [50 / 400 * 100, 50 / 400 * 100]]);
  assert.equal(repeatsWithinGroups(groups, 1), true);
  assert.equal(overall(results, total, spec).rates[0].rate, 140 / 600 * 100);
  assert.equal(overall(results, total, spec).rates[1].rate, 140 / 1000 * 100);
});

test("invalid groups block the overall rate and explain why", async () => {
  const fixture = fixtures.find(item => item.name === "zero denominator")!;
  const spec = specFor(fixture);
  const { groups, total } = await query(spec, filtersFor(fixture));
  const results = analyze(groups, spec);
  assert.deepEqual(results.map(result => [result.label, result.rates[0].status, result.rates[0].detail]), [
    ["A", "zero-denominator", "Denominator is zero."], ["B", "valid", ""],
  ]);
  const all = overall(results, total, spec).rates[0];
  assert.equal(all.rate, null);
  assert.equal(all.detail, "1 group without a valid rate, so no overall rate is reported.");
  const none = fixtures.find(item => item.name === "all denominators zero")!;
  const second = await query(specFor(none), filtersFor(none));
  assert.equal(finding(analyze(second.groups, specFor(none)), specFor(none), 0),
    "A leads in absolute activity. No group has a valid rate for activity per eligible.");
});

test("a missing group and a literal Unknown group keep distinct labels", async () => {
  const fixture = fixtures.find(item => item.name === "missing and literal unknown groups")!;
  const results = analyze((await query(specFor(fixture), filtersFor(fixture))).groups, specFor(fixture));
  assert.deepEqual(results.map(result => [result.group, result.label]), [["West", "West"], [null, "Unknown (missing)"], ["Unknown", "Unknown"]]);
  assert.equal(new Set(results.map(result => result.label)).size, results.length);
});

test("missing counts are reported in the detail", async () => {
  const fixture = fixtures.find(item => item.name === "missing numerator")!;
  const results = analyze((await query(specFor(fixture), filtersFor(fixture))).groups, specFor(fixture));
  assert.deepEqual(results.map(result => result.rates[0].detail), ["Numerator missing or invalid in 1 row.", "", "Numerator missing or invalid in 1 row."]);
  const conflicting = fixtures.find(item => item.name === "conflicting population")!;
  const second = analyze((await query(specFor(conflicting), filtersFor(conflicting))).groups, specFor(conflicting));
  assert.deepEqual(second.map(result => [result.label, result.rates[0].status, result.rates[0].denominator]), [
    ["North", "conflicting-denominator", null], ["South", "valid", 400],
  ]);
});

test("validation refuses unusable settings", () => {
  const base: NormalizationSpec = { dimension: "region", numerator: "activity", denominators: [sum], scale: 1 };
  assert.equal(validateNormalization(dataset, base), null);
  assert.match(validateNormalization(dataset, { ...base, dimension: "activity" })!, /text field/);
  assert.match(validateNormalization(dataset, { ...base, numerator: "region" })!, /numeric numerator/);
  assert.match(validateNormalization(dataset, { ...base, denominators: [{ field: "flag", mode: "sum" }] })!, /numeric denominators/);
  assert.match(validateNormalization(dataset, { ...base, denominators: [{ field: "activity", mode: "sum" }] })!, /numerator itself/);
  assert.match(validateNormalization(dataset, { ...base, denominators: [sum, sum] })!, /different denominators/);
  assert.equal(validateNormalization(dataset, { ...base, denominators: [{ field: "population", mode: "sum" }, constant] }), null);
  assert.match(validateNormalization(dataset, { ...base, scale: 7 as 1 })!, /Complete/);
  assert.throws(() => compileNormalization(dataset, { ...base, dimension: "missing" }, [], "UTC"), /text field/);
});

test("seeding, ratio warnings and the CSV export", async () => {
  const retail: Dataset = { ...dataset, columns: [
    { name: "month", type: "date" }, { name: "region", type: "text" }, { name: "channel", type: "text" },
    { name: "sales_usd", type: "number" }, { name: "orders", type: "number" }, { name: "return_rate", type: "number" },
  ] };
  assert.deepEqual(seedNormalization(retail, defaultQuery(retail)),
    { dimension: "region", numerator: "sales_usd", denominators: [{ field: "orders", mode: "sum" }], scale: 1 });
  assert.deepEqual(seedNormalization(retail, { ...defaultQuery(retail), group: "channel", measure: "return_rate" })?.dimension, "channel");
  assert.equal(seedNormalization({ ...retail, columns: retail.columns.slice(0, 4) }, defaultQuery(retail)), null);
  assert.deepEqual(ratioWarnings({ dimension: "region", numerator: "return_rate", denominators: [{ field: "orders", mode: "sum" }], scale: 1 }), ["return_rate"]);
  assert.deepEqual(ratioWarnings({ dimension: "region", numerator: "sales_usd", denominators: [{ field: "return_rate", mode: "constant" }], scale: 1 }), []);
  // Whole words only: rate inside generated or corporate is not a rate.
  const flagged = (field: string) => ratioWarnings({ dimension: "region", numerator: field, denominators: [{ field: "orders", mode: "sum" }], scale: 1 }).length > 0;
  assert.deepEqual(["generated_kwh", "corporate_sales", "meantime_hours", "shareholders", "orders", "pcs"].map(flagged), [false, false, false, false, false, false]);
  assert.deepEqual(["return_rate", "ReturnRate", "avg_price", "pct_complete", "Market share", "income_per_capita", "growth%"].map(flagged),
    [true, true, true, true, true, true, true]);

  const fixture = fixtures[0];
  const spec = specFor(fixture);
  const { groups, total } = await query(spec, filtersFor(fixture));
  const results = analyze(groups, spec);
  const rows = normalizationRows(results, overall(results, total, spec), spec);
  assert.equal(rows[0][0], "region");
  assert.equal(rows[0][5], "Denominator 1 (eligible, sum of rows) value");
  assert.deepEqual(rows[1], ["All groups", 4, 2250, 4, "", 140000, 2250 / 140000 * 1000, "", "", "Valid"]);
  assert.deepEqual(rows[2], ["Region A", 2, 1200, 2, 1, 100000, 12, 3, -2, "Valid"]);
});

test("a group count above the limit is detected from the extra row", async () => {
  const compiled = compileNormalization(dataset, specFor(fixtures[0]), [], "UTC");
  assert.match(compiled.groups.sql, /LIMIT 501$/);
  const stats: GroupStats[] = [{ group: "A", rows: 1, numerator: 1, numeratorValid: 1, denominators: [{ sum: 1, valid: 1, distinct: 1, min: 1, max: 1 }] }];
  assert.throws(() => analyze([...stats, ...stats], specFor(fixtures[0])), /Duplicate group/);
});
