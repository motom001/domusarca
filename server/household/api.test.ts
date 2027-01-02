import type { Outlook, Overview, PotState, Transaction } from "../../shared/model.ts";
import type { Loan } from "../../shared/loan.ts";
import { createHouseholdApi, routes, type Caller } from "./api.ts";
import { HouseholdDb } from "./db.ts";
import { describeApi } from "./openapi.ts";

const TODAY = "2027-03-15";
const lea: Caller = { person: "lea", name: "Lea", writes: true, language: "en" };
const tom: Caller = { person: "tom", name: "Tom", writes: true, language: "en" };

describe("the API of the household books", () => {
  let db: HouseholdDb;
  let handle: ReturnType<typeof createHouseholdApi>;
  let book: string;
  let giro: string;
  let savings: string;
  let food: string;
  let drinks: string;
  let salary: string;

  const ask = async (method: string, path: string, body?: unknown, caller = lea) => {
    const response = await handle(
      new Request(`http://app.invalid/api/v1${path}`, {
        method,
        ...(body === undefined
          ? {}
          : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
      }),
      caller,
    );
    if (!response) throw new Error("No answer");
    const text = await response.text();
    return { status: response.status, body: (text ? JSON.parse(text) : null) as never };
  };
  const good = async <T = { id: string }>(method: string, path: string, body?: unknown) => {
    const { status, body: result } = await ask(method, path, body);
    expect(status, JSON.stringify(result)).toBeLessThan(300);
    return result as T;
  };
  const add = (body: object) =>
    good<Transaction>("POST", `/books/${book}/transactions`, {
      ...{ account_id: giro, date: "2027-03-10", state: "booked" },
      ...body,
    });

  beforeEach(async () => {
    db = new HouseholdDb();
    handle = createHouseholdApi({
      db,
      routes,
      describe: describeApi(routes, "0.0.0"),
      people: async () => [
        { id: "lea", name: "Lea" },
        { id: "tom", name: "Tom" },
      ],
      today: () => TODAY,
    });
    book = (await good("POST", "/books", { name: "Home", start: "empty" })).id;
    const b = `/books/${book}`;
    giro = (await good("POST", `${b}/accounts`, { name: "Current", kind: "giro" })).id;
    savings = (await good("POST", `${b}/accounts`, { name: "Savings", kind: "savings" })).id;
    const group = (await good("POST", `${b}/groups`, { name: "Everyday" })).id;
    const income = (await good("POST", `${b}/groups`, { name: "Income", income: true })).id;
    const category = async (name: string, group_id: string) =>
      (await good("POST", `${b}/categories`, { name, group_id })).id;
    food = await category("Food", group);
    drinks = await category("Drinks", group);
    salary = await category("Salary", income);
  });

  it("keeps one booking with its parts, in cents and percent", async () => {
    const t = await add({
      amount: -10_001,
      payee: "Market",
      parts: [
        { category_id: food, mode: "percent", share: 3000 },
        { category_id: drinks, mode: "percent", share: 2000 },
        { category_id: null, mode: "rest", note: "all else" },
      ],
    });
    expect(t.parts.map((p) => p.amount)).toEqual([-3000, -2000, -5001]);
    const list = await good<{ count: number; transactions: Transaction[] }>(
      "GET",
      `/books/${book}/transactions?q=drinks`,
    );
    expect(list.count).toBe(1);
    expect(list.transactions[0]?.parts).toHaveLength(3);
    // Another amount moves the percentages along.
    const changed = await good<Transaction>("PATCH", `/books/${book}/transactions/${t.id}`, {
      amount: -20_000,
    });
    expect(changed.parts.map((p) => p.amount)).toEqual([-6000, -4000, -10_000]);
  });

  it("refuses parts that do not add up, unknown fields and rows of other books", async () => {
    const b = `/books/${book}/transactions`;
    const base = { account_id: giro, date: "2027-03-10", amount: -1000 };
    const parts = [{ category_id: food, mode: "amount", amount: -900 }];
    expect(await ask("POST", b, { ...base, parts })).toMatchObject({
      status: 422,
      body: { error: "split-sum", field: "parts" },
    });
    expect(await ask("POST", b, { ...base, payer: "x" })).toMatchObject({
      status: 422,
      body: { error: "unknown-field" },
    });
    expect(await ask("POST", b, { ...base, date: "2027-02-30" })).toMatchObject({ status: 422 });
    const other = (await good("POST", "/books", { name: "Other", start: "empty" })).id;
    expect(await ask("POST", `/books/${other}/transactions`, base)).toMatchObject({
      status: 422,
      body: { field: "account_id" },
    });
  });

  it("keeps books apart and follows the roles", async () => {
    expect((await ask("GET", `/books/${book}`, undefined, tom)).status).toBe(404);
    await good("POST", `/books/${book}/members`, { person_id: "tom", name: "Tom", role: "viewer" });
    expect((await ask("GET", `/books/${book}`, undefined, tom)).status).toBe(200);
    const t = { account_id: giro, date: "2027-03-10", amount: -100 };
    expect((await ask("POST", `/books/${book}/transactions`, t, tom)).status).toBe(403);
    expect((await ask("DELETE", `/books/${book}?confirm=Home`, undefined, tom)).status).toBe(403);
    expect(
      (await ask("POST", `/books/${book}/transactions`, t, { ...lea, writes: false })).status,
    ).toBe(403);
    // Nobody can take the last owner out.
    const { members } = await good<{ members: { id: string; person_id: string }[] }>(
      "GET",
      `/books/${book}`,
    );
    const me = members.find((m) => m.person_id === "lea")?.id ?? "";
    expect((await ask("DELETE", `/books/${book}/members/${me}`)).status).toBe(409);
  });

  it("moves money between accounts without calling it spending", async () => {
    const t = await add({ amount: -5000, to_account_id: savings });
    expect(t.kind).toBe("transfer");
    const { accounts } = await good<{ accounts: { id: string; balance: number }[] }>(
      "GET",
      `/books/${book}`,
    );
    expect(accounts.find((a) => a.id === savings)?.balance).toBe(5000);
    await good("PATCH", `/books/${book}/transactions/${t.id}`, { amount: -7000 });
    const other = await good<Transaction>("GET", `/books/${book}/transactions/${t.transfer_id}`);
    expect(other.amount).toBe(7000);
    await good("DELETE", `/books/${book}/transactions/${t.id}`);
    expect(await good("GET", `/books/${book}/transactions`)).toMatchObject({ count: 0 });
  });

  it("finds two bookings that are one transfer", async () => {
    const out = await add({ amount: -5000, payee: "To savings" });
    const into = await add({ amount: 5000, account_id: savings, date: "2027-03-11" });
    const { transfers } = await good<{ transfers: { out: Transaction; in: Transaction }[] }>(
      "GET",
      `/books/${book}/suggestions`,
    );
    expect(transfers.map((p) => [p.out.id, p.in.id])).toEqual([[out.id, into.id]]);
    await good("POST", `/books/${book}/transactions/${out.id}/pair`, { other: into.id });
    expect(await good("GET", `/books/${book}/suggestions`)).toMatchObject({ transfers: [] });
  });

  it("takes changes back, unless something came after them", async () => {
    const t = await add({ amount: -1000, payee: "Market" });
    await good("PATCH", `/books/${book}/transactions/${t.id}`, { amount: -2000 });
    const changes = async () =>
      (
        await good<{ changes: { id: string; what: string; undone: boolean }[] }>(
          "GET",
          `/books/${book}/changes`,
        )
      ).changes;
    const [second, first] = await changes();
    expect((await ask("POST", `/books/${book}/changes/${first?.id}/undo`)).status).toBe(409);
    await good("POST", `/books/${book}/changes/${second?.id}/undo`);
    expect(await good("GET", `/books/${book}/transactions/${t.id}`)).toMatchObject({
      amount: -1000,
    });
    await good("POST", `/books/${book}/changes/${first?.id}/undo`);
    expect((await ask("GET", `/books/${book}/transactions/${t.id}`)).status).toBe(404);
  });

  it("brings a removed booking back with its parts", async () => {
    const t = await add({ amount: -1000, parts: [{ category_id: food, mode: "rest" }] });
    await good("DELETE", `/books/${book}/transactions/${t.id}`);
    const { changes } = await good<{ changes: { id: string }[] }>("GET", `/books/${book}/changes`);
    await good("POST", `/books/${book}/changes/${changes[0]?.id}/undo`);
    const back = await good<Transaction>("GET", `/books/${book}/transactions/${t.id}`);
    expect(back.parts).toMatchObject([{ category_id: food, amount: -1000 }]);
  });

  it("works out pots month by month", async () => {
    const pot = await good("POST", `/books/${book}/pots`, {
      ...{ name: "Food", monthly: 30_000, carry: true, start: "2027-02" },
      categories: [{ id: food }],
    });
    await add({
      amount: -10_000,
      date: "2027-02-10",
      parts: [{ category_id: food, mode: "rest" }],
    });
    await add({ amount: -5000, parts: [{ category_id: food, mode: "rest" }] });
    const now = async () =>
      (await good<{ pots: PotState[] }>("GET", `/books/${book}/pots`)).pots[0];
    expect(await now()).toMatchObject({
      brought: 20_000,
      planned: 30_000,
      spent: 5000,
      left: 45_000,
    });
    await good("POST", `/books/${book}/pots/${pot.id}/month`, { month: "2027-03", amount: 40_000 });
    expect(await now()).toMatchObject({ planned: 40_000, left: 55_000 });
    await good("PATCH", `/books/${book}/pots/${pot.id}`, { carry: false });
    expect(await now()).toMatchObject({ brought: 0, left: 35_000 });
  });

  it("says when a goal is reached", async () => {
    await good("POST", `/books/${book}/pots`, {
      ...{ name: "Trip", kind: "goal", monthly: 10_000, goal: 50_000, opening: 10_000 },
    });
    const { pots } = await good<{ pots: PotState[] }>("GET", `/books/${book}/pots`);
    expect(pots[0]).toMatchObject({ left: 20_000, reached: "2027-06" });
  });

  it("knows what is free, and counts a planned payment only until it is booked", async () => {
    await good("POST", `/books/${book}/accounts/${giro}/balance`, {
      balance: 100_000,
      date: "2027-03-01",
    });
    const plan = (body: object) =>
      good("POST", `/books/${book}/plans`, { account_id: giro, unit: "month", ...body });
    await plan({ name: "Salary", amount: 200_000, start: "2027-01-28", category_id: salary });
    const rent = await plan({ name: "Rent", amount: -60_000, start: "2027-01-20" });
    const free = async () => (await good<Overview>("GET", `/books/${book}/overview`)).free;
    expect(await free()).toMatchObject({
      until: "2027-03-27",
      balance: 100_000,
      dues: -60_000,
      amount: 40_000,
    });
    // Booked four days early, under a longer name and a slightly different amount.
    const t = await add({ amount: -61_000, date: "2027-03-15", payee: "RENT Musterbau 03/27" });
    expect(t.plan_id).toBe(rent.id);
    expect(await free()).toMatchObject({ balance: 39_000, dues: 0, amount: 39_000 });
  });

  it("takes a booking for a planned payment by its name, or by an amount that is no round one", async () => {
    const plan = (name: string, amount: number) =>
      good("POST", `/books/${book}/plans`, {
        ...{ account_id: giro, unit: "month", start: "2027-01-10", name, amount },
      });
    await plan("Savings plan", -10_000);
    const films = await plan("Films", -1299);
    expect((await add({ amount: -10_000, payee: "Market" })).plan_id).toBeNull();
    expect((await add({ amount: -1299, payee: "Card payment" })).plan_id).toBe(films.id);
    const { payees } = await good<{ payees: object[] }>("GET", `/books/${book}/payees`);
    expect(payees).toContainEqual(expect.objectContaining({ name: "Market", category_id: null }));
  });

  it("keeps the money of the pots until the next income, over the end of the month too", async () => {
    const date = "2027-03-01";
    await good("POST", `/books/${book}/accounts/${giro}/balance`, { balance: 100_000, date });
    const income = { account_id: giro, category_id: salary, unit: "month" };
    const next = { ...income, name: "Salary", amount: 200_000, start: "2027-04-11" };
    await good("POST", `/books/${book}/plans`, next);
    const pot = { name: "Food", monthly: 30_000, categories: [{ id: food }] };
    await good("POST", `/books/${book}/pots`, pot);
    await add({ amount: -10_000, parts: [{ category_id: food, mode: "rest" }] });
    const { free } = await good<Overview>("GET", `/books/${book}/overview`);
    // What is left for March, and ten of thirty days of April.
    expect(free).toMatchObject({ until: "2027-04-10", balance: 90_000, pots: 20_000 + 10_000 });
    expect(free.amount).toBe(60_000);
  });

  it("looks ahead day by day, with the money for living spread over the month", async () => {
    await good("POST", `/books/${book}/accounts/${giro}/balance`, {
      balance: 100_000,
      date: "2027-03-01",
    });
    const plan = (body: object) =>
      good("POST", `/books/${book}/plans`, { account_id: giro, unit: "month", ...body });
    await plan({ name: "Salary", amount: 200_000, start: "2027-01-28", category_id: salary });
    await plan({ name: "Rent", amount: -60_000, start: "2027-01-02" });
    await plan({ name: "Saving", amount: -10_000, start: "2027-01-29", to_account_id: savings });
    await good("POST", `/books/${book}/pots`, {
      name: "Food",
      monthly: 31_000,
      categories: [{ id: food }],
    });
    const outlook = await good<Outlook>("GET", `/books/${book}/outlook?from=2027-02&months=4`);
    expect(outlook.months.map((m) => m.when)).toEqual(["past", "now", "future", "future"]);
    const [, march, april, may] = outlook.months;
    // Rent of March is overdue by more than ten days and no longer expected.
    expect(march?.end).toBe(100_000 + 200_000 - 10_000 - 31_000);
    expect(april).toMatchObject({
      income: { planned: 200_000 },
      expense: { planned: -60_000, living: -31_000 },
      moved: -10_000,
    });
    expect((april?.end ?? 0) - (march?.end ?? 0)).toBe(99_000);
    expect(april?.low_day).toBe("2027-04-27");
    for (const m of outlook.months) expect(m.days.at(-1)).toBe(m.end);
    expect((may?.end ?? 0) - (april?.end ?? 0)).toBe(99_000);
    // Beginning later shows the same balances.
    const later = await good<Outlook>("GET", `/books/${book}/outlook?from=2027-04&months=2`);
    expect(later.months.map((m) => m.end)).toEqual([april?.end, may?.end]);
  });

  it("counts with a new price from its day on", async () => {
    const plan = await good("POST", `/books/${book}/plans`, {
      ...{ account_id: giro, unit: "month", name: "Internet", amount: -4000, start: "2027-01-20" },
      prices: [{ from: "2027-05-01", amount: -4500 }],
    });
    const outlook = await good<Outlook>("GET", `/books/${book}/outlook?from=2027-04&months=2`);
    expect(outlook.months.map((m) => m.dues[0]?.amount)).toEqual([-4000, -4500]);
    const { plans } = await good<{ plans: object[] }>("GET", `/books/${book}`);
    expect(plans[0]).toMatchObject({
      ...{ now: -4000, per_month: -4000, next_price: { from: "2027-05-01", amount: -4500 } },
    });
    const change = (body: object) => ask("PATCH", `/books/${book}/plans/${plan.id}`, body);
    expect(await change({ prices: [{ from: "2027-01-20", amount: -1 }] })).toMatchObject({
      ...{ status: 422, body: { error: "price-before-start" } },
    });
    expect((await change({ prices: [{ from: "2027-06-01", amount: 4500 }] })).status).toBe(422);
    expect((await change({ last_amount: -100 })).status).toBe(422);
  });

  it("pays off a loan: a booked instalment lowers it, and interest is added in one step", async () => {
    const b = `/books/${book}`;
    const loan = (
      await good("POST", `${b}/accounts`, { name: "Car loan", kind: "loan", interest: 6000 })
    ).id;
    const read = () => good<Loan | null>("GET", `${b}/accounts/${loan}/loan`);
    expect(await read()).toBeNull();
    await good("POST", `${b}/accounts/${loan}/balance`, { balance: -100_000, date: "2027-02-10" });
    const plan = await good("POST", `${b}/plans`, {
      ...{ account_id: giro, to_account_id: loan, name: "Car bank", amount: -30_000 },
      ...{ unit: "month", start: "2027-03-10" },
    });
    // Not booked yet: due since five days.
    expect((await read())?.rows.map((r) => r.date)).toEqual([
      ...["2027-03-10", "2027-04-10", "2027-05-10", "2027-06-10"],
    ]);
    const paid = await add({ amount: -30_000, payee: "CAR BANK 0815" });
    expect(paid).toMatchObject({ kind: "transfer", plan_id: plan.id });
    expect(await read()).toMatchObject({
      ...{ debt: 70_500, missing: { amount: 500, day: "2027-03-10", balance: -70_500 } },
      ...{ paid_off: "2027-06-10", open: 0 },
    });
    await good("POST", `${b}/accounts/${loan}/balance`, { balance: -70_500, date: "2027-03-10" });
    const after = await read();
    expect(after).toMatchObject({ debt: 70_500, missing: null, paid_off: "2027-06-10" });
    // The next months take what the loan still needs, and nothing afterwards.
    const outlook = await good<Outlook>("GET", `${b}/outlook?from=2027-04&months=4`);
    expect(outlook.months.map((m) => m.dues[0]?.amount)).toEqual([
      ...[-30_000, -30_000, -(after?.rows[2]?.amount ?? 0), undefined],
    ]);
    const { plans } = await good<{ plans: object[] }>("GET", b);
    expect(plans[0]).toMatchObject({ remaining: 3, last: "2027-06-10" });
  });

  it("says what stays open when the instalments of a loan end", async () => {
    const b = `/books/${book}`;
    const loan = (await good("POST", `${b}/accounts`, { name: "L", kind: "loan", interest: 0 })).id;
    await good("POST", `${b}/accounts/${loan}/balance`, { balance: -100_000, date: "2027-03-01" });
    const plan = await good("POST", `${b}/plans`, {
      ...{ account_id: giro, to_account_id: loan, name: "L", amount: -10_000, unit: "month" },
      ...{ start: "2027-04-01", end: "2027-06-01" },
    });
    const read = () => good<Loan>("GET", `${b}/accounts/${loan}/loan`);
    expect(await read()).toMatchObject({ open: 70_000, paid_off: null });
    await good("PATCH", `${b}/plans/${plan.id}`, { last_amount: -80_000 });
    expect(await read()).toMatchObject({ open: 0, paid_off: "2027-06-01" });
  });

  it("lays a way over the outlook and names the best one", async () => {
    const way = await good("POST", `/books/${book}/ways`, {
      ...{ name: "Bike or train?", start: "2027-04", months: 12 },
      options: [
        { name: "Train", lines: [{ label: "Pass", amount: -5000, when: "month" }] },
        {
          name: "Bike",
          lines: [
            { label: "Buy", amount: -50_000, when: "once" },
            { label: "Worth", amount: 20_000, when: "end" },
          ],
        },
      ],
    });
    const { ways } = await good<{ ways: { result: object }[] }>("GET", `/books/${book}/ways`);
    expect(ways[0]?.result).toMatchObject({ best: 1, next: 0, margin: 30_000, turn: 11 });
    const end = async (more: string) =>
      (await good<Outlook>("GET", `/books/${book}/outlook?from=2027-03&months=3${more}`)).months.at(
        -1,
      )?.end ?? 0;
    expect((await end(`&way=${way.id}&option=0`)) - (await end(""))).toBe(-10_000);
  });

  it("finds payments that come back every month", async () => {
    for (const month of ["12", "01", "02", "03"])
      await add({
        ...{ amount: -1299, payee: `Films ${month}/27` },
        date: `${month === "12" ? 2026 : 2027}-${month}-05`,
      });
    const { plans } = await good<{ plans: object[] }>("GET", `/books/${book}/suggestions`);
    expect(plans).toMatchObject([{ amount: -1299, unit: "month", every: 1, seen: 4 }]);
  });

  describe("money that comes back", () => {
    const b = () => `/books/${book}`;
    const overview = () => good<Overview>("GET", `${b()}/overview`);
    const spent = async () =>
      (await good<Outlook>("GET", `${b()}/outlook?from=2027-03&months=1`)).months[0];

    it("counts only the own share in the end, in several steps", async () => {
      const paid = await add({
        ...{ payee: "Concert tickets", amount: -9000, owed: 6000, owed_by: "Robin" },
        parts: [{ category_id: food, mode: "rest" }],
      });
      expect((await overview()).refunds).toMatchObject([{ from: "Robin", left: 6000 }]);
      const first = await add({ payee: "Robin K.", amount: 2500, date: "2027-03-12" });
      expect((await overview()).todo.refunds).toBe(1);
      const { refunds } = await good<{ refunds: { booking: { id: string } }[] }>(
        ...(["GET", `${b()}/suggestions`] as const),
      );
      expect(refunds.map((r) => r.booking.id)).toEqual([first.id]);
      const path = `${b()}/transactions/${paid.id}`;
      const joined = await good<Transaction>("POST", `${path}/refunds`, { booking: first.id });
      expect(joined.refunds).toMatchObject([{ id: first.id, amount: 2500 }]);
      expect((await overview()).refunds).toMatchObject([{ left: 3500 }]);
      const month = await spent();
      expect([month?.expense.booked, month?.income.booked]).toEqual([-6500, 0]);

      // Nothing more comes: what is there is all.
      await good("PATCH", path, { owed: 2500 });
      expect((await overview()).refunds).toEqual([]);

      await good("DELETE", `${b()}/transactions/${first.id}/refund`);
      expect((await good<Transaction>("GET", path)).refunds).toEqual([]);
      expect((await spent())?.income.booked).toBe(2500);
    });

    it("goes back into the same shares, and stays when the payment goes", async () => {
      const paid = await add({
        ...{ payee: "Shop", amount: -10000, owed: 10000 },
        parts: [
          { category_id: drinks, mode: "percent", share: 3000 },
          { category_id: food, mode: "rest" },
        ],
      });
      const back = await add({ payee: "Shop", amount: 5000 });
      await good("POST", `${b()}/transactions/${paid.id}/refunds`, { booking: back.id });
      const path = `${b()}/transactions/${back.id}`;
      expect((await good<Transaction>("GET", path)).parts.map((p) => p.amount)).toEqual([
        1500, 3500,
      ]);
      await good("DELETE", `${b()}/transactions/${paid.id}`);
      expect((await good<Transaction>("GET", path)).refunds_id).toBeNull();
    });

    it("refuses what cannot be", async () => {
      const wrong = { account_id: giro, date: "2027-03-10", payee: "x" };
      for (const body of [
        { ...wrong, amount: -100, owed: 200 },
        { ...wrong, amount: 100, owed: 50 },
      ])
        expect((await ask("POST", `${b()}/transactions`, body)).status).toBe(422);
      const plain = await add({ payee: "x", amount: -100 });
      const back = await add({ payee: "y", amount: 100 });
      expect(
        (await ask("POST", `${b()}/transactions/${plain.id}/refunds`, { booking: back.id })).status,
      ).toBe(422);
    });
  });

  it("removes several bookings in one step that can be undone", async () => {
    const b = `/books/${book}`;
    const one = await add({ payee: "One", amount: -100 });
    const two = await add({ amount: -500, to_account_id: savings });
    await add({ payee: "Three", amount: -300 });
    const items = [{ id: one.id }, { id: two.id }, { id: two.transfer_id }];
    await good("POST", `${b}/transactions/remove`, { items });
    const count = async () => (await good<{ count: number }>("GET", `${b}/transactions`)).count;
    expect(await count()).toBe(1);
    const { changes } = await good<{ changes: { id: string }[] }>("GET", `${b}/changes`);
    await good("POST", `${b}/changes/${changes[0]?.id}/undo`);
    expect(await count()).toBe(4);
  });

  describe("rules", () => {
    const b = () => `/books/${book}`;
    const rule = (body: object) => good("POST", `${b()}/rules`, body);
    const only = (category_id: string) => [{ category_id, mode: "rest" }];

    it("sorts new bookings by the first rule that fits, also into parts", async () => {
      const kiosk = await rule({
        words: "Kiosk, Büdchen",
        parts: [
          { category_id: drinks, mode: "percent", share: 3000 },
          { category_id: null, mode: "amount", amount: 100, note: "Deposit" },
          { category_id: food, mode: "rest" },
        ],
      });
      await rule({ words: "kiosk", parts: only(drinks) });
      const one = await add({ payee: "KIOSK am Eck 0815", amount: -1000 });
      expect(one.rule_id).toBe(kiosk.id);
      expect(one.parts.map((p) => [p.category_id, p.amount])).toEqual([
        [drinks, -300],
        [null, -100],
        [food, -600],
      ]);
      expect((await add({ payee: "budchen", amount: -1000 })).parts).toHaveLength(3);
      // Less than the fixed part: the next rule decides.
      expect((await add({ payee: "Kiosk", amount: -50 })).parts).toMatchObject([
        { category_id: drinks, amount: -50 },
      ]);
      // A word begins where a word of the name begins.
      expect((await add({ payee: "Superkiosk", amount: -500 })).parts).toEqual([]);
      const chosen = await add({ payee: "Kiosk", amount: -500, parts: only(food) });
      expect([chosen.rule_id, chosen.parts.length]).toEqual([null, 1]);
    });

    it("keeps to account, direction and amount, and forgets the rule when somebody chooses", async () => {
      const r = await rule({
        ...{ words: "Market", account_id: giro, direction: "out", least: 500, most: 2000 },
        parts: only(food),
      });
      expect((await add({ payee: "Market", amount: 1000 })).parts).toEqual([]);
      expect((await add({ payee: "Market", amount: -2001 })).parts).toEqual([]);
      expect((await add({ payee: "Market", amount: -1000, account_id: savings })).parts).toEqual(
        [],
      );
      const fits = await add({ payee: "Market", amount: -2000 });
      expect(fits.rule_id).toBe(r.id);
      const path = `${b()}/transactions/${fits.id}`;
      expect((await good<Transaction>("PATCH", path, { note: "x" })).rule_id).toBe(r.id);
      expect((await good<Transaction>("PATCH", path, { parts: only(drinks) })).rule_id).toBeNull();
    });

    it("shows what it fits, sorts what is open, and can be undone", async () => {
      await add({ payee: "Bakery", amount: -300, parts: only(drinks) });
      const open = await add({ payee: "Bakery", amount: -400, date: "2027-03-11" });
      const r = await rule({ words: "bakery", parts: only(food) });
      expect(
        await good("POST", `${b()}/rules/preview`, { words: "bakery", id: r.id }),
      ).toMatchObject({
        fits: 2,
        open: 1,
        examples: [{ amount: -400 }, { amount: -300 }],
      });
      expect(await good("POST", `${b()}/rules/apply`, { rule: r.id })).toEqual({ changed: 1 });
      const path = `${b()}/transactions/${open.id}`;
      expect((await good<Transaction>("GET", path)).parts).toMatchObject([{ category_id: food }]);
      const { changes } = await good<{ changes: { id: string }[] }>("GET", `${b()}/changes`);
      await good("POST", `${b()}/changes/${changes[0]?.id}/undo`);
      expect((await good<Transaction>("GET", path)).parts).toEqual([]);
    });

    it("refuses parts that cannot add up, keeps the order, and follows merged categories", async () => {
      for (const parts of [
        [],
        [{ category_id: food, mode: "percent", share: 5000 }],
        [{ category_id: food, mode: "amount", amount: 100 }],
        [{ category_id: null, mode: "rest" }],
      ])
        expect((await ask("POST", `${b()}/rules`, { words: "x", parts })).status).toBe(422);
      expect((await ask("POST", `${b()}/rules`, { words: " , ", parts: only(food) })).status).toBe(
        422,
      );
      const one = await rule({ words: "one", parts: only(food) });
      const two = await rule({ words: "two", parts: only(drinks) });
      const words = async () =>
        (await good<{ rules: { words: string }[] }>("GET", b())).rules.map((r) => r.words);
      expect(await words()).toEqual(["one", "two"]);
      await good("POST", `${b()}/rules/order`, { rules: [{ id: two.id }, { id: one.id }] });
      expect(await words()).toEqual(["two", "one"]);
      expect((await ask("DELETE", `${b()}/categories/${food}`)).status).toBe(409);
      await good("POST", `${b()}/categories/${food}/merge`, { into: drinks });
      expect((await add({ payee: "One", amount: -100 })).parts).toMatchObject([
        { category_id: drinks },
      ]);
    });
  });

  it("does not remove what is in use, and merges categories", async () => {
    const t = await add({ amount: -1000, parts: [{ category_id: food, mode: "rest" }] });
    expect((await ask("DELETE", `/books/${book}/categories/${food}`)).status).toBe(409);
    expect((await ask("DELETE", `/books/${book}/accounts/${giro}`)).status).toBe(409);
    await good("POST", `/books/${book}/categories/${food}/merge`, { into: drinks });
    const now = await good<Transaction>("GET", `/books/${book}/transactions/${t.id}`);
    expect(now.parts[0]?.category_id).toBe(drinks);
  });

  it("adds up what each account held, month by month, without what lies ahead", async () => {
    for (const [account_id, date, amount] of [
      [giro, "2027-01-31", 1000],
      [giro, "2027-03-15", -300],
      [giro, "2027-03-16", 7],
      [savings, "2027-02-01", 50],
    ] as const)
      await add({ account_id, date, amount });
    const wealth = async (months: number) =>
      (
        await good<{ months: { month: string; accounts: Record<string, number> }[] }>(
          "GET",
          `/books/${book}/wealth?months=${months}`,
        )
      ).months.map((m) => [m.month, m.accounts[giro], m.accounts[savings]]);
    const all = [
      ["2027-01", 1000, 0],
      ["2027-02", 1000, 50],
      ["2027-03", 700, 50],
    ];
    expect(await wealth(24)).toEqual(all);
    // What came before the first month shown still counts.
    expect(await wealth(1)).toEqual(all.slice(-1));
  });

  it("learns the category of a name from its newest booking, and nothing from splits", async () => {
    const one = (category_id: string) => [{ category_id, mode: "rest" }];
    await add({ date: "2027-03-01", amount: -500, payee: "Corner", parts: one(drinks) });
    await add({ date: "2027-03-02", amount: -500, payee: "Corner", parts: one(food) });
    await add({
      ...{ date: "2027-03-03", amount: -500, payee: "Corner" },
      parts: [{ category_id: drinks, mode: "amount", amount: -100 }, ...one(food)],
    });
    await add({
      ...{ date: "2027-03-04", amount: -500, payee: "Stall" },
      parts: [
        { category_id: drinks, mode: "amount", amount: -100 },
        { category_id: null, mode: "rest" },
      ],
    });
    const { payees } = await good<{ payees: { name: string; category_id: string | null }[] }>(
      "GET",
      `/books/${book}/payees`,
    );
    expect(payees.map((p) => [p.name, p.category_id])).toEqual([
      ["Stall", null],
      ["Corner", food],
    ]);
  });

  it("removes a book only by its name, and exports it before", async () => {
    await add({ amount: -1000 });
    const file = await good<{ transactions: object[] }>("GET", `/books/${book}/export`);
    expect(file.transactions).toHaveLength(1);
    expect((await ask("DELETE", `/books/${book}`)).status).toBe(422);
    await good("DELETE", `/books/${book}?confirm=Home`);
    expect((await ask("GET", `/books/${book}`)).status).toBe(404);
  });

  it("fills a made-up household whose figures fit together", async () => {
    for (const language of ["en", "de"] as const) {
      const made = await ask(
        "POST",
        "/books",
        { name: "Example", start: "example" },
        { ...lea, language },
      );
      const id = (made.body as { id: string }).id;
      const { accounts } = await good<{ accounts: { everyday: boolean; balance: number }[] }>(
        "GET",
        `/books/${id}`,
      );
      const outlook = await good<Outlook>("GET", `/books/${id}/outlook?from=2026-09&months=12`);
      expect(outlook.living).toBe("pots");
      expect(outlook.balance).toBe(accounts.reduce((s, a) => s + (a.everyday ? a.balance : 0), 0));
      expect(outlook.months).toHaveLength(12);
      const { transactions } = await good<{ transactions: Transaction[] }>(
        "GET",
        `/books/${id}/transactions?limit=1000`,
      );
      for (const t of transactions)
        if (t.parts.length) expect(t.parts.reduce((s, p) => s + p.amount, 0)).toBe(t.amount);
      expect(transactions.some((t) => t.parts.length > 1)).toBe(true);
    }
  });
});
