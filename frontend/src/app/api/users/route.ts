import { connection } from "next/server";
import { proxyToBackend, SERVICE_TIMEOUT_MS } from "@/lib/backend";

/** The names of people by id (`?ids=`), for entries of services that send ids only. */
export async function GET(req: Request) {
  await connection();
  return proxyToBackend(req, "/users", { timeoutMs: SERVICE_TIMEOUT_MS });
}
