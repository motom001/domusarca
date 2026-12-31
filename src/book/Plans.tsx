/** Planned payments: rent, contracts, instalments, income and what goes to savings. */
import { useMemo, useState } from "react";
import {
  ButtonRow,
  Button,
  Card,
  ColumnHead,
  EntryList,
  Facts,
  ListEntry,
  ListHead,
  Notice,
  SectionTitle,
  TabPanel,
  Tabs,
  Tag,
  buttonLook,
} from "@basis-app/ui";
import type { Unit } from "../../shared/dates.ts";
import type { Plan } from "../../shared/model.ts";
import type { Price } from "../../shared/plans.ts";
import { workHref } from "../../shared/work.ts";
import { bookingsHref } from "./Bookings.tsx";
import {
  AccountSelect,
  CategoryField,
  cents,
  EditForm,
  Field,
  MoneyInput,
  Titled,
} from "./fields.tsx";
import { rhythmText, type Formats } from "./format.ts";
import { useHousehold, useRead } from "./household.tsx";

type Kind = "income" | "expense" | "installment" | "transfer";
const KINDS: readonly Kind[] = ["income", "expense", "installment", "transfer"];
/** Paying off a loan is an instalment, whatever account keeps the debt. */
const kindOf = (p: Plan, loans: ReadonlySet<string>): Kind =>
  p.to_account_id
    ? loans.has(p.to_account_id)
      ? "installment"
      : "transfer"
    : p.kind === "installment"
      ? "installment"
      : p.amount > 0
        ? "income"
        : "expense";

const useLoans = () => {
  const { accounts } = useHousehold();
  return useMemo(
    () => new Set(accounts.filter((a) => a.kind === "loan").map((a) => a.id)),
    [accounts],
  );
};

export function PlanList({ current }: { readonly current: string | undefined }) {
  const { t, f, texts, plans, writes, narrow } = useHousehold();
  const loans = useLoans();
  const over = plans.filter((p) => !p.next && !p.paused);
  const row = (p: Plan) => (
    <ListEntry
      key={p.id}
      title={p.name}
      href={workHref("plans", p.id)}
      current={p.id === current}
      tag={
        <>
          {p.paused && <Tag small>{t("book.plan.paused")}</Tag>}
          {p.kind === "estimate" && <Tag small>{t("book.estimated")}</Tag>}
          <span className="book-money book-end">{f.signed(p.now)}</span>
        </>
      }
      sub={[
        rhythmText(texts, p.unit, p.every),
        p.next && t("book.plan.next", { day: f.fullDay(p.next) }),
        p.next_price && t("book.plan.next-price", nextPrice(p.next_price, f)),
        p.remaining !== null &&
          p.remaining > 0 &&
          t("book.plan.remaining", {
            count: p.remaining,
            amount: f.money(Math.abs(p.remaining_amount ?? 0)),
          }),
      ]
        .filter(Boolean)
        .join(" · ")}
    />
  );
  return (
    <>
      <ListHead
        title={<Titled help="plans">{t("book.view.plans")}</Titled>}
        action={
          writes && (
            <a href={workHref("plans", "new")} {...buttonLook({ kind: "create" })}>
              + {t("book.plan")}
            </a>
          )
        }
      />
      {plans.length === 0 && <p className="app-quiet">{t("book.plans.none")}</p>}
      {narrow && (
        <div className="book-page">
          <PlanSums />
        </div>
      )}
      {KINDS.map((kind) => {
        const own = plans
          .filter((p) => kindOf(p, loans) === kind && !over.includes(p))
          .sort((a, b) => (a.next ?? "9").localeCompare(b.next ?? "9"));
        return own.length === 0 ? null : (
          <section key={kind} className="book-day">
            <SectionTitle>{t(`book.plans.${kind}`)}</SectionTitle>
            <EntryList>{own.map(row)}</EntryList>
          </section>
        );
      })}
      {over.length > 0 && (
        <section className="book-day">
          <SectionTitle>{t("book.plans.over")}</SectionTitle>
          <EntryList>{over.map(row)}</EntryList>
        </section>
      )}
    </>
  );
}

interface Proposal {
  readonly name: string;
  readonly account_id: string;
  readonly category_id: string | null;
  readonly amount: number;
  readonly unit: Unit;
  readonly every: number;
  readonly start: string;
  readonly seen: number;
}

export function PlanPage({ entry }: { readonly entry: string | undefined }) {
  const { t, plans } = useHousehold();
  if (entry === undefined) return <PlansTogether />;
  if (entry === "new") return <PlanForm key="new" />;
  const plan = plans.find((p) => p.id === entry);
  return plan ? (
    <PlanForm key={plan.id} plan={plan} />
  ) : (
    <Notice tone="warn">{t("book.error.not-found")}</Notice>
  );
}

function PlansTogether() {
  const { t, plans } = useHousehold();
  const live = plans.some((p) => p.next && !p.paused);
  return (
    <div className="book-page book-page--form">
      <ColumnHead
        title={t("book.plans.month")}
        lead={t(live ? "book.plans.lead" : "book.plans.empty")}
      />
      <PlanSums />
    </div>
  );
}

/** What is fixed in every month, what the instalments cost together, and what could be planned too. */
function PlanSums() {
  const { t, f, texts, plans, send, writes } = useHousehold();
  const { data } = useRead<{ plans: readonly Proposal[] }>("/suggestions");
  const loans = useLoans();
  const [error, setError] = useState<string>();
  const live = plans.filter((p) => p.next && !p.paused);
  const month = (kind: Kind) =>
    live.filter((p) => kindOf(p, loans) === kind).reduce((s, p) => s + p.per_month, 0);
  const debts = live.filter(
    (p) => kindOf(p, loans) === "installment" && p.remaining_amount !== null,
  );
  const last = debts.reduce((d, p) => (p.last && p.last > d ? p.last : d), "");
  const remains = KINDS.reduce((s, k) => s + month(k), 0);
  return (
    <>
      {live.length > 0 && (
        <Facts
          rows={[
            ...KINDS.map((k) => ({
              label: t(`book.plans.${k}`),
              value: month(k) ? f.signed(month(k)) : null,
            })),
            { label: t("book.plans.remains"), value: f.money(remains) },
          ]}
        />
      )}
      {debts.length > 0 && (
        <Notice>
          {t("book.plans.debts", {
            amount: f.money(debts.reduce((s, p) => s + Math.abs(p.remaining_amount ?? 0), 0)),
            day: last ? f.month(last.slice(0, 7)) : "",
          })}
        </Notice>
      )}
      {error && <Notice tone="bad">{error}</Notice>}
      {(data?.plans.length ?? 0) > 0 && (
        <Card label={t("book.plans.found")}>
          <SectionTitle>{t("book.plans.found")}</SectionTitle>
          <p className="app-quiet">{t("book.plans.found.lead")}</p>
          <ul className="book-rows">
            {data?.plans.map(({ seen, ...p }) => (
              <li key={`${p.name}${p.amount}`}>
                <span className="book-rows__name">
                  {p.name}
                  <small className="app-quiet">
                    {rhythmText(texts, p.unit, p.every)}, {t("book.plans.seen", { count: seen })}
                  </small>
                </span>
                <span className="book-money">{f.signed(p.amount)}</span>
                {writes && (
                  <Button
                    small
                    onClick={() =>
                      send("POST", "/plans", p).catch((e: Error) => setError(e.message))
                    }
                  >
                    {t("book.plans.take")}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}

interface PlanDraft {
  readonly way: "out" | "in" | "transfer";
  readonly name: string;
  readonly amount: string;
  readonly account_id: string;
  readonly to_account_id: string;
  readonly category_id: string | null;
  readonly kind: Plan["kind"];
  readonly rhythm: string;
  readonly start: string;
  readonly end: string;
  readonly last_amount: string;
  readonly prices: readonly { readonly from: string; readonly amount: string }[];
  readonly paused: boolean;
  readonly note: string;
}
const RHYTHMS: readonly (readonly [Unit, number])[] = [
  ["month", 1],
  ["month", 2],
  ["month", 3],
  ["month", 6],
  ["year", 1],
  ["week", 1],
  ["week", 2],
  ["once", 1],
];

const once = (d: PlanDraft) => d.rhythm.startsWith("once");
const nextPrice = (p: Price, f: Formats) => ({
  day: f.fullDay(p.from),
  amount: f.money(Math.abs(p.amount)),
});

/** New amounts, each from a day on. What was before stays as it was. */
function Prices({
  prices,
  change,
}: {
  readonly prices: PlanDraft["prices"];
  readonly change: (prices: PlanDraft["prices"]) => void;
}) {
  const { t } = useHousehold();
  const set = (at: number, next: Partial<PlanDraft["prices"][number]>) =>
    change(prices.map((p, i) => (i === at ? { ...p, ...next } : p)));
  return (
    <>
      {prices.map((p, i) => (
        <div key={i} className="book-inline">
          <Field label={t("book.plan.price.from")}>
            <input
              type="date"
              required
              value={p.from}
              onChange={(e) => set(i, { from: e.target.value })}
            />
          </Field>
          <Field label={t("book.plan.price.amount")}>
            <MoneyInput value={p.amount} onChange={(amount) => set(i, { amount })} />
          </Field>
          <Button
            aria-label={t("book.plan.price.remove", { nr: i + 1 })}
            onClick={() => change(prices.filter((_, j) => j !== i))}
          >
            ×
          </Button>
        </div>
      ))}
      <ButtonRow>
        <Button kind="create" onClick={() => change([...prices, { from: "", amount: "" }])}>
          + {t("book.plan.price.add")}
        </Button>
      </ButtonRow>
    </>
  );
}

function PlanForm({ plan }: { readonly plan?: Plan }) {
  const { t, f, texts, router, accounts, today } = useHousehold();
  // A loan leads here to plan its instalment.
  const { search } = router.useLocation();
  const asked = new URLSearchParams(search).get("to");
  const to = plan ? plan.to_account_id : (accounts.find((a) => a.id === asked)?.id ?? null);
  const first = accounts.find((a) => a.everyday && !a.closed) ?? accounts[0];
  const saved = useMemo<PlanDraft>(
    () => ({
      way: to ? "transfer" : (plan?.amount ?? -1) > 0 ? "in" : "out",
      name: plan?.name ?? "",
      amount: plan ? f.plain(Math.abs(plan.amount)) : "",
      account_id: plan?.account_id ?? first?.id ?? "",
      to_account_id: to ?? "",
      category_id: plan?.category_id ?? null,
      kind: plan?.kind ?? "fixed",
      rhythm: `${plan?.unit ?? "month"}:${plan?.every ?? 1}`,
      start: plan?.start ?? today,
      end: plan?.end ?? "",
      last_amount: plan?.last_amount ? f.plain(Math.abs(plan.last_amount)) : "",
      prices: (plan?.prices ?? []).map((p) => ({
        from: p.from,
        amount: f.plain(Math.abs(p.amount)),
      })),
      paused: plan?.paused ?? false,
      note: plan?.note ?? "",
    }),
    [plan, f, first?.id, to, today],
  );
  const known = RHYTHMS.some(([u, e]) => `${u}:${e}` === saved.rhythm);
  const rhythms = known
    ? RHYTHMS
    : [...RHYTHMS, [plan?.unit ?? "month", plan?.every ?? 1] as const];
  return (
    <div className="book-page book-page--form">
      <ColumnHead
        {...(plan ? { over: t("book.plan") } : {})}
        title={plan?.name ?? <Titled help="plan">{t("book.plan.new")}</Titled>}
        {...(plan?.next ? { lead: t("book.plan.next", { day: f.fullDay(plan.next) }) } : {})}
      />
      {plan && (
        <Facts
          rows={[
            {
              label: t("book.plan.next-price.label"),
              value: plan.next_price && t("book.plan.next-price", nextPrice(plan.next_price, f)),
            },
            { label: t("book.plan.per-month"), value: f.signed(plan.per_month) },
            {
              label: t("book.plan.still-to-pay"),
              value: plan.remaining
                ? t("book.plan.remaining", {
                    count: plan.remaining,
                    amount: f.money(Math.abs(plan.remaining_amount ?? 0)),
                  })
                : null,
            },
            {
              label: t("book.view.bookings"),
              value: <a href={bookingsHref({ plan: plan.id })}>{t("book.plan.bookings")}</a>,
            },
          ]}
        />
      )}
      <EditForm<PlanDraft>
        saved={saved}
        id={plan?.id}
        item={t("book.plan")}
        resource="plans"
        close={() => router.go(workHref("plans"))}
        opened={(id) => router.go(workHref("plans", id))}
        removeLabel={t("book.plan.remove")}
        invalid={(d) =>
          d.name.trim() === "" ||
          !cents(d.amount) ||
          !d.start ||
          (d.end !== "" && d.last_amount.trim() !== "" && !cents(d.last_amount)) ||
          d.prices.some((p) => !p.from || !cents(p.amount)) ||
          (d.way === "transfer" && !d.to_account_id)
        }
        toRequest={(d) => {
          const [unit, every] = d.rhythm.split(":");
          const signed = (text: string) => (d.way === "in" ? 1 : -1) * Math.abs(cents(text) ?? 0);
          const last = d.end && unit !== "once" && d.last_amount.trim();
          return {
            name: d.name,
            amount: signed(d.amount),
            last_amount: last ? signed(last) : null,
            prices:
              unit === "once"
                ? []
                : d.prices.map((p) => ({ from: p.from, amount: signed(p.amount) })),
            account_id: d.account_id,
            to_account_id: d.way === "transfer" ? d.to_account_id : null,
            category_id: d.way === "transfer" ? null : d.category_id,
            kind: d.kind,
            unit,
            every: Number(every),
            start: d.start,
            end: d.end || null,
            paused: d.paused,
            note: d.note,
          };
        }}
      >
        {(d, set) => (
          <>
            <Tabs<PlanDraft["way"]>
              id="plan-way"
              label={t("book.way")}
              value={d.way}
              onChange={(way) => set({ way })}
              choices={(["out", "in", "transfer"] as const).map((value) => ({
                value,
                label: t(`book.way.${value}`),
              }))}
            />
            <TabPanel id="plan-way" value={d.way} className="book-fields">
              <Field label={t("book.name")} hint={t("book.plan.name.hint")}>
                <input
                  value={d.name}
                  maxLength={120}
                  required
                  autoFocus={!plan}
                  onChange={(e) => set({ name: e.target.value })}
                />
              </Field>
              <div className="book-pair">
                <Field label={t(d.prices.length > 0 ? "book.plan.first-amount" : "book.amount")}>
                  <MoneyInput value={d.amount} onChange={(amount) => set({ amount })} />
                </Field>
                <Field label={t("book.plan.rhythm")}>
                  <select value={d.rhythm} onChange={(e) => set({ rhythm: e.target.value })}>
                    {rhythms.map(([unit, every]) => (
                      <option key={`${unit}:${every}`} value={`${unit}:${every}`}>
                        {rhythmText(texts, unit, every)}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label={t("book.plan.start")}>
                  <input
                    type="date"
                    required
                    value={d.start}
                    onChange={(e) => set({ start: e.target.value })}
                  />
                </Field>
                <Field label={t("book.plan.end")} hint={t("book.plan.end.hint")}>
                  <input type="date" value={d.end} onChange={(e) => set({ end: e.target.value })} />
                </Field>
                {d.end && !once(d) && (
                  <Field label={t("book.plan.last-amount")} hint={t("book.plan.last-amount.hint")}>
                    <MoneyInput
                      value={d.last_amount}
                      onChange={(last_amount) => set({ last_amount })}
                    />
                  </Field>
                )}
                <Field label={t(d.way === "transfer" ? "book.from" : "book.account")}>
                  <AccountSelect
                    value={d.account_id}
                    onChange={(account_id) => set({ account_id })}
                  />
                </Field>
                {d.way === "transfer" && (
                  <Field label={t("book.to")}>
                    <AccountSelect
                      value={d.to_account_id}
                      none={t("book.please-choose")}
                      without={d.account_id}
                      onChange={(to_account_id) => set({ to_account_id })}
                    />
                  </Field>
                )}
                {d.way !== "transfer" && (
                  <Field label={t("book.plan.kind")}>
                    <select
                      value={d.kind}
                      onChange={(e) => set({ kind: e.target.value as Plan["kind"] })}
                    >
                      {(["fixed", "installment", "estimate"] as const).map((k) => (
                        <option key={k} value={k}>
                          {t(`book.plan.kind.${k}`)}
                        </option>
                      ))}
                    </select>
                  </Field>
                )}
              </div>
              {!once(d) && <Prices prices={d.prices} change={(prices) => set({ prices })} />}
              {d.way !== "transfer" && (
                <CategoryField
                  label={t("book.category")}
                  value={d.category_id}
                  income={d.way === "in"}
                  onChange={(category_id) => set({ category_id })}
                />
              )}
              <Field label={t("book.note")}>
                <input
                  value={d.note}
                  maxLength={1000}
                  onChange={(e) => set({ note: e.target.value })}
                />
              </Field>
              <label className="book-check">
                <input
                  type="checkbox"
                  checked={d.paused}
                  onChange={(e) => set({ paused: e.target.checked })}
                />
                <span>{t("book.plan.pause")}</span>
              </label>
            </TabPanel>
          </>
        )}
      </EditForm>
    </div>
  );
}
