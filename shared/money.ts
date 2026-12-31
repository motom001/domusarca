/** Money is whole cents everywhere, so sums are exact. Less than zero is money going out. */

/** Reads what a person or a bank wrote: "1.234,56", "1234.56", "-5", "12 €"; null when it is no amount. */
export function parseMoney(text: string): number | null {
  let s = text.replace(/[\s\u00a0'’]|€|EUR/giu, "").replace(/[−–]/gu, "-");
  let sign = 1;
  if (s.endsWith("-") || s.endsWith("+")) s = s.slice(-1) + s.slice(0, -1);
  if (/^[+-]/u.test(s)) {
    if (s.startsWith("-")) sign = -1;
    s = s.slice(1);
  }
  if (!/^\d[\d.,]*$|^[.,]\d+$/u.test(s)) return null;
  const comma = s.lastIndexOf(",");
  const dot = s.lastIndexOf(".");
  let decimal = Math.max(comma, dot);
  if (decimal >= 0) {
    const mark = s[decimal] as string;
    const digits = s.length - decimal - 1;
    const repeated = s.indexOf(mark) !== decimal;
    // "1.234" and "1.234.567" are thousands; with both marks, the last one is the decimal mark.
    if ((comma < 0 || dot < 0) && (repeated || digits === 3)) decimal = -1;
  }
  const whole = (decimal < 0 ? s : s.slice(0, decimal)).replace(/[.,]/gu, "") || "0";
  const rest = decimal < 0 ? "" : s.slice(decimal + 1);
  if (rest.length > 2 && /[^0]/u.test(rest.slice(2))) return null;
  const cents = Number(whole) * 100 + Number(rest.slice(0, 2).padEnd(2, "0"));
  return Number.isSafeInteger(cents) ? sign * cents || 0 : null;
}

/** Reads an interest such as "3,875" or "4.9 %" as thousandths of a percent; null when it is none. */
export function parseRate(text: string): number | null {
  const m = /^(\d{1,3})(?:[.,](\d{1,3}))?\s*%?$/u.exec(text.trim());
  const rate = m ? Number(m[1]) * 1000 + Number((m[2] ?? "").padEnd(3, "0")) : null;
  return rate !== null && rate <= 100_000 ? rate : null;
}

export type PartMode = "amount" | "percent" | "rest";

export interface PartInput {
  readonly mode: PartMode;
  /** Cents, for `amount`. */
  readonly amount?: number | null | undefined;
  /** Hundredths of a percent (30 % is 3000), for `percent`. */
  readonly share?: number | null | undefined;
}

/**
 * Splits an amount into parts that add up to it to the cent. A part is a fixed amount, a percentage of the
 * whole, or the rest. Rounding differences of percentages go to the parts that lost most by rounding.
 * Returns a word for what is wrong otherwise.
 */
export function splitAmount(
  total: number,
  parts: readonly PartInput[],
): readonly number[] | "empty" | "rests" | "sum" {
  if (parts.length === 0) return "empty";
  if (parts.filter((p) => p.mode === "rest").length > 1) return "rests";
  const exact = parts.map((p) =>
    p.mode === "amount"
      ? (p.amount ?? 0)
      : p.mode === "percent"
        ? (total * (p.share ?? 0)) / 1e4
        : 0,
  );
  const amounts = exact.map((x) => Math.trunc(x));
  const given = amounts.reduce((a, b) => a + b, 0);
  const rest = parts.findIndex((p) => p.mode === "rest");
  const shares = parts.reduce((s, p) => s + (p.mode === "percent" ? (p.share ?? 0) : 0), 0);
  if (rest >= 0) {
    // Percentages are rounded to the nearest cent, the rest takes what is left.
    parts.forEach((p, i) => {
      if (p.mode === "percent") amounts[i] = Math.round(exact[i] as number);
    });
    const left = total - amounts.reduce((a, b) => a + b, 0);
    if (left !== 0 && Math.sign(left) !== Math.sign(total)) return "sum";
    amounts[rest] = left;
    return amounts;
  }
  let missing = total - given;
  if (missing === 0) return amounts;
  if (shares === 0 || Math.abs(missing) >= parts.length) return "sum";
  const order = parts
    .map((p, i) => ({ i, p, lost: Math.abs((exact[i] as number) - (amounts[i] as number)) }))
    .filter(({ p }) => p.mode === "percent")
    .sort((a, b) => b.lost - a.lost);
  for (const { i } of order) {
    if (missing === 0) break;
    amounts[i] = (amounts[i] as number) + Math.sign(missing);
    missing -= Math.sign(missing);
  }
  return missing === 0 ? amounts : "sum";
}
