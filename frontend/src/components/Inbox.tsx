"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { components } from "@/api/schema";
import { ErrorBanner } from "@/components/ErrorBanner";
import { ApiError, api } from "@/lib/api";
import { textForCode } from "@/lib/errors";
import { amountToCents, formatEuro } from "@/lib/money";
import { useAnswerPayment, useInbox, useReloadInbox } from "@/lib/useInbox";
import { useUserNames } from "@/lib/useUserNames";

type PendingInvitation = components["schemas"]["PendingInvitation"];
type Notification = components["schemas"]["Notification"];
type SettlementPayment = components["schemas"]["SettlementPayment"];
type Group = components["schemas"]["Group"];

/** What did not happen, in the words of the page. */
const NOT_DONE_TO_EXPENSE: Record<string, string> = { RECORD: "recorded", CORRECT: "corrected", REMOVE: "removed" };
const NOT_DONE_TO_MEMBERSHIP: Record<string, string> = {
  LEAVE: "leave",
  REMOVE: "remove the member from",
  ARCHIVE: "archive",
};

/** The groups the reader is no longer a member of cannot be opened. */
const WITHOUT_GROUP_LINK: Notification["type"][] = ["MEMBER_REMOVED", "MEMBER_LEFT"];

/** The sentence of an entry. Names are plain text: React escapes them, nothing here builds HTML. */
function describe(entry: Notification, names: ReadonlyMap<string, string>): string {
  const who = names.get(entry.actorId ?? "") ?? "Someone";
  const group = entry.group.name;
  switch (entry.type) {
    case "MEMBER_JOINED":
      return `${who} joined ${group}`;
    case "INVITATION_DECLINED":
      return `${who} declined your invitation to ${group}`;
    case "MEMBER_PROMOTED":
      return `${who} made you an admin of ${group}`;
    case "MEMBER_REMOVED":
      return `${who} removed you from ${group}`;
    case "GROUP_CLOSED":
      return `${who} locked the expenses of ${group}`;
    case "GROUP_REOPENED":
      return `${who} unlocked the expenses of ${group}`;
    case "GROUP_ARCHIVED":
      // Entries of the automatic archive (built until 02.12.26) have no actor. The id decides, not
      // the name: a name that could not be loaded must not turn into "everybody is settled".
      return entry.actorId ? `${who} archived ${group}` : `${group} was archived: everybody is settled`;
    case "PAYMENT_CONFIRMED":
      return `${who} confirmed your payment in ${group}`;
    case "PAYMENT_REJECTED":
      return `${who} rejected your payment in ${group}`;
    case "DEBT_WAIVED":
      return `${who} waived part of your debt in ${group}`;
    case "EXPENSE_RECORDED":
      return `${who} recorded an expense in ${group}`;
    case "EXPENSE_CORRECTED":
      return `${who} corrected an expense in ${group}`;
    case "EXPENSE_REMOVED":
      return `${who} removed an expense in ${group}`;
    case "MEMBER_LEFT":
      return `You left ${group}`;
    case "EXPENSE_REJECTED":
      return `${entry.expenseTitle ? `"${entry.expenseTitle}"` : "An expense"} was not ${NOT_DONE_TO_EXPENSE[entry.change ?? ""] ?? "saved"} in ${group}: ${textForCode(entry.reason)}`;
    case "PAYMENT_NOT_RECORDED":
      return `Your ${entry.change === "WAIVER" ? "waiver" : "payment"} in ${group} was not recorded: ${textForCode(entry.reason)}`;
    case "MEMBERSHIP_CHANGE_REFUSED":
      return `You could not ${NOT_DONE_TO_MEMBERSHIP[entry.change ?? ""] ?? "change"} ${group}: ${textForCode(entry.reason)}`;
  }
}

function formatOccurredAt(timestamp: string): string {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(
    new Date(timestamp),
  );
}

/**
 * One payment waiting for my answer (R16): confirm, or reject with a reason. The caller sends the answer and asks the
 * inbox again; `busy` disables the buttons meanwhile, so a double click sends one request.
 */
function PaymentRow({
  payment,
  debtorName,
  busy,
  onConfirm,
  onReject,
}: {
  payment: SettlementPayment;
  debtorName: string;
  busy: boolean;
  onConfirm: () => void;
  onReject: (reason: string) => void;
}) {
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  return (
    <li className="flex flex-col gap-2 px-5 py-4">
      <span className="font-bold">{`${debtorName} marked ${formatEuro(amountToCents(payment.amount))} as paid to you`}</span>
      {payment.note && <span className="text-sm text-muted">Note: “{payment.note}”</span>}
      <Link href={`/groups/${payment.groupId}`} className="link-action self-start text-sm">
        Open group
      </Link>
      {!rejecting && (
        <span className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            aria-label={`Confirm payment from ${debtorName}`}
            className="btn-primary"
          >
            Confirm
          </button>
          <button
            type="button"
            onClick={() => setRejecting(true)}
            disabled={busy}
            aria-label={`Reject payment from ${debtorName}`}
            className="btn-danger"
          >
            Reject
          </button>
        </span>
      )}
      {rejecting && (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (reason.trim()) onReject(reason.trim());
          }}
        >
          <label className="flex flex-col gap-1 font-bold">
            Reason
            <input className="font-normal" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} />
          </label>
          <span className="flex flex-wrap gap-3">
            <button type="submit" disabled={busy || !reason.trim()} className="btn-danger">
              Send rejection
            </button>
            <button type="button" disabled={busy} onClick={() => setRejecting(false)} className="btn-secondary">
              Cancel
            </button>
          </span>
        </form>
      )}
    </li>
  );
}

/** What happened, newest first. It waits for the names once, so "Someone" does not flash up on opening the page. */
function EntryList({ entries, newIds }: { entries: Notification[]; newIds?: ReadonlySet<string> }) {
  const { names, settled } = useUserNames(entries.flatMap((entry) => entry.actorId ?? []));
  return (
    <section aria-label="Notifications" className="flex flex-col gap-3">
      <h2 className="text-2xl">Notifications</h2>
      {!settled && <p>Loading…</p>}
      {settled && (
        <ul className="card divide-y">
          {entries.map((entry) => (
            <li key={entry.id} className="flex flex-wrap items-center gap-3 px-5 py-4">
              {newIds?.has(entry.id) ? (
                <>
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="font-bold">{describe(entry, names)}</span>
                    <span className="text-xs font-normal text-muted">{formatOccurredAt(entry.occurredAt)}</span>
                  </div>
                  <span className="rounded-full bg-warning px-3 py-0.5 text-sm font-bold text-on-warning">New</span>
                </>
              ) : (
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="text-muted">{describe(entry, names)}</span>
                  <span className="text-xs text-muted">{formatOccurredAt(entry.occurredAt)}</span>
                </div>
              )}
              {!WITHOUT_GROUP_LINK.includes(entry.type) && (
                <Link href={`/groups/${entry.group.id}`} className="text-sm font-bold underline">
                  Open group
                </Link>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * The inbox page (board B-03, design 2026-11-23, U5): what waits for my answer (state: open invitations to accept or
 * decline, payments to confirm or reject) first, then what happened (entries). One call to `/api/inbox` returns the
 * three parts; each may be null when its source failed. It reads the shared inbox query, so an answer given here
 * disappears from a group's Settle up tab too (F3). Opening the page reads every entry (team request 02.12.26: no
 * "mark as read" button): the count in the top bar drops at once, and the entries that were new keep their "New" badge
 * until the page is left.
 */
export function Inbox() {
  const router = useRouter();
  const { inbox, error: loadError } = useInbox();
  const reloadInbox = useReloadInbox();
  const { confirm, reject } = useAnswerPayment();
  const [busyId, setBusyId] = useState<string>();
  const [error, setError] = useState<unknown>();
  // The entries that were unread when the page opened; set once, so they stay marked "New" during this visit.
  const [newIds, setNewIds] = useState<Set<string>>();
  const markedRead = useRef(false);

  useEffect(() => {
    const notifications = inbox?.notifications;
    if (!notifications || markedRead.current) return;
    markedRead.current = true;
    setNewIds(new Set(notifications.items.filter((entry) => !entry.readAt).map((entry) => entry.id)));
    if (notifications.unreadCount > 0) {
      // A failure only leaves the count as it was; the page itself works without it.
      void api("/notifications/read-all", { method: "POST" })
        .then(() => reloadInbox())
        .catch(() => undefined);
    }
  }, [inbox, reloadInbox]);

  /**
   * Runs one action, then asks again so the screen shows the truth. A 404 means the thing is already done (an
   * invitation answered in a second tab, a double click): nothing to report, just refresh. Payments have the same rule
   * inside `useAnswerPayment`.
   */
  async function perform(action: () => Promise<unknown>, rowId?: string) {
    setBusyId(rowId);
    setError(undefined);
    try {
      await action();
    } catch (e) {
      const alreadyDone = e instanceof ApiError && e.status === 404;
      if (!alreadyDone) setError(e);
    } finally {
      setBusyId(undefined);
    }
    await reloadInbox();
  }

  const accept = (invitation: PendingInvitation) =>
    perform(async () => {
      const group = await api<Group>(`/invitations/${invitation.invitationId}/accept`, { method: "POST" });
      router.push(`/groups/${group.id}`);
    }, invitation.invitationId);

  const decline = (invitation: PendingInvitation) =>
    perform(() => api(`/invitations/${invitation.invitationId}/decline`, { method: "POST" }), invitation.invitationId);

  const confirmPayment = (payment: SettlementPayment) => perform(() => confirm(payment), payment.id);

  const rejectPayment = (payment: SettlementPayment, note: string) => perform(() => reject(payment, note), payment.id);

  const openInvitations = inbox?.invitations ?? [];
  const waitingPayments = inbox?.payments ?? [];
  const waitingIds = [
    ...openInvitations.map((invitation) => invitation.invitedBy),
    ...waitingPayments.map((payment) => payment.fromDebtor),
  ];
  const { names: waitingNames, settled: waitingSettled } = useUserNames(waitingIds);

  if (loadError && !inbox) return <ErrorBanner error={loadError} onRetry={() => void reloadInbox()} />;
  if (!inbox) return <p>Loading…</p>;

  const { invitations, notifications, payments } = inbox;
  const entries = notifications?.items ?? [];
  const waiting = openInvitations.length + waitingPayments.length;
  const empty = waiting === 0 && entries.length === 0;
  const nameOf = (userId: string) => waitingNames.get(userId) ?? "Someone";

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-4xl sm:text-5xl">Inbox</h1>
      </div>
      <ErrorBanner error={error} />
      {invitations === null && <p className="text-muted">Invitations could not be loaded.</p>}
      {payments === null && <p className="text-muted">Payments could not be loaded.</p>}
      {notifications === null && <p className="text-muted">Entries could not be loaded.</p>}

      {waiting > 0 && (
        <section aria-label="Needs your answer" className="flex flex-col gap-3">
          <h2 className="text-2xl">Needs your answer</h2>
          {!waitingSettled && <p>Loading…</p>}
          {waitingSettled && (
            <ul className="card divide-y border-accent">
              {openInvitations.map((invitation) => (
                <li key={invitation.invitationId} className="flex flex-col gap-2 px-5 py-4">
                  <span className="font-bold">{`${nameOf(invitation.invitedBy)} invited you to ${invitation.group.name}${invitation.role === "ADMIN" ? " as an admin" : ""}`}</span>
                  <span className="text-sm text-muted">You only share in expenses recorded after you join.</span>
                  <span className="flex flex-wrap gap-3">
                    <button
                      type="button"
                      onClick={() => void accept(invitation)}
                      disabled={busyId === invitation.invitationId}
                      aria-label={`Accept invitation to ${invitation.group.name}`}
                      className="btn-primary"
                    >
                      Accept
                    </button>
                    <button
                      type="button"
                      onClick={() => void decline(invitation)}
                      disabled={busyId === invitation.invitationId}
                      aria-label={`Decline invitation to ${invitation.group.name}`}
                      className="btn-danger"
                    >
                      Decline
                    </button>
                  </span>
                </li>
              ))}
              {waitingPayments.map((payment) => (
                <PaymentRow
                  key={payment.id}
                  payment={payment}
                  debtorName={nameOf(payment.fromDebtor)}
                  busy={busyId === payment.id}
                  onConfirm={() => void confirmPayment(payment)}
                  onReject={(note) => void rejectPayment(payment, note)}
                />
              ))}
            </ul>
          )}
        </section>
      )}

      {entries.length > 0 && <EntryList entries={entries} newIds={newIds} />}

      {empty && invitations !== null && payments !== null && notifications !== null && (
        <p className="card p-6 text-muted">Inbox is empty. No invitations, no payments waiting, no news.</p>
      )}
    </div>
  );
}
