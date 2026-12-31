/** What is on all accounts, how it developed, and putting a balance right. */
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
  Tag,
  buttonLook,
} from "@basis-app/ui";
import { ACCOUNT_KINDS, EVERYDAY, VOLATILE, type MoneyAccount } from "../../shared/model.ts";
import { workHref } from "../../shared/work.ts";
import { bookingsHref } from "./Bookings.tsx";
import { Lines, type Series } from "./charts.tsx";
import { parseRate } from "../../shared/money.ts";
import { LoanCard } from "./Loan.tsx";
import { AccountSelect, cents, EditForm, Field, MoneyInput, Titled } from "./fields.tsx";
import { useHousehold, useRead } from "./household.tsx";

type Shelf = "everyday" | "savings" | "volatile" | "loan" | "closed";
const SHELVES: readonly Shelf[] = ["everyday", "savings", "volatile", "loan", "closed"];
const shelfOf = (a: MoneyAccount): Shelf =>
  a.closed
    ? "closed"
    : VOLATILE.includes(a.kind)
      ? "volatile"
      : a.kind === "loan"
        ? "loan"
        : a.everyday
          ? "everyday"
          : "savings";

export function AccountList({ current }: { readonly current: string | undefined }) {
  const { t, f, accounts, writes, narrow } = useHousehold();
  return (
    <>
      <ListHead
        title={<Titled help="wealth">{t("book.accounts")}</Titled>}
        action={
          writes && (
            <a href={workHref("wealth", "new")} {...buttonLook({ kind: "create" })}>
              + {t("book.account")}
            </a>
          )
        }
      />
      {accounts.length === 0 && <p className="app-quiet">{t("book.accounts.none")}</p>}
      {narrow && accounts.length > 0 && (
        <div className="book-page">
          <WealthSums />
        </div>
      )}
      {SHELVES.map((shelf) => {
        const own = accounts.filter((a) => shelfOf(a) === shelf);
        return own.length === 0 ? null : (
          <section key={shelf} className="book-day">
            <SectionTitle>{t(`book.wealth.${shelf}`)}</SectionTitle>
            <EntryList>
              {own.map((a) => (
                <ListEntry
                  key={a.id}
                  title={a.name}
                  href={workHref("wealth", a.id)}
                  current={a.id === current}
                  tag={
                    <>
                      {shelf === "volatile" && <Tag small>{t("book.volatile")}</Tag>}
                      <span className="book-money book-end">{f.money(a.balance)}</span>
                    </>
                  }
                  sub={
                    <>
                      {a.owner && `${a.owner} · `}
                      {a.last
                        ? t("book.account.last", { day: f.fullDay(a.last) })
                        : t(`book.kind-of.${a.kind}`)}
                    </>
                  }
                />
              ))}
            </EntryList>
          </section>
        );
      })}
    </>
  );
}

interface Wealth {
  readonly months: readonly {
    readonly month: string;
    readonly accounts: Readonly<Record<string, number>>;
  }[];
}

function Course({ series }: { readonly series: (wealth: Wealth) => readonly Series[] }) {
  const { t, f } = useHousehold();
  const { data } = useRead<Wealth>("/wealth?months=24");
  if (!data || data.months.length < 2) return null;
  return (
    <Card label={t("book.wealth.course")}>
      <SectionTitle>{t("book.wealth.course")}</SectionTitle>
      <Lines
        series={series(data)}
        labelAt={(i) => f.month(data.months[i]?.month ?? "")}
        format={f.money}
        axis={f.short}
        label={t("book.wealth.course")}
      />
      <p className="app-quiet">
        {t("book.wealth.span", {
          from: f.month(data.months[0]?.month ?? ""),
          to: f.month(data.months.at(-1)?.month ?? ""),
        })}
      </p>
    </Card>
  );
}

/** Everything together and how it developed. What goes up and down stays apart. */
function WealthSums() {
  const { t, f, accounts } = useHousehold();
  const sum = (shelf: Shelf) =>
    accounts.filter((a) => shelfOf(a) === shelf).reduce((s, a) => s + a.balance, 0);
  const has = (shelf: Shelf) => accounts.some((a) => shelfOf(a) === shelf);
  const sure = accounts.filter((a) => !VOLATILE.includes(a.kind));
  const moving = accounts.filter((a) => VOLATILE.includes(a.kind));
  const total = (list: readonly MoneyAccount[]) => (w: Wealth) =>
    w.months.map((m) => list.reduce((s, a) => s + (m.accounts[a.id] ?? 0), 0));
  return (
    <>
      <Card label={t("book.wealth.sure")}>
        <SectionTitle>{t("book.wealth.sure")}</SectionTitle>
        <p className="book-figure">{f.money(sure.reduce((s, a) => s + a.balance, 0))}</p>
        <Facts
          framed={false}
          rows={(["everyday", "savings", "loan"] as const).map((s) => ({
            label: t(`book.wealth.${s}`),
            value: has(s) ? f.money(sum(s)) : null,
          }))}
        />
        {moving.length > 0 && (
          <p className="app-quiet">
            {t("book.wealth.besides", { amount: f.money(sum("volatile")) })}
          </p>
        )}
      </Card>
      <Course
        series={(w) => [
          { name: t("book.wealth.sure"), color: "var(--book-in)", values: total(sure)(w) },
          ...(moving.length > 0
            ? [
                {
                  name: t("book.wealth.volatile"),
                  color: "var(--book-2)",
                  values: total(moving)(w),
                },
              ]
            : []),
        ]}
      />
    </>
  );
}

export function AccountPage({ entry }: { readonly entry: string | undefined }) {
  const { t, accounts } = useHousehold();
  const account = accounts.find((a) => a.id === entry);
  if (entry === "new") return <AccountForm key="new" />;
  if (account) return <OpenAccount key={account.id} account={account} />;
  if (entry) return <Notice tone="warn">{t("book.error.not-found")}</Notice>;
  return (
    <div className="book-page">
      <ColumnHead title={t("book.view.wealth")} lead={t("book.wealth.lead")} />
      <WealthSums />
    </div>
  );
}

function OpenAccount({ account: a }: { readonly account: MoneyAccount }) {
  const { t, f, writes } = useHousehold();
  return (
    <div className="book-page book-page--form">
      <ColumnHead
        over={t(`book.kind-of.${a.kind}`)}
        title={a.name}
        lead={
          <>
            {f.money(a.balance)} ·{" "}
            <a href={bookingsHref({ account: a.id })}>{t("book.view.bookings")}</a>
          </>
        }
      />
      <Course
        series={(w) => [
          {
            name: a.name,
            color: "var(--book-in)",
            values: w.months.map((m) => m.accounts[a.id] ?? 0),
          },
        ]}
      />
      {a.kind === "loan" && <LoanCard account={a} />}
      {writes && <Correct account={a} />}
      <AccountForm account={a} />
    </div>
  );
}

/** Says what is really there; the difference becomes a booking everybody can see. */
function Correct({ account }: { readonly account: MoneyAccount }) {
  const { t, f, send, today } = useHousehold();
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(today);
  const [error, setError] = useState<string>();
  // Nobody types a debt with a minus.
  const loan = account.kind === "loan";
  const typed = cents(amount);
  const read = loan && typed !== null ? -Math.abs(typed) || 0 : typed;
  const off = read === null ? 0 : read - account.balance;
  return (
    <Card label={t("book.correct")}>
      <SectionTitle>
        <Titled help="correct">{t("book.correct")}</Titled>
      </SectionTitle>
      <p className="app-quiet">
        {t(
          loan
            ? "book.correct.loan"
            : VOLATILE.includes(account.kind)
              ? "book.correct.volatile"
              : "book.correct.lead",
        )}
      </p>
      <form
        className="book-inline"
        onSubmit={(e) => {
          e.preventDefault();
          if (read === null) return;
          setError(undefined);
          send("POST", `/accounts/${account.id}/balance`, { balance: read, date }).then(
            () => setAmount(""),
            (x: Error) => setError(x.message),
          );
        }}
      >
        <Field label={t(loan ? "book.loan.debt" : "book.correct.really")}>
          <MoneyInput value={amount} onChange={setAmount} />
        </Field>
        <Field label={t("book.correct.day")}>
          <input
            type="date"
            required
            max={today}
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </Field>
        <Button type="submit" disabled={read === null || !date}>
          {t("book.correct.save")}
        </Button>
      </form>
      {read !== null && date === today && (
        <p className="app-quiet" role="status">
          {t(off === 0 ? "book.correct.fits" : "book.correct.off", { amount: f.signed(off) })}
        </p>
      )}
      {error && <Notice tone="bad">{error}</Notice>}
    </Card>
  );
}

interface AccountDraft {
  readonly name: string;
  readonly kind: MoneyAccount["kind"];
  readonly everyday: boolean;
  readonly overdraft: string;
  readonly interest: string;
  readonly closed: boolean;
  readonly owner: string;
  readonly funded_by: string;
}

function AccountForm({ account }: { readonly account?: MoneyAccount }) {
  const { t, f, router, accounts, members } = useHousehold();
  const people = [...new Set([...accounts.map((a) => a.owner), ...members.map((m) => m.name)])];
  const saved = useMemo<AccountDraft>(
    () => ({
      name: account?.name ?? "",
      kind: account?.kind ?? "giro",
      everyday: account?.everyday ?? true,
      overdraft: account?.overdraft ? f.plain(account.overdraft) : "",
      interest: typeof account?.interest === "number" ? f.rate(account.interest) : "",
      closed: account?.closed ?? false,
      owner: account?.owner ?? "",
      funded_by: account?.funded_by ?? "",
    }),
    [account, f],
  );
  const form = (
    <EditForm<AccountDraft>
      saved={saved}
      id={account?.id}
      item={t("book.account")}
      resource="accounts"
      close={() => router.go(workHref("wealth"))}
      opened={(id) => router.go(workHref("wealth", id))}
      removeLabel={t("book.account.remove")}
      invalid={(d) =>
        d.name.trim() === "" ||
        (d.overdraft !== "" && cents(d.overdraft) === null) ||
        (d.kind === "loan" && d.interest.trim() !== "" && parseRate(d.interest) === null)
      }
      toRequest={(d) => ({
        ...d,
        overdraft: Math.abs(cents(d.overdraft) ?? 0),
        interest: d.kind === "loan" ? parseRate(d.interest) : null,
        funded_by: (d.kind === "wallet" && d.funded_by) || null,
      })}
    >
      {(d, set) => (
        <>
          <div className="book-pair">
            <Field label={t("book.name")}>
              <input
                value={d.name}
                maxLength={80}
                required
                autoFocus={!account}
                onChange={(e) => set({ name: e.target.value })}
              />
            </Field>
            <Field label={t("book.account.kind")}>
              <select
                value={d.kind}
                onChange={(e) => {
                  const kind = e.target.value as AccountDraft["kind"];
                  // Usually the first current account pays; it stands in the field and can be changed.
                  const bank = accounts.find((x) => x.kind === "giro" && !x.closed)?.id ?? "";
                  set({
                    ...{ kind, everyday: EVERYDAY.includes(kind) },
                    ...(kind === "wallet" && !d.funded_by ? { funded_by: bank } : {}),
                  });
                }}
              >
                {ACCOUNT_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {t(`book.kind-of.${k}`)}
                  </option>
                ))}
              </select>
            </Field>
            {d.kind === "wallet" && (
              <Field label={t("book.account.funded")} hint={t("book.account.funded.hint")}>
                <AccountSelect
                  value={d.funded_by}
                  none={t("book.account.funded.none")}
                  {...(account ? { without: account.id } : {})}
                  onChange={(funded_by) => set({ funded_by })}
                />
              </Field>
            )}
            <Field label={t("book.account.owner")} hint={t("book.account.owner.hint")}>
              <input
                value={d.owner}
                list="owners"
                maxLength={80}
                autoComplete="off"
                onChange={(e) => set({ owner: e.target.value })}
              />
              <datalist id="owners">
                {people.filter(Boolean).map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
            </Field>
            {(d.kind === "giro" || d.kind === "card") && (
              <Field label={t("book.account.overdraft")}>
                <MoneyInput value={d.overdraft} onChange={(overdraft) => set({ overdraft })} />
              </Field>
            )}
            {d.kind === "loan" && (
              <Field label={t("book.loan.rate")} hint={t("book.loan.rate.hint")}>
                <input
                  className="book-input-money"
                  inputMode="decimal"
                  autoComplete="off"
                  value={d.interest}
                  aria-invalid={
                    (d.interest.trim() !== "" && parseRate(d.interest) === null) || undefined
                  }
                  onChange={(e) => set({ interest: e.target.value })}
                />
              </Field>
            )}
          </div>
          <label className="book-check">
            <input
              type="checkbox"
              checked={d.everyday}
              onChange={(e) => set({ everyday: e.target.checked })}
            />
            <span>
              {t("book.account.everyday")}
              <small className="app-quiet">{t("book.account.everyday.hint")}</small>
            </span>
          </label>
          {account && (
            <label className="book-check">
              <input
                type="checkbox"
                checked={d.closed}
                onChange={(e) => set({ closed: e.target.checked })}
              />
              <span>{t("book.account.closed")}</span>
            </label>
          )}
        </>
      )}
    </EditForm>
  );
  return account ? (
    form
  ) : (
    <div className="book-page book-page--form">
      <ColumnHead title={t("book.account.new")} />
      {form}
    </div>
  );
}
