/** Amounts and days the way people write them in their language. */
import type { Texts } from "@basis-app/workbench";

const at = (day: string) => new Date(`${day.length === 7 ? `${day}-01` : day}T12:00:00Z`);

export function formats(language: string) {
  const make = (options: Intl.NumberFormatOptions) =>
    new Intl.NumberFormat(language, { style: "currency", currency: "EUR", ...options });
  const exact = make({});
  const signed = make({ signDisplay: "exceptZero" });
  const round = make({ maximumFractionDigits: 0, minimumFractionDigits: 0 });
  const signedRound = make({ maximumFractionDigits: 0, signDisplay: "exceptZero" });
  const change = new Intl.NumberFormat(language, {
    ...{ style: "percent", maximumFractionDigits: 0, signDisplay: "exceptZero" },
  });
  const plain = new Intl.NumberFormat(language, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
    useGrouping: false,
  });
  const short = new Intl.NumberFormat(language, { notation: "compact", maximumFractionDigits: 1 });
  const whole = new Intl.NumberFormat(language);
  const percent = new Intl.NumberFormat(language, { maximumFractionDigits: 2 });
  const rate = new Intl.NumberFormat(language, { maximumFractionDigits: 3 });
  const date = (options: Intl.DateTimeFormatOptions) => {
    const f = new Intl.DateTimeFormat(language, { timeZone: "UTC", ...options });
    return (day: string) => f.format(at(day));
  };
  // A real minus sign lines up with the digits.
  const minus = (text: string) => text.replace("-", "−");
  return {
    money: (cents: number) => minus(exact.format(cents / 100)),
    /** With + for money that comes in. */
    signed: (cents: number) => minus(signed.format(cents / 100)),
    /** Whole euros, for tables and figures that are only planned. */
    round: (cents: number) => minus(round.format(Math.round(cents / 100) || 0)),
    signedRound: (cents: number) => minus(signedRound.format(Math.round(cents / 100) || 0)),
    /** A change as a share: 0.12 is "+12 %". */
    change: (share: number) => minus(change.format(share)),
    /** For the axis of a chart. */
    short: (cents: number) => minus(short.format(cents / 100)),
    /** For a field: no currency, no groups. */
    plain: (cents: number) => plain.format(cents / 100),
    /** How many of something. */
    count: (n: number) => whole.format(n),
    /** A percentage for a field. */
    number: (hundredths: number) => percent.format(hundredths / 100),
    percent: (hundredths: number) => `${percent.format(hundredths / 100)} %`,
    /** An interest, from thousandths of a percent. */
    rate: (thousandths: number) => `${rate.format(thousandths / 1000)} %`,
    day: date({ day: "numeric", month: "long" }),
    weekday: date({ weekday: "short", day: "numeric", month: "long" }),
    fullDay: date({ day: "numeric", month: "long", year: "numeric" }),
    shortDay: date({ day: "2-digit", month: "2-digit" }),
    month: date({ month: "long", year: "numeric" }),
    monthName: date({ month: "long" }),
    shortMonth: date({ month: "short" }),
    monthYear: date({ month: "short", year: "2-digit" }),
  };
}
export type Formats = ReturnType<typeof formats>;

/** "every month", "every 3 months", "once". */
export const rhythmText = (texts: Texts, unit: string, every: number) =>
  every === 1 || unit === "once"
    ? texts.t(`book.rhythm.${unit}`)
    : texts.t(`book.rhythm.every.${unit}`, { every });
