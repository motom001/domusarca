/** Rules that give new bookings their categories. The first one that fits decides; people always win. */
import { splitAmount } from "../../shared/money.ts";
import type { Rule, RulePart, RulePreview } from "../../shared/rules.ts";
import type { Edit, HouseholdDb, Row } from "./db.ts";
import { plain, putParts, UNCATEGORISED, type PartGiven } from "./transactions.ts";

interface Candidate {
  readonly account_id: string;
  readonly amount: number;
  readonly payee: string;
  readonly note: string;
}

export function rulesOf(db: HouseholdDb, book: string): Rule[] {
  return db
    .all<Row & { id: string }>(
      `SELECT id, words, account_id, direction, least, most, parts, paused, position FROM rules
       WHERE book_id = ? ORDER BY position, id`,
      book,
    )
    .map(
      (r) =>
        ({
          ...r,
          parts: JSON.parse(r.parts as string) as RulePart[],
          paused: r.paused === 1,
        }) as unknown as Rule,
    );
}

type Test = (t: Candidate) => boolean;
type Limits = Pick<Rule, "words" | "account_id" | "direction" | "least" | "most">;

/** Words begin where a word of the booking begins: "aldi" is not in "Naldini". */
export const phrasesOf = (words: string) =>
  words
    .split(",")
    .map((w) => plain(w))
    .filter(Boolean);

function testOf(rule: Limits): Test {
  const phrases = phrasesOf(rule.words).map((p) => ` ${p}`);
  return (t) => {
    const size = Math.abs(t.amount);
    if (rule.account_id && rule.account_id !== t.account_id) return false;
    if (rule.direction !== "any" && (rule.direction === "in") !== t.amount > 0) return false;
    if ((rule.least !== null && size < rule.least) || (rule.most !== null && size > rule.most))
      return false;
    const text = ` ${plain(t.payee)} ${plain(t.note)}`;
    return phrases.some((p) => text.includes(p));
  };
}

/** The parts for this booking; null when fixed amounts are more than there is. */
function partsFor(rule: Rule, amount: number): PartGiven[] | null {
  const parts = rule.parts.map((p) => ({
    ...p,
    amount: p.mode === "amount" ? Math.sign(amount) * (p.amount ?? 0) : undefined,
  }));
  return typeof splitAmount(amount, parts) === "string" ? null : parts;
}

/** Finds the first rule for a booking, with the parts it gives. */
export function ruleFinder(db: HouseholdDb, book: string) {
  const rules = rulesOf(db, book)
    .filter((r) => !r.paused)
    .map((rule) => ({ rule, fits: testOf(rule) }));
  return (t: Candidate): { rule: string; parts: PartGiven[] } | null => {
    for (const { rule, fits } of rules) {
      const parts = fits(t) && partsFor(rule, t.amount);
      if (parts) return { rule: rule.id, parts };
    }
    return null;
  };
}

type Booking = Row & Candidate & { id: string; date: string };
const openOnes = (db: HouseholdDb, book: string) =>
  db.all<Booking>(
    `SELECT t.* FROM transactions t WHERE t.book_id = ? AND ${UNCATEGORISED}
     AND NOT EXISTS (SELECT 1 FROM parts WHERE transaction_id = t.id AND category_id IS NOT NULL)
     ORDER BY t.date DESC, t.id`,
    book,
  );

export function previewRule(
  db: HouseholdDb,
  book: string,
  rule: Limits & { readonly id?: string | undefined },
): RulePreview {
  const fits = testOf(rule);
  const found = db
    .all<Booking>(
      "SELECT * FROM transactions WHERE book_id = ? AND kind = 'normal' ORDER BY date DESC, created_at DESC, id",
      book,
    )
    .filter(fits);
  const all = rulesOf(db, book).filter((r) => !r.paused);
  const own = all.findIndex((r) => r.id === rule.id);
  const before = (own < 0 ? all : all.slice(0, own)).map((r) => testOf(r));
  const open = openOnes(db, book).filter((t) => fits(t) && !before.some((test) => test(t)));
  return {
    fits: found.length,
    open: open.length,
    examples: found
      .slice(0, 5)
      .map(({ id, date, payee, note, amount }) => ({ id, date, payee, note, amount })),
  };
}

/** Gives bookings without a category what the rules say; only those of one rule when it is named. */
export function applyRules(db: HouseholdDb, book: string, edit: Edit, only?: string): number {
  const find = ruleFinder(db, book);
  let changed = 0;
  for (const t of openOnes(db, book)) {
    const hit = find(t);
    if (!hit || (only !== undefined && hit.rule !== only)) continue;
    edit.put("transactions", { ...t, rule_id: hit.rule });
    putParts(db, edit, t, hit.parts);
    changed++;
  }
  return changed;
}

/** Rules that name a category, for moving or removing it. */
export const rulesWith = (db: HouseholdDb, book: string, category: string) =>
  rulesOf(db, book).filter((r) => r.parts.some((p) => p.category_id === category));
