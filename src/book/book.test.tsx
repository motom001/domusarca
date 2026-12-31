import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createTexts, type Router } from "@basis-app/workbench";
import { createLog } from "@basis-app/workbench/server";
import { createHouseholdApi, routes } from "../../server/household/api.ts";
import { HouseholdDb } from "../../server/household/db.ts";
import type { Category, MoneyAccount, Plan, Transaction } from "../../shared/model.ts";
import { TEXTS } from "../../shared/texts.ts";
import { ask } from "./client.ts";
import { BookPage } from "./Page.tsx";

/** The page on the real API with the made-up household, only without a server between them. */
describe("the household book", () => {
  let book: string;

  beforeEach(async () => {
    const api = createHouseholdApi({
      db: new HouseholdDb(),
      routes,
      logger: createLog({ modules: ["household"], out: () => {} }).module("household"),
      describe: () => ({}),
      people: async () => [{ id: "lea", name: "Lea" }],
      today: () => "2027-03-15",
    });
    vi.stubGlobal("fetch", (path: string, init?: RequestInit) =>
      api(new Request(`http://app.invalid${path}`, init), {
        ...{ person: "lea", name: "Lea", writes: true, language: "en" },
      }),
    );
    vi.stubGlobal("matchMedia", () => ({
      ...{ matches: false, addEventListener: () => {}, removeEventListener: () => {} },
    }));
    const { data } = await ask<{ id: string }>("POST", "/books", { name: "Ex", start: "example" });
    book = data.id;
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const onPhone = () =>
    vi.stubGlobal("matchMedia", () => ({
      ...{ matches: true, addEventListener: () => {}, removeEventListener: () => {} },
    }));
  const go = vi.fn();
  const open = (pathname: string, search = "") => {
    const router: Router = {
      ...{ base: "/", go, start: () => () => {} },
      useLocation: () => ({ pathname, search }),
    };
    render(
      <BookPage
        router={router}
        texts={createTexts("en", TEXTS)}
        pathname={pathname}
        person="lea"
      />,
    );
  };
  const added80 = async () => {
    const { data } = await ask<{ transactions: Transaction[] }>(
      "GET",
      `/books/${book}/transactions?q=80.00`,
    );
    return data.transactions[0];
  };

  it("says what is still available and how that is worked out", async () => {
    open("/book");
    expect(await screen.findByText("Still available until March 24")).toBeTruthy();
    expect(screen.getByText("Set aside in pots until then")).toBeTruthy();
  });

  it("leads to a new booking and names only the next payments", async () => {
    open("/book");
    const add = await screen.findByRole("link", { name: "+ Booking" });
    expect(add.getAttribute("href")).toBe("/book/bookings/new");
    expect(await screen.findByRole("link", { name: /more payments?$/ })).toBeTruthy();
    expect(await screen.findByRole("link", { name: "Food and household" })).toBeTruthy();
  });

  it.each([
    ["pots", "Put in this month"],
    ["plans", "Remains for everything else"],
    ["wealth", "Without what goes up and down"],
  ])("shows the sums above the list on a phone: %s", async (view, sum) => {
    onPhone();
    open(`/book/${view}`);
    // Once in the list and once on the page beside it, which the styles hide on a phone.
    expect(await screen.findAllByText(sum)).toHaveLength(2);
  });

  it("connects every tab of a new booking with its fields", async () => {
    open("/book/bookings/new");
    const tab = await screen.findByRole("tab", { name: "Expense" });
    const panel = document.getElementById(tab.getAttribute("aria-controls") ?? "");
    expect(panel && within(panel).getByLabelText("Amount")).toBeTruthy();
  });

  it("shows a purchase through a payment service once, and parts it", async () => {
    open("/book/bookings", "?q=Fundus");
    expect(await screen.findAllByText(/PayPal, charged to Current account/)).toHaveLength(1);
    const { data } = await ask<{ transactions: Transaction[] }>(
      "GET",
      `/books/${book}/transactions?q=Fundus`,
    );
    cleanup();
    open(`/book/bookings/${data.transactions[0]?.id}`);
    fireEvent.click(await screen.findByRole("button", { name: "Part them" }));
    await screen.findByText("Purchase and debit parted");
    cleanup();
    open("/book/bookings/review");
    const card = await screen.findByRole("region", { name: "Purchase and debit" });
    fireEvent.click(await within(card).findByRole("button", { name: "Join" }));
    expect(await screen.findByText("Purchase and debit joined")).toBeTruthy();
  });

  it("sorts several bookings at once", async () => {
    open("/book/bookings", "?q=Bistro");
    fireEvent.click(await screen.findByRole("button", { name: "Select several" }));
    const bar = within(screen.getByRole("region", { name: "Selected bookings" }));
    fireEvent.click(screen.getAllByRole("checkbox")[0] as HTMLElement);
    expect(bar.getByText(/^1 selected/)).toBeTruthy();
    fireEvent.click(bar.getByRole("button", { name: /^All/ }));
    fireEvent.click(bar.getByRole("button", { name: /^Remove \d+/ }));
    expect(await screen.findByText("Bookings removed")).toBeTruthy();
  });

  it("notes what comes back from a payment", async () => {
    open("/book/bookings/new");
    fireEvent.change(await screen.findByLabelText("Amount"), { target: { value: "90" } });
    fireEvent.change(screen.getByLabelText("Paid to"), { target: { value: "Tickets" } });
    fireEvent.click(screen.getByLabelText(/I get some of it back/));
    fireEvent.change(screen.getByLabelText("How much comes back"), { target: { value: "60" } });
    fireEvent.change(screen.getByLabelText("From whom"), { target: { value: "Robin" } });
    fireEvent.click(screen.getByRole("button", { name: "Enter booking" }));
    await screen.findByText("Booking added");
    cleanup();
    open("/book");
    const card = await screen.findByRole("region", { name: "Still to come back" });
    expect(within(card).getByText(/Tickets/)).toBeTruthy();
  });

  it("enters a booking on a phone with an amount and one tap", async () => {
    onPhone();
    open("/book/bookings/new");
    fireEvent.change(await screen.findByLabelText("Amount"), { target: { value: "12,50" } });
    const often = await screen.findByRole("group", { name: "Used often" });
    fireEvent.click(within(often).getByRole("button", { name: "Market on the corner" }));
    expect(screen.queryByLabelText("Note")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /, today\. More$/ }));
    expect(screen.getByLabelText("Note")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Enter booking" }));
    await screen.findByText("Booking added");
    const { data } = await ask<{ transactions: Transaction[] }>(
      "GET",
      `/books/${book}/transactions?q=12.50`,
    );
    expect(data.transactions[0]).toMatchObject({ payee: "Market on the corner", amount: -1250 });
    expect(data.transactions[0]?.parts[0]?.category_id).toBeTruthy();
  });

  it("makes a rule from a booking and shows what it fits", async () => {
    const { data } = await ask<{ transactions: Transaction[] }>(
      "GET",
      `/books/${book}/transactions?only=split`,
    );
    open(`/book/bookings/${data.transactions[0]?.id}`);
    const link = await screen.findByRole("link", { name: "Make a rule from it" });
    const [path, search] = (link.getAttribute("href") ?? "").split("?");
    cleanup();
    open(path as string, `?${search}`);
    const name = await screen.findByLabelText(/Name or note contains/);
    expect((name as HTMLInputElement).value).not.toBe("");
    expect(await screen.findByText(/bookings fit\./)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Rule/ }));
    expect(await screen.findByText("Rule added")).toBeTruthy();
  });

  it("shows a split booking once and opens its parts", async () => {
    open("/book/bookings", "?only=split");
    const show = (await screen.findAllByRole("button", { name: "Show parts" }))[0] as HTMLElement;
    fireEvent.click(show);
    const parts = document.getElementById(show.getAttribute("aria-controls") ?? "") as HTMLElement;
    expect(within(parts).getAllByRole("listitem")).toHaveLength(3);
    expect(within(parts).getByText("Groceries")).toBeTruthy();
  });

  it("splits a new booking in percent and gives the rest", async () => {
    open("/book/bookings/new");
    fireEvent.change(await screen.findByLabelText("Amount"), { target: { value: "80" } });
    fireEvent.click(screen.getByRole("button", { name: "Split into parts" }));
    fireEvent.change(screen.getByLabelText("Part 1: Percent"), { target: { value: "25" } });
    expect(screen.getByText("Everything is assigned.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Enter booking" }));
    expect(await screen.findByText("Booking added")).toBeTruthy();
    const added = await added80();
    expect(added).toMatchObject({ amount: -8000, state: "entered" });
    expect(added?.parts.map((p) => p.amount)).toEqual([-2000, -6000]);
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await vi.waitFor(async () => expect(await added80()).toBeUndefined());
  });

  it("does not let parts through that do not add up", async () => {
    open("/book/bookings/new");
    fireEvent.change(await screen.findByLabelText("Amount"), { target: { value: "80" } });
    fireEvent.click(screen.getByRole("button", { name: "Split into parts" }));
    fireEvent.change(screen.getByLabelText("Part 2: Euros, percent or rest"), {
      target: { value: "amount" },
    });
    expect(screen.getByText("€80.00 still open")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Enter booking" }));
    expect(await added80()).toBeUndefined();
  });

  it("shows a file of the bank first, then reads it in and joins what was typed in", async () => {
    const { data } = await ask<{ id: string }>("POST", `/books/${book}/accounts`, {
      ...{ name: "Second account", kind: "giro" },
    });
    await ask("POST", `/books/${book}/transactions`, {
      ...{ account_id: data.id, date: "2027-03-09", amount: -1234, payee: "Bakery" },
    });
    open("/book/import");
    const input = await screen.findByLabelText("Choose a file");
    const rows =
      "Datum;Name;Betrag;Saldo\n10.03.2027;BAKERY 12;-12,34;87,66\n11.03.2027;Kiosk;-7,66;80,00";
    fireEvent.change(input, { target: { files: [new File([rows], "march.csv")] } });
    fireEvent.change(await screen.findByLabelText("Into which account?"), {
      target: { value: data.id },
    });
    expect(await screen.findByText("Typed in: Bakery, March 9")).toBeTruthy();
    expect(screen.getByText("1 new booking")).toBeTruthy();
    const read = async () =>
      (
        await ask<{ transactions: Transaction[] }>(
          "GET",
          `/books/${book}/transactions?account=${data.id}`,
        )
      ).data.transactions;
    expect(await read()).toHaveLength(1);

    // The bank never booked anything here, so the money from before is proposed as the opening balance.
    const opening = screen.getByLabelText(/^Enter the difference as the opening balance/u);
    expect((opening as HTMLInputElement).checked).toBe(true);
    const go = screen.getByRole("button", { name: "Read in 2 bookings" }) as HTMLButtonElement;
    await vi.waitFor(() => expect(go.disabled).toBe(false));
    fireEvent.click(go);
    expect(await screen.findByText("1 booking added. 1 joined.")).toBeTruthy();
    const after = await read();
    expect(after.map((x) => [x.payee, x.amount, x.kind, x.state])).toEqual([
      ["Kiosk", -766, "normal", "booked"],
      ...[["Bakery", -1234, "normal", "booked"]],
      ...[["", 10_000, "opening", "booked"]],
    ]);
  });

  it("helps to begin in an empty book and draws its outlook", async () => {
    await ask("DELETE", `/books/${book}?confirm=Ex`);
    await ask("POST", "/books", { name: "Own", start: "categories" });
    open("/book");
    expect(await screen.findByText("Enter what is on your accounts")).toBeTruthy();
    cleanup();
    open("/book/outlook");
    await screen.findByText("Lowest day");
    expect(document.body.innerHTML).not.toContain("NaN");
  });

  it("plans a payment and counts it in every month", async () => {
    open("/book/plans/new");
    fireEvent.change(await screen.findByLabelText(/^Name/u), { target: { value: "Club" } });
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "30" } });
    fireEvent.change(screen.getByLabelText("How often"), { target: { value: "month:3" } });
    fireEvent.click(screen.getByRole("button", { name: /planned payment$/iu }));
    expect(await screen.findByText("Payment planned")).toBeTruthy();
    const { data } = await ask<{ plans: Plan[] }>("GET", `/books/${book}`);
    expect(data.plans.find((p) => p.name === "Club")).toMatchObject({
      ...{ amount: -3000, unit: "month", every: 3, per_month: -1000, kind: "fixed" },
    });
  });

  it("shows the coming months and what is behind one of them", async () => {
    open("/book/outlook/2027-05");
    const month = await screen.findByRole("region", { name: "May 2027" });
    expect(within(month).getByText("At the end of the month")).toBeTruthy();
    expect(within(month).queryByText("Show the bookings of the month")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Everyday" }));
    expect(screen.getByRole("rowheader", { name: "Groceries" })).toBeTruthy();
  });

  it("answers a comparison anew while typing", async () => {
    open("/book/ways/new");
    fireEvent.change(await screen.findByLabelText("Months to compare"), {
      target: { value: "10" },
    });
    const [first, second] = screen.getAllByLabelText("Cost 1: Amount");
    fireEvent.change(first as HTMLElement, { target: { value: "20" } });
    fireEvent.change(second as HTMLElement, { target: { value: "50" } });
    expect(screen.getByText("“Way 1” costs €300 less than “Way 2”.")).toBeTruthy();
  });

  it("puts the balance of an account right", async () => {
    const { data } = await ask<{ accounts: MoneyAccount[] }>("GET", `/books/${book}`);
    const cash = data.accounts.find((a) => a.kind === "cash") as MoneyAccount;
    open(`/book/wealth/${cash.id}`);
    fireEvent.change(await screen.findByLabelText("Really there"), { target: { value: "12.5" } });
    fireEvent.click(screen.getByRole("button", { name: "Put right" }));
    await vi.waitFor(async () => {
      const after = await ask<{ accounts: MoneyAccount[] }>("GET", `/books/${book}`);
      expect(after.data.accounts.find((a) => a.id === cash.id)?.balance).toBe(1250);
    });
  });

  it("puts a category below another one and unfolds it in the outlook", async () => {
    const { data } = await ask<{ categories: Category[] }>("GET", `/books/${book}`);
    const car = data.categories.find((c) => c.name === "Car") as Category;
    open("/book/settings/category-new", `?in=${car.id}`);
    fireEvent.change(await screen.findByLabelText("Name"), { target: { value: "Parking" } });
    expect((screen.getByLabelText("Stands in") as HTMLSelectElement).value).toBe(car.id);
    fireEvent.click(screen.getByRole("button", { name: /category$/iu }));
    await vi.waitFor(async () => {
      const after = await ask<{ categories: Category[] }>("GET", `/books/${book}`);
      expect(after.data.categories.find((c) => c.name === "Parking")?.parent_id).toBe(car.id);
    });
    cleanup();
    open("/book/outlook");
    fireEvent.click(await screen.findByRole("button", { name: "On the move" }));
    expect(screen.queryByRole("rowheader", { name: "Petrol" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Car" }));
    expect(screen.getByRole("rowheader", { name: "Petrol" })).toBeTruthy();
    expect(screen.getByRole("rowheader", { name: "Directly in Car" })).toBeTruthy();
  });

  it("compares the running year with the same days of the year before", async () => {
    open("/book/reports");
    expect(
      await screen.findByText(
        "This year is still running, so the year before counts only up to March 15, 2026.",
      ),
    ).toBeTruthy();
    expect(
      screen.getByText("The book begins on February 1, 2026, so 2026 is not complete."),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Home and contracts" }));
    const rent = screen.getByRole("rowheader", { name: "Rent" }).closest("tr") as HTMLElement;
    expect(
      within(rent)
        .getAllByRole("cell")
        .map((c) => c.textContent),
    ).toEqual([...["€4,020", "€2,680", "+€1,340", "–"]]);
    const link = within(rent).getByRole("link", { name: "€2,680" }) as HTMLAnchorElement;
    expect(link.getAttribute("href")).toMatch(/from=2026-01-01&to=2026-03-15$/u);
  });

  it("shows how a loan is paid off and adds its interest", async () => {
    const { data } = await ask<{ accounts: MoneyAccount[] }>("GET", `/books/${book}`);
    const loan = data.accounts.find((a) => a.kind === "loan") as MoneyAccount;
    open(`/book/wealth/${loan.id}`);
    fireEvent.click(await screen.findByRole("button", { name: "2028" }));
    expect(screen.getByRole("rowheader", { name: "June 16" })).toBeTruthy();
    expect(screen.queryByText("Open after the last instalment")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add the interest" }));
    await vi.waitFor(() =>
      expect(screen.queryByRole("button", { name: "Add the interest" })).toBeNull(),
    );
  });

  it("plans the instalment of a loan with a new amount and a final one", async () => {
    const { data } = await ask<{ id: string }>("POST", `/books/${book}/accounts`, {
      ...{ name: "House", kind: "loan", interest: 3000 },
    });
    open("/book/plans/new", `?to=${data.id}`);
    fireEvent.change(await screen.findByLabelText(/^Name/u), { target: { value: "House bank" } });
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "500" } });
    fireEvent.change(screen.getByLabelText(/^Last on/u), { target: { value: "2030-03-15" } });
    fireEvent.change(screen.getByLabelText(/^Last amount/u), { target: { value: "2000" } });
    fireEvent.click(screen.getByRole("button", { name: "+ New amount from a day on" }));
    fireEvent.change(screen.getByLabelText("From", { selector: "input" }), {
      target: { value: "2028-01-01" },
    });
    fireEvent.change(screen.getByLabelText("New amount"), { target: { value: "600" } });
    fireEvent.click(screen.getByRole("button", { name: /planned payment$/iu }));
    expect(await screen.findByText("Payment planned")).toBeTruthy();
    const after = await ask<{ plans: Plan[] }>("GET", `/books/${book}`);
    expect(after.data.plans.find((p) => p.name === "House bank")).toMatchObject({
      ...{ to_account_id: data.id, amount: -50_000, last_amount: -200_000 },
      prices: [{ from: "2028-01-01", amount: -60_000 }],
    });
  });

  it("takes a change back from the history", async () => {
    open("/book/settings/category-new");
    fireEvent.change(await screen.findByLabelText("Name"), { target: { value: "Garden" } });
    fireEvent.click(screen.getByRole("button", { name: /category$/iu }));
    await vi.waitFor(() => expect(go).toHaveBeenCalledWith("/book/settings/categories"));
    cleanup();
    open("/book/settings/history");
    const history = await screen.findByRole("region", { name: "What was changed" });
    fireEvent.click(within(history).getByRole("button", { name: "Undo" }));
    expect(await within(history).findByText("taken back")).toBeTruthy();
  });

  it.each(["pots", "reports", "plans", "ways", "wealth", "settings", "outlook"])(
    "opens %s with every text in place",
    async (view) => {
      open(`/book/${view}`);
      await screen.findAllByRole("heading", { level: 1 });
      await vi.waitFor(() => expect(screen.queryByText("Loading …")).toBeNull());
      expect(document.body.textContent).not.toMatch(/book\.[a-z]/u);
    },
  );
});
