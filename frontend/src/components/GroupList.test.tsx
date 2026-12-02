import { render, screen, waitFor, within } from "@testing-library/react";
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
      { id: "g1", name: "Mallorca 2027", status: "OPEN", memberCount: 4 },
      { id: "g2", name: "Flat", status: "OPEN", memberCount: 1 },
    ]);

    renderWithQueryClient(<GroupList />);

    const link = await screen.findByRole("link", { name: /Mallorca 2027/ });
    expect(link).toHaveAttribute("href", "/groups/g1");
    expect(screen.getByText("4 members")).toBeInTheDocument();
    expect(screen.getByText("1 member")).toBeInTheDocument();
    expect(apiMock).toHaveBeenCalledWith("/groups");
  });

  it("showsTheStatusOfEachGroupInWords", async () => {
    // given
    apiMock.mockResolvedValue([
      { id: "g1", name: "Mallorca 2027", status: "OPEN", memberCount: 4 },
      { id: "g2", name: "Ski weekend", status: "CLOSED_FOR_SETTLEMENT", memberCount: 4 },
    ]);

    // when
    renderWithQueryClient(<GroupList />);

    // then
    expect(await screen.findByRole("link", { name: /Mallorca 2027.*Open/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Ski weekend.*Closed for settlement/ })).toBeInTheDocument();
  });

  it("saysHowManyPaymentsWaitForTheViewerInEachGroup", async () => {
    // given one payment of Mallorca waits for an answer, none of the flat (read from the one inbox query, F3)
    apiMock.mockImplementation(async (path: string) =>
      path === "/inbox"
        ? { invitations: [], notifications: { unreadCount: 0, items: [] }, payments: [{ id: "p1", groupId: "g1" }] }
        : [
            { id: "g1", name: "Mallorca 2027", status: "OPEN", memberCount: 4 },
            { id: "g2", name: "Flat", status: "OPEN", memberCount: 2 },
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
      { id: "g1", name: "Mallorca 2027", status: "OPEN", memberCount: 4 },
      { id: "g2", name: "Ski weekend", status: "CLOSED_FOR_SETTLEMENT", memberCount: 4 },
    ]);

    renderWithQueryClient(<GroupList />);

    expect(await screen.findByRole("link", { name: /Mallorca 2027/ })).toBeInTheDocument();
    expect(screen.queryByRole("tablist", { name: "Group filter" })).toBeNull();
  });

  it("separatesArchivedGroupsIntoAnArchivedTabWhileKeepingClosedGroupsActive", async () => {
    const user = userEvent.setup();
    apiMock.mockResolvedValue([
      { id: "g1", name: "Mallorca 2027", status: "OPEN", memberCount: 4 },
      { id: "g2", name: "Ski weekend", status: "CLOSED_FOR_SETTLEMENT", memberCount: 4 },
      { id: "g3", name: "Lisbon 2025", status: "ARCHIVED", memberCount: 3 },
    ]);

    renderWithQueryClient(<GroupList />);

    const activeTab = await screen.findByRole("tab", { name: "Active (2)" });
    const archivedTab = screen.getByRole("tab", { name: "Archived (1)" });
    expect(activeTab).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("link", { name: /Mallorca 2027/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Ski weekend/ })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Lisbon 2025/ })).toBeNull();

    await user.click(archivedTab);

    expect(archivedTab).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("link", { name: /Lisbon 2025/ })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Mallorca 2027/ })).toBeNull();
  });

  it("showsAnEmptyStateOnActiveTabWhenAllGroupsAreArchived", async () => {
    const user = userEvent.setup();
    apiMock.mockResolvedValue([{ id: "g3", name: "Lisbon 2025", status: "ARCHIVED", memberCount: 3 }]);

    renderWithQueryClient(<GroupList />);

    expect(await screen.findByText("No active groups")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Create group" })).toHaveAttribute("href", "/groups/new");

    await user.click(screen.getByRole("button", { name: "View archived" }));

    expect(screen.getByRole("tab", { name: "Archived (1)" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("link", { name: /Lisbon 2025/ })).toBeInTheDocument();
  });

  it("showsOwnBalancePerGroupAndTheTotalOwedAndReceivableSummary", async () => {
    apiMock.mockImplementation(async (path: string) => {
      if (path === "/me") return { userId: "u1", displayName: "Alice", username: "alice" };
      if (path === "/inbox") return { invitations: [], notifications: { unreadCount: 0, items: [] }, payments: [] };
      if (path === "/groups") {
        return [
          { id: "g1", name: "Mallorca 2027", status: "OPEN", memberCount: 3 },
          { id: "g2", name: "Flat", status: "OPEN", memberCount: 2 },
          { id: "g3", name: "Berlin", status: "CLOSED_FOR_SETTLEMENT", memberCount: 2 },
        ];
      }
      if (path === "/groups/g1/balances") return [{ userId: "u1", displayName: "Alice", netBalance: "120.00" }];
      if (path === "/groups/g2/balances") return [{ userId: "u1", displayName: "Alice", netBalance: "-45.00" }];
      if (path === "/groups/g3/balances") return [];
      throw new Error(`unexpected path ${path}`);
    });

    renderWithQueryClient(
      <CurrentUserProvider>
        <GroupList />
      </CurrentUserProvider>,
    );

    const overview = await screen.findByRole("region", { name: "Balance overview" });
    expect(within(overview).getByText("You are owed")).toBeInTheDocument();
    expect(within(overview).getByText("+120,00 €")).toBeInTheDocument();
    expect(within(overview).getByText("You owe")).toBeInTheDocument();
    expect(within(overview).getByText("-45,00 €")).toBeInTheDocument();

    expect(await screen.findByRole("link", { name: /Mallorca 2027.*You are owed.*\+120,00 €/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Flat.*You owe.*-45,00 €/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Berlin.*Settled/ })).toBeInTheDocument();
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
