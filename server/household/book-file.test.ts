import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import type { BookReport, PotState } from "../../shared/model.ts";
import { createHouseholdApi, routes, type Caller } from "./api.ts";
import { HouseholdDb, TABLES } from "./db.ts";
import { restoreApart } from "./restore.ts";

type File = Record<string, Record<string, unknown>[]> & { book: Record<string, unknown> };
const lea: Caller = { person: "lea", name: "Lea", writes: true, language: "de" };
const tom: Caller = { ...lea, person: "tom", name: "Tom" };

// Every restore starts a process of its own, and some tests do it twenty times.
describe("a book as a file", { timeout: 60_000 }, () => {
  const server = () => {
    const handle = createHouseholdApi({
      db: new HouseholdDb(),
      routes,
      describe: () => ({}),
      people: async () => [],
      today: () => "2027-03-15",
    });
    return async (method: string, path: string, body?: unknown, caller = lea) =>
      (await handle(
        new Request(`http://app.invalid/api/v1${path}`, {
          method,
          ...(body === undefined
            ? {}
            : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
        }),
        caller,
      )) as Response;
  };
  let ask: ReturnType<typeof server>;
  let book: string;
  const read = async <T>(answer: Promise<Response>) => (await (await answer).json()) as T;
  const pack = (file: unknown) =>
    Buffer.from(typeof file === "string" ? file : JSON.stringify(file)).toString("base64");
  const restore = (file: unknown, more: object = {}, to = ask, caller = lea) =>
    to("POST", "/imports/book", { file: pack(file), ...more }, caller);
  const saved = (id = book, from = ask, caller = lea) =>
    read<File>(from("GET", `/books/${id}/export`, undefined, caller));
  const books = async (caller = lea) =>
    (await read<{ books: unknown[] }>(ask("GET", "/books", undefined, caller))).books.length;

  /** The same book reads the same, whatever ids its rows have. */
  const plain = (file: File) => {
    const names = new Map<string, string>();
    for (const table of TABLES)
      file[table]?.forEach((row, i) => names.set(row.id as string, `${table} ${i}`));
    return JSON.parse(
      JSON.stringify(file).replace(
        /[\da-f]{8}(?:-[\da-f]{4,12}){4}/gu,
        (id) => names.get(id) ?? id,
      ),
    ) as unknown;
  };

  beforeEach(async () => {
    ask = server();
    book = (await read<{ id: string }>(ask("POST", "/books", { name: "Ex", start: "example" }))).id;
  });

  it("comes back packed too, and says so when it is no book or unpacks to too much", async () => {
    const send = (bytes: Uint8Array) =>
      ask("POST", "/imports/book", { file: Buffer.from(bytes).toString("base64"), look: true });
    const file = await saved();
    const answer = await send(gzipSync(JSON.stringify(file)));
    expect(answer.status).toBe(201);
    expect(await answer.json()).toMatchObject({
      added: { transactions: file.transactions?.length },
    });
    const broken = await send(gzipSync("{}").subarray(0, 12));
    expect(await broken.json()).toMatchObject({ error: "file-book" });
    const huge = await send(gzipSync(Buffer.alloc(401 * 1024 * 1024), { level: 1 }));
    expect(huge.status).toBe(413);
  });

  it("leaves everything as it was when memory runs out, and when it is cut off in the middle", async () => {
    const dir = mkdtempSync(join(tmpdir(), "restore-test-"));
    const db = new HouseholdDb(join(dir, "household.db"));
    const file = Buffer.from(JSON.stringify(await saved()));
    const order = { caller: { person: "lea", name: "Lea" }, look: false };
    const count = () => db.one<{ n: number }>("SELECT COUNT(*) AS n FROM books")?.n;
    try {
      // Less than Node.js itself needs, so the process ends as it does when nothing is left.
      await expect(restoreApart(db, file, order, 4)).rejects.toMatchObject({
        code: "no-memory",
        status: 507,
      });
      expect(count()).toBe(0);
      await restoreApart(db, file, order);
      expect(count()).toBe(1);
      expect(readdirSync(dir).filter((name) => name.startsWith("restoring-"))).toEqual([]);
      db.run("UPDATE books SET source = 'unfinished'");
      db.clearUnfinished();
      for (const table of ["books", "members", ...TABLES, "changes", "change_rows"])
        expect(db.one(`SELECT COUNT(*) AS n FROM ${table}`), table).toEqual({ n: 0 });
    } finally {
      db.close();
      rmSync(dir, { recursive: true });
    }
    expect(existsSync(dir)).toBe(false);
  });

  it("comes back whole, beside the first one and on another server", async () => {
    const pot = (await read<{ pots: PotState[] }>(ask("GET", `/books/${book}/pots`))).pots[0];
    await ask("POST", `/books/${book}/pots/${pot?.id}/month`, { month: "2027-03", amount: 5 });
    const file = await saved();
    expect(file.transactions?.length).toBeGreaterThan(300);
    // Rules name categories inside a list; those get their new ids too.
    expect(file.rules?.length).toBeGreaterThan(0);
    for (const to of [ask, server()]) {
      const answer = await restore(file, { name: "Again" }, to);
      expect(answer.status).toBe(201);
      const report = (await answer.json()) as BookReport;
      expect(report).toMatchObject({
        ...{ name: "Ex", saved: "2027-03-15" },
        added: { transactions: file.transactions?.length, pots: file.pots?.length },
      });
      const again = await saved(report.id, to);
      expect(again.book.name).toBe("Again");
      expect(plain({ ...again, book: file.book } as File)).toEqual(plain(file));
      for (const path of ["overview", "outlook", "report", "pots", "wealth?months=6"]) {
        const { status } = await to("GET", `/books/${report.id}/${path}`);
        expect(status, path).toBe(200);
      }
    }
    expect(plain(await saved())).toEqual(plain(file));
  });

  it("brings back a book that was moved over from Actual", async () => {
    const zip = readFileSync(new URL("../imports/fixtures/actual.zip", import.meta.url));
    const moved = await read<{ book: string }>(
      ask("POST", "/imports/actual", { file: zip.toString("base64") }),
    );
    const file = await saved(moved.book);
    const report = await read<BookReport>(restore(file));
    expect(plain(await saved(report.id))).toEqual(plain(file));
    // The next export of Actual still knows what came from there.
    const next = await read<{ added: Record<string, number> }>(
      ask("POST", `/books/${report.id}/imports/actual`, { file: zip.toString("base64") }),
    );
    expect(Object.values(next.added).every((n) => n === 0)).toBe(true);
  });

  it("only looks when asked to", async () => {
    const before = await books();
    const answer = await restore(await saved(), { look: true });
    expect(await answer.json()).toMatchObject({ added: { accounts: expect.any(Number) } });
    expect(await books()).toBe(before);
  });

  it("refuses what is no book, damaged or from a newer version, as a whole", async () => {
    const before = await books();
    const file = await saved();
    const change = (work: (file: File) => void) => {
      const copy = structuredClone(file);
      work(copy);
      return copy;
    };
    const first = (table: string, values: object) =>
      change((f) => Object.assign(f[table]?.[0] as object, values));
    const cases: [string, unknown][] = [
      ["file-book", "no JSON"],
      ["file-book", {}],
      ["file-book", { ...file, format: "else" }],
      ["file-newer", { ...file, version: 2 }],
      ["file-newer", { ...file, stocks: [] }],
      ["file-newer", first("accounts", { color: "red" })],
      ["file-newer", first("accounts", { book_id: book })],
      ["file-broken", { ...file, accounts: {} }],
      ["file-broken", first("accounts", { kind: "cave" })],
      ["file-broken", first("accounts", { name: null })],
      ["file-broken", change((f) => delete f.accounts?.[0]?.name)],
      ["file-broken", first("plans", { every: 0 })],
      ["file-broken", first("plans", { start: "2027-02-31" })],
      ["file-broken", first("transactions", { amount: "12" })],
      ["file-broken", first("transactions", { amount: 1.5 })],
      ["file-broken", first("transactions", { kind: "odd" })],
      ["file-broken", first("ways", { options: [{ name: "x" }] })],
      ["file-broken", first("categories", { group_id: "elsewhere" })],
      ["file-broken", change((f) => f.accounts?.push({ ...f.accounts[0] }))],
      ["file-broken", change((f) => f.parts?.pop())],
      [
        "file-broken",
        change((f) => {
          const c = f.categories?.[0] as Record<string, unknown>;
          c.parent_id = c.id;
        }),
      ],
    ];
    for (const [error, given] of cases) {
      const answer = await restore(given);
      const body = (await answer.json()) as { error: string };
      expect([answer.status, body.error], JSON.stringify(given).slice(0, 80)).toEqual([422, error]);
    }
    expect(await books()).toBe(before);
  });

  it("never reaches into the book of somebody else", async () => {
    const file = await saved();
    const account = file.accounts?.[0]?.id;
    // Tom knows ids of Lea's book and leaves out the rows they belong to.
    const { accounts: _, ...rest } = file;
    expect((await restore(rest, {}, ask, tom)).status).toBe(422);
    const own = await read<BookReport>(restore(file, {}, ask, tom));
    const his = await saved(own.id, ask, tom);
    expect(JSON.stringify(his)).not.toContain(account);
    for (const { id } of file.categories ?? []) expect(JSON.stringify(his)).not.toContain(id);
    expect(plain(await saved())).toEqual(plain(file));
    expect(await books(tom)).toBe(1);
  });

  it("writes a table a spreadsheet reads", async () => {
    const empty = (await read<{ id: string }>(ask("POST", "/books", { name: "B", start: "empty" })))
      .id;
    const add = async (path: string, body: object) =>
      (await read<{ id: string }>(ask("POST", `/books/${empty}/${path}`, body))).id;
    const giro = await add("accounts", { name: "Giro; gemeinsam", kind: "giro" });
    const group_id = await add("groups", { name: "Unterwegs" });
    const car = await add("categories", { name: "Auto", group_id });
    const fuel = await add("categories", { name: "Tanken", parent_id: car });
    const base = { account_id: giro, state: "booked" };
    await add("transactions", {
      ...{ ...base, date: "2027-01-05", amount: -5005, payee: 'Müller "Nord"' },
      parts: [
        { category_id: fuel, mode: "percent", share: 9990 },
        { category_id: null, mode: "rest", note: "Kaffee" },
      ],
    });
    await add("transactions", {
      ...{ ...base, date: "2026-12-31", amount: 123_456, payee: "=1+1", state: "entered" },
    });
    const table = async (query: string) => {
      const answer = await ask("GET", `/books/${empty}/export.csv?${query}`);
      expect(answer.headers.get("content-type")).toBe("text/csv; charset=utf-8");
      const bytes = Buffer.from(await answer.arrayBuffer());
      expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
      return bytes.toString("utf8").slice(1).split("\r\n");
    };
    expect(await table("")).toEqual([
      "Nr.;Tag;Konto;Name;Notiz;Gruppe;Kategorie;Notiz zum Teil;Betrag;Art der Buchung;Von der Bank gebucht",
      `1;2026-12-31;"Giro; gemeinsam";'=1+1;;;;;1234,56;Buchung;nein`,
      `2;2027-01-05;"Giro; gemeinsam";"Müller ""Nord""";;Unterwegs;Auto › Tanken;;-50,00;Buchung;ja`,
      `2;2027-01-05;"Giro; gemeinsam";"Müller ""Nord""";;;;Kaffee;-0,05;Buchung;ja`,
      "",
    ]);
    const english = await table("language=en&from=2027-01-01&to=2027-12-31");
    expect(english).toHaveLength(4);
    expect(english[1]).toContain(",Giro; gemeinsam,");
    expect(english[1]).toContain(",-50.00,Booking,yes");
  });
});
