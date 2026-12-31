/** The move from Actual: choose the export, see what would come, then take it over. */
import { useId, useRef, useState } from "react";
import { Button, ButtonRow, Card, Facts, Notice, SectionTitle, Tag } from "@basis-app/ui";
import type { ActualReport } from "../../shared/actual.ts";
import { ApiError, ask } from "./client.ts";
import { Field } from "./fields.tsx";
import { errorText, useHousehold } from "./household.tsx";

/** The server takes 45 MB of text, and base64 makes a file a third larger. */
const MOST = 33 * 1024 * 1024;

const base64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^[^,]*,/u, ""));
    reader.onerror = () => reject(new ApiError("other"));
    reader.readAsDataURL(file);
  });

export function ImportActual() {
  const { t, texts, book, writes, send, refresh, choose } = useHousehold();
  // Later exports belong to the book the first one made.
  const [into, setInto] = useState<"new" | "this">(
    book.source === "actual" && writes ? "this" : "new",
  );
  const input = useRef<HTMLInputElement>(null);
  const label = useId();
  const [name, setName] = useState<string>();
  const [file, setFile] = useState<string>();
  const [report, setReport] = useState<ActualReport>();
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState<"look" | "go">();
  const [error, setError] = useState<string>();

  const work = async (kind: "look" | "go", job: () => Promise<void>) => {
    setBusy(kind);
    setError(undefined);
    try {
      await job();
    } catch (e) {
      setError(e instanceof ApiError ? errorText(texts, e) : (e as Error).message);
    }
    setBusy(undefined);
  };
  const look = (data: string, where: "new" | "this") =>
    work("look", async () => {
      setReport(undefined);
      setDone(false);
      const path = where === "this" ? `/books/${book.id}/imports/actual` : "/imports/actual";
      setReport((await ask<ActualReport>("POST", path, { file: data, look: true })).data);
    });
  const choice = (chosen: File) => {
    setName(chosen.name);
    setFile(undefined);
    setReport(undefined);
    void work("look", async () => {
      if (chosen.size > MOST) throw new ApiError("too-large");
      const data = await base64(chosen);
      setFile(data);
      await look(data, into);
    });
  };
  const go = () =>
    work("go", async () => {
      if (into === "this") setReport(await send<ActualReport>("POST", "/imports/actual", { file }));
      else {
        setReport((await ask<ActualReport>("POST", "/imports/actual", { file })).data);
        refresh();
      }
      setDone(true);
    });

  const nothing = report && !done && Object.values(report.added).every((n) => n === 0);
  return (
    <Card label={t("book.import.actual")}>
      <SectionTitle>{t("book.import.actual")}</SectionTitle>
      <p>{t("book.actual.lead")}</p>
      <div className="app-form">
        {writes && (
          <Field label={t("book.actual.into")}>
            <select
              value={into}
              disabled={busy !== undefined}
              onChange={(e) => {
                const where = e.target.value as "new" | "this";
                setInto(where);
                if (file) void look(file, where);
              }}
            >
              <option value="new">{t("book.actual.into.new")}</option>
              <option value="this">{t("book.actual.into.this", { name: book.name })}</option>
            </select>
          </Field>
        )}
        <div className="app-field">
          <span id={label}>{t("book.actual.file")}</span>
          <ButtonRow>
            <Button disabled={busy !== undefined} onClick={() => input.current?.click()}>
              {t("book.actual.choose")}
            </Button>
          </ButtonRow>
          {name && <small>{name}</small>}
          <input
            ref={input}
            type="file"
            hidden
            aria-labelledby={label}
            accept=".zip,application/zip"
            onChange={(e) => {
              const chosen = e.target.files?.[0];
              // The same file again is a choice, too.
              e.target.value = "";
              if (chosen) choice(chosen);
            }}
          />
          <small className="app-quiet">{t("book.actual.how")}</small>
        </div>
      </div>
      {busy === "look" && <p className="app-quiet">{t("book.actual.looking")}</p>}
      {error && <Notice tone="bad">{error}</Notice>}
      {report && <Report report={report} done={done} />}
      {nothing && <Notice tone="good">{t("book.actual.nothing")}</Notice>}
      {report && !done && !nothing && (
        <ButtonRow>
          <Button kind="primary" busy={busy === "go"} disabled={busy !== undefined} onClick={go}>
            {t("book.actual.go")}
          </Button>
        </ButtonRow>
      )}
      {report && done && into === "new" && (
        <ButtonRow>
          <Button kind="primary" onClick={() => choose(report.book)}>
            {t("book.actual.open")}
          </Button>
        </ButtonRow>
      )}
    </Card>
  );
}

function Report({ report, done }: { readonly report: ActualReport; readonly done: boolean }) {
  const { t, f } = useHousehold();
  const { added, balances, hints } = report;
  const same = balances.every((b) => b.actual === b.here);
  const count = (n: number) => (n > 0 ? f.count(n) : null);
  return (
    <>
      <SectionTitle>{t(done ? "book.actual.result" : "book.actual.preview")}</SectionTitle>
      <Facts
        framed={false}
        rows={[
          ...(["transactions", "accounts", "categories", "plans", "pots"] as const).map((k) => ({
            label: t(`book.actual.added.${k}`),
            value: count(added[k]),
          })),
          { label: t("book.actual.known"), value: count(report.known) },
          {
            label: t("book.actual.period"),
            value:
              report.from && report.to && `${f.fullDay(report.from)} – ${f.fullDay(report.to)}`,
          },
        ]}
      />
      <SectionTitle>{t("book.actual.balances")}</SectionTitle>
      <ul className="book-rows">
        {balances.map((b) => (
          <li key={b.account_id}>
            <span className="book-rows__name">
              {b.name}
              {b.actual !== b.here && (
                <Tag small tone="warn">
                  {t("book.actual.balance.differs", { amount: f.money(b.actual) })}
                </Tag>
              )}
            </span>
            <span className="book-money">{f.money(b.here)}</span>
          </li>
        ))}
      </ul>
      <Notice tone={same ? "good" : "warn"}>
        {t(same ? "book.actual.balances.same" : "book.actual.balances.differ")}
      </Notice>
      {(hints.length > 0 || added.accounts > 0) && (
        <>
          <SectionTitle>{t("book.actual.hints")}</SectionTitle>
          <ul className="book-rows">
            {added.accounts > 0 && <li>{t("book.actual.kinds")}</li>}
            {hints.map((h) => (
              <li key={h.what}>
                <span className="book-rows__name">
                  {t(`book.actual.hint.${h.what}`)}
                  <br />
                  <span className="app-quiet">
                    {h.names.join(", ")}
                    {h.count > h.names.length && ` (${f.count(h.count)})`}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
