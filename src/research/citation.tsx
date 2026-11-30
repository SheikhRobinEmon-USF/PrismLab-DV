"use client";

import { useEffect, useRef } from "react";
import { ArrowDownToLine, ArrowUpRight, Quote } from "lucide-react";
import { asset } from "../assets";
import { archiveRoot, citationAnchor, trailingMean, type WarmingRevision } from "./archive";
import { ManualCopy, shareUrl, useClipboard } from "./view-state";
import type { TemperatureData } from "./temperature";

export type CitationState = { record?: WarmingRevision; pinned: boolean };

const longDate = (iso: string) => new Date(iso + "T12:00:00Z").toLocaleDateString("en-US", {
  year: "numeric", month: "long", day: "numeric", timeZone: "UTC",
});

/** The link a citation carries: the pinned revision plus the filters that frame the finding, stated explicitly. */
export function citationUrl(record: WarmingRevision) {
  return shareUrl(citationAnchor, { snapshot: record.id, year: String(record.finding.endYear), range: "All years" });
}

export function citationText(record: WarmingRevision, url: string) {
  return `${record.source.name}, retrieved ${record.source.retrieved}, via PrismLab, A hotter planet. ` +
    `${record.finding.measure}, ${record.finding.window[0]}–${record.finding.window[1]}: ${record.finding.display} ` +
    `relative to ${record.baseline}. Revision ${record.id}. ${url}`;
}

export function evidenceFilename(record: WarmingRevision) {
  return `nasa-gistemp-${record.id}-through-${record.finding.endYear}.csv`;
}

export function Citation({ citation, rows }: { citation: CitationState; rows: TemperatureData["rows"] }) {
  const card = useRef<HTMLElement>(null);
  const { status, manual, copy } = useClipboard();
  useEffect(() => {
    if (window.location.hash !== "#" + citationAnchor || !card.current) return;
    card.current.scrollIntoView({ block: "start" });
    card.current.focus({ preventScroll: true });
  }, []);
  const { record, pinned } = citation;

  if (!record) {
    return <section ref={card} id={citationAnchor} tabIndex={-1} className="case-citation" aria-labelledby="citation-title">
      <h2 id="citation-title"><Quote size={18} aria-hidden />Cite this finding</h2>
      <p>This dataset has no archived revision yet, so a stable citation link is unavailable.</p>
    </section>;
  }

  const url = citationUrl(record);
  const current = trailingMean(rows, record.finding.endYear);
  const drift = current && current.display !== record.finding.display;
  return <section ref={card} id={citationAnchor} tabIndex={-1} className="case-citation" aria-labelledby="citation-title">
    <div className="case-citation-head">
      <h2 id="citation-title"><Quote size={18} aria-hidden />Cite this finding</h2>
      <span className="case-citation-status" data-pinned={pinned}>{pinned ? "Pinned revision" : "Latest data, archived"}</span>
    </div>
    <p className="case-citation-finding"><strong>{record.finding.display}</strong> {record.finding.text}</p>
    {drift && <p className="case-citation-note">
      The current method gives {current.display}. The value published with this revision is preserved above.
    </p>}
    <dl>
      <div><dt>Data date</dt><dd>Retrieved {longDate(record.source.retrieved)}, annual values {record.coverage[0]}–{record.coverage[1]}</dd></div>
      <div><dt>Source</dt><dd><a href={record.source.page} target="_blank" rel="noreferrer">{record.source.name} <ArrowUpRight size={13} aria-hidden /></a></dd></div>
      <div><dt>Baseline</dt><dd>{record.baseline} mean</dd></div>
      <div><dt>Revision</dt><dd><code>{record.id}</code></dd></div>
      <div className="case-citation-link"><dt>Stable link</dt><dd><a href={url}>{url}</a></dd></div>
    </dl>
    <div className="case-citation-actions">
      <button type="button" onClick={() => void copy(citationText(record, url), "Citation copied.", "Select and copy this citation.")}>
        <Quote size={15} aria-hidden />Copy citation
      </button>
      <a href={asset(archiveRoot + record.evidence.path)} download={evidenceFilename(record)}>
        <ArrowDownToLine size={15} aria-hidden />Evidence CSV
      </a>
    </div>
    {manual && <ManualCopy label="Citation text" value={manual} multiline />}
    <span role="status">{status}</span>
  </section>;
}
