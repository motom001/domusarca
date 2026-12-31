/** Paying off a loan: how each payment splits into interest and repayment, to the cent. */
import { dayOfMonth, lengthOfMonth, monthOf } from "./dates.ts";

export interface LoanPayment {
  readonly date: string;
  /** What is paid, more than zero. */
  readonly amount: number;
  readonly plan_id: string | null;
}

export interface LoanRow extends LoanPayment {
  readonly interest: number;
  /** What the debt goes down by; less than zero when the payment does not even cover the interest. */
  readonly principal: number;
  /** Still owed afterwards. */
  readonly debt: number;
}

export interface Loan {
  /** Thousandths of a percent per year: 3.875 % is 3875. */
  readonly interest: number;
  /** Still owed today, with the interest up to the last payment. */
  readonly debt: number;
  /** Interest that is not on the account yet, up to `day`, when the account would hold `balance`. */
  readonly missing: {
    readonly amount: number;
    readonly day: string;
    readonly balance: number;
  } | null;
  readonly rows: readonly LoanRow[];
  /** Interest still to come. */
  readonly interest_left: number;
  /** Day of the last payment when nothing is owed afterwards. */
  readonly paid_off: string | null;
  /** Still owed after the last planned payment; 0 when it is paid off. */
  readonly open: number;
}

/** Days the way banks count them for loans: every month has 30, so equal months cost equal interest. */
export function days360(from: string, to: string): number {
  const day = (d: string) => {
    const n = dayOfMonth(d);
    return n === lengthOfMonth(monthOf(d)) ? 30 : n;
  };
  const count = (d: string) =>
    Number(d.slice(0, 4)) * 360 + Number(d.slice(5, 7)) * 30 + Math.min(30, day(d));
  return Math.max(0, count(to) - count(from));
}

/** Not rounded; only what is charged is. */
export const interestOf = (debt: number, thousandths: number, from: string, to: string) =>
  debt > 0 ? (debt * thousandths * days360(from, to)) / (100_000 * 360) : 0;

/**
 * Goes through the payments in their order until nothing is owed. Interest is charged with each payment;
 * `pending` is what grew before `since` and was not charged yet.
 */
export function payOff(
  start: { readonly debt: number; readonly since: string; readonly pending?: number },
  thousandths: number,
  payments: readonly LoanPayment[],
): LoanRow[] {
  let { debt, since } = start;
  let pending = start.pending ?? 0;
  const rows: LoanRow[] = [];
  for (const p of payments) {
    if (debt <= 0) break;
    const interest = Math.round(pending + interestOf(debt, thousandths, since, p.date));
    pending = 0;
    if (p.date > since) since = p.date;
    const amount = Math.min(p.amount, debt + interest);
    debt += interest - amount;
    rows.push({ ...p, amount, interest, principal: amount - interest, debt });
  }
  return rows;
}
