/** A year by category beside the year before. */
import { dayInMonth, dayOfMonth, lastDay, monthOf } from "../../shared/dates.ts";
import type { Report, ReportFigure, ReportYear } from "../../shared/model.ts";
import type { HouseholdDb } from "./db.ts";

const none = (): number[] => Array.from({ length: 12 }, () => 0);

export function reportOf(db: HouseholdDb, book: string, today: string, wanted?: number): Report {
  const thisYear = Number(today.slice(0, 4));
  const first =
    db.one<{ first: string | null }>(
      "SELECT MIN(date) AS first FROM transactions WHERE book_id = ? AND date <= ?",
      ...[book, today],
    )?.first ?? null;
  const year = Math.min(wanted ?? thisYear, thisYear);
  // Half a year beside a whole one says nothing, so the running year counts against the same days.
  const now = { from: `${year}-01-01`, to: year === thisYear ? today : `${year}-12-31` };
  const sameDay = dayInMonth(`${year - 1}${monthOf(now.to).slice(4)}`, dayOfMonth(now.to));
  const before = {
    from: `${year - 1}-01-01`,
    // The end of February is the end of February, with 28 days or 29.
    to: now.to === lastDay(monthOf(now.to)) ? lastDay(monthOf(sameDay)) : sameDay,
  };

  const read = (from: string, to: string, end: string): ReportYear => {
    const categories: Record<string, { sum: number; months: number[] }> = {};
    const income = { sum: 0, months: none() };
    const expense = { sum: 0, months: none() };
    const open = { income: { sum: 0, months: none() }, expense: { sum: 0, months: none() } };
    const add = (figure: { sum: number; months: number[] }, month: number, r: (typeof rows)[0]) => {
      figure.months[month] = (figure.months[month] ?? 0) + r.amount;
      figure.sum += r.compared;
    };
    const rows = db.all<{
      month: string;
      category: string | null;
      income: number;
      amount: number;
      compared: number;
    }>(
      `SELECT substr(t.date, 6, 2) AS month, p.category_id AS category,
         COALESCE(g.income, COALESCE(p.amount, t.amount) > 0) AS income,
         SUM(COALESCE(p.amount, t.amount)) AS amount,
         SUM(CASE WHEN t.date <= ? THEN COALESCE(p.amount, t.amount) ELSE 0 END) AS compared
       FROM transactions t LEFT JOIN parts p ON p.transaction_id = t.id
       LEFT JOIN categories c ON c.id = p.category_id LEFT JOIN groups g ON g.id = c.group_id
       WHERE t.book_id = ? AND t.kind = 'normal' AND t.date BETWEEN ? AND ? GROUP BY 1, 2, 3`,
      ...[to, book, from, end],
    );
    for (const r of rows) {
      const month = Number(r.month) - 1;
      const side = r.income === 1 ? "income" : "expense";
      add(side === "income" ? income : expense, month, r);
      add(
        r.category === null ? open[side] : (categories[r.category] ??= { sum: 0, months: none() }),
        ...([month, r] as const),
      );
    }
    return {
      from,
      to,
      income,
      expense,
      open,
      categories: categories satisfies Record<string, ReportFigure>,
    };
  };
  return {
    year,
    today,
    first,
    now: read(now.from, now.to, now.to),
    // The rest of the year before is there for the chart, but not in the sums.
    before: read(before.from, before.to, `${year - 1}-12-31`),
  };
}
