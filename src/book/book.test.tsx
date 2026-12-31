import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createTexts, type Router } from "@basis-app/workbench";
import { createLog } from "@basis-app/workbench/server";
import { createHouseholdApi, routes } from "../../server/household/api.ts";
import { HouseholdDb } from "../../server/household/db.ts";
import type { Transaction } from "../../shared/model.ts";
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
    expect(await screen.findByText("Still available until March 26")).toBeTruthy();
    expect(screen.getByText("Set aside in pots until then")).toBeTruthy();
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
});
