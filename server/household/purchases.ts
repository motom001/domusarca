/**
 * Purchases through a payment service. The service books the purchase and the money it takes from the bank, the
 * bank books the debit a few days later: three rows for one purchase. The purchase stays the booking that counts
 * and carries the category; the other two become a transfer that "covers" it and stands behind it in the lists.
 */
import { addDays, daysBetween } from "../../shared/dates.ts";
import { newId, type Edit, type HouseholdDb, type Row } from "./db.ts";
import { Refused } from "./fields.ts";
import { getTransaction, plain, putParts, sameName, transferPairs } from "./transactions.ts";

interface Booking extends Row {
  id: string;
  account_id: string;
  date: string;
  amount: number;
  payee: string;
  note: string;
  kind: string;
  state: string;
  source: string;
  transfer_id: string | null;
  covers_id: string | null;
  plan_id: string | null;
  plan_date: string | null;
  owed: number | null;
  owed_by: string;
}
interface Wallet {
  readonly id: string;
  readonly name: string;
  readonly funded_by: string;
}
export interface Purchase {
  readonly purchase: Booking;
  /** What the bank account was charged; null as long as the bank has not said so. */
  readonly debit: Booking | null;
  /** The money arriving at the service; null when its file does not name it. */
  readonly arrival: Booking | null;
  readonly wallet: Wallet;
}

/** Rows this module made itself, until a file brings the real one. */
export const MADE = "purchase";
/** The debit follows within these days: weekends and holidays count. */
const LATEST = 10;
/** How payment services call money moved between them and the bank. */
const MOVED =
  /bankgutschrift|bankkonto|banklastschrift|einzahlung|abbuchung|guthaben ?transfer|bank (deposit|transfer|account)|(add|top) ?up|withdrawal/u;

const textOf = (b: Booking) => `${b.payee} ${b.note}`;
/** Money moved between service and bank, not to a shop. */
const isMoved = (b: Booking) => MOVED.test(plain(textOf(b)));
/** Only expected so far: the bank may still bring the real debit. */
const expected = (b: Booking) => b.source === MADE && b.state === "entered";

/** What the bank booked in time and with the amount of one of these purchases. */
function debitsFor(
  db: HouseholdDb,
  book: string,
  wallet: Wallet,
  purchases: readonly Booking[],
): Booking[] {
  const [first, last] = [purchases[0], purchases.at(-1)];
  if (!first || !last) return [];
  return db.all<Booking>(
    `SELECT * FROM transactions INDEXED BY transactions_amount
     WHERE book_id = ? AND amount IN (SELECT value FROM json_each(?)) AND date BETWEEN ? AND ?
       AND account_id = ? AND covers_id IS NULL AND kind IN ('normal', 'transfer') ORDER BY date, id`,
    ...[book, JSON.stringify([...new Set(purchases.map((p) => p.amount))])],
    ...[addDays(first.date, -1), addDays(last.date, LATEST), wallet.funded_by],
  );
}

/** Purchases of payment services with what belongs to them, the surest first; nothing is used twice. */
export function findPurchases(db: HouseholdDb, book: string): Purchase[] {
  const found: Purchase[] = [];
  const taken = new Set<string>();
  const wallets = db.all<Wallet & Row>(
    "SELECT id, name, funded_by FROM accounts WHERE book_id = ? AND funded_by IS NOT NULL ORDER BY id",
    book,
  );
  const open: { purchase: Booking; arrival: Booking | null; wallet: Wallet }[] = [];
  const debits = new Map<string, Booking[]>();
  for (const wallet of wallets) {
    const rows = db.all<Booking>(
      `SELECT * FROM transactions WHERE account_id = ? AND kind IN ('normal', 'transfer') ORDER BY date, id`,
      wallet.id,
    );
    const mine = new Map(rows.map((r) => [r.id, r]));
    const covered = new Map<string, Booking>();
    for (const r of rows) if (r.covers_id) covered.set(r.covers_id, r);
    const paid = new Set(
      db
        .all<Booking>(
          "SELECT * FROM transactions WHERE account_id = ? AND covers_id IS NOT NULL",
          wallet.funded_by,
        )
        .filter((r) => !expected(r))
        .map((r) => r.covers_id as string),
    );
    const arrivals = new Map<number, Booking[]>();
    for (const r of rows)
      if (!r.covers_id && (r.kind === "transfer" || isMoved(r)))
        arrivals.set(r.amount, [...(arrivals.get(r.amount) ?? []), r]);
    for (const purchase of rows) {
      if (purchase.kind !== "normal" || purchase.amount === 0) continue;
      if (paid.has(purchase.id) || isMoved(purchase)) continue;
      const arrival =
        covered.get(purchase.id) ??
        (arrivals.get(-purchase.amount) ?? []).find(
          (a) => !taken.has(a.id) && Math.abs(daysBetween(purchase.date, a.date)) <= 1,
        ) ??
        null;
      if (arrival) taken.add(arrival.id);
      open.push({ purchase, arrival, wallet });
    }
    const waiting = open.filter((o) => o.wallet === wallet).map((o) => o.purchase);
    debits.set(
      wallet.id,
      debitsFor(db, book, wallet, waiting).filter(
        // A transfer only when its other half lies with this service.
        (d) => d.kind === "normal" || (d.transfer_id !== null && mine.has(d.transfer_id)),
      ),
    );
  }
  const pairs = open.flatMap((o) =>
    (debits.get(o.wallet.id) ?? []).flatMap((debit) => {
      const days = daysBetween(o.purchase.date, debit.date);
      if (debit.amount !== o.purchase.amount || days < -1 || days > LATEST) return [];
      const shop = sameName(textOf(debit), o.purchase.payee);
      if (!shop && !sameName(textOf(debit), o.wallet.name)) return [];
      return [{ ...o, debit, far: Math.abs(days) + (shop ? 0 : 20) }];
    }),
  );
  const done = new Set<string>();
  for (const { purchase, arrival, wallet, debit } of pairs.sort((a, b) => a.far - b.far)) {
    if (done.has(purchase.id) || done.has(debit.id)) continue;
    done.add(purchase.id).add(debit.id);
    const joined = debit.transfer_id
      ? (db.row("transactions", book, debit.transfer_id) ?? null)
      : null;
    found.push({ purchase, debit, wallet, arrival: (joined as Booking | null) ?? arrival });
  }
  for (const o of open)
    if (o.arrival && !o.arrival.covers_id && !done.has(o.purchase.id))
      found.push({ ...o, debit: null });
  return found;
}

/** Joins a purchase with what belongs to it. Category and planned payment move to the purchase. */
function join(
  db: HouseholdDb,
  book: string,
  edit: Edit,
  found: Purchase,
  by: string,
  today: string,
) {
  const { purchase, wallet } = found;
  const made = (account_id: string, amount: number, state: string): Booking => ({
    ...{ id: newId(), account_id, amount, state, date: purchase.date, payee: "", note: "" },
    ...{ kind: "transfer", source: MADE, source_id: null, transfer_id: null, covers_id: null },
    ...{
      owed: null,
      owed_by: "",
      plan_id: null,
      plan_date: null,
      created_by: by,
      created_at: new Date().toISOString(),
    },
  });
  let { debit } = found;
  const before = db.one<Booking>(
    "SELECT * FROM transactions WHERE covers_id = ? AND account_id = ? LIMIT 1",
    ...[purchase.id, wallet.funded_by],
  );
  if (debit && before) edit.remove("transactions", before.id);
  if (!debit && !before) {
    const last = db.one<{ last: string | null }>(
      "SELECT MAX(date) AS last FROM transactions WHERE account_id = ? AND state = 'booked'",
      wallet.funded_by,
    )?.last;
    // Only what the bank cannot have told us about yet is expected there.
    if (purchase.date >= addDays(today, -LATEST) && (!last || addDays(purchase.date, 5) >= last))
      debit = { ...made(wallet.funded_by, purchase.amount, "entered"), payee: wallet.name };
  }
  const arrival = found.arrival ?? (debit ? made(wallet.id, -purchase.amount, "booked") : null);
  const parts = db.all<{ category_id: string | null }>(
    "SELECT category_id FROM parts WHERE transaction_id = ?",
    purchase.id,
  );
  if (debit && !parts.some((p) => p.category_id)) {
    const known =
      db.row("transactions", book, debit.id) && getTransaction(db, book, debit.id).parts;
    if (known && known.length > 0)
      putParts(
        ...([db, edit, purchase] as const),
        known.map((p) => ({ ...p, share: p.share ?? undefined })),
      );
  }
  edit.put("transactions", {
    ...purchase,
    state: debit && !expected(debit) ? "booked" : purchase.state,
    ...(debit?.owed && !purchase.owed ? { owed: debit.owed, owed_by: debit.owed_by } : {}),
    ...(debit?.plan_id && !purchase.plan_id
      ? { plan_id: debit.plan_id, plan_date: debit.plan_date }
      : {}),
  });
  for (const [row, other] of [
    [debit, arrival],
    [arrival, debit],
  ] as const) {
    if (!row) continue;
    putParts(db, edit, row, []);
    edit.put("transactions", {
      ...row,
      ...{ kind: "transfer", covers_id: purchase.id, plan_id: null, plan_date: null, owed: null },
      transfer_id: other?.id ?? null,
    });
  }
}

/** Joins the purchases that one of these new bookings belongs to; answers how many. */
export function joinPurchases(
  db: HouseholdDb,
  book: string,
  edit: Edit,
  { fresh, by, today }: { fresh: ReadonlySet<string>; by: string; today: string },
): number {
  if (fresh.size === 0) return 0;
  const mine = findPurchases(db, book).filter((p) =>
    [p.purchase, p.debit, p.arrival].some((b) => b && fresh.has(b.id)),
  );
  for (const p of mine) join(db, book, edit, p, by, today);
  return mine.length;
}

/** What looks as if it belonged together but was not joined yet. */
export function looseEnds(db: HouseholdDb, book: string) {
  const purchases = findPurchases(db, book).slice(0, 200);
  const within = new Set(purchases.flatMap((p) => [p.purchase.id, p.debit?.id, p.arrival?.id]));
  return {
    purchases,
    transfers: transferPairs(db, book).filter((p) => !within.has(p.out.id) && !within.has(p.in.id)),
  };
}

/** The three become bookings of their own again. */
export function partPurchase(db: HouseholdDb, book: string, edit: Edit, id: string): boolean {
  const rows = db.all<Booking>(
    "SELECT * FROM transactions WHERE book_id = ? AND covers_id = ?",
    ...[book, id],
  );
  const purchase = db.row("transactions", book, id) as Booking | undefined;
  if (purchase && rows.length > 0) edit.put("transactions", purchase);
  for (const row of rows)
    if (row.source === MADE) edit.remove("transactions", row.id);
    else edit.put("transactions", { ...row, kind: "normal", covers_id: null, transfer_id: null });
  return rows.length > 0;
}

/** Joins what somebody chose from the proposals. */
export function joinChosen(
  db: HouseholdDb,
  book: string,
  edit: Edit,
  { ids, by, today }: { ids: readonly string[]; by: string; today: string },
) {
  const found = new Map(findPurchases(db, book).map((p) => [p.purchase.id, p]));
  for (const id of ids) {
    const p = found.get(id);
    if (!p) throw new Refused("no-pair", "purchases");
    join(db, book, edit, p, by, today);
  }
}
