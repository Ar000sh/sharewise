import { connection } from "next/server";
import { proxyToBackend } from "@/lib/backend";
type Ctx = { params: Promise<{ groupId: string; version: string }> };
export async function GET(req: Request, { params }: Ctx) {
  await connection();
  const { groupId, version } = await params;
  const response = await proxyToBackend(req, `/groups/${encodeURIComponent(groupId)}/archives/${encodeURIComponent(version)}`);
  response.headers.set("cache-control", "private, no-store");
  return response;
}
