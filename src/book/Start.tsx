/** Where a book begins: a made-up one to look around, or an own one. */
import { useState } from "react";
import { ButtonRow, Button, Card, ColumnHead, Notice } from "@basis-app/ui";
import type { Texts } from "@basis-app/workbench";
import { ask } from "./client.ts";
import { errorText } from "./household.tsx";
import { RestoreBook } from "./Restore.tsx";

export function StartPage({
  texts,
  choose,
  back,
}: {
  readonly texts: Texts;
  readonly choose: (book: string) => void;
  readonly back?: () => void;
}) {
  const { t } = texts;
  const [name, setName] = useState(t("book.start.name.usual"));
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<string>();
  const start = (kind: "example" | "categories") => {
    setBusy(kind);
    setError(undefined);
    ask<{ id: string }>("POST", "/books", {
      name: kind === "example" ? t("book.start.example.name") : name,
      start: kind,
    }).then(
      ({ data }) => choose(data.id),
      (e: unknown) => {
        setError(errorText(texts, e));
        setBusy(undefined);
      },
    );
  };
  return (
    <div className="book-start">
      <div className="book-start__inner">
        <ColumnHead title={t("book.start.title")} lead={t("book.start.lead")} />
        {error && <Notice tone="bad">{error}</Notice>}
        <div className="book-start__ways">
          <Card label={t("book.start.example")}>
            <h2>{t("book.start.example")}</h2>
            <p>{t("book.start.example.lead")}</p>
            <ButtonRow>
              <Button
                kind="primary"
                busy={busy === "example"}
                disabled={busy !== undefined}
                onClick={() => start("example")}
              >
                {t("book.start.example.go")}
              </Button>
            </ButtonRow>
          </Card>
          <Card label={t("book.start.own")}>
            <form
              className="app-form"
              onSubmit={(e) => {
                e.preventDefault();
                start("categories");
              }}
            >
              <h2>{t("book.start.own")}</h2>
              <p>{t("book.start.own.lead")}</p>
              <label className="app-field">
                <span>{t("book.start.name")}</span>
                <input
                  value={name}
                  maxLength={80}
                  required
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <ButtonRow>
                <Button type="submit" busy={busy === "categories"} disabled={busy !== undefined}>
                  {t("book.start.own.go")}
                </Button>
              </ButtonRow>
            </form>
          </Card>
          <RestoreBook texts={texts} choose={choose} />
        </div>
        {back && <Button onClick={back}>{t("book.start.back")}</Button>}
      </div>
    </div>
  );
}
