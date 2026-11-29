import { EditExpense } from "@/components/EditExpense";

export default async function EditExpensePage({
  params,
}: {
  params: Promise<{ id: string; expenseId: string }>;
}) {
  const { id, expenseId } = await params;
  return (
    <main className="mx-auto max-w-3xl">
      <EditExpense groupId={id} expenseId={expenseId} />
    </main>
  );
}
