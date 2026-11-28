import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { render } from "@testing-library/react";
import { RemoveExpenseForm } from "./RemoveExpenseForm";

vi.mock("@/lib/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/api")>()),
  api: vi.fn(),
}));

const apiMock = vi.mocked(api);
const expense = {
  id: "e1",
  title: "Dinner",
  totalAmount: "40.00",
  date: "2027-06-01",
  paidBy: "u1",
  recordedBy: "u1",
  splitStrategy: "EQUAL" as const,
  status: "ACTIVE" as const,
  shares: [],
};

afterEach(() => vi.resetAllMocks());

describe("RemoveExpenseForm", () => {
  it("soft-removesWithAReason", async () => {
    apiMock.mockResolvedValue(expense);
    const onRemoved = vi.fn();
    render(
      <RemoveExpenseForm
        groupId="g1"
        expense={expense}
        onRemoved={onRemoved}
      />,
    );

    await userEvent.click(
      screen.getByRole("button", { name: "Remove expense" }),
    );
    await userEvent.type(
      screen.getByLabelText("Removal reason"),
      "Duplicate receipt",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Confirm removal" }),
    );

    expect(apiMock).toHaveBeenCalledWith("/groups/g1/expenses/e1/remove", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ reason: "Duplicate receipt" }),
    });
    expect(onRemoved).toHaveBeenCalledTimes(1);
  });

  it("keepsTheFormOpenWhenRemovalFails", async () => {
    apiMock.mockRejectedValue(new Error("failed"));
    render(
      <RemoveExpenseForm groupId="g1" expense={expense} onRemoved={vi.fn()} />,
    );

    await userEvent.click(
      screen.getByRole("button", { name: "Remove expense" }),
    );
    await userEvent.type(
      screen.getByLabelText("Removal reason"),
      "Wrong entry",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Confirm removal" }),
    );

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByLabelText("Removal reason")).toHaveValue("Wrong entry");
  });
});
