import { newId, HouseholdDb } from "./db.ts";
import { reportOf } from "./report.ts";

describe("a year beside the year before", () => {
  const book = "b";
  let db: HouseholdDb;
  const ids: Record<string, string> = {};
  const add = (date: string, amount: number, parts: [string | null, number][], kind = "normal") =>
    db.change(book, "Lea", "transactions.add", "", (edit) => {
      const id = newId();
      edit.put("transactions", {
        ...{ id, account_id: "giro", date, amount, kind, state: "booked", source: "manual" },
        created_at: `${date}T12:00:00Z`,
      });
      parts.forEach(([category, part], position) =>
        edit.put("parts", {
          ...{ id: newId(), transaction_id: id, position, amount: part },
          category_id: category && (ids[category] as string),
        }),
      );
    });

  beforeEach(() => {
    db = new HouseholdDb();
    db.run("INSERT INTO books VALUES ('b', 'Home', 'private', 'EUR', 0, NULL, '2026-01-01')");
    db.change(book, "Lea", "book.start", "", (edit) => {
      edit.put("accounts", { id: "giro", name: "Current", kind: "giro", everyday: 1 });
      edit.put("groups", { id: "in", name: "Income", income: 1 });
      edit.put("groups", { id: "out", name: "Everyday", income: 0 });
      for (const [name, group_id] of [
        ["pay", "in"],
        ["food", "out"],
      ] as const) {
        ids[name] = newId();
        edit.put("categories", { id: ids[name], name, group_id });
      }
    });
  });

  it("counts parts, takes the same days, and keeps the rest for the course", () => {
    add("2026-01-10", -1000, [["food", -1000]]);
    add("2026-03-15", -2000, [["food", -2000]]);
    add("2026-03-16", -4000, [["food", -4000]]);
    add("2027-02-01", -900, [
      ["food", -600],
      [null, -300],
    ]);
    add("2027-02-03", -50, []);
    add("2027-02-04", 5000, [["pay", 5000]]);
    add("2027-02-05", 700, []);
    // Money that comes back makes the expense smaller, it is no income.
    add("2027-03-01", 100, [["food", 100]]);
    add("2027-03-01", -9999, [], "transfer");
    add("2027-03-20", -8888, [["food", -8888]]);
    const { now, before, first } = reportOf(db, book, "2027-03-15");
    const food = ids.food as string;
    expect(first).toBe("2026-01-10");
    expect(now.categories[food]?.sum).toBe(-500);
    expect(now.categories[food]?.months.slice(0, 4)).toEqual([0, -600, 100, 0]);
    expect(now.open).toMatchObject({ income: { sum: 700 }, expense: { sum: -350 } });
    expect([now.income.sum, now.expense.sum]).toEqual([5700, -850]);
    expect(before.to).toBe("2026-03-15");
    expect(before.categories[food]?.sum).toBe(-3000);
    expect(before.categories[food]?.months.slice(0, 3)).toEqual([-1000, 0, -6000]);
  });

  it("compares whole years once they are over, and knows the end of February", () => {
    add("2024-02-29", -100, [["food", -100]]);
    add("2025-02-28", -200, [["food", -200]]);
    const food = ids.food as string;
    expect(reportOf(db, book, "2027-03-15", 2025)).toMatchObject({
      now: { to: "2025-12-31", categories: { [food]: { sum: -200 } } },
      before: { to: "2024-12-31", categories: { [food]: { sum: -100 } } },
    });
    expect(reportOf(db, book, "2025-02-28").before).toMatchObject({
      ...{ to: "2024-02-29", categories: { [food]: { sum: -100 } } },
    });
    expect(reportOf(db, book, "2024-02-29").before.to).toBe("2023-02-28");
    // Nothing is known about years to come.
    expect(reportOf(db, book, "2027-03-15", 2030).year).toBe(2027);
  });
});
