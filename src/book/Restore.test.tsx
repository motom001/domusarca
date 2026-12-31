import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createTexts } from "@basis-app/workbench";
import { createLog } from "@basis-app/workbench/server";
import { createHouseholdApi, routes } from "../../server/household/api.ts";
import { HouseholdDb } from "../../server/household/db.ts";
import type { Book } from "../../shared/model.ts";
import { TEXTS } from "../../shared/texts.ts";
import { ask } from "./client.ts";
import { RestoreBook } from "./Restore.tsx";

describe("bringing a book back", () => {
  const choose = vi.fn();
  const pick = (content: string) =>
    fireEvent.change(screen.getByLabelText("File of a book (JSON)"), {
      target: { files: [new File([content], "book.json")] },
    });
  const names = async () =>
    (await ask<{ books: Book[] }>("GET", "/books")).data.books.map((b) => b.name).sort();

  beforeEach(() => {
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
    render(<RestoreBook texts={createTexts("en", TEXTS)} choose={choose} />);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("shows what is in the file, then makes a new book of it and opens it", async () => {
    const { data } = await ask<{ id: string }>("POST", "/books", { name: "Ex", start: "example" });
    pick(JSON.stringify((await ask("GET", `/books/${data.id}/export`)).data));
    expect(await screen.findByText("March 15, 2027")).toBeTruthy();
    expect(await names()).toEqual(["Ex"]);
    fireEvent.change(screen.getByLabelText("Name of the book"), { target: { value: "Back" } });
    fireEvent.click(screen.getByRole("button", { name: "Bring it back" }));
    await vi.waitFor(() => expect(choose).toHaveBeenCalledOnce());
    expect(await names()).toEqual(["Back", "Ex"]);
    expect(document.body.textContent).not.toMatch(/book\.[a-z]/u);
  });

  it("says what is wrong with another file", async () => {
    pick("Datum;Betrag");
    expect(await screen.findByText(/^This is not a file of a household book/u)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Bring it back" })).toBeNull();
  });
});
