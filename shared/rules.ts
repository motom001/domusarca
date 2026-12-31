/** Rules that give bookings their categories. Server and page read the same words the same way. */
import type { PartMode } from "./money.ts";

export const DIRECTIONS = ["any", "out", "in"] as const;
export type Direction = (typeof DIRECTIONS)[number];

export interface RulePart {
  readonly category_id: string | null;
  readonly mode: PartMode;
  /** Cents without a sign, for `amount`. */
  readonly amount?: number | undefined;
  /** Hundredths of a percent, for `percent`. */
  readonly share?: number | undefined;
  readonly note?: string | undefined;
}

export interface Rule {
  readonly id: string;
  /** Separated by commas; one of them has to be in the name or the note. */
  readonly words: string;
  readonly account_id: string | null;
  readonly direction: Direction;
  /** Cents without a sign; null for no limit. */
  readonly least: number | null;
  readonly most: number | null;
  readonly parts: readonly RulePart[];
  readonly paused: boolean;
  readonly position: number;
}

export interface RulePreview {
  /** Bookings the words and limits fit. */
  readonly fits: number;
  /** Those of them without a category that no rule before it takes. */
  readonly open: number;
  readonly examples: readonly {
    readonly id: string;
    readonly date: string;
    readonly payee: string;
    readonly note: string;
    readonly amount: number;
  }[];
}

/** Whether these parts add up for every amount: one rest, or percentages that make up the whole. */
export function partsFitAll(parts: readonly RulePart[]): boolean {
  if (parts.length === 0 || !parts.some((p) => p.category_id)) return false;
  const share = parts.reduce((s, p) => s + (p.mode === "percent" ? (p.share ?? 0) : 0), 0);
  if (parts.some((p) => p.mode === "amount" && !((p.amount ?? 0) > 0))) return false;
  if (parts.some((p) => p.mode === "percent" && !((p.share ?? 0) > 0))) return false;
  const rests = parts.filter((p) => p.mode === "rest").length;
  if (rests === 1) return share < 10_000;
  return rests === 0 && share === 10_000 && parts.every((p) => p.mode === "percent");
}

/** The words of a name worth looking for: without numbers, branches and dates behind it. */
export const tellingWords = (name: string) =>
  name
    .split(/[\s,]+/u)
    .filter((w) => w && !/\d/u.test(w))
    .slice(0, 3)
    .join(" ");
