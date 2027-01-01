"use client";

import { number } from "./controls";
import type { Project, Result, Threshold } from "./contracts";
import { describe } from "./query";
import { activeThreshold, thresholdCounts, thresholdScope } from "./threshold";

export function ThresholdPanel({ project, result, onChange }: {
  project: Project; result: Result; onChange: (rule?: Threshold) => void;
}) {
  const rule = activeThreshold(project);
  const counts = rule && thresholdCounts(result.points, rule);
  const unit = project.query.unit ? " " + project.query.unit : "";
  return <section className="panel threshold-panel" aria-label="Decision threshold">
    <div className="section-title"><h2>Decision threshold</h2>
      {project.threshold && <button type="button" onClick={() => onChange()}>Clear threshold</button>}
    </div>
    <p className="muted">Check {describe(project.query).toLowerCase()} for each group in the current filtered view.</p>
    <form key={JSON.stringify(project.threshold)} className="filter-form" onSubmit={event => {
      event.preventDefault();
      const fields = new FormData(event.currentTarget);
      const value = String(fields.get("target") ?? "").trim();
      const target = Number(value);
      const operator = fields.get("operator");
      if (value && Number.isFinite(target) && (operator === "at_least" || operator === "at_most")) {
        onChange({ operator, target, scope: thresholdScope(project) });
      }
    }}>
      <label>Rule<select name="operator" defaultValue={project.threshold?.operator ?? "at_least"}>
        <option value="at_least">At least (≥)</option>
        <option value="at_most">At most (≤)</option>
      </select></label>
      <label>Threshold{unit && " (" + project.query.unit + ")"}<input name="target" type="number" step="any" required
        defaultValue={project.threshold?.target} /></label>
      <button type="submit">Apply threshold</button>
    </form>
    {project.threshold && !rule && <p role="status">This rule is paused because the analysis definition changed. Review the threshold and apply it to the current analysis.</p>}
    {rule && counts && <div role="status" className="threshold-summary">
      <p><strong>{rule.operator === "at_least" ? "At least" : "At most"} {rule.target}{unit}</strong></p>
      <p>Meet the rule: <strong>{number(counts.meets)}</strong>. Outside the rule: <strong>{number(counts.outside)}</strong>. Without a value: <strong>{number(counts.unavailable)}</strong>.</p>
      {result.truncated && <p>Counts cover the first {number(result.points.length)} ordered groups shown.</p>}
    </div>}
  </section>;
}
