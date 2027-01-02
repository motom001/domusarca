/** Bookings: one row each, whatever they are split into, with their parts below. */
import { addDays, daysBetween, occurrences, type Unit } from "../../shared/dates.ts";
import type { Part, Transaction } from "../../shared/model.ts";
import { amountOn, type Price } from "../../shared/plans.ts";
import { splitAmount, type PartMode } from "../../shared/money.ts";
import { newId, type Edit, type HouseholdDb, type Row } from "./db.ts";
import { Refused } from "./fields.ts";

type Bare = Omit<Transaction, "parts" | "purchase" | "debit" | "refunds">;

const PART_COLUMNS = "id, category_id, amount, mode, share, note";
const COLUMNS =
  "id, account_id, date, amount, payee, note, kind, state, source, transfer_id, plan_id, plan_date, created_by, covers_id, rule_id, owed, owed_by, refunds_id";

export interface PartGiven {
  readonly category_id: string | null;
  readonly mode: PartMode;
  readonly amount?: number | undefined;
  readonly share?: number | undefined;
  readonly note?: string | undefined;
}

export interface Filter {
  readonly account?: string | undefined;
  /** With everything below it, unless `direct`. */
  readonly category?: string | undefined;
  readonly direct?: boolean | undefined;
  readonly group?: string | undefined;
  readonly pot?: string | undefined;
  readonly plan?: string | undefined;
  readonly from?: string | undefined;
  readonly to?: string | undefined;
  /** Words in payee, note or parts; an amount finds the amount. */
  readonly q?: string | undefined;
  readonly amount?: number | undefined;
  readonly only?: "uncategorised" | "entered" | "split" | "owed" | undefined;
  readonly limit?: number | undefined;
  readonly offset?: number | undefined;
}

export function withParts(db: HouseholdDb, rows: readonly Bare[]): Transaction[] {
  if (rows.length === 0) return [];
  const parts = new Map<string, Part[]>();
  const ids = JSON.stringify(rows.map((r) => r.id));
  for (const { transaction_id, ...part } of db.all<Part & { transaction_id: string }>(
    `SELECT ${PART_COLUMNS}, transaction_id FROM parts
     WHERE transaction_id IN (SELECT value FROM json_each(?)) ORDER BY position`,
    ids,
  )) {
    const list = parts.get(transaction_id);
    if (list) list.push(part);
    else parts.set(transaction_id, [part]);
  }
  const debits = new Map(
    db
      .all<NonNullable<Transaction["debit"]> & { covers_id: string }>(
        `SELECT d.id, d.account_id, d.date, d.state, d.covers_id FROM transactions d
         JOIN transactions p ON p.id = d.covers_id AND p.account_id <> d.account_id
         WHERE d.covers_id IN (SELECT value FROM json_each(?))`,
        ids,
      )
      .map(({ covers_id, ...debit }) => [covers_id, debit]),
  );
  const covered = rows.flatMap((r) => (r.covers_id ? [r.covers_id] : []));
  const purchases = new Map(
    (covered.length === 0
      ? []
      : db.all<NonNullable<Transaction["purchase"]>>(
          "SELECT id, account_id, payee, note FROM transactions WHERE id IN (SELECT value FROM json_each(?))",
          JSON.stringify(covered),
        )
    ).map((p) => [p.id, p]),
  );
  const refunds = new Map<string, { id: string; date: string; amount: number }[]>();
  if (rows.some((r) => r.owed !== null))
    for (const { refunds_id, ...r } of db.all<{
      id: string;
      date: string;
      amount: number;
      refunds_id: string;
    }>(
      `SELECT id, date, amount, refunds_id FROM transactions
       WHERE refunds_id IN (SELECT value FROM json_each(?)) ORDER BY date, id`,
      ids,
    ))
      refunds.set(refunds_id, [...(refunds.get(refunds_id) ?? []), r]);
  return rows.map((r) => ({
    ...r,
    refunds: refunds.get(r.id) ?? [],
    purchase: (r.covers_id && purchases.get(r.covers_id)) || null,
    debit: debits.get(r.id) ?? null,
    parts: parts.get(r.id) ?? [],
  }));
}

/** The ids of a category and of all below it. */
const BELOW = `WITH RECURSIVE tree (id) AS (
  VALUES (?) UNION SELECT c.id FROM categories c JOIN tree ON c.parent_id = tree.id) SELECT id FROM tree`;

export function findTransactions(db: HouseholdDb, book: string, filter: Filter) {
  const where = ["t.book_id = ?"];
  const values: (string | number)[] = [book];
  const and = (text: string, ...v: (string | number)[]) => {
    where.push(text);
    values.push(...v);
  };
  if (filter.account) and("t.account_id = ?", filter.account);
  // What covers a purchase stands behind it; only the list of the bank account shows the debit.
  if (filter.account) and("(p.account_id IS NULL OR p.account_id <> t.account_id)");
  else and("t.covers_id IS NULL");
  if (filter.plan) and("t.plan_id = ?", filter.plan);
  if (filter.from) and("t.date >= ?", filter.from);
  if (filter.to) and("t.date <= ?", filter.to);
  const which = filter.category
    ? { where: `c.id IN (${filter.direct ? "?" : BELOW})`, value: filter.category }
    : filter.group
      ? { where: "c.group_id = ?", value: filter.group }
      : filter.pot
        ? { where: "c.pot_id = ?", value: filter.pot }
        : null;
  if (which)
    and(
      `t.id IN (SELECT p.transaction_id FROM parts p JOIN categories c ON c.id = p.category_id
        WHERE ${which.where})`,
      which.value,
    );
  if (filter.only === "uncategorised")
    and(
      `t.id IN (SELECT t.id FROM transactions t INDEXED BY transactions_normal
        WHERE t.book_id = ? AND ${UNCATEGORISED})`,
      book,
    );
  if (filter.only === "entered") and("t.state = 'entered'");
  if (filter.only === "owed")
    and("t.owed > (SELECT COALESCE(SUM(amount), 0) FROM transactions r WHERE r.refunds_id = t.id)");
  if (filter.only === "split") and("(SELECT COUNT(*) FROM parts WHERE transaction_id = t.id) > 1");
  for (const word of (filter.q ?? "").split(/\s+/u).filter(Boolean).slice(0, 8)) {
    const like = `%${word.replace(/[\\%_]/gu, "\\$&")}%`;
    and(
      `(t.payee LIKE ? ESCAPE '\\' OR t.note LIKE ? ESCAPE '\\' OR p.payee LIKE ? ESCAPE '\\' OR ABS(t.amount) = ?
        OR EXISTS (SELECT 1 FROM parts p LEFT JOIN categories c ON c.id = p.category_id
          WHERE p.transaction_id = t.id AND (p.note LIKE ? ESCAPE '\\' OR c.name LIKE ? ESCAPE '\\')))`,
      ...[like, like, like, filter.amount ?? -1, like, like],
    );
  }
  // The purchase behind a booking is only looked up where a condition asks for it.
  const behind = filter.account || filter.q ? "LEFT JOIN transactions p ON p.id = t.covers_id" : "";
  const from = `FROM transactions t ${behind} WHERE ${where.join(" AND ")}`;
  const { count, sum } = db.one<{ count: number; sum: number | null }>(
    `SELECT COUNT(*) AS count, SUM(t.amount) AS sum ${from}`,
    ...values,
  ) ?? { count: 0, sum: 0 };
  if (count === 0) return { count, sum: 0, fitting: 0, transactions: [] };
  const rows = db.all<Bare>(
    `SELECT ${COLUMNS.replace(/\w+/gu, "t.$&")} ${from} ORDER BY t.date DESC, t.created_at DESC, t.id LIMIT ? OFFSET ?`,
    ...[...values, filter.limit ?? 100, filter.offset ?? 0],
  );
  // Of a split booking only a part may fit, and sums by category count only that.
  const fitting =
    which === null
      ? (sum ?? 0)
      : (db.one<{ sum: number | null }>(
          `SELECT SUM(own.amount) AS sum FROM parts own JOIN categories c ON c.id = own.category_id
           JOIN transactions t ON t.id = own.transaction_id ${behind}
           WHERE ${which.where} AND ${where.join(" AND ")}`,
          ...[which.value, ...values],
        )?.sum ?? 0);
  return { count, sum: sum ?? 0, fitting, transactions: withParts(db, rows) };
}

/** A normal booking with at least one part without a category, or without any part. */
export const UNCATEGORISED = `t.kind = 'normal' AND (
  NOT EXISTS (SELECT 1 FROM parts WHERE transaction_id = t.id)
  OR EXISTS (SELECT 1 FROM parts WHERE transaction_id = t.id AND category_id IS NULL))`;

export function getTransaction(db: HouseholdDb, book: string, id: string): Transaction {
  const row = db.one<Bare>(
    `SELECT ${COLUMNS} FROM transactions WHERE id = ? AND book_id = ?`,
    ...[id, book],
  );
  if (!row) throw new Refused("not-found", null, 404);
  return withParts(db, [row])[0] as Transaction;
}

/** Replaces the parts of a booking; they always add up to its amount. */
export function putParts(
  db: HouseholdDb,
  edit: Edit,
  transaction: { readonly id: string; readonly amount: number },
  given: readonly PartGiven[],
) {
  const parts = given.map((p) => ({ ...p, amount: p.amount ?? null, share: p.share ?? null }));
  let amounts: readonly number[] = [];
  if (parts.length > 0) {
    const split = splitAmount(transaction.amount, parts);
    if (typeof split === "string") throw new Refused(`split-${split}`, "parts");
    amounts = split;
  }
  const old = db.all<{ id: string }>(
    "SELECT id FROM parts WHERE transaction_id = ? ORDER BY position",
    transaction.id,
  );
  parts.forEach((p, i) =>
    edit.put("parts", {
      id: old[i]?.id ?? newId(),
      transaction_id: transaction.id,
      position: i,
      category_id: p.category_id,
      amount: amounts[i] as number,
      mode: p.mode,
      share: p.mode === "percent" ? p.share : null,
      note: p.note ?? "",
    }),
  );
  for (const { id } of old.slice(parts.length)) edit.remove("parts", id);
}

/** After the amount changed: percentages and the rest follow, fixed amounts stay when it still adds up. */
export function resplit(db: HouseholdDb, edit: Edit, t: Transaction, amount: number) {
  const only = t.parts.length === 1;
  putParts(
    db,
    edit,
    { id: t.id, amount },
    t.parts.map((p) => ({
      category_id: p.category_id,
      note: p.note,
      mode: only ? "rest" : p.mode,
      amount: p.amount,
      share: p.share ?? undefined,
    })),
  );
}

export function removeTransaction(db: HouseholdDb, edit: Edit, t: Transaction) {
  const ids = [t.id];
  if (t.transfer_id && db.one("SELECT 1 FROM transactions WHERE id = ?", t.transfer_id))
    ids.push(t.transfer_id);
  for (const id of ids) {
    for (const p of db.all<{ id: string }>("SELECT id FROM parts WHERE transaction_id = ?", id))
      edit.remove("parts", p.id);
    edit.remove("transactions", id);
  }
}

/** How long a planned payment without a booking still counts as open. */
export const OPEN_DAYS = 10;

export interface PlanRow {
  id: string;
  name: string;
  account_id: string;
  to_account_id: string | null;
  category_id: string | null;
  amount: number;
  prices: readonly Price[];
  last_amount: number | null;
  kind: "fixed" | "installment" | "estimate";
  unit: Unit;
  every: number;
  start: string;
  end: string | null;
  paused: number;
  note: string;
  source_id: string | null;
}

export const plansIn = (db: HouseholdDb, book: string): PlanRow[] =>
  db
    .all<Omit<PlanRow, "prices"> & { prices: string }>(
      "SELECT * FROM plans WHERE book_id = ? ORDER BY paused, name",
      book,
    )
    .map((p) => ({ ...p, prices: JSON.parse(p.prices) as Price[] }));
export const activePlans = (db: HouseholdDb, book: string) =>
  plansIn(db, book).filter((p) => p.paused === 0);

/** Small letters and figures only, without accents and marks. */
export const plain = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
/** The first telling words of a name: banks add branches, dates and numbers behind it. */
export const sameName = (a: string, b: string) => {
  const [x, y] = [plain(a), plain(b)];
  if (!x || !y) return false;
  if (x.includes(y) || y.includes(x)) return true;
  const telling = new Set(x.split(" ").filter((w) => w.length > 3 && !/^\d+$/u.test(w)));
  return y.split(" ").some((w) => telling.has(w));
};
export const nameKey = (s: string) =>
  plain(s)
    .split(" ")
    .filter((w) => !/\d/u.test(w))
    .slice(0, 3)
    .join(" ");

export interface PlanMatch {
  readonly plan_id: string;
  readonly plan_date: string;
  readonly name: string;
  readonly category_id: string | null;
  readonly to_account_id: string | null;
}

/**
 * The planned payment a booking fulfils: same account and direction, nearly the same amount, within a week of
 * the day, and the same name. Without a matching name the amount must be exact and no round one: many things cost 100 euros.
 */
export function matchPlan(
  db: HouseholdDb,
  plans: readonly PlanRow[],
  t: { account_id: string; date: string; amount: number; payee: string; note: string },
): PlanMatch | null {
  let best: { plan: PlanRow; date: string; far: number } | null = null;
  for (const plan of plans) {
    if (plan.account_id !== t.account_id || Math.sign(plan.amount) !== Math.sign(t.amount))
      continue;
    const named = sameName(`${t.payee} ${t.note}`, plan.name);
    for (const date of occurrences(plan, addDays(t.date, -7), addDays(t.date, 7))) {
      const amount = amountOn(plan, date);
      const off = Math.abs(amount - t.amount) / Math.max(1, Math.abs(amount));
      if (off > (plan.kind === "estimate" ? 0.4 : 0.15)) continue;
      if (!named && (off > 0 || t.amount % 500 === 0)) continue;
      const far = Math.abs(daysBetween(date, t.date)) + off * 100;
      if (best && best.far <= far) continue;
      if (db.one("SELECT 1 FROM transactions WHERE plan_id = ? AND plan_date = ?", plan.id, date))
        continue;
      best = { plan, date, far };
    }
  }
  return best
    ? {
        plan_id: best.plan.id,
        plan_date: best.date,
        name: best.plan.name,
        category_id: best.plan.category_id,
        to_account_id: best.plan.to_account_id,
      }
    : null;
}

/**
 * An instalment that left the everyday account lowers the loan too. Loans rarely come as files of their own,
 * so the booking becomes a transfer with its other half; if that half is already there, it is left to be paired.
 */
export function payLoan(
  db: HouseholdDb,
  edit: Edit,
  row: Row & { id: string; date: string; amount: number },
  plan: PlanMatch | null,
): boolean {
  const loan = plan?.to_account_id;
  if (!loan || !db.one("SELECT 1 FROM accounts WHERE id = ? AND kind = 'loan'", loan)) return false;
  const there = db.one(
    `SELECT 1 FROM transactions WHERE account_id = ? AND amount = ? AND kind = 'normal'
     AND date BETWEEN ? AND ?`,
    ...[loan, -row.amount, addDays(row.date, -4), addDays(row.date, 4)],
  );
  if (there) return false;
  const other = newId();
  edit.put("transactions", { ...row, kind: "transfer", transfer_id: other });
  edit.put("transactions", {
    ...row,
    ...{ id: other, account_id: loan, amount: -row.amount, kind: "transfer", transfer_id: row.id },
    // Without an id of a file, so that a file of the loan can still be joined with it.
    ...{ state: "booked", source: "manual", source_id: null, plan_id: null, plan_date: null },
  });
  return true;
}

/** The categories used last for each name, to suggest them for new bookings. Splits teach nothing. */
export function habits(db: HouseholdDb, book: string): Map<string, string> {
  const known = new Map<string, string>();
  for (const r of db.all<{ payee: string; category_id: string }>(
    // CROSS JOIN keeps the order: from the newest booking back, and no further than needed.
    `SELECT t.payee, p.category_id FROM transactions t INDEXED BY transactions_day
     CROSS JOIN parts p ON p.transaction_id = t.id
     CROSS JOIN categories c ON c.id = p.category_id AND c.hidden = 0
     WHERE t.book_id = ? AND t.kind = 'normal' AND t.payee <> ''
       AND NOT EXISTS (SELECT 1 FROM parts o WHERE o.transaction_id = t.id AND o.id <> p.id)
     ORDER BY t.date DESC LIMIT 5000`,
    book,
  )) {
    const key = nameKey(r.payee);
    if (key && !known.has(key)) known.set(key, r.category_id);
  }
  return known;
}

/** Two bookings of different accounts that look like one transfer between them. */
export function transferPairs(db: HouseholdDb, book: string) {
  const pairs = db.all<{ out_id: string; in_id: string }>(
    `SELECT o.id AS out_id, i.id AS in_id FROM transactions o JOIN transactions i
       ON i.book_id = o.book_id AND i.amount = -o.amount AND i.account_id <> o.account_id
       AND i.date BETWEEN date(o.date, '-4 days') AND date(o.date, '+4 days')
     WHERE o.book_id = ? AND o.amount < 0 AND o.kind = 'normal' AND i.kind = 'normal'
       AND o.date >= date('now', '-400 days')
       AND NOT EXISTS (SELECT 1 FROM parts WHERE transaction_id IN (o.id, i.id) AND category_id IS NOT NULL)
     ORDER BY o.date DESC, ABS(julianday(i.date) - julianday(o.date)) LIMIT 200`,
    book,
  );
  const used = new Set<string>();
  return pairs
    .filter(({ out_id, in_id }) => {
      if (used.has(out_id) || used.has(in_id)) return false;
      used.add(out_id).add(in_id);
      return true;
    })
    .map(({ out_id, in_id }) => ({
      out: getTransaction(db, book, out_id),
      in: getTransaction(db, book, in_id),
    }));
}
