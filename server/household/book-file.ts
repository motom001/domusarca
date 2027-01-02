/**
 * A whole book as one JSON file, and a new book made from such a file. Which columns there are is read from the
 * database, and which values they may hold from the routes, so a new column or table needs nothing here.
 */
import { gunzipSync } from "node:zlib";
import type { BookReport } from "../../shared/model.ts";
import { TRANSACTION_KINDS } from "../../shared/model.ts";
import { newId, TABLES, type HouseholdDb, type Row, type Table, type Value } from "./db.ts";
import { f, readFields, Refused, type Fields } from "./fields.ts";

const FORMAT = "domusarca-book";
const VERSION = 1;

export function bookFile(db: HouseholdDb, book: string, today: string) {
  return {
    format: FORMAT,
    version: VERSION,
    saved: today,
    book: db.one("SELECT name, kind, currency, source FROM books WHERE id = ?", book),
    ...Object.fromEntries(
      TABLES.map((t) => [
        t,
        db
          .all(`SELECT * FROM ${t} WHERE book_id = ?`, book)
          .map(({ book_id: _, ...row }) =>
            t === "ways" ? { ...row, options: JSON.parse(row.options as string) as unknown } : row,
          ),
      ]),
    ),
  };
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

/** The rows of the file as rows of the database, each with a new id. */
function rowsOf(db: HouseholdDb, file: Loose): Map<Table, Whole[]> {
  const known = new Set<string>(TABLES);
  // A list this version does not know would be lost without a word.
  if (Object.entries(file).some(([key, v]) => Array.isArray(v) && !known.has(key)))
    throw new Refused("file-newer");
  const ids = new Map<string, string>();
  const given = TABLES.map((table) => {
    const rows = file[table] ?? [];
    if (!Array.isArray(rows)) throw broken(table);
    for (const row of rows as unknown[]) {
      const id = isObject(row) ? row.id : undefined;
      if (typeof id !== "string" || !id || ids.has(id)) throw broken(table);
      ids.set(id, newId());
    }
    return [table, rows as Loose[]] as const;
  });
  const out = new Map<Table, Whole[]>();
  for (const [table, rows] of given) {
    const columns = new Map(
      db
        .all<{ name: string; type: string; notnull: number }>(`PRAGMA table_info(${table})`)
        .map((c) => [c.name, c]),
    );
    const links = new Set(
      db
        .all<{ table: string; from: string }>(`PRAGMA foreign_key_list(${table})`)
        .filter((k) => k.table !== "books")
        .map((k) => k.from),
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
      if (links.has(name) || (name.endsWith("_id") && name !== "source_id")) {
        // A row that is gone stays gone; its old id must never point into another book.
        if (!ids.has(text) && links.has(name)) throw broken(where);
        if (!ids.has(text)) ids.set(text, newId());
        return ids.get(text) as string;
      }
      // Some columns hold lists that name categories or accounts too.
      if (/^[[{]/u.test(text) && !PROSE.has(name)) return renamed(text, ids);
      return text;
    };
    out.set(
      table,
      rows.map((row) => {
        const made = Object.fromEntries(
          Object.entries(row)
            .filter(([name]) => name !== "id")
            .map(([name, value]) => [name, read(name, value)]),
        );
        const id =
          table === "pot_months"
            ? `${made.pot_id}:${made.month}`
            : (ids.get(row.id as string) as string);
        return { ...made, id };
      }),
    );
  }
  return out;
}

/** Holds what was read in against what the routes would have taken. */
function check(db: HouseholdDb, book: string, table: Table, fields: Fields) {
  const context = { db, book };
  for (const row of db.all(`SELECT * FROM ${table} WHERE book_id = ?`, book)) {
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
  readonly file: Uint8Array;
  readonly by: string;
  readonly look: boolean;
  /** Makes the empty book. */
  readonly make: (book: { name: string; source: string | null }) => string;
  readonly name?: string | undefined;
  /** What the routes take for a new row of a table. */
  readonly fieldsOf: (table: Table) => Fields | undefined;
}

/** More than a book of 250,000 bookings needs; a file that unpacks to more is none of ours. */
const MOST_UNPACKED = 400 * 1024 * 1024;

/** The file as it was saved, or packed with gzip, as the page sends a large one. */
function unpacked(file: Uint8Array): Uint8Array {
  if (file[0] !== 0x1f || file[1] !== 0x8b) return file;
  try {
    return gunzipSync(file, { maxOutputLength: MOST_UNPACKED });
  } catch (error) {
    throw (error as { code?: string }).code === "ERR_BUFFER_TOO_LARGE"
      ? new Refused("too-large", "file", 413)
      : new Refused("file-book");
  }
}

/** Makes a new book from a file, all or nothing. */
export function restoreBook(db: HouseholdDb, options: RestoreOptions): BookReport {
  const bytes = unpacked(options.file);
  let file: unknown;
  try {
    file = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw new Refused("file-book");
  }
  if (!isObject(file) || file.format !== FORMAT || !isObject(file.book))
    throw new Refused("file-book");
  if (typeof file.version !== "number" || file.version > VERSION) throw new Refused("file-newer");
  const { name, kind, currency, source } = file.book;
  const own = typeof name === "string" ? name.trim().slice(0, 80) : "";
  if (!own || (kind !== "private" && kind !== "business") || currency !== "EUR")
    throw broken("book");
  let report: BookReport | undefined;
  try {
    db.atomic(() => {
      const book = options.make({
        name: options.name ?? own,
        source: typeof source === "string" ? source.slice(0, 40) : null,
      });
      db.run("UPDATE books SET kind = ? WHERE id = ?", kind, book);
      const rows = rowsOf(db, file);
      db.change(book, options.by, "book.start", "", (edit) => {
        for (const [table, list] of rows) for (const row of list) edit.put(table, row);
      });
      for (const table of TABLES)
        check(db, book, table, { ...options.fieldsOf(table), ...MORE[table] });
      if (!db.categoriesHold(book)) throw broken("categories.parent_id");
      const off = db.one(
        `SELECT 1 FROM transactions t JOIN parts p ON p.transaction_id = t.id WHERE t.book_id = ?
         GROUP BY t.id HAVING SUM(p.amount) <> t.amount LIMIT 1`,
        book,
      );
      if (off) throw broken("parts.amount");
      const count = (table: Table) => rows.get(table)?.length ?? 0;
      const { from, to } = db.one<{ from: string | null; to: string | null }>(
        'SELECT MIN(date) AS "from", MAX(date) AS "to" FROM transactions WHERE book_id = ?',
        book,
      ) ?? { from: null, to: null };
      report = {
        ...{ id: book, name: own, from, to },
        saved: typeof file.saved === "string" ? file.saved.slice(0, 10) : null,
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
