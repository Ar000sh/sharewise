"use client";

import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { components } from "@/api/schema";
import { api } from "@/lib/api";
import { useApi } from "@/lib/useApi";
import { useGroupChange } from "@/lib/useGroupChange";
import { messageFor } from "@/lib/errors";
import { ArchiveBrowser } from "@/components/ArchiveBrowser";
import { ErrorBanner } from "@/components/ErrorBanner";

type Lifecycle = components["schemas"]["Lifecycle"];
type Archive = components["schemas"]["ArchiveSummary"];

/** Current lifecycle and immutable historical versions. Closure is always revalidated by the backend. */
export function GroupLifecycle({ groupId, isAdmin }: { groupId: string; isAdmin: boolean }) {
  const { data, error, reload } = useApi<Lifecycle>(`/groups/${groupId}/lifecycle`, { poll: true });
  const { data: archives, error: archiveError } = useApi<Archive[]>(`/groups/${groupId}/archive-summaries`, { poll: true });
  const { markChanged } = useGroupChange(groupId);
  const client = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const [reason, setReason] = useState("");
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!data || sending.current) return;
    sending.current = true;
    setBusy(true);
    setFailure(undefined);
    try {
      const result = await api<Lifecycle>(`/groups/${groupId}/${data.status === "OPEN" ? "close" : "reopen"}`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ expectedRevision: data.revision, reason }),
      });
      client.setQueryData(["groups", groupId, "lifecycle"], result);
      setConfirming(false); setReason(""); markChanged();
      void client.invalidateQueries({ queryKey: ["groups"] });
    } catch (err) {
      setFailure(messageFor(err)); void reload();
    } finally { sending.current = false; setBusy(false); }
  }

  return <section className="panel flex flex-col gap-4 p-5" aria-label="Group lifecycle">
    <ErrorBanner error={error} /><ErrorBanner error={archiveError} />
    {data && <>
      <p className="font-semibold">{data.status === "OPEN" ? "Open" : "Closed"} · {data.archiveCount} archive versions</p>
      <p className="text-sm text-muted">{data.status === "OPEN"
        ? "Expenses and repayments are open. An admin can close once every balance is zero and all payments are processed."
        : "Financial changes are locked. An admin can reopen for corrections; existing archives will stay unchanged."}</p>
      {isAdmin && !confirming && <button className="button-secondary self-start" onClick={() => setConfirming(true)}>
        {data.status === "OPEN" ? "Close group" : "Reopen for corrections"}
      </button>}
      {isAdmin && confirming && <form onSubmit={submit} className="flex flex-col gap-3">
        <p>{data.status === "OPEN"
          ? "Confirm that expense recording is complete. Closing creates an archive and prevents changes. Only an admin can reopen this group. Closing again creates a new version and preserves this one."
          : "Reopening allows corrections and may create new debts. Confirmed payments and earlier archives are preserved."}</p>
        {data.status === "CLOSED" && <label className="flex flex-col gap-1">Reason for reopening
          <textarea required maxLength={500} value={reason} onChange={e => setReason(e.target.value)} className="rounded border p-2" />
        </label>}
        {data.status === "OPEN" && <ClosureSummary groupId={groupId} />}
        <ErrorBanner error={failure} />
        <div className="flex gap-3"><button disabled={busy || (data.status === "CLOSED" && !reason.trim())} className="button-primary">{busy ? "Saving…" : data.status === "OPEN" ? "Confirm closure" : "Confirm reopening"}</button>
          <button type="button" disabled={busy} className="button-secondary" onClick={() => { setConfirming(false); setFailure(undefined); }}>Cancel</button></div>
      </form>}
      {data.history.length > 0 && <details><summary className="cursor-pointer font-medium">Lifecycle history</summary><ul className="mt-2 space-y-2">
        {data.history.map(entry => <li key={entry.id} className="text-sm">{entry.action === "CLOSED" ? "Closed" : "Reopened"} · {new Date(entry.occurredAt).toLocaleString()}{entry.reason && ` — ${entry.reason}`}</li>)}
      </ul></details>}
    </>}
    {archives && archives.length > 0 && <div className="space-y-3"><h2 className="font-semibold">Archives</h2>
      {data?.status === "OPEN" && <p className="text-sm text-muted">Group reopened: current data may differ from these snapshots.</p>}
      <ArchiveBrowser archives={archives} groupId={groupId} />
    </div>}
  </section>;
}

function ClosureSummary({ groupId }: { groupId: string }) {
  const readiness = useApi<components["schemas"]["ClosureReadiness"]>(`/groups/${groupId}/closure-readiness`, { poll: true });
  const explanations: Record<components["schemas"]["ClosureReadiness"]["blockers"][number], string> = {
    NOT_AN_ADMIN: "Only an active admin can close this group.",
    GROUP_NOT_OPEN: "The group has already been closed. Refresh to see its archive.",
    BALANCES_NOT_ZERO: "Some members still owe or should receive money. Review Balances and Settle up.",
    PAYMENTS_PENDING: "A payment is awaiting an answer. Its recipient must confirm or reject it.",
    FINANCIAL_PROCESSING_PENDING: "Financial updates are still processing. This summary will refresh shortly.",
  };
  return <div className="rounded border border-line p-3 text-sm">
    <h3 className="font-semibold">Current settlement summary</h3>
    <ErrorBanner error={readiness.error} />
    {!readiness.data && !readiness.error && <p role="status">Checking closure readiness…</p>}
    {readiness.data && <div role="status">{readiness.data.canClose ? <p>All recorded balances are settled and financial updates are complete.</p> : <ul>{readiness.data.blockers.map(code => <li key={code}>{explanations[code]}</li>)}</ul>}
      <p>{readiness.data.pendingPayments} payments awaiting an answer.</p></div>}
    <p className="text-muted">The server checks again when you confirm. A ready preview does not close the group automatically.</p>
  </div>;
}
