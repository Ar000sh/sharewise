import { amountToCents, centsToAmount } from "@/lib/money";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, api } from "@/lib/api";
import { ExpenseForm } from "@/components/ExpenseForm";
import { ExpenseList } from "@/components/ExpenseList";

vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), api: vi.fn() }));

const apiMock = vi.mocked(api);
afterEach(() => vi.resetAllMocks());

const members = [
  { userId: "u1", displayName: "Alice", role: "ADMIN" as const },
  { userId: "u2", displayName: "Bob", role: "MEMBER" as const },
  { userId: "u3", displayName: "Carol", role: "MEMBER" as const },
];

function renderForm(onRecorded = vi.fn()) {
  render(<ExpenseForm groupId="g1" members={members} currentUserId="u2" onRecorded={onRecorded} />);
  return onRecorded;
}

async function fill(title: string, amount: string) {
  await userEvent.type(screen.getByLabelText(/what was it for/i), title);
  await userEvent.type(screen.getByLabelText("Amount (EUR)"), amount);
}

async function choose(mode: "Equally" | "Exact amounts" | "Percentages") {
  await userEvent.click(screen.getByRole("radio", { name: mode }));
}

async function type(label: string, value: string) {
  await userEvent.type(screen.getByLabelText(label), value);
}

function postedBody() {
  const [, init] = apiMock.mock.calls[0];
  return JSON.parse(String(init?.body));
}

describe("ExpenseForm", () => {
  it("formDefaultsPayerAndParticipantsToTheCurrentUserOnly", () => {
    renderForm();

    expect(screen.getByLabelText(/paid by/i)).toHaveValue("u2");
    expect(screen.getByRole("checkbox", { name: "Bob" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Alice" })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Carol" })).not.toBeChecked();
  });

  it("selectEveryoneTicksAllMembers", async () => {
    // given
    renderForm();

    // when
    await userEvent.click(screen.getByRole("button", { name: "Select everyone" }));

    // then
    for (const name of ["Alice", "Bob", "Carol"]) {
      expect(screen.getByRole("checkbox", { name })).toBeChecked();
    }
  });

  it("aMemberWhoJoinsWhileTheFormIsOpenIsNotInTheSplit", async () => {
    // given Bob ticked everybody and typed an expense
    const { rerender } = render(<ExpenseForm groupId="g1" members={members} currentUserId="u2" onRecorded={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: "Select everyone" }));
    await fill("Hotel", "900");

    // when Dave accepts an invitation and the group page hands the form the new member list
    const dave = { userId: "u4", displayName: "Dave", role: "MEMBER" as const };
    rerender(<ExpenseForm groupId="g1" members={[...members, dave]} currentUserId="u2" onRecorded={vi.fn()} />);

    // then Dave is listed but not ticked, the split is still over the three, and what Bob typed is still there
    expect(screen.getByRole("checkbox", { name: "Dave" })).not.toBeChecked();
    const rows = within(screen.getByRole("list", { name: /shares/i })).getAllByRole("listitem");
    expect(rows.map((r) => r.textContent)).toEqual(["Alice300,00 €", "Bob300,00 €", "Carol300,00 €"]);
    expect(screen.getByLabelText(/what was it for/i)).toHaveValue("Hotel");
  });

  it("theRecorderCannotUntickThemselvesButOthersCanBeUnticked", async () => {
    // given Bob (u2) is signed in and ticked everybody
    renderForm();
    await userEvent.click(screen.getByRole("button", { name: "Select everyone" }));

    // when everybody else is unticked and Bob tries to untick himself
    await userEvent.click(screen.getByRole("checkbox", { name: "Alice" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Carol" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Bob" }));

    // then Bob stays ticked and disabled, the others are unticked, and Bob alone is in the preview
    expect(screen.getByRole("checkbox", { name: "Bob" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Bob" })).toBeDisabled();
    expect(screen.getByRole("checkbox", { name: "Alice" })).not.toBeChecked();
    await fill("Taxi", "10");
    const rows = within(screen.getByRole("list", { name: /shares/i })).getAllByRole("listitem");
    expect(rows.map((r) => r.textContent)).toEqual(["Bob10,00 €"]);
  });

  it.each([
    ["19.99", 1999],
    ["19,99", 1999],
    ["0,10", 10],
  ])("convertsEuroInputToCentsWithoutFloatErrors (%s)", async (typed, cents) => {
    apiMock.mockResolvedValue({});
    renderForm();

    await fill("Lunch", typed);
    await userEvent.click(screen.getByRole("button", { name: /save expense/i }));

    expect(postedBody()).toMatchObject({ totalAmount: centsToAmount(cents), splitStrategy: "EQUAL" });
  });

  it("aSecondClickWhileTheExpenseIsBeingSentDoesNotRecordItTwice", async () => {
    // given a request that is still in flight
    let finish: (value: unknown) => void = () => {};
    apiMock.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    renderForm();
    await fill("Groceries", "12");
    const button = screen.getByRole("button", { name: /save expense/i });

    // when the button is clicked twice
    await userEvent.click(button);
    await userEvent.click(button);

    // then only one request went out and the button is disabled meanwhile
    expect(apiMock).toHaveBeenCalledTimes(1);
    expect(button).toBeDisabled();
    finish({});
    await vi.waitFor(() => expect(button).toBeEnabled());
  });

  it("submitPostsExpenseAndRefreshesList", async () => {
    apiMock.mockResolvedValue({});
    const onRecorded = renderForm();

    await fill("Hotel", "900");
    await userEvent.click(screen.getByRole("checkbox", { name: "Alice" }));
    await userEvent.click(screen.getByRole("button", { name: /save expense/i }));

    expect(apiMock.mock.calls[0][0]).toBe("/groups/g1/expenses");
    expect(postedBody()).toMatchObject({
      title: "Hotel",
      totalAmount: "900.00",
      paidBy: "u2",
      splitStrategy: "EQUAL",
      date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    });
    // toEqual, not toMatchObject: an EQUAL entry must carry no value at all
    expect(postedBody().participants).toEqual([{ participantId: "u1" }, { participantId: "u2" }]);
    expect(onRecorded).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText(/what was it for/i)).toHaveValue("");
  });

  it("showsSharePreviewPerParticipant", async () => {
    renderForm();
    await userEvent.click(screen.getByRole("button", { name: "Select everyone" }));

    await fill("Taxi", "10");

    const preview = screen.getByRole("list", { name: /shares/i });
    const rows = within(preview).getAllByRole("listitem");
    expect(rows.map((r) => r.textContent)).toEqual([
      "Alice3,34 €",
      "Bob3,33 €",
      "Carol3,33 €",
    ]);
  });

  it("serverErrorCodeShownAsMessage", async () => {
    apiMock.mockRejectedValue(new ApiError(422, "PAYER_NOT_IN_GROUP", "raw"));
    const onRecorded = renderForm();

    await fill("Taxi", "10");
    await userEvent.click(screen.getByRole("button", { name: /save expense/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent("The payer is not a member of this group.");
    expect(onRecorded).not.toHaveBeenCalled();
  });

  it("anExactSplitPostsTheTypedAmounts", async () => {
    // given Alice and Bob share a 10 euro expense
    apiMock.mockResolvedValue({});
    renderForm();
    await userEvent.click(screen.getByRole("checkbox", { name: "Alice" }));
    await fill("Dinner", "10");
    await choose("Exact amounts");

    // when they type 6 and 4
    await type("Amount for Alice", "6");
    await type("Amount for Bob", "4");

    // then nothing is left and the typed amounts are sent
    expect(screen.getByText("Remaining: 0,00 €")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /save expense/i }));
    const body = postedBody();
    expect(body.splitStrategy).toBe("EXACT");
    expect(body.participants).toEqual([
      { participantId: "u1", value: "6.00" },
      { participantId: "u2", value: "4.00" },
    ]);
  });

  it("aPercentageSplitPreviewsTheSharesAndPostsThePercentages", async () => {
    // given three members share 10 euro
    apiMock.mockResolvedValue({});
    renderForm();
    await userEvent.click(screen.getByRole("button", { name: "Select everyone" }));
    await fill("Dinner", "10");
    await choose("Percentages");

    // when they type 33,33 / 33,33 / 33,34
    await type("Percentage for Alice", "33,33");
    await type("Percentage for Bob", "33,33");
    await type("Percentage for Carol", "33,34");

    // then the shares are previewed, the sum is 100 % and the percentages are sent
    const rows = within(screen.getByRole("list", { name: /shares/i })).getAllByRole("listitem");
    expect(rows.map((r) => r.textContent)).toEqual(["Alice3,33 €", "Bob3,33 €", "Carol3,34 €"]);
    expect(screen.getByText("Sum: 100,00 %")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /save expense/i }));
    const body = postedBody();
    expect(body.splitStrategy).toBe("PERCENTAGE");
    expect(body.participants.map((p: { value: string }) => p.value)).toEqual(["33.33", "33.33", "33.34"]);
  });

  it("aPercentageSplitThatIsNot100PercentShowsNoEuroPreview", async () => {
    // given
    renderForm();
    await userEvent.click(screen.getByRole("checkbox", { name: "Alice" }));
    await fill("Dinner", "10");
    await choose("Percentages");

    // when
    await type("Percentage for Alice", "60");
    await type("Percentage for Bob", "30");

    // then
    expect(screen.getByText("Sum: 90,00 %")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: /shares/i })).not.toBeInTheDocument();
  });

  it("amountsThatDoNotAddUpShowAMessageAndSendNothing", async () => {
    // given exact amounts 6 and 3 for 10 euro
    renderForm();
    await userEvent.click(screen.getByRole("checkbox", { name: "Alice" }));
    await fill("Dinner", "10");
    await choose("Exact amounts");
    await type("Amount for Alice", "6");
    await type("Amount for Bob", "3");

    // when
    await userEvent.click(screen.getByRole("button", { name: /save expense/i }));

    // then
    expect(screen.getByRole("alert")).toHaveTextContent("The amounts must add up to 10,00 €.");
    expect(apiMock).not.toHaveBeenCalled();
  });

  it("percentagesThatDoNotAddUpShowAMessageAndSendNothing", async () => {
    // given
    renderForm();
    await userEvent.click(screen.getByRole("checkbox", { name: "Alice" }));
    await fill("Dinner", "10");
    await choose("Percentages");
    await type("Percentage for Alice", "60");
    await type("Percentage for Bob", "30");

    // when
    await userEvent.click(screen.getByRole("button", { name: /save expense/i }));

    // then
    expect(screen.getByRole("alert")).toHaveTextContent("The percentages must add up to 100 %.");
    expect(apiMock).not.toHaveBeenCalled();
  });

  it("aTypedValueThatIsNotANumberShowsAMessageAndSendsNothing", async () => {
    // given
    renderForm();
    await fill("Dinner", "10");
    await choose("Exact amounts");
    await type("Amount for Bob", "1.000,50");

    // when
    await userEvent.click(screen.getByRole("button", { name: /save expense/i }));

    // then
    expect(screen.getByRole("alert")).toHaveTextContent("Please enter a valid amount for Bob.");
    expect(apiMock).not.toHaveBeenCalled();
  });

  it("aMalformedPercentageShowsAMessageAndSendsNothing", async () => {
    // given Bob's percentage box holds three decimals (an empty box is stopped by the browser: required)
    renderForm();
    await fill("Dinner", "10");
    await choose("Percentages");
    await type("Percentage for Bob", "33,333");

    // when
    await userEvent.click(screen.getByRole("button", { name: /save expense/i }));

    // then
    expect(screen.getByRole("alert")).toHaveTextContent("Please enter a valid percentage for Bob.");
    expect(apiMock).not.toHaveBeenCalled();
  });

  it("anUntickedMemberNeitherCountsNorIsSent", async () => {
    // given Alice is ticked and both typed an amount
    apiMock.mockResolvedValue({});
    renderForm();
    await userEvent.click(screen.getByRole("checkbox", { name: "Alice" }));
    await fill("Dinner", "10");
    await choose("Exact amounts");
    await type("Amount for Alice", "4");
    await type("Amount for Bob", "10");
    expect(screen.getByText("Remaining: -4,00 €")).toBeInTheDocument();

    // when Alice is unticked
    await userEvent.click(screen.getByRole("checkbox", { name: "Alice" }));

    // then only Bob counts and only Bob is sent
    expect(screen.getByText("Remaining: 0,00 €")).toBeInTheDocument();
    expect(screen.queryByLabelText("Amount for Alice")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /save expense/i }));
    expect(postedBody().participants).toEqual([{ participantId: "u2", value: "10.00" }]);
  });

  it("switchingTheModeClearsTheTypedValues", async () => {
    // given
    renderForm();
    await choose("Exact amounts");
    await type("Amount for Bob", "6");

    // when
    await choose("Percentages");

    // then
    expect(screen.getByLabelText("Percentage for Bob")).toHaveValue("");
    await choose("Exact amounts");
    expect(screen.getByLabelText("Amount for Bob")).toHaveValue("");
  });

  it.each([
    ["SHARES_NOT_TOTAL", "The amounts must add up to the total."],
    ["PERCENTAGES_NOT_100", "The percentages must add up to 100 %."],
  ])("theSplitSumErrorCode%sIsShownAsMessage", async (code, message) => {
    apiMock.mockRejectedValue(new ApiError(422, code, "raw"));
    renderForm();

    await fill("Taxi", "10");
    await userEvent.click(screen.getByRole("button", { name: /save expense/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(message);
  });

  it("rejectsInvalidAmountWithoutCallingTheServer", async () => {
    renderForm();

    await fill("Taxi", "1.000,50");
    await userEvent.click(screen.getByRole("button", { name: /save expense/i }));

    expect(screen.getByRole("alert")).toHaveTextContent(/valid amount/i);
    expect(apiMock).not.toHaveBeenCalled();
  });
});

describe("ExpenseForm correcting an expense", () => {
  const dinner = {
    id: "e2",
    title: "Dinner",
    totalAmount: "180.00",
    date: "2027-07-19",
    paidBy: "u2",
    recordedBy: "u2",
    splitStrategy: "EQUAL" as const,
    status: "ACTIVE" as const,
    revisions: [],
    shares: [
      { participantId: "u2", owedShare: "90.00" },
      { participantId: "u3", owedShare: "90.00" },
    ],
  };

  it("startsWithTheExpenseAndSendsTheCorrectionWithItsReason", async () => {
    apiMock.mockResolvedValue({});
    const onRecorded = vi.fn();
    // when Alice (an admin, not the recorder) corrects Bob's dinner
    render(<ExpenseForm groupId="g1" members={members} currentUserId="u1" correcting={dinner} onRecorded={onRecorded} />);
    expect(screen.getByLabelText("Amount (EUR)")).toHaveValue("180.00");
    expect(screen.getByRole("checkbox", { name: "Bob" })).toBeDisabled();
    expect(screen.getByRole("checkbox", { name: "Carol" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Alice" })).not.toBeChecked();
    await userEvent.clear(screen.getByLabelText("Amount (EUR)"));
    await userEvent.type(screen.getByLabelText("Amount (EUR)"), "200");
    await userEvent.type(screen.getByLabelText(/why is it corrected/i), "Forgot the tip");
    await userEvent.click(screen.getByRole("button", { name: "Save correction" }));

    // then the whole new version goes to the expense with PUT (R7)
    const [path, init] = apiMock.mock.calls[0];
    expect(path).toBe("/groups/g1/expenses/e2");
    expect(init?.method).toBe("PUT");
    expect(JSON.parse(String(init?.body))).toEqual({
      title: "Dinner",
      totalAmount: "200.00",
      date: "2027-07-19",
      paidBy: "u2",
      participants: [{ participantId: "u2" }, { participantId: "u3" }],
      splitStrategy: "EQUAL",
      reason: "Forgot the tip",
    });
    expect(onRecorded).toHaveBeenCalled();
  });
});

describe("ExpenseList", () => {
  /** An expense split equally between Alice, Bob and Carol; the server's shares give the remainder cent to Alice. */
  function expense(id: string, title: string, totalAmount: string, date: string, paidBy: string) {
    const third = amountToCents(totalAmount) / 3;
    const base = Math.floor(third);
    const first = amountToCents(totalAmount) - 2 * base;
    return {
      id,
      title,
      totalAmount,
      date,
      paidBy,
      recordedBy: paidBy,
      splitStrategy: "EQUAL" as const,
      status: "ACTIVE" as "ACTIVE" | "CORRECTED" | "REMOVED",
      revisions: [] as {
        correctedBy: string;
        correctedAt: string;
        reason: string | null;
        previous: { title: string; totalAmount: string; date: string; paidBy: string; splitStrategy: "EQUAL"; shares: never[] };
      }[],
      shares: [
        { participantId: "u1", owedShare: centsToAmount(first) },
        { participantId: "u2", owedShare: centsToAmount(base) },
        { participantId: "u3", owedShare: centsToAmount(base) },
      ],
    };
  }

  it("groupsTheExpensesByDayNewestFirstAsTheServerSendsThem", () => {
    // when Bob looks at three expenses on two days
    render(
      <ExpenseList
        members={members}
        currentUserId="u2"
        expenses={[
          expense("e3", "Taxi", "10.00", "2027-07-19", "u1"),
          expense("e2", "Dinner", "180.00", "2027-07-19", "u2"),
          expense("e1", "Hotel", "900.00", "2027-07-17", "u1"),
        ]}
      />,
    );

    // then each day is a section with its expenses
    const monday = screen.getByRole("region", { name: "Monday 19 Jul" });
    expect(within(monday).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      expect.stringContaining("Taxi"),
      expect.stringContaining("Dinner"),
    ]);
    expect(within(screen.getByRole("region", { name: "Saturday 17 Jul" })).getByRole("listitem")).toHaveTextContent("Hotel");
  });

  it("saysWhoPaidHowItIsSplitAndWhatItMeansForTheViewer", () => {
    // when Bob looks at a dinner he paid and a taxi Alice paid
    render(
      <ExpenseList
        members={members}
        currentUserId="u2"
        expenses={[expense("e2", "Dinner", "180.00", "2027-07-19", "u2"), expense("e3", "Taxi", "10.00", "2027-07-19", "u1")]}
      />,
    );

    // then the amounts and his part are the server's, with a sign
    const [dinner, taxi] = screen.getAllByRole("listitem");
    expect(dinner).toHaveTextContent("You paid · equally between 3");
    expect(dinner).toHaveTextContent("180,00 €");
    expect(dinner).toHaveTextContent("your part +120,00 €");
    expect(taxi).toHaveTextContent("Alice paid · equally between 3");
    expect(taxi).toHaveTextContent("your part -3,33 €");
  });

  it("namesTheSplitStrategyTheExpenseWasRecordedWith", () => {
    // when Bob looks at one expense of each strategy
    const taxi = expense("e1", "Taxi", "10.00", "2027-07-19", "u1");
    render(
      <ExpenseList
        members={members}
        currentUserId="u2"
        expenses={[taxi, { ...taxi, id: "e2", splitStrategy: "EXACT" }, { ...taxi, id: "e3", splitStrategy: "PERCENTAGE" }]}
      />,
    );

    // then each row says how it was split, not "equally" for all
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      expect.stringContaining("Alice paid · equally between 3"),
      expect.stringContaining("Alice paid · exact amounts between 3"),
      expect.stringContaining("Alice paid · by percentages between 3"),
    ]);
  });

  it("namesAPayerWhoLeftAsLeft", () => {
    // when Bob looks at a taxi that David paid before he left the group
    render(
      <ExpenseList
        members={members}
        formerMembers={[{ userId: "u4", displayName: "David", role: "MEMBER" }]}
        currentUserId="u2"
        expenses={[expense("e4", "Taxi", "30.00", "2027-07-19", "u4")]}
      />,
    );

    // then (R13)
    expect(screen.getByRole("listitem")).toHaveTextContent("David (left) paid");
  });

  it("aCorrectedExpenseShowsABadgeAndItsHistory", async () => {
    // given a dinner that Alice corrected from 180 to 200 euros
    const dinner = {
      ...expense("e2", "Dinner", "200.00", "2027-07-19", "u2"),
      status: "CORRECTED" as const,
      revisions: [
        {
          correctedBy: "u1",
          correctedAt: "2027-07-20T10:00:00Z",
          reason: "Forgot the tip",
          previous: { title: "Dinner", totalAmount: "180.00", date: "2027-07-19", paidBy: "u2", splitStrategy: "EQUAL" as const, shares: [] },
        },
      ],
    };
    render(<ExpenseList members={members} currentUserId="u2" expenses={[dinner]} />);

    // when Bob opens the history
    expect(screen.getByRole("listitem")).toHaveTextContent("Corrected");
    await userEvent.click(screen.getByRole("button", { name: "History of Dinner" }));

    // then he reads who changed what and why (R7)
    const dialog = screen.getByRole("dialog", { name: "History of Dinner" });
    expect(dialog).toHaveTextContent("Alice corrected it on Tuesday 20 Jul");
    expect(dialog).toHaveTextContent("Forgot the tip");
    expect(dialog).toHaveTextContent("Before: Dinner, 180,00 €, paid by Bob");
  });

  it("aRemovedExpenseStaysInTheListButNoLongerCounts", () => {
    render(
      <ExpenseList
        members={members}
        currentUserId="u2"
        expenses={[{ ...expense("e2", "Dinner", "180.00", "2027-07-19", "u2"), status: "REMOVED" as const }]}
        change={{ groupId: "g1", isAdmin: true, onChanged: vi.fn() }}
      />,
    );

    // then (R8): no part for Bob and nothing left to change
    const row = screen.getByRole("listitem");
    expect(row).toHaveTextContent("Removed");
    expect(row).toHaveTextContent("no longer counts");
    expect(row).not.toHaveTextContent("your part");
    expect(screen.queryByRole("link", { name: "Correct Dinner" })).not.toBeInTheDocument();
  });

  it("onlyTheRecorderThePayerOrAnAdminMayChangeAnExpense", () => {
    // when Carol (no admin) looks at a dinner Bob paid and a taxi she paid herself
    render(
      <ExpenseList
        members={members}
        currentUserId="u3"
        expenses={[expense("e2", "Dinner", "180.00", "2027-07-19", "u2"), expense("e3", "Taxi", "10.00", "2027-07-19", "u3")]}
        change={{ groupId: "g1", isAdmin: false, onChanged: vi.fn() }}
      />,
    );

    // then only her own expense can be corrected or removed (R6)
    expect(screen.queryByRole("link", { name: "Correct Dinner" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Correct Taxi" })).toHaveAttribute("href", "/groups/g1/expenses/e3/correct");
    expect(screen.getByRole("button", { name: "Remove Taxi" })).toBeInTheDocument();
  });

  it("anExpenseOfAFormerMemberCannotBeChanged", () => {
    render(
      <ExpenseList
        members={members}
        formerMembers={[{ userId: "u4", displayName: "David", role: "MEMBER" }]}
        currentUserId="u1"
        expenses={[expense("e4", "Taxi", "30.00", "2027-07-19", "u4")]}
        change={{ groupId: "g1", isAdmin: true, onChanged: vi.fn() }}
      />,
    );

    expect(screen.queryByRole("link", { name: "Correct Taxi" })).not.toBeInTheDocument();
  });

  it("removingAnExpenseAsksFirstThenSendsTheDelete", async () => {
    apiMock.mockResolvedValue(undefined);
    const onChanged = vi.fn();
    render(
      <ExpenseList
        members={members}
        currentUserId="u2"
        expenses={[expense("e2", "Dinner", "180.00", "2027-07-19", "u2")]}
        change={{ groupId: "g1", isAdmin: false, onChanged }}
      />,
    );

    // when Bob removes his dinner and confirms
    await userEvent.click(screen.getByRole("button", { name: "Remove Dinner" }));
    expect(apiMock).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Remove expense" }));

    // then
    expect(apiMock).toHaveBeenCalledWith("/groups/g1/expenses/e2", { method: "DELETE" });
    expect(onChanged).toHaveBeenCalled();
  });

  it("aRefusedRemovalShowsTheMessageInTheDialog", async () => {
    apiMock.mockRejectedValue(new ApiError(409, "FORMER_MEMBER_INVOLVED", "x"));
    render(
      <ExpenseList
        members={members}
        currentUserId="u2"
        expenses={[expense("e2", "Dinner", "180.00", "2027-07-19", "u2")]}
        change={{ groupId: "g1", isAdmin: false, onChanged: vi.fn() }}
      />,
    );

    await userEvent.click(screen.getByRole("button", { name: "Remove Dinner" }));
    await userEvent.click(screen.getByRole("button", { name: "Remove expense" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Somebody in this expense has left the group");
  });

  it("showsEmptyState", () => {
    render(<ExpenseList members={members} currentUserId="u2" expenses={[]} />);

    expect(screen.getByText(/no expenses yet/i)).toBeInTheDocument();
  });

  it("offersProgressiveSearchAndFilteringWhenMoreThanFiveExpensesExist", async () => {
    const list = [
      expense("e1", "Hotel", "200.00", "2027-07-19", "u1"),
      expense("e2", "Dinner", "60.00", "2027-07-19", "u2"),
      expense("e3", "Taxi", "15.00", "2027-07-18", "u3"),
      expense("e4", "Museum", "24.00", "2027-07-18", "u1"),
      expense("e5", "Coffee", "9.00", "2027-07-17", "u2"),
      expense("e6", "Ferry", "90.00", "2027-07-16", "u1"),
    ];
    render(<ExpenseList members={members} currentUserId="u2" expenses={list} />);

    const toggle = screen.getByRole("button", { name: "Search & filter" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(toggle);

    await userEvent.type(screen.getByPlaceholderText(/title or payer/i), "Ferry");
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(screen.getByRole("listitem")).toHaveTextContent("Ferry");
  });
});
