import type { z } from "zod";
import { decompositionSettings, type Dataset, type Query } from "./contracts";
import { compileFilters, fieldExpression, type Compiled } from "./query";

/**
 * KPI driver decomposition: splits the change in an additive total (a sum or a count) between two
 * non-overlapping periods into the segments of up to two dimensions. The result is descriptive
 * arithmetic, not a causal explanation.
 */
export const decompositionSchema = decompositionSettings;
export type DecompositionSpec = z.infer<typeof decompositionSchema>;
export type Period = DecompositionSpec["baseline"];
/** A segment value. `null` is the Unknown segment: missing or invalid in the source. */
export type Segment = string | null;
export type Totals = {
  baseline: number; current: number;
  baselineRows: number; currentRows: number;
  baselineContributing: number; currentContributing: number;
};
export type Leaf = Totals & { path: Segment[] };
export type DecompositionNode = Totals & {
  id: string; level: number; path: Segment[]; label: string; change: number; children: DecompositionNode[];
};
export const maxSegments = 2000;
/** Missing segments get a label that a literal "Unknown" value in the data can never share. */
export const unknownLabel = "Unknown (missing)";

const plusDay = (date: string) => {
  const next = new Date(date + "T00:00:00Z");
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString().slice(0, 10);
};
const validDate = (date: string) => !Number.isNaN(Date.parse(date + "T00:00:00Z")) &&
  new Date(date + "T00:00:00Z").toISOString().slice(0, 10) === date;

/** Check a specification against a dataset. Returns a reader-facing reason, or null when it can run. */
export function validateDecomposition(dataset: Dataset, spec: DecompositionSpec): string | null {
  const parsed = decompositionSchema.safeParse(spec);
  if (!parsed.success) return "Complete the decomposition settings.";
  const type = (name: string) => dataset.columns.find(column => column.name === name)?.type;
  if (spec.aggregate === "sum" && type(spec.measure) !== "number") return "Choose a numeric measure to sum.";
  if (spec.measure && !type(spec.measure)) return "Choose a measure from this dataset.";
  if (type(spec.period) !== "date") return "Choose a date field for the periods.";
  for (const { start, end } of [spec.baseline, spec.current]) {
    if (!validDate(start) || !validDate(end)) return "Enter valid calendar dates for both periods.";
    if (start > end) return "Each period must start on or before its end date.";
  }
  if (spec.baseline.start <= spec.current.end && spec.current.start <= spec.baseline.end) {
    return "The baseline and current periods overlap. Choose separate periods so no row is counted twice.";
  }
  if (new Set(spec.dimensions).size !== spec.dimensions.length) return "Choose two different dimensions.";
  for (const dimension of spec.dimensions) {
    if (!type(dimension)) return "Choose dimensions from this dataset.";
    if (dimension === spec.period) return "The period field cannot also be a dimension.";
    if (dimension === spec.measure && spec.aggregate === "sum") return "The summed measure cannot also be a dimension.";
  }
  return null;
}

/** Shared filters from the current view, minus any filter on the period field, which the periods replace. */
export function sharedFilters(query: Query, spec: Pick<DecompositionSpec, "period">) {
  return query.filters.filter(filter => filter.field !== spec.period);
}

/**
 * Compile the leaf totals, the independent root total, and a node's source-row and total queries.
 * Dates are inclusive calendar days in the analysis timezone.
 */
export function compileDecomposition(dataset: Dataset, spec: DecompositionSpec, filters: Query["filters"], timezone: string,
  node: Segment[] = []) {
  const error = validateDecomposition(dataset, spec);
  if (error) throw new Error(error);
  if (node.length > spec.dimensions.length) throw new Error("The segment is deeper than the selected dimensions.");
  try { new Intl.DateTimeFormat("en", { timeZone: timezone }); }
  catch { throw new Error("Choose a valid IANA timezone."); }
  const dateField = fieldExpression(dataset, spec.period);
  const periodParams: string[] = [];
  const within = ({ start, end }: Period) => {
    periodParams.push(timezone, start, timezone, plusDay(end));
    return `${dateField} >= timezone(?, ?::TIMESTAMP) AND ${dateField} < timezone(?, ?::TIMESTAMP)`;
  };
  const inBaseline = within(spec.baseline);
  const inCurrent = within(spec.current);
  const shared = compileFilters(dataset, filters, timezone);
  const dimensions = spec.dimensions.map(name => `CAST(${fieldExpression(dataset, name)} AS VARCHAR)`);
  const measure = spec.measure ? fieldExpression(dataset, spec.measure) : null;
  // Sum ignores missing measures (a missing value adds nothing). Count follows the Studio rule:
  // with a measure selected, count rows where it is present; otherwise count every row.
  const value = spec.aggregate === "sum" ? measure! : measure ?? "1";
  const nodeParams: string[] = [];
  const nodeClauses = node.map((segment, index) => {
    if (segment === null) return `${dimensions[index]} IS NULL`;
    nodeParams.push(segment);
    return `${dimensions[index]} = ?`;
  });
  const where = [...shared.clauses, ...nodeClauses];
  const base = `WITH base AS (
    SELECT CASE WHEN ${inBaseline} THEN 'baseline' WHEN ${inCurrent} THEN 'current' END AS prism_period,
      ${dimensions.map((expression, index) => `${expression} AS prism_d${index}`).join(", ")},
      ${value} AS prism_value
    FROM records r${where.length ? " WHERE " + where.join(" AND ") : ""}
  )`;
  const params = [...periodParams, ...shared.params, ...nodeParams];
  const total = (period: string) => spec.aggregate === "sum"
    ? `SUM(prism_value) FILTER (WHERE prism_period = '${period}')`
    : `COUNT(prism_value) FILTER (WHERE prism_period = '${period}')`;
  const statistics = `COALESCE(${total("baseline")}, 0)::DOUBLE AS baseline, COALESCE(${total("current")}, 0)::DOUBLE AS current,
    COUNT(*) FILTER (WHERE prism_period = 'baseline') AS baseline_rows, COUNT(*) FILTER (WHERE prism_period = 'current') AS current_rows,
    COUNT(prism_value) FILTER (WHERE prism_period = 'baseline') AS baseline_contributing,
    COUNT(prism_value) FILTER (WHERE prism_period = 'current') AS current_contributing`;
  const groups = spec.dimensions.map((_, index) => `prism_d${index}`);
  return {
    leaves: { sql: `${base} SELECT ${groups.map((name, index) => `${name} AS d${index}`).join(", ")}, ${statistics}
      FROM base WHERE prism_period IS NOT NULL GROUP BY ${groups.map((_, index) => index + 1).join(", ")}
      ORDER BY ${groups.map(name => name + " NULLS LAST").join(", ")} LIMIT ${maxSegments + 1}`, params },
    total: { sql: `${base} SELECT ${statistics} FROM base WHERE prism_period IS NOT NULL`, params },
    records: { sql: `${base.replace("SELECT CASE", "SELECT r AS prism_record, CASE")}
      SELECT CASE prism_period WHEN 'baseline' THEN 'Baseline' ELSE 'Current' END AS "PrismLab period", UNNEST(prism_record)
      FROM base WHERE prism_period IS NOT NULL ORDER BY prism_period, CAST(prism_record AS VARCHAR) LIMIT 100`, params },
  } satisfies Record<string, Compiled>;
}

const zero = (): Totals => ({ baseline: 0, current: 0, baselineRows: 0, currentRows: 0, baselineContributing: 0, currentContributing: 0 });
function add(target: Totals, source: Totals) {
  target.baseline += source.baseline; target.current += source.current;
  target.baselineRows += source.baselineRows; target.currentRows += source.currentRows;
  target.baselineContributing += source.baselineContributing; target.currentContributing += source.currentContributing;
}
export const segmentLabel = (segment: Segment) => segment === null ? unknownLabel : segment === "" ? "(blank)" : segment;

/** Rank by absolute change, then by label so ties are deterministic; Unknown sorts last among ties. */
function rank(a: DecompositionNode, b: DecompositionNode) {
  return Math.abs(b.change) - Math.abs(a.change) ||
    Number(a.path.at(-1) === null) - Number(b.path.at(-1) === null) || a.label.localeCompare(b.label, "en");
}

/** Roll leaf totals up into a tree. Parents are the sum of their children, so the tree is additive by construction. */
export function buildTree(leaves: Leaf[], depth: number): DecompositionNode {
  const root: DecompositionNode = { id: "[]", level: 0, path: [], label: "All segments", change: 0, children: [], ...zero() };
  const index = new Map<string, DecompositionNode>([[root.id, root]]);
  for (const leaf of leaves) {
    if (leaf.path.length !== depth) throw new Error("Every leaf needs one segment per dimension.");
    let parent = root;
    add(root, leaf);
    for (let level = 1; level <= depth; level++) {
      const path = leaf.path.slice(0, level);
      const id = JSON.stringify(path);
      let node = index.get(id);
      if (!node) {
        node = { id, level, path, label: segmentLabel(path.at(-1)!), change: 0, children: [], ...zero() };
        index.set(id, node);
        parent.children.push(node);
      } else if (level === depth) throw new Error("Duplicate segment " + id);
      add(node, leaf);
      parent = node;
    }
  }
  for (const node of index.values()) node.change = node.current - node.baseline;
  for (const node of index.values()) node.children.sort(rank);
  return root;
}

export const tolerance = (magnitude: number) => 1e-9 * Math.max(1, magnitude);

/**
 * Confirm the tree adds up: each parent equals the sum of its children's changes, and the root equals the
 * independently queried total. Returns the largest discrepancy and the tolerance it is judged against.
 */
export function reconcile(root: DecompositionNode, total: Totals) {
  let worst = 0;
  let scale = Math.max(Math.abs(total.baseline), Math.abs(total.current));
  const visit = (node: DecompositionNode) => {
    scale = Math.max(scale, Math.abs(node.baseline), Math.abs(node.current));
    if (!node.children.length) return;
    let change = 0;
    for (const child of node.children) { change += child.change; visit(child); }
    worst = Math.max(worst, Math.abs(change - node.change));
  };
  visit(root);
  worst = Math.max(worst, Math.abs(root.baseline - total.baseline), Math.abs(root.current - total.current),
    Math.abs(root.change - (total.current - total.baseline)));
  const rowsMatch = root.baselineRows === total.baselineRows && root.currentRows === total.currentRows &&
    root.baselineContributing === total.baselineContributing && root.currentContributing === total.currentContributing;
  const limit = tolerance(scale);
  return { reconciled: rowsMatch && worst <= limit, discrepancy: worst, tolerance: limit, rowsMatch };
}

/** Share of the net change. Undefined when the net change is zero; can exceed 100% when segments offset. */
export const shareOfChange = (node: DecompositionNode, root: DecompositionNode) =>
  root.change === 0 ? null : node.change / root.change;

export function flatten(root: DecompositionNode): DecompositionNode[] {
  return [root, ...root.children.flatMap(flatten)];
}

/** Default periods: split the observed date range into two halves of whole days. */
export function defaultPeriods(earliest: string, latest: string) {
  const start = Date.parse(earliest + "T00:00:00Z");
  const end = Date.parse(latest + "T00:00:00Z");
  const middle = new Date(start + Math.floor((end - start) / 86_400_000 / 2) * 86_400_000).toISOString().slice(0, 10);
  return { baseline: { start: earliest, end: middle }, current: { start: plusDay(middle), end: latest } };
}

/** The current view's settings that can seed a decomposition, when they are additive. */
export function seedDecomposition(dataset: Dataset, query: Query): Omit<DecompositionSpec, "baseline" | "current"> | null {
  const period = dataset.columns.find(column => column.type === "date" && column.name === query.x) ??
    dataset.columns.find(column => column.type === "date");
  const texts = dataset.columns.filter(column => column.type === "text" && column.name !== period?.name);
  if (!period || !texts.length) return null;
  const additive = query.aggregate === "sum" || query.aggregate === "count";
  const measure = additive ? query.measure : dataset.columns.find(column => column.type === "number")?.name ?? "";
  const aggregate = additive ? query.aggregate as "sum" | "count" : measure ? "sum" : "count";
  const first = texts.find(column => column.name === query.group) ?? texts[0];
  return { aggregate, measure, period: period.name, dimensions: [first.name] };
}

export function describeDecomposition(spec: DecompositionSpec) {
  return spec.aggregate === "sum" ? `Sum of ${spec.measure}` : spec.measure ? `Count of ${spec.measure}` : "Count of records";
}

/** Rows for the CSV export: one per node, parents before children in ranked order. */
export function decompositionRows(root: DecompositionNode, spec: DecompositionSpec) {
  const header = ["Level", ...spec.dimensions, "Baseline", "Current", "Change", "Share of net change",
    "Baseline rows", "Current rows", "Baseline contributing rows", "Current contributing rows"];
  return [header, ...flatten(root).map(node => {
    const share = shareOfChange(node, root);
    return [node.level, ...spec.dimensions.map((_, index) => index < node.path.length ? segmentLabel(node.path[index]) : ""),
      node.baseline, node.current, node.change, share === null ? "" : share,
      node.baselineRows, node.currentRows, node.baselineContributing, node.currentContributing];
  })];
}
