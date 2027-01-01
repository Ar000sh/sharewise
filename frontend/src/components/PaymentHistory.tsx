"use client";

import { useState } from "react";
import type { components } from "@/api/schema";
import { ErrorBanner } from "@/components/ErrorBanner";
import { amountToCents, formatEuro } from "@/lib/money";
import { useApi } from "@/lib/useApi";
import { useUserNames } from "@/lib/useUserNames";

type SettlementPayment = components["schemas"]["SettlementPayment"];
type Status = SettlementPayment["status"];

const FILTERS: { label: string; status?: Status }[] = [
  { label: "All" },
  { label: "Pending", status: "PENDING" },
  { label: "Confirmed", status: "CONFIRMED" },
  { label: "Rejected", status: "REJECTED" },
  { label: "Waived", status: "WAIVED" },
];

/** CHECKING: settlement waits for the group's answer, usually a second; a refusal removes the payment again. */
const STATUS_LABEL: Record<Status, string> = {
  CHECKING: "Being checked",
  PENDING: "Pending",
  CONFIRMED: "Confirmed",
  REJECTED: "Rejected",
  WAIVED: "Waived",
};

/** "27 Jul" from an API timestamp, in the viewer's time zone (a moment, unlike an expense date). */
function shortDate(timestamp: string): string {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" }).format(new Date(timestamp));
}

/**
 * Every settlement payment of the group with its status, newest first (requirement F8, board B-07): what was reported,
 * confirmed, rejected or waived, by whom, with the note. It changes the balances only through what it shows as
 * confirmed or waived; it is a record, not an action.
 */
export function PaymentHistory({ groupId, currentUserId }: { groupId: string; currentUserId: string }) {
  const { data: payments, error } = useApi<SettlementPayment[]>(`/groups/${groupId}/settlement-payments`, { poll: true });
  const [filter, setFilter] = useState<Status>();
  const personIds = (payments ?? []).flatMap((p) => [p.fromDebtor, p.toCreditor]);
  const { names, settled: namesSettled } = useUserNames(personIds);

  const name = (id: string) => (id === currentUserId ? "you" : (names.get(id) ?? "Unknown user"));
  const shown = payments?.filter((p) => !filter || p.status === filter) ?? [];

  return (
    <section aria-label="Payment history" className="flex flex-col gap-3">
      <h2 className="text-2xl">Payment history</h2>
      <div role="group" aria-label="Show" className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button
            key={f.label}
            type="button"
            aria-pressed={filter === f.status}
            onClick={() => setFilter(f.status)}
            className="chip"
          >
            {f.label}
          </button>
        ))}
      </div>
      <ErrorBanner error={error} />
      {(!payments || !namesSettled) && !error && <p>Loading…</p>}
      {payments && namesSettled && shown.length === 0 && (
        <p className="text-muted">No payments yet. Payments you report or receive appear here with their status.</p>
      )}
      {namesSettled && shown.length > 0 && (
        <ul className="card divide-y">
          {shown.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-4">
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="font-bold">
                  {name(p.fromDebtor)} → {name(p.toCreditor)}
                </span>
                <span className="text-sm text-muted">
                  {shortDate(p.createdAt)}
                  {p.note && ` · “${p.note}”`}
                </span>
              </div>
              <span className="font-bold tabular-nums">{formatEuro(amountToCents(p.amount))}</span>
              <span
                className={`rounded-full border-2 px-3 py-0.5 text-sm font-bold ${
                  p.status === "CONFIRMED" || p.status === "WAIVED"
                    ? "border-positive text-positive"
                    : p.status === "REJECTED"
                      ? "border-negative text-negative"
                      : "border-transparent bg-warning text-on-warning"
                }`}
              >
                {STATUS_LABEL[p.status]}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
