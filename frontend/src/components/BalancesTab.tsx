"use client";

import type { components } from "@/api/schema";
import { Avatar } from "@/components/Avatar";
import { ErrorBanner } from "@/components/ErrorBanner";
import { amountToCents, formatEuro, formatSignedEuro } from "@/lib/money";
import { useApi } from "@/lib/useApi";
import { useGroupChange } from "@/lib/useGroupChange";
import { useLookAgain } from "@/lib/useLookAgain";
import { useUserNames } from "@/lib/useUserNames";

type Balance = components["schemas"]["Balance"];

/**
 * Everybody's net balance. When something in the group changed on this page a moment ago (an expense, a payment
 * answered in the inbox) the tab looks again a few times and says so: the ledger books the change after it was saved.
 */
export function BalancesTab({ groupId }: { groupId: string }) {
  const { data: balances, error, reload } = useApi<Balance[]>(`/groups/${groupId}/balances`, { poll: true });
  const { lastChangedAt } = useGroupChange(groupId);
  const { updating } = useLookAgain(lastChangedAt, reload);
  const { names, settled: namesSettled } = useUserNames(balances?.map((b) => b.userId) ?? []);

  if (error && !balances) return <ErrorBanner error={error} onRetry={reload} />;
  if (!balances || !namesSettled) return <p>Loading…</p>;
  const nameOf = (userId: string) => names.get(userId) ?? "Unknown user";
  const sorted = [...balances].sort(
    (a, b) =>
      nameOf(a.userId).localeCompare(nameOf(b.userId), undefined, { sensitivity: "base" }) ||
      a.userId.localeCompare(b.userId),
  );
  const sum = balances.reduce((total, b) => total + amountToCents(b.netBalance), 0);
  return (
    <div className="flex flex-col gap-3">
      <ErrorBanner error={error} />
      <ul className="card divide-y">
        {sorted.map((b) => {
          const cents = amountToCents(b.netBalance);
          const displayName = nameOf(b.userId);
          return (
            <li key={b.userId} className="flex items-center gap-4 px-5 py-4">
              <Avatar userId={b.userId} name={displayName} />
              <span className="min-w-0 flex-1 truncate font-bold">{displayName}</span>
              <span
                className={`font-bold whitespace-nowrap tabular-nums ${cents > 0 ? "text-positive" : cents < 0 ? "text-negative" : "text-muted"}`}
              >
                {formatSignedEuro(cents)}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="text-sm text-muted">
        Sum: {formatEuro(sum)}
        {updating && " · Updating…"}
      </p>
      <div className="rounded-2xl bg-surface-2 px-4 py-3 text-sm">
        <p className="font-bold">How a balance is made</p>
        <p>
          What you paid minus your share of every expense. Plus means the group owes you, minus means you owe the group.
          Only confirmed payments change it.
        </p>
      </div>
    </div>
  );
}
