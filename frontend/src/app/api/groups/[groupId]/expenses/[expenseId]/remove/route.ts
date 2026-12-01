import { connection } from "next/server";
import { proxyToBackend } from "@/lib/backend";

export async function POST(
  req: Request,
  { params }: { params: Promise<{ groupId: string; expenseId: string }> },
) {
  await connection();
  const { groupId, expenseId } = await params;
  return proxyToBackend(
    req,
    `/groups/${encodeURIComponent(groupId)}/expenses/${encodeURIComponent(expenseId)}/remove`,
  );
}
