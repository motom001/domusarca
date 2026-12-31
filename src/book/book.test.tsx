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
});
