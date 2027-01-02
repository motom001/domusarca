/**
 * The API of the household books, below `/api/v1`. The page uses exactly these routes, and so can scripts with
 * an API key. Each route says what it takes; `openapi.ts` turns the same list into the description.
 */
import { DIRECTIONS, partsFitAll, type RulePart } from "../../shared/rules.ts";
import { addDays, addMonths, monthOf, today as serverToday } from "../../shared/dates.ts";
import { withBelow, type Branch } from "../../shared/categories.ts";
import {
  ACCOUNT_KINDS,
  BOOK_KINDS,
  EVERYDAY,
  PLAN_KINDS,
  POT_KINDS,
  ROLES,
  STATES,
  type AccountKind,
  type Role,
} from "../../shared/model.ts";
import { parseMoney } from "../../shared/money.ts";
import type { Price } from "../../shared/plans.ts";
import { compareWays, type WayOption } from "../../shared/ways.ts";
import { readActual } from "../imports/actual-process.ts";
import { takeOver } from "../imports/actual.ts";
import { bankFileRoutes } from "../imports/bank.ts";
import { bookText } from "./book-file.ts";
import { csvText } from "./csv.ts";
import { loanOf } from "./loans.ts";
import { newId, TABLES, type Edit, type HouseholdDb, type Row, type Table } from "./db.ts";
import { fillExample, startCategories, type Language } from "./example.ts";
import { f, readFields, readSome, Refused, type Fields, type Read } from "./fields.ts";
import {
  accountsOf,
  findRegular,
  outlookOf,
  overviewOf,
  plansOf,
  potsOf,
  wealthOf,
} from "./figures.ts";
import { reportOf } from "./report.ts";
import { restoreApart } from "./restore.ts";
import {
  activePlans,
  findTransactions,
  getTransaction,
  habits,
  matchPlan,
  nameKey,
  payLoan,
  putParts,
  removeTransaction,
  resplit,
  type PartGiven,
} from "./transactions.ts";
import { joinChosen, joinPurchases, looseEnds, partPurchase } from "./purchases.ts";
import { applyRules, phrasesOf, previewRule, ruleFinder, rulesOf, rulesWith } from "./rules.ts";
import { leavePayment, linkRefund, partRefund, refundProposals } from "./refunds.ts";

/** Who asks: a person in the browser, or their API key. */
export interface Caller {
  readonly person: string;
  readonly name: string;
  /** An API key that may only read says no here. */
  readonly writes: boolean;
  readonly language: Language;
}

/** People with an account on this server, to choose members from. */
export type People = () => Promise<readonly { readonly id: string; readonly name: string }[]>;

export interface Call<B = Record<string, unknown>> {
  readonly db: HouseholdDb;
  readonly caller: Caller;
  readonly book: string;
  readonly role: Role;
  readonly id: string;
  readonly query: URLSearchParams;
  readonly body: B;
  readonly today: string;
  readonly people: People;
  /** Tells whoever asked which change they can take back, where `change` below does not fit. */
  readonly changed: (id: string, what: string) => void;
  /** Saves everything `work` does as one step of the history. */
  readonly change: <T>(
    what: string,
    detail: string,
    work: Parameters<typeof HouseholdDb.prototype.change<T>>[4],
  ) => T;
}

export interface Route {
  readonly method: "GET" | "POST" | "PATCH" | "DELETE";
  /** Below `/api/v1`; `:book` and `:id` are filled in. */
  readonly path: string;
  readonly about: string;
  readonly body?: Fields;
  /** Every field may be left out; what is left out stays. */
  readonly some?: boolean;
  readonly query?: Record<string, string>;
  /** Only the owner of the book. */
  readonly owner?: boolean;
  /** Changes nothing although it is a POST. */
  readonly reads?: boolean;
  readonly run: (call: Call) => unknown;
}

/** Lets a route name its fields once and get them typed. */
export const route = <F extends Fields>(
  r: Omit<Route, "body" | "run"> & { body?: F; run: (call: Call<Read<F>>) => unknown },
): Route => r as unknown as Route;

const MOST_BODY = 45 * 1024 * 1024;

const bit = (v: boolean) => (v ? 1 : 0);
/** Booleans become 0 and 1, as SQLite keeps them. */
const toRow = (values: Record<string, unknown>): Row =>
  Object.fromEntries(
    Object.entries(values)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => [
        k,
        typeof v === "boolean"
          ? bit(v)
          : typeof v === "object" && v !== null
            ? JSON.stringify(v)
            : (v as string | number | null),
      ]),
  );

const uses = (db: HouseholdDb, text: string, ...ids: string[]) =>
  db.one(`SELECT 1 FROM ${text} LIMIT 1`, ...ids) !== undefined;

/** Changing, and removing, a row that people manage as a whole. */
function resource<F extends Fields>(options: {
  readonly table: Table;
  readonly path: string;
  readonly one: string;
  /** The column that names it in the history. */
  readonly name?: string;
  readonly fields: F;
  readonly check?: (row: Row, call: Call) => void;
  /** What else changes with it, in the same step. */
  readonly afterPut?: (row: Row & { id: string }, call: Call, edit: Edit) => void;
  readonly beforeRemove?: (call: Call, edit: Edit) => void;
}): Route[] {
  const { table, path, one, name = "name", fields, check, afterPut, beforeRemove } = options;
  const base = `/books/:book/${path}`;
  const put = (call: Call, what: string, row: Row & { id: string }) =>
    call.change(`${table}.${what}`, String(row[name] ?? ""), (edit) => {
      edit.put(table, row);
      afterPut?.(row, call, edit);
    });
  const current = (call: Call) => {
    const row = call.db.row(table, call.book, call.id);
    if (!row) throw new Refused("not-found", null, 404);
    return row;
  };
  return [
    route({
      method: "POST",
      path: base,
      about: `Add ${one}`,
      body: fields,
      run: (call) => {
        const row: Row & { id: string } = { id: newId(), ...toRow(call.body) };
        check?.(row, call as unknown as Call);
        put(call as unknown as Call, "add", row);
        return { id: row.id };
      },
    }),
    route({
      method: "PATCH",
      path: `${base}/:id`,
      about: `Change ${one}; what is left out stays`,
      body: fields,
      some: true,
      run: (call) => {
        const row = { ...current(call as unknown as Call), ...toRow(call.body) } as Row & {
          id: string;
        };
        check?.(row, call as unknown as Call);
        put(call as unknown as Call, "change", row);
        return { id: row.id };
      },
    }),
    route({
      method: "DELETE",
      path: `${base}/:id`,
      about: `Remove ${one}`,
      run: (call) => {
        const row = current(call);
        call.change(`${table}.remove`, String(row[name] ?? ""), (edit) => {
          beforeRemove?.(call, edit);
          edit.remove(table, call.id);
        });
        return null;
      },
    }),
  ];
}

const partFields = {
  category_id: f.orNull(f.ref("categories")),
  mode: f.one(
    ["amount", "percent", "rest"],
    "A fixed amount, a percentage of the whole, or whatever is left",
  ),
  amount: f.maybe(f.cents("Cents with the sign of the booking, for `amount`")),
  share: f.maybe(f.whole(0, 10_000, "Hundredths of a percent, for `percent`: 30 % is 3000")),
  note: f.maybe(f.words(200)),
};

const transactionFields = {
  account_id: f.ref("accounts"),
  date: f.day(),
  amount: f.cents(),
  payee: f.words(200, "Who was paid, or who paid"),
  note: f.words(1000),
  state: f.one(STATES, "`booked`: the bank has it. `entered`: typed in, waits for the bank"),
  owed: f.orNull(f.whole(1, 100_000_000_000, "Cents of a payment that come back, no sign")),
  owed_by: f.words(80, "Who gives it back"),
  parts: f.list(partFields, 50, "Empty for no category; the parts add up to the amount"),
};

const lineFields = {
  label: f.text(80),
  amount: f.cents("Cents; less than zero costs"),
  when: f.one(["once", "month", "year", "end"], "`end`: what is still there at the end"),
  from: f.maybe(f.whole(0, 600, "First month, counted from 0")),
};
const wayFields = {
  name: f.text(120, "The question"),
  start: f.month(),
  months: f.whole(1, 600, "Length of the comparison"),
  options: f.list({ name: f.text(80), lines: f.list(lineFields, 40) }, 6),
  note: f.or(f.words(1000), ""),
};

const planFields = {
  name: f.text(120),
  account_id: f.ref("accounts"),
  to_account_id: f.or(f.orNull(f.ref("accounts", "Moves money to this account")), null),
  category_id: f.or(f.orNull(f.ref("categories")), null),
  amount: f.cents("Cents from the start on; less than zero is money going out"),
  prices: f.or(f.list({ from: f.day("First day of the new amount"), amount: f.cents() }, 60), []),
  last_amount: f.or(
    f.orNull(f.cents("What the last payment is when it differs; needs an `end`")),
    null,
  ),
  kind: f.or(
    f.one(PLAN_KINDS, "`installment` counts to its end; `estimate` may differ more"),
    "fixed",
  ),
  unit: f.one(["once", "week", "month", "year"]),
  every: f.or(f.whole(1, 60, "Every 3 months is unit `month`, every 3"), 1),
  start: f.day("First day it is due"),
  end: f.or(f.orNull(f.day("Last day it may be due")), null),
  paused: f.or(f.yes(), false),
  note: f.or(f.words(1000), ""),
};

const actualFields = {
  file: f.base64("The ZIP from Actual (Settings, Export data), as base64"),
  look: f.or(f.yes("Only says what would come and changes nothing"), false),
};

const number = (query: URLSearchParams, key: string, usual: number, min: number, max: number) => {
  const text = query.get(key);
  if (text === null || text === "") return usual;
  const n = Number(text);
  if (!Number.isInteger(n) || n < min || n > max) throw new Refused("invalid", key);
  return n;
};
const asked = <T extends string>(query: URLSearchParams, key: string, values: readonly T[]) => {
  const v = query.get(key);
  if (!v) return undefined;
  if (!values.includes(v as T)) throw new Refused("invalid", key);
  return v as T;
};
const pattern = (query: URLSearchParams, key: string, field: typeof f.day | typeof f.month) => {
  const v = query.get(key);
  return v ? field().read(v, key, {} as never) : undefined;
};

/** Only what was paid can come back, and not more of it. */
const checkOwed = (owed: number | null, amount: number, other: boolean) => {
  if (owed !== null && (other || amount >= 0 || owed > -amount)) throw new Refused("owed", "owed");
};

/** What lies below a category goes along into its group. */
const bringBelow = (row: Row & { id: string }, { db, book }: Call, edit: Edit) => {
  const all = db.all<Row & Branch>("SELECT * FROM categories WHERE book_id = ?", book);
  for (const id of withBelow(all, row.id)) {
    const below = all.find((c) => c.id === id);
    if (below && below.group_id !== row.group_id)
      edit.put("categories", { ...below, group_id: row.group_id as string });
  }
  if (!db.categoriesHold(book)) throw new Refused("nesting", "parent_id");
};

const removeCategoryUse = (call: Call) => {
  if (
    uses(call.db, "categories WHERE parent_id = ?", call.id) ||
    uses(call.db, "parts WHERE category_id = ?", call.id) ||
    uses(call.db, "plans WHERE category_id = ?", call.id) ||
    rulesWith(call.db, call.book, call.id).length > 0
  )
    throw new Refused("in-use", null, 409);
};

export const routes: Route[] = [
  route({
    method: "GET",
    path: "/books",
    about: "The books you may see, with your role in each",
    run: ({ db, caller }) => ({
      books: db
        .all(
          `SELECT b.id, b.name, b.kind, b.currency, b.example, b.source, m.role FROM books b
           JOIN members m ON m.book_id = b.id WHERE m.person_id = ? ORDER BY b.example, b.created_at`,
          caller.person,
        )
        .map((b) => ({ ...b, example: b.example === 1 })),
    }),
  }),
  route({
    method: "POST",
    path: "/books",
    about: "Start a book. You become its owner",
    body: {
      name: f.text(80),
      kind: f.or(f.one(BOOK_KINDS), "private"),
      start: f.or(
        f.one(
          ["empty", "categories", "example"],
          "What is in it: nothing, usual categories, or a made-up year",
        ),
        "categories",
      ),
    },
    run: ({ db, caller, body, today }) => {
      const id = createBook(db, caller, body);
      if (body.start === "example") fillExample(db, id, today, caller.language);
      if (body.start === "categories") startCategories(db, id, caller.language, caller.name);
      return { id };
    },
  }),
  route({
    method: "PATCH",
    path: "/books/:book",
    about: "Rename a book",
    owner: true,
    some: true,
    body: { name: f.text(80), kind: f.one(BOOK_KINDS) },
    run: ({ db, book, body }) => {
      if (body.name) db.run("UPDATE books SET name = ? WHERE id = ?", body.name, book);
      if (body.kind) db.run("UPDATE books SET kind = ? WHERE id = ?", body.kind, book);
      return { id: book };
    },
  }),
  route({
    method: "DELETE",
    path: "/books/:book",
    about: "Remove a book with everything in it. This cannot be undone; `confirm` is its name",
    owner: true,
    query: { confirm: "The name of the book" },
    run: ({ db, book, query }) => {
      const name = db.one<{ name: string }>("SELECT name FROM books WHERE id = ?", book)?.name;
      if (query.get("confirm") !== name) throw new Refused("confirm", "confirm");
      db.atomic(() => {
        for (const table of ["change_rows"])
          db.run(
            `DELETE FROM ${table} WHERE change_id IN (SELECT id FROM changes WHERE book_id = ?)`,
            book,
          );
        for (const table of [...TABLES].reverse())
          db.run(`DELETE FROM ${table} WHERE book_id = ?`, book);
        db.run("DELETE FROM books WHERE id = ?", book);
      });
      return null;
    },
  }),
  route({
    method: "GET",
    path: "/books/:book",
    about: "What a book is made of: accounts with balances, groups, categories, plans, members",
    run: ({ db, book, role, today }) => {
      const b = db.one(
        "SELECT id, name, kind, currency, example, source FROM books WHERE id = ?",
        book,
      );
      return {
        book: { ...b, example: b?.example === 1, role },
        today,
        accounts: accountsOf(db, book, today),
        groups: db
          .all(
            "SELECT id, name, income, position FROM groups WHERE book_id = ? ORDER BY income DESC, position, name",
            book,
          )
          .map((g) => ({ ...g, income: g.income === 1 })),
        categories: db
          .all(
            `SELECT id, name, group_id, parent_id, pot_id, hidden, position FROM categories
             WHERE book_id = ? ORDER BY position, name`,
            book,
          )
          .map((c) => ({ ...c, hidden: c.hidden === 1 })),
        plans: plansOf(db, book, today),
        rules: rulesOf(db, book),
        members: db.all(
          "SELECT id, person_id, name, role FROM members WHERE book_id = ? ORDER BY name",
          book,
        ),
      };
    },
  }),
  route({
    method: "GET",
    path: "/books/:book/overview",
    about: "What is free until the next income, what is due, and what waits to be looked at",
    run: ({ db, book, today }) => overviewOf(db, book, today),
  }),
  route({
    method: "GET",
    path: "/books/:book/outlook",
    about: "Months side by side, booked and planned, with the balance of each day",
    query: {
      from: "First month; default six months back",
      months: "How many, up to 36; default 12",
      living:
        "`pots` or `recent` (average of the last three months); default pots if there are any",
      way: "Id of a way whose option is laid over the plans",
      option: "Which option of the way, from 0",
    },
    run: ({ db, book, query, today }) => {
      const wayId = query.get("way");
      const way = wayId ? db.row("ways", book, wayId) : undefined;
      if (wayId && !way) throw new Refused("invalid", "way");
      const options = way ? (JSON.parse(way.options as string) as WayOption[]) : [];
      const option = options[number(query, "option", 0, 0, 5)];
      return outlookOf(db, book, today, {
        from: pattern(query, "from", f.month) ?? addMonths(monthOf(today), -6),
        months: number(query, "months", 12, 1, 36),
        living: asked(query, "living", ["pots", "recent"]),
        ...(way && option
          ? { way: { start: way.start as string, months: way.months as number, option } }
          : {}),
      });
    },
  }),
  route({
    method: "GET",
    path: "/books/:book/report",
    about: "A year by category beside the year before; the running year against the same days",
    query: { year: "Default this year" },
    run: ({ db, book, query, today }) =>
      reportOf(db, book, today, number(query, "year", Number(today.slice(0, 4)), 1901, 9999)),
  }),
  route({
    method: "GET",
    path: "/books/:book/wealth",
    about: "What each account held at the end of each month",
    query: { months: "How many months back, up to 240; default 24" },
    run: ({ db, book, query, today }) => ({
      months: wealthOf(db, book, today, number(query, "months", 24, 1, 240)),
    }),
  }),

  // Bookings
  route({
    method: "GET",
    path: "/books/:book/transactions",
    about: "Bookings, newest first, each once with its parts",
    query: {
      account: "Only this account",
      category: "Only with a part in this category or one below it",
      direct: "`yes`: with `category`, not those below it",
      group: "Only with a part in a category of this group",
      pot: "Only with a part in this pot",
      plan: "Only payments of this plan",
      from: "First day",
      to: "Last day",
      q: "Words in payee, note, category; or an amount",
      only: "`uncategorised`, `entered`, `split` or `owed` (money still to come back)",
      limit: "Up to 1000; default 100",
      offset: "Skip this many",
    },
    run: ({ db, book, query }) => {
      const q = query.get("q")?.slice(0, 200) ?? undefined;
      const amount = q ? parseMoney(q) : null;
      return findTransactions(db, book, {
        account: query.get("account") ?? undefined,
        category: query.get("category") ?? undefined,
        direct: asked(query, "direct", ["yes"]) !== undefined,
        group: query.get("group") ?? undefined,
        pot: query.get("pot") ?? undefined,
        plan: query.get("plan") ?? undefined,
        from: pattern(query, "from", f.day),
        to: pattern(query, "to", f.day),
        q,
        amount: amount === null ? undefined : Math.abs(amount),
        only: asked(query, "only", ["uncategorised", "entered", "split", "owed"]),
        limit: number(query, "limit", 100, 1, 1000),
        offset: number(query, "offset", 0, 0, 10_000_000),
      });
    },
  }),
  route({
    method: "GET",
    path: "/books/:book/transactions/:id",
    about: "One booking",
    run: ({ db, book, id }) => getTransaction(db, book, id),
  }),
  route({
    method: "POST",
    path: "/books/:book/transactions",
    about: "Add a booking. With `to_account_id` it is a transfer and gets its other half by itself",
    body: {
      ...transactionFields,
      payee: f.or(transactionFields.payee, ""),
      note: f.or(transactionFields.note, ""),
      state: f.or(transactionFields.state, "entered"),
      parts: f.or(transactionFields.parts, []),
      owed: f.or(transactionFields.owed, null),
      owed_by: f.or(transactionFields.owed_by, ""),
      to_account_id: f.maybe(f.ref("accounts", "The other account of a transfer")),
    },
    run: ({ db, book, body, caller, change, today }) => {
      const { parts, to_account_id, ...rest } = body;
      if (to_account_id === rest.account_id) throw new Refused("same-account", "to_account_id");
      checkOwed(rest.owed, rest.amount, to_account_id !== undefined);
      const id = newId();
      change("transactions.add", rest.payee || rest.note, (edit) => {
        const row = {
          id,
          ...rest,
          kind: to_account_id ? "transfer" : "normal",
          source: "manual",
          created_by: caller.name,
          created_at: new Date().toISOString(),
        };
        const plan = to_account_id ? null : matchPlan(db, activePlans(db, book), row);
        if (to_account_id) {
          const other = newId();
          edit.put("transactions", { ...row, transfer_id: other });
          edit.put("transactions", {
            ...row,
            id: other,
            account_id: to_account_id,
            amount: -row.amount,
            transfer_id: id,
          });
          return;
        }
        const hit = parts.length === 0 && !plan?.category_id ? ruleFinder(db, book)(row) : null;
        const planned = {
          ...row,
          ...(plan ? { plan_id: plan.plan_id, plan_date: plan.plan_date } : {}),
        };
        if (parts.length === 0 && payLoan(db, edit, planned, plan)) return;
        edit.put("transactions", { ...planned, ...(hit ? { rule_id: hit.rule } : {}) });
        const known: PartGiven[] =
          parts.length === 0 && plan?.category_id
            ? [{ category_id: plan.category_id, mode: "rest" }]
            : (hit?.parts ?? parts);
        putParts(db, edit, { id, amount: row.amount }, known);
        joinPurchases(db, book, edit, { fresh: new Set([id]), by: caller.name, today });
      });
      return getTransaction(db, book, id);
    },
  }),
  route({
    method: "PATCH",
    path: "/books/:book/transactions/:id",
    about:
      "Change a booking; `parts` replaces all parts, `plan_id: null` parts it from its planned payment",
    some: true,
    body: { ...transactionFields, plan_id: f.orNull(f.ref("plans")), plan_date: f.orNull(f.day()) },
    run: ({ db, book, id, body, change }) => {
      const old = getTransaction(db, book, id);
      const { parts, ...rest } = body;
      if (rest.plan_id === null) rest.plan_date = null;
      const owed = rest.owed === undefined ? old.owed : rest.owed;
      checkOwed(owed, rest.amount ?? old.amount, old.kind !== "normal");
      change("transactions.change", rest.payee ?? old.payee, (edit) => {
        const row = db.row("transactions", book, id) as Row & { id: string };
        const amount = rest.amount ?? old.amount;
        const other =
          amount !== old.amount || (rest.account_id ?? old.account_id) !== old.account_id;
        if (other && old.covers_id) throw new Refused("covers", null, 409);
        // With another amount or account it is no longer what the bank was charged for.
        if (other && old.debit) partPurchase(db, book, edit, id);
        // Somebody else decided now, so it is no longer the work of a rule.
        const same =
          !parts ||
          (parts.length === old.parts.length &&
            parts.every((p, i) => {
              const was = old.parts[i];
              return was && was.category_id === p.category_id && was.mode === p.mode;
            }));
        edit.put("transactions", { ...row, ...toRow(rest), ...(same ? {} : { rule_id: null }) });
        if (old.transfer_id) {
          if (parts && parts.length > 0) throw new Refused("transfer-parts", "parts");
          const other = db.row("transactions", book, old.transfer_id);
          if (other)
            edit.put("transactions", {
              ...(other as Row & { id: string }),
              amount: -amount,
              ...(rest.date ? { date: rest.date } : {}),
            });
        } else if (parts) putParts(db, edit, { id, amount }, parts);
        else if (amount !== old.amount && old.parts.length > 0) resplit(db, edit, old, amount);
      });
      return getTransaction(db, book, id);
    },
  }),
  route({
    method: "DELETE",
    path: "/books/:book/transactions/:id",
    about: "Remove a booking; a transfer goes with both halves",
    run: ({ db, book, id, change }) => {
      const old = getTransaction(db, book, id);
      change("transactions.remove", old.payee, (edit) => {
        partPurchase(db, book, edit, id);
        leavePayment(db, book, edit, id);
        removeTransaction(db, edit, old);
      });
      return null;
    },
  }),
  route({
    method: "POST",
    path: "/books/:book/transactions/remove",
    about: "Remove several bookings in one step; a transfer goes with both halves",
    body: { items: f.list({ id: f.ref("transactions") }, 1000) },
    run: ({ db, book, body, change }) => {
      const ids = new Set(body.items.map((i) => i.id));
      change("transactions.remove-many", String(ids.size), (edit) => {
        for (const id of ids) {
          // The other half of a transfer may have gone already.
          if (!db.row("transactions", book, id)) continue;
          partPurchase(db, book, edit, id);
          leavePayment(db, book, edit, id);
          removeTransaction(db, edit, getTransaction(db, book, id));
        }
      });
      return { removed: ids.size };
    },
  }),
  route({
    method: "POST",
    path: "/books/:book/transactions/:id/refunds",
    about: "Say that a booking brought money back for this payment; it gets the same category",
    body: { booking: f.ref("transactions") },
    run: ({ db, book, id, body, change }) => {
      const { payee, note } = getTransaction(db, book, id);
      change("transactions.refund", payee || note, (edit) =>
        linkRefund(db, book, edit, id, body.booking),
      );
      return getTransaction(db, book, id);
    },
  }),
  route({
    method: "DELETE",
    path: "/books/:book/transactions/:id/refund",
    about: "Part a booking from the payment it brought money back for",
    run: ({ db, book, id, change }) => {
      const { payee, note } = getTransaction(db, book, id);
      change("transactions.part-refund", payee || note, (edit) => {
        if (!partRefund(db, book, edit, id)) throw new Refused("not-found", null, 404);
      });
      return null;
    },
  }),
  route({
    method: "POST",
    path: "/books/:book/transactions/categorise",
    about: "Give several bookings one category each",
    body: {
      items: f.list(
        { id: f.ref("transactions"), category_id: f.orNull(f.ref("categories")) },
        1000,
      ),
    },
    run: ({ db, book, body, change }) => {
      change("transactions.categorise", String(body.items.length), (edit) => {
        for (const { id, category_id } of body.items) {
          const t = getTransaction(db, book, id);
          if (t.kind === "transfer") throw new Refused("transfer-parts", "items");
          if (t.rule_id)
            edit.put("transactions", {
              ...(db.row("transactions", book, id) as Row & { id: string }),
              rule_id: null,
            });
          putParts(db, edit, t, category_id ? [{ category_id, mode: "rest" }] : []);
        }
      });
      return { changed: body.items.length };
    },
  }),
  route({
    method: "POST",
    path: "/books/:book/transactions/:id/pair",
    about: "Make two bookings of different accounts one transfer",
    body: { other: f.ref("transactions") },
    run: ({ db, book, id, body, change }) => {
      const a = getTransaction(db, book, id);
      const b = getTransaction(db, book, body.other);
      if (
        a.account_id === b.account_id ||
        a.amount !== -b.amount ||
        a.transfer_id ||
        b.transfer_id ||
        a.covers_id ||
        b.covers_id
      )
        throw new Refused("no-pair", "other");
      change("transactions.pair", a.payee || b.payee, (edit) => {
        for (const [one, two] of [
          [a, b],
          [b, a],
        ] as const) {
          putParts(db, edit, one, []);
          edit.put("transactions", {
            ...(db.row("transactions", book, one.id) as Row & { id: string }),
            kind: "transfer",
            transfer_id: two.id,
          });
        }
      });
      return getTransaction(db, book, id);
    },
  }),
  route({
    method: "POST",
    path: "/books/:book/transactions/purchases",
    about:
      "Join proposed purchases through a payment service with the debit of the bank, so each counts and shows once",
    body: { purchases: f.list({ id: f.ref("transactions") }, 200) },
    run: ({ db, book, body, caller, change, today }) => {
      const ids = body.purchases.map((p) => p.id);
      change("transactions.purchases", String(ids.length), (edit) =>
        joinChosen(db, book, edit, { ids, by: caller.name, today }),
      );
      return { joined: ids.length };
    },
  }),
  route({
    method: "DELETE",
    path: "/books/:book/transactions/:id/debit",
    about: "Part a purchase through a payment service from the debit of the bank",
    run: ({ db, book, id, change }) => {
      const t = getTransaction(db, book, id);
      change("transactions.part", t.payee || t.note, (edit) => {
        if (!partPurchase(db, book, edit, id)) throw new Refused("not-found", null, 404);
      });
      return null;
    },
  }),
  route({
    method: "GET",
    path: "/books/:book/suggestions",
    about: "Proposals, never applied by themselves: categories, transfers, regular payments",
    run: ({ db, book, today }) => {
      const known = habits(db, book);
      const { purchases, transfers } = looseEnds(db, book);
      const open = findTransactions(db, book, { only: "uncategorised", limit: 1000 }).transactions;
      return {
        categories: open.flatMap((t) => {
          const category = known.get(nameKey(t.payee));
          return category && t.parts.length < 2 ? [{ id: t.id, category_id: category }] : [];
        }),
        transfers,
        purchases: purchases.map((p) => ({
          purchase: getTransaction(db, book, p.purchase.id),
          debit: p.debit && getTransaction(db, book, p.debit.id),
        })),
        refunds: refundProposals(db, book).map((r) => ({
          payment: getTransaction(db, book, r.payment),
          booking: getTransaction(db, book, r.booking),
        })),
        plans: findRegular(db, book, today, nameKey),
      };
    },
  }),

  route({
    method: "GET",
    path: "/books/:book/payees",
    about:
      "Names used before, newest first, each with its usual category, its last account and how often it came in the last 120 days without a planned payment",
    run: ({ db, book, today }) => {
      const known = habits(db, book);
      return {
        payees: db
          .all<{ payee: string; account_id: string; amount: number; uses: number }>(
            // The other columns come from the newest row: SQLite promises that beside a single MAX.
            `SELECT payee, account_id, amount, MAX(date) AS last,
               SUM(plan_id IS NULL AND date >= ?) AS uses
             FROM transactions WHERE book_id = ? AND payee <> '' AND kind = 'normal'
             GROUP BY payee ORDER BY last DESC LIMIT 1000`,
            ...[addDays(today, -120), book],
          )
          .map(({ payee, account_id, amount, uses }) => ({
            ...{ name: payee, category_id: known.get(nameKey(payee)) ?? null },
            ...{ account_id, income: amount > 0, uses },
          })),
      };
    },
  }),

  ...bankFileRoutes(),

  // Accounts
  ...resource({
    table: "accounts",
    path: "accounts",
    one: "an account",
    fields: {
      name: f.text(80),
      kind: f.one(ACCOUNT_KINDS),
      everyday: f.maybe(f.yes("Counts as money for everyday life; default by kind")),
      overdraft: f.or(f.whole(0, 100_000_000, "How far below zero it may go, in cents"), 0),
      closed: f.or(f.yes(), false),
      interest: f.or(
        f.orNull(
          f.whole(0, 100_000, "For a loan: thousandths of a percent per year, 3.875 % is 3875"),
        ),
        null,
      ),
      owner: f.or(f.words(80, "Whose it is, in your words"), ""),
      funded_by: f.or(
        f.orNull(f.ref("accounts", "For a payment service: the account it takes its money from")),
        null,
      ),
      position: f.or(f.whole(0, 10_000, "Order in lists"), 0),
    },
    check: (row) => {
      row.everyday ??= bit(EVERYDAY.includes(row.kind as AccountKind));
      if (row.kind !== "loan") row.interest = null;
      if (row.kind !== "wallet") row.funded_by = null;
      if (row.funded_by === row.id) throw new Refused("same-account", "funded_by");
    },
    beforeRemove: ({ db, id }) => {
      if (
        uses(db, "transactions WHERE account_id = ?", id) ||
        uses(db, "plans WHERE account_id = ? OR to_account_id = ?", id, id) ||
        uses(db, "pots WHERE account_id = ?", id) ||
        uses(db, "accounts WHERE funded_by = ?", id) ||
        uses(db, "rules WHERE account_id = ?", id)
      )
        throw new Refused("in-use", null, 409);
    },
  }),
  route({
    method: "GET",
    path: "/books/:book/accounts/:id/loan",
    about:
      "How a loan is paid off by the planned payments to it; null without an interest or a debt",
    run: ({ db, book, id, today }) => {
      if (!db.row("accounts", book, id)) throw new Refused("not-found", null, 404);
      return loanOf(db, book, id, today);
    },
  }),
  route({
    method: "POST",
    path: "/books/:book/accounts/:id/balance",
    about:
      "Say what an account really holds. The difference becomes a correction, or changes the opening balance",
    body: {
      balance: f.cents("What the account held at the end of the day"),
      date: f.day(),
      how: f.or(f.one(["adjust", "opening"]), "adjust"),
      note: f.or(f.words(200, "What the correction is about, such as interest"), ""),
    },
    run: ({ db, book, id, body, caller, change }) => {
      const account = db.row("accounts", book, id);
      if (!account) throw new Refused("not-found", null, 404);
      const now =
        db.one<{ sum: number }>(
          "SELECT COALESCE(SUM(amount), 0) AS sum FROM transactions WHERE account_id = ? AND date <= ?",
          ...[id, body.date],
        )?.sum ?? 0;
      const difference = body.balance - now;
      if (difference === 0) return { difference };
      change("accounts.balance", String(account.name), (edit) => {
        const opening = db.one<Row & { id: string }>(
          "SELECT * FROM transactions WHERE account_id = ? AND kind = 'opening' LIMIT 1",
          id,
        );
        const first = db.one<{ date: string | null }>(
          "SELECT MIN(date) AS date FROM transactions WHERE account_id = ?",
          id,
        )?.date;
        const fresh = {
          id: newId(),
          account_id: id,
          state: "booked",
          source: "manual",
          created_by: caller.name,
          created_at: new Date().toISOString(),
        };
        if (body.how === "opening" && opening)
          edit.put("transactions", { ...opening, amount: Number(opening.amount) + difference });
        else if (body.how === "opening" || !first)
          edit.put("transactions", {
            ...fresh,
            kind: "opening",
            date: first && first < body.date ? first : body.date,
            amount: difference,
          });
        else
          edit.put("transactions", {
            ...fresh,
            kind: "adjust",
            date: body.date,
            amount: difference,
            note: body.note,
          });
      });
      return { difference };
    },
  }),

  // Categories
  ...resource({
    table: "groups",
    path: "groups",
    one: "a group of categories",
    fields: {
      name: f.text(80),
      income: f.or(f.yes("Its categories are income"), false),
      position: f.or(f.whole(0, 10_000, "Order in lists"), 0),
    },
    beforeRemove: ({ db, id }) => {
      if (uses(db, "categories WHERE group_id = ?", id)) throw new Refused("in-use", null, 409);
    },
  }),
  ...resource({
    table: "categories",
    path: "categories",
    one: "a category",
    fields: {
      name: f.text(80),
      group_id: f.maybe(f.ref("groups", "Its group; not needed with `parent_id`")),
      parent_id: f.maybe(
        f.orNull(f.ref("categories", "The category it stands in; null stands in the group itself")),
      ),
      pot_id: f.maybe(
        f.orNull(f.ref("pots", "Default: none, or the one of the category it stands in")),
      ),
      hidden: f.or(f.yes("No longer offered, old bookings keep it"), false),
      position: f.or(f.whole(0, 10_000, "Order in lists"), 0),
    },
    check: (row, { db, book, id, body }) => {
      const above = () =>
        row.parent_id ? db.row("categories", book, String(row.parent_id)) : null;
      // Sent to another group on its own, it leaves the category it stood in.
      if (body.group_id && !body.parent_id && above()?.group_id !== body.group_id)
        row.parent_id = null;
      const parent = above();
      if (parent) {
        row.group_id = parent.group_id as string;
        if (id === "" && row.pot_id === undefined) row.pot_id = parent.pot_id as string | null;
      }
      if (!row.group_id) throw new Refused("missing", "group_id");
    },
    afterPut: bringBelow,
    beforeRemove: removeCategoryUse,
  }),
  route({
    method: "POST",
    path: "/books/:book/categories/:id/merge",
    about: "Move everything of a category to another one, also what lies below it, and remove it",
    body: { into: f.ref("categories") },
    run: (call) => {
      const { db, book, id, body, change } = call;
      const from = db.row("categories", book, id);
      if (!from) throw new Refused("not-found", null, 404);
      const all = db.all<Row & Branch>("SELECT * FROM categories WHERE book_id = ?", book);
      if (withBelow(all, id).has(body.into)) throw new Refused("invalid", "into");
      const into = all.find((c) => c.id === body.into) as Row & Branch;
      change("categories.merge", String(from.name), (edit) => {
        for (const table of ["parts", "plans"] as const)
          for (const row of db.all<Row & { id: string }>(
            `SELECT * FROM ${table} WHERE category_id = ?`,
            id,
          ))
            edit.put(table, { ...row, category_id: body.into });
        for (const { id: rule, parts } of rulesWith(db, book, id))
          edit.put("rules", {
            ...(db.row("rules", book, rule) as Row & { id: string }),
            parts: JSON.stringify(
              parts.map((p) => (p.category_id === id ? { ...p, category_id: body.into } : p)),
            ),
          });
        for (const c of all.filter((one) => one.parent_id === id))
          edit.put("categories", { ...c, parent_id: into.id, group_id: into.group_id });
        edit.remove("categories", id);
        bringBelow(into, call as unknown as Call, edit);
      });
      return { id: body.into };
    },
  }),

  // Rules
  ...ruleRoutes(),

  // Pots
  route({
    method: "GET",
    path: "/books/:book/pots",
    about: "The pots with what is left in a month",
    query: { month: "Default this month" },
    run: ({ db, book, query, today }) => ({
      pots: potsOf(db, book, pattern(query, "month", f.month) ?? monthOf(today), today),
    }),
  }),
  ...potRoutes(),

  // Planned payments
  ...resource({
    table: "plans",
    path: "plans",
    one: "a planned payment",
    fields: planFields,
    check: (row) => {
      if (row.to_account_id === row.account_id) throw new Refused("same-account", "to_account_id");
      if (row.end && String(row.end) < String(row.start))
        throw new Refused("end-before-start", "end");
      if (row.amount === 0) throw new Refused("invalid", "amount");
      const way = Math.sign(Number(row.amount));
      const prices = (JSON.parse(String(row.prices)) as Price[]).sort((a, b) =>
        a.from.localeCompare(b.from),
      );
      if (prices.some((p) => p.from <= String(row.start)))
        throw new Refused("price-before-start", "prices");
      if (prices.some((p, i) => Math.sign(p.amount) !== way || p.from === prices[i - 1]?.from))
        throw new Refused("invalid", "prices");
      row.prices = JSON.stringify(prices);
      if (row.last_amount === null || row.last_amount === undefined) return;
      if (!row.end || row.unit === "once" || Math.sign(Number(row.last_amount)) !== way)
        throw new Refused("invalid", "last_amount");
    },
    beforeRemove: ({ db, id }, edit) => {
      for (const t of db.all<Row & { id: string }>(
        "SELECT * FROM transactions WHERE plan_id = ?",
        id,
      ))
        edit.put("transactions", { ...t, plan_id: null, plan_date: null });
    },
  }),

  // Ways
  route({
    method: "GET",
    path: "/books/:book/ways",
    about: "The ways that were compared, with the result",
    run: ({ db, book }) => ({
      ways: db
        .all(
          "SELECT id, name, start, months, options, note FROM ways WHERE book_id = ? ORDER BY name",
          book,
        )
        .map((w) => {
          const options = JSON.parse(w.options as string) as WayOption[];
          return { ...w, options, result: compareWays(options, w.months as number) };
        }),
    }),
  }),
  ...resource({ table: "ways", path: "ways", one: "a comparison of ways", fields: wayFields }),

  // Taking over from Actual
  route({
    method: "POST",
    path: "/imports/actual",
    about: "Move an export of Actual into a new book. You become its owner",
    body: { ...actualFields, name: f.maybe(f.text(80, "Default: the name in Actual")) },
    run: async ({ db, caller, body, today }) => {
      const actual = await readActual(body.file);
      const name = body.name ?? (actual.name.slice(0, 80) || "Actual");
      const book = () => createBook(db, caller, { name }, "actual");
      return takeOver(db, { actual, book, by: caller.name, today, look: body.look }).report;
    },
  }),
  route({
    method: "POST",
    path: "/books/:book/imports/actual",
    about: "Move an export of Actual into this book. A repeated run adds only what is new",
    body: actualFields,
    run: async ({ db, book, caller, body, today, changed }) => {
      const actual = await readActual(body.file);
      const { report, change } = takeOver(db, {
        ...{ actual, book: () => book, by: caller.name, today, look: body.look },
      });
      if (change && !body.look) changed(change, "imports.actual");
      return report;
    },
  }),

  // People, history, data
  route({
    method: "GET",
    path: "/books/:book/people",
    about: "People of this server who may be let into the book",
    owner: true,
    run: async ({ people }) => ({ people: await people() }),
  }),
  route({
    method: "POST",
    path: "/books/:book/members",
    about: "Let another person of this server into the book",
    owner: true,
    body: { person_id: f.text(100), name: f.text(80), role: f.one(ROLES) },
    run: async ({ db, book, body, people }) => {
      if (!(await people()).some((p) => p.id === body.person_id))
        throw new Refused("invalid", "person_id");
      db.atomic(() => {
        db.run(
          `INSERT INTO members (id, book_id, person_id, name, role) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (book_id, person_id) DO UPDATE SET role = excluded.role, name = excluded.name`,
          ...[newId(), book, body.person_id, body.name, body.role],
        );
        needOwner(db, book);
      });
      return { person_id: body.person_id };
    },
  }),
  route({
    method: "DELETE",
    path: "/books/:book/members/:id",
    about: "Take a person out of the book",
    owner: true,
    run: ({ db, book, id }) => {
      db.atomic(() => {
        db.run("DELETE FROM members WHERE book_id = ? AND id = ?", book, id);
        needOwner(db, book);
      });
      return null;
    },
  }),
  route({
    method: "GET",
    path: "/books/:book/changes",
    about: "What was changed, newest first",
    query: { limit: "Up to 200; default 50" },
    run: ({ db, book, query }) => ({
      changes: db
        .all(
          "SELECT id, at, by, what, detail, undone FROM changes WHERE book_id = ? ORDER BY nr DESC LIMIT ?",
          ...[book, number(query, "limit", 50, 1, 200)],
        )
        .map((c) => ({ ...c, undone: c.undone === 1 })),
    }),
  }),
  route({
    method: "POST",
    path: "/books/:book/changes/:id/undo",
    about: "Take a change back, unless something of it was changed again since",
    run: ({ db, book, id }) => {
      const result = db.undo(book, id);
      if (result === "missing") throw new Refused("not-found", null, 404);
      if (result === "changed-since") throw new Refused("changed-since", null, 409);
      return { id };
    },
  }),
  route({
    method: "GET",
    path: "/books/:book/export",
    about: "Everything in the book as one JSON file, yours to keep. `POST /imports/book` reads it",
    run: ({ db, book, today }) =>
      streamed(db, (look) => bookText(look, book, today), {
        "content-type": "application/json; charset=utf-8",
      }),
  }),
  route({
    method: "GET",
    path: "/books/:book/export.csv",
    about: "The bookings as a table for a spreadsheet, one row for each part",
    query: {
      from: "First day",
      to: "Last day",
      language: "`de` (semicolons, decimal comma) or `en`; default yours",
    },
    run: ({ db, book, query, caller }) =>
      streamed(
        db,
        (look) =>
          csvText(look, book, {
            from: pattern(query, "from", f.day),
            to: pattern(query, "to", f.day),
            language: asked(query, "language", ["de", "en"]) ?? caller.language,
          }),
        { "content-type": "text/csv; charset=utf-8", "content-disposition": "attachment" },
      ),
  }),
  route({
    method: "POST",
    path: "/imports/book",
    about: "Make a new book from the file of `GET /books/{book}/export`. You become its owner",
    body: {
      file: f.base64("The JSON file, plain or packed with gzip, as base64"),
      name: f.maybe(f.text(80, "Default: the name in the file")),
      look: f.or(f.yes("Only says what is in it and changes nothing"), false),
    },
    run: ({ db, caller, body }) =>
      restoreApart(db, body.file, {
        caller: { person: caller.person, name: caller.name },
        ...{ name: body.name, look: body.look },
      }),
  }),
];

function ruleRoutes(): Route[] {
  const limits = {
    words: f.text(300, "Separated by commas; one of them has to be in the name or the note"),
    account_id: f.or(f.orNull(f.ref("accounts", "Only bookings of this account")), null),
    direction: f.or(f.one(DIRECTIONS, "`out` is money going out"), "any"),
    least: f.or(f.orNull(f.whole(0, 100_000_000_000, "At least so many cents, no sign")), null),
    most: f.or(f.orNull(f.whole(0, 100_000_000_000, "At most so many cents, no sign")), null),
  };
  const needWords = (words: unknown) => {
    if (phrasesOf(String(words)).length === 0) throw new Refused("invalid", "words");
  };
  return [
    ...resource({
      table: "rules",
      path: "rules",
      one: "a rule that gives bookings their categories",
      name: "words",
      fields: {
        ...limits,
        parts: f.list(
          { ...partFields, amount: f.maybe(f.whole(1, 100_000_000_000, "Cents, no sign")) },
          50,
          "One part with `rest`, or percentages that make up the whole",
        ),
        paused: f.or(f.yes(), false),
        position: f.maybe(f.whole(0, 100_000, "The first rule that fits decides; default: last")),
      },
      check: (row, { db, book }) => {
        needWords(row.words);
        if (!partsFitAll(JSON.parse(row.parts as string) as RulePart[]))
          throw new Refused("rule-parts", "parts");
        if (row.least != null && row.most != null && row.least > row.most)
          throw new Refused("invalid", "most");
        row.position ??= Math.max(-1, ...rulesOf(db, book).map((r) => r.position)) + 1;
      },
    }),
    route({
      method: "POST",
      path: "/books/:book/rules/preview",
      about: "Which bookings a rule would fit. Saves nothing",
      reads: true,
      body: { ...limits, id: f.maybe(f.ref("rules", "The rule itself, when it is there already")) },
      run: ({ db, book, body }) => {
        needWords(body.words);
        return previewRule(db, book, body);
      },
    }),
    route({
      method: "POST",
      path: "/books/:book/rules/apply",
      about: "Give bookings without a category what the rules say. Nothing else is touched",
      body: { rule: f.maybe(f.ref("rules", "Only what this rule decides")) },
      run: ({ db, book, body, change }) => {
        let changed = 0;
        change("rules.apply", "", (edit) => {
          changed = applyRules(db, book, edit, body.rule);
        });
        return { changed };
      },
    }),
    route({
      method: "POST",
      path: "/books/:book/rules/order",
      about: "Put the rules in this order; the first one that fits decides",
      body: { rules: f.list({ id: f.ref("rules") }, 1000) },
      run: ({ db, book, body, change }) => {
        change("rules.order", "", (edit) =>
          body.rules.forEach(({ id }, position) => {
            const row = db.row("rules", book, id) as Row & { id: string };
            if (row.position !== position) edit.put("rules", { ...row, position });
          }),
        );
        return { rules: rulesOf(db, book) };
      },
    }),
  ];
}

function potRoutes(): Route[] {
  const fields = {
    name: f.text(80),
    kind: f.or(f.one(POT_KINDS, "`month` for living, `goal` grows until it is reached"), "month"),
    monthly: f.or(f.whole(0, 1_000_000_000, "Cents put in each month"), 0),
    carry: f.or(f.yes("What is left goes into the next month"), false),
    goal: f.or(f.orNull(f.whole(1, 100_000_000_000, "Cents to reach")), null),
    goal_date: f.or(f.orNull(f.day()), null),
    start: f.maybe(f.month("First month it counts; default this month")),
    opening: f.or(f.cents("What was in it at the start"), 0),
    account_id: f.or(f.orNull(f.ref("accounts", "Where the money lies")), null),
    position: f.or(f.whole(0, 10_000, "Order in lists"), 0),
    categories: f.maybe(f.list({ id: f.ref("categories") }, 200, "What is paid from it")),
  };
  const setCategories = (
    call: Pick<Call, "db" | "book">,
    edit: Edit,
    pot: string,
    wanted: readonly { id: string }[],
  ) => {
    const ids = new Set(wanted.map((c) => c.id));
    for (const c of call.db.all<Row & { id: string }>(
      "SELECT * FROM categories WHERE book_id = ?",
      call.book,
    )) {
      if (ids.has(c.id) && c.pot_id !== pot) edit.put("categories", { ...c, pot_id: pot });
      if (!ids.has(c.id) && c.pot_id === pot) edit.put("categories", { ...c, pot_id: null });
    }
  };
  return [
    route({
      method: "POST",
      path: "/books/:book/pots",
      about: "Add a pot",
      body: fields,
      run: (call) => {
        const { categories, ...rest } = call.body;
        const id = newId();
        call.change("pots.add", rest.name, (edit) => {
          edit.put("pots", { id, ...toRow(rest), start: rest.start ?? monthOf(call.today) });
          if (categories) setCategories(call, edit, id, categories);
        });
        return { id };
      },
    }),
    route({
      method: "PATCH",
      path: "/books/:book/pots/:id",
      about: "Change a pot; `categories` replaces what is paid from it",
      body: fields,
      some: true,
      run: (call) => {
        const old = call.db.row("pots", call.book, call.id);
        if (!old) throw new Refused("not-found", null, 404);
        const { categories, ...rest } = call.body;
        call.change("pots.change", String(rest.name ?? old.name), (edit) => {
          edit.put("pots", { ...(old as Row & { id: string }), ...toRow(rest) });
          if (categories) setCategories(call, edit, call.id, categories);
        });
        return { id: call.id };
      },
    }),
    route({
      method: "POST",
      path: "/books/:book/pots/:id/month",
      about: "Put another amount into a pot in one month; null goes back to the usual one",
      body: { month: f.month(), amount: f.orNull(f.cents("Cents")) },
      run: ({ db, book, id, body, change }) => {
        const pot = db.row("pots", book, id);
        if (!pot) throw new Refused("not-found", null, 404);
        const key = `${id}:${body.month}`;
        change("pots.month", String(pot.name), (edit) => {
          if (body.amount === null) edit.remove("pot_months", key);
          else
            edit.put("pot_months", { id: key, pot_id: id, month: body.month, amount: body.amount });
        });
        return { id };
      },
    }),
    route({
      method: "DELETE",
      path: "/books/:book/pots/:id",
      about: "Remove a pot; its categories and bookings stay",
      run: (call) => {
        const pot = call.db.row("pots", call.book, call.id);
        if (!pot) throw new Refused("not-found", null, 404);
        call.change("pots.remove", String(pot.name), (edit) => {
          setCategories(call, edit, call.id, []);
          for (const m of call.db.all<{ id: string }>(
            "SELECT id FROM pot_months WHERE pot_id = ?",
            call.id,
          ))
            edit.remove("pot_months", m.id);
          edit.remove("pots", call.id);
        });
        return null;
      },
    }),
  ];
}

const needOwner = (db: HouseholdDb, book: string) => {
  if (!db.one("SELECT 1 FROM members WHERE book_id = ? AND role = 'owner'", book))
    throw new Refused("last-owner", "role", 409);
};

/** What the routes take for a new row of a table. */
export const newRowFields = (table: Table): Fields | undefined =>
  routes.find((r) => r.method === "POST" && r.path === `/books/:book/${table}`)?.body ??
  (table === "parts" ? partFields : undefined);

/** Sends text while it is read: from a look at the books that stays the same, so that it fits together. */
function streamed(
  db: HouseholdDb,
  write: (look: HouseholdDb) => Generator<string>,
  headers: Record<string, string>,
): Response {
  const look = db.file ? db.snapshot() : db;
  let text: Generator<string> | null;
  try {
    text = write(look);
  } catch (error) {
    if (look !== db) look.close();
    throw error;
  }
  const utf8 = new TextEncoder();
  const end = () => {
    if (!text) return;
    text.return(undefined);
    text = null;
    if (look !== db) look.close();
  };
  const body = new ReadableStream<Uint8Array>({
    async pull(to) {
      // Lets others have their turn between two pieces.
      await new Promise((turn) => setImmediate(turn));
      if (!text) return;
      try {
        const { done, value } = text.next();
        if (!done) return to.enqueue(utf8.encode(value));
        end();
        to.close();
      } catch (error) {
        end();
        to.error(error);
      }
    },
    cancel: end,
  });
  return new Response(body, { headers: { ...headers, "cache-control": "no-store" } });
}

export function createBook(
  db: HouseholdDb,
  caller: Pick<Caller, "person" | "name">,
  body: { name: string; kind?: string },
  source: string | null = null,
): string {
  const id = newId();
  db.run(
    "INSERT INTO books (id, name, kind, currency, source, created_at) VALUES (?, ?, ?, 'EUR', ?, ?)",
    ...[id, body.name, body.kind ?? "private", source, new Date().toISOString()],
  );
  db.run(
    "INSERT INTO members (id, book_id, person_id, name, role) VALUES (?, ?, ?, ?, 'owner')",
    ...[newId(), id, caller.person, caller.name],
  );
  return id;
}

export const answer = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  body === null
    ? new Response(null, { status: 204, headers })
    : new Response(JSON.stringify(body), {
        status,
        headers: {
          "content-type": "application/json; charset=utf-8",
          "cache-control": "no-store",
          ...headers,
        },
      });

export function createHouseholdApi(options: {
  readonly db: HouseholdDb;
  readonly routes: readonly Route[];
  readonly describe: (origin: string) => unknown;
  readonly people: People;
  /** For tests: the day it is. */
  readonly today?: () => string;
}) {
  const { db } = options;
  const table = options.routes.map((r) => ({
    route: r,
    names: [...r.path.matchAll(/:(\w+)/gu)].map((m) => m[1] as string),
    // Ids are letters, digits and dashes; fixed words such as "categorise" stand before `:id` in the list.
    match: new RegExp(`^/api/v1${r.path.replace(/:\w+/gu, "([\\w:-]{1,100})")}$`, "u"),
    fixed: r.path.split("/").filter((p) => p && !p.startsWith(":")).length,
  }));
  table.sort((a, b) => b.fixed - a.fixed);

  return async function handle(request: Request, caller: Caller): Promise<Response | null> {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/v1/")) return null;
    if (url.pathname === "/api/v1/openapi.json" && request.method === "GET")
      return answer(options.describe(url.origin));
    const fits = table.filter((t) => t.match.test(url.pathname));
    const hit = fits.find((t) => t.route.method === request.method);
    if (!hit)
      return answer({ error: fits.length ? "method" : "not-found" }, fits.length ? 405 : 404);
    const { route: r } = hit;
    const found = hit.match.exec(url.pathname) as RegExpExecArray;
    const params = Object.fromEntries(hit.names.map((n, i) => [n, found[i + 1] as string]));
    try {
      const writes = r.method !== "GET" && !r.reads;
      if (writes && !caller.writes) throw new Refused("read-only", null, 403);
      const book = params.book ?? "";
      let role: Role = "viewer";
      if (book) {
        const member = db.one<{ role: Role }>(
          "SELECT role FROM members WHERE book_id = ? AND person_id = ?",
          ...[book, caller.person],
        );
        // Whether a book of others exists is nobody's business.
        if (!member) throw new Refused("not-found", null, 404);
        ({ role } = member);
        if (writes && role === "viewer") throw new Refused("read-only", null, 403);
        if (r.owner && role !== "owner") throw new Refused("owner-only", null, 403);
      }
      let body: unknown = {};
      if (r.body) {
        // A form on a foreign page cannot send JSON without asking first.
        if (!request.headers.get("content-type")?.startsWith("application/json"))
          throw new Refused("json-only", null, 415);
        if (Number(request.headers.get("content-length") ?? 0) > MOST_BODY)
          throw new Refused("too-large", null, 413);
        const text = await request.text();
        if (text.length > MOST_BODY) throw new Refused("too-large", null, 413);
        try {
          body = JSON.parse(text);
        } catch {
          throw new Refused("invalid", "body");
        }
        body = (r.some ? readSome : readFields)(r.body, body, { db, book });
      }
      let done: { id: string; what: string } | null = null;
      const result = await r.run({
        db,
        caller,
        book,
        role,
        id: params.id ?? "",
        query: url.searchParams,
        body: body as Record<string, unknown>,
        today: (options.today ?? serverToday)(),
        people: options.people,
        changed: (id, what) => {
          done = { id, what };
        },
        change: (what, detail, work) => {
          const { result: worked, change } = db.change(book, caller.name, what, detail, work);
          if (change) done = { id: change, what };
          return worked;
        },
      });
      // Whoever asked can offer to take exactly this change back.
      const made = done as { id: string; what: string } | null;
      if (result instanceof Response) return result;
      return answer(result ?? null, r.method === "POST" && !r.reads ? 201 : 200, {
        ...(made ? { "x-change-id": made.id, "x-change-what": made.what } : {}),
      });
    } catch (error) {
      if (!(error instanceof Refused)) throw error;
      return answer(
        { error: error.code, ...(error.field ? { field: error.field } : {}) },
        error.status,
      );
    }
  };
}
