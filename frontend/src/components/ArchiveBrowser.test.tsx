import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { renderWithQueryClient } from "@/lib/renderWithQueryClient";
import { api } from "@/lib/api";
import { ArchiveBrowser } from "./ArchiveBrowser";
import type { Archive } from "@/lib/archiveReport";

vi.mock("@/lib/api", () => ({ api: vi.fn() }));

const makeArchive = (version: number): Archive => ({ version, closedBy: "a", closedAt: "2026-11-23T12:00:00Z", snapshot: {
  schemaVersion: 1, groupId: "g", name: `Trip snapshot ${version}`, currency: "EUR", members: [{ userId: "a", displayName: "Alice", role: "ADMIN" }],
  finances: { expenses: [], payments: [], balances: [{ userId: "a", netBalance: "0.00" }] },
} });

it("opens the latest snapshot, switches to historical versions and offers export to viewers", async () => {
  vi.mocked(api).mockImplementation(async path => makeArchive(Number(path.split("/").at(-1))));
  const user = userEvent.setup(); renderWithQueryClient(<ArchiveBrowser groupId="g" archives={[makeArchive(1), makeArchive(2)]} />);
  expect(api).not.toHaveBeenCalled();
  expect(screen.queryByRole("button", { name: "Download PDF" })).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "View archive" }));
  expect(await screen.findByText("Trip snapshot 2 · Archive 2")).toBeInTheDocument();
  await user.selectOptions(screen.getByLabelText("Archive version"), "1");
  expect(await screen.findByText("Trip snapshot 1 · Archive 1")).toBeInTheDocument();
  expect(api).toHaveBeenCalledTimes(2);
  expect(screen.getByRole("button", { name: "Download PDF" })).toBeEnabled();
  await user.click(screen.getByRole("button", { name: "Payments" }));
  expect(screen.getByText("No archive payments yet.")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Members and balances" }));
  expect(screen.getByText("0,00 €")).toBeInTheDocument();
});
