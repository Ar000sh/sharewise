import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, api } from "@/lib/api";
import { Inbox } from "@/components/Inbox";
import { renderWithQueryClient } from "@/lib/renderWithQueryClient";
import { lastChangedKey } from "@/lib/useGroupChange";
import { INBOX_POLL_MS } from "@/lib/useInbox";

vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), api: vi.fn() }));
const apiMock = vi.mocked(api);
const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const invitation = {
  invitationId: "i1",
  group: { id: "g1", name: "Mallorca 2027" },
  invitedBy: "u1",
  expiresAt: "2027-06-08T10:00:00Z",
};
const entry = {
  id: "n1",
  type: "MEMBER_JOINED",
  occurredAt: "2027-06-02T09:30:00Z",
  readAt: null,
  actorId: "u2",
  group: { id: "g1", name: "Mallorca 2027" },
  reference: "u2",
  expenseTitle: null,
  change: null,
  reason: null,
};
const alice = { userId: "u1", displayName: "Alice Tester", username: "alice" };
const bob = { userId: "u2", displayName: "Bob Tester", username: "bob" };
const carol = { userId: "u3", displayName: "Carol Tester", username: "carol" };

const payment = {
  id: "p1",
  groupId: "g1",
  fromDebtor: "u3",
  toCreditor: "u1",
  amount: "360.00",
  status: "PENDING",
  note: "Cash at the airport",
  createdAt: "2027-06-02T09:00:00Z",
  resolvedAt: null,
};

type Inbox = {
  invitations: unknown[] | null;
  notifications: { unreadCount: number; items: unknown[] } | null;
  payments: unknown[] | null;
};
let inbox: Inbox;
/** Answers a request for names; a test replaces it to answer late, with a failure or with nobody. */
let names: () => Promise<unknown>;

/** Answers `/inbox` with the current `inbox`, `/users` with `names` and everything else with `others`. */
function backend(others: (path: string) => unknown = () => undefined) {
  apiMock.mockImplementation(async (path: string) => {
    if (path === "/inbox") return structuredClone(inbox);
    if (path.startsWith("/users?")) return names();
    return others(path);
  });
}

/** Renders the inbox page and waits until it and the names have loaded, the set-up of most tests. */
async function renderOpened() {
  const view = renderWithQueryClient(<Inbox />);
  await screen.findByRole("heading", { name: "Inbox" });
  await waitFor(() => expect(screen.queryByText("Loading…")).not.toBeInTheDocument());
  return view;
}

beforeEach(() => {
  push.mockReset();
  names = async () => [alice, bob, carol];
  inbox = { invitations: [invitation], notifications: { unreadCount: 1, items: [entry] }, payments: [] };
});
afterEach(() => {
  vi.resetAllMocks();
  vi.useRealTimers();
});

describe("Inbox", () => {
  it("showsAPaymentWaitingForMyAnswerBeforeTheEntries", async () => {
    // given
    inbox = { ...inbox, invitations: [], payments: [payment] };
    backend();

    // when
    await renderOpened();

    // then the sentence, the note and a link to the group come first, then the entry
    const items = screen.getAllByRole("listitem");
    expect(items[0]).toHaveTextContent("Carol Tester marked 360,00 € as paid to you");
    expect(items[0]).toHaveTextContent("Cash at the airport");
    expect(within(items[0]).getByRole("link", { name: "Open group" })).toHaveAttribute("href", "/groups/g1");
    expect(items[1]).toHaveTextContent("Bob Tester joined Mallorca 2027");
  });

  it("confirmingAPaymentPostsToConfirmAndAsksAgain", async () => {
    // given
    inbox = { ...inbox, payments: [payment] };
    backend((path) => {
      if (path === "/settlement-payments/p1/confirm") inbox = { ...inbox, payments: [] };
    });
    await renderOpened();

    // when
    await userEvent.click(screen.getByRole("button", { name: "Confirm payment from Carol Tester" }));

    // then
    expect(apiMock).toHaveBeenCalledWith("/settlement-payments/p1/confirm", { method: "POST" });
    await waitFor(() => expect(screen.queryByText(/marked 360,00/)).not.toBeInTheDocument());
  });

  it("rejectingAPaymentNeedsAReasonAndSendsItAsTheNote", async () => {
    // given
    inbox = { ...inbox, payments: [payment] };
    backend((path) => {
      if (path === "/settlement-payments/p1/reject") inbox = { ...inbox, payments: [] };
    });
    await renderOpened();
    await userEvent.click(screen.getByRole("button", { name: "Reject payment from Carol Tester" }));

    // when she has not typed a reason, nothing can be sent
    const send = screen.getByRole("button", { name: "Send rejection" });
    expect(send).toBeDisabled();
    await userEvent.type(screen.getByLabelText("Reason"), "Not received");
    await userEvent.click(send);

    // then the reason goes out as the note
    const [, init] = apiMock.mock.calls.find(([path]) => path === "/settlement-payments/p1/reject")!;
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({ note: "Not received" });
    await waitFor(() => expect(screen.queryByText(/marked 360,00/)).not.toBeInTheDocument());
  });

  it("noRejectionIsSentWhileTheReasonIsEmpty", async () => {
    // given
    inbox = { ...inbox, payments: [payment] };
    backend();
    await renderOpened();
    await userEvent.click(screen.getByRole("button", { name: "Reject payment from Carol Tester" }));

    // when the empty form is submitted
    await userEvent.type(screen.getByLabelText("Reason"), "   {Enter}");

    // then
    expect(apiMock.mock.calls.filter(([path]) => String(path).includes("/reject"))).toHaveLength(0);
  });

  it("a404AfterConfirmCountsAsDoneAndShowsNoError", async () => {
    // given the payment was answered in another tab
    inbox = { ...inbox, payments: [payment] };
    backend((path) => {
      if (path === "/settlement-payments/p1/confirm") {
        inbox = { ...inbox, payments: [] };
        throw new ApiError(404, "PAYMENT_NOT_FOUND");
      }
    });
    await renderOpened();

    // when
    await userEvent.click(screen.getByRole("button", { name: "Confirm payment from Carol Tester" }));

    // then
    await waitFor(() => expect(screen.queryByText(/marked 360,00/)).not.toBeInTheDocument());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("aPaymentThatIsNoLongerPendingCountsAsDoneAndShowsNoError", async () => {
    // given a second tab answered the payment first
    inbox = { ...inbox, payments: [payment] };
    backend((path) => {
      if (path === "/settlement-payments/p1/confirm") {
        inbox = { ...inbox, payments: [] };
        throw new ApiError(409, "PAYMENT_NOT_PENDING");
      }
    });
    await renderOpened();

    // when
    await userEvent.click(screen.getByRole("button", { name: "Confirm payment from Carol Tester" }));

    // then
    await waitFor(() => expect(screen.queryByText(/marked 360,00/)).not.toBeInTheDocument());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("answeringAPaymentMarksItsGroupChangedSoOpenTabsLookAgain", async () => {
    // given
    inbox = { ...inbox, payments: [payment] };
    backend();
    const { client } = await renderOpened();

    // when
    await userEvent.click(screen.getByRole("button", { name: "Confirm payment from Carol Tester" }));

    // then the payment's group has a change time
    await waitFor(() => expect(client.getQueryData(lastChangedKey("g1"))).toEqual(expect.any(Number)));
  });

  it("failedAnswerMarksNothing", async () => {
    // given the server refuses the confirm
    inbox = { ...inbox, payments: [payment] };
    backend((path) => {
      if (path === "/settlement-payments/p1/confirm") throw new ApiError(403, "NOT_THE_CREDITOR");
    });
    const { client } = await renderOpened();

    // when
    await userEvent.click(screen.getByRole("button", { name: "Confirm payment from Carol Tester" }));

    // then
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(client.getQueryData(lastChangedKey("g1"))).toBeUndefined();
  });

  it("describesTheThreeSettlementEntries", async () => {
    // given
    const item = (id: string, type: string) => ({ ...entry, id, type });
    inbox = {
      invitations: [],
      payments: [],
      notifications: {
        unreadCount: 3,
        items: [item("n1", "PAYMENT_CONFIRMED"), item("n2", "PAYMENT_REJECTED"), item("n3", "DEBT_WAIVED")],
      },
    };
    backend();

    // when
    await renderOpened();

    // then
    expect(screen.getByText("Bob Tester confirmed your payment in Mallorca 2027")).toBeInTheDocument();
    expect(screen.getByText("Bob Tester rejected your payment in Mallorca 2027")).toBeInTheDocument();
    expect(screen.getByText("Bob Tester waived part of your debt in Mallorca 2027")).toBeInTheDocument();
  });

  it("describesAnExpenseEntryWithWhoRecordedItAndWhere", async () => {
    // given
    inbox = {
      invitations: [],
      payments: [],
      notifications: { unreadCount: 1, items: [{ ...entry, id: "n1", type: "EXPENSE_RECORDED" }] },
    };
    backend();

    // when
    await renderOpened();

    // then
    expect(screen.getByText("Bob Tester recorded an expense in Mallorca 2027")).toBeInTheDocument();
  });

  it("showsWhatLoadedWhenThePaymentsCouldNotBeLoaded", async () => {
    inbox = { ...inbox, payments: null };
    backend();

    await renderOpened();

    expect(screen.getByText("Payments could not be loaded.")).toBeInTheDocument();
    expect(screen.getByText("Alice Tester invited you to Mallorca 2027")).toBeInTheDocument();
  });

  it("listsInvitationsBeforeEntriesWithAcceptAndDecline", async () => {
    backend();

    await renderOpened();

    const items = screen.getAllByRole("listitem");
    expect(items[0]).toHaveTextContent("Alice Tester invited you to Mallorca 2027");
    expect(within(items[0]).getByRole("button", { name: /accept/i })).toBeInTheDocument();
    expect(within(items[0]).getByRole("button", { name: /decline/i })).toBeInTheDocument();
    expect(items[1]).toHaveTextContent("Bob Tester joined Mallorca 2027");
  });

  it("saysWhenAnInvitationIsToBecomeAnAdminAndWhenSomebodyMadeYouOne", async () => {
    inbox = {
      invitations: [{ ...invitation, role: "ADMIN" }],
      notifications: { unreadCount: 1, items: [{ ...entry, id: "n3", type: "MEMBER_PROMOTED" }] },
      payments: [],
    };
    backend();

    await renderOpened();

    const items = screen.getAllByRole("listitem");
    expect(items[0]).toHaveTextContent("Alice Tester invited you to Mallorca 2027 as an admin");
    expect(items[1]).toHaveTextContent("Bob Tester made you an admin of Mallorca 2027");
  });

  it("saysWhoRemovedYouFromAGroup", async () => {
    // given
    inbox = {
      invitations: [],
      notifications: { unreadCount: 1, items: [{ ...entry, id: "n4", type: "MEMBER_REMOVED" }] },
      payments: [],
    };
    backend();

    // when
    await renderOpened();

    // then
    expect(screen.getByRole("listitem")).toHaveTextContent("Bob Tester removed you from Mallorca 2027");
  });

  it("saysWhoClosedAGroupAndThatAnAutomaticArchiveMeansEverybodyIsSettled", async () => {
    // given
    inbox = {
      invitations: [],
      notifications: {
        unreadCount: 2,
        items: [
          { ...entry, id: "n5", type: "GROUP_CLOSED" },
          { ...entry, id: "n6", type: "GROUP_ARCHIVED", actorId: null },
        ],
      },
      payments: [],
    };
    backend();

    // when
    await renderOpened();

    // then
    const items = screen.getAllByRole("listitem");
    expect(items[0]).toHaveTextContent("Bob Tester locked the expenses of Mallorca 2027");
    expect(items[1]).toHaveTextContent("Mallorca 2027 was archived: everybody is settled");
  });

  it("anEntryWithoutAnActorReadsSomeone", async () => {
    inbox = {
      invitations: [],
      notifications: {
        unreadCount: 1,
        items: [{ ...entry, id: "n2", type: "INVITATION_DECLINED", actorId: null }],
      },
      payments: [],
    };
    backend();

    await renderOpened();

    expect(screen.getByText("Someone declined your invitation to Mallorca 2027")).toBeInTheDocument();
  });

  it("acceptingPostsThenGoesToTheGroupAndDisablesTheButtonWhileRunning", async () => {
    let finish: (value: unknown) => void = () => {};
    backend((path) => (path === "/invitations/i1/accept" ? new Promise((resolve) => (finish = resolve)) : undefined));

    await renderOpened();
    await userEvent.click(screen.getByRole("button", { name: /accept/i }));

    expect(screen.getByRole("button", { name: /accept/i })).toBeDisabled();
    finish({ id: "g1", name: "Mallorca 2027", status: "OPEN", memberCount: 2 });
    await waitFor(() => expect(push).toHaveBeenCalledWith("/groups/g1"));
    expect(apiMock).toHaveBeenCalledWith("/invitations/i1/accept", { method: "POST" });
  });

  it("a404AfterAcceptCountsAsDoneAndShowsNoError", async () => {
    backend((path) => {
      if (path === "/invitations/i1/accept") {
        inbox = { ...inbox, invitations: [] };
        throw new ApiError(404, "INVITATION_NOT_FOUND");
      }
    });

    await renderOpened();
    await userEvent.click(screen.getByRole("button", { name: /accept/i }));

    await waitFor(() => expect(screen.queryByText(/invited you to/)).not.toBeInTheDocument());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  it("showsTheMessageWhenAcceptingFailsForAnotherReason", async () => {
    backend((path) => {
      if (path === "/invitations/i1/accept") throw new ApiError(410, "INVITATION_EXPIRED");
    });

    await renderOpened();
    await userEvent.click(screen.getByRole("button", { name: /accept/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/has expired/i);
    expect(push).not.toHaveBeenCalled();
  });

  it("decliningRemovesTheInvitation", async () => {
    backend((path) => {
      if (path === "/invitations/i1/decline") inbox = { ...inbox, invitations: [] };
    });

    await renderOpened();
    await userEvent.click(screen.getByRole("button", { name: /decline/i }));

    await waitFor(() => expect(screen.queryByText(/invited you to/)).not.toBeInTheDocument());
    expect(apiMock).toHaveBeenCalledWith("/invitations/i1/decline", { method: "POST" });
  });

  it("openingTheInboxReadsEveryEntryButKeepsTheNewBadgeForThisVisit", async () => {
    // given one unread entry
    backend((path) => {
      if (path === "/notifications/read-all") {
        inbox = { ...inbox, notifications: { unreadCount: 0, items: [{ ...entry, readAt: "2027-06-02T10:00:00Z" }] } };
      }
    });

    // when the page opens
    await renderOpened();

    // then everything is read without a click, and the entry still says "New" on this visit
    await waitFor(() => expect(apiMock).toHaveBeenCalledWith("/notifications/read-all", { method: "POST" }));
    expect(screen.getByText("New")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /mark all as read/i })).not.toBeInTheDocument();
  });

  it("openingAnInboxWithNothingUnreadSendsNothing", async () => {
    inbox = { ...inbox, notifications: { unreadCount: 0, items: [{ ...entry, readAt: "2027-06-02T10:00:00Z" }] } };
    backend();

    await renderOpened();

    expect(apiMock).not.toHaveBeenCalledWith("/notifications/read-all", { method: "POST" });
    expect(screen.queryByText("New")).not.toBeInTheDocument();
  });

  it("showsWhatLoadedWhenTheInvitationsCouldNotBeLoaded", async () => {
    inbox = { invitations: null, notifications: { unreadCount: 1, items: [entry] }, payments: [] };
    backend();

    await renderOpened();

    expect(screen.getByText(/invitations could not be loaded/i)).toBeInTheDocument();
    expect(screen.getByText("Bob Tester joined Mallorca 2027")).toBeInTheDocument();
  });

  it("showsWhatLoadedWhenTheEntriesCouldNotBeLoaded", async () => {
    inbox = { invitations: [invitation], notifications: null, payments: [] };
    backend();

    await renderOpened();

    expect(screen.getByText(/entries could not be loaded/i)).toBeInTheDocument();
    expect(screen.getByText("Alice Tester invited you to Mallorca 2027")).toBeInTheDocument();
  });

  it("rendersNamesAsTextNotHtml", async () => {
    const evil = "<img src=x onerror=alert(1)>";
    inbox = {
      invitations: [{ ...invitation, group: { id: "g9", name: evil } }],
      notifications: { unreadCount: 1, items: [entry] },
      payments: [],
    };
    names = async () => [alice, { ...bob, displayName: evil }];
    backend();

    const { container } = await renderOpened();

    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText(`Alice Tester invited you to ${evil}`)).toBeInTheDocument();
    expect(screen.getByText(`${evil} joined Mallorca 2027`)).toBeInTheDocument();
  });

  it("asksAgainEveryThirtySeconds", async () => {
    // given (asking again when the window gets focus is TanStack Query's default, design 2026-11-11)
    vi.useFakeTimers({ shouldAdvanceTime: true });
    // nothing unread, so opening the page sends no read-all and its reload (counted below)
    inbox = { invitations: [], notifications: { unreadCount: 0, items: [] }, payments: [] };
    backend();
    renderWithQueryClient(<Inbox />);
    await vi.waitFor(() => expect(apiMock).toHaveBeenCalledTimes(1));

    // when
    await act(() => vi.advanceTimersByTimeAsync(INBOX_POLL_MS));

    // then
    expect(apiMock).toHaveBeenCalledTimes(2);
  });

  it("showsMemberRemovedWithoutGroupLinkAndLinksActiveGroupEntries", async () => {
    inbox = {
      invitations: [],
      payments: [],
      notifications: {
        unreadCount: 2,
        items: [
          { ...entry, id: "n1", type: "EXPENSE_RECORDED" },
          { ...entry, id: "n2", type: "MEMBER_REMOVED", group: { id: "g2", name: "Old Trip" } },
        ],
      },
    };
    backend();

    await renderOpened();

    expect(screen.getByText("Bob Tester removed you from Old Trip")).toBeInTheDocument();
    const links = screen.getAllByRole("link", { name: "Open group" });
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute("href", "/groups/g1");
  });

  it.each([
    ["MEMBER_LEFT", {}, "You left Mallorca 2027"],
    ["EXPENSE_REJECTED", { expenseTitle: "Dinner", change: "RECORD", reason: "GROUP_NOT_OPEN" }, '"Dinner" was not recorded in Mallorca 2027: This group is closed for settlement or archived, so this is not possible right now.'],
    ["EXPENSE_REJECTED", { expenseTitle: "Dinner", change: "CORRECT", reason: "CHECK_TIMED_OUT" }, '"Dinner" was not corrected in Mallorca 2027: It could not be checked in time. Please try again.'],
    ["EXPENSE_REJECTED", { expenseTitle: "Dinner", change: "REMOVE", reason: "SOMETHING_NEW" }, '"Dinner" was not removed in Mallorca 2027: Please try again.'],
    ["EXPENSE_REJECTED", { change: "RECORD", reason: "CHECK_TIMED_OUT" }, "An expense was not recorded in Mallorca 2027: It could not be checked in time. Please try again."],
    ["PAYMENT_NOT_RECORDED", { change: "PAYMENT", reason: "NOT_A_MEMBER" }, "Your payment in Mallorca 2027 was not recorded: You are not a member of this group."],
    ["PAYMENT_NOT_RECORDED", { change: "WAIVER", reason: "CHECK_TIMED_OUT" }, "Your waiver in Mallorca 2027 was not recorded: It could not be checked in time. Please try again."],
    ["MEMBERSHIP_CHANGE_REFUSED", { change: "LEAVE", reason: "BALANCE_NOT_ZERO" }, "You could not leave Mallorca 2027: The balance must be 0 first. Settle up, then try again."],
    ["MEMBERSHIP_CHANGE_REFUSED", { change: "REMOVE", reason: "TRY_AGAIN" }, "You could not remove the member from Mallorca 2027: Something else in the group is still being checked. Please try again later."],
    ["MEMBERSHIP_CHANGE_REFUSED", { change: "ARCHIVE", reason: "BALANCE_NOT_ZERO" }, "You could not archive Mallorca 2027: The balance must be 0 first. Settle up, then try again."],
  ])("tellsMeAboutMyOwnAction %s %o", async (type, details, sentence) => {
    // given an entry about something I did myself, so it names nobody
    inbox = {
      invitations: [],
      payments: [],
      notifications: { unreadCount: 1, items: [{ ...entry, type, actorId: null, ...details }] },
    };
    backend();

    // when
    await renderOpened();

    // then
    expect(screen.getByText(sentence)).toBeInTheDocument();
  });

  it("aGroupILeftHasNoOpenGroupLink", async () => {
    inbox = {
      invitations: [],
      payments: [],
      notifications: { unreadCount: 1, items: [{ ...entry, type: "MEMBER_LEFT", actorId: null }] },
    };
    backend();

    await renderOpened();

    expect(screen.queryByRole("link", { name: "Open group" })).not.toBeInTheDocument();
  });

  it("anUnknownNameReadsSomeone", async () => {
    // given account knows nobody with this id
    names = async () => [];
    backend();

    await renderOpened();

    expect(screen.getByText("Someone joined Mallorca 2027")).toBeInTheDocument();
  });

  it("whileNamesLoadTheEntriesWaitAndTheInboxDoesNotSayEmpty", async () => {
    // given
    let answer: (people: unknown) => void = () => {};
    names = () => new Promise((resolve) => (answer = resolve));
    inbox = { ...inbox, invitations: [] };
    backend();

    // when the inbox has loaded and the names have not
    renderWithQueryClient(<Inbox />);
    await screen.findByRole("heading", { name: "Inbox" });

    // then
    expect(screen.getByText("Loading…")).toBeInTheDocument();
    expect(screen.queryByText(/Someone/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Inbox is empty/)).not.toBeInTheDocument();

    // when they arrive
    answer([bob]);

    // then
    expect(await screen.findByText("Bob Tester joined Mallorca 2027")).toBeInTheDocument();
  });

  it("aNewEntryDoesNotHideTheList", async () => {
    // given Bob's entry is shown
    backend();
    const { client } = await renderOpened();

    // when an entry about somebody new arrives and their name takes its time
    names = () => new Promise(() => {});
    inbox = {
      ...inbox,
      notifications: { unreadCount: 1, items: [{ ...entry, id: "n9", type: "GROUP_CLOSED", actorId: "u9" }, entry] },
    };
    await act(() => client.invalidateQueries({ queryKey: ["inbox"] }));

    // then
    expect(await screen.findByText("Someone locked the expenses of Mallorca 2027")).toBeInTheDocument();
    expect(screen.getByText("Bob Tester joined Mallorca 2027")).toBeInTheDocument();
  });

  it("anArchiveWhoseNameFailedStillSaysSomeoneArchivedIt", async () => {
    // given
    names = () => Promise.reject(new ApiError(502, "BACKEND_UNREACHABLE"));
    inbox = { ...inbox, notifications: { unreadCount: 1, items: [{ ...entry, type: "GROUP_ARCHIVED" }] } };
    backend();

    await renderOpened();

    expect(screen.getByText("Someone archived Mallorca 2027")).toBeInTheDocument();
  });
});
