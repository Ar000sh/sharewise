import { connection } from "next/server";
import { proxyToBackend } from "@/lib/backend";

type Ctx = { params: Promise<{ groupId: string }> };

export async function GET(req: Request, { params }: Ctx) {
  await connection();
  const { groupId } = await params;
  return proxyToBackend(req, `/groups/${encodeURIComponent(groupId)}`);
}

export async function DELETE(req: Request, { params }: Ctx) {
  await connection();
  const { groupId } = await params;
  return proxyToBackend(req, `/groups/${encodeURIComponent(groupId)}`);
}
