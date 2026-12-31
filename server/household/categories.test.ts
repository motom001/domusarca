import { createLog } from "@basis-app/workbench/server";
import type { Category } from "../../shared/model.ts";
import { inOrder, linesOf, pathOf } from "../../shared/categories.ts";
import { createHouseholdApi, routes } from "./api.ts";
import { HouseholdDb } from "./db.ts";

describe("categories inside categories", () => {
  let book: string;
  let handle: ReturnType<typeof createHouseholdApi>;
  let change: string;
  let way: string;
  let home: string;
  let car: string;
  let fuel: string;

  const ask = async (method: string, path: string, body?: unknown) => {
    const response = (await handle(
      new Request(`http://app.invalid/api/v1${path}`, {
        method,
        ...(body === undefined
          ? {}
          : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
      }),
      { person: "lea", name: "Lea", writes: true, language: "en" },
    )) as Response;
    change = response.headers.get("x-change-id") ?? "";
    const text = await response.text();
    return { status: response.status, body: (text ? JSON.parse(text) : null) as never };
  };
  const good = async <T = { id: string }>(method: string, path: string, body?: unknown) => {
    const { status, body: result } = await ask(method, path, body);
    expect(status, JSON.stringify(result)).toBeLessThan(300);
    return result as T;
  };
  const add = async (name: string, place: object) =>
    (await good("POST", `/books/${book}/categories`, { name, ...place })).id;
  const move = (id: string, place: object) =>
    ask("PATCH", `/books/${book}/categories/${id}`, place);
  const undo = (id: string) => ask("POST", `/books/${book}/changes/${id}/undo`);
  const categories = async () =>
    (await good<{ categories: Category[] }>("GET", `/books/${book}`)).categories;
  const one = async (id: string) => (await categories()).find((c) => c.id === id);

  beforeEach(async () => {
    handle = createHouseholdApi({
      db: new HouseholdDb(),
      routes,
      logger: createLog({ modules: ["household"], out: () => {} }).module("household"),
      describe: () => ({}),
      people: async () => [],
      today: () => "2027-03-15",
    });
    book = (await good("POST", "/books", { name: "Home", start: "empty" })).id;
    way = (await good("POST", `/books/${book}/groups`, { name: "On the move" })).id;
    home = (await good("POST", `/books/${book}/groups`, { name: "At home" })).id;
    car = await add("Car", { group_id: way });
    fuel = await add("Petrol", { parent_id: car });
  });

  it("keeps the group of what it stands in, and moves with everything below", async () => {
    expect(await one(fuel)).toMatchObject({ parent_id: car, group_id: way });
    const card = await add("Fuel card", { parent_id: fuel });
    await good("PATCH", `/books/${book}/categories/${car}`, { group_id: home });
    expect(await one(card)).toMatchObject({ parent_id: fuel, group_id: home });
    // On its own into another group: it leaves its category, and what is below follows.
    await good("PATCH", `/books/${book}/categories/${fuel}`, { group_id: way });
    expect(await one(fuel)).toMatchObject({ parent_id: null, group_id: way });
    expect(await one(card)).toMatchObject({ parent_id: fuel, group_id: way });
    // A new name moves nothing.
    await good("PATCH", `/books/${book}/categories/${card}`, { name: "Card" });
    expect(await one(card)).toMatchObject({ parent_id: fuel, group_id: way });
  });

  it("refuses circles, too many levels and removing what others stand in", async () => {
    const refused = { status: 422, body: { error: "nesting", field: "parent_id" } };
    expect(await move(car, { parent_id: fuel })).toMatchObject(refused);
    expect(await move(car, { parent_id: car })).toMatchObject(refused);
    let last = fuel;
    for (const name of ["3", "4", "5"]) last = await add(name, { parent_id: last });
    expect(
      await ask("POST", `/books/${book}/categories`, { name: "6", parent_id: last }),
    ).toMatchObject(refused);
    expect(await one(car)).toMatchObject({ parent_id: null });
    expect(await ask("DELETE", `/books/${book}/categories/${car}`)).toMatchObject({
      ...{ status: 409, body: { error: "in-use" } },
    });
    expect(await ask("POST", `/books/${book}/categories`, { name: "Lost" })).toMatchObject({
      ...{ status: 422, body: { error: "missing", field: "group_id" } },
    });
  });

  it("takes changes back only while the tree holds", async () => {
    const train = await add("Train", { group_id: way });
    await good("PATCH", `/books/${book}/categories/${car}`, { parent_id: train });
    const moved = change;
    await good("POST", `/books/${book}/changes/${moved}/undo`);
    await good("PATCH", `/books/${book}/categories/${fuel}`, { group_id: way, parent_id: null });
    const out = change;
    await good("PATCH", `/books/${book}/categories/${car}`, { parent_id: fuel });
    // Taking "out" back would put both inside each other.
    expect(await undo(out)).toMatchObject({ status: 409, body: { error: "changed-since" } });
    expect(await one(fuel)).toMatchObject({ parent_id: null });
    // Nor does something go that others hang on by now.
    const top = await add("Bicycle", { group_id: way });
    const made = change;
    await add("Repairs", { parent_id: top });
    expect(await undo(made)).toMatchObject({ status: 409, body: { error: "changed-since" } });
  });

  it("finds the bookings of everything below, and says how much of them fits", async () => {
    const account = (
      await good("POST", `/books/${book}/accounts`, { name: "Current", kind: "giro" })
    ).id;
    const book1 = (amount: number, parts: object[]) =>
      good("POST", `/books/${book}/transactions`, {
        ...{ account_id: account, date: "2027-03-10", amount, parts },
      });
    await book1(-5000, [{ category_id: fuel, mode: "rest" }]);
    await book1(-2000, [{ category_id: car, mode: "rest" }]);
    const rent = await add("Rent", { group_id: home });
    await book1(-1000, [
      { category_id: fuel, mode: "percent", share: 3000 },
      { category_id: rent, mode: "rest" },
    ]);
    const find = (query: string) => good<object>("GET", `/books/${book}/transactions?${query}`);
    expect(await find(`category=${car}`)).toMatchObject({ count: 3, sum: -8000, fitting: -7300 });
    expect(await find(`category=${car}&direct=yes`)).toMatchObject({ count: 1, fitting: -2000 });
    expect(await find(`group=${home}`)).toMatchObject({ count: 1, sum: -1000, fitting: -700 });
    expect(await find("")).toMatchObject({ count: 3, sum: -8000, fitting: -8000 });
    // Merging takes what lies below along.
    await good("POST", `/books/${book}/categories/${car}/merge`, { into: rent });
    const merged = change;
    expect(await one(fuel)).toMatchObject({ parent_id: rent, group_id: home });
    expect(await find(`category=${rent}`)).toMatchObject({ count: 3, fitting: -8000 });
    await good("POST", `/books/${book}/changes/${merged}/undo`);
    expect(await one(fuel)).toMatchObject({ parent_id: car, group_id: way });
    expect(
      await ask("POST", `/books/${book}/categories/${car}/merge`, { into: fuel }),
    ).toMatchObject({ status: 422 });
  });

  it("keeps the rules that name a category", async () => {
    const tyres = await add("Tyres", { parent_id: car });
    const made = change;
    await good("POST", `/books/${book}/rules`, {
      ...{ words: "tyre", parts: [{ category_id: tyres, mode: "rest" }] },
    });
    expect(await undo(made)).toMatchObject({ status: 409 });
    await good("POST", `/books/${book}/categories/${tyres}/merge`, { into: fuel });
    const { rules } = await good<{ rules: { parts: object[] }[] }>("GET", `/books/${book}`);
    expect(rules[0]?.parts[0]).toMatchObject({ category_id: fuel });
  });

  it("puts a new category into the pot of the one it stands in", async () => {
    const pot = await good("POST", `/books/${book}/pots`, {
      ...{ name: "Mobility", monthly: 10_000, categories: [{ id: car }] },
    });
    expect(await one(await add("Parking", { parent_id: car }))).toMatchObject({ pot_id: pot.id });
    expect(await one(await add("Tax", { parent_id: car, pot_id: null }))).toMatchObject({
      pot_id: null,
    });
  });

  it("lists them in order and as lines that add up", async () => {
    const all = await categories();
    expect(inOrder(all).map((p) => [p.category.name, p.depth])).toEqual([
      ["Car", 0],
      ["Petrol", 1],
    ]);
    expect(pathOf((id) => all.find((c) => c.id === id), fuel)).toBe("Car › Petrol");
    const groups = [{ id: way, name: "On the move" }];
    const [line] = linesOf(groups, all, () => true);
    expect(line).toMatchObject({ ids: [fuel, car], filter: { group: way } });
    expect(line?.lines[0]?.lines.map((l) => [l.name, l.direct])).toEqual([
      ["Petrol", false],
      ["Car", true],
    ]);
    expect(linesOf(groups, all, (id) => id === fuel)[0]?.lines[0]?.lines).toHaveLength(1);
    expect(linesOf(groups, all, () => false)).toEqual([]);
  });
});
