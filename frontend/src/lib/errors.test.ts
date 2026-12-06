import { describe, expect, it } from "vitest";
import { ApiError } from "@/lib/api";
import { messageFor } from "@/lib/errors";

describe("messageFor", () => {
  it("mapsKnownCodesToReadableMessages", () => {
    const err = new ApiError(422, "PAYER_NOT_IN_GROUP", "raw detail");
    expect(messageFor(err)).toBe("The payer is not a member of this group.");
  });

  it.each([
    ["PAYMENT_EXCEEDS_OPEN_DEBT", "You can only pay up to what you owe."],
    ["SETTLEMENT_PAYMENT_NOT_FOUND", "This settlement payment does not exist."],
    ["PAYMENT_NOT_PENDING", "This settlement payment was already answered."],
    ["NOT_THE_CREDITOR", "Only the person who is owed can do this."],
    ["ACCOUNT_NOT_FOUND", "No account found. The person must have signed in to ShareWise once."],
    ["ALREADY_INVITED", "This person already has an open invitation."],
    ["ALREADY_MEMBER", "You are already a member of this group."],
    ["NOT_AN_ADMIN", "Only an admin can do this."],
    ["MEMBER_NOT_FOUND", "This person is not a member of this group."],
    ["ALREADY_ADMIN", "This member is already an admin."],
    ["NOT_A_MEMBER", "You are not a member of this group."],
    ["NOTIFICATION_NOT_FOUND", "This entry no longer exists."],
    ["INVITATION_NOT_FOUND", "This invitation is no longer valid."],
    ["INVITATION_EXPIRED", "This invitation has expired. Ask for a new one."],
    ["RECORDER_NOT_PARTICIPANT", "The person recording an expense must be one of its participants."],
    ["BALANCE_NOT_ZERO", "The balance must be 0 first. Settle up, then try again."],
    ["LAST_ADMIN", "You are the last admin. Make another member an admin before you leave."],
    ["CANNOT_REMOVE_YOURSELF", "You cannot remove yourself. Use Leave group instead."],
    ["GROUP_NOT_OPEN", "This group is closed for settlement or archived, so this is not possible right now."],
    ["GROUP_NOT_CLOSED", "The group is not closed for settlement."],
    ["GROUP_ARCHIVED", "This group is archived and can no longer change."],
    ["BALANCES_NOT_ZERO", "Every member's balance must be 0,00 € before closing the period."],
    ["GROUP_HAS_FINANCIAL_HISTORY", "Groups with expenses or payments cannot be deleted. Leave or archive the group instead."],
    ["LIFECYCLE_CONFLICT", "The group lifecycle changed in the meantime. Review the current status and try again."],
    ["PAYMENTS_PENDING", "Answer all pending settlement payments before closing."],
    ["FINANCIAL_PROCESSING_PENDING", "Balances are still updating from a recent change. Wait a moment and try again."],
    ["ARCHIVE_NOT_FOUND", "This closing statement does not exist."],
    ["EXPENSE_NOT_FOUND", "This expense does not exist."],
    ["NOT_ALLOWED_TO_CHANGE_EXPENSE", "Only the person who recorded or paid this expense, or an admin, can change it."],
    ["EXPENSE_REMOVED", "This expense was removed and can no longer change."],
    ["FORMER_MEMBER_INVOLVED", "Somebody in this expense has left the group, so it can no longer change."],
  ])("hasAReadableMessageFor%s", (code, message) => {
    expect(messageFor(new ApiError(404, code, "raw detail"))).toBe(message);
  });

  it("fallsBackToServerDetailForUnknownCodes", () => {
    expect(messageFor(new ApiError(500, "SOMETHING_NEW", "Boom happened"))).toBe("Boom happened");
  });

  it("fallsBackToGenericMessageWithoutDetail", () => {
    expect(messageFor(new ApiError(500, "UNKNOWN"))).toBe("Something went wrong.");
  });

  it("showsAPlainTextMessageAsItIs", () => {
    expect(messageFor("Please enter a title.")).toBe("Please enter a title.");
  });

  it("handlesNonApiErrors", () => {
    expect(messageFor(new Error("x"))).toBe("Something went wrong.");
  });
});
