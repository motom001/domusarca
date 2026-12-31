/** The first page: what is free until money comes in, how that is worked out, and what comes next. */
import { Card, Facts, Notice, SectionTitle, Tag } from "@basis-app/ui";
import { VOLATILE, type Overview } from "../../shared/model.ts";
import { workHref } from "../../shared/work.ts";
import { bookingsHref } from "./Bookings.tsx";
import { useHousehold, useRead } from "./household.tsx";

export function OverviewPage() {
  const { t, f, book, accounts, today, writes } = useHousehold();
  const { data, error } = useRead<Overview>("/overview");
  if (error) return <Notice tone="bad">{error}</Notice>;
  if (!data) return <p className="book-wait">{t("book.loading")}</p>;
  const { free, dues, low, overdraft } = data;
  const open = accounts.filter((a) => !a.closed);
  const everyday = open.filter((a) => a.everyday);
  const others = open.filter((a) => !a.everyday);
  const steps = [
    { step: "accounts", href: workHref("wealth") },
    { step: "files", href: workHref("import") },
    { step: "plans", href: workHref("plans") },
    { step: "pots", href: workHref("pots") },
  ];
  const todo = [
    { what: "uncategorised", href: bookingsHref({ only: "uncategorised" }) },
    { what: "transfers", href: workHref("bookings") },
    { what: "entered", href: bookingsHref({ only: "entered" }) },
  ] as const;
  return (
    <div className="book-page">
      <h1 className="ba-sr">{t("book.view.overview")}</h1>
      <Card label={t("book.free", { day: f.day(free.until) })}>
        <SectionTitle>{t("book.free", { day: f.day(free.until) })}</SectionTitle>
        <p className="book-figure">{f.money(free.amount)}</p>
        <Facts
          framed={false}
          rows={[
            { label: t("book.free.balance"), value: f.money(free.balance) },
            { label: t("book.free.dues"), value: free.dues ? f.signed(free.dues) : null },
            { label: t("book.free.pots"), value: free.pots ? f.signed(-free.pots) : null },
            {
              label: t("book.free.income"),
              value:
                free.income &&
                `${free.income.name}, ${f.weekday(free.income.date)}, ${f.money(free.income.amount)}`,
            },
          ]}
        />
        {!free.income && <p className="app-quiet">{t("book.free.no-income")}</p>}
      </Card>

      {accounts.length === 0 && <Notice>{t("book.overview.empty")}</Notice>}
      {low.amount < 0 && (
        <Notice tone="warn">
          {t(low.amount < -overdraft ? "book.low.beyond" : "book.low.below", {
            day: f.weekday(low.date),
            amount: f.money(low.amount),
          })}
        </Notice>
      )}

      {!data.last && writes && (
        <Card label={t("book.first")}>
          <SectionTitle>{t("book.first")}</SectionTitle>
          <ol className="book-steps">
            {steps.map(({ step, href }) => (
              <li key={step}>
                <a href={href}>{t(`book.first.${step}`)}</a>
                <span className="app-quiet">{t(`book.first.${step}.why`)}</span>
              </li>
            ))}
          </ol>
        </Card>
      )}

      <div className="book-columns">
        <Card label={t("book.dues")}>
          <SectionTitle>{t("book.dues")}</SectionTitle>
          {dues.length === 0 ? (
            <p className="app-quiet">{t("book.dues.none")}</p>
          ) : (
            <ul className="book-rows">
              {dues.map((d) => (
                <li key={`${d.plan_id}${d.date}`}>
                  <span className="book-rows__day">{f.shortDay(d.date)}</span>
                  <span className="book-rows__name">
                    {d.plan_id ? <a href={workHref("plans", d.plan_id)}>{d.name}</a> : d.name}
                    {d.overdue && (
                      <Tag small tone="warn">
                        {t("book.overdue")}
                      </Tag>
                    )}
                    {d.kind === "estimate" && <Tag small>{t("book.estimated")}</Tag>}
                  </span>
                  <span className="book-money">{f.signed(d.amount)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card label={t("book.accounts")}>
          <SectionTitle>{t("book.accounts")}</SectionTitle>
          <ul className="book-rows">
            {[...everyday, ...others].map((a) => (
              <li key={a.id}>
                <span className="book-rows__name">
                  <a href={workHref("wealth", a.id)}>{a.name}</a>
                  {VOLATILE.includes(a.kind) && <Tag small>{t("book.volatile")}</Tag>}
                </span>
                <span className="book-money">{f.money(a.balance)}</span>
              </li>
            ))}
          </ul>
        </Card>
        {todo.some(({ what }) => data.todo[what] > 0) && (
          <Card label={t("book.todo")}>
            <SectionTitle>{t("book.todo")}</SectionTitle>
            <ul className="book-rows">
              {todo.map(
                ({ what, href }) =>
                  data.todo[what] > 0 && (
                    <li key={what}>
                      <a href={href}>{t(`book.todo.${what}`, { count: data.todo[what] })}</a>
                    </li>
                  ),
              )}
            </ul>
          </Card>
        )}
      </div>
      <p className="book-foot">
        {t("book.as-of", { day: f.fullDay(today) })}
        {data.last && ` ${t("book.last", { day: f.day(data.last) })}`}
        {book.example && ` ${t("book.example.foot")}`}
      </p>
    </div>
  );
}
