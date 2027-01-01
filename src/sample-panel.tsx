"use client";

import { useState } from "react";
import type { Project, Result } from "./contracts";
import { describe } from "./query";
import { defaultSample, isRateQuery, pointSample, sampleFor, significanceNote, summaryText, type SampleSettings } from "./sample";

/** Settings for the small-sample guardrail, shared by chart averages and denominator rates. */
export function SamplePanel({ project, result, onChange }: {
  project: Project; result: Result; onChange: (sample?: SampleSettings) => void;
}) {
  const settings = sampleFor(project);
  const [error, setError] = useState("");
  const rate = isRateQuery(project.query);
  return <section className="panel sample-panel" aria-labelledby="sample-title">
    <div className="section-title"><h2 id="sample-title">Minimum sample</h2>
      {project.sample && <button type="button" onClick={() => { setError(""); onChange(); }}>Reset to {defaultSample.minimum}</button>}
    </div>
    <p className="muted">Averages and rates built from few observations are flagged. This applies to chart averages and to denominator sensitivity.</p>
    <form key={JSON.stringify(settings)} className="filter-form" aria-label="Minimum sample settings" onSubmit={event => {
      event.preventDefault();
      const fields = new FormData(event.currentTarget);
      const minimum = Number(String(fields.get("minimum") ?? "").trim());
      if (!Number.isInteger(minimum) || minimum < 1 || minimum > 1_000_000_000) {
        setError("Enter a whole number of at least 1.");
        return;
      }
      setError("");
      onChange({ minimum, basis: fields.get("basis") === "denominator" ? "denominator" : "rows", rankSufficientOnly: fields.get("rank") === "on" });
    }}>
      <label>Minimum sample size<input name="minimum" type="number" inputMode="numeric" required defaultValue={settings.minimum} /></label>
      <label>Sample for group rates<select name="basis" defaultValue={settings.basis}>
        <option value="rows">Source rows in the group</option>
        <option value="denominator">The rate&apos;s denominator</option>
      </select></label>
      <label className="check"><input name="rank" type="checkbox" defaultChecked={settings.rankSufficientOnly} /> Rank only rates that meet the minimum</label>
      <button type="submit">Apply minimum</button>
    </form>
    {error && <p role="alert" className="alert">{error}</p>}
    <p role="status" className="sample-summary">
      {rate
        ? summaryText(result.points.map(point => pointSample(point, settings.minimum)), settings.minimum, "chart average")
        : `The chart shows ${describe(project.query).toLowerCase()}, which is not an average, so no sample check applies to it.`}
    </p>
    <p className="muted">For an average, the sample is its number of valid values. Use the rate&apos;s denominator when each row already counts many
      observations, such as orders or visitors. {significanceNote}</p>
  </section>;
}
