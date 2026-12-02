"use client";

import { useQueries } from "@tanstack/react-query";
import Link from "next/link";
import { useRef, useState } from "react";
import type { components } from "@/api/schema";
import { ErrorBanner } from "@/components/ErrorBanner";
import { GroupStatusBadge } from "@/components/GroupStatusBadge";
import { api } from "@/lib/api";
import { useCurrentUser } from "@/lib/currentUser";
import { amountToCents, formatSignedEuro } from "@/lib/money";
import { queryKeyOf, useApi } from "@/lib/useApi";
import { useInbox } from "@/lib/useInbox";

type Group = components["schemas"]["Group"];
type Balance = components["schemas"]["Balance"];
type FilterTab = "active" | "archived";

const TABS: FilterTab[] = ["active", "archived"];
const tabId = (t: FilterTab) => `groups-tab-${t}`;
const panelId = (t: FilterTab) => `groups-panel-${t}`;

/** Shows the caller's balance on one group row without relying on colour alone. */
function RowBalance({ cents }: { cents: number }) {
  if (cents === 0) {
    return <span className="text-sm font-bold text-muted whitespace-nowrap">Settled</span>;
  }
  const positive = cents > 0;
  return (
    <span className="flex flex-col items-end whitespace-nowrap tabular-nums">
      <span className="text-xs text-muted">{positive ? "You are owed" : "You owe"}</span>
      <span className={`font-display text-lg font-extrabold ${positive ? "text-positive" : "text-negative"}`}>
        {formatSignedEuro(cents)}
      </span>
    </span>
  );
}

export function GroupList() {
  const me = useCurrentUser();
  const { data: groups, error, reload } = useApi<Group[]>("/groups");
  // Read from the one inbox query (design 2026-11-23, F3), never a second request for the same payments.
  const { inbox } = useInbox();
  const [tab, setTab] = useState<FilterTab>("active");
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const waitingIn = (groupId: string) => (inbox?.payments ?? []).filter((p) => p.groupId === groupId).length;

  const balanceQueries = useQueries({
    queries: (groups ?? []).map((g) => ({
      queryKey: queryKeyOf(`/groups/${g.id}/balances`),
      queryFn: () => api<Balance[]>(`/groups/${g.id}/balances`),
      enabled: Boolean(me),
    })),
  });

  if (error) return <ErrorBanner error={error} onRetry={reload} />;
  if (!groups) return <p>Loading…</p>;
  if (groups.length === 0) {
    return (
      <div className="card flex flex-col gap-2 p-6">
        <h2 className="text-2xl">No groups yet</h2>
        <p className="text-muted">Create a group for a trip or a flat, or accept an invitation from your inbox.</p>
        <Link href="/groups/new" className="self-start font-bold underline">
          Create your first group
        </Link>
      </div>
    );
  }

  const balanceByGroupId = new Map<string, number>();
  if (me) {
    groups.forEach((g, index) => {
      const list = balanceQueries[index]?.data;
      if (!list) return;
      const own = list.find((b) => b.userId === me.userId);
      balanceByGroupId.set(g.id, own ? amountToCents(own.netBalance) : 0);
    });
  }

  const activeGroups = groups.filter((g) => g.status !== "ARCHIVED");
  const archivedGroups = groups.filter((g) => g.status === "ARCHIVED");
  const hasArchived = archivedGroups.length > 0;
  const effectiveTab: FilterTab = hasArchived ? tab : "active";
  const visibleGroups = effectiveTab === "archived" ? archivedGroups : activeGroups;

  const hasAnyBalance = balanceByGroupId.size > 0;
  let totalOwedToMe = 0;
  let totalIOwe = 0;
  for (const g of activeGroups) {
    const cents = balanceByGroupId.get(g.id);
    if (cents === undefined) continue;
    if (cents > 0) totalOwedToMe += cents;
    else if (cents < 0) totalIOwe += cents;
  }

  function onTabKeyDown(e: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    let next: number | undefined;
    if (e.key === "ArrowRight") next = (index + 1) % TABS.length;
    else if (e.key === "ArrowLeft") next = (index - 1 + TABS.length) % TABS.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = TABS.length - 1;
    if (next === undefined) return;
    e.preventDefault();
    setTab(TABS[next]);
    tabRefs.current[next]?.focus();
  }

  const list = visibleGroups.length === 0 ? (
    <div className="card flex flex-col gap-2 p-6">
      <h2 className="text-2xl">No active groups</h2>
      <p className="text-muted">All of your groups are archived. Start a new one or open your archived history.</p>
      <div className="mt-2 flex flex-wrap gap-3">
        <Link href="/groups/new" className="btn-primary">
          Create group
        </Link>
        <button type="button" onClick={() => setTab("archived")} className="btn-secondary">
          View archived
        </button>
      </div>
    </div>
  ) : (
    <ul className="card divide-y">
      {visibleGroups.map((g) => {
        const balanceCents = balanceByGroupId.get(g.id);
        return (
          <li key={g.id}>
            <Link href={`/groups/${g.id}`} className="flex flex-wrap items-center justify-between gap-4 px-6 py-5">
              <span className="flex min-w-0 flex-col gap-2">
                <span className="font-display text-2xl font-bold tracking-tight">{g.name}</span>
                <span className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
                  <GroupStatusBadge status={g.status} />
                  <span className="text-muted">
                    {g.memberCount} {g.memberCount === 1 ? "member" : "members"}
                  </span>
                  {waitingIn(g.id) > 0 && (
                    <span className="rounded-full bg-warning px-3 py-0.5 font-bold text-on-warning">
                      {waitingIn(g.id)} waiting for you
                    </span>
                  )}
                </span>
              </span>
              {balanceCents !== undefined && <RowBalance cents={balanceCents} />}
            </Link>
          </li>
        );
      })}
    </ul>
  );

  const overview = hasAnyBalance && (
    <section aria-label="Balance overview" className="grid gap-3 sm:grid-cols-2">
      <div className="card flex flex-col gap-1 px-5 py-4">
        <span className="text-sm font-bold text-muted">You are owed</span>
        <span className={`font-display text-2xl font-extrabold tabular-nums ${totalOwedToMe > 0 ? "text-positive" : "text-muted"}`}>
          {formatSignedEuro(totalOwedToMe)}
        </span>
      </div>
      <div className="card flex flex-col gap-1 px-5 py-4">
        <span className="text-sm font-bold text-muted">You owe</span>
        <span className={`font-display text-2xl font-extrabold tabular-nums ${totalIOwe < 0 ? "text-negative" : "text-muted"}`}>
          {formatSignedEuro(totalIOwe)}
        </span>
      </div>
    </section>
  );

  if (!hasArchived) {
    return (
      <div className="flex flex-col gap-4">
        {overview}
        {list}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {overview}
      <div role="tablist" aria-label="Group filter" className="flex flex-wrap gap-2">
        {TABS.map((t, index) => {
          const count = t === "active" ? activeGroups.length : archivedGroups.length;
          const label = t === "active" ? `Active (${count})` : `Archived (${count})`;
          const selected = effectiveTab === t;
          return (
            <button
              key={t}
              ref={(el) => {
                tabRefs.current[index] = el;
              }}
              id={tabId(t)}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={panelId(t)}
              tabIndex={selected ? 0 : -1}
              onClick={() => setTab(t)}
              onKeyDown={(e) => onTabKeyDown(e, index)}
              className={`min-h-11 shrink-0 rounded-full border-2 px-5 font-bold ${
                selected ? "border-foreground bg-foreground text-background" : "bg-surface"
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>
      <div role="tabpanel" id={panelId(effectiveTab)} aria-labelledby={tabId(effectiveTab)}>
        {list}
      </div>
    </div>
  );
}
