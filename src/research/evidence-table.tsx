"use client";

import { useState } from "react";
import { ChevronDown, Table2 } from "lucide-react";

export type Evidence = {
  caption: string;
  columns: readonly string[];
  rows: ReadonlyArray<ReadonlyArray<string | number | null | undefined>>;
};

export function EvidenceTable({ evidence }: { evidence: Evidence }) {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(0);
  const pageSize = 12;
  const pageCount = Math.max(1, Math.ceil(evidence.rows.length / pageSize));
  const index = Math.min(page, pageCount - 1);
  const offset = index * pageSize;
  const visible = open ? evidence.rows.slice(offset, offset + pageSize) : [];

  return <details className="evidence-table" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary><Table2 size={16} aria-hidden />View data table<ChevronDown size={15} aria-hidden /></summary>
    {open && (evidence.rows.length ? <>
      <div className="evidence-scroll" role="region" tabIndex={0} aria-label={evidence.caption}>
        <table><caption>{evidence.caption}</caption>
          <thead><tr>{evidence.columns.map(label => <th scope="col" key={label}>{label}</th>)}</tr></thead>
          <tbody>{visible.map((row, rowIndex) => <tr key={offset + rowIndex}>{row.map((cell, index) => index === 0
            ? <th scope="row" key={index}>{cell ?? "—"}</th>
            : <td key={index}>{cell ?? "—"}</td>)}</tr>)}</tbody>
        </table>
      </div>
      {pageCount > 1 && <div className="evidence-pagination">
        <span role="status">{offset + 1}–{offset + visible.length} of {evidence.rows.length.toLocaleString("en-US")} rows</span>
        <button type="button" disabled={index === 0} onClick={() => setPage(index - 1)}>Previous rows</button>
        <button type="button" disabled={index + 1 >= pageCount} onClick={() => setPage(index + 1)}>Next rows</button>
      </div>}
    </> : <p>No data matches this view.</p>)}
  </details>;
}
