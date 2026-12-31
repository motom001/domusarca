/**
 * Moves an export of Actual into a book. Every row it makes remembers where it came from (`source_id`), so a
 * second run adds only what is new and leaves alone what people changed or removed here since.
 */
import {
  addDays,
  addMonths,
  daysBetween,
  monthOf,
  occurrences,
  type Rhythm,
} from "../../shared/dates.ts";
import { EVERYDAY, type AccountKind } from "../../shared/model.ts";
import type { ActualReport } from "../../shared/actual.ts";
import { newId, type HouseholdDb, type Row } from "../household/db.ts";
import { potsOf } from "../household/figures.ts";
import { activePlans, matchPlan, type PlanRow } from "../household/transactions.ts";
import type { ActualAccount, ActualBook, ActualBooking } from "./actual-file.ts";
import { rhythmsOf } from "./actual-schedule.ts";

const PREFIX = "actual:";
const key = (id: string) => PREFIX + id;
type Whole = Row & { id: string };
type SourceTable = "accounts" | "groups" | "pots" | "categories" | "plans" | "transactions";

/** Actual does not know kinds of accounts, so the name has to tell. People can change it afterwards. */
const KINDS: readonly (readonly [RegExp, AccountKind])[] = [
  [/kredit(?!karte)|darlehen|\bloan|mortgage|hypothek|baufinanz/iu, "loan"],
  [/paypal|bezahldienst|payment service/iu, "wallet"],
  [/kreditkarte|credit ?card|\bvisa\b|master ?card|\bamex\b/iu, "card"],
  [/depot|\betfs?\b|aktien|wertpapier|stocks?\b|broker|invest/iu, "depot"],
  [/bitcoin|crypto|krypto|\bbtc\b/iu, "crypto"],
  [/spar(?!kasse)|tagesgeld|festgeld|savings|rücklage|notgroschen/iu, "savings"],
  [/\bbar\b|bargeld|\bcash\b|portemonnaie|geldbeutel|wallet|haushaltskasse/iu, "cash"],
];
export const kindOf = ({ name, off }: Pick<ActualAccount, "name" | "off">): AccountKind =>
  KINDS.find(([words]) => words.test(name))?.[1] ?? (off ? "other" : "giro");

/** One booking here. A part of a split that is a transfer becomes a booking of its own. */
interface Item {
  readonly from: ActualBooking;
  readonly amount: number;
  readonly parts: readonly { category: string | null; amount: number; note: string }[];
  /** This part belongs to a split that came over in an earlier run. */
  readonly parent: string | null;
}

export interface ImportOptions {
  readonly by: string;
  readonly today: string;
}

/** Runs inside one change of the history, so all of it can be taken back at once. */
export function importActual(
  db: HouseholdDb,
  book: string,
  actual: ActualBook,
  { by, today }: ImportOptions,
): { report: ActualReport; change: string | null } {
  const month = monthOf(today);
  const added = { accounts: 0, categories: 0, transactions: 0, plans: 0, pots: 0 };
  const hints = new Map<ActualReport["hints"][number]["what"], string[]>();
  const hint = (what: ActualReport["hints"][number]["what"], name: string) =>
    hints.set(what, [...(hints.get(what) ?? []), name]);
  let known = 0;

  // What is here already, and what somebody removed here: that does not come back.
  const here = (table: SourceTable) =>
    new Map(
      db
        .all<{ id: string; source_id: string }>(
          `SELECT id, source_id FROM ${table} WHERE book_id = ? AND source_id LIKE '${PREFIX}%'`,
          book,
        )
        .map((r) => [r.source_id.slice(PREFIX.length), r.id]),
    );
  const accounts = here("accounts");
  const groups = here("groups");
  const categories = here("categories");
  const plans = here("plans");
  const pots = here("pots");
  const transactions = here("transactions");
  const present = {
    ...{ accounts, groups, categories, plans, pots, transactions },
  } satisfies Record<SourceTable, Map<string, string>>;
  const removed = new Set(
    db
      .all<{ tbl: SourceTable; source: string }>(
        `SELECT DISTINCT r.tbl, json_extract(r.before, '$.source_id') AS source
         FROM change_rows r JOIN changes c ON c.id = r.change_id
         WHERE c.book_id = ? AND c.undone = 0 AND json_extract(r.before, '$.source_id') LIKE '${PREFIX}%'`,
        book,
      )
      .map(({ tbl, source }) => ({ tbl, id: source.slice(PREFIX.length) }))
      .filter(({ tbl, id }) => !present[tbl]?.has(id))
      .map(({ tbl, id }) => `${tbl} ${id}`),
  );
  const isNew = (table: SourceTable, id: string) =>
    !present[table].has(id) && !removed.has(`${table} ${id}`);
  const before = db.one<{ at: string | null }>(
    "SELECT MAX(at) AS at FROM changes WHERE book_id = ? AND what = 'imports.actual' AND undone = 0",
    book,
  )?.at;
  const next = (table: SourceTable) =>
    (db.one<{ n: number | null }>(`SELECT MAX(position) AS n FROM ${table} WHERE book_id = ?`, book)
      ?.n ?? -1) + 1;

  const alive = new Map(
    actual.bookings.flatMap((b) => [b, ...b.children]).map((b) => [b.id, b] as const),
  );
  const isTransfer = (b: ActualBooking) => {
    const other = b.partner ? alive.get(b.partner) : undefined;
    return (
      other !== undefined &&
      other.partner === b.id &&
      other.account !== b.account &&
      other.amount === -b.amount &&
      other.children.length === 0 &&
      b.children.length === 0
    );
  };
  const items = actual.bookings.flatMap((b) => itemsOf(b, isTransfer));
  const fresh = new Map<string, Item & { id: string }>();
  for (const item of items) {
    const sid = item.from.id;
    // Split only after it came over: the whole is here, so its parts must not count twice.
    const counted =
      item.parent !== null && !isNew("transactions", item.parent) && isNew("transactions", sid);
    if (!isNew("transactions", sid)) known++;
    else if (!counted) fresh.set(sid, { ...item, id: newId() });
  }

  const { change } = db.change(book, by, "imports.actual", actual.name, (edit) => {
    // Accounts, groups and categories
    let position = next("accounts");
    const inUse = new Set([...fresh.values()].map((i) => i.from.account));
    for (const a of actual.accounts) {
      if (accounts.has(a.id) || (!isNew("accounts", a.id) && !inUse.has(a.id))) continue;
      const id = newId();
      const kind = kindOf(a);
      accounts.set(a.id, id);
      added.accounts++;
      edit.put("accounts", {
        ...{ id, name: a.name.slice(0, 80), kind, source_id: key(a.id), position: position++ },
        ...{ everyday: !a.off && EVERYDAY.includes(kind) ? 1 : 0, closed: a.closed ? 1 : 0 },
      });
    }
    position = next("groups");
    for (const g of actual.groups) {
      if (!isNew("groups", g.id)) continue;
      const id = newId();
      groups.set(g.id, id);
      edit.put("groups", {
        ...{ id, name: g.name.slice(0, 80), income: g.income ? 1 : 0 },
        ...{ position: position++, source_id: key(g.id) },
      });
    }
    // "Starting Balances" is a category in Actual; here an opening balance needs none.
    const uses = new Map<string, { openings: number; others: number }>();
    for (const b of alive.values())
      if (b.category) {
        const use = uses.get(b.category) ?? { openings: 0, others: 0 };
        if (b.opening) use.openings++;
        else use.others++;
        uses.set(b.category, use);
      }
    position = next("categories");
    for (const c of actual.categories) {
      const use = uses.get(c.id);
      const group = groups.get(c.group);
      if (!group || !isNew("categories", c.id)) continue;
      if (c.income && use && use.openings > 0 && use.others === 0) continue;
      const id = newId();
      categories.set(c.id, id);
      added.categories++;
      edit.put("categories", {
        ...{ id, group_id: group, name: c.name.slice(0, 80), hidden: c.hidden ? 1 : 0 },
        ...{ position: position++, source_id: key(c.id) },
      });
    }

    // Planned payments, before the bookings that fulfil them
    const usual = new Map<string, string>();
    for (const b of actual.bookings)
      if (b.category) for (const by of [b.schedule, b.payeeId]) if (by) usual.set(by, b.category);
    for (const s of actual.schedules) {
      const label = (s.name || s.payee || "?").slice(0, 110);
      const rhythms = rhythmsOf(s.date);
      const single = rhythms?.list.length === 1;
      const ids = rhythms?.list.map((_, i) => (single ? s.id : `${s.id}/${i + 1}`)) ?? [];
      if (s.completed || (ids.length > 0 && !ids.some((id) => isNew("plans", id)))) continue;
      const account = s.account && accounts.get(s.account);
      const to = s.to ? accounts.get(s.to) : null;
      if (!rhythms || !account || s.amount === 0 || to === undefined || to === account) {
        hint("schedule-left", label);
        continue;
      }
      if (rhythms.rough) hint("schedule-rough", label);
      const category = s.category ?? usual.get(s.id) ?? (s.payeeId && usual.get(s.payeeId));
      // Money that comes in from another account leaves that one.
      const turned = to !== null && s.amount > 0;
      rhythms.list.forEach((rhythm, i) => {
        const sid = ids[i] as string;
        if (!isNew("plans", sid)) return;
        const id = newId();
        plans.set(sid, id);
        added.plans++;
        edit.put("plans", {
          ...{ id, name: single ? label : `${label} (${i + 1})`, source_id: key(sid) },
          ...{ account_id: turned ? to : account, to_account_id: turned ? account : to },
          category_id: to ? null : ((category && categories.get(category)) ?? null),
          amount: turned ? -s.amount : s.amount,
          kind: s.vague ? "estimate" : rhythm.end ? "installment" : "fixed",
          ...{ unit: rhythm.unit, every: rhythm.every, start: rhythm.start },
          end: rhythm.end ?? null,
        });
      });
    }

    // Bookings
    const bySchedule = new Map<string, PlanRow[]>();
    for (const p of db.all<PlanRow>("SELECT * FROM plans WHERE book_id = ?", book)) {
      const from = String(p.source_id ?? "");
      if (!from.startsWith(PREFIX)) continue;
      const schedule = from.slice(PREFIX.length).split("/")[0] as string;
      bySchedule.set(schedule, [...(bySchedule.get(schedule) ?? []), p]);
    }
    const paid = new Set(
      db
        .all<{ plan_id: string; plan_date: string }>(
          "SELECT plan_id, plan_date FROM transactions WHERE book_id = ? AND plan_id IS NOT NULL",
          book,
        )
        .map((t) => `${t.plan_id} ${t.plan_date}`),
    );
    const active = activePlans(db, book);
    const bank = new Set(actual.bookings.filter((b) => b.fromBank).map((b) => b.account));
    const names = new Map(actual.categories.map((c) => [c.id, c.name]));
    // Bookings of one day keep the order they have in Actual.
    const now = Date.now() - fresh.size;
    let nr = 0;
    for (const item of fresh.values()) {
      const { from, id, amount } = item;
      const row = {
        ...{ id, account_id: accounts.get(from.account) as string, date: from.date, amount },
        ...{ payee: from.payee.slice(0, 200), note: from.note.slice(0, 1000) },
        ...{ kind: from.opening ? "opening" : "normal", source: "actual", source_id: key(from.id) },
        // Not confirmed by the bank yet, and lately enough that the bank may still send it.
        state:
          !from.cleared && bank.has(from.account) && from.date >= addDays(today, -30)
            ? "entered"
            : "booked",
        ...{ created_by: by, created_at: new Date(now + nr++).toISOString() },
      };
      added.transactions++;
      if (item.parent) hint("split-transfer", from.payee);

      const plan = from.schedule
        ? nearest(bySchedule.get(from.schedule) ?? [], row, paid)
        : from.date >= addDays(today, -20) && !isTransfer(from) && !from.opening
          ? matchPlan(db, active, row)
          : null;
      const planned = plan ? { plan_id: plan.plan_id, plan_date: plan.plan_date } : {};
      if (plan) paid.add(`${plan.plan_id} ${plan.plan_date}`);

      const partner = isTransfer(from) ? (from.partner as string) : null;
      const other = partner && transferTo(db, book, fresh, transactions, partner, amount);
      if (other) {
        const name = from.category && names.get(from.category);
        if (name) hint("transfer-category", name);
        edit.put("transactions", {
          ...{ ...row, ...planned, kind: "transfer", transfer_id: other.id },
          note: name ? [row.note, name].filter(Boolean).join(" · ") : row.note,
        });
        if (other.old) {
          // It came over alone in an earlier run and got its other half in Actual since.
          for (const p of db.all<{ id: string }>(
            "SELECT id FROM parts WHERE transaction_id = ?",
            other.id,
          ))
            edit.remove("parts", p.id);
          edit.put("transactions", { ...other.old, kind: "transfer", transfer_id: id });
        }
        continue;
      }
      edit.put("transactions", { ...row, ...planned });
      if (from.opening) continue;
      const split = item.parts.length > 1;
      item.parts.forEach((p, i) => {
        const category = (p.category && categories.get(p.category)) ?? null;
        if (!split && !category && !p.note) return;
        edit.put("parts", {
          ...{ id: newId(), transaction_id: id, position: i, category_id: category },
          ...{ amount: p.amount, mode: split ? "amount" : "rest", note: p.note.slice(0, 200) },
        });
      });
    }

    // Budgets become pots, one for each category
    position = next("pots");
    const spent = spentInActual(actual);
    for (const c of actual.categories) {
      const id = categories.get(c.id);
      const months = actual.budgets.get(c.id);
      if (!id || !months) continue;
      const put = (pot: string, m: string, amount: number) =>
        edit.put("pot_months", { id: `${pot}:${m}`, pot_id: pot, month: m, amount });
      const old = pots.get(c.id);
      if (old) {
        // Only months that were budgeted since the last run.
        const { monthly } = db.row("pots", book, old) as Row;
        for (const [m, { amount }] of months)
          if (
            before &&
            m > monthOf(before) &&
            amount !== 0 &&
            amount !== monthly &&
            !db.row("pot_months", book, `${old}:${m}`)
          )
            put(old, m, amount);
        continue;
      }
      const budgeted = [...months].filter(([, b]) => b.amount !== 0).map(([m]) => m);
      const category = db.row("categories", book, id) as Whole;
      if (c.income || c.hidden || budgeted.length === 0 || category.pot_id) continue;
      if (!isNew("pots", c.id)) continue;
      const first = budgeted.reduce((a, b) => (a < b ? a : b));
      const last = budgeted.reduce((a, b) => (a > b ? a : b));
      const amountIn = (m: string) => months.get(m)?.amount ?? 0;
      const monthly = Math.max(0, amountIn(month) || amountIn(addMonths(month, -1)));
      const { start, brought } = broughtInto(
        month,
        first,
        months,
        spent.get(c.id),
        actual.tracking,
      );
      const pot = {
        ...{ id: newId(), name: c.name.slice(0, 80), kind: "month", monthly, start, opening: 0 },
        carry: !actual.tracking || months.get(month)?.carry ? 1 : 0,
        ...{ position: position++, source_id: key(c.id) },
      };
      pots.set(c.id, pot.id);
      added.pots++;
      edit.put("pots", pot);
      edit.put("categories", { ...category, pot_id: pot.id });
      for (let m = first; m <= (last > month ? last : month); m = addMonths(m, 1))
        if (amountIn(m) !== monthly && (m <= month || amountIn(m) !== 0))
          put(pot.id, m, amountIn(m));
      // Transfers count as spent in Actual when they carry a category, but not here: make up for it.
      const mine = potsOf(db, book, month, today).find((p) => p.id === pot.id);
      const missing = brought - (mine?.brought ?? 0);
      if (missing !== 0 && (pot.carry || start === month))
        edit.put("pots", { ...pot, opening: missing });
    }
  });
  db.run("UPDATE books SET source = 'actual' WHERE id = ? AND source IS NULL", book);

  return {
    change,
    report: {
      ...{ book, name: actual.name, added, known },
      from: actual.bookings[0]?.date ?? null,
      to: actual.bookings.at(-1)?.date ?? null,
      balances: actual.accounts.flatMap((a) => {
        const id = accounts.get(a.id);
        if (!id) return [];
        const row = db.row("accounts", book, id) as Row;
        return [
          {
            account_id: id,
            name: row.name as string,
            kind: row.kind as AccountKind,
            actual: actual.bookings.reduce((s, b) => s + (b.account === a.id ? b.amount : 0), 0),
            here:
              db.one<{ sum: number }>(
                "SELECT COALESCE(SUM(amount), 0) AS sum FROM transactions WHERE account_id = ?",
                id,
              )?.sum ?? 0,
          },
        ];
      }),
      hints: [...hints].map(([what, all]) => ({
        ...{ what, count: all.length, names: [...new Set(all.filter(Boolean))].slice(0, 20) },
      })),
    },
  };
}

function itemsOf(b: ActualBooking, isTransfer: (b: ActualBooking) => boolean): Item[] {
  if (b.children.length === 0)
    return [
      {
        ...{ from: b, amount: b.amount, parent: null },
        parts: [{ category: b.category, amount: b.amount, note: "" }],
      },
    ];
  const moves = b.children.filter(isTransfer);
  const rest = b.children.filter((c) => !moves.includes(c));
  const amount = b.amount - moves.reduce((sum, c) => sum + c.amount, 0);
  const parts = rest.map((c) => ({
    ...{ category: c.category, amount: c.amount },
    note: [c.payeeId !== b.payeeId ? c.payee : "", c.note].filter(Boolean).join(": "),
  }));
  // Actual lets people save a split that does not add up yet.
  const open = amount - parts.reduce((sum, p) => sum + p.amount, 0);
  if (open !== 0) parts.push({ category: null, amount: open, note: "" });
  return [
    ...(parts.length > 0 ? [{ from: b, amount, parts, parent: null }] : []),
    ...moves.map((c): Item => ({
      from: { ...c, payee: c.payee || b.payee, note: c.note || b.note },
      ...{ amount: c.amount, parts: [], parent: b.id },
    })),
  ];
}

/** The other half of a transfer: also new, or here already and still alone. */
function transferTo(
  db: HouseholdDb,
  book: string,
  fresh: ReadonlyMap<string, { id: string }>,
  known: ReadonlyMap<string, string>,
  partner: string,
  amount: number,
): { id: string; old?: Whole } | null {
  const item = fresh.get(partner);
  if (item) return { id: item.id };
  const id = known.get(partner);
  const old = id ? (db.row("transactions", book, id) as Whole | undefined) : undefined;
  return old && old.kind === "normal" && old.transfer_id === null && old.amount === -amount
    ? { id: old.id, old }
    : null;
}

/** The day a booking of a schedule was due, next to the day it was paid. */
function nearest(plans: readonly PlanRow[], t: { date: string }, paid: ReadonlySet<string>) {
  let best: { plan_id: string; plan_date: string; far: number } | null = null;
  for (const plan of plans)
    for (const date of occurrences(plan as Rhythm, addDays(t.date, -10), addDays(t.date, 10))) {
      const far = Math.abs(daysBetween(date, t.date));
      if ((!best || far < best.far) && !paid.has(`${plan.id} ${date}`))
        best = { plan_id: plan.id, plan_date: date, far };
    }
  return best;
}

/** Spent by category and month the way Actual counts it: only accounts of the budget. */
function spentInActual(actual: ActualBook) {
  const off = new Set(actual.accounts.filter((a) => a.off).map((a) => a.id));
  const spent = new Map<string, Map<string, number>>();
  for (const b of actual.bookings)
    for (const part of b.children.length > 0 ? b.children : [b]) {
      if (!part.category || off.has(b.account)) continue;
      const months = spent.get(part.category) ?? new Map<string, number>();
      const m = monthOf(part.date);
      months.set(m, (months.get(m) ?? 0) + part.amount);
      spent.set(part.category, months);
    }
  return spent;
}

/**
 * What Actual brings into `month` for a category. An envelope that was overspent starts again at zero unless
 * it is told to keep the debt; the pot counts from there, so its past months stay true as well.
 */
function broughtInto(
  month: string,
  first: string,
  months: ReadonlyMap<string, { amount: number; carry: boolean }>,
  spent: ReadonlyMap<string, number> | undefined,
  tracking: boolean,
) {
  let from = first;
  for (const m of spent?.keys() ?? []) if (m < from) from = m;
  let start = first < month ? first : month;
  let brought = 0;
  for (let m = from; m < month; m = addMonths(m, 1)) {
    const left = brought + (months.get(m)?.amount ?? 0) + (spent?.get(m) ?? 0);
    const keeps = months.get(m)?.carry || (!tracking && left > 0);
    brought = keeps ? left : 0;
    if (!keeps && !tracking && left < 0) start = addMonths(m, 1);
  }
  return { start: start < first && first <= month ? first : start, brought };
}

/** Thrown to take everything back after a look at what would come. */
class OnlyLooking extends Error {}

/** Brings an export into a book, all or nothing. `look` says what would come and changes nothing. */
export function takeOver(
  db: HouseholdDb,
  options: ImportOptions & {
    readonly actual: ActualBook;
    /** Names the book, or makes a new one. */
    readonly book: () => string;
    readonly look?: boolean;
  },
) {
  let done: ReturnType<typeof importActual> | undefined;
  try {
    db.atomic(() => {
      done = importActual(db, options.book(), options.actual, options);
      if (options.look) throw new OnlyLooking();
    });
  } catch (error) {
    if (!(error instanceof OnlyLooking)) throw error;
  }
  return done as ReturnType<typeof importActual>;
}
