"use client";

import type { components } from "@/api/schema";
import { Avatar } from "@/components/Avatar";
import { ErrorBanner } from "@/components/ErrorBanner";
import { amountToCents, formatSignedEuro } from "@/lib/money";
import { useApi } from "@/lib/useApi";
import { useGroupChange } from "@/lib/useGroupChange";
import { useLookAgain } from "@/lib/useLookAgain";

type Balance = components["schemas"]["Balance"];

/**
 * Everybody's net balance. When something in the group changed on this page a moment ago (an expense, a payment
 * answered in the inbox) the tab looks again a few times and says so: the ledger books the change after it was saved.
 */
export function BalancesTab({ groupId }: { groupId: string }) {
  const { data: balances, error, reload } = useApi<Balance[]>(`/groups/${groupId}/balances`, { poll: true });
  const { lastChangedAt } = useGroupChange(groupId);
  const { updating } = useLookAgain(lastChangedAt, reload);

  if (error && !balances) return <ErrorBanner error={error} onRetry={reload} />;
  if (!balances) return <p>Loading…</p>;
  return (
    <div className="flex flex-col gap-3">
      <ErrorBanner error={error} />
      <ul className="card divide-y">
        {balances.map((b) => {
          const cents = amountToCents(b.netBalance);
          return (
            <li key={b.userId} className="flex items-center gap-4 px-5 py-4">
              <Avatar userId={b.userId} name={b.displayName} />
              <span className="min-w-0 flex-1 truncate font-bold">{b.displayName}</span>
              <span
                className={`font-bold whitespace-nowrap tabular-nums ${cents > 0 ? "text-positive" : cents < 0 ? "text-negative" : "text-muted"}`}
              >
                {formatSignedEuro(cents)}
              </span>
            </li>
          );
        })}
      </ul>
      {updating && <p className="text-sm text-muted">Updating…</p>}
    </div>
  );
}
