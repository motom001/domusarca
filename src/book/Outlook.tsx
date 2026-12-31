/** The coming months: the balance of each day above a table with one column for each month. */
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import {
  Button,
  ButtonRow,
  Card,
  ColumnHead,
  Disclosure,
  Facts,
  Notice,
  SectionTitle,
  Tag,
} from "@basis-app/ui";
import { addMonths, lastDay, monthOf } from "../../shared/dates.ts";
import type { Cell, MonthView, Outlook } from "../../shared/model.ts";
import type { WayOption } from "../../shared/ways.ts";
import { workHref } from "../../shared/work.ts";
import { bookingsHref } from "./Bookings.tsx";
import { Legend, Lines } from "./charts.tsx";
import { useHousehold, useRead } from "./household.tsx";

const sum = (c: Cell | undefined) => (c ? c.booked + c.planned + c.living : 0);
const add = (cells: readonly (Cell | undefined)[]): Cell => ({
  booked: cells.reduce((s, c) => s + (c?.booked ?? 0), 0),
  planned: cells.reduce((s, c) => s + (c?.planned ?? 0), 0),
  living: cells.reduce((s, c) => s + (c?.living ?? 0), 0),
});

export function OutlookPage({ entry }: { readonly entry: string | undefined }) {
  const { t, f, router, today, groups, categories, narrow } = useHousehold();
  const { search } = router.useLocation();
  const query = new URLSearchParams(search);
  const usual = addMonths(monthOf(today), narrow ? -1 : -3);
  const from = query.get("from") ?? usual;
  const ask = new URLSearchParams({ from, months: "12" });
  for (const key of ["living", "way", "option"])
    if (query.get(key)) ask.set(key, query.get(key) as string);
  const { data, error } = useRead<Outlook>(`/outlook?${ask.toString()}`);
  const { data: ways } = useRead<{
    ways: readonly { id: string; name: string; options: readonly WayOption[] }[];
  }>("/ways");
  const [open, setOpen] = useState<readonly string[]>([]);
  const href = (change: Record<string, string>, month = entry) => {
    const next = new URLSearchParams(search);
    for (const [key, value] of Object.entries(change))
      if (value) next.set(key, value);
      else next.delete(key);
    const words = next.toString();
    return `${workHref("outlook", month)}${words ? `?${words}` : ""}`;
  };
  if (error) return <Notice tone="bad">{error}</Notice>;
  if (!data) return <p className="book-wait">{t("book.loading")}</p>;
  const { months } = data;
  const chosen = months.find((m) => m.month === entry);

  const cellHref = (m: MonthView, filter: { category?: string }) =>
    m.when === "past"
      ? bookingsHref({ ...filter, from: `${m.month}-01`, to: lastDay(m.month) })
      : href({}, m.month);
  const section = (income: boolean) =>
    groups
      .filter((g) => g.income === income)
      .map((g) => {
        const own = categories.filter(
          (c) => c.group_id === g.id && months.some((m) => sum(m.categories[c.id]) !== 0),
        );
        if (own.length === 0) return null;
        const unfolded = open.includes(g.id);
        return (
          <Fragment key={g.id}>
            <Row
              months={months}
              hrefOf={cellHref}
              name={
                <Disclosure
                  shape="row"
                  open={unfolded}
                  onToggle={() =>
                    setOpen((o) => (unfolded ? o.filter((i) => i !== g.id) : [...o, g.id]))
                  }
                >
                  {g.name}
                </Disclosure>
              }
              cells={months.map((m) => add(own.map((c) => m.categories[c.id])))}
            />
            {unfolded &&
              own.map((c) => (
                <Row
                  months={months}
                  hrefOf={cellHref}
                  key={c.id}
                  nested
                  name={c.name}
                  filter={{ category: c.id }}
                  cells={months.map((m) => m.categories[c.id])}
                />
              ))}
          </Fragment>
        );
      });

  // One point for each day, so a tight day shows even between two good month ends.
  const days = months.flatMap((m) =>
    m.days.map((value, i) => ({ value, day: `${m.month}-${String(i + 1).padStart(2, "0")}` })),
  );
  const nowAt = days.findIndex((d) => d.day === today);
  const highest = Math.max(1, ...months.flatMap((m) => [sum(m.income), -sum(m.expense)]));
  const overlaid = ways?.ways.find((w) => w.id === query.get("way"));
  return (
    <div className="book-page book-page--wide">
      <ColumnHead title={t("book.view.outlook")} lead={t("book.outlook.lead")} />
      <div className="book-controls">
        <ButtonRow>
          <Button onClick={() => router.go(href({ from: addMonths(from, -6) }), true)}>
            {t("book.outlook.earlier")}
          </Button>
          <Button disabled={from === usual} onClick={() => router.go(href({ from: "" }), true)}>
            {t("book.outlook.now")}
          </Button>
          <Button onClick={() => router.go(href({ from: addMonths(from, 6) }), true)}>
            {t("book.outlook.later")}
          </Button>
        </ButtonRow>
        <label className="app-field">
          <span>{t("book.outlook.living")}</span>
          <select
            value={data.living}
            onChange={(e) => router.go(href({ living: e.target.value }), true)}
          >
            <option value="pots">{t("book.outlook.living.pots")}</option>
            <option value="recent">{t("book.outlook.living.recent")}</option>
          </select>
        </label>
        {(ways?.ways.length ?? 0) > 0 && (
          <label className="app-field">
            <span>{t("book.outlook.way")}</span>
            <select
              value={query.get("way") ? `${query.get("way")}:${query.get("option") ?? 0}` : ""}
              onChange={(e) => {
                const [way = "", option = ""] = e.target.value.split(":");
                router.go(href({ way, option }), true);
              }}
            >
              <option value="">{t("book.outlook.way.none")}</option>
              {ways?.ways.map((w) => (
                <optgroup key={w.id} label={w.name}>
                  {w.options.map((o, i) => (
                    <option key={i} value={`${w.id}:${i}`}>
                      {o.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
        )}
      </div>
      {overlaid && <Notice>{t("book.outlook.overlaid", { name: overlaid.name })}</Notice>}
      <div className="book-table" tabIndex={0} role="region" aria-label={t("book.view.outlook")}>
        <table style={{ minWidth: `${14 + months.length * 5.75}rem` }}>
          <colgroup>
            <col className="book-table__names" />
            {months.map((m) => (
              <col key={m.month} />
            ))}
          </colgroup>
          <tbody className="book-table__charts">
            <tr>
              <th scope="row">{t("book.outlook.balance")}</th>
              <td colSpan={months.length}>
                <Lines
                  series={[
                    {
                      name: t("book.outlook.day-by-day"),
                      color: "var(--ba-ink)",
                      values: days.map((d) => d.value),
                    },
                  ]}
                  labelAt={(i) => f.fullDay(days[i]?.day ?? today)}
                  format={f.money}
                  axis={f.short}
                  height={130}
                  label={t("book.outlook.chart")}
                  {...(nowAt >= 0
                    ? { from: nowAt }
                    : { from: (days[0]?.day ?? "") > today ? 0 : days.length - 1 })}
                  bare
                />
              </td>
            </tr>
            <tr>
              <th scope="row">
                <Legend
                  items={[
                    { name: t("book.outlook.income"), color: "var(--book-in)" },
                    { name: t("book.outlook.expense"), color: "var(--book-out)" },
                    { name: t("book.outlook.fixed"), className: "book-bar--planned" },
                    { name: t("book.outlook.estimated"), className: "book-bar--living" },
                  ]}
                />
              </th>
              {months.map((m) => (
                <td key={m.month}>
                  <div className="book-bars">
                    {(["income", "expense"] as const).map((side) => (
                      <div
                        key={side}
                        className={`book-bar book-bar--${side}`}
                        title={`${t(`book.outlook.${side}`)} ${f.month(m.month)}: ${f.round(Math.abs(sum(m[side])))}`}
                      >
                        {(["living", "planned", "booked"] as const).map((k) => {
                          const part = Math.max(0, side === "income" ? m[side][k] : -m[side][k]);
                          return part > 0 ? (
                            <span
                              key={k}
                              className={`book-bar--${k}`}
                              style={{ height: `${(part / highest) * 100}%` }}
                            />
                          ) : null;
                        })}
                      </div>
                    ))}
                  </div>
                </td>
              ))}
            </tr>
          </tbody>
          <tbody>
            <tr className="book-table__months">
              <th scope="col">
                <span className="ba-sr">{t("book.outlook.what")}</span>
              </th>
              {months.map((m) => (
                <th
                  key={m.month}
                  scope="col"
                  data-current={m.when === "now" || undefined}
                  aria-current={m.month === entry ? "true" : undefined}
                >
                  <a href={href({}, m.month)} title={f.month(m.month)}>
                    {f.monthYear(m.month)}
                  </a>
                </th>
              ))}
            </tr>
            <Row
              months={months}
              hrefOf={cellHref}
              name={t("book.outlook.income")}
              cells={months.map((m) => m.income)}
              kind="total"
            />
            {section(true)}
            <Row
              months={months}
              hrefOf={cellHref}
              name={t("book.outlook.expense")}
              cells={months.map((m) => m.expense)}
              kind="total"
            />
            {section(false)}
            {months.some((m) => sum(m.categories[""]) !== 0) && (
              <Row
                months={months}
                hrefOf={cellHref}
                name={t("book.no-category")}
                cells={months.map((m) => m.categories[""])}
              />
            )}
            {months.some((m) => m.moved !== 0) && (
              <Plain
                months={months}
                name={t("book.outlook.moved")}
                values={months.map((m) => m.moved)}
              />
            )}
            <Plain
              months={months}
              balance
              name={t("book.outlook.end")}
              values={months.map((m) => m.end)}
            />
            <Plain
              months={months}
              balance
              name={t("book.outlook.low")}
              values={months.map((m) => m.low)}
            />
          </tbody>
        </table>
      </div>
      <p className="book-foot">
        {t("book.outlook.how")} {t(`book.outlook.how.${data.living}`)}
      </p>
      {chosen && <MonthCard key={chosen.month} month={chosen} close={href({}, "")} />}
    </div>
  );
}

interface RowProps {
  readonly name: ReactNode;
  readonly months: readonly MonthView[];
  readonly cells: readonly (Cell | undefined)[];
  readonly hrefOf: (month: MonthView, filter: { category?: string }) => string;
  readonly kind?: "total";
  readonly filter?: { category?: string };
  readonly nested?: boolean;
}

function Row({ name, months, cells, hrefOf, kind, filter = {}, nested }: RowProps) {
  return (
    <tr className={kind === "total" ? "book-table__total" : undefined}>
      <th scope="row" className={nested ? "book-table__nested" : undefined}>
        {name}
      </th>
      {months.map((m, i) => (
        <td key={m.month} data-current={m.when === "now" || undefined}>
          <Amount cell={cells[i]} href={hrefOf(m, filter)} />
        </td>
      ))}
    </tr>
  );
}

function Plain({
  name,
  months,
  values,
  balance,
}: {
  readonly name: string;
  readonly months: readonly MonthView[];
  readonly values: readonly number[];
  /** A balance below zero stands out; a movement does not. */
  readonly balance?: boolean;
}) {
  const { f } = useHousehold();
  return (
    <tr className="book-table__total">
      <th scope="row">{name}</th>
      {months.map((m, i) => (
        <td key={m.month} data-current={m.when === "now" || undefined}>
          <span
            className={`book-money ${balance && (values[i] ?? 0) < 0 ? "book-below" : ""} ${m.when === "past" ? "" : "book-planned"}`}
          >
            {f.round(values[i] ?? 0)}
          </span>
        </td>
      ))}
    </tr>
  );
}

/** A figure of the table: plain when booked, quiet while planned, with ≈ when it is only estimated. */
function Amount({ cell, href }: { readonly cell: Cell | undefined; readonly href: string }) {
  const { f, t } = useHousehold();
  const value = sum(cell);
  if (!cell || value === 0) return <span className="app-quiet">–</span>;
  const kind = cell.living !== 0 ? "estimated" : cell.planned !== 0 ? "fixed" : "booked";
  return (
    <a
      href={href}
      className={`book-money ${kind === "booked" ? "" : "book-planned"}`}
      title={[
        cell.booked !== 0 && `${t("book.outlook.booked")} ${f.signed(cell.booked)}`,
        cell.planned !== 0 && `${t("book.outlook.fixed")} ${f.signed(cell.planned)}`,
        cell.living !== 0 && `${t("book.outlook.estimated")} ${f.signed(cell.living)}`,
      ]
        .filter(Boolean)
        .join(", ")}
    >
      {kind === "estimated" && "≈ "}
      {f.round(value)}
    </a>
  );
}

function MonthCard({ month: m, close }: { readonly month: MonthView; readonly close: string }) {
  const { t, f, router } = useHousehold();
  const living = m.expense.living;
  // It opens below the table, where it would go unseen on most screens.
  const place = useRef<HTMLDivElement>(null);
  useEffect(() => place.current?.scrollIntoView?.({ block: "nearest" }), []);
  return (
    <div ref={place}>
      <Card label={f.month(m.month)}>
        <SectionTitle
          action={
            <Button small onClick={() => router.go(close.replace("/outlook/", "/outlook"))}>
              {t("book.close")}
            </Button>
          }
        >
          {f.month(m.month)}
        </SectionTitle>
        <Facts
          framed={false}
          rows={[
            { label: t("book.outlook.income"), value: f.money(sum(m.income)) },
            { label: t("book.outlook.expense"), value: f.money(-sum(m.expense)) },
            { label: t("book.outlook.remains"), value: f.signed(sum(m.income) + sum(m.expense)) },
            { label: t("book.outlook.moved"), value: m.moved ? f.signed(m.moved) : null },
            { label: t("book.outlook.end"), value: f.money(m.end) },
            { label: t("book.outlook.low"), value: `${f.money(m.low)}, ${f.weekday(m.low_day)}` },
            {
              label: t("book.outlook.estimated"),
              value: living ? t("book.outlook.living.rest", { amount: f.money(-living) }) : null,
            },
            {
              label: t("book.view.bookings"),
              value:
                m.when === "future" ? null : (
                  <a href={bookingsHref({ from: `${m.month}-01`, to: lastDay(m.month) })}>
                    {t("book.outlook.bookings")}
                  </a>
                ),
            },
          ]}
        />
        {m.dues.length > 0 && (
          <ul className="book-rows">
            {m.dues.map((d, i) => (
              <li key={`${d.plan_id}${d.date}${i}`}>
                <span className="book-rows__day">{f.shortDay(d.date)}</span>
                <span className="book-rows__name">
                  {d.plan_id ? <a href={workHref("plans", d.plan_id)}>{d.name}</a> : d.name}
                  {d.kind === "estimate" && <Tag small>{t("book.estimated")}</Tag>}
                  {d.overdue && (
                    <Tag small tone="warn">
                      {t("book.overdue")}
                    </Tag>
                  )}
                </span>
                <span className="book-money">{f.signed(d.amount)}</span>
                <span className="book-money app-quiet book-rows__after">
                  {f.round(m.days[Number(d.date.slice(8)) - 1] ?? m.end)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
