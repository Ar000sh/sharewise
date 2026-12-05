import { describe, expect, it } from "vitest";
import {
  amountInput,
  amountToCents,
  centsToAmount,
  equalShares,
  eurosToCents,
  formatEuro,
  formatPercent,
  formatSignedEuro,
  percentageShares,
  percentToHundredths,
  yourPartCents,
} from "@/lib/money";

describe("equalShares", () => {
  it("remainderGoesToTheFirst", () => {
    expect(equalShares(1000, 3)).toEqual([334, 333, 333]);
  });

  it("remainderGoesToThePayerFirstWhenTheyTakePart", () => {
    expect(equalShares(1000, 3, 2)).toEqual([333, 333, 334]);
    expect(equalShares(1001, 3, 2)).toEqual([334, 333, 334]);
  });
});

describe("percentToHundredths", () => {
  it.each([
    ["33,33", 3333],
    ["33.33", 3333],
    ["12.5", 1250],
    ["50", 5000],
  ])("parses %s as %i hundredths", (input, hundredths) => {
    expect(percentToHundredths(input)).toBe(hundredths);
  });

  it.each(["33.333", "", "abc", "0", "-5", "1.000", ",", "."])("rejects %j", (input) => {
    expect(percentToHundredths(input)).toBeNull();
  });
});

describe("formatPercent", () => {
  it("formatsHundredthsWithCommaAndTwoDecimals", () => {
    expect(formatPercent(3333)).toBe("33,33 %");
    expect(formatPercent(8000)).toBe("80,00 %");
  });
});

describe("percentageShares", () => {
  // Twin of PercentageSplitTest (backend); change both together
  it.each([
    [1000, [3333, 3333, 3334], [333, 333, 334]],
    [1000, [3334, 3333, 3333], [334, 333, 333]],
    [20000, [5000, 3000, 2000], [10000, 6000, 4000]],
    [1000, [1250, 8750], [125, 875]],
    [50, [9900, 100], [50, 0]],
    [10000, [3333, 3333, 3334], [3333, 3333, 3334]],
  ])("leftoverCentsGoToTheLargestDroppedFraction %#", (total, hundredths, expected) => {
    expect(percentageShares(total, hundredths)).toEqual(expected);
  });
});

describe("eurosToCents", () => {
  it.each([
    ["19,99", 1999],
    ["19.99", 1999],
    ["0,10", 10],
    ["0.1", 10],
    ["5", 500],
    ["5,5", 550],
    [" 12,00 ", 1200],
    ["1000", 100000],
  ])("parses %s as %i cents", (input, cents) => {
    expect(eurosToCents(input)).toBe(cents);
  });

  it.each(["", "abc", "1.000,50", "1,000.50", "-5", "0", "1,234", "12.345", "1e3", "5,"])(
    "rejects %j",
    (input) => {
      expect(eurosToCents(input)).toBeNull();
    },
  );
});

describe("formatEuro", () => {
  it("formatsCentsWithComma", () => {
    expect(formatEuro(1999)).toBe("19,99 €");
    expect(formatEuro(10)).toBe("0,10 €");
  });

  it("formatsNegativeAndThousands", () => {
    expect(formatEuro(-27000)).toBe("-270,00 €");
    expect(formatEuro(123456)).toBe("1.234,56 €");
  });

  it("formatsZero", () => {
    expect(formatEuro(0)).toBe("0,00 €");
  });
});

describe("formatSignedEuro", () => {
  it("marksWhatIsOwedWithAPlusAndWhatIsOwingWithAMinus", () => {
    expect(formatSignedEuro(54000)).toBe("+540,00 €");
    expect(formatSignedEuro(-18000)).toBe("-180,00 €");
    expect(formatSignedEuro(0)).toBe("0,00 €");
  });
});

describe("yourPartCents", () => {
  // 10,00 € split between three: the server gave the remainder cent to the first participant (R4).
  const taxi = {
    totalAmount: "10.00",
    paidBy: "alice",
    shares: [
      { participantId: "alice", owedShare: "3.34" },
      { participantId: "bob", owedShare: "3.33" },
      { participantId: "carol", owedShare: "3.33" },
    ],
  };

  it("aPayerWhoIsAlsoAParticipantGetsWhatTheyPaidMinusTheirOwnShare", () => {
    expect(yourPartCents(taxi, "alice")).toBe(666);
  });

  it("aParticipantWhoDidNotPayOwesExactlyTheShareTheServerBooked", () => {
    expect(yourPartCents(taxi, "bob")).toBe(-333);
  });

  it("aPayerWhoIsNotAParticipantGetsTheWholeAmount", () => {
    expect(yourPartCents({ ...taxi, paidBy: "dave" }, "dave")).toBe(1000);
  });

  it("someoneOutsideTheExpenseHasNoPart", () => {
    expect(yourPartCents(taxi, "dave")).toBe(0);
  });
});

describe("API amounts", () => {
  it.each([
    ["900.00", 90000],
    ["-90.00", -9000],
    ["0.00", 0],
    ["0.07", 7],
    ["-0.07", -7],
    ["1234.56", 123456],
  ])("amountToCents(%s) is %i and back", (amount, cents) => {
    expect(amountToCents(amount)).toBe(cents);
    expect(centsToAmount(cents)).toBe(amount === "-0.00" ? "0.00" : amount);
  });

  it.each(["900", "900.0", "900,00", "1e3", "", "abc"])("amountToCents rejects %j", (amount) => {
    expect(() => amountToCents(amount)).toThrow();
  });
});

describe("amountInput", () => {
  it.each([
    ["19,99", "19,99"],
    ["19.99", "19.99"],
    ["0,10", "0,10"],
    ["12a,5b", "12,5"],
    ["abc", ""],
    ["-5", "5"],
    ["1 000", "1000"],
    ["1.2.3", "1.23"],
    ["1,2.3", "1,23"],
  ])("keeps %j as %j", (typed, kept) => {
    expect(amountInput(typed)).toBe(kept);
  });
});
