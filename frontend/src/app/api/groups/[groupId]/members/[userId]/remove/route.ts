import { connection } from "next/server";
import { proxyToBackend } from "@/lib/backend";

export async function POST(
  req: Request,
  { params }: { params: Promise<{ groupId: string; userId: string }> },
) {
  await connection();
  const { groupId, userId } = await params;
  return proxyToBackend(
    req,
    `/groups/${encodeURIComponent(groupId)}/members/${encodeURIComponent(userId)}/remove`,
  );
}
