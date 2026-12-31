/** The first page: what is free until money comes in, how that is worked out, and what comes next. */
import type { ReactNode } from "react";
import { Notice, Tag } from "@basis-app/ui";
import { VOLATILE, type Overview } from "../../shared/model.ts";
import { useHousehold, useRead } from "./household.tsx";

export function OverviewPage() {
  const { t, f, book, accounts, today } = useHousehold();
  const { data, error } = useRead<Overview>("/overview");
  if (error) return <Notice tone="bad">{error}</Notice>;
  if (!data) return <p className="book-wait">{t("book.loading")}</p>;
  const { free, dues, low, overdraft } = data;
  const open = accounts.filter((a) => !a.closed);
  const everyday = open.filter((a) => a.everyday);
  const others = open.filter((a) => !a.everyday);
  return (
    <div className="book-page">
      <h1 className="ba-sr">{t("book.view.overview")}</h1>
      <section className="book-hero" aria-labelledby="free">
        <h2 id="free">{t("book.free", { day: f.day(free.until) })}</h2>
        <p className="book-hero__figure">{f.money(free.amount)}</p>
        <dl className="book-sum">
          <Line label={t("book.free.balance")} value={f.money(free.balance)} />
          {free.dues !== 0 && <Line label={t("book.free.dues")} value={f.signed(free.dues)} />}
          {free.pots !== 0 && <Line label={t("book.free.pots")} value={f.signed(-free.pots)} />}
        </dl>
        <p className="book-hero__next">
          {free.income
            ? t("book.free.income", {
                name: free.income.name,
                day: f.weekday(free.income.date),
                amount: f.money(free.income.amount),
              })
            : t("book.free.no-income")}
        </p>
      </section>

      {accounts.length === 0 && <Notice>{t("book.overview.empty")}</Notice>}
      {low.amount < 0 && (
        <Notice tone="warn">
          {t(low.amount < -overdraft ? "book.low.beyond" : "book.low.below", {
            day: f.weekday(low.date),
            amount: f.money(low.amount),
          })}
        </Notice>
      )}

      <div className="book-columns">
        <Panel title={t("book.dues")}>
          {dues.length === 0 ? (
            <p className="app-quiet">{t("book.dues.none")}</p>
          ) : (
            <ul className="book-rows">
              {dues.map((d) => (
                <li key={`${d.plan_id}${d.date}`}>
                  <span className="book-rows__day">{f.shortDay(d.date)}</span>
                  <span className="book-rows__name">
                    {d.name}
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
        </Panel>
        <Panel title={t("book.accounts")}>
          <ul className="book-rows">
            {[...everyday, ...others].map((a) => (
              <li key={a.id}>
                <span className="book-rows__name">
                  {a.name}
                  {VOLATILE.includes(a.kind) && <Tag small>{t("book.volatile")}</Tag>}
                </span>
                <span className="book-money">{f.money(a.balance)}</span>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
      <p className="book-foot">
        {t("book.as-of", { day: f.fullDay(today) })}
        {data.last && ` ${t("book.last", { day: f.day(data.last) })}`}
        {book.example && ` ${t("book.example.foot")}`}
      </p>
    </div>
  );
}

const Line = ({ label, value }: { readonly label: string; readonly value: string }) => (
  <div>
    <dt>{label}</dt>
    <dd>{value}</dd>
  </div>
);

export const Panel = ({
  title,
  action,
  children,
}: {
  readonly title: string;
  readonly action?: ReactNode;
  readonly children: ReactNode;
}) => (
  <section className="book-panel">
    <div className="book-panel__head">
      <h2>{title}</h2>
      {action}
    </div>
    {children}
  </section>
);
