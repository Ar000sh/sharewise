import { ApiError } from "@/lib/api";

const MESSAGES: Record<string, string> = {
  UNAUTHENTICATED: "You are not signed in. Please sign in.",
  NOT_A_MEMBER: "You are not a member of this group.",
  GROUP_NOT_FOUND: "This group does not exist.",
  INVITATION_NOT_FOUND: "This invitation is no longer valid.",
  ALREADY_MEMBER: "You are already a member of this group.",
  INVITATION_EXPIRED: "This invitation has expired. Ask for a new one.",
  ACCOUNT_NOT_FOUND: "No account found. The person must have signed in to ShareWise once.",
  ALREADY_INVITED: "This person already has an open invitation.",
  NOT_AN_ADMIN: "Only an admin can do this.",
  MEMBER_NOT_FOUND: "This person is not a member of this group.",
  ALREADY_ADMIN: "This member is already an admin.",
  NOTIFICATION_NOT_FOUND: "This entry no longer exists.",
  AMOUNT_NOT_POSITIVE: "Amounts and percentages must be greater than zero.",
  PAYER_NOT_IN_GROUP: "The payer is not a member of this group.",
  PARTICIPANT_NOT_IN_GROUP: "A participant is not a member of this group.",
  NO_PARTICIPANTS: "Select at least one participant.",
  RECORDER_NOT_PARTICIPANT: "The person recording an expense must be one of its participants.",
  GROUP_NOT_OPEN: "This group is not open.",
  GROUP_NOT_CLOSED: "This group is not closed for settlement.",
  GROUP_ARCHIVED: "This group is archived and read-only.",
  BALANCES_NOT_ZERO: "All balances must be settled to zero first.",
  LAST_ADMIN: "Promote another admin before leaving or removing the last admin.",
  NOT_AUTHORIZED: "Only the recorder, payer, or an admin can change this expense.",
  EXPENSE_NOT_FOUND: "This expense does not exist.",
  EXPENSE_NOT_ACTIVE: "Only an active expense can be changed.",
  SHARES_NOT_TOTAL: "The amounts must add up to the total.",
  PERCENTAGES_NOT_100: "The percentages must add up to 100 %.",
  PAYMENT_EXCEEDS_OPEN_DEBT: "You can only pay up to what you owe.",
  SETTLEMENT_PAYMENT_NOT_FOUND: "This settlement payment does not exist.",
  PAYMENT_NOT_PENDING: "This settlement payment was already answered.",
  NOT_THE_CREDITOR: "Only the person who is owed can do this.",
  BACKEND_UNREACHABLE: "The server is not reachable right now. Please try again later.",
  NETWORK_ERROR: "Could not reach the server. Check your connection and try again.",
};

/**
 * A readable message for an error: a plain text (a validation message of a form) as it is, else the known problem
 * code, then the server's detail.
 */
export function messageFor(error: unknown): string {
  if (typeof error === "string") return error;
  if (!(error instanceof ApiError)) return "Something went wrong.";
  return MESSAGES[error.code] ?? error.detail ?? "Something went wrong.";
}
