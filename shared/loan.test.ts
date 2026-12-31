import { addMonths } from "./dates.ts";
import { days360, payOff } from "./loan.ts";
import { parseRate } from "./money.ts";
import { amountOn, priceOn } from "./plans.ts";

const monthly = (amount: number, count: number) =>
  Array.from({ length: count }, (_, i) => ({
    ...{ date: `${addMonths("2027-02", i)}-01`, amount, plan_id: null },
  }));

describe("paying off a loan", () => {
  it("counts every month as 30 days", () => {
    expect(days360("2027-01-31", "2027-02-28")).toBe(30);
    expect(days360("2027-02-28", "2027-03-31")).toBe(30);
    expect(days360("2027-01-15", "2028-01-15")).toBe(360);
    expect(days360("2027-02-01", "2027-01-01")).toBe(0);
  });

  it("is over after twelve instalments of the known annuity", () => {
    // 10,000 at 6 % over a year: 860.66 a month, 327.97 of interest.
    const rows = payOff({ debt: 1_000_000, since: "2027-01-01" }, 6000, monthly(86_067, 24));
    expect(rows).toHaveLength(12);
    expect(rows[0]).toMatchObject({ interest: 5000, principal: 81_067, debt: 918_933 });
    expect(rows.at(-1)?.debt).toBe(0);
    expect(rows.at(-1)?.amount).toBeLessThanOrEqual(86_067);
    expect(rows.reduce((s, r) => s + r.interest, 0)).toBeCloseTo(32_797, -1);
    expect(rows.reduce((s, r) => s + r.principal, 0)).toBe(1_000_000);
  });

  it("works without interest, and shows a debt that grows", () => {
    const free = payOff({ debt: 30_000, since: "2027-01-01" }, 0, monthly(10_000, 9));
    expect(free.map((r) => r.debt)).toEqual([20_000, 10_000, 0]);
    const small = payOff({ debt: 1_000_000, since: "2027-01-01" }, 6000, monthly(1000, 2));
    expect(small[1]?.debt).toBeGreaterThan(small[0]?.debt ?? 0);
  });

  it("reads an interest with up to three digits behind the mark", () => {
    expect(["3,875", "4.9 %", "0", "12"].map(parseRate)).toEqual([3875, 4900, 0, 12_000]);
    expect(["", "x", "3,8755", "101"].map(parseRate)).toEqual([null, null, null, null]);
  });
});

describe("the amount of a planned payment", () => {
  it("follows new amounts and a different last one", () => {
    const plan = {
      ...({ start: "2027-01-10", end: "2027-06-30", unit: "month", every: 1 } as const),
      ...{ amount: -1000, last_amount: -5000, prices: [{ from: "2027-03-10", amount: -1200 }] },
    };
    expect(priceOn(plan, "2027-03-09")).toBe(-1000);
    expect(amountOn(plan, "2027-03-10")).toBe(-1200);
    expect(amountOn(plan, "2027-06-10")).toBe(-5000);
  });
});
