"use client";

import Link from "next/link";
import { useState } from "react";
import type { components } from "@/api/schema";
import { ErrorBanner } from "@/components/ErrorBanner";
import { api } from "@/lib/api";
import {
  amountToCents,
  centsToAmount,
  equalShares,
  eurosToCents,
  formatEuro,
  formatPercent,
  percentageShares,
  percentToHundredths,
} from "@/lib/money";

type Expense = components["schemas"]["Expense"];
type Member = components["schemas"]["Member"];
type SplitStrategy = "EQUAL" | "EXACT" | "PERCENTAGE";

const SPLIT_OPTIONS: [SplitStrategy, string][] = [
  ["EQUAL", "Equally"],
  ["EXACT", "Exact amounts"],
  ["PERCENTAGE", "Percentages"],
];

type Props = {
  groupId: string;
  members: Member[];
  currentUserId: string;
  initialExpense?: Expense;
  onRecorded: () => void;
};

function today(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function initialTypedShares(expense: Expense | undefined): Record<string, string> {
  if (!expense) return {};
  if (expense.splitStrategy === "EXACT") {
    return Object.fromEntries(expense.shares.map((s) => [s.participantId, s.owedShare]));
  }
  if (expense.splitStrategy === "PERCENTAGE" && expense.shares.length > 0) {
    const total = amountToCents(expense.totalAmount);
    if (total <= 0) return {};
    const basisPoints = expense.shares.map((s) => Math.round((amountToCents(s.owedShare) / total) * 10000));
    const diff = 10000 - basisPoints.reduce((a, b) => a + b, 0);
    basisPoints[0] += diff;
    return Object.fromEntries(expense.shares.map((s, i) => [s.participantId, (basisPoints[i] / 100).toFixed(2)]));
  }
  return {};
}

export function ExpenseForm({ groupId, members, currentUserId, initialExpense, onRecorded }: Props) {
  const [title, setTitle] = useState(initialExpense?.title ?? "");
  const [amount, setAmount] = useState(initialExpense ? centsToAmount(amountToCents(initialExpense.totalAmount)) : "");
  const [date, setDate] = useState(initialExpense?.date ?? today);
  const [paidBy, setPaidBy] = useState(
    initialExpense?.paidBy ?? members.find((m) => m.userId === currentUserId)?.userId ?? members[0]?.userId ?? "",
  );
  // Only the recorder is in the split at first (R18); everybody else is ticked on purpose. The group page hands this form
  // a new member list whenever somebody joins, and a person nobody ticked must never slip into the split (design
  // 2026-11-11, D1).
  const [included, setIncluded] = useState<string[]>(() =>
    initialExpense
      ? Array.from(new Set([currentUserId, ...initialExpense.shares.map((s) => s.participantId)]))
      : [currentUserId],
  );
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);

  const [splitStrategy, setSplitStrategy] = useState<SplitStrategy>(initialExpense?.splitStrategy ?? "EQUAL");
  // What was typed per member, keyed by userId; only the ticked members count (a box of an unticked member is hidden).
  const [typed, setTyped] = useState<Record<string, string>>(() => initialTypedShares(initialExpense));

  const participants = members.filter((m) => included.includes(m.userId));
  const cents = eurosToCents(amount);
  const parse = splitStrategy === "PERCENTAGE" ? percentToHundredths : eurosToCents;
  const parsed = participants.map((m) => parse(typed[m.userId] ?? ""));
  const typedSum = parsed.reduce<number>((sum, v) => sum + (v ?? 0), 0);
  // percentageShares is only valid for a sum of exactly 100 % (10000 hundredths), so the preview waits for it
  const shares =
    cents === null
      ? []
      : splitStrategy === "EQUAL"
        ? equalShares(cents, participants.length)
        : splitStrategy === "PERCENTAGE" && typedSum === 10000
          ? percentageShares(cents, parsed.map((v) => v ?? 0))
          : [];

  function toggle(userId: string) {
    setIncluded((ids) => (ids.includes(userId) ? ids.filter((id) => id !== userId) : [...ids, userId]));
  }

  function chooseStrategy(strategy: SplitStrategy) {
    setSplitStrategy(strategy);
    setTyped({});
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!title.trim()) return setError("Please enter a title.");
    if (cents === null) return setError("Please enter a valid amount, e.g. 19,99.");
    if (!date) return setError("Please choose a date.");
    if (splitStrategy !== "EQUAL") {
      const unit = splitStrategy === "EXACT" ? "amount" : "percentage";
      const bad = participants.find((_, i) => parsed[i] === null);
      if (bad) return setError(`Please enter a valid ${unit} for ${bad.displayName}.`);
      if (splitStrategy === "EXACT" && typedSum !== cents) {
        return setError(`The amounts must add up to ${formatEuro(cents)}.`);
      }
      if (splitStrategy === "PERCENTAGE" && typedSum !== 10000) {
        return setError("The percentages must add up to 100 %.");
      }
    }
    setBusy(true);
    try {
      const path = initialExpense ? `/groups/${groupId}/expenses/${initialExpense.id}` : `/groups/${groupId}/expenses`;
      await api(path, {
        method: initialExpense ? "PUT" : "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          totalAmount: centsToAmount(cents),
          date,
          paidBy,
          participants: participants.map((m, i) =>
            splitStrategy === "EQUAL"
              ? { participantId: m.userId }
              : { participantId: m.userId, value: centsToAmount(parsed[i] ?? 0) },
          ),
          splitStrategy,
        }),
      });
      setTitle("");
      setAmount("");
      setTyped({});
      setError(undefined);
      onRecorded();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="card flex flex-col gap-5 p-6">
      <div className="flex flex-col gap-1">
        <label htmlFor="expense-amount" className="font-bold">
          Amount (EUR)
        </label>
        <input
          id="expense-amount"
          aria-describedby="expense-amount-hint"
          inputMode="decimal"
          className="font-display text-2xl font-bold"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
        <p id="expense-amount-hint" className="text-sm text-muted">
          Comma or point, at most two decimals.
        </p>
      </div>
      <label className="flex flex-col gap-1 font-bold">
        What was it for?
        <input className="font-normal" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <div className="flex flex-col gap-5 sm:flex-row">
        <label className="flex flex-1 flex-col gap-1 font-bold">
          Paid by
          <select className="font-normal" value={paidBy} onChange={(e) => setPaidBy(e.target.value)}>
            {members.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.displayName}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-1 flex-col gap-1 font-bold">
          Date
          <input type="date" className="font-normal" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
      </div>
      {/* Pills like the group tabs, but real radios underneath, so keyboard and screen readers get a radio group. */}
      <fieldset className="flex flex-wrap gap-2">
        <legend className="pb-2 font-bold">Split</legend>
        {SPLIT_OPTIONS.map(([value, label]) => (
          <label
            key={value}
            className="flex min-h-11 cursor-pointer items-center rounded-full border-2 bg-surface px-4 font-bold has-checked:border-foreground has-checked:bg-foreground has-checked:text-background has-focus-visible:outline-3 has-focus-visible:outline-offset-3 has-focus-visible:outline-focus"
          >
            <input
              type="radio"
              name="splitStrategy"
              className="sr-only"
              checked={splitStrategy === value}
              onChange={() => chooseStrategy(value)}
            />
            {label}
          </label>
        ))}
      </fieldset>
      <fieldset className="flex flex-col gap-2">
        <legend className="pb-2 font-bold">Split between</legend>
        <button
          type="button"
          onClick={() => setIncluded(members.map((m) => m.userId))}
          className="btn-secondary self-start"
        >
          Select everyone
        </button>
        {members.map((m) => (
          <div key={m.userId} className="flex min-h-12 items-center justify-between gap-3">
            <label className="flex items-center gap-3">
              <input
                type="checkbox"
                checked={included.includes(m.userId)}
                disabled={m.userId === currentUserId} // the recorder always takes part (R18)
                onChange={() => toggle(m.userId)}
              />
              {m.displayName}
            </label>
            {splitStrategy !== "EQUAL" && included.includes(m.userId) && (
              <span className="flex items-center gap-2">
                <input
                  className="w-28 text-right tabular-nums"
                  aria-label={`${splitStrategy === "EXACT" ? "Amount" : "Percentage"} for ${m.displayName}`}
                  inputMode="decimal"
                  required
                  value={typed[m.userId] ?? ""}
                  onChange={(e) => setTyped((t) => ({ ...t, [m.userId]: e.target.value }))}
                />
                {/* the label already names the unit for screen readers */}
                <span aria-hidden="true" className="w-4 text-muted">
                  {splitStrategy === "EXACT" ? "€" : "%"}
                </span>
              </span>
            )}
          </div>
        ))}
        <p className="text-sm text-muted">You stay in the split because you record it.</p>
      </fieldset>
      {splitStrategy === "EXACT" && cents !== null && (
        <p className="text-sm text-muted">Remaining: {formatEuro(cents - typedSum)}</p>
      )}
      {splitStrategy === "PERCENTAGE" && <p className="text-sm text-muted">Sum: {formatPercent(typedSum)}</p>}
      {shares.length > 0 && (
        <ul aria-label="Shares" className="card divide-y bg-surface-2 text-sm">
          {participants.map((m, i) => (
            <li key={m.userId} className="flex justify-between px-4 py-2">
              <span>{m.displayName}</span>
              <span className="font-bold tabular-nums">{formatEuro(shares[i])}</span>
            </li>
          ))}
        </ul>
      )}
      <ErrorBanner error={error} />
      <div className="flex flex-wrap gap-3">
        <button type="submit" disabled={busy} className="btn-primary">
          {initialExpense ? "Save correction" : "Save expense"}
        </button>
        <Link href={`/groups/${groupId}`} className="btn-secondary">
          Cancel
        </Link>
      </div>
      <p className="rounded-2xl bg-surface-2 px-4 py-3 text-sm">
        <span className="font-bold">After you save,</span> it shows in the list at once. Balances show “Updating…” for a
        moment, then catch up.
      </p>
    </form>
  );
}
