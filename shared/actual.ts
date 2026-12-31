/** What the move from Actual says at its end; the page and the command line show the same. */
import type { AccountKind } from "./model.ts";

export interface ActualReport {
  readonly book: string;
  /** Name of the book in Actual. */
  readonly name: string;
  readonly added: {
    readonly accounts: number;
    readonly categories: number;
    readonly transactions: number;
    readonly plans: number;
    readonly pots: number;
  };
  /** Bookings that were here already, or were removed here. */
  readonly known: number;
  readonly from: string | null;
  readonly to: string | null;
  /** All bookings of each account together, in Actual and here. */
  readonly balances: readonly {
    readonly account_id: string;
    readonly name: string;
    readonly kind: AccountKind;
    readonly actual: number;
    readonly here: number;
  }[];
  /** What is not the same as in Actual, and why. */
  readonly hints: readonly {
    readonly what: "split-transfer" | "transfer-category" | "schedule-rough" | "schedule-left";
    readonly count: number;
    readonly names: readonly string[];
  }[];
}
