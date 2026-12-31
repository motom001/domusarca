/** Where a book begins: a made-up one to look around, or an own one. */
import { useState } from "react";
import { Button, Notice } from "@basis-app/ui";
import type { Texts } from "@basis-app/workbench";
import { ask } from "./client.ts";
import { errorText } from "./household.tsx";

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
        <h1>{t("book.start.title")}</h1>
        <p className="book-start__lead">{t("book.start.lead")}</p>
        {error && <Notice tone="bad">{error}</Notice>}
        <div className="book-start__ways">
          <section className="book-panel">
            <h2>{t("book.start.example")}</h2>
            <p>{t("book.start.example.lead")}</p>
            <Button
              kind="primary"
              busy={busy === "example"}
              disabled={busy !== undefined}
              onClick={() => start("example")}
            >
              {t("book.start.example.go")}
            </Button>
          </section>
          <form
            className="book-panel"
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
            <Button type="submit" busy={busy === "categories"} disabled={busy !== undefined}>
              {t("book.start.own.go")}
            </Button>
          </form>
        </div>
        {back && (
          <Button kind="link" onClick={back}>
            {t("book.start.back")}
          </Button>
        )}
      </div>
    </div>
  );
}
