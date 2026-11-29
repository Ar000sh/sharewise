// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/server", () => ({ connection: async () => {} }));

import { POST as closePost } from "@/app/api/groups/[groupId]/close/route";
import { POST as reopenPost } from "@/app/api/groups/[groupId]/reopen/route";
import { POST as archivePost } from "@/app/api/groups/[groupId]/archive/route";
import { POST as leavePost } from "@/app/api/groups/[groupId]/leave/route";
import { DELETE as memberDelete } from "@/app/api/groups/[groupId]/members/[userId]/route";
import { DELETE as expenseDelete, PUT as expensePut } from "@/app/api/groups/[groupId]/expenses/[expenseId]/route";

afterEach(() => vi.restoreAllMocks());

function postReq(path: string, body?: string) {
  return new Request(`http://localhost:3000${path}`, {
    method: "POST",
    headers: {
      origin: "http://localhost:3000",
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body,
  });
}

describe("group lifecycle, member, and expense routes", () => {
  it("forwardsCloseReopenArchiveAndLeave", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 200 }));
    const ctx = { params: Promise.resolve({ groupId: "g 1" }) };

    await closePost(postReq("/api/groups/g%201/close"), ctx);
    await reopenPost(postReq("/api/groups/g%201/reopen"), ctx);
    await archivePost(postReq("/api/groups/g%201/archive"), ctx);
    await leavePost(postReq("/api/groups/g%201/leave"), ctx);

    expect(fetchMock.mock.calls.map(([u]) => String(u))).toEqual([
      "http://localhost:8080/groups/g%201/close",
      "http://localhost:8080/groups/g%201/reopen",
      "http://localhost:8080/groups/g%201/archive",
      "http://localhost:8080/groups/g%201/leave",
    ]);
  });

  it("forwardsDeleteMemberAndPutDeleteExpense", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () => new Response(null, { status: 204 }));

    const memberRes = await memberDelete(
      new Request("http://localhost:3000/api/groups/g1/members/u2", {
        method: "DELETE",
        headers: { origin: "http://localhost:3000" },
      }),
      { params: Promise.resolve({ groupId: "g1", userId: "u2" }) },
    );
    expect(memberRes.status).toBe(204);

    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response('{"id":"e1"}', { status: 200 }));
    await expensePut(
      new Request("http://localhost:3000/api/groups/g1/expenses/e1", {
        method: "PUT",
        headers: { "content-type": "application/json", origin: "http://localhost:3000" },
        body: '{"title":"Fixed"}',
      }),
      { params: Promise.resolve({ groupId: "g1", expenseId: "e1" }) },
    );
    await expenseDelete(
      new Request("http://localhost:3000/api/groups/g1/expenses/e1", {
        method: "DELETE",
        headers: { origin: "http://localhost:3000" },
      }),
      { params: Promise.resolve({ groupId: "g1", expenseId: "e1" }) },
    );

    const targets = fetchMock.mock.calls.map(([u, init]) => `${init?.method} ${String(u)}`);
    expect(targets).toEqual([
      "DELETE http://localhost:8080/groups/g1/members/u2",
      "PUT http://localhost:8080/groups/g1/expenses/e1",
      "DELETE http://localhost:8080/groups/g1/expenses/e1",
    ]);
  });
});
