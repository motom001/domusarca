/** What is owed on a loan today, and how the planned payments pay it off. */
import {
  addDays,
  addMonths,
  dayInMonth,
  dayOfMonth,
  monthOf,
  occurrences,
} from "../../shared/dates.ts";
import { interestOf, payOff, type Loan, type LoanPayment } from "../../shared/loan.ts";
import { amountOn } from "../../shared/plans.ts";
import type { HouseholdDb } from "./db.ts";
import { activePlans, OPEN_DAYS, type PlanRow } from "./transactions.ts";

/** Longer than any loan; what is not paid off by then never will be. */
const MOST_MONTHS = 600;

interface Entry {
  readonly date: string;
  readonly amount: number;
  readonly kind: string;
}

/** Null without an interest (it may be 0) or while nobody said how much is owed. */
export function loanOf(
  db: HouseholdDb,
  book: string,
  account: string,
  today: string,
  plans: readonly PlanRow[] = activePlans(db, book),
): Loan | null {
  const interest = db.one<{ interest: number | null }>(
    "SELECT interest FROM accounts WHERE id = ? AND book_id = ? AND kind = 'loan'",
    ...[account, book],
  )?.interest;
  if (interest === null || interest === undefined) return null;
  const entries = db.all<Entry>(
    "SELECT date, amount, kind FROM transactions WHERE account_id = ? ORDER BY date, created_at",
    account,
  );
  const past = entries.filter((e) => e.date <= today);
  // A balance somebody entered, or interest the bank charged, already holds all interest before it.
  const sure =
    past
      .filter(
        (e) => e.kind === "opening" || e.kind === "adjust" || (e.kind === "normal" && e.amount < 0),
      )
      .at(-1) ?? past.find((e) => e.amount < 0);
  // Only payments and nobody said how much is owed: nothing to work out.
  if (!sure) return null;

  let debt = -past.filter((e) => e.date <= sure.date).reduce((sum, e) => sum + e.amount, 0);
  // Since the payment before it, interest has been growing that is only charged with the next one.
  const month = addMonths(monthOf(sure.date), -1);
  const earliest = dayInMonth(month, dayOfMonth(sure.date));
  let since =
    past.filter((e) => e.date <= sure.date && e.date >= earliest && isPayment(e)).at(-1)?.date ??
    sure.date;
  let pending = 0;
  let added = 0;
  let missing: Loan["missing"] = null;
  for (const e of past.filter((x) => x.date > sure.date)) {
    pending += interestOf(debt, interest, since, e.date);
    since = e.date;
    debt -= e.amount;
    if (!isPayment(e)) continue;
    const charged = Math.round(pending);
    pending = 0;
    debt += charged;
    added += charged;
    if (added > 0) missing = { amount: added, day: e.date, balance: -debt };
  }

  const paid = new Set(
    db
      .all<{ plan_id: string; plan_date: string }>(
        "SELECT plan_id, plan_date FROM transactions WHERE book_id = ? AND plan_id IS NOT NULL AND plan_date >= ?",
        ...[book, addDays(today, -OPEN_DAYS)],
      )
      .map((t) => `${t.plan_id} ${t.plan_date}`),
  );
  const far = `${addMonths(monthOf(today), MOST_MONTHS)}-01`;
  const payments: LoanPayment[] = entries
    .filter((e) => e.date > today && isPayment(e))
    .map((e) => ({ date: e.date, amount: e.amount, plan_id: null }));
  for (const plan of plans)
    if (plan.to_account_id === account && plan.amount < 0)
      for (const date of occurrences(plan, addDays(today, -OPEN_DAYS), far))
        if (!paid.has(`${plan.id} ${date}`))
          payments.push({ date, amount: -amountOn(plan, date), plan_id: plan.id });
  payments.sort((a, b) => a.date.localeCompare(b.date));

  const rows = payOff({ debt, since, pending }, interest, payments);
  const last = rows.at(-1);
  const open = last ? last.debt : Math.max(0, debt);
  return {
    interest,
    debt: Math.max(0, debt),
    missing,
    rows,
    interest_left: rows.reduce((sum, r) => sum + r.interest, 0),
    paid_off: last && open === 0 ? last.date : null,
    open,
  };
}

const isPayment = (e: Entry) => e.amount > 0 && e.kind !== "opening" && e.kind !== "adjust";

/** By planned payment: the days on which a loan still takes it, and how much. Other payments are not in it. */
export function loanDues(
  db: HouseholdDb,
  book: string,
  today: string,
  plans: readonly PlanRow[],
): Map<string, { readonly days: Map<string, number>; readonly ends: boolean }> {
  const out = new Map<string, { days: Map<string, number>; ends: boolean }>();
  for (const account of new Set(plans.map((p) => p.to_account_id))) {
    const loan = account && loanOf(db, book, account, today, plans);
    if (!loan) continue;
    for (const p of plans)
      if (p.to_account_id === account && p.amount < 0)
        out.set(p.id, {
          days: new Map(loan.rows.filter((r) => r.plan_id === p.id).map((r) => [r.date, r.amount])),
          ends: loan.paid_off !== null || p.end !== null,
        });
  }
  return out;
}
