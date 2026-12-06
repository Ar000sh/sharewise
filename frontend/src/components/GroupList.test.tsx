import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, api } from "@/lib/api";
import { CreateGroupForm } from "@/components/CreateGroupForm";
import { GroupList } from "@/components/GroupList";
import { CurrentUserProvider } from "@/lib/currentUser";
import { renderWithQueryClient } from "@/lib/renderWithQueryClient";

vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), api: vi.fn() }));
const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }), usePathname: () => "/" }));

const apiMock = vi.mocked(api);
afterEach(() => vi.resetAllMocks());

describe("GroupList", () => {
  it("rendersGroupsFromApi", async () => {
    apiMock.mockResolvedValue([
      { id: "g1", name: "Mallorca 2027", status: "OPEN", archived: false, lifecycleRevision: 0, memberCount: 4 },
      { id: "g2", name: "Flat", status: "OPEN", archived: false, lifecycleRevision: 0, memberCount: 1 },
    ]);

    renderWithQueryClient(<GroupList />);

    const link = await screen.findByRole("link", { name: /Mallorca 2027/ });
    expect(link).toHaveAttribute("href", "/groups/g1");
    expect(screen.getByText("4 members")).toBeInTheDocument();
    expect(screen.getByText("1 member")).toBeInTheDocument();
    expect(apiMock).toHaveBeenCalledWith("/groups");
  });

  it("showsMyBalancePerGroupAndTheTotalsAcrossAllGroups", async () => {
    // given Alice is owed 540,00 in Mallorca and owes 48,50 for the flat
    apiMock.mockImplementation(async (path: string) => {
      if (path === "/me") return { userId: "u1", displayName: "Alice", username: "alice" };
      if (path === "/groups/g1/balances") return [{ userId: "u1", displayName: "Alice", netBalance: "540.00" }];
      if (path === "/groups/g2/balances") return [{ userId: "u1", displayName: "Alice", netBalance: "-48.50" }];
      if (path === "/inbox") return { invitations: [], notifications: { unreadCount: 0, items: [] }, payments: [] };
      return [
        { id: "g1", name: "Mallorca 2027", status: "OPEN", archived: false, lifecycleRevision: 0, memberCount: 3 },
        { id: "g2", name: "Flat", status: "OPEN", archived: false, lifecycleRevision: 0, memberCount: 2 },
      ];
    });

    // when
    renderWithQueryClient(
      <CurrentUserProvider>
        <GroupList />
      </CurrentUserProvider>,
    );

    // then each group says what it means for her, and the overview adds them up
    expect(await screen.findByRole("link", { name: /Mallorca 2027.*\+540,00 €.*you are owed/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Flat.*-48,50 €.*you owe/ })).toBeInTheDocument();
    const overview = screen.getByRole("region", { name: "Across all groups" });
    expect(overview).toHaveTextContent("Owed to you+540,00 €");
    expect(overview).toHaveTextContent("You owe-48,50 €");
    expect(overview).toHaveTextContent("In total+491,50 €");
  });

  it("showsTheStatusOfEachGroupInWords", async () => {
    // given
    apiMock.mockResolvedValue([
      { id: "g1", name: "Mallorca 2027", status: "OPEN", archived: false, lifecycleRevision: 0, memberCount: 4 },
      { id: "g2", name: "Ski weekend", status: "CLOSED_FOR_SETTLEMENT", archived: false, lifecycleRevision: 0, memberCount: 4 },
    ]);

    // when
    renderWithQueryClient(<GroupList />);

    // then
    expect(await screen.findByRole("link", { name: /Mallorca 2027.*Open/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Ski weekend.*Expenses locked/ })).toBeInTheDocument();
  });

  it("saysHowManyPaymentsWaitForTheViewerInEachGroup", async () => {
    // given one payment of Mallorca waits for an answer, none of the flat (read from the one inbox query, F3)
    apiMock.mockImplementation(async (path: string) =>
      path === "/inbox"
        ? { invitations: [], notifications: { unreadCount: 0, items: [] }, payments: [{ id: "p1", groupId: "g1" }] }
        : [
            { id: "g1", name: "Mallorca 2027", status: "OPEN", archived: false, lifecycleRevision: 0, memberCount: 4 },
            { id: "g2", name: "Flat", status: "OPEN", archived: false, lifecycleRevision: 0, memberCount: 2 },
          ],
    );

    // when
    renderWithQueryClient(<GroupList />);

    // then
    expect(await screen.findByRole("link", { name: /Mallorca 2027.*1 waiting for you/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Flat/ })).not.toHaveTextContent("waiting");
  });

  it("showsEmptyStateWhenNoGroups", async () => {
    apiMock.mockResolvedValue([]);

    renderWithQueryClient(<GroupList />);

    expect(await screen.findByText(/no groups yet/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /create/i })).toHaveAttribute("href", "/groups/new");
  });

  it("showsErrorMessageWhenLoadingFails", async () => {
    apiMock.mockRejectedValue(new ApiError(401, "UNAUTHENTICATED", "Missing or invalid session"));

    renderWithQueryClient(<GroupList />);

    expect(await screen.findByRole("alert")).toHaveTextContent(/please sign in/i);
  });

  it("hidesTheFilterTabsWhenThereAreNoArchivedGroups", async () => {
    apiMock.mockResolvedValue([
      { id: "g1", name: "Mallorca 2027", status: "OPEN", archived: false, lifecycleRevision: 0, memberCount: 4 },
      { id: "g2", name: "Ski weekend", status: "CLOSED_FOR_SETTLEMENT", archived: false, lifecycleRevision: 0, memberCount: 4 },
    ]);

    renderWithQueryClient(<GroupList />);

    expect(await screen.findByRole("link", { name: /Mallorca 2027/ })).toBeInTheDocument();
    expect(screen.queryByRole("tablist", { name: "Group filter" })).toBeNull();
  });

  it("separatesArchivedGroupsIntoAnArchivedTabWhileKeepingClosedGroupsActive", async () => {
    const user = userEvent.setup();
    apiMock.mockResolvedValue([
      { id: "g1", name: "Mallorca 2027", status: "OPEN", archived: false, lifecycleRevision: 0, memberCount: 4 },
      { id: "g2", name: "Ski weekend", status: "CLOSED_FOR_SETTLEMENT", archived: false, lifecycleRevision: 0, memberCount: 4 },
      { id: "g3", name: "Lisbon 2025", status: "CLOSED", archived: true, lifecycleRevision: 1, memberCount: 3 },
      { id: "g4", name: "Paused trip", status: "OPEN", archived: true, lifecycleRevision: 0, memberCount: 2 },
    ]);

    renderWithQueryClient(<GroupList />);

    const activeTab = await screen.findByRole("tab", { name: "Active (2)" });
    const archivedTab = screen.getByRole("tab", { name: "Archived (2)" });
    expect(activeTab).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("link", { name: /Mallorca 2027/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Ski weekend/ })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Lisbon 2025/ })).toBeNull();

    await user.click(archivedTab);

    expect(archivedTab).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("link", { name: /Lisbon 2025.*Period closed.*Archived/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Paused trip.*Open.*Archived/ })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Mallorca 2027/ })).toBeNull();
  });

  it("showsAnEmptyStateOnActiveTabWhenAllGroupsAreArchived", async () => {
    const user = userEvent.setup();
    apiMock.mockResolvedValue([{ id: "g3", name: "Lisbon 2025", status: "CLOSED", archived: true, lifecycleRevision: 1, memberCount: 3 }]);

    renderWithQueryClient(<GroupList />);

    expect(await screen.findByText("No active groups")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Create group" })).toHaveAttribute("href", "/groups/new");

    await user.click(screen.getByRole("button", { name: "View archived" }));

    expect(screen.getByRole("tab", { name: "Archived (1)" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("link", { name: /Lisbon 2025/ })).toBeInTheDocument();
  });
});

describe("CreateGroupForm", () => {
  it("createFormPostsNameAndNavigatesToGroup", async () => {
    apiMock.mockResolvedValue({ id: "g9", name: "Trip", status: "OPEN", memberCount: 1 });

    render(<CreateGroupForm />);
    await userEvent.type(screen.getByLabelText(/name/i), "  Trip ");
    await userEvent.click(screen.getByRole("button", { name: /create/i }));

    await waitFor(() => expect(push).toHaveBeenCalledWith("/groups/g9"));
    expect(apiMock).toHaveBeenCalledWith("/groups", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Trip" }),
    });
  });

  it("aDoubleClickCreatesOneGroup", async () => {
    // given
    apiMock.mockReturnValue(new Promise(() => {}));
    render(<CreateGroupForm />);
    await userEvent.type(screen.getByLabelText(/name/i), "Trip");

    // when
    await userEvent.dblClick(screen.getByRole("button", { name: /create/i }));

    // then
    expect(apiMock).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: /create/i })).toBeDisabled();
  });

  it("blankNameShowsValidationMessage", async () => {
    render(<CreateGroupForm />);
    await userEvent.type(screen.getByLabelText(/name/i), "   ");
    await userEvent.click(screen.getByRole("button", { name: /create/i }));

    expect(screen.getByRole("alert")).toHaveTextContent(/enter a group name/i);
    expect(apiMock).not.toHaveBeenCalled();
  });

  it("showsServerErrorAndStaysOnPage", async () => {
    apiMock.mockRejectedValue(new ApiError(400, "BAD_REQUEST", "name too long"));

    render(<CreateGroupForm />);
    await userEvent.type(screen.getByLabelText(/name/i), "x");
    await userEvent.click(screen.getByRole("button", { name: /create/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent("name too long");
    expect(push).not.toHaveBeenCalled();
  });
});
