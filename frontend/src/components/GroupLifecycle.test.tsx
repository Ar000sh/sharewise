import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, api } from "@/lib/api";
import { GroupLifecycle } from "@/components/GroupLifecycle";

vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), api: vi.fn() }));
const apiMock = vi.mocked(api);
afterEach(() => vi.resetAllMocks());

describe("GroupLifecycle", () => {
  it("showsNothingToAMemberOfAnOpenGroup", () => {
    const { container } = render(
      <GroupLifecycle groupId="g1" status="OPEN" archived={false} lifecycleRevision={0} isAdmin={false} onChanged={vi.fn()} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("anAdminLocksExpensesOnlyAfterConfirming", async () => {
    apiMock.mockResolvedValue({});
    const onChanged = vi.fn();
    render(
      <GroupLifecycle groupId="g1" status="OPEN" archived={false} lifecycleRevision={0} isAdmin onChanged={onChanged} />,
    );

    await userEvent.click(screen.getByRole("button", { name: "Lock expenses" }));
    expect(apiMock).not.toHaveBeenCalled();
    const dialog = screen.getByRole("dialog", { name: "Lock expenses?" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Lock expenses" }));

    expect(apiMock).toHaveBeenCalledWith("/groups/g1/lock", { method: "POST" });
    expect(onChanged).toHaveBeenCalledOnce();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("closesPeriodWithReadinessChecklistAndOptionalArchiveCheckbox", async () => {
    apiMock.mockImplementation(async (path: string) => {
      if (path === "/groups/g1/closure-readiness") {
        return { revision: 2, canClose: true, pendingPayments: 0, processingPending: false, blockers: [] };
      }
      if (path === "/groups/g1/close") return {};
      throw new Error(`unexpected ${path}`);
    });
    const onChanged = vi.fn();
    render(
      <GroupLifecycle groupId="g1" status="CLOSED_FOR_SETTLEMENT" archived={false} lifecycleRevision={2} isAdmin onChanged={onChanged} />,
    );

    await userEvent.click(screen.getByRole("button", { name: "Close period" }));
    const dialog = screen.getByRole("dialog", { name: "Close financial period?" });
    await within(dialog).findByText(/All balances are 0,00 €/i);
    await userEvent.click(within(dialog).getByRole("checkbox", { name: /also move group to archived/i }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Close period" }));

    expect(apiMock).toHaveBeenCalledWith("/groups/g1/close", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ expectedRevision: 2, alsoArchive: true }),
    });
    expect(onChanged).toHaveBeenCalledOnce();
  });

  it("reopensClosedPeriodOnlyWithNonBlankAuditReason", async () => {
    apiMock.mockResolvedValue({});
    const onChanged = vi.fn();
    render(
      <GroupLifecycle groupId="g1" status="CLOSED" archived={false} lifecycleRevision={3} isAdmin onChanged={onChanged} />,
    );

    await userEvent.click(screen.getByRole("button", { name: "Reopen period" }));
    const dialog = screen.getByRole("dialog", { name: "Reopen closed period?" });
    expect(within(dialog).getByRole("button", { name: "Reopen period" })).toBeDisabled();
    await userEvent.type(within(dialog).getByLabelText("Reason for reopening"), "Missed taxi");
    await userEvent.click(within(dialog).getByRole("button", { name: "Reopen period" }));

    expect(apiMock).toHaveBeenCalledWith("/groups/g1/reopen", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ expectedRevision: 3, reason: "Missed taxi" }),
    });
    expect(onChanged).toHaveBeenCalledOnce();
  });

  it("allowsArchivingOpenGroupWithBalanceWarningAndUnarchivingAnytime", async () => {
    apiMock.mockResolvedValue({});
    const onChanged = vi.fn();
    const { rerender } = render(
      <GroupLifecycle groupId="g1" status="OPEN" archived={false} lifecycleRevision={0} isAdmin hasOpenBalances onChanged={onChanged} />,
    );

    await userEvent.click(screen.getByRole("button", { name: "Archive group" }));
    const dialog = screen.getByRole("dialog", { name: "Move group to Archived?" });
    expect(within(dialog).getByText(/still owe money/i)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Archive group" }));
    expect(apiMock).toHaveBeenCalledWith("/groups/g1/archive", { method: "POST" });

    rerender(<GroupLifecycle groupId="g1" status="OPEN" archived lifecycleRevision={0} isAdmin onChanged={onChanged} />);
    expect(screen.getByRole("status")).toHaveTextContent("Archived.");
    await userEvent.click(screen.getByRole("button", { name: "Unarchive group" }));
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Unarchive group" }));
    expect(apiMock).toHaveBeenCalledWith("/groups/g1/unarchive", { method: "POST" });
  });

  it("showsRefusalErrorInsideDialog", async () => {
    apiMock.mockRejectedValue(new ApiError(409, "LIFECYCLE_CONFLICT"));
    const onChanged = vi.fn();
    render(
      <GroupLifecycle groupId="g1" status="CLOSED" archived={false} lifecycleRevision={1} isAdmin onChanged={onChanged} />,
    );

    await userEvent.click(screen.getByRole("button", { name: "Reopen period" }));
    await userEvent.type(screen.getByLabelText("Reason for reopening"), "Fix");
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Reopen period" }));

    expect(await within(screen.getByRole("dialog")).findByRole("alert")).toHaveTextContent(/lifecycle changed/i);
    expect(onChanged).not.toHaveBeenCalled();
  });
});
