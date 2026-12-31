/** Turns the repeating dates of Actual into rhythms of DomusArca: every so many weeks, months or years. */
import {
  addDays,
  addMonths,
  dayInMonth,
  isDay,
  lengthOfMonth,
  monthOf,
  occurrences,
  type Rhythm,
  type Unit,
} from "../../shared/dates.ts";

export interface Rhythms {
  /** One for each day of the month it falls on. */
  readonly list: readonly Rhythm[];
  /** "Every second Tuesday" becomes the same day of each month. */
  readonly rough: boolean;
}

const WEEKDAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
const UNITS: Record<string, Unit> = { weekly: "week", monthly: "month", yearly: "year" };

/** The second Tuesday of a month; -1 is the last one. */
function weekdayIn(month: string, weekday: number, nth: number): string {
  const first = new Date(`${month}-01T00:00:00Z`).getUTCDay();
  const days: string[] = [];
  for (let d = 1 + ((weekday - first + 7) % 7); d <= lengthOfMonth(month); d += 7)
    days.push(dayInMonth(month, d));
  return days.at(nth > 0 ? Math.min(nth, days.length) - 1 : -1) as string;
}

/** Null for what DomusArca has no rhythm for, such as every day. */
export function rhythmsOf(date: unknown): Rhythms | null {
  if (typeof date === "string")
    return isDay(date)
      ? { list: [{ start: date, end: null, unit: "once", every: 1 }], rough: false }
      : null;
  const config = (date ?? {}) as Record<string, unknown>;
  const start = String(config.start ?? "").slice(0, 10);
  let every = Number(config.interval ?? 1) || 1;
  let unit = UNITS[String(config.frequency)];
  if (config.frequency === "daily" && every % 7 === 0) {
    unit = "week";
    every /= 7;
  }
  if (!unit || !isDay(start) || !Number.isInteger(every) || every < 1 || every > 60) return null;

  const patterns = (unit === "month" && Array.isArray(config.patterns) ? config.patterns : []) as {
    type?: unknown;
    value?: unknown;
  }[];
  let rough = false;
  const starts = patterns.map(({ type, value }) => {
    const nth = Number(value);
    const weekday = WEEKDAYS.indexOf(String(type).slice(0, 2).toUpperCase());
    if (weekday >= 0) rough = true;
    const inMonth = (month: string) =>
      weekday >= 0
        ? weekdayIn(month, weekday, nth)
        : dayInMonth(month, nth === -1 ? 31 : Math.max(1, nth));
    let month = monthOf(start);
    if (inMonth(month) < start) month = addMonths(month, every);
    const wanted = nth === -1 ? 31 : nth;
    if (weekday < 0 && wanted > lengthOfMonth(month)) {
      // Only a start on the 31st stays at the end of every month, so begin in an earlier, longer one.
      const longer = [1, 2, 3, 4, 5, 6]
        .map((i) => addMonths(month, -every * i))
        .find((m) => lengthOfMonth(m) >= wanted);
      month = longer ?? month;
    }
    return inMonth(month);
  });
  const rhythms = (starts.length > 0 ? starts : [start]).map((day): Rhythm => ({
    start: day,
    end: null,
    unit,
    every,
  }));

  let end: string | null = null;
  if (config.endMode === "on_date" && isDay(config.endDate)) end = config.endDate;
  if (config.endMode === "after_n_occurrences") {
    const count = Math.max(1, Math.min(1000, Number(config.endOccurrences) || 1));
    const far = addDays(start, 366 * 100);
    const days = rhythms.flatMap((r) => occurrences(r, start, far).slice(0, count)).sort();
    end = days[count - 1] ?? null;
  }
  return {
    list: rhythms.map((r) => ({ ...r, end })).filter((r) => !r.end || r.end >= r.start),
    rough,
  };
}
