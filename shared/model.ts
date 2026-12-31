/** What a household book is made of. Server, page and the description of the API read the same words. */
import type { PartMode } from "./money.ts";
import type { Unit } from "./dates.ts";
import type { Price } from "./plans.ts";
import type { WayOption } from "./ways.ts";

export const ACCOUNT_KINDS = [
  "giro",
  "cash",
  "savings",
  "card",
  "wallet",
  "loan",
  "depot",
  "crypto",
  "other",
] as const;
export type AccountKind = (typeof ACCOUNT_KINDS)[number];
/** What goes up and down by itself: never counted as money that is free. */
export const VOLATILE: readonly AccountKind[] = ["depot", "crypto"];
/** Usually for everyday money; people may change it for each account. */
export const EVERYDAY: readonly AccountKind[] = ["giro", "cash", "card", "wallet"];

export const BOOK_KINDS = ["private", "business"] as const;
export const ROLES = ["owner", "editor", "viewer"] as const;
export type Role = (typeof ROLES)[number];

export interface Book {
  readonly id: string;
  readonly name: string;
  readonly kind: (typeof BOOK_KINDS)[number];
  readonly currency: string;
  readonly example: boolean;
  /** Where it was taken over from, such as "actual". */
  readonly source: string | null;
  /** The role of the person asking. */
  readonly role: Role;
}

export interface MoneyAccount {
  readonly id: string;
  readonly name: string;
  readonly kind: AccountKind;
  /** Counts as money for everyday life. */
  readonly everyday: boolean;
  /** How far the bank lets it go below zero; 0 for not at all. */
  readonly overdraft: number;
  readonly closed: boolean;
  /** For a loan: thousandths of a percent per year, 3.875 % is 3875. */
  readonly interest: number | null;
  /** Whose it is, in the words of the household; empty when nobody said. */
  readonly owner: string;
  /** For a payment service: the account it takes its money from. */
  readonly funded_by: string | null;
  readonly position: number;
  /** Worked out: booked and entered up to today. */
  readonly balance: number;
  /** Worked out: day of the newest booking; null without any. */
  readonly last: string | null;
}

export interface Group {
  readonly id: string;
  readonly name: string;
  readonly income: boolean;
  readonly position: number;
}

export interface Category {
  readonly id: string;
  readonly name: string;
  /** The same for a category and everything below it. */
  readonly group_id: string;
  /** The category it stands in; null when it stands in the group itself. */
  readonly parent_id: string | null;
  readonly pot_id: string | null;
  readonly hidden: boolean;
  readonly position: number;
}

export const POT_KINDS = ["month", "goal"] as const;

export interface Pot {
  readonly id: string;
  readonly name: string;
  /** `month`: for living, every month anew. `goal`: grows until it is reached. */
  readonly kind: (typeof POT_KINDS)[number];
  readonly monthly: number;
  /** What is left (or missing) goes into the next month. */
  readonly carry: boolean;
  readonly goal: number | null;
  readonly goal_date: string | null;
  readonly start: string;
  readonly opening: number;
  /** Where the money of a goal lies; null when it stays with the everyday money. */
  readonly account_id: string | null;
  readonly position: number;
}

export interface PotState extends Pot {
  readonly month: string;
  /** What this month puts in. */
  readonly planned: number;
  /** Brought over from the months before. */
  readonly brought: number;
  readonly spent: number;
  readonly left: number;
  readonly categories: readonly string[];
  /** For a goal: the month it is reached at this pace; null when never or without a goal. */
  readonly reached: string | null;
}

export const TRANSACTION_KINDS = ["normal", "transfer", "opening", "adjust"] as const;
/** `booked`: the bank says so. `entered`: typed in on the way, waits for the booking of the bank. */
export const STATES = ["booked", "entered"] as const;

export interface Part {
  readonly id: string;
  readonly category_id: string | null;
  readonly amount: number;
  readonly mode: PartMode;
  /** Hundredths of a percent. */
  readonly share: number | null;
  readonly note: string;
}

export interface Transaction {
  readonly id: string;
  readonly account_id: string;
  readonly date: string;
  readonly amount: number;
  readonly payee: string;
  readonly note: string;
  readonly kind: (typeof TRANSACTION_KINDS)[number];
  readonly state: (typeof STATES)[number];
  readonly source: string;
  /** The other half of a transfer. */
  readonly transfer_id: string | null;
  readonly plan_id: string | null;
  readonly plan_date: string | null;
  readonly created_by: string;
  /** Stands behind this purchase through a payment service and counts as a transfer. */
  readonly covers_id: string | null;
  /** How much of a payment is expected back, in cents without a sign; null for nothing. */
  readonly owed: number | null;
  readonly owed_by: string;
  /** The payment this booking brings money back for. */
  readonly refunds_id: string | null;
  /** What came back for this payment so far. */
  readonly refunds: readonly {
    readonly id: string;
    readonly date: string;
    readonly amount: number;
  }[];
  /** The rule that gave it its categories. */
  readonly rule_id: string | null;
  /** The purchase it covers. */
  readonly purchase: {
    readonly id: string;
    readonly account_id: string;
    readonly payee: string;
    readonly note: string;
  } | null;
  /** For such a purchase: when and where the bank was charged, or is expected to be. */
  readonly debit: {
    readonly id: string;
    readonly account_id: string;
    readonly date: string;
    readonly state: (typeof STATES)[number];
  } | null;
  readonly parts: readonly Part[];
}

export const PLAN_KINDS = ["fixed", "installment", "estimate"] as const;

export interface Plan {
  readonly id: string;
  readonly name: string;
  readonly account_id: string;
  readonly to_account_id: string | null;
  readonly category_id: string | null;
  /** From the start on; `prices` may change it later. */
  readonly amount: number;
  readonly prices: readonly Price[];
  /** What the last payment is when it differs, such as the final instalment of a loan. */
  readonly last_amount: number | null;
  readonly kind: (typeof PLAN_KINDS)[number];
  readonly unit: Unit;
  readonly every: number;
  readonly start: string;
  readonly end: string | null;
  readonly paused: boolean;
  readonly note: string;
  /** Worked out: the usual amount today. */
  readonly now: number;
  readonly next_price: Price | null;
  readonly per_month: number;
  readonly next: string | null;
  /** Worked out for instalments with an end and for loans: how many are left, their sum, the last day. */
  readonly remaining: number | null;
  readonly remaining_amount: number | null;
  readonly last: string | null;
}

export interface Way {
  readonly id: string;
  readonly name: string;
  readonly start: string;
  readonly months: number;
  readonly options: readonly WayOption[];
  readonly note: string;
}

/** Something expected: a planned payment on a day. */
export interface Due {
  readonly date: string;
  readonly name: string;
  /** Effect on the everyday money. */
  readonly amount: number;
  readonly plan_id: string | null;
  readonly category_id: string | null;
  readonly kind: "fixed" | "installment" | "estimate" | "way";
  /** Was due already, but no booking was found. */
  readonly overdue?: boolean;
}

export interface Cell {
  readonly booked: number;
  readonly planned: number;
  readonly living: number;
}

export interface MonthView {
  readonly month: string;
  readonly when: "past" | "now" | "future";
  readonly income: Cell;
  readonly expense: Cell;
  /** Between everyday money and other accounts, and corrections. */
  readonly moved: number;
  readonly end: number;
  readonly low: number;
  readonly low_day: string;
  /** By category id; "" is without a category. */
  readonly categories: Readonly<Record<string, Cell>>;
  readonly dues: readonly Due[];
  /** Balance at the end of each day. */
  readonly days: readonly number[];
}

export interface Outlook {
  readonly today: string;
  readonly balance: number;
  /** Where the money for living comes from: the pots, or the average of the last months. */
  readonly living: "pots" | "recent";
  readonly months: readonly MonthView[];
}

export interface Overview {
  readonly today: string;
  readonly free: {
    readonly amount: number;
    /** Until the day before the next income. */
    readonly until: string;
    readonly balance: number;
    readonly dues: number;
    readonly pots: number;
    readonly income: {
      readonly date: string;
      readonly name: string;
      readonly amount: number;
    } | null;
  };
  readonly dues: readonly Due[];
  readonly low: { readonly date: string; readonly amount: number };
  /** All overdrafts of the everyday money together. */
  readonly overdraft: number;
  readonly todo: {
    readonly uncategorised: number;
    readonly entered: number;
    readonly transfers: number;
    /** Purchases through a payment service that wait to be joined with the debit. */
    readonly purchases: number;
    /** Incoming bookings that look like money somebody waits for. */
    readonly refunds: number;
  };
  /** Payments with money still to come back; not counted as free. */
  readonly refunds: readonly {
    readonly id: string;
    readonly date: string;
    readonly payee: string;
    readonly from: string;
    readonly left: number;
  }[];
  readonly last: string | null;
}

export interface ReportFigure {
  /** Up to the day both years are compared to. */
  readonly sum: number;
  /** January to December; of the running year up to today. */
  readonly months: readonly number[];
}

export interface ReportYear {
  readonly from: string;
  readonly to: string;
  readonly income: ReportFigure;
  readonly expense: ReportFigure;
  /** By category id, each without those below it. */
  readonly categories: Readonly<Record<string, ReportFigure>>;
  /** What has no category yet. */
  readonly open: { readonly income: ReportFigure; readonly expense: ReportFigure };
}

/** A year beside the year before. */
export interface Report {
  readonly year: number;
  readonly today: string;
  /** Day of the oldest booking; null without any. */
  readonly first: string | null;
  readonly now: ReportYear;
  readonly before: ReportYear;
}

/** What a book brought back from its own file holds. */
export interface BookReport {
  readonly id: string;
  /** The name in the file. */
  readonly name: string;
  /** The day the file was made. */
  readonly saved: string | null;
  readonly from: string | null;
  readonly to: string | null;
  readonly added: Readonly<
    Record<"transactions" | "accounts" | "categories" | "plans" | "pots", number>
  >;
}

export interface Change {
  readonly id: string;
  readonly at: string;
  readonly by: string;
  readonly what: string;
  readonly detail: string;
  readonly undone: boolean;
}
