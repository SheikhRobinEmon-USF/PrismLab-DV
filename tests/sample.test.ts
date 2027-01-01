import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { DuckDBInstance, type DuckDBConnection } from "@duckdb/node-api";
import type { Dataset, Filter, Point, Query } from "../src/contracts";
import {
  analyze, compileNormalization, normalizationRows, overall, readStats, relativeSpread, sampleFinding, type NormalizationSpec,
} from "../src/normalization";
import { compile, defaultQuery } from "../src/query";
import {
  checkSample, defaultSample, isRateQuery, pointSample, sampleLabel, sampleSummary, summaryText, type SampleSettings, type SampleStatus,
} from "../src/sample";

// Synthetic sample-size fixtures. Columns: segment, converted (the measure or numerator) and visitors (the
// denominator). A row spec can repeat, so a segment with 2,000 rows does not need 2,000 literals.
type Spec = [segment: string | null, converted: string | null, visitors: string | null, repeat?: number];
type Base = { name: string; rows: Spec[]; filters?: Filter[]; settings?: Partial<SampleSettings>; expected: Record<string, SampleStatus> };
type AverageFixture = Base & { kind: "average"; query?: Partial<Query> };
type RateFixture = Base & { kind: "rate"; spec?: Partial<NormalizationSpec>; ranks?: Record<string, number | null>; warning?: string };
type Fixture = AverageFixture | RateFixture;

const rows = (segment: string | null, count: number, converted: string | null = "1", visitors: string | null = "1"): Spec =>
  [segment, converted, visitors, count];
const none: Filter = { field: "segment", kind: "equals", value: "no such segment" };

const fixtures: Fixture[] = [
  // Chart averages: the sample is the number of valid measure values behind each point.
  { kind: "average", name: "plan example", rows: [rows("A", 4), rows("A", 1, "0"), rows("B", 900), rows("B", 1100, "0"), rows("C", 6), rows("C", 4, "0")],
    expected: { A: "insufficient", B: "sufficient", C: "insufficient" } },
  { kind: "average", name: "exactly the minimum", rows: [rows("At", 30), rows("Below", 29)], expected: { At: "sufficient", Below: "insufficient" } },
  { kind: "average", name: "missing measures shrink the sample", rows: [rows("A", 25), rows("A", 15, null)], expected: { A: "insufficient" } },
  { kind: "average", name: "invalid measure text", rows: [rows("A", 25), rows("A", 10, "n/a")], expected: { A: "insufficient" } },
  { kind: "average", name: "every measure missing", rows: [rows("Empty", 5, null), rows("Full", 31)], expected: { Empty: "empty", Full: "sufficient" } },
  { kind: "average", name: "zero policy counts missing values", query: { missing: "zero" }, rows: [rows("A", 25), rows("A", 15, null)],
    expected: { A: "sufficient" } },
  { kind: "average", name: "filter matches nothing", filters: [none], rows: [rows("A", 40)], expected: {} },
  { kind: "average", name: "minimum of one", settings: { minimum: 1 }, rows: [rows("Single", 1)], expected: { Single: "sufficient" } },
  { kind: "average", name: "large minimum", settings: { minimum: 1000 }, rows: [rows("A", 999), rows("B", 1000)],
    expected: { A: "insufficient", B: "sufficient" } },
  { kind: "average", name: "missing segment is not a chart point", rows: [rows(null, 3), rows("A", 30)], expected: { A: "sufficient" } },
  { kind: "average", name: "sums are not checked", query: { aggregate: "sum" }, rows: [rows("A", 2)], expected: {} },

  // Group rates: the sample is the group's source rows or the rate's own denominator.
  { kind: "rate", name: "rows basis", rows: [rows("Small", 5), rows("Large", 40)], expected: { Small: "insufficient", Large: "sufficient" } },
  { kind: "rate", name: "denominator basis on aggregated rows", settings: { basis: "denominator" },
    rows: [rows("Busy", 3, "50", "200"), ["Quiet", "1", "4", 1], ["Quiet", "2", "5", 1]], expected: { Busy: "sufficient", Quiet: "insufficient" } },
  { kind: "rate", name: "denominator basis with zero visitors", settings: { basis: "denominator" },
    rows: [rows("None", 4, "0", "0"), rows("Some", 2, "5", "20")], expected: { None: "empty", Some: "sufficient" } },
  { kind: "rate", name: "denominator basis with missing visitors", settings: { basis: "denominator" },
    rows: [["Gap", "1", "40", 1], ["Gap", "1", null, 1], rows("Whole", 1, "3", "90")], expected: { Gap: "unknown", Whole: "sufficient" } },
  { kind: "rate", name: "denominator basis with fractional visitors", settings: { basis: "denominator" },
    rows: [rows("Fraction", 1, "2", "40.5"), rows("Whole", 1, "2", "40")], expected: { Fraction: "unknown", Whole: "sufficient" } },
  { kind: "rate", name: "rows basis with a missing numerator", rows: [rows("Gap", 35), rows("Gap", 1, null), rows("Whole", 31)],
    expected: { Gap: "unknown", Whole: "sufficient" } },
  { kind: "rate", name: "rows basis with a negative denominator", rows: [rows("Negative", 40, "1", "-1"), rows("Positive", 40)],
    expected: { Negative: "unknown", Positive: "sufficient" } },
  { kind: "rate", name: "small leader left unranked", settings: { rankSufficientOnly: true },
    rows: [rows("Tiny", 5, "9", "10"), rows("Steady", 40, "5", "10"), rows("Slow", 40, "2", "10")],
    expected: { Tiny: "insufficient", Steady: "sufficient", Slow: "sufficient" }, ranks: { Steady: 1, Slow: 2, Tiny: null },
    warning: "1 group with fewer than 30 rows is not ranked." },
  { kind: "rate", name: "small leader ranked with a warning",
    rows: [rows("Tiny", 5, "9", "10"), rows("Steady", 40, "5", "10"), rows("Slow", 40, "2", "10")],
    expected: { Tiny: "insufficient", Steady: "sufficient", Slow: "sufficient" }, ranks: { Tiny: 1, Steady: 2, Slow: 3 },
    warning: "Tiny has the highest rate, but it rests on 5 rows, below the minimum of 30." },
  { kind: "rate", name: "missing group keeps its own sample", rows: [rows(null, 2), rows("Unknown", 30)],
    expected: { "Unknown (missing)": "insufficient", Unknown: "sufficient" } },
  { kind: "rate", name: "population per group as the sample", settings: { basis: "denominator" },
    spec: { denominators: [{ field: "visitors", mode: "constant" }] }, rows: [rows("North", 2, "40", "50000"), rows("South", 2, "9", "12")],
    expected: { North: "sufficient", South: "insufficient" } },
  { kind: "rate", name: "rate filter matches nothing", filters: [none], rows: [rows("A", 40)], expected: {} },
  { kind: "rate", name: "every group sufficient", rows: [rows("A", 30), rows("B", 31)], expected: { A: "sufficient", B: "sufficient" } },
  { kind: "rate", name: "denominator at the minimum", settings: { basis: "denominator" },
    rows: [rows("At", 1, "3", "30"), rows("Below", 1, "3", "29")], expected: { At: "sufficient", Below: "insufficient" } },
];

const dataset: Dataset = {
  id: "sample", name: "Sample fixture", digest: "3".repeat(64), format: "CSV", rowCount: 0, size: 1, source: "Synthetic", license: "CC0",
  columns: [{ name: "fixture", type: "text" }, { name: "segment", type: "text" }, { name: "converted", type: "number" }, { name: "visitors", type: "number" }],
};
const filtersFor = (fixture: Fixture): Filter[] => [{ field: "fixture", kind: "equals", value: fixture.name }, ...fixture.filters ?? []];
const settingsFor = (fixture: Fixture): SampleSettings => ({ ...defaultSample, ...fixture.settings });
const specFor = (fixture: RateFixture): NormalizationSpec =>
  ({ dimension: "segment", numerator: "converted", denominators: [{ field: "visitors", mode: "sum" }], scale: 100, ...fixture.spec });

let connection: DuckDBConnection;
before(async () => {
  connection = await (await DuckDBInstance.create(":memory:")).connect();
  await connection.run("SET TimeZone='UTC'; CREATE TABLE records(fixture VARCHAR, segment VARCHAR, converted VARCHAR, visitors VARCHAR)");
  for (const fixture of fixtures) {
    for (const [segment, converted, visitors, repeat = 1] of fixture.rows) {
      const prepared = await connection.prepare("INSERT INTO records SELECT ?, ?, ?, ? FROM range(?)");
      [fixture.name, segment, converted, visitors].forEach((value, index) =>
        value === null ? prepared.bindNull(index + 1) : prepared.bindVarchar(index + 1, value));
      prepared.bindInteger(5, repeat);
      await prepared.run();
    }
  }
});
after(() => connection.closeSync());

async function select(sql: string, params: string[]) {
  return (await connection.runAndReadAll(sql, params)).getRowObjectsJson() as Record<string, unknown>[];
}

function chartQuery(fixture: AverageFixture): Query {
  return { ...defaultQuery(dataset), x: "segment", group: "", measure: "converted", aggregate: "average", chart: "bar", grain: "raw",
    missing: "exclude", filters: filtersFor(fixture), ...fixture.query };
}

async function averages(fixture: AverageFixture) {
  const query = chartQuery(fixture);
  const compiled = compile(dataset, query);
  const toPoint = (row: Record<string, unknown>): Point => ({ key: String(row.key), group: String(row.group), value: row.value === null ? null : Number(row.value),
    rows: Number(row.rows), denominator: Number(row.denominator), numerator: row.numerator === null ? null : Number(row.numerator), size: null });
  return { query, points: (await select(compiled.points.sql, compiled.points.params)).map(toPoint),
    summary: toPoint((await select(compiled.summary.sql, compiled.summary.params))[0]) };
}

async function rates(fixture: RateFixture) {
  const spec = specFor(fixture);
  const compiled = compileNormalization(dataset, spec, filtersFor(fixture), "UTC");
  const groups = (await select(compiled.groups.sql, compiled.groups.params)).map(row => readStats(row, spec.denominators.length));
  const total = readStats((await select(compiled.total.sql, compiled.total.params))[0], spec.denominators.length);
  const results = analyze(groups, spec, settingsFor(fixture));
  return { spec, results, all: overall(results, total, spec) };
}

for (const fixture of fixtures) test(`sample check: ${fixture.name}`, async () => {
  const settings = settingsFor(fixture);
  if (fixture.kind === "average") {
    const { query, points, summary } = await averages(fixture);
    if (!isRateQuery(query)) {
      assert.deepEqual(fixture.expected, {}, "non-average fixtures expect no checks");
      assert.ok(points.length > 0);
      return;
    }
    const actual = Object.fromEntries(points.map(point => [point.key, pointSample(point, settings.minimum).status]));
    assert.deepEqual(actual, fixture.expected);
    for (const point of points) assert.equal(pointSample(point, settings.minimum).size, point.denominator);
    if (!points.length) {
      assert.equal(pointSample(summary, settings.minimum).status, "empty", "an empty view has no observations");
      assert.equal(summaryText([], settings.minimum, "chart average"), "No chart averages to check.");
    }
    return;
  }
  const { results } = await rates(fixture);
  const actual = Object.fromEntries(results.map(result => [result.label, result.rates[0].sample?.status]));
  assert.deepEqual(actual, fixture.expected);
  for (const result of results) {
    const check = result.rates[0].sample!;
    if (check.status === "unknown") assert.equal(check.size, null);
    else if (settings.basis === "rows") assert.equal(check.size, result.rows);
    else assert.equal(check.size, result.rates[0].denominator);
  }
  if (fixture.ranks) assert.deepEqual(Object.fromEntries(results.map(result => [result.label, result.rates[0].rank])), fixture.ranks);
  if (fixture.warning) assert.equal(sampleFinding(results, specFor(fixture), 0, settings), fixture.warning);
  if (!results.length) assert.equal(summaryText([], settings.minimum, "rate"), "No rates to check.");
});

test("twenty-five fixtures cover every status, both bases and empty views", () => {
  assert.equal(fixtures.length, 25);
  const statuses = new Set(fixtures.flatMap(fixture => Object.values(fixture.expected)));
  assert.deepEqual([...statuses].sort(), ["empty", "insufficient", "sufficient", "unknown"]);
  assert.ok(fixtures.some(fixture => fixture.kind === "rate" && fixture.settings?.basis === "denominator"));
  assert.ok(fixtures.filter(fixture => !Object.keys(fixture.expected).length).length >= 2);
});

test("labels and details name the size and the minimum", () => {
  assert.deepEqual(checkSample(5, 30, "rows"), { size: 5, status: "insufficient", detail: "5 rows, below the minimum of 30." });
  assert.deepEqual(checkSample(2000, 30, "rows"), { size: 2000, status: "sufficient", detail: "2,000 rows, at least the minimum of 30." });
  assert.equal(checkSample(0, 30, "valid values").detail, "No valid values, so there is nothing to base a value on.");
  assert.equal(checkSample(null, 30).status, "unknown");
  assert.equal(checkSample(Number.NaN, 30).status, "unknown");
  assert.deepEqual((["sufficient", "insufficient", "empty", "unknown"] as const).map(sampleLabel),
    ["Sufficient sample", "Below minimum sample", "No observations", "Sample unknown"]);
});

test("summary counts documented and insufficient rates", () => {
  const checks = [checkSample(5, 30), checkSample(40, 30), checkSample(0, 30), checkSample(null, 30)];
  assert.deepEqual(sampleSummary(checks), { total: 4, sufficient: 1, insufficient: 1, empty: 1, unknown: 1, documented: 3 });
  assert.equal(summaryText(checks, 30, "rate"),
    "1 of 4 rates meet the minimum sample of 30, 1 below it, 1 with no observations, 1 with an unknown sample.");
});

test("ranking only sufficient rates narrows the spread and the CSV records each check", async () => {
  const fixture = fixtures.find(item => item.name === "small leader left unranked") as RateFixture;
  const { spec, results, all } = await rates(fixture);
  assert.equal(relativeSpread(results, 0), 5 / 2 - 1);
  const csv = normalizationRows(results, all, spec, settingsFor(fixture));
  const header = csv[0];
  const size = header.indexOf("Denominator 1 (visitors, sum of rows) sample size");
  const check = header.indexOf("Denominator 1 (visitors, sum of rows) sample check");
  assert.ok(size > 0 && check === size + 1);
  assert.deepEqual(csv.slice(2).map(row => [row[0], row[size], row[check]]),
    [["Steady", 40, "Sufficient sample"], ["Slow", 40, "Sufficient sample"], ["Tiny", 5, "Below minimum sample"]]);
  assert.equal(normalizationRows(results, all, spec)[0].length, header.length - 2, "no sample columns without settings");
});

test("analysis without sample settings is unchanged", async () => {
  const fixture = fixtures.find(item => item.name === "small leader left unranked") as RateFixture;
  const spec = specFor(fixture);
  const compiled = compileNormalization(dataset, spec, filtersFor(fixture), "UTC");
  const groups = (await select(compiled.groups.sql, compiled.groups.params)).map(row => readStats(row, 1));
  const plain = analyze(groups, spec);
  assert.ok(plain.every(result => result.rates[0].sample === undefined));
  assert.deepEqual(plain.map(result => result.rates[0].rank), [2, 3, 1]);
});
