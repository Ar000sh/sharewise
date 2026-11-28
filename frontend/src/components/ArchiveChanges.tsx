"use client";

import { useMemo } from "react";
import { archiveChanges, archiveName, type Archive } from "@/lib/archiveChanges";
import { amountToCents, formatEuro } from "@/lib/money";
import { RecordBrowser } from "./RecordBrowser";

export function ArchiveChanges({ archive, baseline }: { archive: Archive; baseline?: Archive }) {
  const comparison = useMemo(() => {
    try { return { rows: archiveChanges(archive, baseline), error: "" }; }
    catch { return { rows: [], error: "This archive's revision history could not be compared. The original records remain available." }; }
  }, [archive, baseline]);
  if (comparison.error) return <p role="alert" className="p-4">{comparison.error}</p>;
  return <div>
    <p className="p-4 text-sm">{baseline ? `Compared with archive ${baseline.version}. Filter Status by Edited, Added or Removed. Unchanged endpoints can still contain intermediate corrections.` : "First archive: no previous archive to compare. Expand an expense to see its retained revisions."}</p>
    <RecordBrowser label="Expense changes" records={comparison.rows.map(c => ({ ...c, title: c.expense.title, personId: c.expense.paidBy, person: archiveName(archive, c.expense.paidBy), date: c.expense.date, cents: amountToCents(c.expense.totalAmount), status: c.kind, searchText: c.revisions.map(r => r.title).join(" ") }))}>
      {rows => <ul className="divide-y divide-line">{rows.map(c => <li key={c.id} className="space-y-3 p-4 text-sm">
        <p><strong>{c.title}</strong> <span className="rounded border border-line px-2 py-1">{c.kind}</span></p>
        {c.fields.length > 0 && <dl className="space-y-2">{c.fields.map(f => <div key={f.label} className="rounded bg-soft p-3">
          <dt className="font-semibold">{f.label}</dt><dd className="break-words">Before: {f.before}</dd><dd className="break-words">After: {f.after}</dd>
        </div>)}</dl>}
        <details><summary className="cursor-pointer text-accent">Revision history ({c.revisions.length})</summary>
          <ol className="mt-2 space-y-3">{c.revisions.map((r, i) => <li key={r.id} className="break-words">
            <p className="font-semibold">Revision {i + 1}: {r.title} - {formatEuro(amountToCents(r.totalAmount))}</p>
            <p>{r.status} · Recorded {new Date(r.createdAt).toLocaleString()} by {archiveName(archive, r.recordedBy)}</p>
            <p className="text-xs text-muted">Reference: {r.id}</p>
          </li>)}</ol>
        </details>
      </li>)}</ul>}
    </RecordBrowser>
  </div>;
}
