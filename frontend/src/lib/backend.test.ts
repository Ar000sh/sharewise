// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { backendBase, proxyToBackend, SERVICE_ROUTES, type ServiceRoute } from "@/lib/backend";

afterEach(() => {
  vi.restoreAllMocks();
  delete process.env.BACKEND_URL;
});

describe("proxyToBackend", () => {
  it("forwardsMethodBodyAndStatus", async () => {
    process.env.BACKEND_URL = "http://backend.test:8080";
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        new Response('{"id":"x"}', {
          status: 201,
          headers: { "content-type": "application/json" },
        }),
      );

    const res = await proxyToBackend(
      new Request("http://localhost:3000/api/groups?a=1", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost:3000" },
        body: '{"name":"Mallorca 2027"}',
      }),
      "/groups",
    );

    expect(res.status).toBe(201);
    expect(await res.text()).toBe('{"id":"x"}');
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe("http://backend.test:8080/groups?a=1");
    expect(init?.method).toBe("POST");
    expect(init?.body).toBe('{"name":"Mallorca 2027"}');
  });

  it("defaultsBackendUrlToLocalhost8080", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("[]", { status: 200 }));

    await proxyToBackend(new Request("http://localhost:3000/api/users"), "/users");

    expect(String(fetchMock.mock.calls[0][0])).toBe("http://localhost:8080/users");
  });

  it("returns502ProblemWhenBackendUnreachable", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("fetch failed"));

    const res = await proxyToBackend(new Request("http://localhost:3000/api/groups"), "/groups");

    expect(res.status).toBe(502);
    expect(res.headers.get("content-type")).toContain("application/problem+json");
    expect(await res.json()).toMatchObject({ status: 502, code: "BACKEND_UNREACHABLE" });
  });

  it("aBackendThatDoesNotAnswerInTimeIs502", async () => {
    // given a backend that accepts the connection and never answers
    vi.spyOn(globalThis, "fetch").mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal?.reason))),
    );

    // when
    const res = await proxyToBackend(new Request("http://localhost:3000/api/users"), "/users", { timeoutMs: 20 });

    // then
    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({ code: "BACKEND_UNREACHABLE" });
  });
});

const IN_AN_HOUR = Date.now() + 60 * 60 * 1000;

function sessionCookieHeader(access: string): string {
  return `sw_session=${access}~refresh-1~${IN_AN_HOUR}`;
}

describe("proxyToBackend session", () => {
  it("sendsTheAccessTokenOfTheSessionCookieAsBearerToken", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 200 }));

    await proxyToBackend(
      new Request("http://localhost:3000/api/me", {
        headers: { cookie: `sw_user_id=old; ${sessionCookieHeader("abc123")}` },
      }),
      "/me",
    );

    const headers = fetchMock.mock.calls[0][1]?.headers as Headers;
    expect(headers.get("authorization")).toBe("Bearer abc123");
    expect(headers.get("x-user-id")).toBeNull();
  });

  it("postFromAnotherOriginIsRejectedAndTheBackendIsNotCalled", async () => {
    // given
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 201 }));

    // when
    const res = await proxyToBackend(
      new Request("http://localhost:3000/api/groups", {
        method: "POST",
        headers: {
          cookie: sessionCookieHeader("abc123"),
          origin: "https://evil.example",
          "content-type": "application/json",
        },
        body: "{}",
      }),
      "/groups",
    );

    // then
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ status: 403, code: "FORBIDDEN_ORIGIN" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("postFromTheSameOriginIsForwardedWithTheBearerToken", async () => {
    // given
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 201 }));

    // when
    const res = await proxyToBackend(
      new Request("http://localhost:3000/api/groups", {
        method: "POST",
        headers: {
          cookie: sessionCookieHeader("abc123"),
          origin: "http://localhost:3000",
          "content-type": "application/json",
        },
        body: "{}",
      }),
      "/groups",
    );

    // then
    expect(res.status).toBe(201);
    const headers = fetchMock.mock.calls[0][1]?.headers as Headers;
    expect(headers.get("authorization")).toBe("Bearer abc123");
  });
});

describe("SERVICE_ROUTES", () => {
  const env = {
    BACKEND_URL: "http://backend:8080",
    ACCOUNT_URL: "http://account:8081",
    GROUP_URL: "http://group:8082",
    EXPENSE_URL: "http://expense:8083",
    NOTIFICATION_URL: "http://notification:8085",
    SETTLEMENT_URL: "http://settlement:8084",
  };

  it.each(["/me", "/me?x=1", "/users", "/users?ids=u1,u2", "/users/lookup?q=bob"])(
    "%sGoesToTheAccountService",
    (path) => {
      expect(backendBase(path, SERVICE_ROUTES, env)).toBe("http://account:8081");
      expect(backendBase(path, SERVICE_ROUTES, { BACKEND_URL: env.BACKEND_URL })).toBe("http://backend:8080");
    },
  );

  it.each([
    "/groups",
    "/groups?x=1",
    "/groups/g1",
    "/groups/g1?x=1",
    "/groups/g1/invitations",
    "/groups/g1/members/u1",
    "/groups/g1/members/u1/promote",
    "/groups/g1/leave",
    "/groups/g1/close",
    "/groups/g1/reopen",
    "/groups/g1/archive",
    "/invitations",
    "/invitations/i1/accept",
    "/invitations/i1/decline",
  ])("%sGoesToTheGroupService", (path) => {
    expect(backendBase(path, SERVICE_ROUTES, env)).toBe("http://group:8082");
    expect(backendBase(path, SERVICE_ROUTES, { BACKEND_URL: env.BACKEND_URL })).toBe("http://backend:8080");
  });

  it.each(["/groups/g1/expenses", "/groups/g1/expenses?x=1", "/groups/g1/expenses/e1"])(
    "%sGoesToTheExpenseService",
    (path) => {
      expect(backendBase(path, SERVICE_ROUTES, env)).toBe("http://expense:8083");
      expect(backendBase(path, SERVICE_ROUTES, { BACKEND_URL: env.BACKEND_URL })).toBe("http://backend:8080");
    },
  );

  it.each(["/notifications?limit=10", "/notifications", "/notifications/read-all", "/notifications/n1/read"])(
    "%sGoesToTheNotificationService",
    (path) => {
      expect(backendBase(path, SERVICE_ROUTES, env)).toBe("http://notification:8085");
      expect(backendBase(path, SERVICE_ROUTES, { BACKEND_URL: env.BACKEND_URL })).toBe("http://backend:8080");
    },
  );

  it.each([
    "/groups/g1/balances",
    "/groups/g1/settlement-plan",
    "/groups/g1/settlement-payments",
    "/groups/g1/debt-waivers",
    "/settlement-payments/p1/confirm",
    "/settlement-payments/p1/reject",
    "/me/settlement-payments",
    "/me/settlement-payments?status=PENDING",
  ])("%sGoesToTheSettlementService", (path) => {
    expect(backendBase(path, SERVICE_ROUTES, env)).toBe("http://settlement:8084");
    expect(backendBase(path, SERVICE_ROUTES, { BACKEND_URL: env.BACKEND_URL })).toBe("http://backend:8080");
  });

  it.each([
    "/notificationsx",
    "/me-other",
    "/usersx",
    "/groupsx",
    "/invitationsx",
    "/invitations/i1",
    "/groups/g1/membersx",
    "/groups/g1/expensesx",
    "/groups/g1/balancesx",
    "/settlement-payments/p1",
  ])("%sBelongsToNoService", (path) => {
    expect(backendBase(path, SERVICE_ROUTES, env)).toBe("http://backend:8080");
  });
});

describe("backendBase", () => {
  const expense: ServiceRoute = { pattern: /^\/groups\/[^/]+\/expenses/, envVar: "EXPENSE_URL" };

  it("withNoRoutesEveryPathGoesToTheModulith", () => {
    expect(backendBase("/groups/g1/expenses", [], { BACKEND_URL: "http://backend:8080" })).toBe("http://backend:8080");
  });

  it("aMatchingRouteWithItsUrlSetGoesToTheService", () => {
    const env = { BACKEND_URL: "http://backend:8080", EXPENSE_URL: "http://expense:8083" };

    expect(backendBase("/groups/g1/expenses", [expense], env)).toBe("http://expense:8083");
    expect(backendBase("/groups/g1", [expense], env)).toBe("http://backend:8080");
  });

  it("aRouteWhoseUrlIsNotSetStillGoesToTheModulith", () => {
    expect(backendBase("/groups/g1/expenses", [expense], { BACKEND_URL: "http://backend:8080" })).toBe(
      "http://backend:8080",
    );
  });
});
