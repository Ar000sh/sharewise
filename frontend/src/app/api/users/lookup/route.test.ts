// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/server", () => ({ connection: async () => {} }));

import { GET } from "@/app/api/users/lookup/route";

afterEach(() => vi.restoreAllMocks());

describe("/api/users/lookup route", () => {
  it("asksTheBackendForTheGivenIdentifier", async () => {
    // given
    const person = { userId: "b", displayName: "Bob", username: "bob" };
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json(person));

    // when
    const res = await GET(new Request("http://localhost:3000/api/users/lookup?q=bob"));

    // then
    expect(await res.json()).toEqual(person);
    expect(fetchMock.mock.calls.map((call) => String(call[0]))).toEqual(["http://localhost:8080/users/lookup?q=bob"]);
  });

  it("timesOutWhenTheAccountServiceHangs", async () => {
    // given
    vi.spyOn(globalThis, "fetch").mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal?.reason))),
    );

    // when
    const res = await GET(new Request("http://localhost:3000/api/users/lookup?q=bob"));

    // then — either hangs until timeout (if slow) or verifies signal is attached
    expect(res.status).toBe(502);
  });
});
