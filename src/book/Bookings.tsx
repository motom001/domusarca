/** Bookings: the list with one line for each, and a form beside it that can split one into parts. */
import { useMemo, useState, type ReactNode } from "react";
import {
  Button,
  ButtonRow,
  Card,
  ColumnHead,
  Disclosure,
  EntryList,
  ListEntry,
  ListHead,
  Notice,
  SectionTitle,
  TabPanel,
  Tabs,
  Tag,
  buttonLook,
} from "@basis-app/ui";
import type { Part, Transaction } from "../../shared/model.ts";
import { splitAmount, type PartMode } from "../../shared/money.ts";
import { workHref } from "../../shared/work.ts";
import {
  AccountSelect,
  CategoryField,
  CategoryOptions,
  CategoryPicker,
  cents,
  EditForm,
  Field,
  MoneyInput,
  Titled,
} from "./fields.tsx";
import { useHousehold, useRead, type Household } from "./household.tsx";

interface Found {
  readonly count: number;
  readonly sum: number;
  /** Of split bookings, only the parts that fit the filter. */
  readonly fitting: number;
  readonly transactions: readonly Transaction[];
}
interface Suggestions {
  readonly categories: readonly { readonly id: string; readonly category_id: string }[];
  readonly purchases: readonly {
    readonly purchase: Transaction;
    readonly debit: Transaction | null;
  }[];
  readonly refunds: readonly { readonly payment: Transaction; readonly booking: Transaction }[];
  readonly transfers: readonly { readonly out: Transaction; readonly in: Transaction }[];
}

/** What a filter in the address may hold; the API has the same names. */
const FILTERS = [
  "q",
  "account",
  "category",
  "direct",
  "group",
  "pot",
  "plan",
  "from",
  "to",
  "only",
] as const;
type Filter = Partial<Record<(typeof FILTERS)[number], string>>;

export const bookingsHref = (filter: Filter, entry?: string) => {
  const query = new URLSearchParams(
    Object.entries(filter).filter((e): e is [string, string] => Boolean(e[1])),
  ).toString();
  return `${workHref("bookings", entry)}${query ? `?${query}` : ""}`;
};

const useFilter = (): Filter => {
  const { search } = useHousehold().router.useLocation();
  return useMemo(() => {
    const query = new URLSearchParams(search);
    return Object.fromEntries(FILTERS.flatMap((k) => (query.get(k) ? [[k, query.get(k)]] : [])));
  }, [search]);
};

/** What a booking is called where nobody wrote a name. */
function titleOf(household: Household, x: Transaction) {
  const { t, account } = household;
  if (x.purchase) return x.purchase.payee || x.purchase.note || x.payee;
  if (x.payee) return x.payee;
  if (x.kind === "transfer")
    return t(x.amount < 0 ? "book.transfer.out" : "book.transfer.in", {
      account: account(x.account_id)?.name ?? "",
    });
  if (x.kind !== "normal") return t(`book.kind.${x.kind}`);
  return x.note || t("book.no-payee");
}

const partName = ({ t, categoryPath }: Household, p: Part) =>
  categoryPath(p.category_id) ?? t("book.no-category");

function subOf(household: Household, x: Transaction) {
  const { t, account } = household;
  const service = account(x.account_id)?.name ?? "";
  const of = x.debit
    ? t(x.debit.state === "booked" ? "book.paid.through" : "book.paid.expected", {
        ...{ service, bank: account(x.debit.account_id)?.name ?? "" },
      })
    : service;
  if (x.purchase)
    return `${t("book.paid.by", { service: account(x.purchase.account_id)?.name ?? "" })} · ${of}`;
  if (x.kind === "transfer") return `${t("book.transfer")} · ${of}`;
  if (x.kind !== "normal") return of;
  if (x.parts.length > 1) return `${t("book.parts", { count: x.parts.length })} · ${of}`;
  return `${x.parts[0] ? partName(household, x.parts[0]) : t("book.no-category")} · ${of}`;
}

export function BookingList({ current }: { readonly current: string | undefined }) {
  const household = useHousehold();
  const { t, f, router, writes, narrow } = household;
  const filter = useFilter();
  const [limit, setLimit] = useState(100);
  const [open, setOpen] = useState<readonly string[]>([]);
  const [picked, setPicked] = useState<readonly string[] | null>(null);
  const set = (change: Filter) => {
    setLimit(100);
    router.go(bookingsHref({ ...filter, ...change }, current), true);
  };
  const query = new URLSearchParams(Object.entries(filter) as [string, string][]);
  query.set("limit", String(limit));
  const { data, error } = useRead<Found>(`/transactions?${query.toString()}`);
  const review = useReview();
  const filtered = Object.keys(filter).length > 0;
  const days = new Map<string, Transaction[]>();
  const shown = data?.transactions ?? [];
  for (const x of shown) days.set(x.date, [...(days.get(x.date) ?? []), x]);
  return (
    <>
      <ListHead
        title={<Titled help="bookings">{t("book.view.bookings")}</Titled>}
        action={
          writes && (
            <a href={bookingsHref(filter, "new")} {...buttonLook({ kind: "create" })}>
              + {t("book.booking")}
            </a>
          )
        }
      />
      <div className="book-filter">
        <select
          aria-label={t("book.account")}
          value={filter.account ?? ""}
          onChange={(e) => set({ account: e.target.value })}
        >
          <option value="">{t("book.all-accounts")}</option>
          {household.accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
        <select
          aria-label={t("book.category")}
          value={
            filter.only
              ? `only:${filter.only}`
              : filter.group
                ? `group:${filter.group}`
                : (filter.category ?? "")
          }
          onChange={({ target: { value } }) => {
            const [, kind, rest] = /^(only|group):(.*)$/u.exec(value) ?? [];
            set({
              ...{ category: "", direct: "", group: "", only: "" },
              ...{ [kind ?? "category"]: rest ?? value },
            });
          }}
        >
          <option value="">{t("book.all-categories")}</option>
          {["uncategorised", "entered", "split", "owed"].map((o) => (
            <option key={o} value={`only:${o}`}>
              {t(`book.only.${o}`)}
            </option>
          ))}
          <CategoryOptions group={(name) => t("book.group.all", { name })} />
        </select>
      </div>
      {error && <Notice tone="bad">{error}</Notice>}
      {writes && shown.length > 1 && picked === null && (
        <ButtonRow>
          <Button small onClick={() => setPicked([])}>
            {t("book.pick")}
          </Button>
        </ButtonRow>
      )}
      {picked !== null && (
        <Picked
          rows={shown.filter((x) => picked.includes(x.id))}
          all={() => setPicked(shown.map((x) => x.id))}
          count={shown.length}
          end={() => setPicked(null)}
        />
      )}
      {data && filtered && (
        <div className="book-found">
          <span>
            {filter.q && `„${filter.q}“ · `}
            {t("book.found", { count: data.count })} · {f.signed(data.sum)}
            {data.fitting !== data.sum &&
              ` · ${t("book.found.fitting", { amount: f.signed(data.fitting) })}`}
            {filter.direct && ` · ${t("book.found.direct")}`}
            {(filter.from ?? filter.to) &&
              ` · ${filter.from ? f.fullDay(filter.from) : ""} – ${filter.to ? f.fullDay(filter.to) : ""}`}
            {filter.pot && ` · ${t("book.found.pot")}`}
            {filter.plan && ` · ${t("book.found.plan")}`}
          </span>
          <Button small onClick={() => router.go(workHref("bookings", current), true)}>
            {t("book.filter.clear")}
          </Button>
        </div>
      )}
      {narrow && !filtered && review.count > 0 && (
        <p className="book-found">
          <a href={workHref("bookings", "review")}>
            {t("book.review.link", { count: review.count })}
          </a>
        </p>
      )}
      {data?.count === 0 && (
        <p className="app-quiet">{t(filtered ? "book.bookings.nothing" : "book.bookings.none")}</p>
      )}
      {[...days].map(([day, list]) => (
        <section key={day} className="book-day">
          <SectionTitle>{f.weekday(day)}</SectionTitle>
          <EntryList>
            {list.map((x) => {
              const split = x.parts.length > 1;
              const unfolded = open.includes(x.id);
              if (picked !== null)
                return (
                  <li key={x.id} className="book-pick">
                    <label>
                      <input
                        type="checkbox"
                        checked={picked.includes(x.id)}
                        onChange={(e) =>
                          setPicked(
                            e.target.checked
                              ? [...picked, x.id]
                              : picked.filter((id) => id !== x.id),
                          )
                        }
                      />
                      <span>
                        {titleOf(household, x)}
                        <small className="app-quiet">{subOf(household, x)}</small>
                      </span>
                      <span className="book-money">{f.signed(x.amount)}</span>
                    </label>
                  </li>
                );
              return [
                <ListEntry
                  key={x.id}
                  title={titleOf(household, x)}
                  current={current === (x.purchase?.id ?? x.id)}
                  href={bookingsHref(filter, x.purchase?.id ?? x.id)}
                  sub={
                    <>
                      {subOf(household, x)}
                      {x.note && x.payee && ` · ${x.note}`}
                    </>
                  }
                  tag={
                    <>
                      {x.state === "entered" && <Tag small>{t("book.entered")}</Tag>}
                      <span className="book-money book-end">{f.signed(x.amount)}</span>
                    </>
                  }
                />,
                split && (
                  <li key={`${x.id}+`} className="book-parts">
                    <Disclosure
                      shape="row"
                      open={unfolded}
                      controls={`parts-${x.id}`}
                      onToggle={() =>
                        setOpen((o) => (unfolded ? o.filter((i) => i !== x.id) : [...o, x.id]))
                      }
                    >
                      {t(unfolded ? "book.parts.hide" : "book.parts.show")}
                    </Disclosure>
                    <ul id={`parts-${x.id}`} className="book-rows" hidden={!unfolded}>
                      {x.parts.map((p) => (
                        <li key={p.id}>
                          <span className="book-rows__name">
                            {partName(household, p)}
                            {p.note && <span className="app-quiet"> · {p.note}</span>}
                          </span>
                          {p.mode === "percent" && p.share !== null && (
                            <span className="app-quiet">{f.percent(p.share)}</span>
                          )}
                          <span className="book-money">{f.signed(p.amount)}</span>
                        </li>
                      ))}
                    </ul>
                  </li>
                ),
              ];
            })}
          </EntryList>
        </section>
      ))}
      {data && data.count > data.transactions.length && (
        <ButtonRow>
          <Button onClick={() => setLimit((l) => Math.min(1000, l + 200))}>{t("book.more")}</Button>
        </ButtonRow>
      )}
    </>
  );
}

/** What happens with the ticked bookings: one category for all, or away with them. */
function Picked({
  rows,
  all,
  count,
  end,
}: {
  readonly rows: readonly Transaction[];
  readonly all: () => void;
  readonly count: number;
  readonly end: () => void;
}) {
  const { t, f, send } = useHousehold();
  const [category, setCategory] = useState<string | null>(null);
  const [error, setError] = useState<string>();
  const act = (path: string, items: unknown) => {
    setError(undefined);
    send("POST", path, { items }).then(end, (e: Error) => setError(e.message));
  };
  // Transfers and balances have no category.
  const sortable = rows.filter((x) => x.kind === "normal");
  const sum = rows.reduce((s, x) => s + x.amount, 0);
  return (
    <section className="book-picked" aria-label={t("book.pick.title")}>
      <div className="book-found">
        <span role="status">
          {t("book.pick.count", { count: rows.length })}
          {rows.length > 0 && ` · ${f.signed(sum)}`}
        </span>
        <span className="book-inline">
          <Button small disabled={rows.length === count} onClick={all}>
            {t("book.pick.all", { count })}
          </Button>
          <Button small onClick={end}>
            {t("book.pick.end")}
          </Button>
        </span>
      </div>
      {rows.length > 0 && (
        <>
          <CategoryField
            label={t("book.pick.category")}
            value={category}
            income={sum > 0}
            onChange={setCategory}
          />
          {sortable.length < rows.length && <p className="app-quiet">{t("book.pick.transfers")}</p>}
          <ButtonRow>
            <Button
              onClick={() =>
                act(
                  "/transactions/remove",
                  rows.map((x) => ({ id: x.id })),
                )
              }
            >
              {t("book.pick.remove", { count: rows.length })}
            </Button>
            <Button
              kind="primary"
              disabled={category === null || sortable.length === 0}
              onClick={() =>
                act(
                  "/transactions/categorise",
                  sortable.map((x) => ({ id: x.id, category_id: category })),
                )
              }
            >
              {t("book.pick.go", { count: sortable.length })}
            </Button>
          </ButtonRow>
        </>
      )}
      {error && <Notice tone="bad">{error}</Notice>}
    </section>
  );
}

/** The fields belong to the tab above them; a transfer that is there already has no tabs. */
function UnderTabs({
  way,
  children,
}: {
  readonly way: string | undefined;
  readonly children: ReactNode;
}) {
  return way === undefined ? (
    children
  ) : (
    <TabPanel id="way" value={way} className="book-fields">
      {children}
    </TabPanel>
  );
}

function useReview() {
  const { data } = useRead<Suggestions>("/suggestions");
  const { data: open } = useRead<Found>("/transactions?only=uncategorised&limit=100");
  return {
    suggestions: data,
    open,
    count:
      (data?.transfers.length ?? 0) +
      (data?.purchases.length ?? 0) +
      (data?.refunds.length ?? 0) +
      (open?.count ?? 0),
  };
}

export function BookingPage({ entry }: { readonly entry: string | undefined }) {
  if (entry === undefined || entry === "review") return <Review />;
  if (entry === "new") return <BookingForm key="new" />;
  return <OpenBooking id={entry} key={entry} />;
}

/** What waits to be looked at. Proposals are only taken over when somebody says so. */
function Review() {
  const household = useHousehold();
  const { t, f, send, writes, category, account } = household;
  const { suggestions, open, count } = useReview();
  const [error, setError] = useState<string>();
  if (!suggestions || !open) return <p className="book-wait">{t("book.loading")}</p>;
  const proposed = new Map(suggestions.categories.map((s) => [s.id, s.category_id]));
  const act = (path: string, body: unknown) => () => {
    setError(undefined);
    send("POST", path, body).catch((e: Error) => setError(e.message));
  };
  return (
    <div className="book-page">
      <ColumnHead
        title={<Titled help="proposals">{t("book.review")}</Titled>}
        lead={t(count > 0 ? "book.review.lead" : "book.review.none")}
      />
      {error && <Notice tone="bad">{error}</Notice>}
      {suggestions.purchases.length > 0 && (
        <Card label={t("book.review.purchases")}>
          <SectionTitle
            action={
              writes && suggestions.purchases.length > 1 ? (
                <Button
                  small
                  onClick={act("/transactions/purchases", {
                    purchases: suggestions.purchases.map((p) => ({ id: p.purchase.id })),
                  })}
                >
                  {t("book.review.purchases.all", { count: suggestions.purchases.length })}
                </Button>
              ) : undefined
            }
          >
            {t("book.review.purchases")}
          </SectionTitle>
          <p className="app-quiet">{t("book.review.purchases.lead")}</p>
          <ul className="book-rows">
            {suggestions.purchases.map(({ purchase, debit }) => (
              <li key={purchase.id}>
                <span className="book-rows__day">{f.shortDay(purchase.date)}</span>
                <span className="book-rows__name">
                  <a href={workHref("bookings", purchase.id)}>{titleOf(household, purchase)}</a>
                  <span className="app-quiet">
                    {` · ${account(purchase.account_id)?.name ?? ""}`}
                    {debit &&
                      `, ${account(debit.account_id)?.name ?? ""} ${f.shortDay(debit.date)}`}
                  </span>
                </span>
                <span className="book-money">{f.signed(purchase.amount)}</span>
                {writes && (
                  <Button
                    small
                    onClick={act("/transactions/purchases", { purchases: [{ id: purchase.id }] })}
                  >
                    {t("book.review.join")}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
      {suggestions.refunds.length > 0 && (
        <Card label={t("book.review.refunds")}>
          <SectionTitle>
            <Titled help="refunds">{t("book.review.refunds")}</Titled>
          </SectionTitle>
          <p className="app-quiet">{t("book.review.refunds.lead")}</p>
          <ul className="book-rows">
            {suggestions.refunds.map(({ payment, booking }) => (
              <li key={booking.id}>
                <span className="book-rows__day">{f.shortDay(booking.date)}</span>
                <span className="book-rows__name">
                  <a href={workHref("bookings", booking.id)}>{titleOf(household, booking)}</a>
                  <span className="app-quiet">
                    {" · "}
                    {t("book.refund.for", {
                      ...{ name: titleOf(household, payment), day: f.shortDay(payment.date) },
                    })}
                  </span>
                </span>
                <span className="book-money">{f.signed(booking.amount)}</span>
                {writes && (
                  <Button
                    small
                    onClick={act(`/transactions/${payment.id}/refunds`, { booking: booking.id })}
                  >
                    {t("book.review.join")}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
      {suggestions.transfers.length > 0 && (
        <Card label={t("book.review.transfers")}>
          <SectionTitle>{t("book.review.transfers")}</SectionTitle>
          <ul className="book-rows">
            {suggestions.transfers.map((p) => (
              <li key={p.out.id}>
                <span className="book-rows__day">{f.shortDay(p.out.date)}</span>
                <span className="book-rows__name">
                  {t("book.review.transfer", {
                    from: account(p.out.account_id)?.name ?? "",
                    to: account(p.in.account_id)?.name ?? "",
                  })}
                </span>
                <span className="book-money">{f.money(p.in.amount)}</span>
                {writes && (
                  <Button small onClick={act(`/transactions/${p.out.id}/pair`, { other: p.in.id })}>
                    {t("book.review.join")}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
      {open.count > 0 && (
        <Card label={t("book.only.uncategorised")}>
          <SectionTitle
            action={
              writes && suggestions.categories.length > 1 ? (
                <Button
                  small
                  onClick={act("/transactions/categorise", { items: suggestions.categories })}
                >
                  {t("book.review.all", { count: suggestions.categories.length })}
                </Button>
              ) : undefined
            }
          >
            {t("book.only.uncategorised")}
          </SectionTitle>
          <ul className="book-rows">
            {open.transactions.map((x) => {
              const proposal = category(proposed.get(x.id) ?? null);
              return (
                <li key={x.id}>
                  <span className="book-rows__day">{f.shortDay(x.date)}</span>
                  <span className="book-rows__name">
                    <a href={workHref("bookings", x.id)}>{titleOf(household, x)}</a>
                  </span>
                  <span className="book-money">{f.signed(x.amount)}</span>
                  {writes && proposal && (
                    <Button
                      small
                      onClick={act("/transactions/categorise", {
                        items: [{ id: x.id, category_id: proposal.id }],
                      })}
                    >
                      {t("book.review.take", { name: proposal.name })}
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
      )}
    </div>
  );
}

function OpenBooking({ id }: { readonly id: string }) {
  const { t } = useHousehold();
  const { data, error } = useRead<Transaction>(`/transactions/${id}`);
  if (error) return <Notice tone="warn">{error}</Notice>;
  if (!data) return <p className="book-wait">{t("book.loading")}</p>;
  return <BookingForm booking={data} />;
}

export interface PartDraft {
  readonly category_id: string | null;
  readonly mode: PartMode;
  /** What stands in the field: an amount or a percentage. */
  readonly value: string;
  readonly note: string;
}
interface BookingDraft {
  readonly way: "out" | "in" | "transfer";
  readonly amount: string;
  readonly payee: string;
  readonly date: string;
  readonly account_id: string;
  readonly to_account_id: string;
  readonly note: string;
  readonly booked: boolean;
  readonly category_id: string | null;
  /** Something of it comes back: how much, and from whom. */
  readonly back: boolean;
  readonly owed: string;
  readonly owed_by: string;
  /** Empty for a booking in one piece. */
  readonly parts: readonly PartDraft[];
}

const owedOf = (d: BookingDraft) => Math.abs(cents(d.owed) ?? 0);

type Split = Pick<BookingDraft, "amount" | "way" | "parts">;

const signOf = (d: Split) => (d.way === "in" ? 1 : -1);

/** The parts with their cents, or why they do not fit. */
function split(d: Split) {
  const total = cents(d.amount);
  if (total === null) return "empty";
  const parts = d.parts.map((p) => {
    const value = p.mode === "rest" ? null : cents(p.value);
    return p.mode === "percent"
      ? { mode: p.mode, share: value ?? 0 }
      : { mode: p.mode, amount: signOf(d) * (value ?? 0) };
  });
  return splitAmount(signOf(d) * total, parts);
}

function BookingForm({ booking }: { readonly booking?: Transaction }) {
  const household = useHousehold();
  const { t, f, router, today, accounts, account, category, narrow } = household;
  const filter = useFilter();
  // On the way only the amount matters, and what a tap can bring along.
  const quick = !booking && narrow;
  const [more, setMore] = useState(false);
  const { data: known } = useRead<{
    payees: readonly UsedName[];
  }>("/payees");
  const first = accounts.find((a) => a.everyday && !a.closed) ?? accounts[0];
  const saved = useMemo<BookingDraft>(() => {
    if (!booking)
      return {
        ...{ way: "out", amount: "", payee: "", date: today, note: "", booked: false },
        ...{ account_id: first?.id ?? "", to_account_id: "", category_id: null, parts: [] },
        ...{ back: false, owed: "", owed_by: "" },
      };
    const { parts } = booking;
    return {
      way: booking.kind === "transfer" ? "transfer" : booking.amount > 0 ? "in" : "out",
      amount: f.plain(Math.abs(booking.amount)),
      payee: booking.payee,
      date: booking.date,
      account_id: booking.account_id,
      to_account_id: "",
      note: booking.note,
      booked: booking.state === "booked",
      back: booking.owed !== null,
      owed: booking.owed === null ? "" : f.plain(booking.owed),
      owed_by: booking.owed_by,
      category_id: parts.length === 1 ? (parts[0]?.category_id ?? null) : null,
      parts:
        parts.length > 1
          ? parts.map((p) => ({
              category_id: p.category_id,
              mode: p.mode,
              note: p.note,
              value:
                p.mode === "rest"
                  ? ""
                  : p.mode === "percent"
                    ? f.number(p.share ?? 0)
                    : f.plain(Math.abs(p.amount)),
            }))
          : [],
    };
  }, [booking, f, first?.id, today]);
  if (accounts.length === 0) return <Notice>{t("book.overview.empty")}</Notice>;
  const back = () => router.go(bookingsHref(filter));
  const fixed = booking !== undefined && booking.kind !== "normal";
  const toRequest = (d: BookingDraft) => {
    const amount = cents(d.amount) ?? 0;
    const signed =
      booking?.kind === "transfer" ? Math.sign(booking.amount) * amount : signOf(d) * amount;
    const parts =
      d.parts.length > 0
        ? d.parts.map((p) => ({
            category_id: p.category_id,
            mode: p.mode,
            note: p.note,
            ...(p.mode === "amount" ? { amount: signOf(d) * (cents(p.value) ?? 0) } : {}),
            ...(p.mode === "percent" ? { share: cents(p.value) ?? 0 } : {}),
          }))
        : d.category_id
          ? [{ category_id: d.category_id, mode: "rest" }]
          : [];
    return {
      amount: signed,
      date: d.date,
      payee: d.payee,
      note: d.note,
      account_id: d.account_id,
      // Cash needs no bank to confirm it.
      state: d.booked || account(d.account_id)?.kind === "cash" ? "booked" : "entered",
      ...(fixed || d.way === "transfer" ? {} : { parts }),
      ...(fixed || d.way === "transfer"
        ? {}
        : d.back && d.way === "out"
          ? { owed: owedOf(d), owed_by: d.owed_by }
          : { owed: null, owed_by: "" }),
      ...(!booking && d.way === "transfer" ? { to_account_id: d.to_account_id } : {}),
    };
  };
  return (
    <div className="book-page book-page--form">
      <ColumnHead
        {...(booking ? { over: t("book.booking") } : {})}
        title={
          booking ? (
            titleOf(household, booking)
          ) : (
            <Titled help="enter">{t("book.booking.new")}</Titled>
          )
        }
        {...(booking ? { lead: f.fullDay(booking.date) } : {})}
      />
      {booking?.debit && <DebitNote id={booking.id} debit={booking.debit} />}
      {booking?.plan_id && <PlanLink booking={booking} />}
      {booking && <RefundNote booking={booking} />}
      <EditForm<BookingDraft>
        saved={saved}
        id={booking?.id}
        item={t("book.booking")}
        {...(booking ? {} : { mainLabel: t("book.booking.enter") })}
        resource="transactions"
        toRequest={toRequest}
        close={back}
        removeLabel={t("book.booking.remove")}
        invalid={(d) =>
          cents(d.amount) === null ||
          (d.back && d.way === "out" && !(owedOf(d) > 0 && owedOf(d) <= (cents(d.amount) ?? 0))) ||
          !d.date ||
          (d.parts.length > 0 && typeof split(d) === "string") ||
          (!booking && d.way === "transfer" && !d.to_account_id)
        }
      >
        {(d, set) => {
          const usual = known?.payees.find((p) => p.name === d.payee)?.category_id;
          return (
            <>
              {!fixed && (
                <Tabs<BookingDraft["way"]>
                  id="way"
                  label={t("book.way")}
                  value={d.way}
                  onChange={(way) => set({ way })}
                  choices={(booking
                    ? (["out", "in"] as const)
                    : (["out", "in", "transfer"] as const)
                  ).map((value) => ({ value, label: t(`book.way.${value}`) }))}
                />
              )}
              <UnderTabs way={fixed ? undefined : d.way}>
                <Field label={t("book.amount")}>
                  <MoneyInput
                    className="book-input-large"
                    value={d.amount}
                    autoFocus={!booking}
                    onChange={(amount) => set({ amount })}
                  />
                </Field>
                {quick && d.way !== "transfer" && (
                  <Taps
                    label={t("book.quick.names")}
                    choices={oftenUsed(known?.payees ?? [], d.way === "in").map((p) => ({
                      ...{ id: p.name, name: p.name },
                      pick: () =>
                        set({
                          payee: p.name,
                          ...(d.parts.length === 0 && p.category_id
                            ? { category_id: p.category_id }
                            : {}),
                          ...(account(p.account_id)?.closed === false
                            ? { account_id: p.account_id }
                            : {}),
                        }),
                    }))}
                    value={d.payee}
                  />
                )}
                {d.way !== "transfer" && (
                  <Field label={t(d.way === "in" ? "book.payee.in" : "book.payee")}>
                    <input
                      value={d.payee}
                      list="payees"
                      maxLength={200}
                      autoComplete="off"
                      onChange={(e) => {
                        const payee = e.target.value;
                        const hit = known?.payees.find((p) => p.name === payee);
                        // The usual category comes along, but never over one that was chosen.
                        set({
                          payee,
                          ...(hit?.category_id && !d.category_id && d.parts.length === 0
                            ? { category_id: hit.category_id }
                            : {}),
                        });
                      }}
                    />
                    <datalist id="payees">
                      {known?.payees.map((p) => (
                        <option key={p.name} value={p.name} />
                      ))}
                    </datalist>
                  </Field>
                )}
                {!fixed && d.way !== "transfer" && (
                  <>
                    {d.parts.length === 0 ? (
                      <CategoryField
                        label={t("book.category")}
                        value={d.category_id}
                        suggested={usual}
                        income={d.way === "in"}
                        onChange={(category_id) => set({ category_id })}
                      />
                    ) : (
                      <PartsEditor draft={d} set={set} />
                    )}
                    {quick && d.parts.length === 0 && (
                      <Taps
                        label={t("book.quick.categories")}
                        choices={oftenSorted(known?.payees ?? [], d.way === "in").flatMap((id) => {
                          const c = category(id);
                          return c && !c.hidden
                            ? [{ id, name: c.name, pick: () => set({ category_id: id }) }]
                            : [];
                        })}
                        value={d.category_id}
                      />
                    )}
                    {d.parts.length === 0 && (!quick || more) && (
                      <ButtonRow>
                        <Button
                          onClick={() =>
                            set({
                              parts: [
                                { category_id: null, mode: "percent", value: "", note: "" },
                                { category_id: d.category_id, mode: "rest", value: "", note: "" },
                              ],
                            })
                          }
                        >
                          {t("book.split")}
                        </Button>
                      </ButtonRow>
                    )}
                  </>
                )}
                {quick && d.way !== "transfer" && (
                  <Disclosure shape="row" open={more} onToggle={() => setMore(!more)}>
                    {t("book.quick.more", {
                      account: account(d.account_id)?.name ?? "",
                      day: d.date === today ? t("book.quick.today") : f.day(d.date),
                    })}
                  </Disclosure>
                )}
                {(!quick || more || d.way === "transfer") && (
                  <>
                    <div className="book-pair">
                      <Field
                        label={t(d.way === "transfer" && !booking ? "book.from" : "book.account")}
                      >
                        <AccountSelect
                          value={d.account_id}
                          onChange={(account_id) => set({ account_id })}
                        />
                      </Field>
                      {d.way === "transfer" && !booking ? (
                        <Field label={t("book.to")}>
                          <AccountSelect
                            value={d.to_account_id}
                            none={t("book.please-choose")}
                            without={d.account_id}
                            onChange={(to_account_id) => set({ to_account_id })}
                          />
                        </Field>
                      ) : null}
                      <Field label={t("book.day")}>
                        <input
                          type="date"
                          required
                          value={d.date}
                          onChange={(e) => set({ date: e.target.value })}
                        />
                      </Field>
                    </div>
                    <Field label={t("book.note")}>
                      <input
                        value={d.note}
                        maxLength={1000}
                        onChange={(e) => set({ note: e.target.value })}
                      />
                    </Field>
                    {!fixed && d.way === "out" && (
                      <>
                        <label className="book-check">
                          <input
                            type="checkbox"
                            checked={d.back}
                            onChange={(e) =>
                              set({
                                back: e.target.checked,
                                ...(e.target.checked && d.owed === "" ? { owed: d.amount } : {}),
                              })
                            }
                          />
                          <span>
                            {t("book.owed")}
                            <small className="app-quiet">{t("book.owed.hint")}</small>
                          </span>
                        </label>
                        {d.back && (
                          <div className="book-pair">
                            <Field label={t("book.owed.amount")}>
                              <MoneyInput value={d.owed} onChange={(owed) => set({ owed })} />
                            </Field>
                            <Field label={t("book.owed.by")}>
                              <input
                                value={d.owed_by}
                                maxLength={80}
                                autoComplete="off"
                                onChange={(e) => set({ owed_by: e.target.value })}
                              />
                            </Field>
                          </div>
                        )}
                      </>
                    )}
                    {account(d.account_id)?.kind !== "cash" && !fixed && (
                      <label className="book-check">
                        <input
                          type="checkbox"
                          checked={d.booked}
                          onChange={(e) => set({ booked: e.target.checked })}
                        />
                        <span>
                          {t("book.booked")}
                          <small className="app-quiet">{t("book.booked.hint")}</small>
                        </span>
                      </label>
                    )}
                  </>
                )}
              </UnderTabs>
            </>
          );
        }}
      </EditForm>
      {booking && <RuleLink booking={booking} />}
      {booking && (
        <p className="book-foot">
          {t(`book.source.${booking.source}`)}
          {booking.created_by && ` ${t("book.by", { name: booking.created_by })}`}
        </p>
      )}
    </div>
  );
}

/** A purchase through a payment service: when the bank was charged, and the way to part the two. */
function DebitNote({
  id,
  debit,
}: {
  readonly id: string;
  readonly debit: NonNullable<Transaction["debit"]>;
}) {
  const { t, f, account, send, writes } = useHousehold();
  const [error, setError] = useState<string>();
  return (
    <>
      <Notice>
        {t(debit.state === "booked" ? "book.paid.note" : "book.paid.note.expected", {
          ...{ bank: account(debit.account_id)?.name ?? "", day: f.fullDay(debit.date) },
        })}
      </Notice>
      {error && <Notice tone="bad">{error}</Notice>}
      {writes && (
        <ButtonRow>
          <Button
            onClick={() => {
              setError(undefined);
              send("DELETE", `/transactions/${id}/debit`).catch((e: Error) => setError(e.message));
            }}
          >
            {t("book.paid.part")}
          </Button>
        </ButtonRow>
      )}
    </>
  );
}

interface UsedName {
  readonly name: string;
  readonly category_id: string | null;
  readonly account_id: string;
  readonly income: boolean;
  /** In the last months, without planned payments. */
  readonly uses: number;
}
const TAPS = 6;
const oftenUsed = (names: readonly UsedName[], income: boolean) =>
  names
    .filter((p) => p.income === income && p.uses > 1)
    .sort((a, b) => b.uses - a.uses)
    .slice(0, TAPS);
function oftenSorted(names: readonly UsedName[], income: boolean) {
  const uses = new Map<string, number>();
  for (const p of names)
    if (p.income === income && p.category_id && p.uses > 0)
      uses.set(p.category_id, (uses.get(p.category_id) ?? 0) + p.uses);
  return [...uses]
    .sort((a, b) => b[1] - a[1])
    .slice(0, TAPS)
    .map(([id]) => id);
}

/** What is used most, one tap each. */
function Taps({
  label,
  choices,
  value,
}: {
  readonly label: string;
  readonly choices: readonly {
    readonly id: string;
    readonly name: string;
    readonly pick: () => void;
  }[];
  readonly value: string | null;
}) {
  return choices.length === 0 ? null : (
    <div className="book-taps" role="group" aria-label={label}>
      {choices.map((c) => (
        <Button key={c.id} small aria-pressed={c.id === value} onClick={c.pick}>
          <span>{c.name}</span>
        </Button>
      ))}
    </div>
  );
}

/** What came back for a payment, or which payment a booking belongs to, with the way to join and part them. */
function RefundNote({ booking: b }: { readonly booking: Transaction }) {
  const household = useHousehold();
  const { t, f, send, writes } = household;
  const incoming = b.kind === "normal" && b.amount > 0;
  const { data } = useRead<Found>(
    incoming && !b.refunds_id ? "/transactions?only=owed&limit=200" : null,
  );
  const { data: paid } = useRead<Transaction>(
    b.refunds_id ? `/transactions/${b.refunds_id}` : null,
  );
  const [chosen, setChosen] = useState("");
  const [error, setError] = useState<string>();
  const act = (method: "POST" | "PATCH" | "DELETE", path: string, body?: unknown) => () => {
    setError(undefined);
    send(method, `/transactions/${path}`, body).catch((e: Error) => setError(e.message));
  };
  const say = (x: Transaction) => ({ name: titleOf(household, x), day: f.shortDay(x.date) });
  const bad = error && <Notice tone="bad">{error}</Notice>;
  if (b.refunds_id && paid)
    return (
      <>
        <Notice>
          {t("book.refund.is")}{" "}
          <a href={workHref("bookings", paid.id)}>{t("book.refund.for", say(paid))}</a>
        </Notice>
        {writes && (
          <ButtonRow>
            <Button onClick={act("DELETE", `${b.id}/refund`)}>{t("book.paid.part")}</Button>
          </ButtonRow>
        )}
        {bad}
      </>
    );
  if (incoming && !b.refunds_id && writes && data && data.count > 0)
    return (
      <div className="book-inline">
        <Field label={t("book.refund.belongs")}>
          <select value={chosen} onChange={(e) => setChosen(e.target.value)}>
            <option value="">{t("book.refund.none")}</option>
            {data.transactions.map((x) => (
              <option key={x.id} value={x.id}>
                {`${titleOf(household, x)}, ${f.shortDay(x.date)}, ${f.money(x.owed ?? 0)}`}
              </option>
            ))}
          </select>
        </Field>
        <Button disabled={!chosen} onClick={act("POST", `${chosen}/refunds`, { booking: b.id })}>
          {t("book.review.join")}
        </Button>
        {bad}
      </div>
    );
  if (b.owed === null) return null;
  const received = b.refunds.reduce((s, r) => s + r.amount, 0);
  const left = b.owed - received;
  return (
    <>
      <Notice tone={left > 0 ? "info" : "good"}>
        {left > 0
          ? t(b.owed_by ? "book.refund.open.from" : "book.refund.open", {
              ...{ amount: f.money(left), from: b.owed_by },
            })
          : t("book.refund.done", { amount: f.money(received) })}
        {b.refunds.map((r) => (
          <span key={r.id}>
            {" "}
            <a href={workHref("bookings", r.id)}>
              {t("book.refund.got", { amount: f.money(r.amount), day: f.shortDay(r.date) })}
            </a>
          </span>
        ))}
      </Notice>
      {left > 0 && writes && (
        <ButtonRow>
          <Button onClick={act("PATCH", b.id, { owed: received || null })}>
            {t("book.refund.off")}
          </Button>
        </ButtonRow>
      )}
      {bad}
    </>
  );
}

/** Which rule sorted this booking, or the way to make one from it. */
function RuleLink({ booking }: { readonly booking: Transaction }) {
  const { t, rules, writes } = useHousehold();
  const rule = rules.find((r) => r.id === booking.rule_id);
  if (rule)
    return (
      <Notice>
        {t("book.rule.did")} <a href={workHref("settings", `rule-${rule.id}`)}>{rule.words}</a>
      </Notice>
    );
  const sorted = booking.kind === "normal" && booking.parts.some((p) => p.category_id);
  return writes && sorted && (booking.payee || booking.note) ? (
    <ButtonRow>
      <a href={`${workHref("settings", "rule-new")}?from=${booking.id}`} {...buttonLook()}>
        {t("book.rule.make")}
      </a>
    </ButtonRow>
  ) : null;
}

function PlanLink({ booking }: { readonly booking: Transaction }) {
  const { t, plans } = useHousehold();
  const plan = plans.find((p) => p.id === booking.plan_id);
  return plan ? <Notice>{t("book.booking.plan", { name: plan.name })}</Notice> : null;
}

/** The parts of one booking in euros, percent or as the rest, always with what is still open. */
export function PartsEditor({
  draft,
  set,
  status,
}: {
  readonly draft: Split;
  readonly set: (change: Partial<Pick<BookingDraft, "parts" | "category_id">>) => void;
  /** Instead of how much of the amount is still open. */
  readonly status?: string;
}) {
  const { t, f } = useHousehold();
  const { parts } = draft;
  const total = cents(draft.amount) ?? 0;
  const result = split(draft);
  const change = (at: number, next: Partial<PartDraft>) =>
    set({ parts: parts.map((p, i) => (i === at ? { ...p, ...next } : p)) });
  const given = parts.reduce((sum, p) => {
    const value = cents(p.value) ?? 0;
    return (
      sum +
      (p.mode === "amount"
        ? value
        : p.mode === "percent"
          ? Math.round((total * value) / 10_000)
          : 0)
    );
  }, 0);
  const left = total - given;
  return (
    <section className="book-split" aria-label={t("book.split.title")}>
      <SectionTitle
        action={
          <Button
            small
            onClick={() => set({ parts: [], category_id: parts[0]?.category_id ?? null })}
          >
            {t("book.split.end")}
          </Button>
        }
      >
        <Titled help="split">{t("book.split.title")}</Titled>
      </SectionTitle>
      {parts.map((p, i) => {
        const amount = typeof result === "string" ? null : result[i];
        const name = t("book.split.part", { nr: i + 1 });
        return (
          // The order never changes while typing, and a part has no name of its own yet.
          <div key={i} className="book-split__part">
            <div className="book-split__category">
              <CategoryPicker
                label={`${name}: ${t("book.category")}`}
                value={p.category_id}
                income={draft.way === "in"}
                onChange={(category_id) => change(i, { category_id })}
              />
            </div>
            {p.mode === "rest" ? (
              <span className="book-split__rest">{t("book.split.rest")}</span>
            ) : (
              <MoneyInput
                label={`${name}: ${t(p.mode === "percent" ? "book.split.share" : "book.amount")}`}
                value={p.value}
                percent={p.mode === "percent"}
                onChange={(value) => change(i, { value })}
              />
            )}
            <select
              aria-label={`${name}: ${t("book.split.mode")}`}
              value={p.mode}
              onChange={(e) => change(i, { mode: e.target.value as PartMode })}
            >
              <option value="percent">%</option>
              <option value="amount">€</option>
              <option
                value="rest"
                disabled={p.mode !== "rest" && parts.some((q) => q.mode === "rest")}
              >
                {t("book.split.rest")}
              </option>
            </select>
            <span className="book-money book-split__sum">
              {amount === null || amount === undefined ? "–" : f.money(Math.abs(amount))}
            </span>
            <Button
              aria-label={t("book.split.remove", { nr: i + 1 })}
              title={t("book.split.remove", { nr: i + 1 })}
              onClick={() => {
                const rest = parts.filter((_, j) => j !== i);
                set(
                  rest.length > 1
                    ? { parts: rest }
                    : { parts: [], category_id: rest[0]?.category_id ?? null },
                );
              }}
            >
              ×
            </Button>
          </div>
        );
      })}
      <div className="book-found">
        <span role="status">
          {status !== undefined
            ? status
            : typeof result !== "string"
              ? t("book.split.fits")
              : total === 0
                ? t("book.split.amount-first")
                : left < 0
                  ? t("book.split.over", { amount: f.money(-left) })
                  : t("book.split.open", { amount: f.money(left) })}
        </span>
        <Button
          kind="create"
          onClick={() =>
            set({ parts: [...parts, { category_id: null, mode: "amount", value: "", note: "" }] })
          }
        >
          + {t("book.split.add")}
        </Button>
      </div>
    </section>
  );
}
