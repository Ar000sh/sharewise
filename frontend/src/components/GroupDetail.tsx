"use client";

import { useRef, useState } from "react";
import type { components } from "@/api/schema";
import { ArchiveBrowser } from "@/components/ArchiveBrowser";
import { BalancesTab } from "@/components/BalancesTab";
import { DeleteGroup } from "@/components/DeleteGroup";
import { ErrorBanner } from "@/components/ErrorBanner";
import { ExpenseList } from "@/components/ExpenseList";
import { GroupHero } from "@/components/GroupHero";
import { GroupLifecycle } from "@/components/GroupLifecycle";
import { InviteForm } from "@/components/InviteForm";
import { LeaveGroup } from "@/components/LeaveGroup";
import { MemberList } from "@/components/MemberList";
import { SettleUpTab } from "@/components/SettleUpTab";
import { useCurrentUserState } from "@/lib/currentUser";
import { amountToCents } from "@/lib/money";
import { useApi } from "@/lib/useApi";
import { useGroupChange } from "@/lib/useGroupChange";
import { useInbox } from "@/lib/useInbox";

type GroupDetailData = components["schemas"]["GroupDetail"];
type Expense = components["schemas"]["Expense"];
type Balance = components["schemas"]["Balance"];

const CORE_TABS = ["Expenses", "Balances", "Settle up", "Members"] as const;
type Tab = (typeof CORE_TABS)[number] | "Closing statements";

function tabId(t: Tab): string {
  return `group-tab-${t.toLowerCase().replace(/\s+/g, "-")}`;
}

function panelId(t: Tab): string {
  return `group-panel-${t.toLowerCase().replace(/\s+/g, "-")}`;
}

export function GroupDetail({ groupId }: { groupId: string }) {
  const [tab, setTab] = useState<Tab>("Expenses");
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const { data: group, error, reload } = useApi<GroupDetailData>(`/groups/${groupId}`, { poll: true });
  const { user: me, error: userError, reload: reloadUser } = useCurrentUserState();
  const { data: expenses, error: expensesError } = useApi<Expense[]>(`/groups/${groupId}/expenses`, {
    poll: tab === "Expenses",
  });
  const { markChanged } = useGroupChange(groupId);
  const { data: balances } = useApi<Balance[]>(`/groups/${groupId}/balances`, { poll: true });
  const { inbox } = useInbox();
  const waiting = (inbox?.payments ?? []).filter((p) => p.groupId === groupId).length;

  if (error && !group) return <ErrorBanner error={error} onRetry={reload} />;
  if (userError && !me) return <ErrorBanner error={userError} onRetry={reloadUser} />;
  if (!group) return <p>Loading…</p>;

  const isAdmin = group.members.some((m) => m.userId === me?.userId && m.role === "ADMIN");
  const archived = group.archived;
  const closed = group.status === "CLOSED";
  const hasStatements = group.lifecycleRevision > 0 || closed;
  const visibleTabs: Tab[] = hasStatements ? [...CORE_TABS, "Closing statements"] : [...CORE_TABS];
  const effectiveTab: Tab = visibleTabs.includes(tab) ? tab : "Expenses";
  const hasOpenBalances = (balances ?? []).some((b) => amountToCents(b.netBalance) !== 0);

  function onTabKeyDown(e: React.KeyboardEvent, index: number) {
    let next: number | undefined;
    if (e.key === "ArrowRight") next = (index + 1) % visibleTabs.length;
    else if (e.key === "ArrowLeft") next = (index - 1 + visibleTabs.length) % visibleTabs.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = visibleTabs.length - 1;
    if (next === undefined) return;
    e.preventDefault();
    setTab(visibleTabs[next]);
    tabRefs.current[next]?.focus();
  }

  return (
    <div className="flex flex-col gap-6 pb-20 sm:pb-0">
      <GroupHero group={group} currentUserId={me?.userId} waiting={waiting} onOpenSettleUp={() => setTab("Settle up")} />
      <GroupLifecycle
        groupId={group.id}
        status={group.status}
        archived={group.archived}
        lifecycleRevision={group.lifecycleRevision}
        isAdmin={isAdmin}
        hasOpenBalances={hasOpenBalances}
        onChanged={markChanged}
        onOpenStatements={hasStatements ? () => setTab("Closing statements") : undefined}
      />
      <ErrorBanner error={error} />
      <div role="tablist" aria-label="Group sections" className="-m-2 flex gap-2 overflow-x-auto p-2">
        {visibleTabs.map((t, index) => (
          <button
            key={t}
            ref={(el) => {
              tabRefs.current[index] = el;
            }}
            id={tabId(t)}
            type="button"
            role="tab"
            aria-selected={effectiveTab === t}
            aria-controls={panelId(t)}
            tabIndex={effectiveTab === t ? 0 : -1}
            aria-label={t === "Settle up" && waiting > 0 ? `Settle up, ${waiting} waiting` : undefined}
            onClick={() => setTab(t)}
            onKeyDown={(e) => onTabKeyDown(e, index)}
            className="chip shrink-0"
          >
            {t}
            {t === "Settle up" && waiting > 0 && (
              <span aria-hidden="true" className="ml-2 rounded-full bg-accent px-2 text-xs font-extrabold text-on-accent ring-2 ring-surface">
                {waiting}
              </span>
            )}
          </button>
        ))}
      </div>

      <div role="tabpanel" id={panelId(effectiveTab)} aria-labelledby={tabId(effectiveTab)}>
        {effectiveTab === "Expenses" && (
          <div className="flex flex-col gap-4">
            <ErrorBanner error={expensesError} />
            {expenses && me ? (
              <ExpenseList
                expenses={expenses}
                members={group.members}
                formerMembers={group.formerMembers}
                currentUserId={me.userId}
                change={!archived && group.status === "OPEN" ? { groupId: group.id, isAdmin, onChanged: markChanged } : undefined}
              />
            ) : (
              <p>Loading…</p>
            )}
          </div>
        )}
        {effectiveTab === "Balances" && <BalancesTab groupId={group.id} />}
        {effectiveTab === "Settle up" && <SettleUpTab groupId={group.id} groupStatus={group.status} archived={archived} />}
        {effectiveTab === "Members" && (
          <section className="flex flex-col gap-4">
            <MemberList
              members={group.members}
              formerMembers={group.formerMembers}
              currentUserId={me?.userId}
              balances={balances}
              promote={isAdmin && !archived && !closed ? { groupId: group.id, onPromoted: markChanged } : undefined}
              remove={isAdmin && !archived && !closed ? { groupId: group.id, onRemoved: markChanged } : undefined}
            />
            {isAdmin && !archived && group.status === "OPEN" && <InviteForm groupId={group.id} />}
            {!archived && !closed && (
              <>
                <p className="text-sm text-muted">Leaving the group, or removing someone, works only at a balance of 0,00 €.</p>
                <LeaveGroup groupId={group.id} groupName={group.name} />
              </>
            )}
            {isAdmin && (
              <div className="border-t border-line pt-4">
                <DeleteGroup groupId={group.id} groupName={group.name} />
              </div>
            )}
          </section>
        )}
        {effectiveTab === "Closing statements" && <ArchiveBrowser groupId={group.id} />}
      </div>
    </div>
  );
}
