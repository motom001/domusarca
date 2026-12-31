/**
 * Money that comes back: a payment says how much is expected and from whom, and the bookings that bring it point
 * to the payment and carry its category, so only the own share counts as spent.
 */
import { addDays } from "../../shared/dates.ts";
import { type Edit, type HouseholdDb, type Row } from "./db.ts";
import { Refused } from "./fields.ts";
import { getTransaction, putParts, sameName } from "./transactions.ts";

type Line = Row & { id: string; date: string; amount: number; payee: string; note: string };
export interface Owed extends Line {
  readonly owed: number;
  readonly owed_by: string;
  readonly received: number;
}

/** Payments with money still to come back, the oldest first. */
export const openRefunds = (db: HouseholdDb, book: string): Owed[] =>
  db.all<Owed>(
    `SELECT * FROM (
       SELECT t.*, (SELECT COALESCE(SUM(r.amount), 0) FROM transactions r WHERE r.refunds_id = t.id) AS received
       FROM transactions t WHERE t.book_id = ? AND t.owed IS NOT NULL)
     WHERE received < owed ORDER BY date, id`,
    book,
  );

/** Incoming bookings that look like the money somebody waits for: exactly the amount, or from that person. */
export function refundProposals(db: HouseholdDb, book: string) {
  const open = openRefunds(db, book);
  if (open.length === 0) return [];
  const incoming = db.all<Line & { linked: string | null }>(
    `SELECT t.* FROM transactions t WHERE t.book_id = ? AND t.kind = 'normal' AND t.amount > 0
       AND t.refunds_id IS NULL AND t.plan_id IS NULL AND t.date >= ? ORDER BY t.date, t.id`,
    ...[book, addDays(open[0]?.date as string, -3)],
  );
  const used = new Set<string>();
  return open.flatMap((o) => {
    const left = o.owed - o.received;
    const hit = incoming.find((i) => {
      if (used.has(i.id) || i.amount > left || i.date < addDays(o.date, -3)) return false;
      const text = `${i.payee} ${i.note}`;
      const named = sameName(text, o.owed_by) || sameName(text, o.payee);
      // A round amount alone says little.
      return named || (i.amount === left && i.amount % 500 !== 0);
    });
    if (!hit) return [];
    used.add(hit.id);
    return [{ payment: o.id, booking: hit.id }];
  });
}

export function linkRefund(
  db: HouseholdDb,
  book: string,
  edit: Edit,
  payment: string,
  booking: string,
) {
  const paid = getTransaction(db, book, payment);
  const back = getTransaction(db, book, booking);
  if (paid.owed === null || back.amount <= 0 || back.kind !== "normal" || back.refunds_id)
    throw new Refused("no-refund", "booking");
  edit.put("transactions", {
    ...(db.row("transactions", book, booking) as Line),
    refunds_id: payment,
    rule_id: null,
  });
  // It goes back to where the money went, in the same shares.
  putParts(
    ...([db, edit, back] as const),
    paid.parts.length > 1
      ? sharesOf(paid.parts)
      : paid.parts.map((p) => ({ category_id: p.category_id, mode: "rest" as const })),
  );
}

/** The parts of a payment as percentages, the last one takes the rest. */
function sharesOf(parts: readonly { category_id: string | null; amount: number }[]) {
  const whole = parts.reduce((s, p) => s + p.amount, 0);
  const last = parts.length - 1;
  return parts.map((p, i) =>
    i === last
      ? { category_id: p.category_id, mode: "rest" as const }
      : {
          category_id: p.category_id,
          mode: "percent" as const,
          share: whole === 0 ? 0 : Math.max(0, Math.floor((p.amount / whole) * 10_000)),
        },
  );
}

/** Parts a booking from the payment it brought money back for; its category goes with it. */
export function partRefund(db: HouseholdDb, book: string, edit: Edit, booking: string): boolean {
  const back = getTransaction(db, book, booking);
  if (!back.refunds_id) return false;
  putParts(db, edit, back, []);
  edit.put("transactions", {
    ...(db.row("transactions", book, booking) as Line),
    refunds_id: null,
  });
  return true;
}

/** A payment goes: what came back for it stays, as a booking of its own. */
export function leavePayment(db: HouseholdDb, book: string, edit: Edit, payment: string) {
  for (const row of db.all<Line>(
    "SELECT * FROM transactions WHERE book_id = ? AND refunds_id = ?",
    ...[book, payment],
  ))
    edit.put("transactions", { ...row, refunds_id: null });
}
