"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { components } from "@/api/schema";
import { api } from "@/lib/api";
import { queryKeyOf } from "@/lib/useApi";
import { ErrorBanner } from "./ErrorBanner";
import { ArchiveChanges } from "./ArchiveChanges";
import { RecordBrowser } from "@/components/RecordBrowser";
import { archiveName, archiveReport, type Archive } from "@/lib/archiveReport";
import { amountToCents, formatEuro } from "@/lib/money";

export function ArchiveBrowser({ archives, groupId }: { archives: components["schemas"]["ArchiveSummary"][]; groupId: string }) {
  const [version, setVersion] = useState<number>();
  const [opened, setOpened] = useState(false);
  const selected = archives.find(a => a.version === version) ?? archives.at(-1);
  if (!selected) return null;
  return <div className="space-y-4">
    <label className="flex flex-wrap items-center gap-3 text-sm font-medium">Archive version
      <select className="rounded-lg border border-line bg-surface p-2" value={selected.version} onChange={e => setVersion(Number(e.target.value))}>
        {[...archives].reverse().map(a => <option key={a.version} value={a.version}>Version {a.version} · {new Date(a.closedAt).toLocaleString()}{a.version === archives.at(-1)?.version ? " · Latest" : ""}</option>)}
      </select>
    </label>
    <button type="button" className="button-secondary" aria-expanded={opened} onClick={() => setOpened(!opened)}>{opened ? "Hide archive" : "View archive"}</button>
    {opened && <ArchiveLoader key={selected.version} groupId={groupId} version={selected.version} baselineVersion={archives.filter(a => a.version < selected.version).at(-1)?.version} />}
  </div>;
}

function ArchiveLoader({ groupId, version, baselineVersion }: { groupId: string; version: number; baselineVersion?: number }) {
  const path = `/groups/${groupId}/archives/${version}`;
  const baselinePath = `/groups/${groupId}/archives/${baselineVersion}`;
  const current = useQuery({ queryKey: queryKeyOf(path), queryFn: () => api<Archive>(path), staleTime: Infinity });
  const baseline = useQuery({ queryKey: queryKeyOf(baselinePath), queryFn: () => api<Archive>(baselinePath), enabled: baselineVersion !== undefined, staleTime: Infinity });
  if (current.error || baseline.error) return <div><ErrorBanner error={current.error ?? baseline.error} /><button className="button-secondary" onClick={() => { void current.refetch(); if (baselineVersion !== undefined) void baseline.refetch(); }}>Retry archive</button></div>;
  if (!current.data || (baselineVersion !== undefined && !baseline.data)) return <p role="status">Loading archive and comparison…</p>;
  return <ArchiveDetails archive={current.data} baseline={baseline.data} />;
}

function ArchiveDetails({ archive, baseline }: { archive: Archive; baseline?: Archive }) {
  const [tab, setTab] = useState("expenses");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const snapshot = archive.snapshot;
  const name = (id: string) => archiveName(archive, id);
  const money = (value: string) => formatEuro(amountToCents(value));
  const active = snapshot.finances.expenses.filter(e => e.status === "ACTIVE");
  async function download() {
    setBusy(true); setError("");
    try {
      const [pdf, fonts] = await Promise.all([import("pdfmake/build/pdfmake"), import("pdfmake/build/vfs_fonts")]);
      pdf.default.addVirtualFileSystem(fonts.default);
      await pdf.default.createPdf(archiveReport(archive, baseline)).download(`sharewise-${snapshot.groupId}-archive-${archive.version}.pdf`);
    } catch { setError("The PDF could not be generated. Please try again."); }
    finally { setBusy(false); }
  }
  return <section aria-label={`Archive ${archive.version}`} className="overflow-hidden rounded-xl border border-line">
    <div className="space-y-3 bg-soft p-4">
      <h3 className="font-semibold">{snapshot.name} · Archive {archive.version}</h3>
      <p className="text-sm">Closed by {name(archive.closedBy)} · {new Date(archive.closedAt).toLocaleString()}</p>
      <p className="text-sm">{active.length} active expense records · {formatEuro(active.reduce((sum, e) => sum + amountToCents(e.totalAmount), 0))} total expenses · {snapshot.finances.payments.length} payment records</p>
      <button type="button" className="button-primary" disabled={busy} onClick={() => void download()}>{busy ? "Preparing PDF…" : "Download PDF"}</button>
      <p className="text-xs text-muted">Downloads this complete archive, including history. Search and filters do not affect the PDF.</p>
      {error && <p role="alert">{error}</p>}
    </div>
    <div className="flex flex-wrap gap-2 p-4" role="group" aria-label="Archive sections">
      {[['expenses', 'Expenses'], ['changes', 'Changes and revisions'], ['payments', 'Payments'], ['members', 'Members and balances']].map(([value, label]) => <button type="button" key={value} className={tab === value ? "button-primary" : "button-secondary"} aria-pressed={tab === value} onClick={() => setTab(value)}>{label}</button>)}
    </div>
    {tab === "changes" && <ArchiveChanges archive={archive} baseline={baseline} />}
    {tab === "expenses" && <RecordBrowser label="Archive expenses" records={snapshot.finances.expenses.map(e => ({ ...e, personId: e.paidBy, person: name(e.paidBy), cents: amountToCents(e.totalAmount) }))}>
      {rows => <ul className="divide-y divide-line">{rows.map(e => <li key={e.id} className="space-y-2 p-4 text-sm">
        <div className="flex justify-between gap-4"><strong className="break-words">{e.title}</strong><span className="shrink-0 tabular-nums">{money(e.totalAmount)}</span></div>
        <p>{e.date} · {name(e.paidBy)} paid · {e.status.charAt(0) + e.status.slice(1).toLowerCase()}</p>
        <details><summary className="cursor-pointer text-accent">Split and record details</summary><div className="mt-2 space-y-1 break-words text-muted">
          {e.shares.map(s => <p key={s.participantId}>{name(s.participantId)}: {money(s.owedShare)}</p>)}
          <p>Recorded: {new Date(e.createdAt).toLocaleString()}</p><p>Reference: {e.id}</p>{e.correctedFrom && <p>Replaces: {e.correctedFrom}</p>}
        </div></details>
      </li>)}</ul>}
    </RecordBrowser>}
    {tab === "payments" && <RecordBrowser label="Archive payments" personLabel="Reported payer" records={snapshot.finances.payments.map(p => ({ ...p, title: `${name(p.fromDebtor)} → ${name(p.toCreditor)}`, personId: p.fromDebtor, person: name(p.fromDebtor), date: p.createdAt, cents: amountToCents(p.amount), searchText: p.note ?? "" }))}>
      {rows => <ul className="divide-y divide-line">{rows.map(p => <li key={p.id} className="space-y-2 p-4 text-sm"><p className="font-medium">{p.title}: {money(p.amount)}</p><p>{p.status} · Reported {new Date(p.createdAt).toLocaleString()}</p>{p.resolvedAt && <p>Resolved {new Date(p.resolvedAt).toLocaleString()}</p>}{p.note && <p className="break-words">{p.note}</p>}</li>)}</ul>}
    </RecordBrowser>}
    {tab === "members" && <ul className="divide-y divide-line">{snapshot.finances.balances.map(b => <li key={b.userId} className="flex justify-between gap-3 p-4 text-sm"><span>{name(b.userId)}<span className="block break-all text-xs text-muted">{b.userId}</span></span><span className="shrink-0">{money(b.netBalance)}</span></li>)}</ul>}
  </section>;
}
