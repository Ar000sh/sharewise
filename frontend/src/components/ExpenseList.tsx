"use client";

import Link from "next/link";
import { useId, useState } from "react";
import type { components } from "@/api/schema";
import { Avatar } from "@/components/Avatar";
import { Dialog } from "@/components/Dialog";
import { ErrorBanner } from "@/components/ErrorBanner";
import { api } from "@/lib/api";
import { formatDay } from "@/lib/dates";
import { amountToCents, formatEuro, formatSignedEuro, yourPartCents } from "@/lib/money";

type Expense = components["schemas"]["Expense"];
type Member = components["schemas"]["Member"];

const SPLIT_WORDS: Record<Expense["splitStrategy"], string> = {
  EQUAL: "equally",
  EXACT: "exact amounts",
  PERCENTAGE: "by percentages",
};

const PAGE_SIZE = 15;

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
  formerMembers?: Member[];
  currentUserId: string;
  change?: { groupId: string; isAdmin: boolean; onChanged: () => void };
};

/**
 * Day-grouped expense timeline with progressive disclosure search, filtering, and pagination
 * for larger groups while staying clean for small groups.
 */
export function ExpenseList({ expenses, members, formerMembers = [], currentUserId, change }: Props) {
  const filterId = useId();
  const [history, setHistory] = useState<Expense>();
  const [removing, setRemoving] = useState<Expense>();
  const [removeError, setRemoveError] = useState<unknown>();
  const [busy, setBusy] = useState(false);

  const [showFilters, setShowFilters] = useState(false);
  const [query, setQuery] = useState("");
  const [payer, setPayer] = useState("");
  const [status, setStatus] = useState("");
  const [sort, setSort] = useState("newest");
  const [page, setPage] = useState(1);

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

  const isMember = (id: string) => members.some((m) => m.userId === id);
  const canChange = (e: Expense) =>
    change !== undefined &&
    e.status !== "REMOVED" &&
    (change.isAdmin || e.recordedBy === currentUserId || e.paidBy === currentUserId) &&
    isMember(e.paidBy) &&
    e.shares.every((s) => isMember(s.participantId));

  const payers = [...new Set(expenses.map((e) => e.paidBy))].map((id) => [id, nameOf(id)] as const);
  const needle = query.trim().toLocaleLowerCase();
  const activeFilterCount = Number(Boolean(needle)) + Number(Boolean(payer)) + Number(Boolean(status)) + Number(sort !== "newest");

  const filtered = expenses
    .filter((e) => {
      if (payer && e.paidBy !== payer) return false;
      if (status && e.status !== status) return false;
      if (needle && !`${e.title} ${nameOf(e.paidBy)}`.toLocaleLowerCase().includes(needle)) return false;
      return true;
    })
    .sort((a, b) => {
      if (sort === "oldest") return a.date.localeCompare(b.date);
      if (sort === "highest") return amountToCents(b.totalAmount) - amountToCents(a.totalAmount);
      if (sort === "lowest") return amountToCents(a.totalAmount) - amountToCents(b.totalAmount);
      if (sort === "title") return a.title.localeCompare(b.title);
      return b.date.localeCompare(a.date);
    });

  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const current = Math.min(page, pages);
  const start = (current - 1) * PAGE_SIZE;
  const visible = filtered.slice(start, start + PAGE_SIZE);
  const showControls = expenses.length > 5 || activeFilterCount > 0;

  function resetFilters() {
    setQuery("");
    setPayer("");
    setStatus("");
    setSort("newest");
    setPage(1);
  }

  async function remove(expense: Expense) {
    if (!change) return;
    setBusy(true);
    try {
      await api(`/groups/${change.groupId}/expenses/${expense.id}`, { method: "DELETE" });
      closeRemove();
      change.onChanged();
    } catch (err) {
      setRemoveError(err);
    } finally {
      setBusy(false);
    }
  }

  function closeRemove() {
    setRemoving(undefined);
    setRemoveError(undefined);
  }

  return (
    <div className="flex flex-col gap-3">
      {showControls && (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm text-muted">
              {filtered.length === expenses.length
                ? `${expenses.length} expenses`
                : `${filtered.length} of ${expenses.length} matching`}
              {filtered.length > PAGE_SIZE ? ` · showing ${start + 1}–${Math.min(start + PAGE_SIZE, filtered.length)}` : ""}
            </span>
            <button
              type="button"
              aria-expanded={showFilters}
              onClick={() => setShowFilters((open) => !open)}
              className="chip"
            >
              {activeFilterCount > 0 ? `Search & filter (${activeFilterCount})` : "Search & filter"}
            </button>
          </div>
          {showFilters && (
            <div className="grid gap-3 rounded-2xl border border-line bg-surface-2 p-4 sm:grid-cols-2 lg:grid-cols-4">
              <label className="flex flex-col gap-1 text-sm font-bold" htmlFor={`${filterId}-search`}>
                Search
                <input
                  id={`${filterId}-search`}
                  type="search"
                  className="w-full font-normal"
                  placeholder="Title or payer…"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setPage(1);
                  }}
                />
              </label>
              <label className="flex flex-col gap-1 text-sm font-bold">
                Paid by
                <select
                  className="w-full font-normal"
                  value={payer}
                  onChange={(e) => {
                    setPayer(e.target.value);
                    setPage(1);
                  }}
                >
                  <option value="">Everyone</option>
                  {payers.map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-sm font-bold">
                Status
                <select
                  className="w-full font-normal"
                  value={status}
                  onChange={(e) => {
                    setStatus(e.target.value);
                    setPage(1);
                  }}
                >
                  <option value="">All</option>
                  <option value="ACTIVE">Active</option>
                  <option value="CORRECTED">Corrected</option>
                  <option value="REMOVED">Removed</option>
                </select>
              </label>
              <label className="flex flex-col gap-1 text-sm font-bold">
                Sort
                <select
                  className="w-full font-normal"
                  value={sort}
                  onChange={(e) => {
                    setSort(e.target.value);
                    setPage(1);
                  }}
                >
                  <option value="newest">Newest first</option>
                  <option value="oldest">Oldest first</option>
                  <option value="highest">Highest amount</option>
                  <option value="lowest">Lowest amount</option>
                  <option value="title">Title A–Z</option>
                </select>
              </label>
              {activeFilterCount > 0 && (
                <button type="button" onClick={resetFilters} className="btn-secondary justify-self-start">
                  Clear filters
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {visible.length === 0 ? (
        <div className="card flex flex-col gap-2 p-6">
          <p className="font-bold">No expenses match these filters.</p>
          <button type="button" onClick={resetFilters} className="btn-secondary self-start">
            Clear filters
          </button>
        </div>
      ) : (
        byDay(visible).map((day) => (
          <section key={day.date} aria-label={formatDay(day.date)}>
            <h2 className="px-1 pt-2 pb-1 font-sans text-sm font-bold tracking-normal text-muted">{formatDay(day.date)}</h2>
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
                        {e.paidBy === currentUserId ? "You" : nameOf(e.paidBy)} paid · {SPLIT_WORDS[e.splitStrategy]} between{" "}
                        {e.shares.length}
                      </span>
                    </div>
                    <div className="flex flex-col items-end">
                      <span className={`font-bold whitespace-nowrap tabular-nums ${removed ? "text-muted line-through" : ""}`}>
                        {formatEuro(amountToCents(e.totalAmount))}
                      </span>
                      {removed ? (
                        <span className="text-sm text-muted">no longer counts</span>
                      ) : (
                        <span
                          className={`text-sm whitespace-nowrap tabular-nums ${
                            part > 0 ? "text-positive" : part < 0 ? "text-negative" : "text-muted"
                          }`}
                        >
                          your part {formatSignedEuro(part)}
                        </span>
                      )}
                    </div>
                    {(e.revisions.length > 0 || canChange(e)) && (
                      <div className="flex w-full flex-wrap justify-end gap-2">
                        {e.revisions.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setHistory(e)}
                            aria-label={`History of ${e.title}`}
                            className="btn-secondary"
                          >
                            History
                          </button>
                        )}
                        {canChange(e) && change && (
                          <>
                            <Link
                              href={`/groups/${change.groupId}/expenses/${e.id}/correct`}
                              aria-label={`Correct ${e.title}`}
                              className="btn-secondary"
                            >
                              Correct
                            </Link>
                            <button
                              type="button"
                              onClick={() => setRemoving(e)}
                              aria-label={`Remove ${e.title}`}
                              className="btn-danger"
                            >
                              Remove
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      )}

      {pages > 1 && (
        <nav aria-label="Expense pages" className="flex flex-wrap items-center justify-between gap-3 pt-1 text-sm">
          <span className="text-muted">
            Page {current} of {pages}
          </span>
          <div className="flex gap-2">
            <button type="button" className="btn-secondary" disabled={current === 1} onClick={() => setPage(current - 1)}>
              Previous
            </button>
            <button type="button" className="btn-secondary" disabled={current === pages} onClick={() => setPage(current + 1)}>
              Next
            </button>
          </div>
        </nav>
      )}

      <p className="px-1 text-sm text-muted">
        Removed expenses stay visible but do not count. Someone who left stays named, marked “left”.
      </p>

      {history && (
        <Dialog title={`History of ${history.title}`} onClose={() => setHistory(undefined)}>
          <ol className="flex flex-col gap-3">
            {history.revisions.map((r, i) => (
              <li key={i} className="flex flex-col gap-1 rounded-2xl bg-surface-2 px-4 py-3 text-sm">
                <span className="font-bold">
                  {nameOf(r.correctedBy)} corrected it on {formatDay(r.correctedAt.slice(0, 10))}
                </span>
                {r.reason && <span>“{r.reason}”</span>}
                <span className="text-muted">
                  Before: {r.previous.title}, {formatEuro(amountToCents(r.previous.totalAmount))}, paid by{" "}
                  {nameOf(r.previous.paidBy)}, {SPLIT_WORDS[r.previous.splitStrategy]} between {r.previous.shares.length}
                </span>
              </li>
            ))}
          </ol>
          {history.status === "REMOVED" && <p className="text-sm text-muted">It was removed afterwards.</p>}
          <button type="button" onClick={() => setHistory(undefined)} className="btn-secondary self-start">
            Close
          </button>
        </Dialog>
      )}
      {removing && (
        <Dialog title={`Remove ${removing.title}?`} onClose={closeRemove}>
          <p>
            The expense stays in the list, struck through, but no longer counts. Balances are booked back for everybody in
            it.
          </p>
          <ErrorBanner error={removeError} />
          <div className="flex flex-wrap gap-3">
            <button type="button" onClick={() => void remove(removing)} disabled={busy} className="btn-danger">
              Remove expense
            </button>
            <button type="button" onClick={closeRemove} className="btn-secondary">
              Cancel
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
