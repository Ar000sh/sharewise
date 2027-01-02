import { refresh, type Tokens } from "@/lib/oidc";
import { clearedSessionCookie, isSameOrigin, readSession, sessionCookie } from "@/lib/session";

/** Refresh when the access token has less than this left (milliseconds, like `Tokens.expiresAt`). */
const REFRESH_MARGIN_MS = 30_000;

/** Refreshes in progress, by refresh token: parallel requests wait for one result instead of replaying the token (F7). */
const refreshing = new Map<string, Promise<Tokens>>();

function refreshOnce(refreshToken: string): Promise<Tokens> {
  const running = refreshing.get(refreshToken);
  if (running) return running;
  const started = refresh(refreshToken).finally(() => refreshing.delete(refreshToken));
  refreshing.set(refreshToken, started);
  return started;
}

/** A path that belongs to a service moved out of the modulith, and the variable that holds the service's address. */
export type ServiceRoute = { readonly pattern: RegExp; readonly envVar: string };

/**
 * The gateway's routing table (design 2026-12-20-microservices-deployment, section 6): a move adds the paths of its
 * service with their variable (e.g. EXPENSE_URL) and a test. A path whose service variable is not set still goes to the
 * modulith, so the table works with any number of services moved.
 */
export const SERVICE_ROUTES: readonly ServiceRoute[] = [
  { pattern: /^\/(?:me(?=[?]|$)|users(?=[/?]|$))/, envVar: "ACCOUNT_URL" },
  {
    // named one by one: the other paths under /groups/{id} belong to expense and settlement
    pattern:
      /^\/(?:groups(?:\/[^/?]+(?:\/(?:invitations|members\/[^/?]+(?:\/promote)?|leave|close|reopen|archive))?)?|invitations(?:\/[^/?]+\/(?:accept|decline))?)(?=[?]|$)/,
    envVar: "GROUP_URL",
  },
  { pattern: /^\/groups\/[^/]+\/expenses(?=[/?]|$)/, envVar: "EXPENSE_URL" },
  { pattern: /^\/notifications(?=[/?]|$)/, envVar: "NOTIFICATION_URL" },
  {
    pattern:
      /^\/(?:groups\/[^/?]+\/(?:balances|settlement-plan|settlement-payments|debt-waivers)|settlement-payments\/[^/?]+\/(?:confirm|reject)|me\/settlement-payments)(?=[/?]|$)/,
    envVar: "SETTLEMENT_URL",
  },
];

/** How long a page waits for a part it can be shown without, before that part counts as failed. */
export const SERVICE_TIMEOUT_MS = 2_000;

/** The base URL a backend path is sent to: its service if one has taken it over, else the modulith at BACKEND_URL. */
export function backendBase(
  path: string,
  routes: readonly ServiceRoute[] = SERVICE_ROUTES,
  env: Record<string, string | undefined> = process.env,
): string {
  for (const route of routes) {
    const url = env[route.envVar];
    if (url && route.pattern.test(path)) return url;
  }
  return env.BACKEND_URL ?? "http://localhost:8080";
}

export function problem(status: number, title: string, code: string, detail: string, setCookie?: string): Response {
  const headers = new Headers({ "content-type": "application/problem+json" });
  if (setCookie) headers.append("set-cookie", setCookie);
  return new Response(JSON.stringify({ type: "about:blank", title, status, code, detail }), { status, headers });
}

/**
 * Forwards a request from a Next.js route handler to the backend that serves the path (backendBase)
 * and passes status and body back unchanged. The browser never calls the backend directly.
 *
 * The cookie is sent by the browser on its own, so a request that changes something must come from our own page:
 * its Origin has to be ours (F2). The bearer token is the access token inside the session cookie; when it is about
 * to expire it is refreshed first and the new tokens are set on the response (F7, F12).
 *
 * With `timeoutMs` a backend that does not answer in time counts as unreachable (502).
 */
export async function proxyToBackend(
  req: Request,
  backendPath: string,
  { timeoutMs }: { timeoutMs?: number } = {},
): Promise<Response> {
  const changesState = req.method !== "GET" && req.method !== "HEAD";
  if (changesState && !isSameOrigin(req)) {
    return problem(403, "Forbidden", "FORBIDDEN_ORIGIN", "The request does not come from this application");
  }

  let session = readSession(req);
  let newCookie: string | undefined;
  if (session && session.expiresAt - Date.now() < REFRESH_MARGIN_MS) {
    try {
      session = await refreshOnce(session.refreshToken);
      newCookie = sessionCookie(session);
    } catch {
      return problem(401, "Unauthorized", "UNAUTHENTICATED", "The session has expired", clearedSessionCookie());
    }
  }

  const base = backendBase(backendPath);
  const url = new URL(req.url);
  const target = `${base}${backendPath}${url.search}`;

  const headers = new Headers();
  const contentType = req.headers.get("content-type");
  if (contentType) headers.set("content-type", contentType);
  if (session) headers.set("authorization", `Bearer ${session.accessToken}`);

  try {
    const body = changesState ? await req.text() : undefined;
    const res = await fetch(target, {
      method: req.method,
      headers,
      body: body || undefined,
      cache: "no-store",
      signal: timeoutMs ? AbortSignal.timeout(timeoutMs) : undefined,
    });
    const out = new Headers();
    const resType = res.headers.get("content-type");
    if (resType) out.set("content-type", resType);
    if (newCookie) out.append("set-cookie", newCookie);
    return new Response(res.status === 204 ? null : await res.text(), { status: res.status, headers: out });
  } catch {
    return problem(502, "Bad Gateway", "BACKEND_UNREACHABLE", "The backend could not be reached", newCookie);
  }
}
