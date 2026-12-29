"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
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

/** Parameters that pin data rather than filter it: copied view links keep them and Reset leaves them alone. */
const pinned: Partial<Record<CaseSlug, readonly string[]>> = { warming: ["snapshot"] };

export function useSearchParam(name: string) {
  return new URLSearchParams(useSyncExternalStore(subscribe, readSearch, emptySearch)).get(name);
}

/** Build a share link from explicit values, including values that match the current defaults. */
export function shareUrl(anchor: string, values: Record<string, string>) {
  const url = new URL(window.location.href);
  url.search = new URLSearchParams(values).toString();
  url.hash = anchor;
  return url.href;
}

/** Copy text to the clipboard, falling back to a selected read-only field the reader can copy by hand. */
export function useClipboard() {
  const [status, setStatus] = useState("");
  const [manual, setManual] = useState("");
  const copy = useCallback(async (text: string, copied: string, fallback: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setManual("");
      setStatus(copied);
    } catch {
      setStatus(fallback);
      setManual(text);
    }
  }, []);
  const clear = useCallback((message = "") => { setManual(""); setStatus(message); }, []);
  return { status, manual, copy, clear };
}

export function ManualCopy({ label, value, multiline }: { label: string; value: string; multiline?: boolean }) {
  const field = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  useEffect(() => { field.current?.focus(); field.current?.select(); }, [value]);
  const select = (event: { target: HTMLInputElement | HTMLTextAreaElement }) => event.target.select();
  return multiline
    ? <textarea ref={field} aria-label={label} value={value} readOnly rows={4} onFocus={select} />
    : <input ref={field} aria-label={label} value={value} readOnly onFocus={select} />;
}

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
  const { status, manual, copy, clear } = useClipboard();
  function copyView() {
    const current = new URL(window.location.href).searchParams;
    const values: Record<string, string> = {};
    for (const key of [...(pinned[slug] ?? []), ...keys[slug]]) {
      const value = current.get(key);
      if (value !== null) values[key] = value;
    }
    void copy(shareUrl(anchor, values), "View link copied.", "Select and copy this view link.");
  }
  function reset() {
    updateView(Object.fromEntries(keys[slug].map(key => [key, null])));
    window.dispatchEvent(new Event(viewReset));
    clear("View reset.");
  }

  return <div className="view-actions">
    <div>
      <button type="button" aria-label="Copy view link" onClick={copyView}><Link2 size={16} aria-hidden />Copy link</button>
      <button type="button" aria-label="Reset view" onClick={reset} disabled={!hasView}><RotateCcw size={15} aria-hidden />Reset</button>
    </div>
    {manual && <ManualCopy label="View link" value={manual} />}
    <span role="status">{status}</span>
  </div>;
}
