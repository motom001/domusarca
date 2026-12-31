/** The search in the app bar while the book is open: its pages and its bookings. */
import { useEffect, useMemo, useState } from "react";
import type { AppBarResult, AppBarSearch } from "@basis-app/ui";
import type { Router, Texts } from "@basis-app/workbench";
import type { Transaction } from "../../shared/model.ts";
import { STORAGE_PREFIX } from "../../shared/app.ts";
import { VIEWS, workHref } from "../../shared/work.ts";
import { ask } from "./client.ts";
import { formats } from "./format.ts";

/** Which book was open last on this device. */
const kept = (person: string) => `${STORAGE_PREFIX}book:${person}`;
export const recallBook = (person: string) => {
  try {
    return localStorage.getItem(kept(person));
  } catch {
    return null;
  }
};
export const keepBook = (person: string, book: string) => {
  try {
    localStorage.setItem(kept(person), book);
  } catch {
    // Without storage the first book opens.
  }
};

export function useBookSearch(texts: Texts, router: Router, person: string): AppBarSearch {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ q: string; list: readonly Transaction[] }>();
  const q = query.trim();
  useEffect(() => {
    const book = recallBook(person);
    if (!q || !book) return;
    let current = true;
    const timer = setTimeout(() => {
      ask<{ transactions: Transaction[] }>(
        "GET",
        `/books/${book}/transactions?limit=8&q=${encodeURIComponent(q)}`,
      ).then(
        ({ data }) => current && setFound({ q, list: data.transactions }),
        () => current && setFound({ q, list: [] }),
      );
    }, 200);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [q, person]);
  return useMemo(() => {
    const f = formats(texts.language);
    const small = q.toLocaleLowerCase(texts.language);
    const pages: AppBarResult[] = VIEWS.map((v) => ({
      id: v,
      label: texts.t(`book.view.${v}`),
      href: workHref(v),
    })).filter((p) => small && p.label.toLocaleLowerCase(texts.language).includes(small));
    const items = [
      ...pages,
      ...(found?.q === q ? found.list : []).map((x) => ({
        id: x.id,
        label: x.payee || x.note || texts.t("book.no-payee"),
        href: workHref("bookings", x.id),
        path: f.fullDay(x.date),
        sub: f.signed(x.amount),
      })),
    ];
    return {
      value: query,
      onChange: setQuery,
      onEnter: (words) =>
        router.go(`${workHref("bookings")}?q=${encodeURIComponent(words.trim())}`),
      label: texts.t("book.search"),
      placeholder: texts.t("book.search.hint"),
      results: {
        items,
        status:
          items.length > 0
            ? texts.t("book.search.found", { count: items.length })
            : texts.t(found?.q === q ? "book.bookings.nothing" : "book.loading"),
      },
    };
  }, [found, q, query, router, texts]);
}
