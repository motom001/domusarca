/** The work area: choosing a book, its views on the left, and the bar that takes a change back. */
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Button, Notice, SideNav } from "@basis-app/ui";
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
import { OutlookPage } from "./Outlook.tsx";
import { OverviewPage } from "./Overview.tsx";
import { PlanList, PlanPage } from "./Plans.tsx";
import { PotList, PotPage } from "./Pots.tsx";
import { ReportsPage } from "./Reports.tsx";
import { SettingsList, SettingsPage } from "./Settings.tsx";
import { WayList, WayPage } from "./Ways.tsx";
import { AccountList, AccountPage } from "./Wealth.tsx";
import { BookingList, BookingPage } from "./Bookings.tsx";
import { ImportPage } from "./Import.tsx";
import { keepBook, recallBook } from "./search.ts";
import { StartPage } from "./Start.tsx";

/** The views that are there, in the order of the side bar. */
const GROUPS: readonly { title?: string; views: readonly View[] }[] = [
  { views: ["overview", "bookings", "pots", "reports"] },
  { title: "book.views.ahead", views: ["plans", "outlook", "ways"] },
  { title: "book.views.more", views: ["wealth", "import", "settings"] },
];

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
  const [chosen, setChosen] = useState<string | null>(() => recallBook(person));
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
    if (id !== undefined) keepBook(person, id);
  }, [id, person]);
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
        keepBook(person, book);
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
  const { t, texts, book, narrow, choose, router } = useHousehold();
  const { search } = router.useLocation();
  const { view, entry } = workPlace(pathname);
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

  const { list, page } = contentOf(view, entry);
  // On a phone the book opens with its first figure, the views follow below it.
  const home = narrow ? (
    <>
      <OverviewPage />
      {nav}
    </>
  ) : (
    nav
  );
  // A view with a list shows the chosen entry beside it, on a phone one after the other.
  const columns =
    list === undefined
      ? { views: home, open: view === "overview" ? undefined : view, home: WORK }
      : narrow
        ? {
            list: (
              <>
                <p className="ba-wb-phonehead">
                  <a href={WORK}>‹ {t("app.work")}</a>
                </p>
                {list}
              </>
            ),
            open: entry,
            home: `${workHref(view)}${search}`,
          }
        : { views: nav, list, open: entry, home: WORK };
  return (
    <WorkArea
      {...columns}
      key={view}
      name={t(list === undefined ? "app.work" : `book.view.${view}`)}
      texts={texts}
      place={list === undefined ? "work" : view}
      {...(list === undefined
        ? {}
        : { usualColumns: () => ({ middle: view === "settings" || view === "ways" ? 320 : 460 }) })}
      page={narrow && view === "overview" ? null : page}
      person={person}
      storagePrefix={STORAGE_PREFIX}
      support={APP.sponsor}
    />
  );
}

const contentOf = (
  view: View,
  entry: string | undefined,
): { list?: ReactNode; page: ReactNode } => {
  switch (view) {
    case "bookings":
      return { list: <BookingList current={entry} />, page: <BookingPage entry={entry} /> };
    case "pots":
      return { list: <PotList current={entry} />, page: <PotPage entry={entry} /> };
    case "plans":
      return { list: <PlanList current={entry} />, page: <PlanPage entry={entry} /> };
    case "outlook":
      return { page: <OutlookPage entry={entry} /> };
    case "ways":
      return { list: <WayList current={entry} />, page: <WayPage entry={entry} /> };
    case "wealth":
      return { list: <AccountList current={entry} />, page: <AccountPage entry={entry} /> };
    case "settings":
      return { list: <SettingsList current={entry} />, page: <SettingsPage entry={entry} /> };
    case "reports":
      return { page: <ReportsPage /> };
    case "import":
      return { page: <ImportPage /> };
    default:
      return { page: <OverviewPage /> };
  }
};

/** Says what was changed and offers to take it back. Stays until the next change or its ×. */
function DoneBar({ done, close }: { readonly done: Done; readonly close: () => void }) {
  const { t, send } = useHousehold();
  const [error, setError] = useState<string>();
  useEffect(() => setError(undefined), [done]);
  const undo = () =>
    send("POST", `/changes/${done.id}/undo`).then(close, (e: Error) => setError(e.message));
  return (
    <div className="book-done">
      <Notice tone={error ? "warn" : "good"}>{error ?? t(`book.done.${done.what}`)}</Notice>
      {!error && (
        <Button small onClick={() => void undo()}>
          {t("book.undo")}
        </Button>
      )}
      <Button small onClick={close}>
        {t("book.close")}
      </Button>
    </div>
  );
}
