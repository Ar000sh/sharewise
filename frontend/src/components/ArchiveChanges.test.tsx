import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { ArchiveChanges } from "./ArchiveChanges";
import type { Archive } from "@/lib/archiveChanges";

it("filters edited logical expenses and exposes before/after and retained revisions", async () => {
  const original = { id: "e1", title: "Dinner", totalAmount: "40.00", paidBy: "a", recordedBy: "a", date: "2026-11-20", status: "ACTIVE", createdAt: "2026-11-20T10:00:00Z", correctedFrom: null, reversalId: null, shares: [] };
  const before: Archive = { version: 1, closedBy: "a", closedAt: "2026-11-20T12:00:00Z", snapshot: { schemaVersion: 1, groupId: "g", name: "Trip", currency: "EUR", members: [], finances: { expenses: [original], payments: [], balances: [] } } };
  const after: Archive = structuredClone(before); after.version = 2;
  after.snapshot.finances.expenses = [{ ...original, status: "CORRECTED" }, { ...original, id: "e2", correctedFrom: "e1", totalAmount: "44.00" }, { ...original, id: "other", title: "Taxi" }];
  const user = userEvent.setup(); render(<ArchiveChanges archive={after} baseline={before} />);
  await user.selectOptions(screen.getByLabelText("Status"), "Edited");
  expect(screen.getByText("Before: 40,00 €")).toBeInTheDocument();
  expect(screen.getByText("After: 44,00 €")).toBeInTheDocument();
  expect(screen.queryByText("Taxi")).not.toBeInTheDocument();
  await user.click(screen.getByText("Revision history (2)"));
  expect(screen.getByText(/Revision 2: Dinner/)).toBeVisible();
});
