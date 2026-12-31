/** The end of a move from Actual as lines for the command line. */
import type { ActualReport } from "../../shared/actual.ts";
import { TEXTS } from "../../shared/texts.ts";

const money = (cents: number) => (cents / 100).toFixed(2);

export function reportLines(
  { name, added, known, from, to, balances, hints }: ActualReport,
  { look, into }: { readonly look: boolean; readonly into: string | null },
): string[] {
  const wide = Math.max(7, ...balances.map((b) => b.name.length));
  const line = (label: string, ...figures: string[]) =>
    `  ${label.padEnd(wide)}${figures.map((f) => f.padStart(14)).join("")}`;
  const off = balances.filter((b) => b.actual !== b.here);
  return [
    `${name || "Actual"}: ${look ? "this would come into" : "moved into"} ${into ? `"${into}"` : "a new book"}`,
    ...(from ? [`Bookings from ${from} to ${to}`] : []),
    "",
    ...Object.entries(added).map(([what, n]) => `  ${String(n).padStart(6)}  ${what}`),
    ...(known > 0 ? [`  ${String(known).padStart(6)}  bookings were here already`] : []),
    "",
    line("Account", "Actual", "DomusArca"),
    ...balances.map(
      (b) => `${line(b.name, money(b.actual), money(b.here))}${b.actual === b.here ? "" : "  !"}`,
    ),
    "",
    off.length === 0
      ? "Every balance is the same as in Actual."
      : `${off.length} of ${balances.length} balances differ from Actual.`,
    ...hints.map((h) => {
      const text = TEXTS.en[`book.actual.hint.${h.what}`];
      return `${text} (${h.count}: ${h.names.join(", ")})`;
    }),
    ...(look ? ["", "Nothing was changed."] : []),
  ];
}
