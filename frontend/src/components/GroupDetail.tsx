"use client";

import { useEffect, useRef, useState } from "react";
import type { components } from "@/api/schema";
import { BalancesTab } from "@/components/BalancesTab";
import { ErrorBanner } from "@/components/ErrorBanner";
import { ExpenseList } from "@/components/ExpenseList";
import { GroupHero } from "@/components/GroupHero";
import { InviteForm } from "@/components/InviteForm";
import { GroupLifecycle } from "@/components/GroupLifecycle";
import { LeaveGroup } from "@/components/LeaveGroup";
import { MemberList } from "@/components/MemberList";
import { SettleUpTab } from "@/components/SettleUpTab";
import { ApiError } from "@/lib/api";
import { useCurrentUserState } from "@/lib/currentUser";
import { useApi } from "@/lib/useApi";
import { useGroupChange } from "@/lib/useGroupChange";
import { useInbox } from "@/lib/useInbox";
import { useLookAgain } from "@/lib/useLookAgain";
import { useUserNames } from "@/lib/useUserNames";

type GroupDetailData = components["schemas"]["GroupDetail"];
type Expense = components["schemas"]["Expense"];
type Balance = components["schemas"]["Balance"];

const TABS = ["Expenses", "Balances", "Settle up", "Members"] as const;
type Tab = (typeof TABS)[number];

function tabId(t: Tab): string {
  return `group-tab-${t.toLowerCase().replace(/\s+/g, "-")}`;
}

function panelId(t: Tab): string {
  return `group-panel-${t.toLowerCase().replace(/\s+/g, "-")}`;
}

export function GroupDetail({ groupId }: { groupId: string }) {
  const [tab, setTab] = useState<Tab>("Expenses");
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  // The open page asks again every few seconds: other members change the group while it is open (design 2026-11-11, L2).
  const { data: group, error, reload } = useApi<GroupDetailData>(`/groups/${groupId}`, { poll: true });
  const { user: me, error: userError, reload: reloadUser } = useCurrentUserState();
  const {
    data: expenses,
    error: expensesError,
    reload: reloadExpenses,
  } = useApi<Expense[]>(`/groups/${groupId}/expenses`, {
    poll: tab === "Expenses",
  });
  const { lastChangedAt, markChanged } = useGroupChange(groupId);
  // Expenses are confirmed asynchronously via group.check-expense -> expense.group-facts (202), so look again too.
  const { updating: expensesUpdating } = useLookAgain(lastChangedAt, reloadExpenses);
  // Right after group creation or accepting an invitation, expense's read copy may lag group by ~1 s. While group
  // already confirms membership, retry briefly before showing a transient 403/404 error.
  const isConfirmedMember = Boolean(group && me && group.members.some((m) => m.userId === me.userId));
  const transientReadCopyLag =
    isConfirmedMember &&
    !expenses &&
    expensesError instanceof ApiError &&
    (expensesError.code === "GROUP_NOT_FOUND" || expensesError.code === "NOT_A_MEMBER");
  const [readCopyRetriesLeft, setReadCopyRetriesLeft] = useState(4);
  useEffect(() => {
    if (!transientReadCopyLag || readCopyRetriesLeft <= 0) return;
    const timer = setTimeout(() => {
      setReadCopyRetriesLeft((n) => n - 1);
      void reloadExpenses();
    }, 600);
    return () => clearTimeout(timer);
  }, [transientReadCopyLag, readCopyRetriesLeft, reloadExpenses]);
  const waitingForReadCopy = transientReadCopyLag && readCopyRetriesLeft > 0;
  // The same cached query as the hero and the Balances tab: no second request.
  const { data: balances } = useApi<Balance[]>(`/groups/${groupId}/balances`, { poll: true });
  const { inbox } = useInbox();
  const waiting = (inbox?.payments ?? []).filter((p) => p.groupId === groupId).length;
  const memberIds = [...(group?.members ?? []), ...(group?.formerMembers ?? [])].map((m) => m.userId);
  const { names, settled: namesSettled } = useUserNames(memberIds);

  // A failed poll keeps the page (and what the user typed) and shows the message above it; only a first load can fail it.
  if (error && !group) return <ErrorBanner error={error} onRetry={reload} />;
  if (userError && !me) return <ErrorBanner error={userError} onRetry={reloadUser} />;
  if (!group || !namesSettled) return <p>Loading…</p>;

  // Only a hint for the screen: the backend refuses non-admins with 403 NOT_AN_ADMIN whatever the UI shows.
  const isAdmin = group.members.some((m) => m.userId === me?.userId && m.role === "ADMIN");
  // An archived group is read-only history (L6): no member changes either.
  const archived = group.status === "ARCHIVED";

  function onTabKeyDown(e: React.KeyboardEvent, index: number) {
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

  return (
    <div className="flex flex-col gap-6 pb-20 sm:pb-0">
      <GroupHero group={group} currentUserId={me?.userId} waiting={waiting} onOpenSettleUp={() => setTab("Settle up")} />
      <GroupLifecycle groupId={group.id} status={group.status} isAdmin={isAdmin} onChanged={markChanged} />
      <ErrorBanner error={error} />
      {/* The padding, cancelled by the negative margin, leaves room for the focus ring, which the scrolling row would
          otherwise cut off. */}
      <div role="tablist" aria-label="Group sections" className="-m-2 flex gap-2 overflow-x-auto p-2">
        {TABS.map((t, index) => (
          <button
            key={t}
            ref={(el) => {
              tabRefs.current[index] = el;
            }}
            id={tabId(t)}
            type="button"
            role="tab"
            aria-selected={tab === t}
            aria-controls={panelId(t)}
            tabIndex={tab === t ? 0 : -1}
            aria-label={t === "Settle up" && waiting > 0 ? `Settle up, ${waiting} waiting` : undefined}
            onClick={() => setTab(t)}
            onKeyDown={(e) => onTabKeyDown(e, index)}
            className="chip"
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

      <div role="tabpanel" id={panelId(tab)} aria-labelledby={tabId(tab)}>
        {tab === "Expenses" && (
          <div className="flex flex-col gap-4">
            {!waitingForReadCopy && <ErrorBanner error={expensesError} />}
            {expensesUpdating && (
              <p role="status" className="px-1 text-sm text-muted">
                Checking recent changes…
              </p>
            )}
            {expenses && me ? (
              <ExpenseList
                expenses={expenses}
                members={group.members}
                formerMembers={group.formerMembers}
                names={names}
                currentUserId={me.userId}
                change={group.status === "OPEN" ? { groupId: group.id, isAdmin, onChanged: markChanged } : undefined}
              />
            ) : (
              <p>Loading…</p>
            )}
          </div>
        )}
        {tab === "Balances" && <BalancesTab groupId={group.id} />}
        {tab === "Settle up" && <SettleUpTab groupId={group.id} groupStatus={group.status} />}
        {tab === "Members" && (
          <section className="flex flex-col gap-3">
            <MemberList
              members={group.members}
              formerMembers={group.formerMembers}
              names={names}
              currentUserId={me?.userId}
              balances={balances}
              promote={isAdmin && !archived ? { groupId: group.id, onPromoted: markChanged } : undefined}
              remove={isAdmin && !archived ? { groupId: group.id, onRemoved: markChanged } : undefined}
            />
            {isAdmin && group.status === "OPEN" && <InviteForm groupId={group.id} />}
            {!archived && (
              <p className="text-sm text-muted">Leaving the group, or removing someone, works only at a balance of 0,00 €.</p>
            )}
            {!archived && <LeaveGroup groupId={group.id} groupName={group.name} />}
          </section>
        )}
      </div>
    </div>
  );
}
