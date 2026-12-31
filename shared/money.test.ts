import { addDays, dayInMonth, isDay, occurrences, perMonth } from "./dates.ts";
import { parseMoney, splitAmount } from "./money.ts";

describe("reading amounts", () => {
  it.each([
    ["1.234,56", 123_456],
    ["1,234.56", 123_456],
    ["1.234", 123_400],
    ["12,5", 1250],
    ["12.50 €", 1250],
    ["-7", -700],
    ["−7,05", -705],
    ["7,05-", -705],
    ["+3", 300],
    [",99", 99],
    ["0,00", 0],
    ["10,000", 1_000_000],
    ["1.234.567,89", 123_456_789],
  ])("reads %s", (text, cents) => expect(parseMoney(text)).toBe(cents));
  it.each(["", "abc", "1,2,3x", "--5", "12,345,6 7a", "1,2345"])("does not guess at %j", (text) =>
    expect(parseMoney(text)).toBeNull(),
  );
});

describe("splitting an amount", () => {
  const percent = (share: number) => ({ mode: "percent", share }) as const;
  it("gives percentages and leaves the rest", () => {
    expect(splitAmount(-10_000, [percent(3000), percent(2000), { mode: "rest" }])).toEqual([
      -3000, -2000, -5000,
    ]);
  });
  it("loses no cent to rounding", () => {
    const thirds = splitAmount(-100, [percent(3333), percent(3333), percent(3334)]);
    expect(thirds).not.toBe("sum");
    expect((thirds as number[]).reduce((a, b) => a + b)).toBe(-100);
  });
  it("says what does not fit", () => {
    expect(splitAmount(-100, [])).toBe("empty");
    expect(splitAmount(-100, [{ mode: "amount", amount: -90 }])).toBe("sum");
    expect(splitAmount(-100, [percent(5000), percent(4000)])).toBe("sum");
    expect(splitAmount(-100, [{ mode: "amount", amount: -120 }, { mode: "rest" }])).toBe("sum");
    expect(splitAmount(-100, [{ mode: "rest" }, { mode: "rest" }])).toBe("rests");
  });
});

describe("days", () => {
  it("knows real days and shorter months", () => {
    expect(isDay("2028-02-29")).toBe(true);
    expect(isDay("2027-02-29")).toBe(false);
    expect(dayInMonth("2027-02", 31)).toBe("2027-02-28");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });
  it("keeps the 31st over short months, and quarters and weeks in step", () => {
    const monthly = { start: "2026-12-31", unit: "month", every: 1 } as const;
    expect(occurrences(monthly, "2027-01-15", "2027-04-01")).toEqual([
      "2027-01-31",
      "2027-02-28",
      "2027-03-31",
    ]);
    expect(occurrences({ ...monthly, every: 3 }, "2027-01-01", "2027-07-01")).toEqual([
      "2027-03-31",
      "2027-06-30",
    ]);
    const weekly = { start: "2027-01-04", unit: "week", every: 2, end: "2027-02-10" } as const;
    expect(occurrences(weekly, "2027-01-05", "2027-03-01")).toEqual(["2027-01-18", "2027-02-01"]);
    expect(perMonth(-1200, { unit: "year", every: 1 })).toBe(-100);
  });
});
