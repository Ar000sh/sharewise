import { connection } from "next/server";
import { proxyToBackend } from "@/lib/backend";
type Ctx = { params: Promise<{ groupId: string }> };
export async function GET(req: Request, { params }: Ctx) {
  await connection();
  const { groupId } = await params;
  const response = await proxyToBackend(req, `/groups/${encodeURIComponent(groupId)}/archive-summaries`);
  response.headers.set("cache-control", "private, no-store");
  return response;
}
