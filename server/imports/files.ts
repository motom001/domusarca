/**
 * Reads what banks hand out as files: CSV in all its kinds, CAMT.053 and MT940. Nothing here knows the
 * household book; out come lines with a day, an amount and names, and the balance the file names.
 */
import type { ColumnRole, FileFormat } from "../../shared/bank-files.ts";
import { isDay } from "../../shared/dates.ts";
import { parseMoney } from "../../shared/money.ts";
import { Refused } from "../household/fields.ts";
import { child, children, parseXml, textAt, type Element } from "./xml.ts";

export interface BankLine {
  readonly date: string;
  readonly amount: number;
  readonly payee: string;
  readonly note: string;
  /** The bank's own reference, if there is one. */
  readonly ref: string;
}

export interface BankFile {
  readonly format: FileFormat;
  /** Number of the account the file is about; empty when it does not say. */
  readonly account: string;
  readonly lines: readonly BankLine[];
  readonly balance: { readonly date: string; readonly amount: number } | null;
  readonly pending: number;
  readonly currency: number;
  readonly unread: readonly string[];
  readonly table: {
    /** Files of the same kind have the same one, so their columns can be remembered. */
    readonly head: string;
    readonly columns: readonly {
      readonly name: string;
      readonly sample: string;
      readonly role: ColumnRole;
    }[];
  } | null;
}

const MOST_LINES = 20_000;
const CURRENCY = "EUR";

const tidy = (s: string) => s.replace(/\s+/gu, " ").trim();
const line = (l: BankLine): BankLine => ({
  ...l,
  payee: tidy(l.payee).slice(0, 200),
  note: tidy(l.note).slice(0, 1000),
});
const accountNumber = (s: string) => s.replace(/[^a-z0-9]/giu, "").toUpperCase();

/** Banks still write Windows-1252 as often as UTF-8. */
export function decode(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** `known` gives the columns remembered for a head; `given` are the ones a person chose just now. */
export function readFile(
  bytes: Uint8Array,
  given?: readonly ColumnRole[],
  known: (head: string) => readonly ColumnRole[] | undefined = () => undefined,
): BankFile {
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) throw new Refused("file-zip", "content");
  const text = decode(bytes);
  if (text.includes("\0")) throw new Refused("file-unknown", "content");
  const file = /^\s*</u.test(text)
    ? readCamt(text)
    : /^:61:/mu.test(text) || (/^:20:/mu.test(text) && /^:6[02][FM]:/mu.test(text))
      ? readMt940(text)
      : readCsv(text, given, known);
  if (file.lines.length > MOST_LINES) throw new Refused("too-large", "content", 413);
  return file;
}

/** A file about two accounts would put the bookings of both into one. */
const oneAccount = (numbers: Iterable<string>) => {
  const found = new Set([...numbers].map(accountNumber).filter(Boolean));
  if (found.size > 1) throw new Refused("file-accounts", "content");
  return [...found][0] ?? "";
};

const latest = <T extends { readonly date: string }>(all: readonly T[]): T | null =>
  all.reduce<T | null>((best, b) => (best === null || b.date >= best.date ? b : best), null);

// CAMT.053

/** Amounts in XML always have a dot, so "1.234" can only be one with too many decimals. */
const plainMoney = (text: string) => {
  const m = /^(\d+)(?:\.(\d{0,2})0*)?$/u.exec(text.trim());
  if (!m) return null;
  const cents = Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
  return Number.isSafeInteger(cents) ? cents : null;
};
const xmlDay = (e: Element | undefined) => {
  const day = (textAt(e, "Dt") || textAt(e, "DtTm")).slice(0, 10);
  return isDay(day) ? day : null;
};

function readCamt(text: string): BankFile {
  const root = parseXml(text);
  const message = root && (child(root, "BkToCstmrStmt") ?? child(root, "BkToCstmrAcctRpt"));
  if (!message) throw new Refused("file-unknown", "content");
  const statements = [...children(message, "Stmt"), ...children(message, "Rpt")];
  const lines: BankLine[] = [];
  const balances: { date: string; amount: number }[] = [];
  const unread: string[] = [];
  let pending = 0;
  let currency = 0;
  const signed = (e: Element) => {
    const amount = plainMoney(textAt(e, "Amt"));
    const side = textAt(e, "CdtDbtInd");
    return amount === null || (side !== "CRDT" && side !== "DBIT")
      ? null
      : side === "DBIT"
        ? -amount || 0
        : amount;
  };
  const foreign = (e: Element) => (child(e, "Amt")?.attributes.Ccy ?? CURRENCY) !== CURRENCY;
  for (const statement of statements) {
    for (const b of children(statement, "Bal")) {
      if (textAt(b, "Tp", "CdOrPrtry", "Cd") !== "CLBD" || foreign(b)) continue;
      const date = xmlDay(child(b, "Dt"));
      const amount = signed(b);
      if (date && amount !== null) balances.push({ date, amount });
    }
    for (const entry of children(statement, "Ntry")) {
      const status = textAt(entry, "Sts", "Cd") || textAt(entry, "Sts");
      if (status && status !== "BOOK") {
        pending++;
        continue;
      }
      if (foreign(entry)) {
        currency++;
        continue;
      }
      const date = xmlDay(child(entry, "BookgDt")) ?? xmlDay(child(entry, "ValDt"));
      const amount = signed(entry);
      if (!date || amount === null) {
        unread.push(tidy(`${textAt(entry, "Amt")} ${textAt(entry, "AddtlNtryInf")}`).slice(0, 120));
        continue;
      }
      if (amount === 0) continue;
      const parts = children(entry, "NtryDtls").flatMap((d) => children(d, "TxDtls"));
      // A returned payment names the people as in the first one, so who the other one is turns around.
      const paid = amount < 0 !== (textAt(entry, "RvslInd") === "true");
      const other = paid ? "Cdtr" : "Dbtr";
      const names = parts.map((p) => {
        const people = child(p, "RltdPties");
        for (const who of [other, `Ultmt${other}`]) {
          const name = textAt(people, who, "Nm") || textAt(people, who, "Pty", "Nm");
          if (name) return name;
        }
        return "";
      });
      const notes = parts.map((p) => {
        const info = child(p, "RmtInf");
        const free = children(info, "Ustrd").map((u) => u.text);
        return (
          free.join(" ") || textAt(info, "Strd", "CdtrRefInf", "Ref") || textAt(p, "AddtlTxInf")
        );
      });
      const about = textAt(entry, "AddtlNtryInf");
      const unique = (all: string[]) => [...new Set(all.map(tidy).filter(Boolean))];
      const payee = unique(names);
      lines.push(
        line({
          date,
          amount,
          payee: payee.length > 0 ? payee.join(", ") : about,
          note: unique(notes).join(" · ") || (payee.length > 0 ? about : ""),
          ref:
            textAt(entry, "AcctSvcrRef") ||
            textAt(parts[0], "Refs", "AcctSvcrRef") ||
            textAt(entry, "NtryRef"),
        }),
      );
    }
  }
  return {
    format: "camt",
    account: oneAccount(
      statements.map((s) => {
        const id = child(child(s, "Acct"), "Id");
        return textAt(id, "IBAN") || textAt(id, "Othr", "Id");
      }),
    ),
    lines,
    balance: latest(balances),
    ...{ pending, currency, unread, table: null },
  };
}

// MT940

const shortDay = (yymmdd: string) => {
  const day = `20${yymmdd.slice(0, 2)}-${yymmdd.slice(2, 4)}-${yymmdd.slice(4, 6)}`;
  return isDay(day) ? day : null;
};

/** The booking day has no year; it is the one closest to the value day. */
const bookingDay = (value: string, mmdd: string | undefined) => {
  if (!mmdd) return value;
  const year = Number(value.slice(0, 4));
  const near = [year - 1, year, year + 1]
    .map((y) => `${y}-${mmdd.slice(0, 2)}-${mmdd.slice(2)}`)
    .filter(isDay)
    .map((day) => ({ day, far: Math.abs(Date.parse(day) - Date.parse(value)) }))
    .sort((a, b) => a.far - b.far);
  return near[0]?.day ?? value;
};

/** Field 86: numbered pieces of 27 letters at German banks, free text elsewhere. */
function about86(text: string): { payee: string; note: string } {
  const coded = /^\d{3}([^\w\s])(?=\d\d)/u.exec(text);
  if (!coded) return { payee: "", note: text };
  const pieces = new Map<number, string>();
  for (const piece of text.slice(3).split(coded[1] as string)) {
    const m = /^(\d\d)([\s\S]*)$/u.exec(piece);
    if (m) pieces.set(Number(m[1]), m[2] as string);
  }
  const join = (from: number, to: number) => {
    let all = "";
    for (let i = from; i <= to; i++) all += pieces.get(i) ?? "";
    return all;
  };
  const purpose = join(20, 29) + join(60, 63);
  const sepa = /SVWZ\+([\s\S]*?)(?=(?:EREF|KREF|MREF|CRED|DEBT|COAM|OAMT|ABWA|ABWE|IBAN|BIC)\+|$)/u;
  const tagged = sepa.exec(purpose)?.[1];
  const name = join(32, 33);
  const kind = pieces.get(0) ?? "";
  return { payee: name || kind, note: tagged ?? (purpose || (name ? kind : "")) };
}

function readMt940(text: string): BankFile {
  const fields: { tag: string; value: string }[] = [];
  for (const row of text.split(/\r\n|\n|\r/u)) {
    const m = /^:(\d\d[A-Z]?):(.*)$/u.exec(row);
    const last = fields.at(-1);
    if (m) fields.push({ tag: m[1] as string, value: m[2] as string });
    // The block ends with "-"; every other line goes on with the field before it.
    else if (last && !/^-\}?$|^\s*$|^[{}]/u.test(row)) last.value += `\n${row}`;
    else if (row.startsWith("-")) fields.push({ tag: "", value: "" });
  }
  const lines: BankLine[] = [];
  const balances: { date: string; amount: number }[] = [];
  const unread: string[] = [];
  const accounts: string[] = [];
  let currency = 0;
  let foreign = false;
  fields.forEach(({ tag, value }, i) => {
    if (tag === "25") accounts.push(value.replace(/[A-Z]{3}$/u, ""));
    if (/^6[02][FM]$/u.test(tag)) {
      const m = /^([CD])(\d{6})([A-Z]{3})([\d,]+)/u.exec(value);
      if (!m) return;
      foreign = m[3] !== CURRENCY;
      const date = shortDay(m[2] as string);
      const amount = parseMoney(commaMoney(m[4] as string));
      if (tag === "62F" && !foreign && date && amount !== null)
        balances.push({ date, amount: m[1] === "D" ? -amount || 0 : amount });
    }
    if (tag !== "61") return;
    if (foreign) {
      currency++;
      return;
    }
    const m = /^(\d{6})(\d{4})?(R?[CD])[A-Z]?(\d+,\d*)[A-Z][A-Z0-9]{3}([^\n]*)/u.exec(value);
    const day = m && shortDay(m[1] as string);
    const amount = m && parseMoney(commaMoney(m[4] as string));
    if (!m || !day || amount === null) {
      unread.push(tidy(value).slice(0, 120));
      return;
    }
    if (amount === 0) return;
    const next = fields[i + 1];
    const { payee, note } =
      next?.tag === "86" ? about86(next.value.replace(/\n/gu, "")) : { payee: "", note: "" };
    lines.push(
      line({
        date: bookingDay(day, m[2]),
        // A credit taken back goes out, a debit taken back comes in.
        amount: m[3] === "D" || m[3] === "RC" ? -amount : (amount as number),
        payee,
        note,
        ref: ((m[5] as string).split("//")[1] ?? "").trim(),
      }),
    );
  });
  return {
    format: "mt940",
    account: oneAccount(accounts),
    lines,
    balance: latest(balances),
    ...{ pending: 0, currency, unread, table: null },
  };
}
/** "12," and "1234,5" always have a decimal comma here. */
const commaMoney = (text: string) => {
  const [whole = "0", rest = ""] = text.split(",");
  return `${whole}.${rest.padEnd(2, "0").slice(0, 2)}`;
};

// CSV

export function parseCsv(text: string, mark: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const endCell = () => {
    row.push(cell.trim());
    cell = "";
  };
  const endRow = () => {
    endCell();
    rows.push(row);
    row = [];
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i] as string;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (c === '"' && cell.trim() === "") {
      cell = "";
      quoted = true;
    } else if (c === mark) endCell();
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      endRow();
    } else cell += c;
  }
  if (cell || row.length > 0) endRow();
  return rows;
}

const fold = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/ß/gu, "ss")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** The names banks give their columns, the best first. Each of the single ones is given only once. */
const NAMES: readonly (readonly [ColumnRole, RegExp])[] = [
  ["date", /^(buchungstag|buchungsdatum|booking date|completed date|transaction date)$/u],
  ["date", /^(datum|date|buchung|umsatzdatum|belegdatum|tag)$/u],
  ["date", /^(valuta|valutadatum|wertstellung|wertstellungstag|value date)( |$)/u],
  [
    "amount",
    /^(betrag|umsatz|amount|netto|buchungsbetrag|umsatzbetrag|wert)( (in )?(eur|euro|e))?$/u,
  ],
  ["amount", /^(betrag|amount) /u],
  [
    "out",
    /^(soll|ausgang|ausgabe|ausgaben|lastschrift|belastung|debit|paid out|money out)( eur)?$/u,
  ],
  ["in", /^(haben|eingang|einnahme|einnahmen|gutschrift|credit|paid in|money in)( eur)?$/u],
  ["sign", /^(soll haben|s h|sh|soll haben kennzeichen|debit credit|umsatzart kennzeichen)$/u],
  ["payer", /^(zahlungspflichtige.*|zahler|auftraggeber|payer)$/u],
  ["recipient", /^(zahlungsempfanger.*|empfanger|recipient)$/u],
  [
    "payee",
    /^(name|name zahlungsbeteiligter|payee|partner name|gegenpartei|zahlungsbeteiligter|description|beschreibung)$|^(beguns?tigter|beguenstigter|auftraggeber|empfanger) |^gegenkonto name/u,
  ],
  [
    "note",
    /verwendungszweck|^(buchungstext|payment reference|reference|notiz|vorgang verwendungszweck|zweck|betreff|note|memo)$/u,
  ],
  [
    "balance",
    /^(saldo|kontostand|guthaben|balance|saldo nach buchung|neuer saldo|account balance)( (in )?(eur|euro))?$/u,
  ],
  ["state", /^(status|state|info)$/u],
  ["currency", /^(wahrung|currency)$/u],
  ["account", /^(auftragskonto|iban auftragskonto|kontonummer auftragskonto)$/u],
];
const ONCE: readonly ColumnRole[] = [
  ...(["date", "amount", "out", "in", "sign", "balance", "state", "currency"] as const),
  ...(["payer", "recipient", "account"] as const),
];

function rolesByName(head: readonly string[]): ColumnRole[] {
  const roles: ColumnRole[] = head.map(() => "ignore");
  const names = head.map(fold);
  for (const [role, name] of NAMES)
    names.forEach((n, i) => {
      if (roles[i] !== "ignore" || !name.test(n)) return;
      if (ONCE.includes(role) && roles.includes(role)) return;
      roles[i] = role;
    });
  // Beside a name a description only says what kind of payment it was.
  if (roles.filter((r) => r === "payee").length > 1)
    names.forEach((n, i) => {
      if (/^(description|beschreibung)$/u.test(n)) roles[i] = "note";
    });
  // "Auftraggeber" alone is the other side, whichever way the money goes.
  if (roles.includes("payer") !== roles.includes("recipient"))
    return roles.map((r) => (r === "payer" || r === "recipient" ? "payee" : r));
  return roles;
}

const fits = (roles: readonly ColumnRole[]) =>
  roles.includes("date") &&
  (roles.includes("amount") || (roles.includes("out") && roles.includes("in")));

const DAY = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{2})(?:[ T,].*)?$/u;
const isoDay = (s: string) => {
  const m = /^(\d{4})[-/.](\d{2})[-/.](\d{2})(?:[ T].*)?$/u.exec(s);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
};
/** Day first, unless a second number above 12 says that the month comes first. */
const dayReader = (all: readonly string[]) => {
  const pairs = all.map((s) => DAY.exec(s)).filter((m) => m !== null);
  const monthFirst = pairs.some((m) => Number(m[2]) > 12) && pairs.every((m) => Number(m[1]) <= 12);
  return (s: string): string | null => {
    const m = DAY.exec(s);
    const [d, mo] = m ? (monthFirst ? [m[2], m[1]] : [m[1], m[2]]) : [];
    const day = m
      ? `${(m[3] as string).length === 2 ? "20" : ""}${m[3]}-${mo?.padStart(2, "0")}-${d?.padStart(2, "0")}`
      : isoDay(s);
    return isDay(day) ? day : null;
  };
};
const looksLikeDay = (s: string) =>
  dayReader([s])(s) !== null || dayReader(["1.1.2000"])(s) !== null;
const looksLikeMoney = (s: string) => /[.,]\d{2}(\D|$)/u.test(s) && parseMoney(s) !== null;

/** Without a line of names the content has to say it. */
function rolesByContent(rows: readonly (readonly string[])[], width: number): ColumnRole[] {
  const roles: ColumnRole[] = [];
  const some = rows.slice(0, 50);
  const most = (i: number, test: (s: string) => boolean) =>
    some.filter((r) => test(r[i] ?? "")).length > some.length * 0.8;
  for (let i = 0; i < width; i++) {
    if (!roles.includes("date") && most(i, looksLikeDay)) roles.push("date");
    else if (!roles.includes("amount") && most(i, looksLikeMoney)) roles.push("amount");
    else roles.push("ignore");
  }
  const texts = roles
    .map((role, i) => ({
      ...{ role, i },
      length: some.reduce((s, r) => s + (r[i] ?? "").replace(/[^\p{L}]/gu, "").length, 0),
    }))
    .filter((c) => c.role === "ignore" && c.length > some.length * 4 && !most(c.i, looksLikeDay))
    .sort((a, b) => b.length - a.length)
    .slice(0, 2)
    .sort((a, b) => a.i - b.i);
  if (texts[0]) roles[texts[0].i] = "payee";
  if (texts[1]) roles[texts[1].i] = "note";
  return roles;
}

const IBAN = /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,3})?\b/u;

function readCsv(
  text: string,
  given: readonly ColumnRole[] | undefined,
  known: (head: string) => readonly ColumnRole[] | undefined,
): BankFile {
  // The mark that makes the most rows of the same width.
  const tables = [";", ",", "\t"].map((mark) => {
    const rows = parseCsv(text.replace(/^\uFEFF/u, ""), mark).filter((r) => r.some(Boolean));
    const widths = new Map<number, number>();
    for (const r of rows) if (r.length > 1) widths.set(r.length, (widths.get(r.length) ?? 0) + 1);
    const [width, count] = [...widths].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0] ?? [0, 0];
    // Cells that are a day: a decimal comma does not make columns.
    const days = rows.filter((r) => r.some(looksLikeDay)).length;
    return { rows, width, score: days * 1000 + count };
  });
  const { rows, width } = tables.sort((a, b) => b.score - a.score)[0] as (typeof tables)[number];
  if (rows.length === 0 || width < 2) throw new Refused("file-unknown", "content");

  let at = rows.findIndex((r) => fits(rolesByName(r)));
  if (at < 0) {
    // Names nobody knows: the last row without a day or an amount before the first one with both.
    const first = rows.findIndex((r) => r.some(looksLikeDay) && r.some(looksLikeMoney));
    if (first < 0) throw new Refused("file-unknown", "content");
    at = first > 0 && (rows[first - 1] as string[]).length >= width - 1 ? first - 1 : -1;
  }
  const named = at >= 0 ? (rows[at] as string[]) : undefined;
  const data = rows.slice(at + 1);
  const columns = named?.length ?? width;
  const head = named ? named.map(fold).join("|") : `columns:${columns}`;
  const right = (r: readonly ColumnRole[] | undefined) => (r?.length === columns ? r : undefined);
  const byName = named && rolesByName(named);
  const roles =
    right(given) ??
    right(known(head)) ??
    (byName && fits(byName) ? byName : rolesByContent(data, columns));

  const table = {
    head,
    columns: roles.map((role, i) => ({
      name: named?.[i] ?? "",
      sample: (data.find((r) => r[i])?.[i] ?? "").slice(0, 80),
      role,
    })),
  };
  const place = (role: ColumnRole) => roles.indexOf(role);
  const cell = (r: readonly string[], role: ColumnRole) => r[place(role)] ?? "";
  const all = (r: readonly string[], role: ColumnRole) =>
    tidy(r.filter((c, i) => c && roles[i] === role).join(" "));

  const lines: BankLine[] = [];
  const balances: (number | null)[] = [];
  const unread: string[] = [];
  const accounts: string[] = [];
  const rest: (readonly string[])[] = rows.slice(0, Math.max(0, at));
  let pending = 0;
  let currency = 0;
  const day = dayReader(data.map((r) => cell(r, "date")));
  const moneyOf = (r: readonly string[]): number | null => {
    if (place("amount") >= 0) {
      const amount = parseMoney(cell(r, "amount"));
      if (amount === null || place("sign") < 0) return amount;
      return /^(s|soll|d|debit|dbit|-|lastschrift|belastung)$/iu.test(cell(r, "sign"))
        ? -Math.abs(amount) || 0
        : Math.abs(amount);
    }
    const [out, into] = [cell(r, "out"), cell(r, "in")];
    const [less, more] = [out ? parseMoney(out) : 0, into ? parseMoney(into) : 0];
    if ((!out && !into) || less === null || more === null) return null;
    return Math.abs(more) - Math.abs(less);
  };
  if (fits(roles))
    for (const r of data) {
      const date = day(cell(r, "date"));
      const amount = moneyOf(r);
      const waits = /vorgemerkt|pending|ausstehend|offen/iu.test(cell(r, "state"));
      if (waits) {
        pending++;
        continue;
      }
      if (!date || amount === null) {
        // Sums and balances stand below the bookings; a whole row that cannot be read is told.
        if (r.length < columns || r.filter(Boolean).length < 3) rest.push(r);
        else unread.push(tidy(r.filter(Boolean).join(" · ")).slice(0, 120));
        continue;
      }
      if (cell(r, "currency") && !/^(eur|€|euro)$/iu.test(cell(r, "currency"))) {
        currency++;
        continue;
      }
      accounts.push(cell(r, "account"));
      if (amount === 0) continue;
      const other = place("payer") >= 0 && all(r, amount < 0 ? "recipient" : "payer");
      lines.push(
        line({
          ...{ date, amount, ref: "" },
          payee: other || all(r, "payee"),
          note: all(r, "note"),
        }),
      );
      balances.push(place("balance") < 0 ? null : parseMoney(cell(r, "balance")));
    }
  const own = oneAccount(accounts) || accountNumber(IBAN.exec(rest.flat().join(" ; "))?.[0] ?? "");
  return {
    format: "csv",
    account: own,
    lines,
    balance: balanceBeside(lines, balances) ?? balanceIn(rest, lines),
    ...{ pending, currency, unread, table },
  };
}

/** From a column with the balance after each booking: the newest one, whichever way the file runs. */
function balanceBeside(lines: readonly BankLine[], balances: readonly (number | null)[]) {
  const n = lines.length;
  if (n === 0) return null;
  let [up, down] = [0, 0];
  for (let i = 1; i < n; i++) {
    const [a, b] = [balances[i - 1] ?? null, balances[i] ?? null];
    if (a === null || b === null) continue;
    if (a + (lines[i] as BankLine).amount === b) up++;
    if (b + (lines[i - 1] as BankLine).amount === a) down++;
  }
  const [first, last] = [lines[0] as BankLine, lines[n - 1] as BankLine];
  const newestFirst = up === down ? first.date > last.date : down > up;
  const amount = balances[newestFirst ? 0 : n - 1] ?? null;
  return amount === null ? null : { date: (newestFirst ? first : last).date, amount };
}

/** From the lines around the bookings, such as "Kontostand vom 31.01.2027:;1.234,56 €". */
function balanceIn(rest: readonly (readonly string[])[], lines: readonly BankLine[]) {
  for (const r of rest) {
    const at = r.findIndex((c) => /kontostand|saldo|balance/iu.test(c));
    if (at < 0 || /alt|anfang|verf(ü|ue)gbar|start|opening|available/iu.test(r[at] as string))
      continue;
    const amount = r.slice(at + 1).find(looksLikeMoney);
    if (amount === undefined) continue;
    const written = /\d{1,2}\.\d{1,2}\.\d{2,4}|\d{4}-\d{2}-\d{2}/u.exec(r.join(" "))?.[0];
    const date = (written && dayReader([written])(written)) ?? latest(lines)?.date;
    if (date) return { date, amount: parseMoney(amount) as number };
  }
  return null;
}
