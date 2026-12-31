/**
 * Bringing a file of the bank into an account. The preview and the reading in work out the same plan from the
 * file and the book, so what is saved is what was shown.
 */
import { createHash } from "node:crypto";
import {
  COLUMN_ROLES,
  LINE_CHOICES,
  type ColumnRole,
  type FilePreview,
  type LineChoice,
} from "../../shared/bank-files.ts";
import { addDays, daysBetween } from "../../shared/dates.ts";
import { route, type Route } from "../household/api.ts";
import { newId, type HouseholdDb, type Row } from "../household/db.ts";
import { f, Refused } from "../household/fields.ts";
import { activePlans, matchPlan, payLoan, putParts, sameName } from "../household/transactions.ts";
import { joinPurchases, MADE } from "../household/purchases.ts";
import { ruleFinder } from "../household/rules.ts";
import { readFile, type BankFile, type BankLine } from "./files.ts";

interface Booking extends Row {
  id: string;
  date: string;
  amount: number;
  payee: string;
  note: string;
  state: string;
  source: string;
  source_id: string | null;
}

interface Planned {
  readonly line: BankLine;
  /** The same line in another file of the same bank gets the same one. */
  readonly source_id: string;
  readonly match: Booking | null;
  readonly known: boolean;
  readonly do: LineChoice;
}

const hash = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("base64url").slice(0, 32);

/** Two equal payments on one day are two: they count up. */
function withIds(lines: readonly BankLine[]) {
  const seen = new Map<string, number>();
  return lines.map((line) => {
    const key = hash([line.date, line.amount, line.payee, line.note, line.ref]);
    const nr = (seen.get(key) ?? 0) + 1;
    seen.set(key, nr);
    return { line, source_id: `file:${key}:${nr}` };
  });
}

/** Typed in by a person and not joined with the bank yet. */
const typed = (b: Booking) =>
  b.state === "entered" || ((b.source === "manual" || b.source === MADE) && b.source_id === null);

/**
 * How badly a booking fits a line of the same amount; null when they do not belong together. What the bank
 * already brought has the same day in every file. What was typed in stands a few days before the bank's day.
 */
function distance(b: Booking, line: BankLine): number | null {
  const days = daysBetween(b.date, line.date);
  const named = sameName(`${line.payee} ${line.note}`, b.payee || b.note);
  if (!typed(b)) return days === 0 ? (named ? 0 : 1) : null;
  if (named ? days < -4 || days > 14 : days < -1 || days > 4) return null;
  return 10 + Math.abs(days) + (named ? 0 : 20);
}

function matchLines(db: HouseholdDb, account: string, lines: readonly BankLine[]) {
  const all = withIds(lines);
  const found = new Map<number, { booking: Booking; known: boolean }>();
  const taken = new Set<string>();
  const take = (nr: number, booking: Booking, known: boolean) => {
    if (found.has(nr) || taken.has(booking.id)) return;
    found.set(nr, { booking, known });
    taken.add(booking.id);
  };
  if (lines.length === 0) return { all, found };

  const byId = new Map(
    db
      .all<Booking>(
        `SELECT * FROM transactions WHERE account_id = ?
         AND source_id IN (SELECT value FROM json_each(?))`,
        ...[account, JSON.stringify(all.map((l) => l.source_id))],
      )
      .map((b) => [b.source_id, b]),
  );
  all.forEach((l, nr) => {
    const booking = byId.get(l.source_id);
    if (booking) take(nr, booking, true);
  });

  const days = lines.map((l) => l.date).sort();
  const near = new Map<number, Booking[]>();
  for (const b of db.all<Booking>(
    `SELECT * FROM transactions WHERE account_id = ? AND kind IN ('normal', 'transfer')
     AND date BETWEEN ? AND ? ORDER BY date, id`,
    ...[account, addDays(days[0] as string, -14), addDays(days.at(-1) as string, 4)],
  ))
    near.set(b.amount, [...(near.get(b.amount) ?? []), b]);
  // The best pairs first, so that two equal amounts do not take each other's booking.
  lines
    .flatMap((line, nr) =>
      found.has(nr)
        ? []
        : (near.get(line.amount) ?? []).flatMap((booking) => {
            const far = distance(booking, line);
            return far === null ? [] : [{ nr, booking, far }];
          }),
    )
    .sort((a, b) => a.far - b.far || a.nr - b.nr)
    .forEach(({ nr, booking }) => take(nr, booking, !typed(booking)));
  return { all, found };
}

interface Shape {
  readonly account_id: string | null;
  readonly columns: string;
}

function shapeOf(db: HouseholdDb, book: string, head: string) {
  return db.one<Shape>(
    "SELECT account_id, columns FROM file_shapes WHERE book_id = ? AND head = ?",
    ...[book, head],
  );
}

function remember(
  db: HouseholdDb,
  book: string,
  head: string,
  account: string,
  columns: readonly ColumnRole[],
) {
  db.run("DELETE FROM file_shapes WHERE book_id = ? AND head = ?", book, head);
  db.run(
    "INSERT INTO file_shapes (id, book_id, head, account_id, columns) VALUES (?, ?, ?, ?, ?)",
    ...[newId(), book, head, account, JSON.stringify(columns)],
  );
}

const headOf = (file: BankFile) => (file.account ? `account:${file.account}` : null);

function planFile(
  db: HouseholdDb,
  book: string,
  body: {
    readonly account_id?: string | undefined;
    readonly content: string;
    readonly columns?: readonly { readonly role: ColumnRole }[] | undefined;
    readonly choices: readonly { readonly nr: number; readonly do: LineChoice }[];
  },
) {
  const file = readFile(
    Buffer.from(body.content, "base64"),
    body.columns?.map((c) => c.role),
    (head) => {
      const shape = shapeOf(db, book, head);
      return shape && (JSON.parse(shape.columns) as ColumnRole[]);
    },
  );
  const number = headOf(file);
  const usual = (number && shapeOf(db, book, number)?.account_id) || null;
  const last =
    usual ?? ((!number && file.table && shapeOf(db, book, file.table.head)?.account_id) || null);
  const account = body.account_id ?? last;

  const { all, found } = account
    ? matchLines(db, account, file.lines)
    : { all: withIds(file.lines), found: new Map() as ReturnType<typeof matchLines>["found"] };
  const choices = new Map(body.choices.map((c) => [c.nr, c.do]));
  const plan = all.map(({ line, source_id }, nr): Planned => {
    const match = found.get(nr);
    const usually = match ? (match.known ? "leave" : "join") : "add";
    const chosen = choices.get(nr) ?? usually;
    if (chosen === "join" && (!match || match.known)) throw new Refused("invalid", "choices");
    return {
      ...{ line, source_id, do: chosen },
      match: match?.booking ?? null,
      known: match?.known ?? false,
    };
  });
  if (body.choices.some((c) => c.nr >= all.length)) throw new Refused("invalid", "choices");

  let balance: FilePreview["balance"] = null;
  if (account && file.balance) {
    const { date, amount } = file.balance;
    // Only what the bank has booked: what was typed in meanwhile is not in its balance yet.
    let sum =
      db.one<{ sum: number }>(
        `SELECT COALESCE(SUM(amount), 0) AS sum FROM transactions
         WHERE account_id = ? AND date <= ? AND state = 'booked'`,
        ...[account, date],
      )?.sum ?? 0;
    for (const p of plan) {
      if (p.do === "leave") continue;
      if (p.do === "join" && p.match?.state === "booked" && p.match.date <= date)
        sum -= p.match.amount;
      if (p.line.date <= date) sum += p.line.amount;
    }
    const opening = !db.one(
      "SELECT 1 FROM transactions WHERE account_id = ? AND kind = 'opening'",
      account,
    );
    balance = { date, file: amount, book: sum, opening };
  }
  const state = hash([
    account,
    file.table?.columns.map((c) => c.role),
    all.map(({ source_id }, nr) => {
      const match = found.get(nr);
      return [source_id, match?.booking.id, match?.known];
    }),
  ]);
  return { file, number, usual, account, plan, balance, state };
}

export function bankFileRoutes(): Route[] {
  const contentFields = {
    content: f.text(40_000_000, "The file as it came from the bank, in Base64"),
    columns: f.maybe(
      f.list(
        { role: f.one(COLUMN_ROLES, "`out` and `in` are for banks with two columns of amounts") },
        200,
        "Only for CSV: what each column holds, from left to right. Default: recognised or remembered",
      ),
    ),
    choices: f.or(
      f.list(
        { nr: f.whole(0, 1_000_000, "Line of the preview"), do: f.one(LINE_CHOICES) },
        20_000,
        "Where something else should happen with a line than the preview proposes",
      ),
      [],
    ),
  };

  return [
    route({
      method: "POST",
      path: "/books/:book/files/preview",
      about:
        "Look into a file of the bank (CSV, CAMT.053, MT940): what is new, what is known, what belongs to a booking typed in before. Saves nothing",
      reads: true,
      body: { ...contentFields, account_id: f.maybe(f.ref("accounts")) },
      run: ({ db, book, body }): FilePreview => {
        const { file, usual, account, plan, balance, state } = planFile(db, book, body);
        return {
          format: file.format,
          account_id: account,
          usual_account_id: usual,
          columns: file.table?.columns ?? null,
          lines: plan.map((p, nr) => ({
            nr,
            date: p.line.date,
            amount: p.line.amount,
            payee: p.line.payee,
            note: p.line.note,
            do: p.do,
            match: p.match && {
              id: p.match.id,
              date: p.match.date,
              payee: p.match.payee || p.match.note,
              known: p.known,
            },
          })),
          skipped: {
            pending: file.pending,
            currency: file.currency,
            unread: file.unread.slice(0, 100),
          },
          balance,
          state,
        };
      },
    }),
    route({
      method: "POST",
      path: "/books/:book/files",
      about:
        "Read a file of the bank into an account, as the preview showed it. One step of the history, so it can be undone",
      body: {
        ...contentFields,
        account_id: f.ref("accounts"),
        opening: f.or(
          f.yes("Make the difference to the balance in the file the opening balance"),
          false,
        ),
        state: f.maybe(
          f.words(100, "From the preview: refuses when something changed in the book since"),
        ),
      },
      run: ({ db, book, body, caller, change, today }) => {
        const { file, number, plan, balance, state } = planFile(db, book, body);
        if (body.state !== undefined && body.state !== state)
          throw new Refused("file-changed", null, 409);
        if (body.opening && !balance?.opening) throw new Refused("invalid", "opening");
        const account = body.account_id;
        const plans = activePlans(db, book);
        const now = new Date().toISOString();
        const fresh = {
          account_id: account,
          state: "booked",
          source: "file",
          created_by: caller.name,
          created_at: now,
        };
        return db.atomic(() => {
          const name = String(db.row("accounts", book, account)?.name ?? "");
          const difference = balance ? balance.file - balance.book : null;
          const findRule = ruleFinder(db, book);
          let sorted = 0;
          let purchases = 0;
          change("files.add", name, (edit) => {
            const added = new Set<string>();
            for (const p of plan) {
              if (p.do === "join" && p.match) {
                const own = p.match.source_id === null;
                edit.put("transactions", {
                  ...p.match,
                  state: "booked",
                  date: p.line.date,
                  payee: p.match.payee || p.line.payee,
                  note: p.match.note || p.line.note,
                  // What came over from elsewhere keeps the id it is found by there.
                  ...(own ? { source: "file", source_id: p.source_id } : {}),
                });
              }
              if (p.do !== "add") continue;
              const id = newId();
              added.add(id);
              const { ref: _, ...line } = p.line;
              const hit = findRule({ ...line, account_id: account });
              const due = matchPlan(db, plans, { ...line, account_id: account });
              const row = {
                ...{ id, ...fresh, ...line, kind: "normal", source_id: p.source_id },
                ...(due ? { plan_id: due.plan_id, plan_date: due.plan_date } : {}),
              };
              if (payLoan(db, edit, row, due)) continue;
              const ruled = !due?.category_id && hit ? { rule_id: hit.rule } : {};
              edit.put("transactions", { ...row, ...ruled });
              if (due?.category_id)
                putParts(db, edit, { id, amount: line.amount }, [
                  { category_id: due.category_id, mode: "rest" },
                ]);
              else if (hit) {
                putParts(db, edit, { id, amount: line.amount }, hit.parts);
                sorted++;
              }
            }
            purchases = joinPurchases(db, book, edit, { fresh: added, by: caller.name, today });
            if (body.opening && balance && difference) {
              const first = db.one<{ date: string | null }>(
                "SELECT MIN(date) AS date FROM transactions WHERE account_id = ?",
                account,
              )?.date;
              const before = first && addDays(first, -1);
              const date = before && before < balance.date ? before : balance.date;
              edit.put("transactions", {
                ...{ id: newId(), ...fresh, kind: "opening", date, amount: difference },
              });
            }
          });
          if (file.table) {
            const roles = file.table.columns.map((c) => c.role);
            remember(db, book, file.table.head, account, roles);
          }
          if (number) remember(db, book, number, account, []);
          const count = (what: LineChoice) => plan.filter((p) => p.do === what).length;
          return {
            ...{ added: count("add"), joined: count("join"), left: count("leave") },
            purchases,
            /** Got their categories from a rule. */
            sorted,
            difference: body.opening ? 0 : difference,
          };
        });
      },
    }),
  ];
}
