/** Pots: money set aside for living or for something bigger. */
import { useMemo, useState } from "react";
import {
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
  buttonLook,
} from "@basis-app/ui";
import { monthOf } from "../../shared/dates.ts";
import type { PotState } from "../../shared/model.ts";
import { workHref } from "../../shared/work.ts";
import { withBelow } from "../../shared/categories.ts";
import { bookingsHref } from "./Bookings.tsx";
import {
  AccountSelect,
  cents,
  depthStyle,
  EditForm,
  Field,
  MoneyInput,
  Titled,
} from "./fields.tsx";
import { useHousehold, useRead } from "./household.tsx";

export const usePots = () => useRead<{ pots: readonly PotState[] }>("/pots");

/** How full a pot is, or how near its goal. Says the same as the words beside it. */
export function Meter({ pot }: { readonly pot: PotState }) {
  const whole = pot.kind === "goal" ? (pot.goal ?? 0) : pot.brought + pot.planned;
  const share = whole > 0 ? Math.min(1, Math.max(0, pot.left / whole)) : 0;
  return (
    <span className="book-meter" aria-hidden="true">
      <span style={{ width: `${share * 100}%` }} />
    </span>
  );
}

/** All monthly pots together. */
function PotSums({ pots }: { readonly pots: readonly PotState[] }) {
  const { t, f } = useHousehold();
  const monthly = pots.filter((p) => p.kind === "month");
  const total = (pick: (p: PotState) => number) => monthly.reduce((s, p) => s + pick(p), 0);
  if (monthly.length === 0) return null;
  return (
    <Facts
      rows={[
        { label: t("book.pots.planned"), value: f.money(total((p) => p.planned)) },
        { label: t("book.pots.brought"), value: f.money(total((p) => p.brought)) },
        { label: t("book.pots.spent"), value: f.money(total((p) => p.spent)) },
        { label: t("book.pots.left"), value: f.money(total((p) => p.left)) },
      ]}
    />
  );
}

export function PotList({ current }: { readonly current: string | undefined }) {
  const { t, f, writes, narrow } = useHousehold();
  const { data, error } = usePots();
  const of = (kind: PotState["kind"]) => (data?.pots ?? []).filter((p) => p.kind === kind);
  return (
    <>
      <ListHead
        title={<Titled help="pots">{t("book.view.pots")}</Titled>}
        action={
          writes && (
            <a href={workHref("pots", "new")} {...buttonLook({ kind: "create" })}>
              + {t("book.pot")}
            </a>
          )
        }
      />
      {error && <Notice tone="bad">{error}</Notice>}
      {data?.pots.length === 0 && <p className="app-quiet">{t("book.pots.none")}</p>}
      {narrow && data && (
        <div className="book-page">
          <PotSums pots={data.pots} />
        </div>
      )}
      {(["month", "goal"] as const).map(
        (kind) =>
          of(kind).length > 0 && (
            <section key={kind} className="book-day">
              <SectionTitle>{t(`book.pots.${kind}`)}</SectionTitle>
              <EntryList>
                {of(kind).map((p) => (
                  <ListEntry
                    key={p.id}
                    title={p.name}
                    href={workHref("pots", p.id)}
                    current={p.id === current}
                    tag={<span className="book-money book-end">{f.money(p.left)}</span>}
                    sub={
                      <>
                        {kind === "month"
                          ? t("book.pots.left-of", {
                              whole: f.money(p.brought + p.planned),
                              spent: f.money(p.spent),
                            })
                          : p.goal !== null &&
                            t(p.reached ? "book.pots.goal-by" : "book.pots.goal-of", {
                              goal: f.money(p.goal),
                              month: p.reached ? f.month(p.reached) : "",
                            })}
                        <Meter pot={p} />
                      </>
                    }
                  />
                ))}
              </EntryList>
            </section>
          ),
      )}
    </>
  );
}

export function PotPage({ entry }: { readonly entry: string | undefined }) {
  const { t, f, today } = useHousehold();
  const { data } = usePots();
  if (!data) return <p className="book-wait">{t("book.loading")}</p>;
  if (entry === "new") return <PotForm key="new" />;
  const pot = data.pots.find((p) => p.id === entry);
  if (pot) return <PotForm key={pot.id} pot={pot} />;
  if (entry) return <Notice tone="warn">{t("book.error.not-found")}</Notice>;
  return (
    <div className="book-page book-page--form">
      <ColumnHead
        title={f.month(monthOf(today))}
        lead={t(data.pots.length > 0 ? "book.pots.lead" : "book.pots.empty")}
      />
      <PotSums pots={data.pots} />
    </div>
  );
}

interface PotDraft {
  readonly name: string;
  readonly kind: PotState["kind"];
  readonly monthly: string;
  readonly carry: boolean;
  readonly goal: string;
  readonly goal_date: string;
  readonly opening: string;
  readonly account_id: string;
  readonly categories: readonly string[];
}

function PotForm({ pot }: { readonly pot?: PotState }) {
  const { t, f, router, groups, categories, placed, today } = useHousehold();
  const saved = useMemo<PotDraft>(
    () => ({
      name: pot?.name ?? "",
      kind: pot?.kind ?? "month",
      monthly: pot ? f.plain(pot.monthly) : "",
      carry: pot?.carry ?? false,
      goal: pot?.goal ? f.plain(pot.goal) : "",
      goal_date: pot?.goal_date ?? "",
      opening: pot?.opening ? f.plain(pot.opening) : "",
      account_id: pot?.account_id ?? "",
      categories: [...(pot?.categories ?? [])].sort(),
    }),
    [pot, f],
  );
  return (
    <div className="book-page book-page--form">
      <ColumnHead
        {...(pot ? { over: t("book.pot") } : {})}
        title={pot?.name ?? t("book.pot.new")}
      />
      {pot && <PotMonth pot={pot} />}
      <EditForm<PotDraft>
        saved={saved}
        id={pot?.id}
        item={t("book.pot")}
        resource="pots"
        close={() => router.go(workHref("pots"))}
        opened={(id) => router.go(workHref("pots", id))}
        removeLabel={t("book.pot.remove")}
        invalid={(d) => d.name.trim() === "" || cents(d.monthly || "0") === null}
        toRequest={(d) => ({
          name: d.name,
          kind: d.kind,
          monthly: Math.abs(cents(d.monthly) ?? 0),
          carry: d.kind === "month" && d.carry,
          goal: d.kind === "goal" ? cents(d.goal) || null : null,
          goal_date: d.kind === "goal" && d.goal_date ? d.goal_date : null,
          opening: cents(d.opening) ?? 0,
          account_id: d.account_id || null,
          categories: d.categories.map((id) => ({ id })),
        })}
      >
        {(d, set) => (
          <>
            <Tabs<PotDraft["kind"]>
              id="pot-kind"
              label={t("book.pot.kind")}
              value={d.kind}
              onChange={(kind) => set({ kind })}
              choices={[
                { value: "month", label: t("book.pot.kind.month") },
                { value: "goal", label: t("book.pot.kind.goal") },
              ]}
            />
            <TabPanel id="pot-kind" value={d.kind} className="book-fields">
              <Field label={t("book.name")}>
                <input
                  value={d.name}
                  maxLength={80}
                  required
                  autoFocus={!pot}
                  onChange={(e) => set({ name: e.target.value })}
                />
              </Field>
              <div className="book-pair">
                <Field label={t("book.pot.monthly")}>
                  <MoneyInput value={d.monthly} onChange={(monthly) => set({ monthly })} />
                </Field>
                {d.kind === "goal" && (
                  <>
                    <Field label={t("book.pot.goal")}>
                      <MoneyInput value={d.goal} onChange={(goal) => set({ goal })} />
                    </Field>
                    <Field label={t("book.pot.goal-date")}>
                      <input
                        type="date"
                        value={d.goal_date}
                        onChange={(e) => set({ goal_date: e.target.value })}
                      />
                    </Field>
                  </>
                )}
                <Field label={t("book.pot.opening")}>
                  <MoneyInput value={d.opening} onChange={(opening) => set({ opening })} />
                </Field>
              </div>
              {d.kind === "goal" && <Pace draft={d} pot={pot} today={today} />}
              {d.kind === "month" && (
                <label className="book-check">
                  <input
                    type="checkbox"
                    checked={d.carry}
                    onChange={(e) => set({ carry: e.target.checked })}
                  />
                  <span>
                    {t("book.pot.carry")}
                    <small className="app-quiet">{t("book.pot.carry.hint")}</small>
                  </span>
                </label>
              )}
              {d.kind === "goal" && (
                <Field label={t("book.pot.account")}>
                  <AccountSelect
                    value={d.account_id}
                    none={t("book.pot.account.none")}
                    onChange={(account_id) => set({ account_id })}
                  />
                </Field>
              )}
              <section>
                <SectionTitle>{t("book.pot.categories")}</SectionTitle>
                <div className="book-choices">
                  {groups
                    .filter((g) => !g.income)
                    .map((g) => (
                      <fieldset key={g.id}>
                        <legend>{g.name}</legend>
                        {placed(g.id)
                          .filter((p) => !p.category.hidden)
                          .map(({ category: c, depth }) => (
                            <label key={c.id} className="book-check" style={depthStyle(depth)}>
                              <input
                                type="checkbox"
                                checked={d.categories.includes(c.id)}
                                onChange={(e) => {
                                  // What lies below goes along; each can be changed on its own after.
                                  const below = withBelow(categories, c.id);
                                  const others = d.categories.filter((i) => !below.has(i));
                                  set({
                                    categories: (e.target.checked
                                      ? [...others, ...below]
                                      : others
                                    ).sort(),
                                  });
                                }}
                              />
                              <span>
                                {c.name}
                                {c.pot_id && c.pot_id !== pot?.id && (
                                  <small className="app-quiet">{t("book.pot.other")}</small>
                                )}
                              </span>
                            </label>
                          ))}
                      </fieldset>
                    ))}
                </div>
              </section>
            </TabPanel>
          </>
        )}
      </EditForm>
    </div>
  );
}

/** What it takes each month to be there in time. */
function Pace({
  draft,
  pot,
  today,
}: {
  readonly draft: PotDraft;
  readonly pot?: PotState | undefined;
  readonly today: string;
}) {
  const { t, f } = useHousehold();
  const goal = cents(draft.goal);
  if (!goal || !draft.goal_date || draft.goal_date <= today) return null;
  const [y = 0, m = 0] = draft.goal_date.split("-").map(Number);
  const [ty = 0, tm = 0] = today.split("-").map(Number);
  const months = Math.max(1, (y - ty) * 12 + m - tm);
  const missing = goal - (pot ? pot.left : (cents(draft.opening) ?? 0));
  return (
    <Notice>
      {missing <= 0
        ? t("book.pot.there")
        : t("book.pot.pace", { count: months, amount: f.money(Math.ceil(missing / months)) })}
    </Notice>
  );
}

function PotMonth({ pot }: { readonly pot: PotState }) {
  const { t, f, send, writes } = useHousehold();
  const [amount, setAmount] = useState(f.plain(pot.planned));
  const [error, setError] = useState<string>();
  const save = (value: number | null) => {
    setError(undefined);
    send("POST", `/pots/${pot.id}/month`, { month: pot.month, amount: value }).then(
      () => value === null && setAmount(f.plain(pot.monthly)),
      (e: Error) => setError(e.message),
    );
  };
  const read = cents(amount);
  return (
    <Card label={f.month(pot.month)}>
      <SectionTitle>{f.month(pot.month)}</SectionTitle>
      <Facts
        framed={false}
        rows={[
          { label: t("book.pots.brought"), value: pot.brought ? f.money(pot.brought) : null },
          { label: t("book.pots.planned"), value: f.money(pot.planned) },
          {
            label: t("book.pots.spent"),
            value: pot.spent ? (
              <a href={bookingsHref({ pot: pot.id, from: `${pot.month}-01` })}>
                {f.money(pot.spent)}
              </a>
            ) : (
              f.money(0)
            ),
          },
          { label: t("book.pots.left"), value: f.money(pot.left) },
        ]}
      />
      {writes && (
        <form
          className="book-inline"
          onSubmit={(e) => {
            e.preventDefault();
            if (read !== null) save(read);
          }}
        >
          <Field label={t("book.pot.this-month")}>
            <MoneyInput value={amount} onChange={setAmount} />
          </Field>
          <Button type="submit" disabled={read === null || read === pot.planned}>
            {t("book.pot.this-month.save")}
          </Button>
          {pot.planned !== pot.monthly && (
            <Button onClick={() => save(null)}>{t("book.pot.this-month.usual")}</Button>
          )}
        </form>
      )}
      {error && <Notice tone="bad">{error}</Notice>}
    </Card>
  );
}
