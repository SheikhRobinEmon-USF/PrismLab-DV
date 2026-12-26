"use client";

import { useEffect, useState } from "react";
import type { Row } from "./contracts";
import { number, Table } from "./controls";
import {
  buildTree, compileDecomposition, decompositionRows, defaultPeriods, describeDecomposition, reconcile, seedDecomposition,
  segmentLabel, shareOfChange, sharedFilters, validateDecomposition,
  type DecompositionNode, type DecompositionSpec, type Segment,
} from "./decomposition";
import { csvCell, download } from "./persistence";
import { datasetRevision } from "./query";
import { ReliabilityBadge } from "./reliability-ui";
import { useWorkspace } from "./workspace";

type Outcome = { request: string; tree?: DecompositionNode; check?: ReturnType<typeof reconcile>; error?: string };
type Inspection = { request: string; path: Segment[]; rows?: Row[]; error?: string };

const signed = (value: number | null | undefined) => value == null ? "—" : (value > 0 ? "+" : value < 0 ? "−" : "") + number(Math.abs(value));
const percent = (value: number | null) => value === null ? "—" :
  (value > 0 ? "+" : value < 0 ? "−" : "") + Math.abs(value * 100).toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + "%";
const plain = (value: number) => value.toLocaleString("en-US", { maximumSignificantDigits: 2, maximumFractionDigits: 20 });
const pathLabel = (path: Segment[]) => path.length ? path.map(segmentLabel).join(" › ") : "All segments";

export function DecompositionPanel() {
  const { project, updateProject, decompose, dateRange } = useWorkspace();
  const [draft, setDraft] = useState<{ digest: string; spec?: DecompositionSpec }>();
  const [formError, setFormError] = useState("");
  const [outcome, setOutcome] = useState<Outcome>();
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [inspection, setInspection] = useState<Inspection>();
  const dataset = project?.dataset;
  const query = project?.query;
  const applied = project?.decomposition;
  const seed = dataset && query ? seedDecomposition(dataset, query) : null;

  // Suggest settings from the current view and the observed date range until the reader applies their own.
  const seedKey = seed ? JSON.stringify(seed) : "";
  const digest = dataset?.digest;
  const needsDraft = !!digest && !applied && !!seedKey && draft?.digest !== digest;
  useEffect(() => {
    if (!needsDraft || !digest) return;
    const suggested = JSON.parse(seedKey) as Omit<DecompositionSpec, "baseline" | "current">;
    let active = true;
    void dateRange(suggested.period).then(range => {
      if (active) setDraft({ digest, spec: range ? { ...suggested, ...defaultPeriods(range.earliest, range.latest) } : undefined });
    }).catch(() => { if (active) setDraft({ digest }); });
    return () => { active = false; };
  }, [needsDraft, digest, seedKey, dateRange]);

  const filters = query && applied ? sharedFilters(query, applied) : [];
  const request = dataset && query && applied ? JSON.stringify([datasetRevision(dataset), applied, filters, query.timezone]) : "";
  const invalid = dataset && applied ? validateDecomposition(dataset, applied) : null;
  useEffect(() => {
    if (!request || !applied || invalid) return;
    let active = true;
    void decompose(applied).then(({ leaves, total }) => {
      const tree = buildTree(leaves, applied.dimensions.length);
      if (active) setOutcome({ request, tree, check: reconcile(tree, total) });
    }).catch(reason => { if (active) setOutcome({ request, error: reason instanceof Error ? reason.message : String(reason) }); });
    return () => { active = false; };
  }, [request, applied, invalid, decompose]);
  useEffect(() => {
    if (!inspection || inspection.rows || inspection.error || inspection.request !== request || !applied) return;
    let active = true;
    const { path } = inspection;
    void decompose(applied, path).then(({ records }) => {
      if (active) setInspection({ request, path, rows: records });
    }).catch(reason => { if (active) setInspection({ request, path, error: reason instanceof Error ? reason.message : String(reason) }); });
    return () => { active = false; };
  }, [inspection, request, applied, decompose]);

  if (!project || !dataset || !query) return null;
  const dates = dataset.columns.filter(column => column.type === "date");
  const texts = dataset.columns.filter(column => column.type === "text");
  const numbers = dataset.columns.filter(column => column.type === "number");
  const form = applied ?? (draft?.digest === dataset.digest ? draft.spec : undefined);
  const current = outcome?.request === request ? outcome : undefined;
  const tree = !invalid ? current?.tree : undefined;
  const inspected = inspection?.request === request ? inspection : undefined;

  if (!dates.length || !texts.length) {
    return <section className="panel decomposition" aria-labelledby="decomposition-title">
      <h2 id="decomposition-title">Driver decomposition</h2>
      <p className="muted">Decomposition needs a date field for the periods and a text field to group by.</p>
    </section>;
  }

  function apply(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!dataset) return;
    const fields = new FormData(event.currentTarget);
    const text = (name: string) => String(fields.get(name) ?? "");
    const spec: DecompositionSpec = {
      aggregate: text("aggregate") === "count" ? "count" : "sum", measure: text("measure"), period: text("period"),
      baseline: { start: text("baseline-start"), end: text("baseline-end") },
      current: { start: text("current-start"), end: text("current-end") },
      dimensions: [text("dimension-1"), text("dimension-2")].filter(Boolean),
    };
    const problem = validateDecomposition(dataset, spec);
    setFormError(problem ?? "");
    if (problem) return;
    setExpanded(new Set()); setInspection(undefined);
    updateProject(previous => ({ ...previous, decomposition: spec }));
  }

  function exportCsv() {
    if (!tree || !applied) return;
    download("prismlab-decomposition.csv", decompositionRows(tree, applied).map(row => row.map(csvCell).join(",")).join("\r\n"), "text/csv");
  }
  function exportContext() {
    if (!tree || !applied || !current?.check || !dataset || !query) return;
    const compiled = compileDecomposition(dataset, applied, filters, query.timezone);
    download("prismlab-decomposition-context.json", JSON.stringify({
      dataset: { name: dataset.name, digest: dataset.digest, revision: datasetRevision(dataset), source: dataset.source, license: dataset.license },
      method: describeDecomposition(applied), settings: applied, sharedFilters: filters, timezone: query.timezone,
      periods: "Inclusive calendar days in the analysis timezone",
      missingValues: "Missing or invalid measures add nothing to a sum and are not counted. Missing or invalid segments are grouped as Unknown.",
      interpretation: "Descriptive contribution to an additive total. It does not identify causes.",
      totals: { baseline: tree.baseline, current: tree.current, change: tree.change, baselineRows: tree.baselineRows, currentRows: tree.currentRows },
      reconciliation: current.check, sql: { leaves: compiled.leaves, total: compiled.total },
    }, null, 2), "application/json");
  }

  const rows: DecompositionNode[] = [];
  if (tree) {
    rows.push(tree);
    for (const child of tree.children) {
      rows.push(child);
      if (expanded.has(child.id)) rows.push(...child.children);
    }
  }
  // One scale for every visible bar, so lengths compare across levels.
  const largest = Math.max(0, ...rows.map(row => Math.abs(row.change)));
  const missingMeasures = tree && applied?.measure
    ? tree.baselineRows + tree.currentRows - tree.baselineContributing - tree.currentContributing : 0;

  return <section className="panel decomposition" aria-labelledby="decomposition-title">
    <div className="section-title"><h2 id="decomposition-title">Driver decomposition</h2><ReliabilityBadge /></div>
    <p className="muted">Split the change in a sum or count between two periods across up to two dimensions.
      This shows how the change adds up, not what caused it.</p>
    {form ? <form key={JSON.stringify([dataset.digest, form])} className="filter-form decomposition-form" onSubmit={apply} aria-label="Decomposition settings">
      <label>Decomposition aggregation<select name="aggregate" defaultValue={form.aggregate}>
        <option value="sum">Sum</option><option value="count">Count</option></select></label>
      <label>Decomposition measure<select name="measure" defaultValue={form.measure}>
        <option value="">All records (count only)</option>
        {numbers.map(column => <option key={column.name}>{column.name}</option>)}</select></label>
      <label>Period field<select name="period" defaultValue={form.period}>
        {dates.map(column => <option key={column.name}>{column.name}</option>)}</select></label>
      <label>Baseline from<input type="date" name="baseline-start" required defaultValue={form.baseline.start} /></label>
      <label>Baseline to<input type="date" name="baseline-end" required defaultValue={form.baseline.end} /></label>
      <label>Current from<input type="date" name="current-start" required defaultValue={form.current.start} /></label>
      <label>Current to<input type="date" name="current-end" required defaultValue={form.current.end} /></label>
      <label>First dimension<select name="dimension-1" defaultValue={form.dimensions[0]}>
        {texts.map(column => <option key={column.name}>{column.name}</option>)}</select></label>
      <label>Second dimension<select name="dimension-2" defaultValue={form.dimensions[1] ?? ""}>
        <option value="">None</option>{texts.map(column => <option key={column.name}>{column.name}</option>)}</select></label>
      <button type="submit" className="primary">Decompose change</button>
    </form> : draft?.digest === dataset.digest
      ? <p className="muted">No valid dates were found in {seed?.period ?? "the date field"}, so periods cannot be suggested.</p>
      : <p role="status">Finding the date range</p>}
    {formError && <p role="alert" className="alert">{formError}</p>}
    {applied && invalid && <p role="alert" className="alert">These saved settings no longer match the dataset. {invalid}</p>}
    {applied && !invalid && !current && <p role="status">Decomposing change</p>}
    {current?.error && <p role="alert" className="alert">Decomposition unavailable. {current.error}</p>}
    {tree && applied && current?.check && <>
      <div className="metrics decomposition-metrics" aria-label="Decomposition summary">
        <div className="metric"><span>Baseline {applied.baseline.start} to {applied.baseline.end}</span><strong>{number(tree.baseline)}</strong></div>
        <div className="metric"><span>Current {applied.current.start} to {applied.current.end}</span><strong>{number(tree.current)}</strong></div>
        <div className="metric"><span>Net change · {describeDecomposition(applied)}</span><strong>{signed(tree.change)}</strong></div>
      </div>
      <p role="status" className="decomposition-check" data-state={current.check.reconciled ? "passed" : "review"}>
        {current.check.reconciled
          ? `Reconciled: every level adds up to its parent and to the independently queried total (tolerance ${plain(current.check.tolerance)}).`
          : `Review required: the segments differ from the queried total by ${plain(current.check.discrepancy)}${current.check.rowsMatch ? "" : " and the row counts disagree"}.`}
      </p>
      <p className="muted">{filters.length ? filters.length === 1 ? "1 shared filter from this view applies to both periods." : `${filters.length} shared filters from this view apply to both periods.` : "No shared filters apply."}
        {" "}{number(tree.baselineRows)} baseline and {number(tree.currentRows)} current rows match.
        {missingMeasures > 0 && ` ${number(missingMeasures)} of them have no valid ${applied.measure} value and add nothing.`}</p>
      <div className="button-row">
        <button type="button" onClick={exportCsv}>Export decomposition CSV</button>
        <button type="button" onClick={exportContext}>Export query context</button>
      </div>
      {tree.children.length ? <div className="table-scroll decomposition-table" role="region" tabIndex={0} aria-label="Contribution tree">
        <table>
          <caption className="visually-hidden">Contribution of each {applied.dimensions.join(" and ")} segment to the change in {describeDecomposition(applied).toLowerCase()}, ranked by absolute change</caption>
          <thead><tr>{["Segment", "Rank", "Baseline", "Current", "Change", "Share of net change", "Rows", "Source"].map(label => <th scope="col" key={label}>{label}</th>)}</tr></thead>
          <tbody>{rows.map(node => {
            const siblings = node.level === 0 ? [node] : node.level === 1 ? tree.children : rows.find(row => row.id === JSON.stringify(node.path.slice(0, 1)))!.children;
            const width = largest ? Math.round(100 * Math.abs(node.change) / largest) : 0;
            const open = expanded.has(node.id);
            return <tr key={node.id} data-level={node.level} aria-current={inspected && JSON.stringify(inspected.path) === JSON.stringify(node.path) ? "true" : undefined}>
              <th scope="row"><span className="segment" style={{ paddingInlineStart: `${node.level > 1 ? 1.6 : 0}rem` }}>
                {node.level === 1 && node.children.length > 0 && <button type="button" className="disclosure" aria-expanded={open}
                  aria-label={(open ? "Collapse " : "Expand ") + node.label} onClick={() => setExpanded(previous => {
                    const next = new Set(previous);
                    if (open) next.delete(node.id); else next.add(node.id);
                    return next;
                  })}>{open ? "−" : "+"}</button>}
                {node.level > 1 && <span className="visually-hidden">{segmentLabel(node.path[0])}, </span>}
                {node.level === 0 ? "All segments" : node.label}
                {node.path.at(-1) === null && <span className="segment-note"> (missing)</span>}
              </span></th>
              <td>{node.level === 0 ? "—" : siblings.indexOf(node) + 1}</td>
              <td>{number(node.baseline)}</td><td>{number(node.current)}</td>
              <td><span className="change" data-sign={Math.sign(node.change)}>{signed(node.change)}
                <span className="change-bar" aria-hidden style={{ width: width + "%" }} /></span></td>
              <td>{percent(shareOfChange(node, tree))}</td>
              <td>{number(node.baselineRows)} → {number(node.currentRows)}</td>
              <td><button type="button" className="cell-button" aria-label={"Inspect source rows for " + pathLabel(node.path)}
                onClick={() => setInspection({ request, path: node.path })}>Inspect rows</button></td>
            </tr>;
          })}</tbody>
        </table>
      </div> : <p className="muted">No rows fall in either period with these filters.</p>}
      <p className="muted">Shares can exceed 100% or be negative when segments move in opposite directions. Rows marked missing have no valid {applied.dimensions.join(" or ")} value.</p>
      {inspected && <div className="decomposition-records">
        <h3>Source rows · {pathLabel(inspected.path)}</h3>
        <p className="muted">Shared filters, both periods{inspected.path.length ? ", and " + inspected.path.map((segment, index) =>
          `${applied.dimensions[index]} ${segment === null ? "is missing" : "= " + segment}`).join(", ") : ""}. Shows up to 100 rows.</p>
        {inspected.error ? <p role="alert" className="alert">{inspected.error}</p> : inspected.rows ?
          <Table label={"Source rows for " + pathLabel(inspected.path)} rows={inspected.rows} /> : <p role="status">Finding source rows</p>}
      </div>}
    </>}
  </section>;
}
