import { connection } from "next/server";
import { proxyToBackend, SERVICE_TIMEOUT_MS } from "@/lib/backend";

/** Exact lookup of an account by username or email (`?q=`), for the invite form. */
export async function GET(req: Request) {
  await connection();
  return proxyToBackend(req, "/users/lookup", { timeoutMs: SERVICE_TIMEOUT_MS });
}
