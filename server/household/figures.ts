/** Everything that is worked out from the bookings: balances, pots, what is free, and the outlook. */
import {
  addDays,
  addMonths,
  dayOfMonth,
  lastDay,
  lengthOfMonth,
  monthOf,
  monthsBetween,
  occurrences,
  perMonth,
} from "../../shared/dates.ts";
import type {
  Cell,
  Due,
  MoneyAccount,
  MonthView,
  Outlook,
  Overview,
  Plan,
  Pot,
  PotState,
} from "../../shared/model.ts";
import { amountOn, priceOn } from "../../shared/plans.ts";
import { wayMonth, type WayOption } from "../../shared/ways.ts";
import type { HouseholdDb, Row } from "./db.ts";
import { openRefunds, refundProposals } from "./refunds.ts";
import { loanDues } from "./loans.ts";
import { looseEnds } from "./purchases.ts";
import { activePlans, OPEN_DAYS, plansIn, UNCATEGORISED } from "./transactions.ts";

export function accountsOf(db: HouseholdDb, book: string, day: string): MoneyAccount[] {
  return db
    .all<Row & { id: string }>(
      `SELECT a.id, a.name, a.kind, a.everyday, a.overdraft, a.closed, a.owner, a.funded_by, a.interest, a.position,
         COALESCE(SUM(t.amount), 0) AS balance, MAX(CASE WHEN t.state = 'booked' THEN t.date END) AS last
       FROM accounts a LEFT JOIN transactions t ON t.account_id = a.id AND t.date <= ?
       WHERE a.book_id = ? GROUP BY a.id ORDER BY a.closed, a.position, a.name`,
      ...[day, book],
    )
    .map(
      (a) =>
        ({ ...a, everyday: a.everyday === 1, closed: a.closed === 1 }) as unknown as MoneyAccount,
    );
}

export function plansOf(db: HouseholdDb, book: string, day: string): Plan[] {
  const plans = plansIn(db, book);
  const loans = loanDues(
    db,
    book,
    day,
    plans.filter((p) => p.paused === 0),
  );
  return plans.map((p) => {
    const loan = loans.get(p.id);
    const far = addMonths(monthOf(day), 600);
    const paid = new Set(
      db
        .all<{ plan_date: string }>(
          "SELECT plan_date FROM transactions WHERE plan_id = ? AND plan_date >= ?",
          ...[p.id, addDays(day, -OPEN_DAYS)],
        )
        .map((t) => t.plan_date),
    );
    const horizon = p.end ? p.end : addDays(day, 366 * Math.max(1, p.every) * 2);
    const open = loan
      ? [...loan.days.keys()].filter((d) => d >= day)
      : occurrences(p, day, horizon < `${far}-01` ? horizon : `${far}-01`).filter(
          (d) => !paid.has(d),
        );
    const counted = loan ? loan.ends : p.kind === "installment" && p.end !== null;
    const now = priceOn(p, day);
    return {
      id: p.id,
      name: p.name,
      account_id: p.account_id,
      to_account_id: p.to_account_id,
      category_id: p.category_id,
      amount: p.amount,
      prices: p.prices,
      last_amount: p.last_amount,
      kind: p.kind,
      unit: p.unit,
      every: p.every,
      start: p.start,
      end: p.end,
      paused: p.paused === 1,
      note: p.note,
      now,
      next_price: p.prices.find((x) => x.from > day) ?? null,
      per_month: perMonth(now, p),
      next: p.paused === 1 ? null : (open[0] ?? null),
      remaining: counted ? open.length : null,
      remaining_amount: counted
        ? open.reduce((sum, d) => sum + (loan ? -(loan.days.get(d) ?? 0) : amountOn(p, d)), 0)
        : null,
      last: counted ? (open.at(-1) ?? null) : null,
    };
  });
}

/** Spent (more than zero) by month and category, from the parts of normal bookings. */
function spending(db: HouseholdDb, book: string, from: string, to: string, everyday = false) {
  const out = new Map<string, Map<string, number>>();
  for (const r of db.all<{ month: string; category: string | null; amount: number }>(
    `SELECT substr(t.date, 1, 7) AS month, p.category_id AS category,
       SUM(COALESCE(p.amount, t.amount)) AS amount
     FROM transactions t LEFT JOIN parts p ON p.transaction_id = t.id
     JOIN accounts a ON a.id = t.account_id
     WHERE t.book_id = ? AND t.kind = 'normal' AND t.date BETWEEN ? AND ? AND (? = 0 OR a.everyday = 1)
     GROUP BY 1, 2`,
    ...[book, from, to, everyday ? 1 : 0],
  )) {
    let month = out.get(r.month);
    if (!month) out.set(r.month, (month = new Map()));
    month.set(r.category ?? "", r.amount);
  }
  return out;
}

export function potsOf(db: HouseholdDb, book: string, month: string, today: string): PotState[] {
  const pots = db.all<Row & Pot>(
    "SELECT * FROM pots WHERE book_id = ? ORDER BY position, name",
    book,
  );
  if (pots.length === 0) return [];
  const categories = db.all<{ id: string; pot_id: string }>(
    "SELECT id, pot_id FROM categories WHERE book_id = ? AND pot_id IS NOT NULL ORDER BY position",
    book,
  );
  const first = pots.reduce((m, p) => (p.start < m ? p.start : m), month);
  const spent = spending(db, book, `${first}-01`, lastDay(month));
  const special = new Map(
    db
      .all<{ id: string; amount: number }>(
        "SELECT id, amount FROM pot_months WHERE book_id = ?",
        book,
      )
      .map((r) => [r.id, r.amount]),
  );
  return pots.map((pot) => {
    const own = categories.filter((c) => c.pot_id === pot.id).map((c) => c.id);
    const spentIn = (m: string) =>
      -own.reduce((sum, c) => sum + (spent.get(m)?.get(c) ?? 0), 0) || 0;
    const plannedIn = (m: string) => special.get(`${pot.id}:${m}`) ?? pot.monthly;
    const keeps = pot.kind === "goal" || (pot.carry as unknown) === 1;
    let brought = month >= pot.start ? pot.opening : 0;
    if (keeps)
      for (let m = pot.start; m < month; m = addMonths(m, 1)) brought += plannedIn(m) - spentIn(m);
    else if (month !== pot.start) brought = 0;
    const planned = month >= pot.start ? plannedIn(month) : 0;
    const left = brought + planned - spentIn(month);
    let reached: string | null = null;
    if (pot.kind === "goal" && pot.goal) {
      const missing = pot.goal - left;
      if (missing <= 0) reached = month;
      else if (pot.monthly > 0) reached = addMonths(month, Math.ceil(missing / pot.monthly));
    }
    return {
      id: pot.id,
      name: pot.name,
      kind: pot.kind,
      monthly: pot.monthly,
      carry: (pot.carry as unknown) === 1,
      goal: pot.goal,
      goal_date: pot.goal_date,
      start: pot.start,
      opening: pot.opening,
      account_id: pot.account_id,
      position: pot.position,
      month,
      planned,
      brought,
      spent: spentIn(month),
      left,
      categories: own,
      reached: month >= monthOf(today) ? reached : null,
    };
  });
}

/** Planned payments that touch the everyday money and have no booking yet. */
export function openDues(db: HouseholdDb, book: string, today: string, to: string): Due[] {
  const everyday = new Set(
    db
      .all<{ id: string }>("SELECT id FROM accounts WHERE book_id = ? AND everyday = 1", book)
      .map((a) => a.id),
  );
  const paid = new Set(
    db
      .all<{ plan_id: string; plan_date: string }>(
        `SELECT plan_id, plan_date FROM transactions
         WHERE book_id = ? AND plan_id IS NOT NULL AND plan_date >= ?`,
        ...[book, addDays(today, -OPEN_DAYS)],
      )
      .map((t) => `${t.plan_id} ${t.plan_date}`),
  );
  const dues: Due[] = [];
  const plans = activePlans(db, book);
  const loans = loanDues(db, book, today, plans);
  for (const p of plans) {
    const loan = loans.get(p.id)?.days;
    const leaves = everyday.has(p.account_id);
    const arrives = p.to_account_id !== null && everyday.has(p.to_account_id);
    if (leaves === arrives) continue;
    // Only what the bank could already have told us about can be overdue.
    const seen = db.one<{ last: string | null }>(
      "SELECT MAX(date) AS last FROM transactions WHERE account_id = ? AND state = 'booked' AND date <= ?",
      ...[p.account_id, today],
    )?.last;
    for (const date of occurrences(p, addDays(today, -OPEN_DAYS), to)) {
      if (paid.has(`${p.id} ${date}`)) continue;
      // A loan takes nothing once it is paid off, and only the rest at the end.
      if (loan && !loan.has(date)) continue;
      const amount = (loan ? -(loan.get(date) as number) : amountOn(p, date)) * (leaves ? 1 : -1);
      const late = date < today;
      if (late && !seen) continue;
      dues.push({
        date,
        name: p.name,
        amount,
        plan_id: p.id,
        category_id: p.to_account_id ? null : p.category_id,
        kind: p.kind,
        ...(late ? { overdue: true } : {}),
      });
    }
  }
  return dues.sort((a, b) => a.date.localeCompare(b.date) || a.amount - b.amount);
}

const cell = (): { booked: number; planned: number; living: number } => ({
  booked: 0,
  planned: 0,
  living: 0,
});

/** What living costs per month and category (less than zero), without what is planned as a payment anyway. */
function livingOf(
  db: HouseholdDb,
  book: string,
  today: string,
  living: "pots" | "recent",
): Map<string, number> {
  const month = monthOf(today);
  const out = new Map<string, number>();
  const planned = new Map<string, number>();
  for (const p of plansOf(db, book, today))
    if (!p.paused && p.category_id && !p.to_account_id && p.per_month < 0)
      planned.set(p.category_id, (planned.get(p.category_id) ?? 0) + p.per_month);
  const recent = spending(
    db,
    book,
    `${addMonths(month, -3)}-01`,
    lastDay(addMonths(month, -1)),
    true,
  );
  const average = new Map<string, number>();
  for (const amounts of recent.values())
    for (const [c, amount] of amounts) average.set(c, (average.get(c) ?? 0) + amount / recent.size);
  const income = new Set(
    db
      .all<{ id: string }>(
        `SELECT c.id FROM categories c JOIN groups g ON g.id = c.group_id
         WHERE c.book_id = ? AND g.income = 1`,
        book,
      )
      .map((c) => c.id),
  );
  if (living === "recent") {
    for (const [c, amount] of average) {
      if (income.has(c)) continue;
      const rest = Math.round(amount - (planned.get(c) ?? 0));
      if (rest < 0) out.set(c, rest);
    }
    return out;
  }
  for (const pot of potsOf(db, book, month, today)) {
    if (pot.kind !== "month" || pot.categories.length === 0) continue;
    const fixed = pot.categories.reduce((sum, c) => sum + (planned.get(c) ?? 0), 0);
    const rest = Math.max(0, pot.monthly + fixed);
    // Spread over the categories of the pot the way it was spent lately.
    const weights = pot.categories.map((c) => Math.max(0, -(average.get(c) ?? 0)));
    const all = weights.reduce((a, b) => a + b, 0);
    pot.categories.forEach((c, i) => {
      const share = all > 0 ? (weights[i] as number) / all : 1 / pot.categories.length;
      const amount = Math.round(rest * share);
      if (amount > 0) out.set(c, -amount);
    });
  }
  return out;
}

export interface OutlookOptions {
  readonly from: string;
  readonly months: number;
  readonly living?: "pots" | "recent" | undefined;
  /** An option of a way, laid over the plans. */
  readonly way?: { readonly start: string; readonly months: number; readonly option: WayOption };
}

export function outlookOf(
  db: HouseholdDb,
  book: string,
  today: string,
  { from, months, living: wish, way }: OutlookOptions,
): Outlook {
  const now = monthOf(today);
  const last = addMonths(from, months - 1);
  // A look that starts later still has to walk there from this month.
  const walkFrom = from < now ? from : now;
  const hasPots = potsOf(db, book, now, today).some(
    (p) => p.kind === "month" && p.categories.length > 0 && p.monthly > 0,
  );
  const living = wish ?? (hasPots ? "pots" : "recent");
  const each = livingOf(db, book, today, living);
  const booked = spending(db, book, `${walkFrom}-01`, today, true);
  const income = new Set(
    db
      .all<{ id: string }>(
        "SELECT c.id FROM categories c JOIN groups g ON g.id = c.group_id WHERE c.book_id = ? AND g.income = 1",
        book,
      )
      .map((c) => c.id),
  );
  const balanceAt = (day: string) =>
    db.one<{ sum: number }>(
      `SELECT COALESCE(SUM(t.amount), 0) AS sum FROM transactions t
       WHERE t.account_id IN (SELECT id FROM accounts WHERE book_id = ? AND everyday = 1) AND t.date <= ?`,
      ...[book, day],
    )?.sum ?? 0;
  const daily = new Map(
    db
      .all<{ date: string; amount: number }>(
        `SELECT t.date, SUM(t.amount) AS amount FROM transactions t JOIN accounts a ON a.id = t.account_id
         WHERE t.book_id = ? AND a.everyday = 1 AND t.date BETWEEN ? AND ? GROUP BY t.date`,
        ...[book, `${walkFrom}-01`, today],
      )
      .map((r) => [r.date, r.amount]),
  );
  // Bookings dated in the future are known already, so they count as planned.
  const ahead = db
    .all<{ date: string; name: string; amount: number; category_id: string | null }>(
      `SELECT t.date, t.payee AS name, t.amount, (SELECT category_id FROM parts WHERE transaction_id = t.id LIMIT 1)
         AS category_id FROM transactions t JOIN accounts a ON a.id = t.account_id
       WHERE t.book_id = ? AND a.everyday = 1 AND t.date > ? AND t.date <= ?`,
      ...[book, today, lastDay(last)],
    )
    .map((d): Due => ({ ...d, plan_id: null, kind: "fixed" }));
  const dues = last >= now ? [...openDues(db, book, today, lastDay(last)), ...ahead] : [];
  if (way)
    for (let m = 0; m < way.months; m++) {
      const month = addMonths(way.start, m);
      const amount = wayMonth(way.option, m);
      if (amount !== 0 && month >= now && month <= last)
        dues.push({
          date: `${month}-01` < today ? today : `${month}-01`,
          name: way.option.name,
          amount,
          plan_id: null,
          category_id: null,
          kind: "way",
        });
    }
  const byDay = new Map<string, Due[]>();
  for (const due of dues) {
    // What is overdue comes tomorrow at the latest.
    const day = due.date <= today ? today : due.date;
    byDay.set(day, [...(byDay.get(day) ?? []), due]);
  }

  let balance = balanceAt(addDays(`${walkFrom}-01`, -1));
  const views: MonthView[] = [];
  for (let month = walkFrom; month <= last; month = addMonths(month, 1)) {
    const when = month < now ? "past" : month === now ? "now" : "future";
    const cells: Record<string, ReturnType<typeof cell>> = {};
    const at = (id: string | null) => (cells[id ?? ""] ??= cell());
    const total = { income: cell(), expense: cell() };
    const side = (id: string | null, amount: number) =>
      (id ? income.has(id) : amount > 0) ? total.income : total.expense;
    for (const [c, amount] of month <= now ? (booked.get(month) ?? []) : []) {
      at(c).booked += amount;
      side(c, amount).booked += amount;
    }
    const length = lengthOfMonth(month);
    const first = when === "past" ? length + 1 : when === "now" ? dayOfMonth(today) + 1 : 1;
    const daysLeft = length - first + 1;
    // The rest of this month: what the month allows, less what is spent.
    const perDay: [string, number][] = [];
    if (daysLeft > 0)
      for (const [c, amount] of each) {
        const already = when === "now" ? Math.min(0, booked.get(month)?.get(c) ?? 0) : 0;
        const rest = Math.min(0, amount - already);
        if (rest === 0) continue;
        perDay.push([c, rest]);
        at(c || null).living += rest;
        total.expense.living += rest;
      }
    const livingRest = perDay.reduce((sum, [, amount]) => sum + amount, 0);
    let moved = -balance;
    let flows = 0;
    const days: number[] = [];
    const monthDues: Due[] = [];
    for (let d = 1; d <= length; d++) {
      const day = `${month}-${String(d).padStart(2, "0")}`;
      balance += daily.get(day) ?? 0;
      for (const due of byDay.get(day) ?? []) {
        balance += due.amount;
        monthDues.push(due);
        const plan = due.plan_id !== null && due.category_id === null;
        const between = plan && isTransfer(db, due.plan_id as string);
        if (between) continue;
        at(due.category_id).planned += due.amount;
        side(due.category_id, due.amount).planned += due.amount;
      }
      if (d >= first) {
        const n = d - first;
        balance +=
          Math.round((livingRest * (n + 1)) / daysLeft) - Math.round((livingRest * n) / daysLeft);
      }
      days.push(balance);
    }
    for (const t of [total.income, total.expense]) flows += t.booked + t.planned + t.living;
    moved += balance - flows;
    const relevant = when === "now" ? days.slice(dayOfMonth(today) - 1) : days;
    const low = Math.min(...relevant);
    const lowDay = length - relevant.length + relevant.indexOf(low) + 1;
    if (month >= from)
      views.push({
        month,
        when,
        income: total.income,
        expense: total.expense,
        moved: moved || 0,
        end: balance,
        low,
        low_day: `${month}-${String(lowDay).padStart(2, "0")}`,
        categories: cells satisfies Record<string, Cell>,
        dues: monthDues,
        days,
      });
  }
  return { today, balance: balanceAt(today), living, months: views };
}

const isTransfer = (db: HouseholdDb, plan: string) =>
  db.one("SELECT 1 FROM plans WHERE id = ? AND to_account_id IS NOT NULL", plan) !== undefined;

export function overviewOf(db: HouseholdDb, book: string, today: string): Overview {
  const month = monthOf(today);
  const dues = openDues(db, book, today, addDays(today, 62));
  const accounts = accountsOf(db, book, today).filter((a) => a.everyday && !a.closed);
  const balance = accounts.reduce((sum, a) => sum + a.balance, 0);
  // The next larger income ends the time the money has to last; small ones do not.
  const incomes = dues.filter((d) => d.amount > 0 && d.date > today);
  const largest = Math.max(0, ...incomes.map((d) => d.amount));
  const next = incomes.find((d) => d.amount >= largest / 2) ?? null;
  const until = next ? addDays(next.date, -1) : lastDay(month);
  const before = dues.filter((d) => d.date <= until);
  const due = before.reduce((sum, d) => sum + d.amount, 0);
  // Money set aside in pots is not free, except what the payments above will take out of them.
  const everyday = new Set(accounts.map((a) => a.id));
  let pots = 0;
  for (const pot of potsOf(db, book, month, today)) {
    if (pot.account_id && !everyday.has(pot.account_id)) continue;
    const mine = before
      .filter((d) => d.category_id && pot.categories.includes(d.category_id) && d.amount < 0)
      .reduce((sum, d) => sum - d.amount, 0);
    pots += Math.max(0, pot.left - mine);
  }
  // When the money has to last into the next months, their share of the monthly pots counts too.
  for (let m = addMonths(month, 1); m <= monthOf(until); m = addMonths(m, 1)) {
    const share = m === monthOf(until) ? dayOfMonth(until) / lengthOfMonth(m) : 1;
    for (const pot of potsOf(db, book, m, today)) {
      if (pot.account_id && !everyday.has(pot.account_id)) continue;
      const mine = before
        .filter((d) => monthOf(d.date) === m && d.amount < 0)
        .filter((d) => d.category_id && pot.categories.includes(d.category_id))
        .reduce((sum, d) => sum - d.amount, 0);
      pots += Math.max(0, Math.round(pot.planned * share) - mine);
    }
  }
  const outlook = outlookOf(db, book, today, { from: month, months: 2 });
  const end = addDays(today, 31);
  let low = { date: today, amount: outlook.balance };
  for (const m of outlook.months)
    m.days.forEach((amount, i) => {
      const date = addDays(`${m.month}-01`, i);
      if (date >= today && date <= end && amount < low.amount) low = { date, amount };
    });
  const loose = looseEnds(db, book);
  const count = (where: string) =>
    db.one<{ n: number }>(
      `SELECT COUNT(*) AS n FROM transactions t WHERE t.book_id = ? AND ${where}`,
      book,
    )?.n ?? 0;
  return {
    today,
    free: {
      amount: balance + due - pots,
      until,
      balance,
      dues: due,
      pots,
      income: next ? { date: next.date, name: next.name, amount: next.amount } : null,
    },
    dues: dues.filter((d) => d.date <= addDays(today, 31)),
    low,
    overdraft: accounts.reduce((sum, a) => sum + a.overdraft, 0),
    todo: {
      uncategorised: count(UNCATEGORISED),
      entered: count("t.state = 'entered' AND t.covers_id IS NULL"),
      transfers: loose.transfers.length,
      purchases: loose.purchases.length,
      refunds: refundProposals(db, book).length,
    },
    refunds: openRefunds(db, book).map((r) => ({
      ...{ id: r.id, date: r.date, payee: r.payee || r.note, from: r.owed_by },
      left: r.owed - r.received,
    })),
    last: accounts.reduce<string | null>(
      (l, a) => (a.last && (!l || a.last > l) ? a.last : l),
      null,
    ),
  };
}

/** What everything is worth at the end of each month, by account. */
export function wealthOf(db: HouseholdDb, book: string, today: string, months: number) {
  const now = monthOf(today);
  const accounts = accountsOf(db, book, today);
  const first = db.one<{ first: string | null }>(
    "SELECT MIN(date) AS first FROM transactions WHERE book_id = ?",
    book,
  )?.first;
  const span = first ? Math.min(months, monthsBetween(monthOf(first), now) + 1) : 1;
  // Read once and added up month by month, however far back it goes.
  const moves = db.all<{ account_id: string; month: string; sum: number }>(
    `SELECT account_id, substr(date, 1, 7) AS month, SUM(amount) AS sum FROM transactions
     WHERE account_id IN (SELECT id FROM accounts WHERE book_id = ?) AND date <= ?
     GROUP BY 1, 2 ORDER BY 2`,
    ...[book, today],
  );
  const held = new Map<string, number>();
  let at = 0;
  return Array.from({ length: Math.max(1, span) }, (_, i) => {
    const month = addMonths(now, i - Math.max(1, span) + 1);
    for (; (moves[at]?.month ?? "9999") <= month; at++) {
      const { account_id, sum } = moves[at] as (typeof moves)[0];
      held.set(account_id, (held.get(account_id) ?? 0) + sum);
    }
    return {
      month,
      accounts: Object.fromEntries(accounts.map((a) => [a.id, held.get(a.id) ?? 0])),
    };
  });
}

/** Payments that come back regularly in the bookings but are not planned yet. */
export function findRegular(
  db: HouseholdDb,
  book: string,
  today: string,
  nameOf: (payee: string) => string,
) {
  const planned = plansIn(db, book);
  type Hit = {
    date: string;
    amount: number;
    payee: string;
    account_id: string;
    category_id: string | null;
  };
  const groups = new Map<string, Hit[]>();
  const names = new Map<string, string>();
  for (const t of db.all<Hit>(
    `SELECT t.date, t.amount, t.payee, t.account_id,
       (SELECT category_id FROM parts WHERE transaction_id = t.id ORDER BY position LIMIT 1) AS category_id
     FROM transactions t WHERE t.book_id = ? AND t.kind = 'normal' AND t.plan_id IS NULL AND t.payee <> ''
       AND t.date >= ? ORDER BY t.date`,
    ...[book, addDays(today, -800)],
  )) {
    let name = names.get(t.payee);
    if (name === undefined) names.set(t.payee, (name = nameOf(t.payee)));
    if (!name) continue;
    const key = `${t.account_id} ${Math.sign(t.amount)} ${name}`;
    const group = groups.get(key);
    if (group) group.push(t);
    else groups.set(key, [t]);
  }
  const found = [];
  for (const hits of groups.values()) {
    const latest = hits.at(-1) as Hit;
    // Several amounts to the same name (two contracts, or shopping) are told apart by the amount.
    const same = hits.filter(
      (h) => Math.abs(h.amount - latest.amount) <= Math.abs(latest.amount) * 0.1,
    );
    if (same.length < 3) continue;
    const gaps = same
      .slice(1)
      .map((h, i) => (Date.parse(h.date) - Date.parse((same[i] as Hit).date)) / 86_400_000)
      .sort((a, b) => a - b);
    const middle = gaps[Math.floor(gaps.length / 2)] as number;
    const rhythm = (
      [
        ["month", 1, 26, 35],
        ["month", 3, 84, 98],
        ["month", 6, 175, 190],
        ["year", 1, 355, 375],
      ] as const
    ).find(([, , min, max]) => middle >= min && middle <= max);
    if (!rhythm) continue;
    const [unit, every, min, max] = rhythm;
    if (gaps.filter((g) => g >= min - 4 && g <= max + 4).length < gaps.length * 0.7) continue;
    if (Date.parse(today) - Date.parse(latest.date) > (max + 10) * 86_400_000) continue;
    if (
      planned.some(
        (p) =>
          p.account_id === latest.account_id &&
          Math.abs(priceOn(p, latest.date) - latest.amount) <= Math.abs(latest.amount) * 0.15 &&
          nameOf(p.name) !== "" &&
          (nameOf(latest.payee).includes(nameOf(p.name)) ||
            nameOf(p.name).includes(nameOf(latest.payee))),
      )
    )
      continue;
    found.push({
      name: latest.payee,
      account_id: latest.account_id,
      category_id: latest.category_id,
      amount: latest.amount,
      unit,
      every,
      start: latest.date,
      seen: same.length,
    });
  }
  return found.sort((a, b) => a.amount - b.amount);
}
