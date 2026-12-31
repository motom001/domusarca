/** How a loan is paid off: what each instalment pays in interest, and what is still owed afterwards. */
import { Fragment, useState } from "react";
import { ButtonRow, Button, Card, Disclosure, Facts, Notice, SectionTitle } from "@basis-app/ui";
import { Titled } from "./fields.tsx";
import type { Loan, LoanRow } from "../../shared/loan.ts";
import type { MoneyAccount } from "../../shared/model.ts";
import { workHref } from "../../shared/work.ts";
import { rhythmText } from "./format.ts";
import { useHousehold, useRead } from "./household.tsx";

const sums = (rows: readonly LoanRow[]) => ({
  amount: rows.reduce((s, r) => s + r.amount, 0),
  interest: rows.reduce((s, r) => s + r.interest, 0),
  principal: rows.reduce((s, r) => s + r.principal, 0),
  debt: rows.at(-1)?.debt ?? 0,
});

export function LoanCard({ account }: { readonly account: MoneyAccount }) {
  const { t, f, texts, plans, writes, send } = useHousehold();
  const { data, error } = useRead<Loan | null>(`/accounts/${account.id}/loan`);
  const [failed, setFailed] = useState<string>();
  const own = plans.filter((p) => p.to_account_id === account.id && !p.paused);
  const missing = data?.missing;
  const bad = error ?? failed;
  return (
    <Card label={t("book.loan")}>
      <SectionTitle>
        <Titled help="loans">{t("book.loan")}</Titled>
      </SectionTitle>
      {bad && <Notice tone="bad">{bad}</Notice>}
      {account.interest === null ? (
        <p className="app-quiet">{t("book.loan.no-interest")}</p>
      ) : (
        data === null && <p className="app-quiet">{t("book.loan.no-debt")}</p>
      )}
      {own.length === 0 && writes && (
        <p>
          <a href={`${workHref("plans", "new")}?to=${account.id}`}>{t("book.loan.plan")}</a>
        </p>
      )}
      {data && missing && (
        <>
          <Notice>
            {t("book.loan.missing", { amount: f.money(missing.amount), day: f.day(missing.day) })}
          </Notice>
          {writes && (
            <ButtonRow>
              <Button
                onClick={() => {
                  setFailed(undefined);
                  send("POST", `/accounts/${account.id}/balance`, {
                    ...{ balance: missing.balance, date: missing.day },
                    note: t("book.loan.interest"),
                  }).catch((e: Error) => setFailed(e.message));
                }}
              >
                {t("book.loan.add-interest")}
              </Button>
            </ButtonRow>
          )}
        </>
      )}
      {data && (
        <Facts
          framed={false}
          rows={[
            { label: t("book.loan.debt"), value: f.money(data.debt) },
            { label: t("book.loan.rate"), value: f.rate(data.interest) },
            ...own.map((p) => ({
              label: p.name,
              value: (
                <a href={workHref("plans", p.id)}>
                  {f.money(Math.abs(p.now))}, {rhythmText(texts, p.unit, p.every)}
                </a>
              ),
            })),
            {
              label: t("book.loan.final"),
              value:
                own.some((p) => p.last_amount !== null) && data.rows.length > 0
                  ? f.money(data.rows.at(-1)?.amount ?? 0)
                  : null,
            },
            { label: t("book.loan.paid-off"), value: data.paid_off && f.fullDay(data.paid_off) },
            {
              label: t("book.loan.open"),
              value: data.rows.length > 0 && data.open > 0 ? f.money(data.open) : null,
            },
            {
              label: t("book.loan.interest-left"),
              value: data.rows.length > 0 ? f.money(data.interest_left) : null,
            },
          ]}
        />
      )}
      {data && data.open > data.debt && <Notice tone="warn">{t("book.loan.too-small")}</Notice>}
      {data && data.rows.length > 0 && data.open <= data.debt && <Schedule rows={data.rows} />}
    </Card>
  );
}

/** One line for each year; its payments open below it. */
function Schedule({ rows }: { readonly rows: readonly LoanRow[] }) {
  const { t, f } = useHousehold();
  const [open, setOpen] = useState<readonly string[]>([]);
  const years = [...new Set(rows.map((r) => r.date.slice(0, 4)))];
  const cells = (r: Pick<LoanRow, "amount" | "interest" | "principal" | "debt">) => (
    <>
      <td className="book-money">{f.money(r.amount)}</td>
      <td className="book-money">{f.money(r.interest)}</td>
      <td className="book-money">{f.money(r.principal)}</td>
      <td className="book-money">{f.money(r.debt)}</td>
    </>
  );
  return (
    <div
      className="book-table book-table--loan"
      tabIndex={0}
      role="region"
      aria-label={t("book.loan")}
    >
      <table style={{ minWidth: "36rem" }}>
        <thead>
          <tr>
            <th scope="col">{t("book.loan.year")}</th>
            <th scope="col">{t("book.loan.payment")}</th>
            <th scope="col">{t("book.loan.interest")}</th>
            <th scope="col">{t("book.loan.principal")}</th>
            <th scope="col">{t("book.loan.debt-after")}</th>
          </tr>
        </thead>
        <tbody>
          {years.map((year) => {
            const own = rows.filter((r) => r.date.startsWith(year));
            const unfolded = open.includes(year);
            return (
              <Fragment key={year}>
                <tr>
                  <th scope="row">
                    <Disclosure
                      shape="row"
                      open={unfolded}
                      onToggle={() =>
                        setOpen((o) => (unfolded ? o.filter((y) => y !== year) : [...o, year]))
                      }
                    >
                      {year}
                    </Disclosure>
                  </th>
                  {cells(sums(own))}
                </tr>
                {unfolded &&
                  own.map((r, i) => (
                    <tr key={i}>
                      <th scope="row" className="book-table__nested">
                        {f.day(r.date)}
                      </th>
                      {cells(r)}
                    </tr>
                  ))}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
