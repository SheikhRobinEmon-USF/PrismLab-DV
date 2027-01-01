"use client";

import { useEffect, useState } from "react";
import type { Row } from "./contracts";
import { number, Table } from "./controls";
import {
  analyze, compileNormalization, describeDenominator, finding, groupLabel, normalizationRows, overall, ratioWarnings,
  reconcile, relativeSpread, repeatsWithinGroups, sampleFinding, scales, seedNormalization, statusLabel, validateNormalization,
  type Group, type GroupResult, type GroupStats, type NormalizationSpec, type Rate,
} from "./normalization";
import { sampleFor, sampleLabel, significanceNote, summaryText } from "./sample";
import { csvCell, download } from "./persistence";
import { datasetRevision } from "./query";
import { ReliabilityBadge } from "./reliability-ui";
import { useWorkspace } from "./workspace";

type Outcome = {
  request: string; groups?: GroupStats[]; total?: GroupStats; check?: ReturnType<typeof reconcile>; error?: string;
};
type Inspection = { request: string; group: Group; rows?: Row[]; error?: string };

const plain = (value: number) => value.toLocaleString("en-US", { maximumSignificantDigits: 2, maximumFractionDigits: 20 });
const percent = (value: number) => (value * 100).toLocaleString("en-US", { maximumSignificantDigits: 2, maximumFractionDigits: 2 }) + "%";
const shiftText = (shift: number | null) => shift === null ? "" : shift > 0 ? ` (up ${shift})` : shift < 0 ? ` (down ${-shift})` : " (same)";
/** Rates keep four significant digits below 1, so tiny rates such as 0.000005 never display as 0. */
const rateNumber = (value: number | null | undefined) => value == null || !Number.isFinite(value) || Math.abs(value) >= 1 ? number(value)
  : value.toLocaleString("en-US", { maximumSignificantDigits: 4 });
const modeLabel = { sum: "Sum of rows", constant: "One value per group" } as const;
const sampleText = (rate: Rate) => !rate.sample ? "" : rate.sample.size === null ? sampleLabel(rate.sample.status)
  : `${number(rate.sample.size)} (${sampleLabel(rate.sample.status).toLowerCase()})`;
function excludedReason(rate: Rate) {
  return rate.status === "valid" ? "sample below minimum" : statusLabel(rate.status).toLowerCase();
}

export function NormalizationPanel() {
  const { project, updateProject, normalize } = useWorkspace();
  const [formError, setFormError] = useState("");
  const [outcome, setOutcome] = useState<Outcome>();
  const [inspection, setInspection] = useState<Inspection>();
  const dataset = project?.dataset;
  const query = project?.query;
  const applied = project?.normalization;

  const request = dataset && query && applied ? JSON.stringify([datasetRevision(dataset), applied, query.filters, query.timezone]) : "";
  const invalid = dataset && applied ? validateNormalization(dataset, applied) : null;
  useEffect(() => {
    if (!request || !applied || invalid) return;
    let active = true;
    void normalize(applied).then(({ groups, total }) => {
      if (active) setOutcome({ request, groups, total, check: reconcile(groups, total, applied) });
    }).catch(reason => { if (active) setOutcome({ request, error: reason instanceof Error ? reason.message : String(reason) }); });
    return () => { active = false; };
  }, [request, applied, invalid, normalize]);
  useEffect(() => {
    if (!inspection || inspection.rows || inspection.error || inspection.request !== request || !applied) return;
    let active = true;
    const { group } = inspection;
    void normalize(applied, group).then(({ records }) => {
      if (active) setInspection({ request, group, rows: records });
    }).catch(reason => { if (active) setInspection({ request, group, error: reason instanceof Error ? reason.message : String(reason) }); });
    return () => { active = false; };
  }, [inspection, request, applied, normalize]);

  if (!project || !dataset || !query) return null;
  const texts = dataset.columns.filter(column => column.type === "text");
  const numbers = dataset.columns.filter(column => column.type === "number");
  const form = applied ?? seedNormalization(dataset, query);
  const sample = sampleFor(project);
  const found = outcome?.request === request && !invalid ? outcome : undefined;
  const results = applied && found?.groups ? analyze(found.groups, applied, sample) : undefined;
  const current = found && { ...found, all: results && applied && found.total ? overall(results, found.total, applied) : undefined };
  const inspected = inspection?.request === request ? inspection : undefined;

  if (!form) {
    return <section className="panel normalization" aria-labelledby="normalization-title">
      <h2 id="normalization-title">Denominator sensitivity</h2>
      <p className="muted">Denominator sensitivity needs a text field to group by and at least two numeric fields.</p>
    </section>;
  }

  function apply(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!dataset) return;
    const fields = new FormData(event.currentTarget);
    const text = (name: string) => String(fields.get(name) ?? "");
    const mode = (name: string) => text(name) === "constant" ? "constant" as const : "sum" as const;
    const spec: NormalizationSpec = {
      dimension: text("dimension"), numerator: text("numerator"),
      denominators: [{ field: text("denominator-1"), mode: mode("mode-1") }, { field: text("denominator-2"), mode: mode("mode-2") }]
        .filter(item => item.field),
      scale: Number(text("scale")) as NormalizationSpec["scale"],
    };
    const problem = validateNormalization(dataset, spec);
    setFormError(problem ?? "");
    if (problem) return;
    setInspection(undefined);
    updateProject(previous => ({ ...previous, normalization: spec }));
  }

  function exportCsv() {
    if (!results || !current?.all || !applied) return;
    download("prismlab-denominators.csv", normalizationRows(results, current.all, applied, sample).map(row => row.map(csvCell).join(",")).join("\r\n"), "text/csv");
  }
  function exportDefinition() {
    if (!results || !current?.all || !current.check || !applied || !dataset || !query) return;
    const compiled = compileNormalization(dataset, applied, query.filters, query.timezone);
    download("prismlab-denominator-definition.json", JSON.stringify({
      dataset: { name: dataset.name, digest: dataset.digest, revision: datasetRevision(dataset), source: dataset.source, license: dataset.license },
      settings: applied, sample, filters: query.filters, timezone: query.timezone,
      calculation: {
        numerator: `SUM(${applied.numerator}) over the rows of each ${applied.dimension} group`,
        denominators: applied.denominators.map(item => ({
          field: item.field, mode: item.mode, label: describeDenominator(applied, item),
          value: item.mode === "sum" ? `SUM(${item.field}) over the same rows` : `The single ${item.field} value shared by every row of the group`,
        })),
        rate: `numerator / denominator × ${applied.scale}`,
        validity: [
          "Every row in the group has a valid numerator and denominator.",
          "A one-value-per-group denominator has exactly one distinct value in the group.",
          "No denominator value is negative and the denominator is not zero.",
          "Groups without a valid rate are shown but not ranked, and the overall rate is reported only when every group is valid.",
        ],
        ranking: "Highest first. Ties are ordered by group label, with Unknown last." +
          (sample.rankSufficientOnly ? " Rates below the minimum sample are not ranked." : ""),
        sample: `Sample size is ${sample.basis === "rows" ? "the number of source rows in the group" : "the rate's own denominator, which must be a whole count"}. ` +
          `A rate with fewer than ${sample.minimum} is flagged. ${significanceNote}`,
        missingGroups: "Missing or invalid group values form the Unknown group.",
      },
      overall: current.all, reconciliation: current.check,
      groups: results.map(result => ({ group: result.group, label: result.label, rows: result.rows, numerator: result.numerator,
        numeratorValidRows: result.numeratorValid, absoluteRank: result.absoluteRank, rates: result.rates })),
      sql: { groups: compiled.groups, total: compiled.total },
    }, null, 2), "application/json");
  }

  const warnings = applied ? ratioWarnings(applied) : [];
  const largest = results ? Math.max(0, ...results.map(result => Math.abs(result.numerator))) : 0;
  const rankings = applied && results ? [
    { title: `Absolute ${applied.numerator}`, items: results.map(result => ({ result, value: result.numerator, note: "" })), max: largest, excluded: [] as GroupResult[], index: -1 },
    ...applied.denominators.map((item, index) => {
      const ranked = results.filter(result => result.rates[index].rank !== null).sort((a, b) => a.rates[index].rank! - b.rates[index].rank!);
      return {
        title: describeDenominator(applied, item),
        items: ranked.map(result => ({ result, value: result.rates[index].rate!,
          note: shiftText(result.rates[index].shift) + (result.rates[index].sample?.status === "sufficient" ? "" : ", small sample") })),
        max: Math.max(0, ...ranked.map(result => Math.abs(result.rates[index].rate!))),
        excluded: results.filter(result => result.rates[index].rank === null),
        index,
      };
    }),
  ] : [];

  return <section className="panel normalization" aria-labelledby="normalization-title">
    <div className="section-title"><h2 id="normalization-title">Denominator sensitivity</h2><ReliabilityBadge /></div>
    <p className="muted">Compare the ranking of groups by an absolute total with their ranking per unit of up to two denominators.
      A rate is shown only when its denominator is complete and positive.</p>
    <form key={JSON.stringify([dataset.digest, form])} className="filter-form normalization-form" onSubmit={apply} aria-label="Denominator settings">
      <label>Rate group<select name="dimension" defaultValue={form.dimension}>
        {texts.map(column => <option key={column.name}>{column.name}</option>)}</select></label>
      <label>Rate numerator<select name="numerator" defaultValue={form.numerator}>
        {numbers.map(column => <option key={column.name}>{column.name}</option>)}</select></label>
      <label>First denominator<select name="denominator-1" defaultValue={form.denominators[0].field}>
        {numbers.map(column => <option key={column.name}>{column.name}</option>)}</select></label>
      <label>Denominator 1 values<select name="mode-1" defaultValue={form.denominators[0].mode}>
        <option value="sum">{modeLabel.sum}</option><option value="constant">{modeLabel.constant}</option></select></label>
      <label>Second denominator<select name="denominator-2" defaultValue={form.denominators[1]?.field ?? ""}>
        <option value="">None</option>{numbers.map(column => <option key={column.name}>{column.name}</option>)}</select></label>
      <label>Denominator 2 values<select name="mode-2" defaultValue={form.denominators[1]?.mode ?? "sum"}>
        <option value="sum">{modeLabel.sum}</option><option value="constant">{modeLabel.constant}</option></select></label>
      <label>Rate scale<select name="scale" defaultValue={String(form.scale)}>
        {scales.map(value => <option key={value} value={value}>{value === 1 ? "Per unit" : "Per " + value.toLocaleString("en-US")}</option>)}</select></label>
      <button type="submit" className="primary">Compare denominators</button>
    </form>
    {formError && <p role="alert" className="alert">{formError}</p>}
    {applied && invalid && <p role="alert" className="alert">These saved settings no longer match the dataset. {invalid}</p>}
    {applied && !invalid && !current && <p role="status">Comparing denominators</p>}
    {current?.error && <p role="alert" className="alert">Denominator comparison unavailable. {current.error}</p>}
    {applied && results && current?.all && current.check && current.groups && <>
      <div className="normalization-findings" aria-label="Denominator findings">
        {applied.denominators.map((item, index) => {
          const spread = relativeSpread(results, index);
          const warning = sampleFinding(results, applied, index, sample);
          return <p key={item.field + item.mode}>{finding(results, applied, index)}
            {spread !== null && ` The highest ranked rate is ${percent(spread)} above the lowest${spread < 0.01 ? ", a narrow gap that may not support a ranking" : ""}.`}
            {warning && " " + warning}</p>;
        })}
      </div>
      <p role="status" className="decomposition-check" data-state={current.check.reconciled ? "passed" : "review"}>
        {current.check.reconciled
          ? `Totals check passed: the groups add up to the overall total, including row counts (within ${plain(current.check.tolerance)}).`
          : `Totals check failed: the groups differ from the queried total by ${plain(current.check.discrepancy)}${current.check.rowsMatch ? "" : " and the row counts disagree"}.`}
      </p>
      {warnings.map(field => <p key={field} className="alert" role="note">{field} looks like a rate or an average. Summing it across rows is not additive, so choose a count or a total instead.</p>)}
      {applied.denominators.map((item, index) => item.mode === "sum" && repeatsWithinGroups(current.groups!, index) &&
        <p key={item.field} className="alert" role="note">{item.field} has one repeated value within every group. If it describes the group, such as a population, choose {modeLabel.constant} so it is not counted once per row.</p>)}
      <div role="group" aria-label="Sample check" className="sample-summary"><p>
        {applied.denominators.map((item, index) => (applied.denominators.length > 1 ? `${item.field}: ` : "") +
          summaryText(results.map(result => result.rates[index].sample!), sample.minimum, "rate") + " ").join("")}
        Sample size is {sample.basis === "rows" ? "the number of source rows in each group" : "each rate's denominator"}. {significanceNote}
      </p></div>
      <p className="muted">{query.filters.length ? query.filters.length === 1 ? "1 filter from this view applies." : `${query.filters.length} filters from this view apply.` : "No filters apply."}
        {" "}{number(current.all.rows)} rows in {number(results.length)} {applied.dimension} groups match.</p>
      <div className="button-row">
        <button type="button" onClick={exportCsv}>Export rates CSV</button>
        <button type="button" onClick={exportDefinition}>Export calculation definition</button>
      </div>
      {results.length > 0 && <div className="normalization-rankings">
        {rankings.map(ranking => <figure key={ranking.title} className="ranking">
          <figcaption>{ranking.title}</figcaption>
          <ol aria-label={"Ranking by " + ranking.title}>
            {ranking.items.map(({ result, value, note }) => <li key={JSON.stringify(result.group)}>
              <span className="ranking-label">{result.label}{note && <span className="segment-note">{note}</span>}</span>
              <span className="ranking-value">{ranking.index < 0 ? number(value) : rateNumber(value)}</span>
              <span className="ranking-bar" aria-hidden data-sign={Math.sign(value)} style={{ width: (ranking.max ? Math.round(100 * Math.abs(value) / ranking.max) : 0) + "%" }} />
            </li>)}
          </ol>
          {ranking.excluded.length > 0 && <p className="muted">Not ranked: {ranking.excluded.map(result =>
            `${result.label} (${excludedReason(result.rates[ranking.index])})`).join(", ")}.</p>}
        </figure>)}
      </div>}
      {results.length ? <div className="table-scroll decomposition-table normalization-table" role="region" tabIndex={0} aria-label="Denominator comparison">
        <table>
          <caption className="visually-hidden">Absolute {applied.numerator} and rates per denominator for each {applied.dimension} group</caption>
          <thead><tr>
            {[applied.dimension, "Rows", `Absolute ${applied.numerator}`, "Absolute rank"].map(label => <th scope="col" key={label}>{label}</th>)}
            {applied.denominators.flatMap((item, index) => [`Denominator ${index + 1}: ${item.field}`, describeDenominator(applied, item), `Rank ${index + 1}`, `Status ${index + 1}`, `Sample ${index + 1}`])
              .map(label => <th scope="col" key={label}>{label}</th>)}
            <th scope="col">Source</th>
          </tr></thead>
          <tbody>
            <tr data-level={0}>
              <th scope="row">All groups</th><td>{number(current.all.rows)}</td><td>{number(current.all.numerator)}</td><td>—</td>
              {current.all.rates.flatMap((rate, index) => [
                <td key={"d" + index}>{number(rate.denominator)}</td>, <td key={"r" + index}>{rateNumber(rate.rate)}</td>, <td key={"k" + index}>—</td>,
                <td key={"s" + index} data-status={rate.status}>{statusLabel(rate.status)}{rate.detail && <span className="segment-note"> {rate.detail}</span>}</td>,
                <td key={"n" + index}>—</td>])}
              <td>—</td>
            </tr>
            {results.map(result => <tr key={JSON.stringify(result.group)} data-level={1}
              aria-current={inspected && inspected.group === result.group ? "true" : undefined}>
              <th scope="row">{result.label}</th>
              <td>{number(result.rows)}</td><td>{number(result.numerator)}</td><td>{result.absoluteRank}</td>
              {result.rates.flatMap((rate, index) => [
                <td key={"d" + index}>{number(rate.denominator)}</td>, <td key={"r" + index}>{rateNumber(rate.rate)}</td>,
                <td key={"k" + index}>{rate.rank === null ? "Not ranked" : rate.rank + shiftText(rate.shift)}</td>,
                <td key={"s" + index} data-status={rate.status}>{statusLabel(rate.status)}{rate.detail && <span className="segment-note"> {rate.detail}</span>}</td>,
                <td key={"n" + index} data-sample={rate.sample?.status}>{sampleText(rate)}</td>])}
              <td><button type="button" className="cell-button" aria-label={"Inspect source rows for " + result.label}
                onClick={() => setInspection({ request, group: result.group })}>Inspect rows</button></td>
            </tr>)}
          </tbody>
        </table>
      </div> : <p className="muted">No rows match these filters.</p>}
      <p className="muted">Ranks run from highest to lowest. A rank shift compares a group&apos;s rate rank with its absolute rank.
        Rows marked missing have no valid {applied.dimension} value.</p>
      {inspected && <div className="decomposition-records">
        <h3>Source rows for {groupLabel(inspected.group)}</h3>
        <p className="muted">View filters and {applied.dimension} {inspected.group === null ? "is missing" : "= " + inspected.group}. Shows up to 100 rows.</p>
        {inspected.error ? <p role="alert" className="alert">{inspected.error}</p> : inspected.rows ?
          <Table label={"Source rows for " + groupLabel(inspected.group)} rows={inspected.rows} /> : <p role="status">Finding source rows</p>}
      </div>}
    </>}
  </section>;
}
