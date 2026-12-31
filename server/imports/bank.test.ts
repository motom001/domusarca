import { createLog } from "@basis-app/workbench/server";
import type { FilePreview } from "../../shared/bank-files.ts";
import type { Transaction } from "../../shared/model.ts";
import { createHouseholdApi, routes, type Caller } from "../household/api.ts";
import { HouseholdDb } from "../household/db.ts";

const lea: Caller = { person: "lea", name: "Lea", writes: true, language: "en" };
const HEAD = "Buchungstag;Empfänger;Verwendungszweck;Betrag;Saldo";

describe("reading files of the bank into an account", () => {
  let db: HouseholdDb;
  let handle: ReturnType<typeof createHouseholdApi>;
  let book: string;
  let giro: string;
  let food: string;
  let drinks: string;

  const ask = async (method: string, path: string, body?: unknown) => {
    const response = await handle(
      new Request(`http://app.invalid/api/v1${path}`, {
        method,
        ...(body === undefined
          ? {}
          : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
      }),
      lea,
    );
    if (!response) throw new Error("No answer");
    const text = await response.text();
    return {
      status: response.status,
      change: response.headers.get("x-change-id"),
      body: (text ? JSON.parse(text) : null) as never,
    };
  };
  const good = async <T = { id: string }>(method: string, path: string, body?: unknown) => {
    const { status, body: result } = await ask(method, `/books/${book}${path}`, body);
    expect(status, JSON.stringify(result)).toBeLessThan(300);
    return result as T;
  };
  const file = (...rows: string[]) => ({
    content: Buffer.from([HEAD, ...rows].join("\n")).toString("base64"),
  });
  const preview = (body: object) =>
    good<FilePreview>("POST", "/files/preview", { account_id: giro, ...body });
  const take = (body: object) =>
    good<{ added: number; joined: number; left: number; difference: number | null }>(
      ...(["POST", "/files", { account_id: giro, ...body }] as const),
    );
  const bookings = async () =>
    (await good<{ transactions: Transaction[] }>("GET", "/transactions")).transactions;

  beforeEach(async () => {
    db = new HouseholdDb();
    handle = createHouseholdApi({
      db,
      routes,
      logger: createLog({ modules: ["household"], out: () => {} }).module("household"),
      describe: () => ({}),
      people: async () => [],
      today: () => "2027-03-15",
    });
    book = "";
    book = ((await ask("POST", "/books", { name: "Home", start: "empty" })).body as { id: string })
      .id;
    giro = (await good("POST", "/accounts", { name: "Current", kind: "giro" })).id;
    const group = (await good("POST", "/groups", { name: "Everyday" })).id;
    food = (await good("POST", "/categories", { name: "Food", group_id: group })).id;
    drinks = (await good("POST", "/categories", { name: "Drinks", group_id: group })).id;
  });

  const MARKET = "10.03.2027;Markt am Platz;Danke;-80,00;920,00";
  const KIOSK = "11.03.2027;Kiosk;;-3,00;917,00";

  it("shows first and saves nothing, then leaves out what is already there", async () => {
    const first = file(MARKET, KIOSK);
    expect((await preview(first)).lines.map((l) => l.do)).toEqual(["add", "add"]);
    expect(await bookings()).toEqual([]);
    expect(await take(first)).toMatchObject({ added: 2, joined: 0, left: 0 });

    // The next file overlaps, and has a second, equal payment at the kiosk.
    const next = file(MARKET, KIOSK, "11.03.2027;Kiosk;;-3,00;914,00");
    expect((await preview(next)).lines.map((l) => l.do)).toEqual(["leave", "leave", "add"]);
    await take(next);
    expect(await bookings()).toHaveLength(3);
    expect(await take(next)).toMatchObject({ added: 0, left: 3 });
  });

  it("knows a booking again from another kind of file, but not one of another day", async () => {
    await take(file(MARKET));
    const other = {
      content: Buffer.from(
        "Date,Name,Amount\n2027-03-10,MARKT,-80.00\n2027-03-12,MARKT,-80.00",
      ).toString("base64"),
    };
    expect((await preview(other)).lines.map((l) => l.do)).toEqual(["leave", "add"]);
  });

  it("joins what was typed in before and keeps its parts", async () => {
    const typed = await good<Transaction>("POST", "/transactions", {
      ...{ account_id: giro, date: "2027-03-08", amount: -8000, payee: "Markt" },
      parts: [
        { category_id: food, mode: "percent", share: 7500 },
        { category_id: drinks, mode: "rest" },
      ],
    });
    const shown = await preview(file(MARKET));
    expect(shown.lines[0]).toMatchObject({ do: "join", match: { id: typed.id, known: false } });
    const { change } = await ask("POST", `/books/${book}/files`, {
      ...{ account_id: giro, ...file(MARKET) },
    });
    const [joined, ...rest] = await bookings();
    expect(rest).toEqual([]);
    expect(joined).toMatchObject({
      ...{ id: typed.id, state: "booked", date: "2027-03-10", payee: "Markt", note: "Danke" },
      parts: typed.parts,
    });
    expect((await preview(file(MARKET))).lines[0]).toMatchObject({ do: "leave" });
    // One step back, and it waits for the bank again.
    await good("POST", `/changes/${change}/undo`);
    expect(await bookings()).toEqual([typed]);
  });

  it("does not join what is far away, and follows the person instead of the proposal", async () => {
    const add = (body: object) =>
      good<Transaction>("POST", "/transactions", { account_id: giro, amount: -8000, ...body });
    await add({ date: "2027-02-10", payee: "Markt" });
    expect((await preview(file(MARKET))).lines[0]?.do).toBe("add");
    await add({ date: "2027-03-09", payee: "Markt" });
    const choices = [{ nr: 0, do: "add" }];
    expect((await preview({ ...file(MARKET), choices })).lines[0]).toMatchObject({ do: "add" });
    expect(await take({ ...file(MARKET), choices })).toMatchObject({ added: 1, joined: 0 });
    expect(await bookings()).toHaveLength(3);
  });

  it("compares the balance and can make the difference the opening balance", async () => {
    // Typed in, but not at the bank yet: not in its balance either.
    await good("POST", "/transactions", {
      ...{ account_id: giro, date: "2027-03-11", amount: -999, payee: "Later" },
    });
    const body = file(MARKET, KIOSK);
    const { balance } = await preview(body);
    const compared = { date: "2027-03-11", file: 91_700, book: -8300, opening: true };
    expect(balance).toEqual(compared);
    expect(await take({ ...body, opening: true })).toMatchObject({ difference: 0 });
    expect((await preview(body)).balance).toMatchObject({ book: 91_700, opening: false });
    const again = await ask("POST", `/books/${book}/files`, {
      ...{ account_id: giro, ...body, opening: true },
    });
    expect(again.status).toBe(422);
  });

  it("remembers the columns and the account", async () => {
    const columns = ["date", "note", "payee", "amount", "balance"].map((role) => ({ role }));
    await take({ ...file(MARKET), columns });
    const next = await good<FilePreview>("POST", "/files/preview", file(KIOSK));
    expect(next.columns?.map((c) => c.role)).toEqual(columns.map((c) => c.role));
    expect(next.account_id).toBe(giro);
  });

  it("refuses to save when the book changed since the preview", async () => {
    const { state } = await preview(file(MARKET));
    await take(file(MARKET));
    const late = await ask("POST", `/books/${book}/files`, {
      ...{ account_id: giro, ...file(MARKET), state },
    });
    expect(late).toMatchObject({ status: 409, body: { error: "file-changed" } });
  });
});
