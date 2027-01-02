/** Ways: several options for one question, their costs side by side and over the months. */
import { useMemo } from "react";
import {
  ButtonRow,
  Button,
  Card,
  ColumnHead,
  EntryList,
  ListEntry,
  ListHead,
  Notice,
  SectionTitle,
  buttonLook,
} from "@basis-app/ui";
import { addMonths, monthOf } from "../../shared/dates.ts";
import type { Way } from "../../shared/model.ts";
import { compareWays, type Comparison, type LineWhen, type WayOption } from "../../shared/ways.ts";
import { workHref } from "../../shared/work.ts";
import { COLORS, Lines } from "./charts.tsx";
import { cents, DayInput, EditForm, Field, MoneyInput, Titled } from "./fields.tsx";
import { useHousehold, useRead } from "./household.tsx";

type Compared = Way & { readonly result: Comparison };
const useWays = () => useRead<{ ways: readonly Compared[] }>("/ways");

export function WayList({ current }: { readonly current: string | undefined }) {
  const { t, f, writes } = useHousehold();
  const { data, error } = useWays();
  return (
    <>
      <ListHead
        title={<Titled help="ways">{t("book.view.ways")}</Titled>}
        action={
          writes && (
            <a href={workHref("ways", "new")} {...buttonLook({ kind: "create" })}>
              + {t("book.compare")}
            </a>
          )
        }
      />
      {error && <Notice tone="bad">{error}</Notice>}
      {data?.ways.length === 0 && <p className="app-quiet">{t("book.ways.none")}</p>}
      <EntryList>
        {(data?.ways ?? []).map((w) => (
          <ListEntry
            key={w.id}
            title={w.name}
            href={workHref("ways", w.id)}
            current={w.id === current}
            sub={
              w.result.best === null
                ? t("book.ways.options", { count: w.options.length })
                : t("book.ways.best", {
                    name: w.options[w.result.best]?.name ?? "",
                    amount: f.round(w.result.margin),
                  })
            }
          />
        ))}
      </EntryList>
    </>
  );
}

export function WayPage({ entry }: { readonly entry: string | undefined }) {
  const { t } = useHousehold();
  const { data } = useWays();
  if (!data) return <p className="book-wait">{t("book.loading")}</p>;
  if (entry === "new") return <WayForm key="new" />;
  const way = data.ways.find((w) => w.id === entry);
  if (way) return <WayForm key={way.id} way={way} />;
  if (entry) return <Notice tone="warn">{t("book.error.not-found")}</Notice>;
  return (
    <div className="book-page book-page--form">
      <ColumnHead title={t("book.view.ways")} lead={t("book.ways.lead")} />
    </div>
  );
}

interface LineDraft {
  readonly label: string;
  /** With a minus for what comes in, because most lines are costs. */
  readonly amount: string;
  readonly when: LineWhen;
  readonly from: number;
}
interface OptionDraft {
  readonly name: string;
  readonly lines: readonly LineDraft[];
}
interface WayDraft {
  readonly name: string;
  readonly start: string;
  readonly months: string;
  readonly note: string;
  readonly options: readonly OptionDraft[];
}

/** The form keeps a month such as "2027-04"; the field holds its first day. What cannot be read stays as typed. */
const dayOf = (month: string) => (/^\d{4}-\d\d$/u.test(month) ? `${month}-01` : month);
const readMonth = (day: string) => (/^\d{4}-\d\d-01$/u.test(day) ? monthOf(day) : day);

/** Costs are typed without a sign; what is left at the end is worth something. */
const signed = (l: LineDraft) => (l.when === "end" ? 1 : -1) * (cents(l.amount) ?? 0);
const toOptions = (d: WayDraft): WayOption[] =>
  d.options.map((o) => ({
    name: o.name,
    lines: o.lines
      .filter((l) => cents(l.amount) !== null)
      .map((l) => ({
        label: l.label || "–",
        amount: signed(l),
        when: l.when,
        ...(l.from ? { from: l.from } : {}),
      })),
  }));

function WayForm({ way }: { readonly way?: Compared }) {
  const { t, f, router, today } = useHousehold();
  const saved = useMemo<WayDraft>(() => {
    const line = { label: "", amount: "", when: "month", from: 0 } as const;
    if (!way)
      return {
        name: "",
        start: addMonths(monthOf(today), 1),
        months: "36",
        note: "",
        options: [
          { name: `${t("book.ways.option")} 1`, lines: [line] },
          { name: `${t("book.ways.option")} 2`, lines: [line] },
        ],
      };
    return {
      name: way.name,
      start: way.start,
      months: String(way.months),
      note: way.note,
      options: way.options.map((o) => ({
        name: o.name,
        lines: o.lines.map((l) => ({
          label: l.label,
          amount: f.plain(l.when === "end" ? l.amount : -l.amount),
          when: l.when,
          from: l.from ?? 0,
        })),
      })),
    };
  }, [way, f, t, today]);
  const lengthOf = (d: WayDraft) => {
    const n = Number(d.months);
    return Number.isInteger(n) && n >= 1 && n <= 600 ? n : null;
  };
  return (
    <div className="book-page">
      <ColumnHead
        {...(way ? { over: t("book.view.ways") } : {})}
        title={way?.name ?? t("book.ways.new")}
      />
      <EditForm<WayDraft>
        saved={saved}
        id={way?.id}
        item={t("book.compare")}
        resource="ways"
        close={() => router.go(workHref("ways"))}
        opened={(id) => router.go(workHref("ways", id))}
        removeLabel={t("book.compare.remove")}
        invalid={(d) =>
          d.name.trim() === "" ||
          lengthOf(d) === null ||
          !/^\d{4}-\d{2}$/u.test(d.start) ||
          d.options.some((o) => o.name.trim() === "")
        }
        toRequest={(d) => ({
          name: d.name,
          start: d.start,
          months: lengthOf(d),
          note: d.note,
          options: toOptions(d),
        })}
      >
        {(d, set) => {
          const months = lengthOf(d);
          const change = (at: number, next: Partial<OptionDraft>) =>
            set({ options: d.options.map((o, i) => (i === at ? { ...o, ...next } : o)) });
          return (
            <>
              {months !== null && <Result draft={d} months={months} way={way} />}
              <div className="book-pair">
                <Field label={t("book.ways.question")}>
                  <input
                    value={d.name}
                    maxLength={120}
                    required
                    autoFocus={!way}
                    onChange={(e) => set({ name: e.target.value })}
                  />
                </Field>
                <Field label={t("book.ways.start")}>
                  <DayInput
                    precision="month"
                    stands="first"
                    value={dayOf(d.start)}
                    onChange={(day) => set({ start: readMonth(day) })}
                  />
                </Field>
                <Field label={t("book.ways.months")}>
                  <input
                    type="number"
                    min={1}
                    max={600}
                    value={d.months}
                    onChange={(e) => set({ months: e.target.value })}
                  />
                </Field>
              </div>
              <p className="app-quiet">{t("book.ways.signs")}</p>
              <div className="book-columns">
                {d.options.map((o, i) => (
                  <OptionCard
                    key={i}
                    option={o}
                    color={COLORS[i] ?? "var(--book-out)"}
                    change={(next) => change(i, next)}
                    remove={
                      d.options.length > 2
                        ? () => set({ options: d.options.filter((_, j) => j !== i) })
                        : undefined
                    }
                  />
                ))}
              </div>
              {d.options.length < COLORS.length && (
                <ButtonRow>
                  <Button
                    kind="create"
                    onClick={() =>
                      set({
                        options: [
                          ...d.options,
                          {
                            name: `${t("book.ways.option")} ${d.options.length + 1}`,
                            lines: [{ label: "", amount: "", when: "month", from: 0 }],
                          },
                        ],
                      })
                    }
                  >
                    + {t("book.ways.option")}
                  </Button>
                </ButtonRow>
              )}
            </>
          );
        }}
      </EditForm>
    </div>
  );
}

function OptionCard({
  option,
  color,
  change,
  remove,
}: {
  readonly option: OptionDraft;
  readonly color: string;
  readonly change: (next: Partial<OptionDraft>) => void;
  readonly remove: (() => void) | undefined;
}) {
  const { t } = useHousehold();
  const line = (at: number, next: Partial<LineDraft>) =>
    change({ lines: option.lines.map((l, i) => (i === at ? { ...l, ...next } : l)) });
  return (
    <Card label={option.name}>
      <div className="book-option">
        <span className="book-legend__key" style={{ background: color }} />
        <Field label={t("book.ways.option.name")}>
          <input
            value={option.name}
            maxLength={80}
            required
            onChange={(e) => change({ name: e.target.value })}
          />
        </Field>
        {remove && (
          <Button onClick={remove} aria-label={t("book.ways.option.remove", { name: option.name })}>
            ×
          </Button>
        )}
      </div>
      {option.lines.map((l, i) => {
        const nr = { nr: i + 1 };
        return (
          <div key={i} className="book-line">
            <input
              className="ba-input"
              aria-label={t("book.ways.line", nr)}
              placeholder={t("book.ways.line.what")}
              value={l.label}
              maxLength={80}
              onChange={(e) => line(i, { label: e.target.value })}
            />
            <MoneyInput
              label={`${t("book.ways.line", nr)}: ${t("book.amount")}`}
              value={l.amount}
              onChange={(amount) => line(i, { amount })}
            />
            <select
              className="ba-input"
              aria-label={`${t("book.ways.line", nr)}: ${t("book.plan.rhythm")}`}
              value={l.when}
              onChange={(e) => line(i, { when: e.target.value as LineWhen })}
            >
              {(["once", "month", "year", "end"] as const).map((w) => (
                <option key={w} value={w}>
                  {t(`book.ways.when.${w}`)}
                </option>
              ))}
            </select>
            <Button
              aria-label={t("book.ways.line.remove", nr)}
              onClick={() => change({ lines: option.lines.filter((_, j) => j !== i) })}
            >
              ×
            </Button>
          </div>
        );
      })}
      <ButtonRow>
        <Button
          kind="create"
          onClick={() =>
            change({ lines: [...option.lines, { label: "", amount: "", when: "month", from: 0 }] })
          }
        >
          + {t("book.ways.line.add")}
        </Button>
      </ButtonRow>
    </Card>
  );
}

/** The answer first, then the figures behind it; follows every change while typing. */
function Result({
  draft,
  months,
  way,
}: {
  readonly draft: WayDraft;
  readonly months: number;
  readonly way: Compared | undefined;
}) {
  const { t, f } = useHousehold();
  const result = useMemo(() => compareWays(toOptions(draft), months), [draft, months]);
  if (result.options.every((o) => o.total === 0)) return null;
  const best = result.best === null ? undefined : result.options[result.best];
  const next = result.next === null ? undefined : result.options[result.next];
  const most = Math.max(1, ...result.options.map((o) => Math.abs(o.total)));
  const valid = /^\d{4}-\d{2}$/u.test(draft.start) ? draft.start : "2000-01";
  return (
    <Card label={t("book.ways.result")}>
      <SectionTitle>{t("book.ways.result", { count: months })}</SectionTitle>
      <p className="book-answer">
        {best && next
          ? t("book.ways.answer", {
              best: best.name,
              next: next.name,
              amount: f.round(result.margin),
            })
          : t("book.ways.tie")}
      </p>
      {best && next && (
        <p className="app-quiet">
          {result.turn !== null &&
            result.turn > 1 &&
            `${t("book.ways.turn", { best: best.name, month: f.month(addMonths(valid, result.turn - 1)) })} `}
          {t("book.ways.margin", {
            best: best.name,
            amount: f.round(Math.round(result.margin / months)),
          })}
        </p>
      )}
      <ul className="book-totals">
        {result.options.map((o, i) => (
          <li key={i}>
            <span>{o.name}</span>
            <span className="book-totals__bar">
              <span
                style={{ width: `${(Math.abs(o.total) / most) * 100}%`, background: COLORS[i] }}
              />
            </span>
            <span className="book-money">{f.round(-o.total)}</span>
            {way && (
              <a href={`${workHref("outlook")}?way=${way.id}&option=${i}&from=${valid}`}>
                {t("book.ways.in-outlook")}
              </a>
            )}
          </li>
        ))}
      </ul>
      {months > 1 && (
        <Lines
          series={result.options.map((o, i) => ({
            name: o.name,
            color: COLORS[i] ?? "var(--book-out)",
            values: o.course.map((v) => -v),
          }))}
          labelAt={(i) => f.month(addMonths(valid, i))}
          format={f.round}
          axis={f.short}
          label={t("book.ways.course")}
        />
      )}
      <p className="app-quiet">{t("book.ways.how")}</p>
    </Card>
  );
}
