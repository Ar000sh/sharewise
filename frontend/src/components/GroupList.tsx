"use client";

import { useQueries } from "@tanstack/react-query";
import Link from "next/link";
import { useRef, useState } from "react";
import type { components } from "@/api/schema";
import { ErrorBanner } from "@/components/ErrorBanner";
import { GroupStatusBadge } from "@/components/GroupStatusBadge";
import { api } from "@/lib/api";
import { useCurrentUser } from "@/lib/currentUser";
import { amountToCents, formatEuro, formatSignedEuro } from "@/lib/money";
import { queryKeyOf, useApi } from "@/lib/useApi";
import { useInbox } from "@/lib/useInbox";

type Group = components["schemas"]["Group"];
type Balance = components["schemas"]["Balance"];
type FilterTab = "active" | "archived";

const TABS: FilterTab[] = ["active", "archived"];
const tabId = (t: FilterTab) => `groups-tab-${t}`;
const panelId = (t: FilterTab) => `groups-panel-${t}`;

/** My balance in one group, in words beside the number (the sign and the words, not only the colour, B-01). */
function MyBalance({ cents }: { cents: number }) {
  const words = cents > 0 ? "you are owed" : cents < 0 ? "you owe" : "settled";
  return (
    <span className="flex shrink-0 flex-col items-end">
      <span
        className={`font-display text-xl font-bold tabular-nums ${cents > 0 ? "text-positive" : cents < 0 ? "text-negative" : "text-muted"}`}
      >
        {formatSignedEuro(cents)}
      </span>
      <span className="text-sm text-muted">{words}</span>
    </span>
  );
}

/**
 * My groups (board B-01): an overview of my money across all groups first (team request 02.12.26), then every group
 * with its status and my balance in it, filtered by Active / Archived tabs once archived groups exist.
 */
export function GroupList() {
  const me = useCurrentUser();
  const { data: groups, error, reload } = useApi<Group[]>("/groups");
  // Read from the one inbox query (design 2026-11-23, F3), never a second request for the same payments.
  const { inbox } = useInbox();
  const [tab, setTab] = useState<FilterTab>("active");
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const waitingIn = (groupId: string) => (inbox?.payments ?? []).filter((p) => p.groupId === groupId).length;

  const balances = useQueries({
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

  /** My balance for the group at this index, or undefined while it loads or when I am not in the answer. */
  const balanceByGroupId = new Map<string, number>();
  if (me?.userId) {
    groups.forEach((g, index) => {
      const own = balances[index]?.data?.find((b) => b.userId === me.userId);
      if (own) balanceByGroupId.set(g.id, amountToCents(own.netBalance));
    });
  }

  const known = [...balanceByGroupId.values()];
  const owedToMe = known.filter((c) => c > 0).reduce((sum, c) => sum + c, 0);
  const iOwe = known.filter((c) => c < 0).reduce((sum, c) => sum + c, 0);
  const waiting = (inbox?.payments ?? []).length;

  const activeGroups = groups.filter((g) => g.status !== "ARCHIVED");
  const archivedGroups = groups.filter((g) => g.status === "ARCHIVED");
  const hasArchived = archivedGroups.length > 0;
  const effectiveTab: FilterTab = hasArchived ? tab : "active";
  const visibleGroups = effectiveTab === "archived" ? archivedGroups : activeGroups;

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

  const list =
    visibleGroups.length === 0 ? (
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
          const cents = balanceByGroupId.get(g.id);
          return (
            <li key={g.id}>
              <Link
                href={`/groups/${g.id}`}
                className="flex items-center gap-4 px-6 py-5 transition-colors first:rounded-t-3xl last:rounded-b-3xl hover:bg-surface-2"
              >
                <span className="flex min-w-0 flex-1 flex-col gap-2">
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
                {cents !== undefined && <MyBalance cents={cents} />}
              </Link>
            </li>
          );
        })}
      </ul>
    );

  return (
    <div className="flex flex-col gap-4">
      <section aria-label="Across all groups" className="card flex flex-col gap-4 p-6">
        <h2 className="text-sm font-bold tracking-wide text-muted uppercase">Across all groups</h2>
        <div className="flex flex-wrap gap-x-10 gap-y-4">
          <div className="flex flex-col">
            <span className="text-sm text-muted">Owed to you</span>
            <span className="font-display text-3xl font-extrabold text-positive tabular-nums">
              {formatSignedEuro(owedToMe)}
            </span>
          </div>
          <div className="flex flex-col">
            <span className="text-sm text-muted">You owe</span>
            <span
              className={`font-display text-3xl font-extrabold tabular-nums ${iOwe < 0 ? "text-negative" : "text-muted"}`}
            >
              {iOwe < 0 ? formatSignedEuro(iOwe) : formatEuro(0)}
            </span>
          </div>
          <div className="flex flex-col">
            <span className="text-sm text-muted">In total</span>
            <span className="font-display text-3xl font-extrabold tabular-nums">{formatSignedEuro(owedToMe + iOwe)}</span>
          </div>
        </div>
        {waiting > 0 && (
          <p className="self-start rounded-full bg-warning px-3 py-0.5 text-sm font-bold text-on-warning">
            {waiting} waiting for you
          </p>
        )}
      </section>

      {hasArchived ? (
        <>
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
        </>
      ) : (
        list
      )}

      <p className="text-sm text-muted">Your balance counts only confirmed payments.</p>
    </div>
  );
}
