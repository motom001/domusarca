/** A year by category beside the year before: a table that unfolds, and the course through both years. */
import type { ReactNode } from "react";
import { Card, ColumnHead, Notice, SectionTitle } from "@basis-app/ui";
import { monthOf } from "../../shared/dates.ts";
import { linesOf, withBelow, type Line } from "../../shared/categories.ts";
import type { Report, ReportFigure, ReportYear } from "../../shared/model.ts";
import { workHref } from "../../shared/work.ts";
import { bookingsHref } from "./Bookings.tsx";
import { Lines } from "./charts.tsx";
import { CategoryOptions, Field, Titled } from "./fields.tsx";
import { useHousehold, useRead } from "./household.tsx";
import { useLines } from "./lines.tsx";

type Side = "income" | "expense";
/** Expenses are less than zero in the book; beside each other they read better without the minus. */
const facing = (side: Side, cents: number) => (side === "expense" ? -cents : cents) || 0;
const sumOf = (year: ReportYear, ids: readonly string[]) =>
  ids.reduce((sum, id) => sum + (year.categories[id]?.sum ?? 0), 0);

export function ReportsPage() {
  const { t, f, router, today, groups, categories } = useHousehold();
  const { search } = router.useLocation();
  const query = new URLSearchParams(search);
  const thisYear = Number(today.slice(0, 4));
  const { data, error } = useRead<Report>(`/report?year=${query.get("year") ?? thisYear}`);
  const shown = useLines();
  const set = (key: string, value: string) => {
    const next = new URLSearchParams(search);
    if (value) next.set(key, value);
    else next.delete(key);
    const words = next.toString();
    router.go(`${workHref("reports")}${words ? `?${words}` : ""}`, true);
  };
  if (error) return <Notice tone="bad">{error}</Notice>;
  if (!data) return <p className="book-wait">{t("book.loading")}</p>;
  const { year, now, before, first } = data;
  const firstYear = Number((first ?? today).slice(0, 4));
  const running = year === thisYear;
  // Beside a year that is missing or began in the middle, a percentage would only mislead.
  const whole = first !== null && monthOf(first) <= monthOf(before.from);
  const has = (id: string) =>
    (now.categories[id]?.sum ?? 0) !== 0 || (before.categories[id]?.sum ?? 0) !== 0;

  const open = (side: Side) =>
    (now.open[side].sum !== 0 || before.open[side].sum !== 0) && (
      <Compared
        {...{ data, side, whole }}
        name={<div style={{ paddingInlineStart: "1.125rem" }}>{t("book.no-category")}</div>}
        now={now.open[side].sum}
        before={before.open[side].sum}
        filter={{ only: "uncategorised" }}
      />
    );
  const section = (side: Side) => (
    <>
      <Compared
        {...{ data, side, whole }}
        total
        name={t(`book.outlook.${side}`)}
        now={now[side].sum}
        before={before[side].sum}
      />
      {shown(
        linesOf(
          groups.filter((g) => g.income === (side === "income")),
          categories,
          has,
        ),
      ).map(({ line, depth, name }) => (
        <Compared
          key={line.key}
          {...{ data, side, name, whole }}
          nested={depth > 0}
          now={sumOf(now, line.ids)}
          before={sumOf(before, line.ids)}
          filter={line.filter}
        />
      ))}
      {open(side)}
    </>
  );
  return (
    <div className="book-page">
      <ColumnHead
        title={<Titled help="reports">{t("book.view.reports")}</Titled>}
        lead={t("book.report.lead")}
      />
      <div className="book-controls">
        <Field label={t("book.report.year")}>
          <select
            value={year}
            onChange={(e) => set("year", Number(e.target.value) === thisYear ? "" : e.target.value)}
          >
            {Array.from({ length: thisYear - firstYear + 1 }, (_, i) => thisYear - i).map((y) => (
              <option key={y}>{y}</option>
            ))}
          </select>
        </Field>
      </div>
      {first === null ? (
        <p className="app-quiet">{t("book.bookings.none")}</p>
      ) : (
        <>
          {running && first <= before.to && before.to.slice(5) !== "12-31" && (
            <Notice>{t("book.report.running", { day: f.fullDay(before.to) })}</Notice>
          )}
          {!whole && (
            <Notice>
              {t(first > before.to ? "book.report.nothing" : "book.report.incomplete", {
                ...{ day: f.fullDay(first), year: year - 1 },
              })}
            </Notice>
          )}
          <Course {...{ data }} show={query.get("show") ?? ""} choose={(v) => set("show", v)} />
          <div
            className="book-table book-table--years"
            tabIndex={0}
            role="region"
            aria-label={t("book.report.table", { year, before: year - 1 })}
          >
            <table>
              <colgroup>
                <col className="book-table__names" />
                <col span={3} />
                <col className="book-table__extra" />
              </colgroup>
              <thead>
                <tr className="book-table__months">
                  <th scope="col">
                    <span className="ba-sr">{t("book.outlook.what")}</span>
                  </th>
                  <th scope="col">{year}</th>
                  <th scope="col">{year - 1}</th>
                  <th scope="col">{t("book.report.change")}</th>
                  <th scope="col" className="book-table__extra">
                    {t("book.report.percent")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {section("income")}
                {section("expense")}
                <Compared
                  {...{ data, whole }}
                  side="income"
                  total
                  name={t("book.outlook.remains")}
                  now={now.income.sum + now.expense.sum}
                  before={before.income.sum + before.expense.sum}
                />
              </tbody>
            </table>
          </div>
          <p className="book-foot">{t("book.report.how")}</p>
        </>
      )}
    </div>
  );
}

/** One line of the table: both years, and what became more or less. */
function Compared({
  data,
  side,
  name,
  now,
  before,
  filter = {},
  total,
  nested,
  whole,
}: {
  readonly data: Report;
  readonly side: Side;
  readonly name: ReactNode;
  readonly now: number;
  readonly before: number;
  readonly filter?: Line["filter"] | { readonly only: string };
  readonly total?: boolean;
  readonly nested?: boolean;
  /** The year before is there from its beginning. */
  readonly whole: boolean;
}) {
  const { f } = useHousehold();
  const [a, b] = [facing(side, now), facing(side, before)];
  const figure = (year: ReportYear, cents: number) =>
    cents === 0 ? (
      <span className="app-quiet">–</span>
    ) : (
      <a className="book-money" href={bookingsHref({ ...filter, from: year.from, to: year.to })}>
        {f.round(cents)}
      </a>
    );
  return (
    <tr className={total ? "book-table__total" : undefined}>
      <th scope="row" className={nested ? "book-table__nested" : undefined}>
        {name}
      </th>
      <td>{figure(data.now, a)}</td>
      <td>{figure(data.before, b)}</td>
      <td className="book-money">{f.signedRound(a - b)}</td>
      <td className="book-money book-table__extra">
        {/* A share of nothing, or across zero, would say nothing. */}
        {whole && a > 0 && b > 0 ? f.change(a / b - 1) : "–"}
      </td>
    </tr>
  );
}

/** What came together month by month, this year and the year before, for everything or one category. */
function Course({
  data,
  show,
  choose,
}: {
  readonly data: Report;
  readonly show: string;
  readonly choose: (show: string) => void;
}) {
  const { t, f, groups, category, categories } = useHousehold();
  const { year, now, before } = data;
  const group = groups.find((g) => `group:${g.id}` === show);
  const one = category(show);
  const ids = group
    ? categories.filter((c) => c.group_id === group.id).map((c) => c.id)
    : one && [...withBelow(categories, one.id)];
  const side: Side = ids
    ? (group ?? groups.find((g) => g.id === one?.group_id))?.income
      ? "income"
      : "expense"
    : show === "income"
      ? "income"
      : "expense";
  const figures = (y: ReportYear): readonly (ReportFigure | undefined)[] =>
    ids ? ids.map((id) => y.categories[id]) : [y[side]];
  const course = (y: ReportYear, months: number) => {
    let sum = 0;
    return Array.from({ length: months }, (_, m) => {
      for (const x of figures(y)) sum += x?.months[m] ?? 0;
      return facing(side, sum);
    });
  };
  const title = t("book.report.course");
  return (
    <Card label={title}>
      <SectionTitle>{title}</SectionTitle>
      <div className="book-inline">
        <Field label={t("book.report.show")}>
          <select
            value={ids ? show : side}
            onChange={(e) => choose(e.target.value === "expense" ? "" : e.target.value)}
          >
            <option value="expense">{t("book.report.all.expense")}</option>
            <option value="income">{t("book.report.all.income")}</option>
            <CategoryOptions group={(name) => t("book.group.all", { name })} />
          </select>
        </Field>
      </div>
      <Lines
        series={[
          {
            name: String(year),
            color: "var(--book-in)",
            values: course(now, Number(now.to.slice(5, 7))),
          },
          { name: String(year - 1), color: "var(--book-out)", values: course(before, 12) },
        ]}
        labelAt={(i) =>
          t("book.report.until", {
            month: f.monthName(`${year}-${String(i + 1).padStart(2, "0")}`),
          })
        }
        format={f.money}
        axis={f.short}
        label={title}
      />
    </Card>
  );
}
