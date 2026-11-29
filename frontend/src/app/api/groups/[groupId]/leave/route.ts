import { connection } from "next/server";
import { proxyToBackend } from "@/lib/backend";

export async function POST(
  req: Request,
  { params }: { params: Promise<{ groupId: string }> },
) {
  await connection();
  const { groupId } = await params;
  return proxyToBackend(req, `/groups/${encodeURIComponent(groupId)}/leave`);
}
