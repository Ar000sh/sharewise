"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import type { components } from "@/api/schema";
import { Dialog } from "@/components/Dialog";
import { ErrorBanner } from "@/components/ErrorBanner";
import { GroupStatusBadge } from "@/components/GroupStatusBadge";
import { Toast } from "@/components/Toast";
import { api } from "@/lib/api";
import { amountToCents, formatSignedEuro } from "@/lib/money";
import { useApi } from "@/lib/useApi";
import { useGroupChange } from "@/lib/useGroupChange";
import { useLookAgain } from "@/lib/useLookAgain";

type GroupDetailData = components["schemas"]["GroupDetail"];
type Balance = components["schemas"]["Balance"];
type LifecycleAction = "close" | "reopen" | "archive";

const LIFECYCLE_COPY: Record<
  LifecycleAction,
  { title: string; body: string; confirmLabel: string; endpoint: string; toast: string }
> = {
  close: {
    title: "Close group for settlement?",
    body: "No new expenses or invitations can be added while closed. Members can still settle their balances.",
    confirmLabel: "Close for settlement",
    endpoint: "close",
    toast: "Group closed for settlement.",
  },
  reopen: {
    title: "Reopen group?",
    body: "Members will be able to add expenses and invite people again.",
    confirmLabel: "Reopen group",
    endpoint: "reopen",
    toast: "Group reopened.",
  },
  archive: {
    title: "Archive group?",
    body: "All balances must be settled to zero. Archived groups become read-only.",
    confirmLabel: "Archive group",
    endpoint: "archive",
    toast: "Group archived.",
  },
};

/** The viewer's own balance in words: the sign and the words say the direction, the colour only repeats it. */
function OwnBalance({ cents }: { cents: number }) {
  if (cents === 0) return <p className="font-display text-3xl font-extrabold">You are settled up</p>;
  return (
    <p className="font-display text-3xl font-extrabold">
      {cents > 0 ? "You are owed " : "You owe "}
      <span className={`tabular-nums ${cents > 0 ? "text-positive" : "text-negative"}`}>{formatSignedEuro(cents)}</span>
    </p>
  );
}

/**
 * The top of a group page (board B-04): name, status, size, whether the balances are up to date, and the viewer's own
 * balance. It reads the same balances query as the Balances tab and, after a change made on this device, looks again
 * for a short time and says "Updating…" meanwhile (eventual consistency: the ledger books a change a moment later).
 */
export function GroupHero({
  group,
  currentUserId,
  waiting,
  isAdmin = false,
  onOpenSettleUp,
  onChanged,
}: {
  group: GroupDetailData;
  currentUserId: string | undefined;
  /** Payments of this group that wait for the viewer's answer (from the one inbox query). */
  waiting: number;
  isAdmin?: boolean;
  onOpenSettleUp: () => void;
  onChanged?: () => void;
}) {
  const { data: balances, reload } = useApi<Balance[]>(`/groups/${group.id}/balances`, { poll: true });
  const { lastChangedAt } = useGroupChange(group.id);
  const { updating } = useLookAgain(lastChangedAt, reload);
  const [confirmAction, setConfirmAction] = useState<LifecycleAction>();
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<unknown>();
  const [notice, setNotice] = useState<string>();
  const dismissNotice = useCallback(() => setNotice(undefined), []);

  const own = balances?.find((b) => b.userId === currentUserId);
  const isOpen = group.status === "OPEN";
  const isClosed = group.status === "CLOSED_FOR_SETTLEMENT";
  const memberLabel = group.memberCount === 1 ? "member" : "members";

  function openConfirm(action: LifecycleAction) {
    setActionError(undefined);
    setConfirmAction(action);
  }

  async function runLifecycleAction() {
    if (!confirmAction || busy) return;
    const copy = LIFECYCLE_COPY[confirmAction];
    setBusy(true);
    setActionError(undefined);
    try {
      await api(`/groups/${group.id}/${copy.endpoint}`, { method: "POST" });
      setConfirmAction(undefined);
      onChanged?.();
      setNotice(copy.toast);
    } catch (err) {
      setActionError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="Group" className="flex flex-col gap-4 rounded-3xl bg-surface-2 p-6 sm:p-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h1 className="text-4xl sm:text-5xl">{group.name}</h1>
        {isOpen && (
          <div className="hidden sm:block">
            <Link href={`/groups/${group.id}/expenses/new`} className="btn-primary">
              Add expense
            </Link>
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
        <GroupStatusBadge status={group.status} />
        <span className="text-muted">
          {group.memberCount} {memberLabel} · EUR
        </span>
        <span aria-live="polite" className="rounded-full bg-surface px-3 py-0.5 font-bold text-muted">
          {updating ? "Updating…" : "Balances up to date"}
        </span>
      </div>
      {own && <OwnBalance cents={amountToCents(own.netBalance)} />}
      {waiting > 0 && (
        <button type="button" onClick={onOpenSettleUp} className="self-start font-bold underline">
          {waiting === 1 ? "1 payment waits for your answer" : `${waiting} payments wait for your answer`}
        </button>
      )}
      {isAdmin && (isOpen || isClosed) && (
        <div className="flex flex-wrap gap-2 pt-1">
          {isOpen && (
            <button type="button" onClick={() => openConfirm("close")} className="btn-secondary">
              Close for settlement
            </button>
          )}
          {isClosed && (
            <>
              <button type="button" onClick={() => openConfirm("reopen")} className="btn-secondary">
                Reopen group
              </button>
              <button type="button" onClick={() => openConfirm("archive")} className="btn-secondary">
                Archive group
              </button>
            </>
          )}
        </div>
      )}
      {/* On a phone the most frequent action stays in reach at the bottom of the screen (design U7). */}
      {isOpen && (
        <div className="fixed right-4 bottom-20 z-10 sm:hidden">
          <Link href={`/groups/${group.id}/expenses/new`} className="btn-primary min-h-14 shadow-xl">
            Add expense
          </Link>
        </div>
      )}
      {confirmAction && (
        <Dialog title={LIFECYCLE_COPY[confirmAction].title} onClose={() => !busy && setConfirmAction(undefined)}>
          <p className="text-muted">{LIFECYCLE_COPY[confirmAction].body}</p>
          <ErrorBanner error={actionError} />
          <div className="flex flex-wrap gap-3">
            <button type="button" onClick={() => void runLifecycleAction()} disabled={busy} className="btn-primary">
              {LIFECYCLE_COPY[confirmAction].confirmLabel}
            </button>
            <button type="button" onClick={() => setConfirmAction(undefined)} disabled={busy} className="btn-secondary">
              Cancel
            </button>
          </div>
        </Dialog>
      )}
      {notice && <Toast message={notice} onDismiss={dismissNotice} />}
    </section>
  );
}
