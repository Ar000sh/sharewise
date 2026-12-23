import { QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, api } from "@/lib/api";
import { makeQueryClient } from "@/lib/queryClient";
import { useUserNames } from "@/lib/useUserNames";

vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), api: vi.fn() }));
const apiMock = vi.mocked(api);

const alice = { userId: "u1", displayName: "Alice Tester", username: "alice" };
const bob = { userId: "u2", displayName: "Bob Tester", username: "bob" };

/** Runs the hook with the client of the app, whose retries the hook must switch off. */
function hook(ids: string[]) {
  const client = makeQueryClient();
  return renderHook(({ ids }) => useUserNames(ids), {
    initialProps: { ids },
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
}

afterEach(() => vi.resetAllMocks());

describe("useUserNames", () => {
  it("asksOncePerPerson", async () => {
    // given
    apiMock.mockResolvedValue([alice, bob]);

    // when two entries are about Bob
    const { result } = hook(["u2", "u1", "u2"]);

    // then
    expect(result.current.settled).toBe(false);
    await waitFor(() => expect(result.current.settled).toBe(true));
    expect(result.current.names.get("u2")).toBe("Bob Tester");
    expect(apiMock.mock.calls).toEqual([["/users?ids=u1,u2"]]);
  });

  it("doesNotAskWithoutIds", () => {
    const { result } = hook([]);

    expect(result.current.settled).toBe(true);
    expect(apiMock).not.toHaveBeenCalled();
  });

  it("aFailureSettlesWithoutNames", async () => {
    // given
    apiMock.mockRejectedValue(new ApiError(502, "BACKEND_UNREACHABLE"));

    // when
    const { result } = hook(["u1"]);

    // then at the first failure, without the retries that would keep the list waiting
    await waitFor(() => expect(result.current.settled).toBe(true));
    expect(result.current.names.size).toBe(0);
    expect(apiMock).toHaveBeenCalledTimes(1);
  });

  it("aNewPersonKeepsTheKnownNames", async () => {
    // given Alice is known
    apiMock.mockResolvedValueOnce([alice]);
    const { result, rerender } = hook(["u1"]);
    await waitFor(() => expect(result.current.names.size).toBe(1));

    // when an entry about Bob arrives and the answer takes its time
    let answer: (people: unknown) => void = () => {};
    apiMock.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    rerender({ ids: ["u1", "u2"] });

    // then
    expect(result.current.settled).toBe(true);
    expect(result.current.names.get("u1")).toBe("Alice Tester");
    answer([alice, bob]);
    await waitFor(() => expect(result.current.names.get("u2")).toBe("Bob Tester"));
  });

  it("aFailureForANewPersonKeepsTheKnownNames", async () => {
    // given Alice is known
    apiMock.mockResolvedValueOnce([alice]);
    const { result, rerender } = hook(["u1"]);
    await waitFor(() => expect(result.current.names.size).toBe(1));

    // when an entry about Bob arrives and the request for both names fails
    apiMock.mockRejectedValue(new ApiError(502, "BACKEND_UNREACHABLE"));
    rerender({ ids: ["u1", "u2"] });
    await waitFor(() => expect(apiMock).toHaveBeenCalledTimes(2));
    await new Promise((resolve) => setTimeout(resolve, 50));

    // then only Bob is unknown
    expect(result.current.names.get("u1")).toBe("Alice Tester");
    expect(result.current.names.has("u2")).toBe(false);
  });

  it("staysSettledWhenANewPersonComesAfterAFailure", async () => {
    // given
    apiMock.mockRejectedValueOnce(new ApiError(502, "BACKEND_UNREACHABLE"));
    const { result, rerender } = hook(["u1"]);
    await waitFor(() => expect(result.current.settled).toBe(true));

    // when
    apiMock.mockReturnValueOnce(new Promise(() => {}));
    rerender({ ids: ["u1", "u2"] });

    // then the list does not disappear again
    expect(result.current.settled).toBe(true);
  });

  it("waitsWhenIdsArriveAfterAnInitialEmptyRender", async () => {
    // given a parent that renders with no ids while its own request is still in flight
    const { result, rerender } = hook([]);
    expect(result.current.settled).toBe(true);

    // when the parent finishes loading and asks for Alice's name
    let answer: (people: unknown) => void = () => {};
    apiMock.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    rerender({ ids: ["u1"] });

    // then it waits for the first real lookup instead of staying latched to settled
    expect(result.current.settled).toBe(false);
    answer([alice]);
    await waitFor(() => expect(result.current.settled).toBe(true));
    expect(result.current.names.get("u1")).toBe("Alice Tester");
  });
});
