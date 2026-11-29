import { screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthBar } from "@/components/AuthBar";
import { api } from "@/lib/api";
import { CurrentUserProvider } from "@/lib/currentUser";
import { renderWithQueryClient } from "@/lib/renderWithQueryClient";

vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), api: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => "/" }));

const apiMock = vi.mocked(api);
const assign = vi.fn();

afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

describe("AuthBar", () => {
  it("linksToTheProfileAndSignsOutWithAPostToTheLogoutRoute", async () => {
    vi.stubGlobal("location", { ...window.location, pathname: "/", search: "", assign });
    apiMock.mockResolvedValue({ userId: "u1", displayName: "Alice", username: "alice" });

    renderWithQueryClient(
      <CurrentUserProvider>
        <AuthBar />
      </CurrentUserProvider>,
    );

    const profileLink = await screen.findByRole("link", { name: "Profile: Alice" });
    expect(profileLink).toHaveAttribute("href", "/profile");
    expect(profileLink).toHaveTextContent("Alice");

    const button = screen.getByRole("button", { name: "Sign out" });
    expect(button.closest("form")).toHaveAttribute("method", "post");
    expect(button.closest("form")).toHaveAttribute("action", "/api/auth/logout");
  });

  it("showsNothingWhileItDoesNotKnowWhoIsSignedIn", () => {
    vi.stubGlobal("location", { ...window.location, pathname: "/login", search: "", assign });

    const { container } = renderWithQueryClient(
      <CurrentUserProvider>
        <AuthBar />
      </CurrentUserProvider>,
    );

    expect(container).toBeEmptyDOMElement();
  });
});
