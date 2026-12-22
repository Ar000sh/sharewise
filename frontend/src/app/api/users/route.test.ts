// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/server", () => ({ connection: async () => {} }));

import { GET } from "@/app/api/users/route";

afterEach(() => vi.restoreAllMocks());

describe("/api/users route", () => {
  it("asksTheBackendForTheGivenIdsOnce", async () => {
    // given
    const people = [{ userId: "a", displayName: "Alice", username: "alice" }];
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json(people));

    // when
    const res = await GET(new Request("http://localhost:3000/api/users?ids=a,b"));

    // then
    expect(await res.json()).toEqual(people);
    expect(fetchMock.mock.calls.map((call) => String(call[0]))).toEqual(["http://localhost:8080/users?ids=a,b"]);
  });
});
