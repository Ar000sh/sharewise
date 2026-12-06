"use client";

import { useMemo } from "react";
import { archiveChanges, archiveName, type Archive } from "@/lib/archiveChanges";
import { amountToCents, formatEuro } from "@/lib/money";
import { RecordBrowser } from "@/components/RecordBrowser";

export function ArchiveChanges({ archive, baseline }: { archive: Archive; baseline?: Archive }) {
  const comparison = useMemo(() => {
    try {
      return { rows: archiveChanges(archive, baseline), error: "" };
    } catch {
      return {
        rows: [],
        error: "This statement's revision history could not be compared. The original records remain available.",
      };
    }
  }, [archive, baseline]);

  if (comparison.error) {
    return (
      <p role="alert" className="p-4 text-sm text-negative">
        {comparison.error}
      </p>
    );
  }

  return (
    <div>
      <p className="border-b border-line px-4 py-3 text-sm text-muted">
        {baseline
          ? `Compared with closing statement v${baseline.version}. Filter status by Edited, Added or Removed.`
          : "First closing statement: no previous statement to compare. Expand any expense to view its correction history."}
      </p>
      <RecordBrowser
        label="Expense changes"
        records={comparison.rows.map((c) => ({
          ...c,
          title: c.expense.title,
          personId: c.expense.paidBy,
          person: archiveName(archive, c.expense.paidBy),
          date: c.expense.date,
          cents: amountToCents(c.expense.totalAmount),
          status: c.kind,
          searchText: c.expense.revisions.map((r) => `${r.previousTitle} ${r.reason ?? ""}`).join(" "),
        }))}
      >
        {(rows) => (
          <ul className="divide-y">
            {rows.map((c) => (
              <li key={c.id} className="space-y-3 p-4 text-sm">
                <p className="flex flex-wrap items-center gap-2">
                  <strong>{c.title}</strong>
                  <span className="rounded-full border border-line px-2.5 py-0.5 text-xs font-bold text-muted">
                    {c.kind}
                  </span>
                </p>
                {c.fields.length > 0 && (
                  <dl className="space-y-2">
                    {c.fields.map((f) => (
                      <div key={f.label} className="rounded-2xl bg-surface-2 p-3">
                        <dt className="font-bold">{f.label}</dt>
                        <dd className="break-words text-muted">Before: {f.before}</dd>
                        <dd className="break-words">After: {f.after}</dd>
                      </div>
                    ))}
                  </dl>
                )}
                {c.intermediateCorrections > 0 && c.fields.length === 0 && (
                  <p className="text-muted">
                    {c.intermediateCorrections} intermediate correction(s) occurred with the same final values.
                  </p>
                )}
                {c.expense.revisions.length > 0 && (
                  <details>
                    <summary className="cursor-pointer font-bold">
                      Revision history ({c.expense.revisions.length})
                    </summary>
                    <ol className="mt-2 space-y-2">
                      {c.expense.revisions.map((r) => (
                        <li key={r.revisionNo} className="rounded-2xl bg-surface-2 p-3 break-words">
                          <p className="font-bold">
                            Revision {r.revisionNo}: {r.previousTitle} · {formatEuro(amountToCents(r.previousTotalAmount))}
                          </p>
                          <p className="text-muted">
                            Corrected {new Date(r.correctedAt).toLocaleString()} by {archiveName(archive, r.correctedBy)}
                            {r.reason ? ` · “${r.reason}”` : ""}
                          </p>
                        </li>
                      ))}
                    </ol>
                  </details>
                )}
              </li>
            ))}
          </ul>
        )}
      </RecordBrowser>
    </div>
  );
}
