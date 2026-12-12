"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { defaultQualityRules, evaluateQuality, type QualityInput, type QualityRules } from "./reliability";

const QualityContext = createContext<{ checks: ReturnType<typeof evaluateQuality> | null; unavailable: boolean } | null>(null);

export function ReliabilityScope({ input, unavailable = false, settings, onConfigure, fields, children }: {
  input?: QualityInput; unavailable?: boolean; settings?: QualityRules; onConfigure?: (rules: QualityRules) => void;
  fields?: ReactNode; children: ReactNode;
}) {
  const [localRules, setRules] = useState(defaultQualityRules);
  const rules = settings ?? localRules;
  const [now, setNow] = useState<number>();
  useEffect(() => { const timer = setTimeout(() => setNow(Date.now()), 0); return () => clearTimeout(timer); }, []);
  const checks = input && now !== undefined ? evaluateQuality(input, rules, now) : null;


  return <QualityContext.Provider value={{ checks, unavailable }}>
    <details id="data-reliability" className="reliability-report">
      <summary><strong>Data reliability</strong><QualityStatus /></summary>
      <p>These checks cover the source dataset. Chart filters change the view.</p>
      {checks && <dl>{checks.map(check => <div key={check.label}>
        <dt>{check.label} <span className="reliability-state" data-state={check.state}>
          {check.state === "passed" ? "Passed" : check.state === "review" ? "Review required" : "Not checked"}
        </span></dt><dd>{check.detail}</dd>
      </div>)}</dl>}
      {fields}
      <form key={`${rules.maxMissingPercent}:${rules.maxAgeDays}`} className="reliability-rules" onSubmit={event => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        const maxMissingPercent = Number(fields.get("missing"));
        const maxAgeDays = Number(fields.get("age"));
        const next = { maxMissingPercent, maxAgeDays };
        if (onConfigure) onConfigure(next);
        else setRules(next);
      }}>
        <label>Maximum missing values (%)<input type="number" name="missing" min="0" max="100" required
          defaultValue={rules.maxMissingPercent} /></label>
        <label>Maximum age (days)<input type="number" name="age" min="0" max="36500" required
          defaultValue={rules.maxAgeDays} /></label>
        <button type="submit">Apply quality rules</button>
      </form>
    </details>
    {children}
  </QualityContext.Provider>;
}

function QualityStatus() {
  const quality = useContext(QualityContext);
  const checks = quality?.checks;
  const state = quality?.unavailable || checks?.some(check => check.state === "review") ? "review" :
    !checks ? "pending" : checks.some(check => check.state === "unchecked") ? "unchecked" : "passed";
  return <span className="reliability-state" data-state={state}>{{
    review: "Review required", pending: "Checking data", unchecked: "Partially checked", passed: "Checks passed",
  }[state]}</span>;
}

export function ReliabilityBadge({ unavailable = false }: { unavailable?: boolean }) {
  const quality = useContext(QualityContext);
  if (!quality && !unavailable) return null;
  return <a className="reliability-badge" href="#data-reliability" onClick={() => {
    const report = document.getElementById("data-reliability");
    if (report instanceof HTMLDetailsElement) report.open = true;
  }}>Data reliability <span aria-hidden>·</span> {unavailable ? "Source revision unavailable" : <QualityStatus />}</a>;
}
