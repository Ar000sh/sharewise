"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import type { components } from "@/api/schema";
import { Avatar } from "@/components/Avatar";
import { Dialog } from "@/components/Dialog";
import { ErrorBanner } from "@/components/ErrorBanner";
import { Toast } from "@/components/Toast";
import { api } from "@/lib/api";
import { formatDay } from "@/lib/dates";
import { amountToCents, formatEuro, formatSignedEuro, yourPartCents } from "@/lib/money";

type Expense = components["schemas"]["Expense"];
type Member = components["schemas"]["Member"];
type GroupStatus = components["schemas"]["GroupDetail"]["status"];

/** How a row names the split strategy, in the words of the form's modes (glossary: "split between"). */
const SPLIT_WORDS: Record<Expense["splitStrategy"], string> = {
  EQUAL: "equally",
  EXACT: "exact amounts",
  PERCENTAGE: "by percentages",
};

const STATUS_LABELS: Record<Exclude<Expense["status"], "ACTIVE">, string> = {
  CORRECTED: "Corrected",
  REMOVED: "Removed",
};

/** Consecutive expenses of the same date, in the order the API gives them (newest first). */
function byDay(expenses: Expense[]): { date: string; expenses: Expense[] }[] {
  const days: { date: string; expenses: Expense[] }[] = [];
  for (const expense of expenses) {
    const last = days.at(-1);
    if (last?.date === expense.date) last.expenses.push(expense);
    else days.push({ date: expense.date, expenses: [expense] });
  }
  return days;
}

/**
 * The expenses of a group grouped by day (board B-04). Each row says who paid, how it is split and what it means for
 * the person looking: their part, plus or minus, with the sign and not only the colour telling the direction.
 */
export function ExpenseList({
  expenses,
  members,
  currentUserId,
  groupId,
  groupStatus = "OPEN",
  isAdmin = false,
  onChanged,
}: {
  expenses: Expense[];
  members: Member[];
  currentUserId: string;
  groupId?: string;
  groupStatus?: GroupStatus;
  isAdmin?: boolean;
  onChanged?: () => void;
}) {
  const [expandedId, setExpandedId] = useState<string>();
  const [removing, setRemoving] = useState<Expense>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const [notice, setNotice] = useState<string>();
  const dismissNotice = useCallback(() => setNotice(undefined), []);

  if (expenses.length === 0) {
    return (
      <div className="card flex flex-col gap-1 p-6">
        <h2 className="text-2xl">No expenses yet</h2>
        <p className="text-muted">Record the first one. Everyone in the group sees it.</p>
      </div>
    );
  }

  const nameOf = (id: string) => members.find((m) => m.userId === id)?.displayName ?? "Former member";

  async function confirmRemove() {
    if (!removing || !groupId || busy) return;
    setBusy(true);
    setError(undefined);
    try {
      await api(`/groups/${groupId}/expenses/${removing.id}`, { method: "DELETE" });
      setRemoving(undefined);
      onChanged?.();
      setNotice("Expense removed.");
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      {byDay(expenses).map((day) => (
        <section key={day.date} aria-label={formatDay(day.date)}>
          <h2 className="px-1 pt-3 pb-1 font-sans text-sm font-bold tracking-normal text-muted">{formatDay(day.date)}</h2>
          <ul className="card divide-y">
            {day.expenses.map((e) => {
              const part = yourPartCents(e, currentUserId);
              const inactive = e.status !== "ACTIVE";
              const expanded = expandedId === e.id;
              const canEdit =
                Boolean(groupId) &&
                groupStatus === "OPEN" &&
                e.status === "ACTIVE" &&
                (isAdmin || e.recordedBy === currentUserId || e.paidBy === currentUserId);

              return (
                <li key={e.id} className="flex flex-col gap-3 px-5 py-4">
                  <div className="flex items-center gap-4">
                    <Avatar userId={e.paidBy} name={nameOf(e.paidBy)} />
                    <button
                      type="button"
                      aria-expanded={expanded}
                      onClick={() => setExpandedId(expanded ? undefined : e.id)}
                      className="flex min-w-0 flex-1 flex-col text-left"
                    >
                      <span className="flex flex-wrap items-center gap-2 font-bold">
                        <span className={inactive ? "text-muted line-through" : ""}>{e.title}</span>
                        {e.status !== "ACTIVE" && (
                          <span className="rounded-full bg-surface-2 px-2.5 py-0.5 text-xs font-bold text-muted">
                            {STATUS_LABELS[e.status]}
                          </span>
                        )}
                      </span>
                      <span className="text-sm text-muted">
                        {e.paidBy === currentUserId ? "You" : nameOf(e.paidBy)} paid · {SPLIT_WORDS[e.splitStrategy]} between{" "}
                        {e.shares.length}
                      </span>
                    </button>
                    <div className="flex flex-col items-end">
                      <span className={`font-bold whitespace-nowrap tabular-nums ${inactive ? "text-muted line-through" : ""}`}>
                        {formatEuro(amountToCents(e.totalAmount))}
                      </span>
                      <span
                        className={`text-sm whitespace-nowrap tabular-nums ${
                          inactive ? "text-muted" : part > 0 ? "text-positive" : part < 0 ? "text-negative" : "text-muted"
                        }`}
                      >
                        your part {formatSignedEuro(part)}
                      </span>
                    </div>
                  </div>
                  {expanded && (
                    <div className="flex flex-col gap-3 rounded-2xl bg-surface-2 p-4 text-sm">
                      <p className="text-muted">Recorded by {e.recordedBy === currentUserId ? "You" : nameOf(e.recordedBy)}</p>
                      <ul aria-label={`Split details for ${e.title}`} className="flex flex-col gap-1">
                        {e.shares.map((s) => (
                          <li key={s.participantId} className="flex justify-between gap-2">
                            <span>{nameOf(s.participantId)}</span>
                            <span className="font-bold tabular-nums">{formatEuro(amountToCents(s.owedShare))}</span>
                          </li>
                        ))}
                      </ul>
                      {canEdit && groupId && (
                        <div className="flex flex-wrap gap-2 pt-1">
                          <Link href={`/groups/${groupId}/expenses/${e.id}/edit`} className="btn-secondary">
                            Correct
                          </Link>
                          <button
                            type="button"
                            onClick={() => {
                              setError(undefined);
                              setRemoving(e);
                            }}
                            className="btn-secondary"
                          >
                            Remove
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {removing && (
        <Dialog title={`Remove “${removing.title}”?`} onClose={() => !busy && setRemoving(undefined)}>
          <p className="text-muted">The expense stays visible as removed, and balances will be reversed automatically.</p>
          <ErrorBanner error={error} />
          <div className="flex flex-wrap gap-3">
            <button type="button" onClick={() => void confirmRemove()} disabled={busy} className="btn-primary">
              Remove expense
            </button>
            <button type="button" onClick={() => setRemoving(undefined)} disabled={busy} className="btn-secondary">
              Cancel
            </button>
          </div>
        </Dialog>
      )}
      {notice && <Toast message={notice} onDismiss={dismissNotice} />}
    </div>
  );
}
