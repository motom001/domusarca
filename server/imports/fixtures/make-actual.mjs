/**
 * Makes `actual.zip`, a real export of Actual with a made-up household, for the tests:
 *
 *   npm install --no-save @actual-app/api && node server/imports/fixtures/make-actual.mjs
 *
 * It prints the balances and what is left of the budgets as Actual works them out; the tests expect these.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as api from "@actual-app/api";

const dataDir = mkdtempSync(join(tmpdir(), "make-actual-"));
await api.init({ dataDir });
await api.runImport("Beispielhaushalt", async () => {
  const daily = await api.createCategoryGroup({ name: "Alltag" });
  const income = (await api.getCategoryGroups()).find((g) => g.is_income).id;
  const category = (name, group_id = daily) =>
    api.createCategory({ name, group_id, ...(group_id === income ? { is_income: true } : {}) });
  const food = await category("Lebensmittel");
  const drinks = await category("Getränke");
  const old = await category("Altes");
  const save = await category("Rücklage");
  const rent = await category("Wohnen");
  const salary = await category("Gehalt", income);

  const giro = await api.createAccount({ name: "Girokonto" }, 100_000);
  const cash = await api.createAccount({ name: "Bargeld" }, 5000);
  const savings = await api.createAccount({ name: "Tagesgeld", offbudget: true }, 0);
  const payees = await api.getPayees();
  const to = (account) => payees.find((p) => p.transfer_acct === account).id;
  const add = (account, list) =>
    api.addTransactions(
      account,
      list.map((t) => ({ cleared: true, ...t })),
      { runTransfers: true },
    );
  await add(giro, [
    { date: "2027-01-05", amount: -5000, payee_name: "Markt", category: food, imported_id: "b1" },
    {
      ...{ date: "2027-01-06", amount: -3000, payee_name: "Laden", notes: "Wochenende" },
      subtransactions: [
        { amount: -1000, category: food, notes: "Brot" },
        { amount: -2000, category: drinks },
      ],
    },
    { date: "2027-01-07", amount: -2000, payee: to(cash) },
    { date: "2027-01-08", amount: -10_000, payee: to(savings), category: save },
    { date: "2027-01-09", amount: -700, payee_name: "Markt Nord", category: old },
    { date: "2027-01-30", amount: 250_000, payee_name: "Beispiel GmbH", category: salary },
    { date: "2027-02-01", amount: -80_000, payee_name: "Vermietung", category: rent },
    { date: "2027-03-01", amount: -80_000, payee_name: "Vermietung", category: rent },
    { date: "2027-02-11", amount: -9000, payee_name: "Markt", category: food },
    { date: "2027-02-12", amount: -6000, payee_name: "Laden", category: drinks },
    { date: "2027-03-11", amount: -1200, payee_name: "Markt", category: food, cleared: false },
  ]);
  await add(giro, [
    {
      ...{ date: "2027-01-10", amount: -6000, payee_name: "Laden", notes: "mit Bargeld" },
      subtransactions: [
        { amount: -1000, category: food },
        { amount: -5000, payee: to(cash) },
      ],
    },
  ]);
  const gone = await api.getTransactions(giro, "2027-02-11", "2027-02-11");
  await add(giro, [{ date: "2027-02-13", amount: -999, payee_name: "Irrtum" }]);
  const wrong = await api.getTransactions(giro, "2027-02-13", "2027-02-13");
  await api.deleteTransaction(wrong[0].id);
  if (gone.length !== 1) throw new Error("Unexpected bookings");

  await api.deleteCategory(old, food);
  const named = async (name) => (await api.getPayees()).find((p) => p.name === name).id;
  await api.mergePayees(await named("Markt"), [await named("Markt Nord")]);

  for (const [month, amount] of [
    ["2027-01", 40_000],
    ["2027-02", 45_000],
    ["2027-03", 45_000],
  ])
    await api.setBudgetAmount(month, food, amount);
  // Overspent in February, so March starts again at zero.
  for (const month of ["2027-01", "2027-02", "2027-03"])
    await api.setBudgetAmount(month, drinks, 3000);
  for (const month of ["2027-01", "2027-02", "2027-03"])
    await api.setBudgetAmount(month, save, 10_000);

  const monthly = {
    ...{ frequency: "monthly", interval: 1, patterns: [], skipWeekend: false },
    ...{ weekendSolveMode: "after", endMode: "never" },
  };
  const schedule = (s) => api.createSchedule({ account: giro, amountOp: "is", ...s });
  const rented = await schedule({
    ...{ name: "Miete", payee: await named("Vermietung"), amount: -80_000 },
    date: { ...monthly, start: "2027-02-01" },
  });
  for (const day of ["2027-02-01", "2027-03-01"])
    await api.updateTransaction((await api.getTransactions(giro, day, day))[0].id, {
      schedule: rented,
    });
  await schedule({
    ...{ name: "Strom", payee: await named("Laden"), amountOp: "isbetween" },
    amount: { num1: -5000, num2: -7000 },
    date: { ...monthly, start: "2027-01-31", patterns: [{ type: "day", value: -1 }] },
  });
  await schedule({
    ...{ name: "Rate", payee: await named("Laden"), amount: -2500 },
    date: { ...monthly, start: "2027-01-20", endMode: "after_n_occurrences", endOccurrences: 5 },
  });
  await schedule({
    ...{ name: "Stammtisch", payee: await named("Laden"), amount: -1500 },
    date: { ...monthly, start: "2027-01-01", patterns: [{ type: "TU", value: 2 }] },
  });
  await schedule({
    ...{ name: "Kaffee", payee: await named("Laden"), amount: -200 },
    date: { ...monthly, frequency: "daily", start: "2027-01-01" },
  });
  await schedule({ name: "Sparen", payee: to(savings), amount: -10_000, date: "2027-04-01" });
});
const [{ id }] = await api.getBudgets();
await api.loadBudget(id);
for (const a of await api.getAccounts())
  console.log(a.name, await api.getAccountBalance(a.id, new Date("2099-01-01")));
const { categoryGroups } = await api.getBudgetMonth("2027-03");
for (const c of categoryGroups.flatMap((g) => g.categories))
  if (c.budgeted) console.log(c.name, "budgeted", c.budgeted, "left", c.balance);
writeFileSync(new URL("actual.zip", import.meta.url), await api.exportBudget());
await api.shutdown();
rmSync(dataDir, { recursive: true, force: true });
