"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { components } from "@/api/schema";
import { ErrorBanner } from "@/components/ErrorBanner";
import { ExpenseForm } from "@/components/ExpenseForm";
import { useCurrentUserState } from "@/lib/currentUser";
import { useApi } from "@/lib/useApi";
import { useGroupChange } from "@/lib/useGroupChange";

type GroupDetailData = components["schemas"]["GroupDetail"];
type Expense = components["schemas"]["Expense"];

/** Correct an active expense of a group. */
export function EditExpense({ groupId, expenseId }: { groupId: string; expenseId: string }) {
  const router = useRouter();
  const { user: me, error: userError, reload: reloadUser } = useCurrentUserState();
  const { data: group, error: groupError, reload: reloadGroup } = useApi<GroupDetailData>(`/groups/${groupId}`);
  const { data: expenses, error: expensesError, reload: reloadExpenses } = useApi<Expense[]>(`/groups/${groupId}/expenses`);
  const { markChanged } = useGroupChange(groupId);

  if (userError && !me) return <ErrorBanner error={userError} onRetry={reloadUser} />;
  if (groupError && !group) return <ErrorBanner error={groupError} onRetry={reloadGroup} />;
  if (expensesError && !expenses) return <ErrorBanner error={expensesError} onRetry={reloadExpenses} />;
  if (!group || !expenses || !me) return <p>Loading…</p>;

  const expense = expenses.find((e) => e.id === expenseId);
  if (!expense) {
    return (
      <div className="flex flex-col gap-4">
        <Link href={`/groups/${groupId}`} className="self-start font-bold">
          ← {group.name}
        </Link>
        <p className="card p-6 text-muted">This expense could not be found.</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <Link href={`/groups/${groupId}`} className="self-start font-bold">
        ← {group.name}
      </Link>
      <h1 className="text-4xl sm:text-5xl">Correct expense</h1>
      <ExpenseForm
        groupId={groupId}
        members={group.members}
        currentUserId={me.userId}
        initialExpense={expense}
        onRecorded={() => {
          markChanged();
          router.push(`/groups/${groupId}`);
        }}
      />
    </div>
  );
}
