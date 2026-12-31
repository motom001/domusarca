import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createTexts, type Router } from "@basis-app/workbench";
import { createLog } from "@basis-app/workbench/server";
import { createHouseholdApi, routes } from "../../server/household/api.ts";
import { HouseholdDb } from "../../server/household/db.ts";
import type { Book } from "../../shared/model.ts";
import { TEXTS } from "../../shared/texts.ts";
import { ask } from "./client.ts";
import { BookPage } from "./Page.tsx";

const zip = readFileSync("server/imports/fixtures/actual.zip");

describe("the move from Actual", () => {
  beforeEach(async () => {
    const api = createHouseholdApi({
      db: new HouseholdDb(),
      routes,
      logger: createLog({ modules: ["household"], out: () => {} }).module("household"),
      describe: () => ({}),
      people: async () => [],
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
    await ask("POST", "/books", { name: "Home", start: "empty" });
    const router: Router = {
      ...{ base: "/", go: () => {}, start: () => () => {} },
      useLocation: () => ({ pathname: "/book/import", search: "" }),
    };
    render(
      <BookPage
        router={router}
        texts={createTexts("en", TEXTS)}
        pathname="/book/import"
        person="lea"
      />,
    );
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const books = async () => (await ask<{ books: Book[] }>("GET", "/books")).data.books;
  const choose = async (file: File) =>
    fireEvent.change(await screen.findByLabelText(/Export of Actual/u), {
      target: { files: [file] },
    });

  it("shows what would come before anything is entered, then makes a new book", async () => {
    await choose(new File([zip], "export.zip"));
    expect(await screen.findByText("This would come along")).toBeTruthy();
    expect(screen.getByText("Every balance is the same as in Actual.")).toBeTruthy();
    expect(await books()).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Move over" }));
    expect(await screen.findByText("This came along")).toBeTruthy();
    expect((await books()).map((b) => [b.name, b.source])).toEqual([
      ["Home", null],
      ["Beispielhaushalt", "actual"],
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Open the book" }));
    // From now on the next export goes into this book, and there is nothing new.
    await vi.waitFor(() =>
      expect((screen.getByLabelText("Where to") as HTMLSelectElement).value).toBe("this"),
    );
    await choose(new File([zip], "export.zip"));
    expect(await screen.findByText("Everything from this file is here already.")).toBeTruthy();
  });

  it("moves into the open book and offers to take it back", async () => {
    fireEvent.change(await screen.findByLabelText("Where to"), { target: { value: "this" } });
    await choose(new File([zip], "export.zip"));
    fireEvent.click(await screen.findByRole("button", { name: "Move over" }));
    expect(await screen.findByText("Moved over from Actual")).toBeTruthy();
    expect(await books()).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await vi.waitFor(() => expect(screen.queryByText("Moved over from Actual")).toBeNull());
  });

  it("says when the file is something else", async () => {
    await choose(new File(["hello"], "notes.zip"));
    expect(await screen.findByText(/This is not an export of Actual/u)).toBeTruthy();
  });
});
