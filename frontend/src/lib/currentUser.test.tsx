import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, api } from "@/lib/api";
import { CurrentUserProvider, useCurrentUser, useCurrentUserState } from "@/lib/currentUser";

vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), api: vi.fn() }));

const apiMock = vi.mocked(api);

afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

function stubLocation(pathname: string) {
  vi.stubGlobal("location", { ...window.location, pathname });
}

function WhoAmI() {
  const user = useCurrentUser();
  return <span>{user ? user.displayName : "nobody"}</span>;
}

describe("CurrentUserProvider", () => {
  it("asksTheServerOnceAndSharesTheAnswerWithEveryConsumer", async () => {
    stubLocation("/groups/g1");
    apiMock.mockResolvedValue({ userId: "u1", displayName: "Alice" });

    render(
      <CurrentUserProvider>
        <WhoAmI />
        <WhoAmI />
      </CurrentUserProvider>,
    );

    expect(await screen.findAllByText("Alice")).toHaveLength(2);
    expect(apiMock).toHaveBeenCalledTimes(1);
    expect(apiMock).toHaveBeenCalledWith("/me");
  });

  it.each(["/login"])("doesNotAskOnThePublicPage %s", (pathname) => {
    stubLocation(pathname);

    render(
      <CurrentUserProvider>
        <WhoAmI />
      </CurrentUserProvider>,
    );

    expect(apiMock).not.toHaveBeenCalled();
  });

  it("exposesErrorAndReloadWhenMeFails", async () => {
    stubLocation("/groups/g1");
    apiMock.mockRejectedValueOnce(new ApiError(502, "BACKEND_UNREACHABLE", "Backend down")).mockResolvedValueOnce({
      userId: "u1",
      displayName: "Alice",
    });

    function Probe() {
      const { user, error, reload } = useCurrentUserState();
      if (error && !user) return <button onClick={reload}>Retry me</button>;
      return <span>{user ? user.displayName : "loading"}</span>;
    }

    render(
      <CurrentUserProvider>
        <Probe />
      </CurrentUserProvider>,
    );

    await userEvent.click(await screen.findByRole("button", { name: "Retry me" }));
    expect(await screen.findByText("Alice")).toBeInTheDocument();
  });
});
