/** Bringing a book back from its own file: choose it, see what is in it, then make a new book of it. */
import { useId, useRef, useState } from "react";
import { Button, ButtonRow, Card, Facts, Notice } from "@basis-app/ui";
import type { Texts } from "@basis-app/workbench";
import type { BookReport } from "../../shared/model.ts";
import { isDay } from "../../shared/dates.ts";
import { Field } from "./fields.tsx";
import { ApiError, ask, base64, MOST_FILE, packed } from "./client.ts";
import { formats } from "./format.ts";
import { errorText } from "./household.tsx";

export function RestoreBook({
  texts,
  choose,
}: {
  readonly texts: Texts;
  readonly choose: (book: string) => void;
}) {
  const { t } = texts;
  const f = formats(texts.language);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const [file, setFile] = useState<string>();
  const [report, setReport] = useState<BookReport>();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState<"look" | "go">();
  const [error, setError] = useState<string>();
  const work = async (kind: "look" | "go", job: () => Promise<void>) => {
    setBusy(kind);
    setError(undefined);
    try {
      await job();
    } catch (e) {
      setError(errorText(texts, e));
    }
    setBusy(undefined);
  };
  const look = (chosen: File) =>
    work("look", async () => {
      setReport(undefined);
      const sent = await packed(chosen);
      if (sent.size > MOST_FILE) throw new ApiError("too-large");
      const content = await base64(sent);
      const { data } = await ask<BookReport>("POST", "/imports/book", {
        file: content,
        look: true,
      });
      setFile(content);
      setName(data.name);
      setReport(data);
    });
  return (
    <Card label={t("book.restore")}>
      <form
        className="app-form"
        onSubmit={(e) => {
          e.preventDefault();
          void work("go", async () => {
            choose((await ask<BookReport>("POST", "/imports/book", { file, name })).data.id);
          });
        }}
      >
        <h2>{t("book.restore")}</h2>
        <p>{t("book.restore.lead")}</p>
        <ButtonRow>
          <Button disabled={busy !== undefined} onClick={() => input.current?.click()}>
            {t(report ? "book.file.other" : "book.file.choose")}
          </Button>
        </ButtonRow>
        <input
          ref={input}
          type="file"
          hidden
          aria-label={t("book.restore.file")}
          accept=".json,application/json"
          onChange={(e) => {
            const chosen = e.target.files?.[0];
            // The same file again is a choice, too.
            e.target.value = "";
            if (chosen) void look(chosen);
          }}
        />
        {busy === "look" && <p className="app-quiet">{t("book.actual.looking")}</p>}
        {error && <Notice tone="bad">{error}</Notice>}
        {report && (
          <>
            <Facts
              framed={false}
              rows={[
                {
                  label: t("book.restore.saved"),
                  value: isDay(report.saved) ? f.fullDay(report.saved) : null,
                },
                ...(["transactions", "accounts", "categories", "plans", "pots"] as const).map(
                  (k) => ({
                    label: t(k === "pots" ? "book.view.pots" : `book.actual.added.${k}`),
                    value: report.added[k] > 0 ? f.count(report.added[k]) : null,
                  }),
                ),
                {
                  label: t("book.actual.period"),
                  value:
                    report.from &&
                    report.to &&
                    `${f.fullDay(report.from)} – ${f.fullDay(report.to)}`,
                },
              ]}
            />
            <Field label={t("book.data.name")}>
              <input
                id={id}
                value={name}
                maxLength={80}
                required
                onChange={(e) => setName(e.target.value)}
              />
            </Field>
            <ButtonRow>
              <Button
                type="submit"
                kind="primary"
                busy={busy === "go"}
                disabled={busy !== undefined || name.trim() === ""}
              >
                {t("book.restore.go")}
              </Button>
            </ButtonRow>
          </>
        )}
      </form>
    </Card>
  );
}
