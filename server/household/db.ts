/**
 * The household books: one SQLite file beside the accounts of the people. Every row belongs to a book, so one
 * installation holds several of them, each with its own members. Every change goes through `change`, which
 * keeps what was there before: that is what "undo" brings back.
 */
import { randomUUID } from "node:crypto";
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { MOST_LEVELS } from "../../shared/categories.ts";
import { today } from "../../shared/dates.ts";

export type Value = string | number | null;
export type Row = Record<string, Value>;

/** Each entry runs once, in this order. Never change one that was released; add another. */
const MIGRATIONS = [
  `
  CREATE TABLE books (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL, currency TEXT NOT NULL,
    example INTEGER NOT NULL DEFAULT 0, source TEXT, created_at TEXT NOT NULL);
  CREATE TABLE members (
    id TEXT PRIMARY KEY, book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    person_id TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL, UNIQUE (book_id, person_id));
  CREATE TABLE accounts (
    id TEXT PRIMARY KEY, book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    name TEXT NOT NULL, kind TEXT NOT NULL, everyday INTEGER NOT NULL, overdraft INTEGER NOT NULL DEFAULT 0,
    closed INTEGER NOT NULL DEFAULT 0, position INTEGER NOT NULL DEFAULT 0, source_id TEXT);
  CREATE TABLE groups (
    id TEXT PRIMARY KEY, book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    name TEXT NOT NULL, income INTEGER NOT NULL DEFAULT 0, position INTEGER NOT NULL DEFAULT 0, source_id TEXT);
  CREATE TABLE pots (
    id TEXT PRIMARY KEY, book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    name TEXT NOT NULL, kind TEXT NOT NULL, monthly INTEGER NOT NULL DEFAULT 0, carry INTEGER NOT NULL DEFAULT 0,
    goal INTEGER, goal_date TEXT, start TEXT NOT NULL, opening INTEGER NOT NULL DEFAULT 0,
    account_id TEXT REFERENCES accounts(id), position INTEGER NOT NULL DEFAULT 0, source_id TEXT);
  CREATE TABLE pot_months (
    id TEXT PRIMARY KEY, book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    pot_id TEXT NOT NULL REFERENCES pots(id) ON DELETE CASCADE, month TEXT NOT NULL, amount INTEGER NOT NULL);
  CREATE TABLE categories (
    id TEXT PRIMARY KEY, book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    group_id TEXT NOT NULL REFERENCES groups(id), name TEXT NOT NULL, pot_id TEXT REFERENCES pots(id),
    hidden INTEGER NOT NULL DEFAULT 0, position INTEGER NOT NULL DEFAULT 0, source_id TEXT);
  CREATE TABLE plans (
    id TEXT PRIMARY KEY, book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    name TEXT NOT NULL, account_id TEXT NOT NULL REFERENCES accounts(id),
    to_account_id TEXT REFERENCES accounts(id), category_id TEXT REFERENCES categories(id),
    amount INTEGER NOT NULL, kind TEXT NOT NULL, unit TEXT NOT NULL, every INTEGER NOT NULL,
    start TEXT NOT NULL, "end" TEXT, paused INTEGER NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '',
    source_id TEXT);
  CREATE TABLE transactions (
    id TEXT PRIMARY KEY, book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    account_id TEXT NOT NULL REFERENCES accounts(id), date TEXT NOT NULL, amount INTEGER NOT NULL,
    payee TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL, state TEXT NOT NULL,
    source TEXT NOT NULL, source_id TEXT, transfer_id TEXT, plan_id TEXT REFERENCES plans(id), plan_date TEXT,
    created_by TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);
  CREATE INDEX transactions_day ON transactions (book_id, date);
  CREATE INDEX transactions_account ON transactions (account_id, date);
  CREATE INDEX transactions_source ON transactions (account_id, source_id);
  CREATE INDEX transactions_plan ON transactions (plan_id);
  CREATE TABLE parts (
    id TEXT PRIMARY KEY, book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    transaction_id TEXT NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
    position INTEGER NOT NULL DEFAULT 0, category_id TEXT REFERENCES categories(id),
    amount INTEGER NOT NULL, mode TEXT NOT NULL DEFAULT 'rest', share INTEGER, note TEXT NOT NULL DEFAULT '');
  CREATE INDEX parts_transaction ON parts (transaction_id);
  CREATE INDEX parts_category ON parts (category_id);
  CREATE TABLE ways (
    id TEXT PRIMARY KEY, book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    name TEXT NOT NULL, start TEXT NOT NULL, months INTEGER NOT NULL, options TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '');
  CREATE TABLE file_shapes (
    id TEXT PRIMARY KEY, book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    head TEXT NOT NULL, account_id TEXT REFERENCES accounts(id) ON DELETE CASCADE, columns TEXT NOT NULL);
  CREATE TABLE changes (
    id TEXT PRIMARY KEY, book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE, nr INTEGER NOT NULL,
    at TEXT NOT NULL, by TEXT NOT NULL, what TEXT NOT NULL, detail TEXT NOT NULL, undone INTEGER NOT NULL DEFAULT 0);
  CREATE INDEX changes_book ON changes (book_id, nr);
  CREATE TABLE change_rows (
    change_id TEXT NOT NULL REFERENCES changes(id) ON DELETE CASCADE, nr INTEGER NOT NULL,
    tbl TEXT NOT NULL, row_id TEXT NOT NULL, before TEXT, PRIMARY KEY (change_id, nr));
  CREATE INDEX change_rows_row ON change_rows (tbl, row_id);
  `,
  // Payment services: where they take their money from, and what stands behind a purchase.
  `
  ALTER TABLE accounts ADD COLUMN owner TEXT NOT NULL DEFAULT '';
  ALTER TABLE accounts ADD COLUMN funded_by TEXT REFERENCES accounts(id);
  ALTER TABLE transactions ADD COLUMN covers_id TEXT;
  CREATE INDEX transactions_covers ON transactions (covers_id);
  `,
  // Loans and new prices.
  `
  ALTER TABLE accounts ADD COLUMN interest INTEGER;
  ALTER TABLE plans ADD COLUMN prices TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE plans ADD COLUMN last_amount INTEGER;
  `,
  // Rules that give bookings their categories; a booking remembers which one did it.
  `
  CREATE TABLE rules (
    id TEXT PRIMARY KEY, book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    words TEXT NOT NULL, account_id TEXT REFERENCES accounts(id), direction TEXT NOT NULL,
    least INTEGER, most INTEGER, parts TEXT NOT NULL, paused INTEGER NOT NULL DEFAULT 0,
    position INTEGER NOT NULL DEFAULT 0);
  ALTER TABLE transactions ADD COLUMN rule_id TEXT;
  `,
  `
  ALTER TABLE categories ADD COLUMN parent_id TEXT REFERENCES categories(id);
  CREATE INDEX categories_parent ON categories (parent_id);
  `,
  // Money that comes back: how much is expected and from whom, and which payment a booking brings it for.
  `
  ALTER TABLE transactions ADD COLUMN owed INTEGER;
  ALTER TABLE transactions ADD COLUMN owed_by TEXT NOT NULL DEFAULT '';
  ALTER TABLE transactions ADD COLUMN refunds_id TEXT;
  CREATE INDEX transactions_refunds ON transactions (refunds_id);
  `,
  // For books of many years: what every page asks for is answered from an index alone.
  `
  DROP INDEX transactions_day;
  CREATE INDEX transactions_day ON transactions (book_id, date, covers_id, amount);
  DROP INDEX transactions_account;
  CREATE INDEX transactions_balance ON transactions (account_id, date, amount, state);
  CREATE INDEX transactions_amount ON transactions (amount, book_id, date);
  CREATE INDEX transactions_normal ON transactions (book_id, id) WHERE kind = 'normal';
  CREATE INDEX transactions_entered ON transactions (book_id, covers_id) WHERE state = 'entered';
  CREATE INDEX transactions_covering ON transactions (account_id, covers_id) WHERE covers_id IS NOT NULL;
  CREATE INDEX transactions_planned ON transactions (book_id, plan_date, plan_id) WHERE plan_id IS NOT NULL;
  CREATE INDEX transactions_owed ON transactions (book_id, date) WHERE owed IS NOT NULL;
  DROP INDEX parts_transaction;
  CREATE INDEX parts_transaction ON parts (transaction_id, category_id);
  DROP INDEX parts_category;
  CREATE INDEX parts_category ON parts (category_id, transaction_id, amount);
  `,
];

/** Tables whose rows people change; each has `id` and `book_id`. */
export const TABLES = [
  "accounts",
  "groups",
  "pots",
  "pot_months",
  "categories",
  "plans",
  "transactions",
  "parts",
  "ways",
  "rules",
] as const;
export type Table = (typeof TABLES)[number];

/** The tables that grow with the years, in the order their rows need each other. */
const LONG: readonly string[] = ["transactions", "parts", "change_rows"];
/** Rows copied before others have their turn. */
const AT_ONCE = 2000;
/** Where a book comes from while it is still on its way. */
const UNFINISHED = "unfinished";

export const newId = () => randomUUID();

export interface Edit {
  /** Adds or replaces a row. */
  put(table: Table, row: Row & { id: string }): void;
  remove(table: Table, id: string): void;
}

/** Thrown to give up an undo that would leave the book broken. */
class NoWayBack extends Error {}

export class HouseholdDb {
  readonly sql: DatabaseSync;
  private readonly statements = new Map<string, ReturnType<DatabaseSync["prepare"]>>();
  private readonly columns = new Map<string, readonly string[]>();

  constructor(path = ":memory:") {
    this.sql = new DatabaseSync(path);
    this.sql.exec(
      // The command line may write while the app runs, so one waits for the other.
      "PRAGMA busy_timeout = 10000; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA synchronous = NORMAL;",
    );
    const { user_version: at } = this.sql.prepare("PRAGMA user_version").get() as {
      user_version: number;
    };
    if (at > MIGRATIONS.length)
      throw new Error(
        "The database was made by a newer version of DomusArca. Please update the app.",
      );
    for (let i = at; i < MIGRATIONS.length; i++)
      this.atomic(() => this.sql.exec(`${MIGRATIONS[i]}; PRAGMA user_version = ${i + 1};`));
  }

  private statement(text: string) {
    let s = this.statements.get(text);
    if (!s) this.statements.set(text, (s = this.sql.prepare(text)));
    return s;
  }
  all<T = Row>(text: string, ...values: SQLInputValue[]): T[] {
    return this.statement(text).all(...values) as T[];
  }
  one<T = Row>(text: string, ...values: SQLInputValue[]): T | undefined {
    return this.statement(text).get(...values) as T | undefined;
  }
  /** Row by row, for what may be too much at once. */
  *each<T = Row>(text: string, ...values: SQLInputValue[]): Generator<T> {
    // A statement of its own: a shared one would begin again when somebody else asks the same.
    yield* this.sql.prepare(text).iterate(...values) as Iterable<T>;
  }
  run(text: string, ...values: SQLInputValue[]) {
    return this.statement(text).run(...values);
  }
  /** One row of a book; a row of another book does not exist here. */
  row(table: Table, book: string, id: string): Row | undefined {
    return this.one(`SELECT * FROM ${table} WHERE id = ? AND book_id = ?`, id, book);
  }

  private depth = 0;
  /** All or nothing. Inside another one it is part of that one. */
  atomic<T>(work: () => T): T {
    if (this.depth > 0) return work();
    this.sql.exec("BEGIN IMMEDIATE; PRAGMA defer_foreign_keys = ON;");
    this.depth++;
    try {
      const result = work();
      this.sql.exec("COMMIT");
      return result;
    } catch (error) {
      this.sql.exec("ROLLBACK");
      throw error;
    } finally {
      this.depth--;
    }
  }

  private write(table: Table, row: Row) {
    let columns = this.columns.get(table);
    if (!columns) {
      columns = this.all<{ name: string }>(`PRAGMA table_info(${table})`).map((c) => c.name);
      this.columns.set(table, columns);
    }
    const names = columns.filter((c) => row[c] !== undefined);
    const set = names.filter((c) => c !== "id").map((c) => `"${c}" = excluded."${c}"`);
    this.run(
      `INSERT INTO ${table} (${names.map((c) => `"${c}"`).join(", ")}) VALUES (${names.map(() => "?").join(", ")})
       ON CONFLICT (id) DO UPDATE SET ${set.join(", ")}`,
      ...names.map((c) => row[c] as Value),
    );
  }

  /** One step a person took: everything in it is saved together, shown in the history and can be undone. */
  change<T>(
    book: string,
    by: string,
    what: string,
    detail: string,
    work: (edit: Edit) => T,
  ): { result: T; change: string | null } {
    return this.atomic(() => {
      const id = newId();
      this.run(
        `INSERT INTO changes (id, book_id, nr, at, by, what, detail)
         VALUES (?, ?, (SELECT COALESCE(MAX(nr), 0) + 1 FROM changes WHERE book_id = ?), ?, ?, ?, ?)`,
        ...[id, book, book, new Date().toISOString(), by, what, detail.slice(0, 200)],
      );
      let nr = 0;
      const keep = (table: Table, rowId: string) => {
        const before = this.one(`SELECT * FROM ${table} WHERE id = ?`, rowId);
        if (before && before.book_id !== book) throw new Error("A row of another book");
        this.run(
          "INSERT INTO change_rows (change_id, nr, tbl, row_id, before) VALUES (?, ?, ?, ?, ?)",
          ...[id, nr++, table, rowId, before ? JSON.stringify(before) : null],
        );
        return before;
      };
      const result = work({
        put: (table, row) => {
          keep(table, row.id);
          this.write(table, { ...row, book_id: book });
        },
        remove: (table, rowId) => {
          if (keep(table, rowId)) this.run(`DELETE FROM ${table} WHERE id = ?`, rowId);
        },
      });
      if (nr === 0) this.run("DELETE FROM changes WHERE id = ?", id);
      return { result, change: nr === 0 ? null : id };
    });
  }

  /** Every category hangs on its group, through categories of the same group, and not too deep. */
  categoriesHold(book: string): boolean {
    return !this.one(
      `WITH RECURSIVE tree (id, group_id, level) AS (
         SELECT id, group_id, 1 FROM categories WHERE book_id = ?1 AND parent_id IS NULL
         UNION ALL
         SELECT c.id, c.group_id, tree.level + 1 FROM categories c JOIN tree
           ON c.parent_id = tree.id AND c.group_id = tree.group_id WHERE tree.level < ?2)
       SELECT 1 FROM categories WHERE book_id = ?1 AND id NOT IN (SELECT id FROM tree) LIMIT 1`,
      ...[book, MOST_LEVELS],
    );
  }

  /** Takes a change back, unless something of it was changed again since. */
  undo(book: string, change: string): "done" | "missing" | "changed-since" {
    try {
      return this.takeBack(book, change);
    } catch (error) {
      if (error instanceof NoWayBack) return "changed-since";
      throw error;
    }
  }

  private takeBack(book: string, change: string): "done" | "missing" | "changed-since" {
    return this.atomic(() => {
      const found = this.one<{ nr: number }>(
        "SELECT nr FROM changes WHERE id = ? AND book_id = ? AND undone = 0",
        ...[change, book],
      );
      if (!found) return "missing";
      const later = this.one(
        `SELECT 1 FROM change_rows mine
         JOIN change_rows other ON other.tbl = mine.tbl AND other.row_id = mine.row_id
         JOIN changes c ON c.id = other.change_id
         WHERE mine.change_id = ? AND c.book_id = ? AND c.undone = 0 AND c.nr > ? LIMIT 1`,
        ...[change, book, found.nr],
      );
      if (later) return "changed-since";
      const rows = this.all<{ tbl: Table; row_id: string; before: string | null }>(
        "SELECT tbl, row_id, before FROM change_rows WHERE change_id = ? ORDER BY nr DESC",
        change,
      );
      // First what comes back, then what goes: deleting a row takes the parts hanging on it along.
      for (const r of rows) if (r.before !== null) this.write(r.tbl, JSON.parse(r.before) as Row);
      for (const r of rows)
        if (r.before === null) this.run(`DELETE FROM ${r.tbl} WHERE id = ?`, r.row_id);
      // Something added since may hang on what goes, or categories would end up inside each other.
      if (
        rows.some((r) => r.before === null && this.stillUsed(r.tbl, r.row_id)) ||
        (rows.some((r) => r.tbl === "categories") && !this.categoriesHold(book))
      )
        throw new NoWayBack();
      this.run("UPDATE changes SET undone = 1 WHERE id = ?", change);
      return "done";
    });
  }

  /** Whether a row that is gone is still named by another one. */
  private stillUsed(table: Table, id: string): boolean {
    // Rules name categories inside a list, where the database does not look.
    if (
      table === "categories" &&
      this.one("SELECT 1 FROM rules WHERE instr(parts, json_quote(?)) > 0 LIMIT 1", id)
    )
      return true;
    return TABLES.some((other) =>
      this.all<{ table: string; from: string }>(`PRAGMA foreign_key_list(${other})`).some(
        (key) =>
          key.table === table &&
          this.one(`SELECT 1 FROM ${other} WHERE "${key.from}" = ? LIMIT 1`, id),
      ),
    );
  }

  /** The file the books lie in; null when they live in memory. */
  get file(): string | null {
    return this.sql.location();
  }

  /** A second look at the books that stays as they are now, whatever is changed meanwhile. Close it afterwards. */
  snapshot(): HouseholdDb {
    if (!this.file) throw new Error("Books in memory have no second look");
    const look = new HouseholdDb(this.file);
    look.sql.exec("BEGIN");
    look.one("SELECT 1 FROM books LIMIT 1");
    return look;
  }

  /**
   * Takes a book out of a file that was made beside this one. Many years of bookings take a while, so others have
   * their turn in between; nobody sees the book before its members are there, and those come last.
   */
  async takeIn(file: string) {
    const made = `made_${randomUUID().replaceAll("-", "")}`;
    this.sql.prepare(`ATTACH DATABASE ? AS ${made}`).run(file);
    // Not through `statement`: the name is another one each time.
    const look = <T>(text: string) => this.sql.prepare(text).all() as T[];
    const books = look<{ id: string; source: string | null }>(
      `SELECT id, source FROM ${made}.books`,
    );
    const copy = (table: string, after = 0, to = Number.MAX_SAFE_INTEGER) => {
      const names = this.all<{ name: string }>(`PRAGMA main.table_info(${table})`)
        .map((c) => `"${c.name}"`)
        .join(", ");
      this.sql
        .prepare(
          `INSERT INTO main.${table} (${names}) SELECT ${names} FROM ${made}.${table}
           WHERE rowid > ? AND rowid <= ?`,
        )
        .run(after, to);
    };
    try {
      this.sql.exec(`UPDATE ${made}.books SET source = '${UNFINISHED}'`);
      this.atomic(() => {
        for (const table of ["books", ...TABLES.filter((t) => !LONG.includes(t)), "changes"])
          copy(table);
      });
      for (const table of LONG) {
        const last =
          look<{ last: number | null }>(`SELECT MAX(rowid) AS last FROM ${made}.${table}`)[0]
            ?.last ?? 0;
        for (let at = 0; at < last; at += AT_ONCE) {
          this.atomic(() => copy(table, at, at + AT_ONCE));
          await new Promise((turn) => setImmediate(turn));
        }
      }
      this.atomic(() => {
        for (const { id, source } of books)
          this.run("UPDATE books SET source = ? WHERE id = ?", source, id);
        copy("members");
      });
    } catch (error) {
      for (const { id } of books) this.run("DELETE FROM books WHERE id = ?", id);
      throw error;
    } finally {
      this.sql.exec(`DETACH DATABASE ${made}`);
    }
  }

  /** For the start: a book whose taking in was cut off. Nobody has seen it. */
  clearUnfinished() {
    this.run("DELETE FROM books WHERE source = ?", UNFINISHED);
  }

  /** One copy a day; says the name of the file when it made one. */
  backup(folder: string, keep = 14): string | null {
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    const name = `household-${today()}.db`;
    const files = readdirSync(folder).filter((f) => /^household-[\d-]{10}\.db$/u.test(f));
    const missing = !files.includes(name);
    if (missing) {
      this.run("VACUUM INTO ?", join(folder, name));
      files.push(name);
    }
    for (const old of files.sort().slice(0, -keep)) rmSync(join(folder, old));
    return missing ? name : null;
  }

  close() {
    this.sql.close();
  }
}
