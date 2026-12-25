import { connection } from "next/server";
import { proxyToBackend, SERVICE_TIMEOUT_MS } from "@/lib/backend";

export async function GET(req: Request) {
  await connection();
  return proxyToBackend(req, "/me", { timeoutMs: SERVICE_TIMEOUT_MS });
}

export async function PATCH(req: Request) {
  await connection();
  return proxyToBackend(req, "/me", { timeoutMs: SERVICE_TIMEOUT_MS });
}
