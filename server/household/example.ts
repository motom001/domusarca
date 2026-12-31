/** What a new book can start with: usual categories, or a whole made-up household to look around in. */
import {
  addDays,
  addMonths,
  dayInMonth,
  lengthOfMonth,
  monthOf,
  occurrences,
  type Unit,
} from "../../shared/dates.ts";
import { payOff } from "../../shared/loan.ts";
import type { Price } from "../../shared/plans.ts";
import type { WayOption } from "../../shared/ways.ts";
import { newId, type Edit, type HouseholdDb } from "./db.ts";

export type Language = "en" | "de";
type Words = readonly [en: string, de: string];

/** Key, group, names, and the category it stands in; the keys are only used below. */
const GROUPS: Record<string, Words> = {
  income: ["Income", "Einnahmen"],
  home: ["Home and contracts", "Wohnen und Verträge"],
  daily: ["Everyday", "Alltag"],
  way: ["On the move", "Unterwegs"],
  free: ["Leisure", "Freizeit"],
  other: ["Other", "Sonstiges"],
};
const CATEGORIES: Record<
  string,
  readonly [group: string, en: string, de: string, parent?: string]
> = {
  salary: ["income", "Salary", "Gehalt"],
  otherIncome: ["income", "Other income", "Sonstige Einnahmen"],
  rent: ["home", "Rent", "Miete"],
  energy: ["home", "Energy", "Strom und Heizung"],
  net: ["home", "Internet and phone", "Internet und Telefon"],
  insurance: ["home", "Insurance", "Versicherungen"],
  furniture: ["home", "Furniture and devices", "Möbel und Geräte"],
  food: ["daily", "Groceries", "Lebensmittel"],
  drinks: ["daily", "Drinks", "Getränke"],
  household: ["daily", "Household goods", "Drogerie und Haushalt"],
  health: ["daily", "Health", "Gesundheit"],
  clothes: ["daily", "Clothes", "Kleidung"],
  car: ["way", "Car", "Auto"],
  fuel: ["way", "Petrol", "Tanken", "car"],
  train: ["way", "Bus and train", "Bus und Bahn"],
  eatingOut: ["free", "Eating out", "Essen gehen"],
  children: ["daily", "Children", "Kinder"],
  hobby: ["free", "Hobbies and culture", "Hobby und Kultur"],
  holiday: ["free", "Holidays", "Urlaub"],
  gifts: ["free", "Gifts", "Geschenke"],
  misc: ["other", "Miscellaneous", "Verschiedenes"],
};

function addCategories(edit: Edit, language: Language): Record<string, string> {
  const pick = ([en, de]: Words) => (language === "de" ? de : en);
  const groups: Record<string, string> = {};
  Object.entries(GROUPS).forEach(([key, name], position) => {
    const id = (groups[key] = newId());
    edit.put("groups", { id, name: pick(name), income: key === "income" ? 1 : 0, position });
  });
  const ids: Record<string, string> = {};
  Object.entries(CATEGORIES).forEach(([key, [group, en, de, parent]], position) => {
    const id = (ids[key] = newId());
    edit.put("categories", {
      id,
      group_id: groups[group] as string,
      parent_id: parent ? (ids[parent] as string) : null,
      name: pick([en, de]),
      position,
    });
  });
  return ids;
}

export function startCategories(db: HouseholdDb, book: string, language: Language, by: string) {
  db.change(book, by, "book.start", "", (edit) => {
    addCategories(edit, language);
    edit.put("accounts", {
      id: newId(),
      name: language === "de" ? "Girokonto" : "Current account",
      kind: "giro",
      everyday: 1,
      position: 0,
    });
    edit.put("accounts", {
      id: newId(),
      name: language === "de" ? "Bargeld" : "Cash",
      kind: "cash",
      everyday: 1,
      position: 1,
    });
  });
}

/** The same numbers on every start, so screenshots and tests stay the same. */
function dice(seed: number) {
  let x = seed;
  return (min: number, max: number) => {
    x = (Math.imul(x, 1_103_515_245) + 12_345) & 0x7fffffff;
    return min + ((x >> 8) % (max - min + 1));
  };
}

/** A household nobody lives in: fourteen months up to today, with plans, pots and a question. */
export function fillExample(db: HouseholdDb, book: string, today: string, language: Language) {
  const de = language === "de";
  const say = (en: string, german: string) => (de ? german : en);
  const roll = dice(20_270);
  const month = monthOf(today);
  const first = addMonths(month, -13);
  db.run("UPDATE books SET example = 1 WHERE id = ?", book);
  db.change(book, say("Example", "Beispiel"), "book.start", "", (edit) => {
    const cat = addCategories(edit, language);
    const account = (
      name: string,
      kind: string,
      everyday: boolean,
      position: number,
      more = {},
    ) => {
      const id = newId();
      edit.put("accounts", { id, name, kind, everyday: everyday ? 1 : 0, position, ...more });
      return id;
    };
    const giro = account(say("Current account", "Girokonto"), "giro", true, 0, {
      overdraft: 50_000,
    });
    const pay = account("PayPal", "wallet", true, 4, { funded_by: giro });
    const cash = account(say("Wallet", "Geldbörse"), "cash", true, 1);
    const savings = account(say("Savings", "Tagesgeld"), "savings", false, 2);
    const depot = account("Depot", "depot", false, 3);
    const loan = account(say("Car loan", "Autokredit"), "loan", false, 4, { interest: 4_900 });

    let nr = 0;
    interface More {
      readonly parts?: readonly [category: string, share: number | "rest"][];
      readonly plan?: string;
      readonly note?: string;
      readonly state?: "booked" | "entered";
      readonly kind?: string;
      readonly to?: string;
      readonly covers?: string | undefined;
      readonly owed?: number;
      readonly owedBy?: string;
      readonly by?: string;
    }
    const book1 = (
      on: string,
      date: string,
      amount: number,
      payee: string,
      category: string | null,
      more: More = {},
    ) => {
      if (date > today) return undefined;
      const id = newId();
      const row = {
        date,
        payee,
        note: more.note ?? "",
        state: more.state ?? "booked",
        source: "example",
        created_by: more.by ?? "",
        created_at: `${date}T12:00:00.${String(nr++ % 1000).padStart(3, "0")}Z`,
        ...(more.plan ? { plan_id: more.plan, plan_date: date } : {}),
        ...(more.covers ? { covers_id: more.covers } : {}),
        ...(more.owed ? { owed: more.owed, owed_by: more.owedBy ?? "" } : {}),
      };
      if (more.to) {
        const other = newId();
        edit.put("transactions", {
          ...{ ...row, id, account_id: on, amount, kind: "transfer", transfer_id: other },
        });
        const {
          plan_id: _p,
          plan_date: _d,
          ...bare
        } = row as typeof row & {
          plan_id?: string;
          plan_date?: string;
        };
        edit.put("transactions", {
          ...{ ...bare, id: other, account_id: more.to, amount: -amount, kind: "transfer" },
          transfer_id: id,
        });
        return id;
      }
      edit.put("transactions", { ...row, id, account_id: on, amount, kind: more.kind ?? "normal" });
      const parts = more.parts ?? (category ? [[category, "rest"] as const] : []);
      let left = amount;
      parts.forEach(([key, share], position) => {
        const part = share === "rest" ? left : Math.round((amount * share) / 100);
        left -= part;
        edit.put("parts", {
          id: newId(),
          transaction_id: id,
          position,
          category_id: cat[key] as string,
          amount: part,
          mode: share === "rest" ? "rest" : "percent",
          share: share === "rest" ? null : share * 100,
        });
      });
      return id;
    };

    const opening = `${first}-01`;
    book1(giro, opening, 96_250, "", null, { kind: "opening" });
    book1(cash, opening, 6_500, "", null, { kind: "opening" });
    book1(savings, opening, 420_000, "", null, { kind: "opening" });
    book1(depot, opening, 265_000, "", null, { kind: "opening" });
    book1(loan, opening, -900_000, "", null, { kind: "opening" });

    const plan = (
      name: string,
      day: number,
      amount: number,
      category: string | null,
      more: {
        kind?: string;
        unit?: Unit;
        every?: number;
        startMonth?: string;
        endMonth?: string;
        to?: string;
        last?: number;
        prices?: readonly Price[];
      } = {},
    ) => {
      const id = newId();
      const start = dayInMonth(more.startMonth ?? first, day);
      const end = more.endMonth ? dayInMonth(more.endMonth, day) : null;
      const unit = more.unit ?? "month";
      const every = more.every ?? 1;
      edit.put("plans", {
        ...{
          id,
          name,
          account_id: giro,
          to_account_id: more.to ?? null,
          amount,
          unit,
          every,
          start,
          end,
        },
        category_id: category ? (cat[category] as string) : null,
        kind: more.kind ?? "fixed",
        last_amount: more.last ?? null,
        prices: JSON.stringify(more.prices ?? []),
      });
      for (const date of occurrences({ start, end, unit, every }, start, today))
        book1(giro, date, amount, name, category, {
          plan: id,
          ...(more.to ? { to: more.to } : {}),
        });
    };
    plan(say("Salary, Beispiel Ltd", "Gehalt Beispiel GmbH"), 25, 261_500, "salary");
    plan(say("Salary, Muster workshop", "Gehalt Werkstatt Muster"), 1, 121_000, "salary");
    plan(say("Rent, Muster housing", "Miete Musterbau"), 3, -134_000, "rent");
    plan(say("Energy, Musterstadt", "Stadtwerke Musterstadt"), 5, -16_400, "energy");
    plan(say("Internet, Netzfunk", "Internet Netzfunk"), 12, -3_995, "net", {
      prices: [{ from: `${addMonths(month, 2)}-01`, amount: -4_495 }],
    });
    plan(say("Mobile phones, Netzfunk", "Handys Netzfunk"), 12, -2_798, "net");
    plan(say("Films and series", "Filme und Serien"), 18, -1_299, "hobby");
    plan(say("Music school", "Musikschule"), 15, -4_800, "hobby");
    plan(say("Childcare Rainbow", "Hort Regenbogen"), 6, -28_500, "children");
    plan(say("Car insurance", "Autoversicherung"), 2, -38_640, "insurance", {
      ...{ unit: "year", startMonth: addMonths(month, -10) },
    });
    plan(say("Home insurance", "Hausratversicherung"), 20, -9_480, "insurance", {
      ...{ unit: "year", startMonth: addMonths(month, -7) },
    });
    plan(say("Car tax", "Kfz-Steuer"), 10, -11_800, "car", {
      ...{ unit: "year", startMonth: addMonths(month, -9) },
    });
    plan(say("Washing machine, instalment", "Waschmaschine, Rate"), 8, -4_990, "furniture", {
      ...{ kind: "installment", startMonth: addMonths(month, -5), endMonth: addMonths(month, 6) },
    });
    plan(say("Sofa, instalment", "Sofa, Rate"), 21, -7_250, "furniture", {
      ...{ kind: "installment", startMonth: addMonths(month, -8), endMonth: addMonths(month, 3) },
    });
    plan(say("To savings", "Aufs Tagesgeld"), 28, -42_000, null, { to: savings });
    // Three years of a car: the final instalment pays whatever is left.
    const ends = addMonths(month, 22);
    const instalments = payOff(
      { debt: 900_000, since: opening },
      4_900,
      occurrences({ start: `${first}-16`, unit: "month", every: 1 }, opening, `${ends}-16`).map(
        (date) => ({ date, plan_id: null, amount: date.startsWith(ends) ? 900_000 : 18_000 }),
      ),
    );
    plan(say("Car loan, instalment", "Autokredit, Rate"), 16, -18_000, null, {
      ...{ to: loan, endMonth: ends, last: -(instalments.at(-1)?.amount ?? 0) },
    });
    // The interest of the newest instalment is still to be added.
    for (const row of instalments.filter((r) => r.date <= today).slice(0, -1))
      book1(loan, row.date, -row.interest, "", null, {
        ...{ kind: "adjust", note: say("Interest", "Zinsen") },
      });
    plan(say("Fund savings plan", "Fonds-Sparplan"), 4, -10_000, null, { to: depot });

    const shops: Words = ["Market on the corner", "Markt am Eck"];
    const people = ["Alex", "Kim"] as const;
    for (let m = first; m <= month; m = addMonths(m, 1)) {
      const at = (day: number) => dayInMonth(m, Math.min(day, lengthOfMonth(m)));
      for (const day of [2, 6, 9, 13, 16, 20, 23, 27])
        book1(giro, at(day + roll(0, 1)), -roll(3_600, 9_400), say(...shops), "food", {
          ...(day % 9 === 0 || day === 20
            ? {
                parts: [
                  ["drinks", 20],
                  ["household", 15],
                  ["food", "rest"],
                ],
              }
            : {}),
        });
      book1(
        giro,
        at(7),
        -roll(1_400, 3_900),
        say("Drugstore Lotus", "Drogerie Lotos"),
        "household",
      );
      book1(
        giro,
        at(11),
        -roll(5_200, 7_800),
        say("Petrol station North", "Tankstelle Nord"),
        "fuel",
      );
      book1(
        giro,
        at(25),
        -roll(4_800, 7_400),
        say("Petrol station North", "Tankstelle Nord"),
        "fuel",
      );
      book1(giro, at(14), -roll(2_900, 6_400), say("Pizzeria Sole", "Pizzeria Sole"), "eatingOut");
      book1(giro, at(22), -roll(1_800, 4_200), say("Bistro Linden", "Bistro Linde"), "eatingOut");
      book1(giro, at(4), -9_000, say("Cash machine", "Geldautomat"), null, { to: cash });
      for (const day of [5, 10, 17, 24])
        book1(cash, at(day), -roll(480, 1_650), say("Bakery Krume", "Bäckerei Krume"), "food", {
          by: people[day % 2] as string,
        });
      book1(cash, at(19), -roll(1_200, 3_400), say("Weekly market", "Wochenmarkt"), "food", {
        by: "Kim",
      });
      if (roll(0, 2) > 0)
        book1(
          giro,
          at(17),
          -roll(2_500, 9_800),
          say("Fashion house Weber", "Modehaus Weber"),
          "clothes",
        );
      if (roll(0, 2) === 0)
        book1(
          giro,
          at(9),
          -roll(900, 3_200),
          say("Pharmacy at the park", "Apotheke am Park"),
          "health",
        );
      if (roll(0, 3) === 0)
        book1(
          giro,
          at(21),
          -roll(2_500, 6_000),
          say("Toy shop Kreisel", "Spielwaren Kreisel"),
          "gifts",
        );
      if (m === addMonths(month, -5)) {
        book1(
          giro,
          at(9),
          -86_000,
          say("Holiday home by the sea", "Ferienhaus am Meer"),
          "holiday",
        );
        book1(savings, at(8), -80_000, "", null, { to: giro });
      }
      const day = at(28);
      if (day <= today) book1(depot, day, roll(-9_000, 13_000), "", null, { kind: "adjust" });
    }
    // The last days: typed in on the way, waiting for the bank, and something nobody has sorted yet.
    book1(giro, addDays(today, -1), -2_340, say("Bistro Linden", "Bistro Linde"), "eatingOut", {
      ...{ state: "entered", by: "Alex" },
    });
    // Paid through a payment service: one purchase, though three rows stand for it.
    const purchase = book1(
      ...([pay, addDays(today, -4), -4_275] as const),
      ...([say("Online shop Fundus", "Onlineshop Fundus"), null] as const),
    );
    book1(giro, addDays(today, -3), -4_275, "PayPal", null, { to: pay, covers: purchase });
    book1(
      ...([giro, addDays(today, -9), -9_600, say("Theatre Lantern", "Theater Laterne")] as const),
      ...(["hobby", { owed: 6_400, owedBy: "Robin" }] as const),
    );
    book1(giro, addDays(today, -6), -10_000, say(...shops), null, {
      parts: [
        ["household", 30],
        ["drinks", 20],
        ["food", "rest"],
      ],
      note: say("Big shop for the weekend", "Großer Einkauf fürs Wochenende"),
    });

    const pot = (
      name: string,
      monthly: number,
      categories: readonly string[],
      position: number,
      more = {},
    ) => {
      const id = newId();
      edit.put("pots", { id, name, kind: "month", monthly, start: month, position, ...more });
      for (const key of categories) {
        const row = db.row("categories", book, cat[key] as string);
        if (row) edit.put("categories", { ...row, id: cat[key] as string, pot_id: id });
      }
    };
    pot(say("Food and household", "Einkaufen"), 68_000, ["food", "drinks", "household"], 0);
    pot(say("On the road", "Auto und Bahn"), 15_000, ["car", "fuel", "train"], 1);
    pot(say("Going out", "Ausgehen"), 12_000, ["eatingOut"], 2, { carry: 1 });
    pot(say("Clothes and health", "Kleidung und Gesundheit"), 10_000, ["clothes", "health"], 3, {
      carry: 1,
    });
    pot(say("Holidays", "Urlaub"), 15_000, ["holiday"], 4, {
      ...{ kind: "goal", goal: 180_000, opening: 45_000, account_id: savings },
      goal_date: `${addMonths(month, 7)}-01`,
    });
    pot(say("Safety cushion", "Puffer für Unerwartetes"), 10_000, [], 5, {
      ...{ kind: "goal", goal: 300_000, opening: 160_000, account_id: savings },
    });

    const options: WayOption[] = [
      {
        name: say("Keep driving", "Weiter mit dem Auto"),
        lines: [
          { label: say("Petrol and parking", "Benzin und Parken"), amount: -13_500, when: "month" },
          { label: say("Wear", "Verschleiß"), amount: -18_000, when: "year" },
        ],
      },
      {
        name: say("Railway pass", "Bahn-Abo"),
        lines: [{ label: say("Pass", "Abo"), amount: -6_300, when: "month" }],
      },
      {
        name: say("Electric bike", "E-Bike"),
        lines: [
          { label: say("Purchase", "Kauf"), amount: -189_000, when: "once" },
          { label: say("Service", "Wartung"), amount: -9_000, when: "year" },
          { label: say("Still worth", "Restwert"), amount: 60_000, when: "end" },
        ],
      },
    ];
    const rules: readonly [string, object[]][] = [
      [say("Petrol station", "Tankstelle"), [{ category_id: cat.car as string, mode: "rest" }]],
      [
        say("Drinks market", "Getränkemarkt"),
        [
          { category_id: cat.drinks as string, mode: "percent", share: 8_000 },
          { category_id: cat.food as string, mode: "rest" },
        ],
      ],
    ];
    rules.forEach(([words, parts], position) =>
      edit.put("rules", {
        ...{ id: newId(), words, direction: "out", parts: JSON.stringify(parts), position },
      }),
    );
    edit.put("ways", {
      id: newId(),
      name: say("How do we get to work?", "Wie kommen wir zur Arbeit?"),
      start: addMonths(month, 1),
      months: 36,
      options: JSON.stringify(options),
    });
  });
}
