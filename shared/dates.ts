/** Days are "2027-01-31" and months "2027-01" everywhere: no time zone, and they sort as text. */
const pad = (n: number, width = 2) => String(n).padStart(width, "0");
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/u;

export const isMonth = (v: unknown): v is string =>
  typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])$/u.test(v);

export function isDay(v: unknown): v is string {
  const m = typeof v === "string" ? DAY.exec(v) : null;
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return y >= 1900 && mo >= 1 && mo <= 12 && d >= 1 && d <= lengthOfMonth(`${m[1]}-${m[2]}`);
}

/** Today where the server runs (environment variable TZ). */
export const today = (now = new Date()): string =>
  `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

export const monthOf = (day: string) => day.slice(0, 7);
export const dayOfMonth = (day: string) => Number(day.slice(8, 10));

export function lengthOfMonth(month: string): number {
  return new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
}
export const lastDay = (month: string) => `${month}-${pad(lengthOfMonth(month))}`;

export function addDays(day: string, n: number): string {
  const at = new Date(`${day}T00:00:00Z`);
  at.setUTCDate(at.getUTCDate() + n);
  return at.toISOString().slice(0, 10);
}
export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

const index = (month: string) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1;
export const addMonths = (month: string, n: number) => {
  const i = index(month) + n;
  return `${pad(Math.floor(i / 12), 4)}-${pad((i % 12) + 1)}`;
};
export const monthsBetween = (from: string, to: string) => index(to) - index(from);

/** The 31st becomes the last day of a shorter month. */
export const dayInMonth = (month: string, day: number) =>
  `${month}-${pad(Math.min(day, lengthOfMonth(month)))}`;

export type Unit = "once" | "week" | "month" | "year";

export interface Rhythm {
  readonly start: string;
  readonly end?: string | null;
  readonly unit: Unit;
  /** Every 2 weeks, every 3 months … */
  readonly every: number;
}

/** Every day between `from` and `to` (both included) on which something with this rhythm is due. */
export function occurrences({ start, end, unit, every }: Rhythm, from: string, to: string) {
  const last = end && end < to ? end : to;
  const days: string[] = [];
  if (unit === "once") return start >= from && start <= last ? [start] : days;
  if (unit === "week") {
    const step = 7 * every;
    const skip = Math.max(0, Math.ceil(daysBetween(start, from) / step));
    for (let day = addDays(start, skip * step); day <= last; day = addDays(day, step))
      days.push(day);
    return days;
  }
  const step = unit === "year" ? 12 * every : every;
  const skip = Math.max(0, Math.floor(monthsBetween(monthOf(start), monthOf(from)) / step));
  for (let i = skip; ; i++) {
    const day = dayInMonth(addMonths(monthOf(start), i * step), dayOfMonth(start));
    if (day > last) return days;
    if (day >= from) days.push(day);
  }
}

/** What an amount with this rhythm is per month on average; nothing for a single payment. */
export function perMonth(amount: number, { unit, every }: Pick<Rhythm, "unit" | "every">): number {
  if (unit === "once") return 0;
  if (unit === "week") return Math.round((amount * 365.25) / 12 / (7 * every));
  return Math.round(amount / (unit === "year" ? 12 * every : every));
}
