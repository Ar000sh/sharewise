"use client";

import type { components } from "@/api/schema";
import { Avatar } from "@/components/Avatar";
import { CorrectExpenseForm } from "@/components/CorrectExpenseForm";
import { RecordBrowser } from "@/components/RecordBrowser";
import { RemoveExpenseForm } from "@/components/RemoveExpenseForm";
import { formatDay } from "@/lib/dates";
import { amountToCents, formatEuro, formatSignedEuro, yourPartCents } from "@/lib/money";

type Expense = components["schemas"]["Expense"];
type Member = components["schemas"]["Member"];

/** How a row names the split strategy, in the words of the form's modes (glossary: "split between"). */
const SPLIT_WORDS: Record<Expense["splitStrategy"], string> = {
  EQUAL: "equally",
  EXACT: "exact amounts",
  PERCENTAGE: "by percentages",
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

type Props = {
  expenses: Expense[];
  members: Member[];
  /** People who left or were removed: old expenses name them as "Bob (left)" (R13). */
  formerMembers?: Member[];
  currentUserId: string;
  /**
   * Set only while the group is open (R5): then the recorder, the payer and an admin get "Correct" and "Remove" on an
   * expense that is not removed (R6). Only a hint for the screen: the backend checks the same rules.
   */
  correction?: { groupId: string; caller: string; isAdmin: boolean; onCorrected: () => void };
};

/**
 * The expenses of a group grouped by day (board B-04). Each row says who paid, how it is split and what it means for
 * the person looking: their part, plus or minus, with the sign and not only the colour telling the direction. A
 * removed expense stays in the list, struck through, and no longer counts (R8).
 */
export function ExpenseList({ expenses, members, formerMembers = [], currentUserId, correction }: Props) {
  if (expenses.length === 0) {
    return (
      <div className="card flex flex-col gap-1 p-6">
        <h2 className="text-2xl">No expenses yet</h2>
        <p className="text-muted">Record the first one. Everyone in the group sees it.</p>
      </div>
    );
  }

  const nameOf = (id: string) => {
    const member = members.find((m) => m.userId === id);
    if (member) return member.displayName;
    const former = formerMembers.find((m) => m.userId === id);
    return former ? `${former.displayName} (left)` : "Former member";
  };

  return (
    <RecordBrowser
      label="Expenses"
      records={expenses.map((expense) => ({
        ...expense,
        personId: expense.paidBy,
        person: nameOf(expense.paidBy),
        cents: amountToCents(expense.totalAmount),
      }))}
    >
      {(visible) => <div className="flex flex-col gap-2">
      {byDay(visible).map((day) => (
        <section key={day.date} aria-label={formatDay(day.date)}>
          <h2 className="px-1 pt-3 pb-1 font-sans text-sm font-bold tracking-normal text-muted">{formatDay(day.date)}</h2>
          <ul className="card divide-y">
            {day.expenses.map((e) => {
              const removed = e.status === "REMOVED";
              const part = yourPartCents(e, currentUserId);
              return (
                <li key={e.id} className="flex flex-wrap items-center gap-4 px-5 py-4">
                  <Avatar userId={e.paidBy} name={nameOf(e.paidBy)} />
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className={`font-bold ${removed ? "text-muted line-through" : ""}`}>{e.title}</span>
                      {e.status !== "ACTIVE" && (
                        <span className="rounded-full border-2 border-muted px-2 text-xs font-bold text-muted">
                          {removed ? "Removed" : "Corrected"}
                        </span>
                      )}
                    </span>
                    <span className="text-sm text-muted">
                      {e.paidBy === currentUserId ? "You" : nameOf(e.paidBy)} paid · {SPLIT_WORDS[e.splitStrategy]} between {e.shares.length}
                    </span>
                    {correction && e.status === "ACTIVE" &&
                      (correction.isAdmin || correction.caller === e.paidBy || correction.caller === e.recordedBy) && (
                        <div className="mt-2 flex flex-col gap-2">
                          {e.splitStrategy === "EQUAL" && (
                            <CorrectExpenseForm groupId={correction.groupId} expense={e} onCorrected={correction.onCorrected} />
                          )}
                          <RemoveExpenseForm groupId={correction.groupId} expense={e} onRemoved={correction.onCorrected} />
                        </div>
                      )}
                  </div>
                  <div className="flex flex-col items-end">
                    <span className={`font-bold whitespace-nowrap tabular-nums ${removed ? "text-muted line-through" : ""}`}>
                      {formatEuro(amountToCents(e.totalAmount))}
                    </span>
                    {removed ? (
                      <span className="text-sm text-muted">no longer counts</span>
                    ) : (
                      <span
                        className={`text-sm whitespace-nowrap tabular-nums ${part > 0 ? "text-positive" : part < 0 ? "text-negative" : "text-muted"}`}
                      >
                        your part {formatSignedEuro(part)}
                      </span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <p className="px-1 text-sm text-muted">
        Removed expenses stay visible but do not count. Someone who left stays named, marked “left”.
      </p>
    </div>}
    </RecordBrowser>
  );
}
