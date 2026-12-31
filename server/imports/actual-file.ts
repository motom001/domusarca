/**
 * Reads an export of Actual ("Export data": a ZIP with `db.sqlite` and `metadata.json`). Only a copy in a
 * temporary folder is opened, and only for reading. What was deleted in Actual is left out here, and merged
 * payees and categories are followed, so the rest of the import sees the book the way Actual shows it.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { MB, readZip, ZipError } from "@basis-app/packages/archive";
import { isDay, isMonth } from "../../shared/dates.ts";
import { Refused } from "../household/fields.ts";

export interface ActualAccount {
  readonly id: string;
  readonly name: string;
  /** Not part of the budget in Actual: savings, loans, depots. */
  readonly off: boolean;
  readonly closed: boolean;
}
export interface ActualGroup {
  readonly id: string;
  readonly name: string;
  readonly income: boolean;
}
export interface ActualCategory extends ActualGroup {
  readonly group: string;
  readonly hidden: boolean;
}
export interface ActualBooking {
  readonly id: string;
  readonly account: string;
  readonly date: string;
  readonly amount: number;
  readonly payee: string;
  readonly payeeId: string | null;
  readonly note: string;
  readonly category: string | null;
  readonly opening: boolean;
  readonly cleared: boolean;
  /** Came from the bank and not by hand. */
  readonly fromBank: boolean;
  /** The other half of a transfer. */
  readonly partner: string | null;
  readonly schedule: string | null;
  readonly children: readonly ActualBooking[];
}
export interface ActualBudget {
  readonly amount: number;
  /** What is overspent stays with the category in the next month. */
  readonly carry: boolean;
}
export interface ActualSchedule {
  readonly id: string;
  readonly name: string;
  readonly completed: boolean;
  readonly account: string | null;
  readonly payee: string;
  readonly payeeId: string | null;
  /** Set when the payee is another account. */
  readonly to: string | null;
  readonly amount: number;
  /** Actual accepts other amounts too: "approximately" or "between". */
  readonly vague: boolean;
  /** A day, or the settings of a repeating date. */
  readonly date: unknown;
  /** Set by the rule of the schedule. */
  readonly category: string | null;
}
export interface ActualBook {
  readonly name: string;
  readonly accounts: readonly ActualAccount[];
  readonly groups: readonly ActualGroup[];
  readonly categories: readonly ActualCategory[];
  /** Oldest first; the parts of a split hang below it. */
  readonly bookings: readonly ActualBooking[];
  readonly schedules: readonly ActualSchedule[];
  /** Each month stands on its own ("tracking") instead of leftovers going on ("envelope"). */
  readonly tracking: boolean;
  /** By category, then month. */
  readonly budgets: ReadonlyMap<string, ReadonlyMap<string, ActualBudget>>;
}

type Raw = Record<string, unknown>;
const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const id = (v: unknown) => (typeof v === "string" && v ? v : null);
const whole = (v: unknown) =>
  Number.isSafeInteger(Math.round(Number(v ?? 0))) ? Math.round(Number(v ?? 0)) : 0;
const yes = (v: unknown) => Number(v ?? 0) === 1;
const json = (v: unknown): unknown => {
  try {
    return JSON.parse(text(v)) as unknown;
  } catch {
    return null;
  }
};
/** 20270131 becomes "2027-01-31", and 202701 "2027-01". */
const dashed = (v: unknown) =>
  String(v ?? "").replace(/^(\d{4})(\d{2})(\d{2})?$/u, (_, y: string, m: string, d?: string) =>
    d ? `${y}-${m}-${d}` : `${y}-${m}`,
  );

const LIMITS = { files: 20, unpacked: 600 * MB };
const NEEDED = ["accounts", "transactions", "payees", "categories", "category_groups"];

export function readActualFile(file: Uint8Array): ActualBook {
  let files: Map<string, Uint8Array>;
  try {
    files = readZip(file, LIMITS);
  } catch (error) {
    if (!(error instanceof ZipError)) throw error;
    throw new Refused(error.key === "zip.tooLarge" ? "too-large" : "actual-file", "file");
  }
  const named = (name: string) =>
    [...files].find(([path]) => path === name || path.endsWith(`/${name}`))?.[1];
  const data = named("db.sqlite");
  if (!data) throw new Refused("actual-file", "file");
  const metadata = json(Buffer.from(named("metadata.json") ?? []).toString("utf8")) as Raw | null;
  const folder = mkdtempSync(join(tmpdir(), "domusarca-actual-"));
  try {
    const path = join(folder, "db.sqlite");
    writeFileSync(path, data, { mode: 0o600 });
    let db: DatabaseSync | undefined;
    try {
      db = new DatabaseSync(path, { readOnly: true });
      db.exec("PRAGMA trusted_schema = OFF");
      return readTables(db, text(metadata?.budgetName));
    } catch (error) {
      if (error instanceof Refused || (error as { code?: string }).code !== "ERR_SQLITE_ERROR")
        throw error;
      throw new Refused("actual-file", "file");
    } finally {
      db?.close();
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

function readTables(db: DatabaseSync, name: string): ActualBook {
  const there = new Set(
    db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all()
      .map((r) => r.name),
  );
  if (NEEDED.some((t) => !there.has(t))) throw new Refused("actual-file", "file");
  // Every column is asked for, because older versions of Actual lack some.
  const rows = (table: string): Raw[] =>
    there.has(table) ? (db.prepare(`SELECT * FROM ${table}`).all() as Raw[]) : [];
  const alive = (table: string) => rows(table).filter((r) => !yes(r.tombstone) && id(r.id));
  const sorted = (list: Raw[]) =>
    list.sort((a, b) => Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0));

  const accounts = sorted(alive("accounts")).map((a) => ({
    ...{ id: a.id as string, name: text(a.name) || "?" },
    ...{ off: yes(a.offbudget), closed: yes(a.closed) },
  }));
  const accountNames = new Map(accounts.map((a) => [a.id, a.name]));
  const groups = sorted(alive("category_groups"));
  const hiddenGroups = new Set(groups.filter((g) => yes(g.hidden)).map((g) => g.id));
  const groupIds = new Set(groups.map((g) => g.id));
  const categories = sorted(alive("categories"))
    .filter((c) => groupIds.has(c.cat_group))
    .map((c) => ({
      ...{ id: c.id as string, name: text(c.name) || "?", income: yes(c.is_income) },
      ...{ group: c.cat_group as string, hidden: yes(c.hidden) || hiddenGroups.has(c.cat_group) },
    }));
  const categoryIds = new Set(categories.map((c) => c.id));
  const moved = new Map(rows("category_mapping").map((r) => [r.id, r.transferId]));
  const category = (v: unknown) => {
    const to = moved.get(v) ?? v;
    return typeof to === "string" && categoryIds.has(to) ? to : null;
  };

  const payees = new Map(rows("payees").map((p) => [p.id, p]));
  const merged = new Map(rows("payee_mapping").map((r) => [r.id, r.targetId]));
  const payee = (v: unknown) => {
    const found = payees.get(merged.get(v) ?? v);
    const to = id(found?.transfer_acct);
    return {
      id: id(found?.id),
      to,
      name: to ? (accountNames.get(to) ?? "") : text(found?.name),
    };
  };

  const children = new Map<string, Raw[]>();
  const tops = [];
  for (const t of sorted(alive("transactions"))) {
    if (!accountNames.has(t.acct as string) || !isDay(dashed(t.date))) continue;
    if (!yes(t.isChild)) tops.push(t);
    else {
      // Before there was a column for it, the id of a part began with the id of the whole.
      const parent = id(t.parent_id) ?? String(t.id).split("/")[0] ?? "";
      children.set(parent, [...(children.get(parent) ?? []), t]);
    }
  }
  const booking = (t: Raw): ActualBooking => {
    const who = payee(t.description);
    return {
      id: t.id as string,
      account: t.acct as string,
      date: dashed(t.date),
      amount: whole(t.amount),
      payee: who.name || text(t.imported_description),
      payeeId: who.id,
      note: text(t.notes),
      category: yes(t.isParent) ? null : category(t.category),
      opening: yes(t.starting_balance_flag),
      cleared: t.cleared === undefined || yes(t.cleared),
      fromBank: id(t.financial_id) !== null,
      partner: id(t.transferred_id),
      schedule: id(t.schedule),
      // Actual counts the order of the parts down.
      children: yes(t.isParent)
        ? [...(children.get(t.id as string) ?? [])].reverse().map(booking)
        : [],
    };
  };
  const bookings = tops.map(booking).sort((a, b) => a.date.localeCompare(b.date));

  const wish = text(rows("preferences").find((p) => p.id === "budgetType")?.value);
  const tracking = wish === "tracking" || wish === "report";
  const budgets = new Map<string, Map<string, ActualBudget>>();
  for (const b of rows(tracking ? "reflect_budgets" : "zero_budgets")) {
    const [month, of] = [dashed(b.month), category(b.category)];
    // The budget of a deleted category does not move along in Actual either.
    if (!isMonth(month) || of === null || of !== b.category) continue;
    const months = budgets.get(of) ?? new Map<string, ActualBudget>();
    months.set(month, { amount: whole(b.amount), carry: yes(b.carryover) });
    budgets.set(of, months);
  }

  const rules = new Map(alive("rules").map((r) => [r.id, r]));
  const schedules = alive("schedules").flatMap((s): ActualSchedule[] => {
    const rule = rules.get(s.rule);
    const conditions = json(rule?.conditions);
    if (!Array.isArray(conditions)) return [];
    const actions = json(rule?.actions);
    const condition = (...fields: string[]) =>
      (conditions as Raw[]).find((c) => fields.includes(c.field as string));
    const who = payee(condition("description", "payee")?.value);
    const amount = condition("amount");
    const range = amount?.value as { num1?: unknown; num2?: unknown } | number | undefined;
    const set = (Array.isArray(actions) ? (actions as Raw[]) : []).find(
      (a) => a.op === "set" && a.field === "category",
    );
    const account = id(condition("acct", "account")?.value);
    return [
      {
        id: s.id as string,
        name: text(s.name),
        completed: yes(s.completed),
        account: account && accountNames.has(account) ? account : null,
        payee: who.name,
        payeeId: who.id,
        to: who.to && accountNames.has(who.to) ? who.to : null,
        amount:
          typeof range === "object" && range !== null
            ? whole((Number(range.num1) + Number(range.num2)) / 2)
            : whole(range),
        vague: amount?.op !== "is",
        date: condition("date")?.value,
        category: category(set?.value),
      },
    ];
  });

  return {
    ...{ name, accounts, categories, bookings, schedules, tracking, budgets },
    groups: groups.map((g) => ({
      ...{ id: g.id as string, name: text(g.name) || "?", income: yes(g.is_income) },
    })),
  };
}
