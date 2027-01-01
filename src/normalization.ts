import type { z } from "zod";
import { normalizationSettings, type Dataset, type Query } from "./contracts";
import { compileFilters, fieldExpression, type Compiled } from "./query";
import { rateSample, sampleLabel, type SampleCheck, type SampleSettings } from "./sample";

/**
 * Analytical denominator sensitivity: compares the ranking of groups by an absolute total with their
 * ranking after the total is divided by one or two candidate denominators. A rate is only reported when
 * every row in the group has a valid numerator and denominator and the denominator is positive.
 */
export const normalizationSchema = normalizationSettings;
export type NormalizationSpec = z.infer<typeof normalizationSchema>;
export type Denominator = NormalizationSpec["denominators"][number];
/** A group value. `null` is the Unknown group: missing or invalid in the source. */
export type Group = string | null;
export type DenominatorStats = { sum: number | null; valid: number; distinct: number; min: number | null; max: number | null };
export type GroupStats = { group: Group; rows: number; numerator: number | null; numeratorValid: number; denominators: DenominatorStats[] };
export type Status = "valid" | "missing-numerator" | "missing-denominator" | "conflicting-denominator" | "negative-denominator" | "zero-denominator" | "no-rows";
export type Rate = { denominator: number | null; rate: number | null; status: Status; detail: string; rank: number | null; shift: number | null; sample?: SampleCheck };
export type GroupResult = { group: Group; label: string; rows: number; numerator: number; numeratorValid: number; absoluteRank: number; rates: Rate[] };
export type Overall = { rows: number; numerator: number; numeratorValid: number; rates: Omit<Rate, "rank" | "shift">[] };

export const maxGroups = 500;
/** Missing groups get a label that a literal "Unknown" value in the data can never share. */
export const unknownLabel = "Unknown (missing)";
export const scales = [1, 100, 1000, 100000] as const;
const ratioWords = new Set(["rate", "rates", "ratio", "ratios", "percent", "percentage", "pct", "share", "avg", "average", "mean", "median", "per"]);
/** Whole-word check, so names such as generated_kwh or corporate_sales are not mistaken for rates. */
const ratioLike = { test: (name: string) => name.includes("%") ||
  name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z0-9]+/).some(word => ratioWords.has(word)) };

export const groupLabel = (group: Group) => group === null ? unknownLabel : group === "" ? "(blank)" : group;
export function describeDenominator(spec: NormalizationSpec, denominator: Denominator) {
  const per = spec.scale === 1 ? "" : spec.scale.toLocaleString("en-US") + " ";
  return `${spec.numerator} per ${per}${denominator.field}${denominator.mode === "constant" ? " (one value per group)" : ""}`;
}

/** Check settings against a dataset. Returns a reader-facing reason, or null when it can run. */
export function validateNormalization(dataset: Dataset, spec: NormalizationSpec): string | null {
  if (!normalizationSchema.safeParse(spec).success) return "Complete the denominator settings.";
  const type = (name: string) => dataset.columns.find(column => column.name === name)?.type;
  if (type(spec.dimension) !== "text") return "Choose a text field to group by.";
  if (type(spec.numerator) !== "number") return "Choose a numeric numerator.";
  const seen = new Set<string>();
  for (const { field, mode } of spec.denominators) {
    if (type(field) !== "number") return "Choose numeric denominators.";
    if (field === spec.numerator) return "A denominator cannot be the numerator itself.";
    const key = field + " " + mode;
    if (seen.has(key)) return "Choose two different denominators.";
    seen.add(key);
  }
  return null;
}

/** Fields whose names suggest a ratio or average. Summing those is not additive, so the panel warns. */
export function ratioWarnings(spec: NormalizationSpec) {
  return [spec.numerator, ...spec.denominators.filter(item => item.mode === "sum").map(item => item.field)]
    .filter((field, index, all) => ratioLike.test(field) && all.indexOf(field) === index);
}

/** Compile the grouped statistics, the independent total and a group's source rows. Filters come from the view. */
export function compileNormalization(dataset: Dataset, spec: NormalizationSpec, filters: Query["filters"], timezone: string,
  group?: Group) {
  const error = validateNormalization(dataset, spec);
  if (error) throw new Error(error);
  const shared = compileFilters(dataset, filters, timezone);
  const dimension = `CAST(${fieldExpression(dataset, spec.dimension)} AS VARCHAR)`;
  const params = [...shared.params];
  const where = [...shared.clauses];
  if (group !== undefined) {
    if (group === null) where.push(`${dimension} IS NULL`);
    else { where.push(`${dimension} = ?`); params.push(group); }
  }
  const base = `WITH base AS (
    SELECT r AS prism_record, ${dimension} AS prism_group, ${fieldExpression(dataset, spec.numerator)} AS prism_n,
      ${spec.denominators.map((item, index) => `${fieldExpression(dataset, item.field)} AS prism_d${index}`).join(", ")}
    FROM records r${where.length ? " WHERE " + where.join(" AND ") : ""}
  )`;
  const statistics = [`COUNT(*) AS rows`, `SUM(prism_n) AS numerator`, `COUNT(prism_n) AS numerator_valid`,
    ...spec.denominators.flatMap((_, index) => [`SUM(prism_d${index}) AS d${index}_sum`, `COUNT(prism_d${index}) AS d${index}_valid`,
      `COUNT(DISTINCT prism_d${index}) AS d${index}_distinct`, `MIN(prism_d${index}) AS d${index}_min`, `MAX(prism_d${index}) AS d${index}_max`])].join(", ");
  return {
    groups: { sql: `${base} SELECT prism_group AS grp, ${statistics} FROM base GROUP BY 1 ORDER BY 1 NULLS LAST LIMIT ${maxGroups + 1}`, params },
    total: { sql: `${base} SELECT ${statistics} FROM base`, params },
    records: { sql: `${base} SELECT UNNEST(prism_record) FROM base ORDER BY CAST(prism_record AS VARCHAR) LIMIT 100`, params },
  } satisfies Record<string, Compiled>;
}

/** Read one row of grouped statistics as returned by DuckDB. */
export function readStats(row: Record<string, unknown>, count: number): GroupStats {
  const value = (key: string) => row[key] === null || row[key] === undefined ? null : Number(row[key]);
  return {
    group: row.grp === null || row.grp === undefined ? null : String(row.grp),
    rows: Number(row.rows), numerator: value("numerator"), numeratorValid: Number(row.numerator_valid),
    denominators: Array.from({ length: count }, (_, index) => ({
      sum: value(`d${index}_sum`), valid: Number(row[`d${index}_valid`]), distinct: Number(row[`d${index}_distinct`]),
      min: value(`d${index}_min`), max: value(`d${index}_max`),
    })),
  };
}

const plural = (count: number, word: string) => `${count.toLocaleString("en-US")} ${word}${count === 1 ? "" : "s"}`;

/**
 * Resolve one denominator for one group and decide whether a rate is valid. Missing, invalid, negative,
 * conflicting and zero denominators never produce a rate, and neither does a numerator with missing rows.
 */
export function rateFor(stats: Pick<GroupStats, "rows" | "numerator" | "numeratorValid">, denominator: DenominatorStats,
  mode: Denominator["mode"], factor: number): Omit<Rate, "rank" | "shift"> {
  const missing = stats.rows - denominator.valid;
  const value = mode === "sum" ? denominator.sum : denominator.distinct === 1 ? denominator.min : null;
  const result = (status: Status, detail: string) => ({ denominator: status === "conflicting-denominator" ? null : value, rate: null, status, detail });
  if (!stats.rows) return result("no-rows", "No rows match.");
  if (missing > 0) return result("missing-denominator", `Denominator missing or invalid in ${plural(missing, "row")}.`);
  if (mode === "constant" && denominator.distinct > 1) {
    return result("conflicting-denominator", `${plural(denominator.distinct, "different value")} in one group. One value per group is required.`);
  }
  if ((denominator.min ?? 0) < 0 || (value ?? 0) < 0) return result("negative-denominator", "Denominator values are negative.");
  if (!value) return result("zero-denominator", "Denominator is zero.");
  const numeratorMissing = stats.rows - stats.numeratorValid;
  if (numeratorMissing > 0) return result("missing-numerator", `Numerator missing or invalid in ${plural(numeratorMissing, "row")}.`);
  const rate = (stats.numerator ?? 0) / value * factor;
  if (!Number.isFinite(rate)) return result("zero-denominator", "The rate is not a finite number.");
  return { denominator: value, rate, status: "valid", detail: "" };
}

const byLabel = (a: { group: Group; label: string }, b: { group: Group; label: string }) =>
  Number(a.group === null) - Number(b.group === null) || a.label.localeCompare(b.label, "en");

/**
 * Rank groups by absolute numerator and by each valid rate, highest first. Ties share no rank: labels break them.
 * With sample settings, every rate gets a sample check, and `rankSufficientOnly` leaves small samples unranked.
 */
export function analyze(groups: GroupStats[], spec: NormalizationSpec, sample?: SampleSettings) {
  if (new Set(groups.map(group => String(group.group))).size !== groups.length) throw new Error("Duplicate group in the result.");
  const results: GroupResult[] = groups.map(stats => ({
    group: stats.group, label: groupLabel(stats.group), rows: stats.rows, numerator: stats.numerator ?? 0,
    numeratorValid: stats.numeratorValid, absoluteRank: 0,
    rates: spec.denominators.map((item, index) => {
      const rate = rateFor(stats, stats.denominators[index], item.mode, spec.scale);
      return { ...rate, rank: null, shift: null, ...sample && { sample: rateSample(stats.rows, rate, sample) } };
    }),
  }));
  [...results].sort((a, b) => b.numerator - a.numerator || byLabel(a, b)).forEach((result, index) => { result.absoluteRank = index + 1; });
  spec.denominators.forEach((_, index) => {
    results.filter(result => result.rates[index].status === "valid" &&
      (!sample?.rankSufficientOnly || result.rates[index].sample?.status === "sufficient"))
      .sort((a, b) => b.rates[index].rate! - a.rates[index].rate! || byLabel(a, b))
      .forEach((result, position) => {
        const rate = result.rates[index];
        rate.rank = position + 1;
        rate.shift = result.absoluteRank - rate.rank;
      });
  });
  return results.sort((a, b) => a.absoluteRank - b.absoluteRank);
}

/**
 * The all-groups rate. For a summed denominator it is the total numerator over the total denominator. For a
 * one-value-per-group denominator it is the total over the sum of the group values. Either way it is valid
 * only when every group's rate is valid.
 */
export function overall(results: GroupResult[], total: GroupStats, spec: NormalizationSpec): Overall {
  return {
    rows: total.rows, numerator: total.numerator ?? 0, numeratorValid: total.numeratorValid,
    rates: spec.denominators.map((item, index) => {
      const invalid = results.filter(result => result.rates[index].status !== "valid");
      if (!results.length) return { denominator: null, rate: null, status: "no-rows", detail: "No rows match." };
      if (invalid.length) {
        return { denominator: null, rate: null, status: invalid[0].rates[index].status,
          detail: `${plural(invalid.length, "group")} without a valid rate, so no overall rate is reported.` };
      }
      const value = item.mode === "sum" ? total.denominators[index].sum
        : results.reduce((sum, result) => sum + result.rates[index].denominator!, 0);
      return rateFor(total, { ...total.denominators[index], sum: value }, "sum", spec.scale);
    }),
  };
}

export const tolerance = (magnitude: number) => 1e-9 * Math.max(1, magnitude);

/** Groups must add up to the independently queried total, in numerator, rows and summed denominators. */
export function reconcile(groups: GroupStats[], total: GroupStats, spec: NormalizationSpec) {
  let worst = 0;
  let magnitude = Math.abs(total.numerator ?? 0);
  const sum = (pick: (stats: GroupStats) => number | null) => groups.reduce((value, stats) => value + (pick(stats) ?? 0), 0);
  const compare = (left: number, right: number | null) => {
    magnitude = Math.max(magnitude, Math.abs(right ?? 0));
    worst = Math.max(worst, Math.abs(left - (right ?? 0)));
  };
  compare(sum(stats => stats.numerator), total.numerator);
  spec.denominators.forEach((item, index) => {
    if (item.mode === "sum") compare(sum(stats => stats.denominators[index].sum), total.denominators[index].sum);
  });
  const rowsMatch = sum(stats => stats.rows) === total.rows && sum(stats => stats.numeratorValid) === total.numeratorValid &&
    spec.denominators.every((_, index) => sum(stats => stats.denominators[index].valid) === total.denominators[index].valid);
  const limit = tolerance(magnitude);
  return { reconciled: rowsMatch && worst <= limit, discrepancy: worst, tolerance: limit, rowsMatch };
}

/** A sum-mode denominator whose value never varies within a group probably belongs to the group (population, seats). */
export function repeatsWithinGroups(groups: GroupStats[], index: number) {
  const repeated = groups.filter(stats => stats.rows > 1);
  return repeated.length > 0 && repeated.every(stats => stats.denominators[index].valid === stats.rows && stats.denominators[index].distinct === 1);
}

/** Largest ranked rate over the smallest, minus one. Null with fewer than two ranked positive rates. */
export function relativeSpread(results: GroupResult[], index: number) {
  const rates = results.map(result => result.rates[index]).filter(rate => rate.rank !== null).map(rate => rate.rate!);
  if (rates.length < 2) return null;
  const low = Math.min(...rates);
  const high = Math.max(...rates);
  return low > 0 ? high / low - 1 : null;
}

/** Plain-language comparison of the absolute leader and the normalized leader. */
export function finding(results: GroupResult[], spec: NormalizationSpec, index: number) {
  const leader = results.find(result => result.absoluteRank === 1);
  const normalized = results.find(result => result.rates[index].rank === 1);
  const label = describeDenominator(spec, spec.denominators[index]);
  if (!leader) return "No groups match.";
  if (!normalized) return `${leader.label} leads in absolute ${spec.numerator}. No group has a valid rate for ${label}.`;
  const moved = results.filter(result => result.rates[index].shift).length;
  const ranked = results.filter(result => result.rates[index].rank !== null).length;
  const summary = moved ? ` ${moved} of ${ranked} ranked groups change position.` : ` All ${ranked} ranked groups keep their position.`;
  return (leader === normalized
    ? `${leader.label} leads in both absolute ${spec.numerator} and ${label}.`
    : `${leader.label} leads in absolute ${spec.numerator}, while ${normalized.label} leads in ${label}.`) + summary;
}

/** A warning when the top rate rests on a small sample, and a count of rates left unranked for that reason. */
export function sampleFinding(results: GroupResult[], spec: NormalizationSpec, index: number, sample: SampleSettings) {
  const minimum = sample.minimum.toLocaleString("en-US");
  const unit = sample.basis === "rows" ? "rows" : spec.denominators[index].field;
  const sentences: string[] = [];
  const top = results.find(result => result.rates[index].rank === 1);
  const check = top?.rates[index].sample;
  if (top && check && check.status !== "sufficient") {
    sentences.push(check.status === "insufficient"
      ? `${top.label} has the highest rate, but it rests on ${check.size!.toLocaleString("en-US")} ${unit}, below the minimum of ${minimum}.`
      : `${top.label} has the highest rate, but its sample size is unknown.`);
  }
  const small = results.filter(result => result.rates[index].status === "valid" && result.rates[index].rank === null).length;
  if (small) sentences.push(`${plural(small, "group")} with fewer than ${minimum} ${unit} ${small === 1 ? "is" : "are"} not ranked.`);
  return sentences.join(" ");
}

/** Suggested settings from the current view: its group and measure when they fit, then the next numeric field. */
export function seedNormalization(dataset: Dataset, query: Query): NormalizationSpec | null {
  const texts = dataset.columns.filter(column => column.type === "text");
  const numbers = dataset.columns.filter(column => column.type === "number");
  if (!texts.length || numbers.length < 2) return null;
  const dimension = (texts.find(column => column.name === query.group) ?? texts[0]).name;
  const additive = numbers.filter(column => !ratioLike.test(column.name));
  const numerator = (numbers.find(column => column.name === query.measure && !ratioLike.test(column.name)) ?? additive[0] ?? numbers[0]).name;
  const denominator = (additive.find(column => column.name !== numerator) ?? numbers.find(column => column.name !== numerator)!).name;
  return { dimension, numerator, denominators: [{ field: denominator, mode: "sum" }], scale: 1 };
}

const statusLabels: Record<Status, string> = {
  valid: "Valid", "missing-numerator": "Missing numerator", "missing-denominator": "Missing denominator",
  "conflicting-denominator": "Conflicting denominator", "negative-denominator": "Negative denominator",
  "zero-denominator": "Zero denominator", "no-rows": "No rows",
};
export const statusLabel = (status: Status) => statusLabels[status];

/** Rows for the CSV export, one per group in absolute rank order, with an all-groups row first. */
export function normalizationRows(results: GroupResult[], all: Overall, spec: NormalizationSpec, sample?: SampleSettings) {
  const sampleHeader = (prefix: string) => sample ? [prefix + " sample size", prefix + " sample check"] : [];
  const sampleCells = (rate: Rate) => sample ? [rate.sample?.size ?? "", rate.sample ? sampleLabel(rate.sample.status) : ""] : [];
  const header = [spec.dimension, "Rows", `Absolute ${spec.numerator}`, "Numerator valid rows", "Absolute rank",
    ...spec.denominators.flatMap((item, index) => {
      const prefix = `Denominator ${index + 1} (${item.field}, ${item.mode === "sum" ? "sum of rows" : "one value per group"})`;
      return [prefix + " value", prefix + " rate", prefix + " rank", prefix + " rank shift", prefix + " status", ...sampleHeader(prefix)];
    })];
  return [header,
    ["All groups", all.rows, all.numerator, all.numeratorValid, "", ...all.rates.flatMap(rate =>
      [rate.denominator ?? "", rate.rate ?? "", "", "", statusLabel(rate.status), ...sample ? ["", ""] : []])],
    ...results.map(result => [result.label, result.rows, result.numerator, result.numeratorValid, result.absoluteRank,
      ...result.rates.flatMap(rate => [rate.denominator ?? "", rate.rate ?? "", rate.rank ?? "", rate.shift ?? "", statusLabel(rate.status), ...sampleCells(rate)])]),
  ];
}
