"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import type { components } from "@/api/schema";
import { ErrorBanner } from "@/components/ErrorBanner";
import { GroupStatusBadge } from "@/components/GroupStatusBadge";
import { useApi } from "@/lib/useApi";
import { useInbox } from "@/lib/useInbox";

type Group = components["schemas"]["Group"];
type FilterTab = "active" | "archived";

const TABS: FilterTab[] = ["active", "archived"];
const tabId = (t: FilterTab) => `groups-tab-${t}`;
const panelId = (t: FilterTab) => `groups-panel-${t}`;

export function GroupList() {
  const { data: groups, error, reload } = useApi<Group[]>("/groups");
  // Read from the one inbox query (design 2026-11-23, F3), never a second request for the same payments.
  const { inbox } = useInbox();
  const [tab, setTab] = useState<FilterTab>("active");
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const waitingIn = (groupId: string) => (inbox?.payments ?? []).filter((p) => p.groupId === groupId).length;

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
      {visibleGroups.map((g) => (
        <li key={g.id}>
          <Link href={`/groups/${g.id}`} className="flex flex-col gap-2 px-6 py-5">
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
          </Link>
        </li>
      ))}
    </ul>
  );

  if (!hasArchived) return list;

  return (
    <div className="flex flex-col gap-4">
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
