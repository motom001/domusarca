import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { readZip, writeZip } from "@basis-app/packages/archive";
import { createLog } from "@basis-app/workbench/server";
import type { ActualReport } from "../../shared/actual.ts";
import type { Category, MoneyAccount, Plan, PotState, Transaction } from "../../shared/model.ts";
import { createHouseholdApi, routes, type Caller } from "../household/api.ts";
import { HouseholdDb } from "../household/db.ts";
import { rhythmsOf } from "./actual-schedule.ts";
import { kindOf } from "./actual.ts";

const TODAY = "2027-03-15";
const lea: Caller = { person: "lea", name: "Lea", writes: true, language: "en" };
const path = fileURLToPath(new URL("fixtures/actual.zip", import.meta.url));
/** A real export of Actual with a made-up household (`fixtures/make-actual.mjs`). */
const original = readFileSync(path);

/** The same export after something went on in Actual. */
function later(...statements: string[]): Buffer {
  const folder = mkdtempSync(join(tmpdir(), "actual-test-"));
  const file = join(folder, "db.sqlite");
  const files = readZip(original);
  writeFileSync(file, files.get("db.sqlite") as Uint8Array);
  const db = new DatabaseSync(file);
  for (const s of statements) db.exec(s);
  db.close();
  files.set("db.sqlite", readFileSync(file));
  rmSync(folder, { recursive: true });
  return Buffer.from(writeZip([...files]));
}
const booking = (id: string, account: string, amount: number, more = "NULL") =>
  `INSERT INTO transactions (id, acct, amount, date, transferred_id, cleared)
   VALUES ('${id}', (SELECT id FROM accounts WHERE name = '${account}'), ${amount}, 20270314, ${more}, 1)`;

describe("moving over from Actual", () => {
  let db: HouseholdDb;
  let handle: ReturnType<typeof createHouseholdApi>;

  const ask = async (method: string, url: string, body?: unknown, caller = lea) => {
    const response = (await handle(
      new Request(`http://app.invalid/api/v1${url}`, {
        method,
        ...(body === undefined
          ? {}
          : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
      }),
      caller,
    )) as Response;
    const text = await response.text();
    return {
      status: response.status,
      change: response.headers.get("x-change-id"),
      body: (text ? JSON.parse(text) : null) as never,
    };
  };
  const good = async <T>(method: string, url: string, body?: unknown): Promise<T> => {
    const { status, body: result } = await ask(method, url, body);
    expect(status, JSON.stringify(result)).toBeLessThan(300);
    return result;
  };
  const move = (file: Buffer = original, into?: string, more = {}) =>
    good<ActualReport>("POST", into ? `/books/${into}/imports/actual` : "/imports/actual", {
      file: file.toString("base64"),
      ...more,
    });
  const bookings = async (book: string, query = "") =>
    (
      await good<{ transactions: Transaction[] }>(
        "GET",
        `/books/${book}/transactions?limit=1000${query}`,
      )
    ).transactions;
  const detail = (book: string) =>
    good<{ accounts: MoneyAccount[]; categories: Category[]; plans: Plan[] }>(
      "GET",
      `/books/${book}`,
    );

  beforeEach(() => {
    db = new HouseholdDb();
    handle = createHouseholdApi({
      ...{ db, routes, describe: () => ({}), people: async () => [], today: () => TODAY },
      logger: createLog({ modules: ["household"], out: () => {} }).module("household"),
    });
  });

  it("brings every balance over to the cent", async () => {
    const report = await move();
    expect(report.name).toBe("Beispielhaushalt");
    // What Actual itself printed when the export was made.
    expect(
      report.balances.map(({ name, kind, actual, here }) => [name, kind, actual, here]),
    ).toEqual([
      ["Girokonto", "giro", 147_100, 147_100],
      ["Tagesgeld", "savings", 10_000, 10_000],
      ["Bargeld", "cash", 12_000, 12_000],
    ]);
    const { accounts } = await detail(report.book);
    expect(accounts.find((a) => a.name === "Girokonto")).toMatchObject({
      ...{ balance: 147_100, everyday: true },
    });
  });

  it("keeps splits, merged names and deleted categories the way Actual shows them", async () => {
    const { book } = await move();
    const { categories } = await detail(book);
    const name = (id: string | null) => categories.find((c) => c.id === id)?.name;
    expect(categories.map((c) => c.name)).not.toContain("Altes");
    expect(categories.map((c) => c.name)).not.toContain("Starting Balances");
    const all = await bookings(book);
    const split = all.find((t) => t.note === "Wochenende");
    expect(split?.parts.map((p) => [name(p.category_id), p.amount, p.mode, p.note])).toEqual([
      ["Lebensmittel", -1000, "amount", "Brot"],
      ["Getränke", -2000, "amount", ""],
    ]);
    const merged = all.find((t) => t.amount === -700);
    expect(merged?.payee).toBe("Markt");
    expect(name(merged?.parts[0]?.category_id ?? null)).toBe("Lebensmittel");
    expect(all.some((t) => t.payee === "Irrtum")).toBe(false);
    expect(all.filter((t) => t.kind === "opening")).toHaveLength(2);
    // Not confirmed by the bank yet: waits for it here as well.
    expect(all.filter((t) => t.state === "entered").map((t) => t.date)).toEqual(["2027-03-11"]);
  });

  it("joins transfers, also those inside a split", async () => {
    const { book, hints } = await move();
    const all = await bookings(book);
    const transfers = all.filter((t) => t.kind === "transfer");
    expect(transfers).toHaveLength(6);
    for (const t of transfers) {
      const other = all.find((o) => o.id === t.transfer_id);
      expect(other).toMatchObject({ transfer_id: t.id, amount: -t.amount });
      expect(t.parts).toEqual([]);
    }
    const rest = all.find((t) => t.note === "mit Bargeld" && t.kind === "normal");
    expect(rest).toMatchObject({ amount: -1000, payee: "Laden" });
    expect(hints).toContainEqual({ what: "split-transfer", count: 1, names: ["Bargeld"] });
    // A transfer has no category here, so its name goes into the note.
    expect(hints).toContainEqual({ what: "transfer-category", count: 1, names: ["Rücklage"] });
    expect(transfers.find((t) => t.amount === -10_000)?.note).toBe("Rücklage");
  });

  it("turns schedules into planned payments and links what was paid", async () => {
    const { book, hints } = await move();
    const { plans } = await detail(book);
    const plan = (name: string) => plans.find((p) => p.name === name);
    expect(plan("Miete")).toMatchObject({ amount: -80_000, kind: "fixed", next: "2027-04-01" });
    expect(await bookings(book, `&plan=${plan("Miete")?.id}`)).toHaveLength(2);
    expect(plan("Strom")).toMatchObject({ amount: -6000, kind: "estimate", next: "2027-03-31" });
    expect(plan("Rate")).toMatchObject({ kind: "installment", end: "2027-05-20", remaining: 3 });
    expect(plan("Stammtisch")).toMatchObject({ start: "2027-01-12" });
    expect(plan("Sparen")).toMatchObject({ unit: "once", start: "2027-04-01", category_id: null });
    expect(plan("Sparen")?.to_account_id).toBeTruthy();
    expect(hints).toContainEqual({ what: "schedule-rough", count: 1, names: ["Stammtisch"] });
    expect(hints).toContainEqual({ what: "schedule-left", count: 1, names: ["Kaffee"] });
  });

  it("makes pots of the budgets with the same money left", async () => {
    const { book } = await move();
    const { pots } = await good<{ pots: PotState[] }>("GET", `/books/${book}/pots`);
    // What Actual itself printed when the export was made.
    expect(Object.fromEntries(pots.map((p) => [p.name, [p.monthly, p.left]]))).toEqual({
      Lebensmittel: [45_000, 112_100],
      Getränke: [3000, 3000],
      Rücklage: [10_000, 20_000],
    });
    const { pots: january } = await good<{ pots: PotState[] }>(
      "GET",
      `/books/${book}/pots?month=2027-01`,
    );
    expect(january.find((p) => p.name === "Lebensmittel")).toMatchObject({ planned: 40_000 });
  });

  it("adds only what is new in a second run", async () => {
    const { book, added } = await move();
    const again = await move(original, book);
    expect(again.added).toEqual({ accounts: 0, categories: 0, transactions: 0, plans: 0, pots: 0 });
    expect(again.known).toBe(added.transactions);

    const all = await bookings(book);
    const removed = all.find((t) => t.amount === -700) as Transaction;
    await good("DELETE", `/books/${book}/transactions/${removed.id}`);
    const next = await move(later(booking("new1", "Girokonto", -1234)), book);
    expect(next.added.transactions).toBe(1);
    // What was removed here stays away, and the comparison says so.
    const giro = next.balances.find((b) => b.name === "Girokonto");
    expect(giro).toMatchObject({ actual: 145_866, here: 146_566 });
  });

  it("joins a booking with the other half it got since", async () => {
    const first = later(booking("half1", "Girokonto", -500));
    const { book } = await move(first);
    const both = later(
      booking("half1", "Girokonto", -500, "'half2'"),
      booking("half2", "Bargeld", 500, "'half1'"),
    );
    const { balances } = await move(both, book);
    const halves = (await bookings(book)).filter((t) => Math.abs(t.amount) === 500);
    expect(halves.map((t) => t.kind)).toEqual(["transfer", "transfer"]);
    expect(balances.every((b) => b.actual === b.here)).toBe(true);
  });

  it("does not count twice what was split with a transfer after it came over", async () => {
    const { book } = await move(later(booking("whole", "Girokonto", -900)));
    const split = later(
      booking("whole", "Girokonto", -900),
      "UPDATE transactions SET isParent = 1 WHERE id = 'whole'",
      booking("part", "Girokonto", -900, "'cash'"),
      "UPDATE transactions SET isChild = 1, parent_id = 'whole' WHERE id = 'part'",
      booking("cash", "Bargeld", 900, "'part'"),
    );
    const { balances } = await move(split, book);
    expect(balances.every((b) => b.actual === b.here)).toBe(true);
  });

  it("only looks when asked to, and can be taken back in one step", async () => {
    const report = await move(original, undefined, { look: true });
    expect(report.added.transactions).toBe(18);
    expect(await good("GET", "/books")).toEqual({ books: [] });

    const { id } = await good<{ id: string }>("POST", "/books", { name: "Home", start: "empty" });
    const { change } = await ask("POST", `/books/${id}/imports/actual`, {
      file: original.toString("base64"),
    });
    expect(await bookings(id)).toHaveLength(18);
    await good("POST", `/books/${id}/changes/${change}/undo`);
    expect(await bookings(id)).toEqual([]);
    expect((await detail(id)).accounts).toEqual([]);
    // Taken back is not removed: it may come again.
    expect((await move(original, id)).added.transactions).toBe(18);
  });

  it("reads budgets that start anew each month", async () => {
    const { book } = await move(
      later(
        "INSERT OR REPLACE INTO preferences (id, value) VALUES ('budgetType', 'tracking')",
        "INSERT INTO reflect_budgets (id, month, category, amount, carryover) SELECT id, month, category, amount, 0 FROM zero_budgets",
      ),
    );
    const { pots } = await good<{ pots: PotState[] }>("GET", `/books/${book}/pots`);
    expect(pots.find((p) => p.name === "Lebensmittel")).toMatchObject({
      ...{ carry: false, brought: 0, left: 43_800 },
    });
  });

  it("refuses other files, and people who only read", async () => {
    const other = Buffer.from(writeZip([["readme.txt", Buffer.from("no")]]));
    const broken = Buffer.from(writeZip([["db.sqlite", Buffer.from("not a database")]]));
    const strange = later(`DROP TABLE payees`);
    for (const file of [Buffer.from("no zip"), other, broken, strange])
      expect(await ask("POST", "/imports/actual", { file: file.toString("base64") })).toMatchObject(
        { status: 422, body: { error: "actual-file", field: "file" } },
      );
    expect(await good("GET", "/books")).toEqual({ books: [] });
    const reader = { ...lea, writes: false };
    expect((await ask("POST", "/imports/actual", { file: "AA==" }, reader)).status).toBe(403);
  });

  it("works on the command line", async () => {
    const folder = mkdtempSync(join(tmpdir(), "migrate-test-"));
    const run = (code: string, ...args: string[]) => {
      const r = spawnSync(process.execPath, [code, ...args], {
        cwd: fileURLToPath(new URL("../..", import.meta.url)),
        env: { ...process.env, DOMUSARCA_DATA_DIR: folder },
        encoding: "utf8",
      });
      return { status: r.status, out: r.stdout + r.stderr };
    };
    expect(run("server/migrate.ts", path)).toMatchObject({ status: 1 });
    const start = join(folder, "start.mjs");
    const at = new URL("../start.ts", import.meta.url).href;
    writeFileSync(
      start,
      `const { startApp } = await import("${at}");
const { app } = await startApp();
const origin = "http://app.invalid";
const body = JSON.stringify({ name: "Ada", email: "ada@example.org", password: "a made-up password 42" });
const headers = { origin, "content-type": "application/json" };
const made = await app.handler(new Request(origin + "/api/setup", { method: "POST", headers, body }),
  { address: "127.0.0.1", origin, https: false });
process.exit(made.status === 201 ? 0 : 1);`,
    );
    expect(run(start).status).toBe(0);
    expect(run("server/migrate.ts", path, "--look").out).toContain("Nothing was changed.");
    const first = run("server/migrate.ts", path);
    expect(first.out).toContain("moved into a new book");
    expect(first.out).toContain("Every balance is the same as in Actual.");
    expect(first.status).toBe(0);
    expect(run("server/migrate.ts", path).out).toContain("18  bookings were here already");
    rmSync(folder, { recursive: true });
  }, 30_000);
});

describe("what Actual says differently", () => {
  it("reads the kind of an account from its name", () => {
    const kinds = Object.entries({
      Sparkasse: "giro",
      "Tagesgeld Bank": "savings",
      Kreditkarte: "card",
      Autokredit: "loan",
      "ETF Depot": "depot",
      "Bar im Haus": "cash",
    });
    for (const [name, kind] of kinds) expect(kindOf({ name, off: false }), name).toBe(kind);
    expect(kindOf({ name: "Haus", off: true })).toBe("other");
  });

  it("reads rhythms", () => {
    const monthly = { frequency: "monthly", interval: 1, start: "2027-02-10" };
    const starts = (date: unknown) => rhythmsOf(date)?.list.map((r) => r.start);
    // The last day of the month begins in a month that has 31.
    expect(starts({ ...monthly, patterns: [{ type: "day", value: -1 }] })).toEqual(["2027-01-31"]);
    // Two days a month are two payments; a day that is over already begins a month later.
    const twice = [
      { type: "day", value: 1 },
      { type: "day", value: 15 },
    ];
    expect(starts({ ...monthly, patterns: twice })).toEqual(["2027-03-01", "2027-02-15"]);
    expect(rhythmsOf({ frequency: "daily", interval: 14, start: "2027-02-10" })?.list).toEqual([
      { start: "2027-02-10", end: null, unit: "week", every: 2 },
    ]);
    expect(rhythmsOf({ frequency: "daily", interval: 1, start: "2027-02-10" })).toBeNull();
  });
});
