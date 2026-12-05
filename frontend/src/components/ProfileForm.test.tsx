import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import ProfilePage from "@/app/profile/page";
import { ProfileForm } from "@/components/ProfileForm";
import { ApiError, api } from "@/lib/api";
import { CurrentUserProvider } from "@/lib/currentUser";
import { renderWithQueryClient } from "@/lib/renderWithQueryClient";

vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), api: vi.fn() }));

const apiMock = vi.mocked(api);

afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

describe("ProfileForm", () => {
  it("showsTheProfileAndUpdatesTheDisplayName", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("location", { ...window.location, pathname: "/profile", search: "" });
    apiMock.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path === "/me" && init?.method === "PATCH") {
        return { userId: "u1", displayName: "Alice M.", username: "alice" };
      }
      return { userId: "u1", displayName: "Alice", username: "alice" };
    });

    renderWithQueryClient(
      <CurrentUserProvider>
        <ProfileForm />
      </CurrentUserProvider>,
    );

    const input = await screen.findByLabelText("Display name");
    expect(input).toHaveValue("Alice");
    expect(screen.getAllByText("@alice").length).toBeGreaterThanOrEqual(1);

    await user.clear(input);
    await user.type(input, "  Alice M.  ");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByRole("status")).toHaveTextContent("Display name updated.");
    expect(screen.getByLabelText("Display name")).toHaveValue("Alice M.");
    expect(apiMock).toHaveBeenCalledWith("/me", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ displayName: "Alice M." }),
    });
  });

  it("rejectsABlankDisplayNameWithoutCallingTheApi", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("location", { ...window.location, pathname: "/profile", search: "" });
    apiMock.mockResolvedValue({ userId: "u1", displayName: "Alice", username: "alice" });

    renderWithQueryClient(
      <CurrentUserProvider>
        <ProfileForm />
      </CurrentUserProvider>,
    );

    const input = await screen.findByLabelText("Display name");
    await user.clear(input);
    await user.type(input, "   ");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(screen.getByRole("alert")).toHaveTextContent("Please enter a display name.");
    expect(apiMock).not.toHaveBeenCalledWith("/me", expect.objectContaining({ method: "PATCH" }));
  });

  it("showsTheErrorMessageWhenSavingFails", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("location", { ...window.location, pathname: "/profile", search: "" });
    apiMock.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path === "/me" && init?.method === "PATCH") {
        throw new ApiError(400, "BAD_REQUEST", "The name must have 1 to 100 characters");
      }
      return { userId: "u1", displayName: "Alice", username: "alice" };
    });

    renderWithQueryClient(
      <CurrentUserProvider>
        <ProfileForm />
      </CurrentUserProvider>,
    );

    const input = await screen.findByLabelText("Display name");
    await user.clear(input);
    await user.type(input, "Bob");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("The name must have 1 to 100 characters");
  });

  it("rendersThemeSwitcherAndSignOutFormOnTheProfilePage", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("location", { ...window.location, pathname: "/profile", search: "" });
    apiMock.mockResolvedValue({ userId: "u1", displayName: "Alice", username: "alice" });

    renderWithQueryClient(
      <CurrentUserProvider>
        <ProfilePage />
      </CurrentUserProvider>,
    );

    expect(await screen.findByLabelText("Display name")).toHaveValue("Alice");
    expect(screen.getByRole("radiogroup", { name: "Appearance" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Sign out" }));
    const dialog = screen.getByRole("dialog", { name: "Sign out?" });
    const confirmSignOut = within(dialog).getByRole("button", { name: "Sign out" });
    expect(confirmSignOut.closest("form")).toHaveAttribute("method", "post");
    expect(confirmSignOut.closest("form")).toHaveAttribute("action", "/api/auth/logout");

    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog", { name: "Sign out?" })).toBeNull();
  });
});
