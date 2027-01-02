/**
 * A whole book as one JSON file, and a new book made from such a file. Which columns there are is read from the
 * database, and which values they may hold from the routes, so a new column or table needs nothing here.
 */
import { createHash, randomBytes } from "node:crypto";
import type { BookReport } from "../../shared/model.ts";
import { TRANSACTION_KINDS } from "../../shared/model.ts";
import { TABLES, type HouseholdDb, type Row, type Table, type Value } from "./db.ts";
import { f, readFields, Refused, type Fields } from "./fields.ts";
import { jsonRows, NoJson, parse } from "./json-rows.ts";

const FORMAT = "domusarca-book";
const VERSION = 1;

/** The whole file as text, a few rows at a time: a large book never lies in memory as a whole. */
export function* bookText(db: HouseholdDb, book: string, today: string): Generator<string> {
  const head = {
    ...{ format: FORMAT, version: VERSION, saved: today },
    book: db.one("SELECT name, kind, currency, source FROM books WHERE id = ?", book),
  };
  let text = JSON.stringify(head).slice(0, -1);
  for (const table of TABLES) {
    text += `,${JSON.stringify(table)}:[`;
    let comma = "";
    for (const row of db.each(`SELECT * FROM ${table} WHERE book_id = ?`, book)) {
      const { book_id: _, ...own } = row;
      text +=
        comma +
        JSON.stringify(
          table === "ways"
            ? { ...own, options: JSON.parse(own.options as string) as unknown }
            : own,
        );
      comma = ",";
      if (text.length < 65_536) continue;
      yield text;
      text = "";
    }
    text += "]";
  }
  yield `${text}}`;
}

type Loose = Record<string, unknown>;
type Whole = Row & { id: string };
const isObject = (v: unknown): v is Loose =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const broken = (where: string) => new Refused("file-broken", where);

/** Written by people: whatever stands there is no list of ours. */
const PROSE = new Set(["name", "note", "payee", "owner", "owed_by", "words", "created_by"]);

/** The same JSON with new ids, also those inside. */
function renamed(text: string, ids: ReadonlyMap<string, string>): string {
  try {
    return JSON.stringify(JSON.parse(text), (_, v: unknown) =>
      typeof v === "string" ? (ids.get(v) ?? v) : v,
    );
  } catch {
    return text;
  }
}

/** Values no route takes as they are kept. */
const MORE: Partial<Record<Table, Fields>> = {
  pot_months: { month: f.month(), amount: f.cents() },
  transactions: {
    kind: f.one(TRANSACTION_KINDS),
    plan_date: f.orNull(f.day()),
    created_at: f.text(40),
  },
};

/** Bookings and their parts; of everything else there is so little that its ids fit into memory. */
const MANY = new Set<Table>(["transactions", "parts"]);
const isTable = (key: string): key is Table => (TABLES as readonly string[]).includes(key);

interface Head {
  readonly name: string;
  readonly kind: string;
  readonly source: string | null;
  readonly saved: string | null;
  /** New ids of the rows other rows name inside a list. */
  readonly ids: ReadonlyMap<string, string>;
}

/** New ids: the same for the same old one, so none of a hundred thousand has to be remembered. */
function renamer() {
  const salt = randomBytes(16);
  return (old: string) => {
    const hex = createHash("sha256").update(salt).update(old).digest("hex");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
  };
}

const rowOf = (table: Table, text: string): Loose & { id: string } => {
  const row = parse(text);
  if (!isObject(row) || typeof row.id !== "string" || !row.id) throw broken(table);
  return row as Loose & { id: string };
};

/** The first reading: what the file is, and the ids in it. */
function headOf(path: string, newIdOf: (old: string) => string): Head {
  const values: Loose = {};
  const ids = new Map<string, string>();
  let unknown = false;
  for (const piece of jsonRows(path)) {
    const { key } = piece;
    if ("value" in piece) values[key] = piece.value;
    else if (!isTable(key)) unknown = true;
    else if ("row" in piece && !MANY.has(key)) {
      const { id } = rowOf(key, piece.row);
      if (ids.has(id)) throw broken(key);
      ids.set(id, newIdOf(id));
    }
  }
  const { format, version, saved, book } = values;
  if (format !== FORMAT || !isObject(book)) throw new Refused("file-book");
  if (typeof version !== "number" || version > VERSION) throw new Refused("file-newer");
  // A list this version does not know would be lost without a word.
  if (unknown) throw new Refused("file-newer");
  for (const table of TABLES) if (values[table] !== undefined) throw broken(table);
  const { name, kind, currency, source } = book;
  const own = typeof name === "string" ? name.trim().slice(0, 80) : "";
  if (!own || (kind !== "private" && kind !== "business") || currency !== "EUR")
    throw broken("book");
  return {
    ...{ name: own, kind, ids },
    source: typeof source === "string" ? source.slice(0, 40) : null,
    saved: typeof saved === "string" ? saved.slice(0, 10) : null,
  };
}

/** Makes rows of the file into rows of the database, each with a new id. */
function readerOf(db: HouseholdDb, table: Table, head: Head, newIdOf: (old: string) => string) {
  const columns = new Map(
    db
      .all<{ name: string; type: string; notnull: number }>(`PRAGMA table_info(${table})`)
      .map((c) => [c.name, c]),
  );
  const links = new Map(
    db
      .all<{ table: string; from: string }>(`PRAGMA foreign_key_list(${table})`)
      .filter((k) => k.table !== "books")
      .map((k) => [k.from, k.table as Table]),
  );
  const read = (name: string, value: unknown): Value => {
    const column = columns.get(name);
    if (!column || name === "book_id") throw new Refused("file-newer");
    const where = `${table}.${name}`;
    if (value === null) {
      if (column.notnull) throw broken(where);
      return null;
    }
    if (column.type === "INTEGER") {
      if (!Number.isSafeInteger(value)) throw broken(where);
      return value as number;
    }
    const text = typeof value === "object" ? JSON.stringify(value) : value;
    if (typeof text !== "string") throw broken(where);
    const link = links.get(name);
    // The database itself finds a link to a booking that is not there.
    if (link && !MANY.has(link) && !head.ids.has(text)) throw broken(where);
    // A row that is gone stays gone; its old id must never point into another book.
    if (link || (name.endsWith("_id") && name !== "source_id")) return newIdOf(text);
    // Some columns hold lists that name categories or accounts too.
    if (/^[[{]/u.test(text) && !PROSE.has(name)) return renamed(text, head.ids);
    return text;
  };
  return (text: string): Whole => {
    const { id, ...row } = rowOf(table, text);
    const made = Object.fromEntries(
      Object.entries(row).map(([name, value]) => [name, read(name, value)]),
    );
    return {
      ...made,
      id: table === "pot_months" ? `${made.pot_id}:${made.month}` : newIdOf(id),
    };
  };
}

/** Holds what was read in against what the routes would have taken. */
function check(db: HouseholdDb, book: string, table: Table, fields: Fields) {
  const context = { db, book };
  for (const row of db.each(`SELECT * FROM ${table} WHERE book_id = ?`, book)) {
    const values: Loose = {};
    const present: Fields = {};
    for (const [name, field] of Object.entries(fields)) {
      let value: unknown = row[name];
      if (value === undefined || (value === null && field.optional && !("anyOf" in field.schema)))
        continue;
      const { type, maxLength } = field.schema as { type?: string; maxLength?: number };
      if (type === "boolean" && (value === 0 || value === 1)) value = value === 1;
      if (type === "array") {
        try {
          value = JSON.parse(String(value));
        } catch {
          throw broken(`${table}.${name}`);
        }
      }
      // Moving over from elsewhere may have made a longer note than the page would take.
      if (typeof value === "string" && maxLength) value = value.trim().slice(0, maxLength);
      values[name] = value;
      present[name] = field;
    }
    try {
      readFields(present, values, context);
    } catch (error) {
      if (error instanceof Refused) throw broken(`${table}.${error.field ?? ""}`);
      throw error;
    }
  }
}

/** Thrown to take everything back after a look at what would come. */
class OnlyLooking extends Error {}

export interface RestoreOptions {
  /** Where the file lies, unpacked. */
  readonly path: string;
  readonly by: string;
  readonly look: boolean;
  /** Makes the empty book. */
  readonly make: (book: { name: string; source: string | null }) => string;
  readonly name?: string | undefined;
  /** What the routes take for a new row of a table. */
  readonly fieldsOf: (table: Table) => Fields | undefined;
}

/** Makes a new book from a file, all or nothing. Reads row by row, so the size of the book does not matter. */
export function restoreBook(db: HouseholdDb, options: RestoreOptions): BookReport {
  try {
    return restore(db, options);
  } catch (error) {
    throw error instanceof NoJson ? new Refused("file-book") : error;
  }
}

function restore(db: HouseholdDb, options: RestoreOptions): BookReport {
  const newIdOf = renamer();
  const head = headOf(options.path, newIdOf);
  let report: BookReport | undefined;
  try {
    db.atomic(() => {
      const book = options.make({
        name: options.name ?? head.name,
        source: head.source,
      });
      db.run("UPDATE books SET kind = ? WHERE id = ?", head.kind, book);
      const counts = new Map<Table, number>();
      db.change(book, options.by, "book.start", "", (edit) => {
        const readers = new Map(TABLES.map((t) => [t, readerOf(db, t, head, newIdOf)]));
        for (const piece of jsonRows(options.path)) {
          if (!("row" in piece) || !isTable(piece.key)) continue;
          edit.put(piece.key, (readers.get(piece.key) as (text: string) => Whole)(piece.row));
          counts.set(piece.key, (counts.get(piece.key) ?? 0) + 1);
        }
      });
      const count = (table: Table) => counts.get(table) ?? 0;
      // Two rows with the same id would have become one.
      for (const table of TABLES)
        if (
          db.one<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table} WHERE book_id = ?`, book)?.n !==
          count(table)
        )
          throw broken(table);
      for (const table of TABLES)
        check(db, book, table, { ...options.fieldsOf(table), ...MORE[table] });
      if (!db.categoriesHold(book)) throw broken("categories.parent_id");
      const off = db.one(
        `SELECT 1 FROM transactions t JOIN parts p ON p.transaction_id = t.id WHERE t.book_id = ?
         GROUP BY t.id HAVING SUM(p.amount) <> t.amount LIMIT 1`,
        book,
      );
      if (off) throw broken("parts.amount");
      const { from, to } = db.one<{ from: string | null; to: string | null }>(
        'SELECT MIN(date) AS "from", MAX(date) AS "to" FROM transactions WHERE book_id = ?',
        book,
      ) ?? { from: null, to: null };
      report = {
        ...{ id: book, name: head.name, from, to },
        saved: head.saved,
        added: {
          transactions: count("transactions"),
          accounts: count("accounts"),
          categories: count("categories"),
          plans: count("plans"),
          pots: count("pots"),
        },
      };
      if (options.look) throw new OnlyLooking();
    });
  } catch (error) {
    // A column that is missing in the file and has no usual value.
    if ((error as { code?: string }).code === "ERR_SQLITE_ERROR") throw broken("body");
    if (!(error instanceof OnlyLooking)) throw error;
  }
  return report as BookReport;
}
