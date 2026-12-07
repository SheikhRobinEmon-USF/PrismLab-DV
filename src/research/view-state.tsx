"use client";

import { useCallback, useState, useSyncExternalStore } from "react";
import { Link2, RotateCcw } from "lucide-react";
import type { CaseSlug } from "./cases";

const changed = "prismlab-view-change";
export const viewReset = "prismlab-view-reset";
const keys: Record<CaseSlug, readonly string[]> = {
  "grid-atlas": ["year", "area", "unit", "region", "ranking", "view", "series", "fuel"],
  "warming": ["year", "range", "month", "threshold", "breach", "exception-decade"],
  "digital-divide": ["year", "economy", "region", "ranking"],
  "transit-recovery": ["month", "mode", "measure"],
  "seismic-atlas": ["year", "magnitude", "event"],
};

function subscribe(callback: () => void) {
  window.addEventListener(changed, callback);
  window.addEventListener("popstate", callback);
  return () => {
    window.removeEventListener(changed, callback);
    window.removeEventListener("popstate", callback);
  };
}

function readSearch() { return window.location.search; }
function emptySearch() { return ""; }

function updateView(updates: Record<string, string | null>) {
  const url = new URL(window.location.href);
  for (const [name, value] of Object.entries(updates)) {
    if (value === null) url.searchParams.delete(name);
    else url.searchParams.set(name, value);
  }
  if (url.href !== window.location.href) {
    window.history.replaceState(window.history.state, "", url.href);
    window.dispatchEvent(new Event(changed));
  }
}

export function useViewChoice<T extends string>(key: string, fallback: T, accepts: readonly string[] | ((value: string) => boolean)) {
  const search = useSyncExternalStore(subscribe, readSearch, emptySearch);
  const candidate = new URLSearchParams(search).get(key);
  const value = candidate !== null && (typeof accepts === "function" ? accepts(candidate) : accepts.includes(candidate))
    ? candidate as T : fallback;
  const set = useCallback((next: T) => updateView({ [key]: next === fallback ? null : next }), [key, fallback]);
  return [value, set] as const;
}

const examples: Record<CaseSlug, { label: string; options: Record<string, string> }> = {
  "grid-atlas": { label: "See Brazil’s 2025 mix", options: { area: "BRA", year: "2025" } },
  "warming": { label: "Inspect the record year", options: { year: "2024", range: "Since 1970", month: "Feb" } },
  "digital-divide": { label: "Compare Kenya with the world", options: { economy: "KEN", year: "2024" } },
  "transit-recovery": { label: "Inspect April 2020", options: { month: "2020-04", mode: "subway" } },
  "seismic-atlas": { label: "Explore 2025 at magnitude 7+", options: { year: "2025", magnitude: "7.0" } },
};

export function GuidedView({ slug, anchor }: { slug: CaseSlug; anchor: string }) {
  const example = examples[slug];
  return <button type="button" className="guided-view" onClick={() => {
    updateView({ ...Object.fromEntries(keys[slug].map(key => [key, null])), ...example.options });
    window.dispatchEvent(new Event(viewReset));
    const section = document.getElementById(anchor);
    section?.focus({ preventScroll: true });
    section?.scrollIntoView({ block: "start" });
  }}>{example.label}</button>;
}

export function ViewActions({ slug, anchor }: { slug: CaseSlug; anchor: string }) {
  const search = useSyncExternalStore(subscribe, readSearch, emptySearch);
  const hasView = keys[slug].some(key => new URLSearchParams(search).has(key));
  const [status, setStatus] = useState("");
  const [manual, setManual] = useState("");
  async function copy() {
    const url = new URL(window.location.href);
    url.hash = anchor;
    const params = new URLSearchParams();
    for (const key of keys[slug]) {
      const value = url.searchParams.get(key);
      if (value !== null) params.set(key, value);
    }
    url.search = params.toString();
    try {
      await navigator.clipboard.writeText(url.href);
      setManual("");
      setStatus("View link copied.");
    } catch {
      setStatus("Select and copy this view link.");
      setManual(url.href);
    }
  }
  function reset() {
    updateView(Object.fromEntries(keys[slug].map(key => [key, null])));
    window.dispatchEvent(new Event(viewReset));
    setManual("");
    setStatus("View reset.");
  }

  return <div className="view-actions">
    <div>
      <button type="button" aria-label="Copy view link" onClick={() => void copy()}><Link2 size={16} aria-hidden />Copy link</button>
      <button type="button" aria-label="Reset view" onClick={reset} disabled={!hasView}><RotateCcw size={15} aria-hidden />Reset</button>
    </div>
    {manual && <input aria-label="View link" value={manual} readOnly onFocus={event => event.target.select()} />}
    <span role="status">{status}</span>
  </div>;
}
