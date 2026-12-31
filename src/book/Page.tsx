/** The work area: choosing a book, its views on the left, and the bar that takes a change back. */
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { SideNav } from "@basis-app/ui";
import {
  PHONE_UP_TO,
  useNarrow,
  WorkArea,
  brandTitle,
  type Router,
  type Texts,
} from "@basis-app/workbench";
import type { Book } from "../../shared/model.ts";
import { APP, STORAGE_PREFIX } from "../../shared/app.ts";
import { WORK, workHref, workPlace, type View } from "../../shared/work.ts";
import { ask, type BookDetail, type Done } from "./client.ts";
import { errorText, HouseholdProvider, useHousehold } from "./household.tsx";
import { BookIcon } from "./icons.tsx";
import { OverviewPage } from "./Overview.tsx";
import { StartPage } from "./Start.tsx";

/** Which book was open last on this device. */
const kept = (person: string) => `${STORAGE_PREFIX}book:${person}`;
const recall = (person: string) => {
  try {
    return localStorage.getItem(kept(person));
  } catch {
    return null;
  }
};
const keep = (person: string, book: string) => {
  try {
    localStorage.setItem(kept(person), book);
  } catch {
    // Without storage the first book opens.
  }
};

/** The views that are there, in the order of the side bar. */
const GROUPS: readonly { title?: string; views: readonly View[] }[] = [{ views: ["overview"] }];

export function BookPage({
  router,
  texts,
  pathname,
  person,
}: {
  readonly router: Router;
  readonly texts: Texts;
  readonly pathname: string;
  readonly person: string;
}) {
  const narrow = useNarrow(PHONE_UP_TO);
  const [books, setBooks] = useState<readonly Book[]>();
  const [chosen, setChosen] = useState<string | null>(() => recall(person));
  const [starting, setStarting] = useState(false);
  const [detail, setDetail] = useState<BookDetail>();
  const [version, setVersion] = useState(0);
  const [done, setDone] = useState<Done | null>(null);
  const [error, setError] = useState<string>();
  const refresh = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    ask<{ books: Book[] }>("GET", "/books").then(
      ({ data }) => setBooks(data.books),
      (e: unknown) => setError(errorText(texts, e)),
    );
  }, [version, texts]);
  const id = books?.find((b) => b.id === chosen)?.id ?? books?.[0]?.id;
  useEffect(() => {
    if (id === undefined) return;
    let current = true;
    ask<BookDetail>("GET", `/books/${id}`).then(
      ({ data }) => current && setDetail(data),
      (e: unknown) => current && setError(errorText(texts, e)),
    );
    return () => {
      current = false;
    };
  }, [id, version, texts]);
  // What somebody else in the household entered shows when coming back to the page.
  useEffect(() => {
    const back = () => document.visibilityState === "visible" && refresh();
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [refresh]);

  const choose = useCallback(
    (book: string | null) => {
      setStarting(book === null);
      setDone(null);
      if (book !== null) {
        keep(person, book);
        setChosen(book);
      }
      router.go(WORK);
      refresh();
    },
    [person, refresh, router],
  );

  if (error && !detail)
    return (
      <div className="book-start">
        <p role="alert">{error}</p>
      </div>
    );
  if (!books) return <p className="book-wait">{texts.t("book.loading")}</p>;
  if (starting || id === undefined)
    return (
      <StartPage
        texts={texts}
        choose={choose}
        {...(books.length > 0 ? { back: () => setStarting(false) } : {})}
      />
    );
  if (detail?.book.id !== id) return <p className="book-wait">{texts.t("book.loading")}</p>;
  return (
    <HouseholdProvider
      {...{ detail, texts, router, narrow, version, refresh, choose }}
      onDone={setDone}
    >
      <Views pathname={pathname} person={person} books={books} />
      {done && <DoneBar done={done} close={() => setDone(null)} />}
    </HouseholdProvider>
  );
}

function Views({
  pathname,
  person,
  books,
}: {
  readonly pathname: string;
  readonly person: string;
  readonly books: readonly Book[];
}) {
  const { t, texts, book, narrow, choose } = useHousehold();
  const { view } = workPlace(pathname);
  useEffect(() => {
    document.title = brandTitle(undefined, APP.name, t(`book.view.${view}`));
  }, [t, view]);

  const nav = (
    <SideNav
      current={narrow && view === "overview" ? "" : view}
      locale={texts.language}
      texts={{
        label: t("book.views"),
        search: t("book.views.search"),
        nothing: t("book.views.nothing"),
        clearSearch: t("book.views.clear"),
      }}
      groups={GROUPS.map((g) => ({
        ...(g.title ? { title: t(g.title) } : {}),
        items: g.views.map((v) => ({
          id: v,
          label: t(`book.view.${v}`),
          href: workHref(v),
          icon: <BookIcon name={v} />,
        })),
      }))}
      head={
        <label className="book-choice">
          <span className="ba-sr">{t("book.choose")}</span>
          <select
            value={book.id}
            onChange={(e) => choose(e.target.value === "+" ? null : e.target.value)}
          >
            {books.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
            <option value="+">{t("book.another")}</option>
          </select>
        </label>
      }
      {...(book.example ? { note: t("book.example.note") } : {})}
    />
  );

  const page: ReactNode = <OverviewPage />;
  // On a phone the book opens with its first figure, the views follow below it.
  const home = narrow ? (
    <>
      <OverviewPage />
      {nav}
    </>
  ) : (
    nav
  );
  return (
    <WorkArea
      name={t("app.work")}
      texts={texts}
      open={view === "overview" ? undefined : view}
      home={WORK}
      views={home}
      page={narrow && view === "overview" ? null : page}
      person={person}
      storagePrefix={STORAGE_PREFIX}
    />
  );
}

/** Says what was changed and offers to take it back. Stays until the next change or its ×. */
function DoneBar({ done, close }: { readonly done: Done; readonly close: () => void }) {
  const { t, send } = useHousehold();
  const [error, setError] = useState<string>();
  useEffect(() => setError(undefined), [done]);
  const undo = () =>
    send("POST", `/changes/${done.id}/undo`).then(close, (e: Error) => setError(e.message));
  return (
    <div className="book-done" role="status">
      <span>{error ?? t(`book.done.${done.what}`)}</span>
      {!error && (
        <button type="button" onClick={() => void undo()}>
          <BookIcon name="undo" /> {t("book.undo")}
        </button>
      )}
      <button
        type="button"
        className="book-done__close"
        aria-label={t("book.close")}
        onClick={close}
      >
        ×
      </button>
    </div>
  );
}
