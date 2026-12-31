/** What a planned payment costs on a day: its amount may change, and the last one may differ. */
import { addDays, occurrences, type Rhythm } from "./dates.ts";

/** A new amount from a day on. */
export interface Price {
  readonly from: string;
  readonly amount: number;
}

export interface Priced extends Rhythm {
  /** From the start on. */
  readonly amount: number;
  /** Sorted by day. */
  readonly prices: readonly Price[];
  readonly last_amount: number | null;
}

/** The usual amount on a day. */
export const priceOn = (plan: Pick<Priced, "amount" | "prices">, day: string): number =>
  plan.prices.filter((p) => p.from <= day).at(-1)?.amount ?? plan.amount;

/** What is due on one of its days. */
export const amountOn = (plan: Priced, day: string): number =>
  plan.last_amount !== null && plan.end && occurrences(plan, addDays(day, 1), plan.end).length === 0
    ? plan.last_amount
    : priceOn(plan, day);
