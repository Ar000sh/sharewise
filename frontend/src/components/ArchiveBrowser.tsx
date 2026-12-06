"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { components } from "@/api/schema";
import { ArchiveChanges } from "@/components/ArchiveChanges";
import { ErrorBanner } from "@/components/ErrorBanner";
import { RecordBrowser } from "@/components/RecordBrowser";
import { api } from "@/lib/api";
import { archiveReport, archiveName, type Archive } from "@/lib/archiveReport";
import { amountToCents, formatEuro } from "@/lib/money";
import { useApi } from "@/lib/useApi";

type ArchiveSummary = components["schemas"]["ArchiveSummary"];

/**
 * Immutable closing statements viewer with version selector, comparison baseline,
 * field-level revision diffs, and offline PDF report generation.
 */
export function ArchiveBrowser({ groupId }: { groupId: string }) {
  const {
    data: summaries = [],
    error: summariesError,
    reload: reloadSummaries,
  } = useApi<ArchiveSummary[]>(`/groups/${groupId}/archive-summaries`, { poll: true });

  const [selected, setSelected] = useState<number>();
  const [compare, setCompare] = useState<number>();

  const latestVersion = summaries.at(-1)?.version;
  const activeVersion =
    selected !== undefined && summaries.some((a) => a.version === selected) ? selected : latestVersion;
  const older = summaries.filter((a) => activeVersion !== undefined && a.version < activeVersion);
  const previousVersion = older.at(-1)?.version;
  const baselineVersion =
    compare === 0
      ? undefined
      : compare !== undefined && older.some((a) => a.version === compare)
        ? compare
        : previousVersion;

  const current = useQuery<Archive>({
    queryKey: ["groups", groupId, "archives", activeVersion],
    queryFn: () => api(`/groups/${groupId}/archives/${activeVersion}`),
    enabled: activeVersion !== undefined,
  });

  const baseline = useQuery<Archive>({
    queryKey: ["groups", groupId, "archives", baselineVersion],
    queryFn: () => api(`/groups/${groupId}/archives/${baselineVersion}`),
    enabled: baselineVersion !== undefined,
  });

  if (summariesError && summaries.length === 0) {
    return <ErrorBanner error={summariesError} onRetry={reloadSummaries} />;
  }
  if (summaries.length === 0 || activeVersion === undefined) {
    return (
      <div className="card flex flex-col gap-1 p-6">
        <h2 className="text-2xl">No closing statements yet</h2>
        <p className="text-muted">When an admin closes a period at 0,00 €, an immutable statement snapshot appears here.</p>
      </div>
    );
  }

  return (
    <section aria-label="Closing statements" className="flex flex-col gap-4">
      <ErrorBanner error={summariesError} />
      <div className="card flex flex-wrap items-end gap-4 p-5">
        <label className="flex flex-col gap-1 text-sm font-bold">
          Statement version
          <select
            className="font-normal"
            value={activeVersion}
            onChange={(e) => {
              setSelected(Number(e.target.value));
              setCompare(undefined);
            }}
          >
            {summaries.map((summary) => (
              <option key={summary.version} value={summary.version}>
                Statement v{summary.version} · {new Date(summary.closedAt).toLocaleString()}
              </option>
            ))}
          </select>
        </label>
        {older.length > 0 && (
          <label className="flex flex-col gap-1 text-sm font-bold">
            Compare with
            <select
              className="font-normal"
              value={baselineVersion ?? 0}
              onChange={(e) => setCompare(Number(e.target.value))}
            >
              <option value={0}>No baseline comparison</option>
              {older.map((summary) => (
                <option key={summary.version} value={summary.version}>
                  Statement v{summary.version}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {(current.error || baseline.error) && (
        <ErrorBanner
          error={current.error ?? baseline.error}
          onRetry={() => {
            void current.refetch();
            if (baselineVersion !== undefined) void baseline.refetch();
          }}
        />
      )}

      {!current.data || (baselineVersion !== undefined && !baseline.data) ? (
        <p role="status" className="text-muted">
          Loading closing statement…
        </p>
      ) : (
        <ArchiveDetails archive={current.data} baseline={baseline.data} />
      )}
    </section>
  );
}

function ArchiveDetails({ archive, baseline }: { archive: Archive; baseline?: Archive }) {
  const [tab, setTab] = useState("expenses");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { snapshot } = archive;
  const name = (id: string) => archiveName(archive, id);
  const roleStatus = (id: string) => {
    const member = snapshot.members.find((m) => m.userId === id);
    if (!member) return "Former member";
    const role = member.role === "ADMIN" ? "Admin" : "Member";
    return `${role} · ${member.status === "FORMER" ? "Left group" : "Active"}`;
  };
  const money = (value: string) => formatEuro(amountToCents(value));
  const counted = snapshot.finances.expenses.filter((e) => e.status !== "REMOVED");

  async function downloadPdf() {
    setBusy(true);
    setError("");
    try {
      const [pdf, fonts] = await Promise.all([import("pdfmake/build/pdfmake"), import("pdfmake/build/vfs_fonts")]);
      pdf.default.addVirtualFileSystem(fonts.default);
      await pdf.default
        .createPdf(archiveReport(archive, baseline))
        .download(`sharewise-${snapshot.groupId}-closing-statement-v${archive.version}.pdf`);
    } catch {
      setError("The PDF could not be generated. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label={`Closing statement v${archive.version}`} className="card overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-line bg-surface-2 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-2xl">
              {snapshot.name} · Statement v{archive.version}
            </h2>
            <p className="text-sm text-muted">
              Closed by {name(archive.closedBy)} on {new Date(archive.closedAt).toLocaleString()}
            </p>
          </div>
          <button type="button" className="btn-primary" disabled={busy} onClick={() => void downloadPdf()}>
            {busy ? "Preparing PDF…" : "Download PDF"}
          </button>
        </div>
        <p className="text-sm">
          {counted.length} counted expenses ·{" "}
          {formatEuro(counted.reduce((sum, e) => sum + amountToCents(e.totalAmount), 0))} total ·{" "}
          {snapshot.finances.payments.length} settlement payments
        </p>
        <p className="text-xs text-muted">
          Immutable point-in-time snapshot. Exports include all records and revision chains regardless of active filters.
        </p>
        {error && (
          <p role="alert" className="text-sm font-bold text-negative">
            {error}
          </p>
        )}
      </div>

      <div className="flex flex-wrap gap-2 border-b border-line p-4" role="group" aria-label="Statement sections">
        {[
          ["expenses", "Expenses"],
          ["changes", "Changes & revisions"],
          ["payments", "Payments"],
          ["members", "Members & balances"],
        ].map(([value, label]) => (
          <button
            type="button"
            key={value}
            className="chip"
            aria-pressed={tab === value}
            onClick={() => setTab(value)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "changes" && <ArchiveChanges archive={archive} baseline={baseline} />}

      {tab === "expenses" && (
        <RecordBrowser
          label="Statement expenses"
          records={snapshot.finances.expenses.map((e) => ({
            ...e,
            personId: e.paidBy,
            person: name(e.paidBy),
            cents: amountToCents(e.totalAmount),
            searchText: e.revisions.map((r) => `${r.previousTitle} ${r.reason ?? ""}`).join(" "),
          }))}
        >
          {(rows) => (
            <ul className="divide-y">
              {rows.map((e) => (
                <li key={e.id} className="space-y-2 p-4 text-sm">
                  <div className="flex justify-between gap-4">
                    <strong className={`break-words ${e.status === "REMOVED" ? "text-muted line-through" : ""}`}>
                      {e.title}
                    </strong>
                    <span className={`shrink-0 font-bold tabular-nums ${e.status === "REMOVED" ? "text-muted line-through" : ""}`}>
                      {money(e.totalAmount)}
                    </span>
                  </div>
                  <p className="text-muted">
                    {e.date} · {name(e.paidBy)} paid · {e.splitStrategy} · {e.status}
                  </p>
                  <details>
                    <summary className="cursor-pointer font-bold">
                      Split & record details{e.revisions.length > 0 ? ` (${e.revisions.length} revisions)` : ""}
                    </summary>
                    <div className="mt-2 space-y-1 rounded-2xl bg-surface-2 p-3 break-words text-muted">
                      {e.shares.map((s) => (
                        <p key={s.participantId}>
                          {name(s.participantId)}: {money(s.owedShare)}
                        </p>
                      ))}
                      <p>Recorded: {new Date(e.createdAt).toLocaleString()} by {name(e.recordedBy)}</p>
                      <p>Reference: {e.id}</p>
                      {e.revisions.map((r) => (
                        <p key={r.revisionNo}>
                          Revision {r.revisionNo}: {r.previousTitle} ({money(r.previousTotalAmount)}) edited by{" "}
                          {name(r.correctedBy)}
                          {r.reason ? ` — “${r.reason}”` : ""}
                        </p>
                      ))}
                    </div>
                  </details>
                </li>
              ))}
            </ul>
          )}
        </RecordBrowser>
      )}

      {tab === "payments" && (
        <RecordBrowser
          label="Statement payments"
          personLabel="Reported payer"
          records={snapshot.finances.payments.map((p) => ({
            ...p,
            title: `${name(p.fromDebtor)} → ${name(p.toCreditor)}`,
            personId: p.fromDebtor,
            person: name(p.fromDebtor),
            date: p.createdAt,
            cents: amountToCents(p.amount),
            searchText: p.note ?? "",
          }))}
        >
          {(rows) => (
            <ul className="divide-y">
              {rows.map((p) => (
                <li key={p.id} className="space-y-1 p-4 text-sm">
                  <p className="font-bold">
                    {p.title}: {money(p.amount)}
                  </p>
                  <p className="text-muted">
                    {p.status} · Reported {new Date(p.createdAt).toLocaleString()}
                    {p.resolvedAt ? ` · Resolved ${new Date(p.resolvedAt).toLocaleString()}` : ""}
                  </p>
                  {p.note && <p className="break-words">“{p.note}”</p>}
                </li>
              ))}
            </ul>
          )}
        </RecordBrowser>
      )}

      {tab === "members" && (
        <ul className="divide-y">
          {snapshot.finances.balances.map((b) => (
            <li key={b.userId} className="flex items-center justify-between gap-3 p-4 text-sm">
              <span>
                <span className="font-bold">{name(b.userId)}</span>
                <span className="block text-xs text-muted">{roleStatus(b.userId)}</span>
              </span>
              <span className="shrink-0 font-bold tabular-nums">{money(b.netBalance)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
