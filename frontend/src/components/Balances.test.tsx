import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, api } from "@/lib/api";
import { BalancesTab } from "@/components/BalancesTab";
import { ErrorBanner } from "@/components/ErrorBanner";
import { renderWithQueryClient, testQueryClient } from "@/lib/renderWithQueryClient";
import { lastChangedKey } from "@/lib/useGroupChange";
import { LOOK_AGAIN_AFTER_MS } from "@/lib/useLookAgain";

vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), api: vi.fn() }));

const apiMock = vi.mocked(api);
afterEach(() => {
  vi.resetAllMocks();
  vi.useRealTimers();
});

/** The tab opens right after an expense was recorded on this page: the group's change time is now. */
function renderAfterAnExpense() {
  const client = testQueryClient();
  client.setQueryData(lastChangedKey("g1"), Date.now());
  return renderWithQueryClient(<BalancesTab groupId="g1" />, client);
}

const users = [
  { userId: "u1", displayName: "Alice", username: "alice" },
  { userId: "u2", displayName: "Bob", username: "bob" },
  { userId: "u3", displayName: "Carol", username: "carol" },
  { userId: "u4", displayName: "David", username: "david" },
];

const balances = [
  { userId: "u1", netBalance: "630.00" },
  { userId: "u2", netBalance: "-90.00" },
  { userId: "u3", netBalance: "-270.00" },
  { userId: "u4", netBalance: "-270.00" },
];

describe("BalancesTab", () => {
  it("balancesShowSignedAmounts", async () => {
    apiMock.mockImplementation(async (path) => {
      if (path.startsWith("/users?")) return users;
      if (path === "/groups/g1/balances") return balances;
      throw new Error(`unexpected call ${path}`);
    });

    renderWithQueryClient(<BalancesTab groupId="g1" />);

    expect(await screen.findByText("+630,00 €")).toBeInTheDocument();
    expect(screen.getByText("-90,00 €")).toBeInTheDocument();
    expect(screen.getAllByText("-270,00 €")).toHaveLength(2);
    expect(apiMock).toHaveBeenCalledWith("/groups/g1/balances");
  });

  it("zeroBalanceMembersAreListedSortedByName", async () => {
    apiMock.mockImplementation(async (path) => {
      if (path.startsWith("/users?")) return users;
      if (path === "/groups/g1/balances") {
        return [
          { userId: "u2", netBalance: "0.00" },
          { userId: "u1", netBalance: "0.00" },
        ];
      }
      throw new Error(`unexpected call ${path}`);
    });

    renderWithQueryClient(<BalancesTab groupId="g1" />);

    const rows = await screen.findAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent("Alice");
    expect(rows[1]).toHaveTextContent("Bob");
    expect(rows[1]).toHaveTextContent("0,00 €");
  });

  it("backendUnreachableShowsErrorBanner", async () => {
    apiMock.mockRejectedValue(new ApiError(502, "BACKEND_UNREACHABLE", "Backend is down"));

    renderWithQueryClient(<BalancesTab groupId="g1" />);

    expect(await screen.findByRole("alert")).toHaveTextContent(/not reachable/i);
  });

  it("unauthenticatedPromptsToPickUser", async () => {
    apiMock.mockRejectedValue(new ApiError(401, "UNAUTHENTICATED", "Missing or invalid session"));

    renderWithQueryClient(<BalancesTab groupId="g1" />);

    expect(await screen.findByRole("alert")).toHaveTextContent(/please sign in/i);
  });

  describe("afterAnExpenseWasJustRecorded", () => {
    beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));

    const before = [
      { userId: "u1", netBalance: "0.00" },
      { userId: "u2", netBalance: "0.00" },
    ];
    const after = [
      { userId: "u1", netBalance: "90.00" },
      { userId: "u2", netBalance: "-90.00" },
    ];

    it("looksAgainForAFewSecondsBecauseTheLedgerIsUpdatedAfterTheExpenseIsSaved", async () => {
      // given the first answers still show the old balances
      let balanceCalls = 0;
      apiMock.mockImplementation(async (path) => {
        if (path.startsWith("/users?")) return users;
        if (path === "/groups/g1/balances") return balanceCalls++ < 2 ? before : after;
        throw new Error(`unexpected call ${path}`);
      });

      // when the tab opens right after an expense was recorded
      renderAfterAnExpense();
      expect(await screen.findByText(/updating/i)).toBeInTheDocument();
      await act(() => vi.advanceTimersByTimeAsync(1200));

      // then the new numbers appear without a manual reload, and the hint disappears when the window is over
      expect(await screen.findByText("+90,00 €")).toBeInTheDocument();
      await act(() => vi.advanceTimersByTimeAsync(LOOK_AGAIN_AFTER_MS.at(-1)!));
      expect(screen.queryByText(/updating/i)).not.toBeInTheDocument();
    });

    it("stopsLookingAfterTheBoundedWindow", async () => {
      apiMock.mockImplementation(async (path) => {
        if (path.startsWith("/users?")) return users;
        return before;
      });

      renderAfterAnExpense();
      await screen.findByText("Alice");
      // advance just past the last look-again (10 s) and stay well below the next 10 s poll (at 20 s)
      await act(() => vi.advanceTimersByTimeAsync(LOOK_AGAIN_AFTER_MS.at(-1)! + 500));
      const balanceCalls = () => apiMock.mock.calls.filter(([path]) => path === "/groups/g1/balances").length;
      const calls = balanceCalls();
      await act(() => vi.advanceTimersByTimeAsync(4000));

      expect(balanceCalls()).toBe(calls);
      expect(calls).toBeLessThanOrEqual(LOOK_AGAIN_AFTER_MS.length + 2);
    });

    it("doesNotLookAgainWhenNothingWasRecordedRecently", async () => {
      apiMock.mockImplementation(async (path) => {
        if (path.startsWith("/users?")) return users;
        return before;
      });

      renderWithQueryClient(<BalancesTab groupId="g1" />);
      await screen.findByText("Alice");
      // stay below the 10 s poll, which is a separate rule (GroupDetail.test.tsx)
      await act(() => vi.advanceTimersByTimeAsync(9000));

      expect(apiMock.mock.calls.filter(([path]) => path === "/groups/g1/balances")).toHaveLength(1);
      expect(screen.queryByText(/updating/i)).not.toBeInTheDocument();
    });
  });
});

describe("ErrorBanner", () => {
  it("showsNothingWithoutError", () => {
    const { container } = render(<ErrorBanner error={undefined} />);

    expect(container).toBeEmptyDOMElement();
  });

  it("showsNetworkErrorAsBanner", () => {
    render(<ErrorBanner error={new ApiError(0, "NETWORK_ERROR", "Could not reach the server")} />);

    expect(screen.getByRole("alert")).toHaveTextContent(/could not reach the server/i);
  });
});
