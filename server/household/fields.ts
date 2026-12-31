/**
 * What a request may carry: each field says how it is checked and how it is described, so the check and the
 * description of the API (`/api/v1/openapi.json`) can never say different things.
 */
import { isDay, isMonth } from "../../shared/dates.ts";
import type { HouseholdDb, Table } from "./db.ts";

/** What is wrong with a request, in a word the page has a sentence for. */
export class Refused extends Error {
  readonly status: number;
  readonly code: string;
  readonly field: string | null;
  constructor(code: string, field: string | null = null, status = 422) {
    super(field ? `${code}: ${field}` : code);
    this.status = status;
    this.code = code;
    this.field = field;
  }
}

export interface Context {
  readonly db: HouseholdDb;
  readonly book: string;
}

type Schema = Record<string, unknown>;

export interface Field<T> {
  readonly schema: Schema;
  readonly optional: boolean;
  /** Throws `Refused` naming the field. */
  read(value: unknown, name: string, context: Context): T;
}
export type Fields = Record<string, Field<unknown>>;
export type Read<F extends Fields> = {
  [K in keyof F]: F[K] extends Field<infer T> ? T : never;
};

const field = <T>(schema: Schema, read: Field<T>["read"]): Field<T> => ({
  schema,
  optional: false,
  read,
});
const bad = (name: string): never => {
  throw new Refused("invalid", name);
};

const whole = (min: number, max: number, about: string) =>
  field<number>({ type: "integer", minimum: min, maximum: max, description: about }, (v, name) =>
    Number.isSafeInteger(v) && (v as number) >= min && (v as number) <= max
      ? (v as number)
      : bad(name),
  );

/** Ten billion: far more than any household has, far less than what whole numbers hold. */
const MOST = 1_000_000_000_000;

export const f = {
  text: (max: number, about = "") =>
    field<string>(
      { type: "string", minLength: 1, maxLength: max, description: about },
      (v, name) => {
        const s = typeof v === "string" ? v.trim() : "";
        return s && s.length <= max ? s : bad(name);
      },
    ),
  /** May be empty. */
  words: (max: number, about = "") =>
    field<string>({ type: "string", maxLength: max, description: about }, (v, name) =>
      typeof v === "string" && v.length <= max ? v.trim() : bad(name),
    ),
  cents: (about = "Cents; less than zero is money going out") => whole(-MOST, MOST, about),
  whole,
  yes: (about = "") =>
    field<boolean>({ type: "boolean", description: about }, (v, name) =>
      typeof v === "boolean" ? v : bad(name),
    ),
  day: (about = "Day, such as 2027-01-31") =>
    field<string>({ type: "string", format: "date", description: about }, (v, name) =>
      isDay(v) ? v : bad(name),
    ),
  month: (about = "Month, such as 2027-01") =>
    field<string>(
      { type: "string", pattern: "^\\d{4}-(0[1-9]|1[0-2])$", description: about },
      (v, name) => (isMonth(v) ? v : bad(name)),
    ),
  one: <const T extends string>(values: readonly T[], about = "") =>
    field<T>({ type: "string", enum: values, description: about }, (v, name) =>
      values.includes(v as T) ? (v as T) : bad(name),
    ),
  /** A file, sent inside the JSON. */
  base64: (about = "") =>
    field<Uint8Array>(
      { type: "string", contentEncoding: "base64", description: about },
      (v, name) => (typeof v === "string" && v ? Buffer.from(v, "base64") : bad(name)),
    ),
  /** The id of a row of the same book. */
  ref: (table: Table, about = "") =>
    field<string>(
      { type: "string", description: about || `Id from ${table}` },
      (v, name, { db, book }) => (typeof v === "string" && db.row(table, book, v) ? v : bad(name)),
    ),
  list: <F extends Fields>(fields: F, max: number, about = "") =>
    field<Read<F>[]>(
      { type: "array", maxItems: max, items: schemaOf(fields), description: about },
      (v, name, context) =>
        Array.isArray(v) && v.length <= max
          ? v.map((item, i) => readFields(fields, item, context, `${name}.${i}.`))
          : bad(name),
    ),
  /** May be left out. */
  maybe: <T>(inner: Field<T>): Field<T | undefined> => ({
    schema: inner.schema,
    optional: true,
    read: (v, name, context) => (v === undefined ? undefined : inner.read(v, name, context)),
  }),
  /** May be null. */
  orNull: <T>(inner: Field<T>): Field<T | null> => ({
    schema: { anyOf: [inner.schema, { type: "null" }] },
    optional: inner.optional,
    read: (v, name, context) => (v === null ? null : inner.read(v, name, context)),
  }),
  /** Left out, it is this. */
  or: <T>(inner: Field<T>, usual: T): Field<T> => ({
    schema: { ...inner.schema, default: usual },
    optional: true,
    read: (v, name, context) => (v === undefined ? usual : inner.read(v, name, context)),
  }),
};

export const schemaOf = (fields: Fields): Schema => ({
  type: "object",
  additionalProperties: false,
  required: Object.keys(fields).filter((k) => !fields[k]?.optional),
  properties: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v.schema])),
});

export function readFields<F extends Fields>(
  fields: F,
  input: unknown,
  context: Context,
  prefix = "",
): Read<F> {
  if (typeof input !== "object" || input === null || Array.isArray(input))
    throw new Refused("invalid", prefix.replace(/\.$/u, "") || "body");
  const given = input as Record<string, unknown>;
  // A misspelled field is told, not silently dropped.
  const unknown = Object.keys(given).find((k) => !Object.hasOwn(fields, k));
  if (unknown !== undefined) throw new Refused("unknown-field", prefix + unknown);
  const out: Record<string, unknown> = {};
  for (const [key, one] of Object.entries(fields)) {
    if (given[key] === undefined && !one.optional) throw new Refused("missing", prefix + key);
    const value = one.read(given[key], prefix + key, context);
    if (value !== undefined) out[key] = value;
  }
  return out as Read<F>;
}

/** For changing something: only what is sent is checked, nothing else is touched. */
export function readSome<F extends Fields>(fields: F, input: unknown, context: Context) {
  const given = (input ?? {}) as Record<string, unknown>;
  if (typeof given !== "object" || Array.isArray(given)) throw new Refused("invalid", "body");
  const chosen = Object.fromEntries(
    Object.entries(fields).filter(([k]) => Object.hasOwn(given, k)),
  );
  return readFields({ ...chosen } as F, given, context) as Partial<Read<F>>;
}
