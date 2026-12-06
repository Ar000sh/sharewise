import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DeleteGroup } from "@/components/DeleteGroup";
import { ApiError, api } from "@/lib/api";
import { renderWithQueryClient } from "@/lib/renderWithQueryClient";

vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), api: vi.fn() }));
const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const apiMock = vi.mocked(api);
afterEach(() => vi.resetAllMocks());

describe("DeleteGroup", () => {
  it("disablesDeleteAndShowsReasonWhenGroupHasFinancialHistory", async () => {
    apiMock.mockResolvedValue({
      status: "OPEN",
      archived: false,
      archivedAt: null,
      revision: 0,
      archiveCount: 0,
      canDelete: false,
      deleteBlockedReason: "Groups with expenses or payments cannot be deleted. Leave or archive the group instead.",
      history: [],
    });

    renderWithQueryClient(<DeleteGroup groupId="g1" groupName="Trip" />);

    expect(await screen.findByText(/cannot be deleted/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete group" })).toBeDisabled();
  });

  it("deletesUnusedGroupAfterConfirmingAndNavigatesHome", async () => {
    apiMock.mockImplementation(async (_path: string, init?: RequestInit) => {
      if (init?.method === "DELETE") return undefined;
      return {
        status: "OPEN",
        archived: false,
        archivedAt: null,
        revision: 0,
        archiveCount: 0,
        canDelete: true,
        deleteBlockedReason: null,
        history: [],
      };
    });

    renderWithQueryClient(<DeleteGroup groupId="g1" groupName="Empty Trip" />);

    const trigger = await screen.findByRole("button", { name: "Delete group" });
    expect(trigger).toBeEnabled();
    await userEvent.click(trigger);

    const dialog = screen.getByRole("dialog", { name: "Delete Empty Trip?" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Delete group" }));

    expect(apiMock).toHaveBeenCalledWith("/groups/g1", { method: "DELETE" });
    expect(push).toHaveBeenCalledWith("/");
  });

  it("showsServerRefusalInsideDeleteDialog", async () => {
    apiMock.mockImplementation(async (_path: string, init?: RequestInit) => {
      if (init?.method === "DELETE") throw new ApiError(409, "GROUP_HAS_FINANCIAL_HISTORY");
      return {
        status: "OPEN",
        archived: false,
        archivedAt: null,
        revision: 0,
        archiveCount: 0,
        canDelete: true,
        deleteBlockedReason: null,
        history: [],
      };
    });

    renderWithQueryClient(<DeleteGroup groupId="g1" groupName="Trip" />);

    await userEvent.click(await screen.findByRole("button", { name: "Delete group" }));
    const dialog = screen.getByRole("dialog", { name: "Delete Trip?" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Delete group" }));

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(/cannot be deleted/i);
    expect(push).not.toHaveBeenCalled();
  });
});
