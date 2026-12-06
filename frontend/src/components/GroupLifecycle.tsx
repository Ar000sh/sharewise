"use client";

import { useEffect, useState } from "react";
import type { components } from "@/api/schema";
import { Dialog } from "@/components/Dialog";
import { ErrorBanner } from "@/components/ErrorBanner";
import { api } from "@/lib/api";
import { messageFor } from "@/lib/errors";

type GroupStatus = components["schemas"]["Group"]["status"];
type ClosureReadiness = components["schemas"]["ClosureReadiness"];
type Action = "lock" | "unlock" | "close" | "reopen" | "archive" | "unarchive";

const DIALOG_COPY: Record<Exclude<Action, "close" | "reopen">, { title: string; text: string; button: string }> = {
  lock: {
    title: "Lock expenses?",
    text: "Nobody can add, correct or remove expenses while waiting for repayments; settling up and member exits still work. You can unlock expenses or close the period once all balances reach 0,00 €.",
    button: "Lock expenses",
  },
  unlock: {
    title: "Unlock expenses?",
    text: "Expenses can be added, corrected and removed again.",
    button: "Unlock expenses",
  },
  archive: {
    title: "Move group to Archived?",
    text: "Archiving hides this group in your Archived tab and freezes all changes until an admin unarchives it. Existing balances, expenses, and closing statements stay preserved.",
    button: "Archive group",
  },
  unarchive: {
    title: "Restore group to Active?",
    text: "The group returns to your Active tab in its exact saved financial state.",
    button: "Unarchive group",
  },
};

function ClosureChecklist({ groupId, onLoaded }: { groupId: string; onLoaded: (r: ClosureReadiness) => void }) {
  const [readiness, setReadiness] = useState<ClosureReadiness>();
  const [error, setError] = useState<unknown>();

  useEffect(() => {
    let active = true;
    api<ClosureReadiness>(`/groups/${groupId}/closure-readiness`)
      .then((res) => {
        if (!active) return;
        setReadiness(res);
        onLoaded(res);
      })
      .catch((err) => {
        if (active) setError(err);
      });
    return () => {
      active = false;
    };
  }, [groupId, onLoaded]);

  if (error) return <ErrorBanner error={error} />;
  if (!readiness) return <p role="status" className="text-sm text-muted">Checking balances and pending updates…</p>;
  if (readiness.canClose) {
    return (
      <p role="status" className="rounded-2xl bg-surface-2 px-4 py-3 text-sm">
        All balances are 0,00 €, no settlement payments are pending, and the ledger is up to date.
      </p>
    );
  }
  return (
    <div role="status" className="flex flex-col gap-1 rounded-2xl bg-warning px-4 py-3 text-sm text-on-warning">
      <p className="font-bold">Cannot close yet:</p>
      <ul className="list-disc pl-5">
        {readiness.blockers.map((code) => (
          <li key={code}>{messageFor({ name: "ApiError", status: 409, code } as never)}</li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Group lifecycle bar & confirmation dialogs:
 * - Expense lock (`Lock expenses` / `Unlock expenses`) while debts settle
 * - Period close & reopen (`Close period` -> immutable closing statement v1..vN)
 * - Reversible workspace archiving (`Archive group` / `Unarchive group`) for any status
 */
export function GroupLifecycle({
  groupId,
  status,
  archived,
  lifecycleRevision,
  isAdmin,
  hasOpenBalances = false,
  onChanged,
  onOpenStatements,
}: {
  groupId: string;
  status: GroupStatus;
  archived: boolean;
  lifecycleRevision: number;
  isAdmin: boolean;
  hasOpenBalances?: boolean;
  onChanged: () => void;
  onOpenStatements?: () => void;
}) {
  const [action, setAction] = useState<Action>();
  const [reason, setReason] = useState("");
  const [alsoArchive, setAlsoArchive] = useState(false);
  const [readiness, setReadiness] = useState<ClosureReadiness>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();

  const showBanner = archived || status !== "OPEN";
  if (!showBanner && !isAdmin) return null;

  function open(next: Action) {
    setError(undefined);
    setReason("");
    setAlsoArchive(false);
    setReadiness(undefined);
    setAction(next);
  }

  function closeDialog() {
    setAction(undefined);
    setError(undefined);
  }

  async function submitSimple(chosen: Exclude<Action, "close" | "reopen">) {
    setBusy(true);
    setError(undefined);
    try {
      await api(`/groups/${groupId}/${chosen}`, { method: "POST" });
      closeDialog();
      onChanged();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  async function submitClose(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      await api(`/groups/${groupId}/close`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ expectedRevision: readiness?.revision ?? lifecycleRevision, alsoArchive }),
      });
      closeDialog();
      onChanged();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  async function submitReopen(e: React.FormEvent) {
    e.preventDefault();
    if (!reason.trim()) return;
    setBusy(true);
    setError(undefined);
    try {
      await api(`/groups/${groupId}/reopen`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ expectedRevision: lifecycleRevision, reason: reason.trim() }),
      });
      closeDialog();
      onChanged();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="Group status" className="flex flex-col gap-3">
      {archived ? (
        <p role="status" className="rounded-2xl bg-surface-2 px-4 py-3 text-sm">
          <span className="font-bold">Archived.</span> This group is hidden from your Active tab and read-only until an admin
          unarchives it (status preserved: {status === "OPEN" ? "Open" : status === "CLOSED_FOR_SETTLEMENT" ? "Expenses locked" : "Period closed"}).
        </p>
      ) : status === "CLOSED_FOR_SETTLEMENT" ? (
        <p role="status" className="rounded-2xl bg-warning px-4 py-3 text-sm text-on-warning">
          <span className="font-bold">Expenses locked.</span> No new expenses; settle up to finish. When every balance reaches
          0,00 €, an admin can close the period.
        </p>
      ) : status === "CLOSED" ? (
        <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-surface-2 px-4 py-3 text-sm">
          <p>
            <span className="font-bold">Period closed.</span> All balances reached 0,00 € and an immutable closing statement was saved.
          </p>
          {onOpenStatements && (
            <button type="button" onClick={onOpenStatements} className="link-action">
              View closing statements
            </button>
          )}
        </div>
      ) : null}

      {isAdmin && (
        <div className="flex flex-wrap gap-2">
          {archived ? (
            <button type="button" onClick={() => open("unarchive")} className="btn-secondary">
              Unarchive group
            </button>
          ) : (
            <>
              {status === "OPEN" && (
                <button type="button" onClick={() => open("lock")} className="btn-secondary">
                  Lock expenses
                </button>
              )}
              {status === "CLOSED_FOR_SETTLEMENT" && (
                <button type="button" onClick={() => open("unlock")} className="btn-secondary">
                  Unlock expenses
                </button>
              )}
              {(status === "OPEN" || status === "CLOSED_FOR_SETTLEMENT") && (
                <button type="button" onClick={() => open("close")} className={status === "CLOSED_FOR_SETTLEMENT" ? "btn-primary" : "btn-secondary"}>
                  Close period
                </button>
              )}
              {status === "CLOSED" && (
                <button type="button" onClick={() => open("reopen")} className="btn-secondary">
                  Reopen period
                </button>
              )}
              <button type="button" onClick={() => open("archive")} className="btn-secondary">
                Archive group
              </button>
            </>
          )}
        </div>
      )}

      {action && action !== "close" && action !== "reopen" && (
        <Dialog title={DIALOG_COPY[action].title} onClose={closeDialog}>
          <p>{DIALOG_COPY[action].text}</p>
          {action === "archive" && hasOpenBalances && (
            <p className="rounded-2xl bg-warning px-4 py-2.5 text-sm text-on-warning">
              Members still owe money in this group. Archiving pauses writes and moves it out of Active, while balances
              keep counting toward your overview until settled.
            </p>
          )}
          <ErrorBanner error={error} />
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              disabled={busy}
              onClick={() => void submitSimple(action)}
              className="btn-primary"
            >
              {DIALOG_COPY[action].button}
            </button>
            <button type="button" disabled={busy} onClick={closeDialog} className="btn-secondary">
              Cancel
            </button>
          </div>
        </Dialog>
      )}

      {action === "close" && (
        <Dialog title="Close financial period?" onClose={closeDialog}>
          <form onSubmit={submitClose} className="flex flex-col gap-4">
            <p>
              Closing freezes financial changes and saves an immutable closing statement snapshot (with PDF export). If
              corrections surface later, an admin can reopen and close again to create the next version.
            </p>
            <ClosureChecklist groupId={groupId} onLoaded={setReadiness} />
            <label className="flex items-center gap-3 text-sm font-bold">
              <input
                type="checkbox"
                checked={alsoArchive}
                onChange={(e) => setAlsoArchive(e.target.checked)}
                className="size-4"
              />
              Also move group to Archived tab
            </label>
            <ErrorBanner error={error} />
            <div className="flex flex-wrap gap-3">
              <button
                type="submit"
                disabled={busy || (readiness !== undefined && !readiness.canClose)}
                className="btn-primary"
              >
                {busy ? "Closing…" : "Close period"}
              </button>
              <button type="button" disabled={busy} onClick={closeDialog} className="btn-secondary">
                Cancel
              </button>
            </div>
          </form>
        </Dialog>
      )}

      {action === "reopen" && (
        <Dialog title="Reopen closed period?" onClose={closeDialog}>
          <form onSubmit={submitReopen} className="flex flex-col gap-4">
            <p>
              Reopening returns the group to Open so expenses and settlements can change again. Existing closing
              statements stay untouched in your history.
            </p>
            <label className="flex flex-col gap-1 font-bold">
              Reason for reopening
              <textarea
                required
                maxLength={500}
                rows={3}
                className="font-normal"
                placeholder="e.g. Forgot taxi receipt from airport"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
            <ErrorBanner error={error} />
            <div className="flex flex-wrap gap-3">
              <button type="submit" disabled={busy || !reason.trim()} className="btn-primary">
                {busy ? "Reopening…" : "Reopen period"}
              </button>
              <button type="button" disabled={busy} onClick={closeDialog} className="btn-secondary">
                Cancel
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </section>
  );
}
