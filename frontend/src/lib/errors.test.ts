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
    ["GROUP_NOT_OPEN", "This group is not open."],
    ["GROUP_NOT_CLOSED", "This group is not closed for settlement."],
    ["GROUP_ARCHIVED", "This group is archived and read-only."],
    ["BALANCES_NOT_ZERO", "All balances must be settled to zero first."],
    ["LAST_ADMIN", "Promote another admin before leaving or removing the last admin."],
    ["NOT_AUTHORIZED", "Only the recorder, payer, or an admin can change this expense."],
    ["EXPENSE_NOT_FOUND", "This expense does not exist."],
    ["EXPENSE_NOT_ACTIVE", "Only an active expense can be changed."],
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
