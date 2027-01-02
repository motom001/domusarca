/** Bookings as a table for a spreadsheet: one row for each part, so that sums by category are right. */
import { pathOf, type Branch } from "../../shared/categories.ts";
import { TEXTS } from "../../shared/texts.ts";
import type { HouseholdDb } from "./db.ts";
import type { Language } from "./example.ts";

/** A spreadsheet would run a text that begins like a formula, and names come from other people. */
const text = (value: string, between: string) => {
  const safe = /^[=+\-@\t\r]/u.test(value) ? `'${value}` : value;
  return safe.includes(between) || /["\r\n]/u.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
};

/** A few rows at a time, so that many years of bookings need no more memory. */
export function* csvText(
  db: HouseholdDb,
  book: string,
  {
    from,
    to,
    language,
  }: { from?: string | undefined; to?: string | undefined; language: Language },
): Generator<string> {
  const t = (key: keyof typeof TEXTS.en) => TEXTS[language][key];
  // A German Excel splits at semicolons and reads a comma as the decimal sign.
  const [between, decimal] = language === "de" ? [";", ","] : [",", "."];
  const money = (cents: number) => {
    const digits = String(Math.abs(cents)).padStart(3, "0");
    return `${cents < 0 ? "-" : ""}${digits.slice(0, -2)}${decimal}${digits.slice(-2)}`;
  };
  const categories = new Map(
    db
      .all<Branch>("SELECT id, name, group_id, parent_id FROM categories WHERE book_id = ?", book)
      .map((c) => [c.id, c]),
  );
  const groups = new Map(
    db
      .all<{ id: string; name: string }>("SELECT id, name FROM groups WHERE book_id = ?", book)
      .map((g) => [g.id, g.name]),
  );
  const rows = db.each<{
    id: string;
    date: string;
    account: string;
    payee: string;
    note: string;
    kind: "normal" | "transfer" | "opening" | "adjust";
    state: string;
    category_id: string | null;
    amount: number;
    part_note: string | null;
  }>(
    `SELECT t.id, t.date, a.name AS account, t.payee, t.note, t.kind, t.state, p.category_id,
       COALESCE(p.amount, t.amount) AS amount, p.note AS part_note
     FROM transactions t JOIN accounts a ON a.id = t.account_id
     LEFT JOIN parts p ON p.transaction_id = t.id
     WHERE t.book_id = ? AND t.date BETWEEN ? AND ?
     ORDER BY t.date, t.created_at, t.id, p.position`,
    ...[book, from ?? "0000", to ?? "9999-12-31"],
  );
  const kinds = {
    normal: t("book.booking"),
    transfer: t("book.transfer"),
    opening: t("book.kind.opening"),
    adjust: t("book.kind.adjust"),
  };
  const head = [
    t("book.csv.nr"),
    t("book.day"),
    t("book.account"),
    t("book.csv.payee"),
    t("book.note"),
    t("book.group"),
    t("book.category"),
    t("book.csv.part-note"),
    t("book.amount"),
    t("book.way"),
    t("book.csv.booked"),
  ];
  const line = (cells: readonly string[]) => `${cells.join(between)}\r\n`;
  // The mark at the beginning tells Excel that the letters are UTF-8.
  let lines = `\ufeff${line(head)}`;
  let nr = 0;
  let last = "";
  for (const r of rows) {
    if (r.id !== last) nr++;
    last = r.id;
    const category = r.category_id === null ? undefined : categories.get(r.category_id);
    lines += line([
      String(nr),
      r.date,
      ...[r.account, r.payee, r.note].map((v) => text(v, between)),
      text((category && groups.get(category.group_id)) ?? "", between),
      text(category ? pathOf((id) => categories.get(id), category.id) : "", between),
      text(r.part_note ?? "", between),
      money(r.amount),
      kinds[r.kind],
      t(r.state === "booked" ? "book.csv.yes" : "book.csv.no"),
    ]);
    if (lines.length < 65_536) continue;
    yield lines;
    lines = "";
  }
  yield lines;
}
