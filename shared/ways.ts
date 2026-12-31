/** Ways: several options for one question, laid side by side over the same months. */
export type LineWhen = "once" | "month" | "year" | "end";

export interface WayLine {
  readonly label: string;
  /** Cents; less than zero costs, more than zero brings something in. */
  readonly amount: number;
  /** `end` is what something is still worth at the end: it counts for the comparison, no money moves. */
  readonly when: LineWhen;
  /** First month, counted from the start of the comparison (0). */
  readonly from?: number;
}

export interface WayOption {
  readonly name: string;
  readonly lines: readonly WayLine[];
}

const due = (line: WayLine, month: number) => {
  const from = line.from ?? 0;
  if (month < from) return false;
  if (line.when === "once") return month === from;
  if (line.when === "month") return true;
  return line.when === "year" && (month - from) % 12 === 0;
};

/** What moves in one month of the comparison. */
export const wayMonth = (option: WayOption, month: number) =>
  option.lines.reduce((sum, line) => sum + (due(line, month) ? line.amount : 0), 0);

export interface OptionResult {
  readonly name: string;
  /** Everything over the whole time, with what is left at the end. */
  readonly total: number;
  /** Sum after each month, without what is left at the end. */
  readonly course: readonly number[];
}

export interface Comparison {
  readonly options: readonly OptionResult[];
  /** Index of the option that comes out best; null when there is nothing to compare or a tie. */
  readonly best: number | null;
  /** By how much the assumptions of the best may be off before the next one is ahead. */
  readonly margin: number;
  readonly next: number | null;
  /** Months (from 1) after which the best has moved less money than the next one, for good; null when never. */
  readonly turn: number | null;
}

export function compareWays(options: readonly WayOption[], months: number): Comparison {
  const results = options.map((option): OptionResult => {
    let sum = 0;
    const course = Array.from({ length: months }, (_, m) => (sum += wayMonth(option, m)));
    const left = option.lines.reduce((s, l) => s + (l.when === "end" ? l.amount : 0), 0);
    return { name: option.name, total: sum + left, course };
  });
  const order = results.map((r, i) => ({ i, total: r.total })).sort((a, b) => b.total - a.total);
  const [first, second] = order;
  if (!first || !second || first.total === second.total)
    return { options: results, best: null, margin: 0, next: null, turn: null };
  const a = results[first.i] as OptionResult;
  const b = results[second.i] as OptionResult;
  let turn: number | null = null;
  for (let m = months - 1; m >= 0 && (a.course[m] as number) > (b.course[m] as number); m--)
    turn = m + 1;
  return {
    options: results,
    best: first.i,
    margin: first.total - second.total,
    next: second.i,
    turn,
  };
}
