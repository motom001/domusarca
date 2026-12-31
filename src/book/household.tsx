/** The open book, for every view: what it is made of, how to read more and how to change it. */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { Router, Texts } from "@basis-app/workbench";
import { inOrder, pathOf, type Placed } from "../../shared/categories.ts";
import type { Category, MoneyAccount } from "../../shared/model.ts";
import { ApiError, ask, type BookDetail, type Done } from "./client.ts";
import { formats, type Formats } from "./format.ts";

export interface Household extends BookDetail {
  readonly texts: Texts;
  readonly t: Texts["t"];
  readonly f: Formats;
  readonly router: Router;
  readonly narrow: boolean;
  /** May change something; viewers only look. */
  readonly writes: boolean;
  readonly owner: boolean;
  readonly category: (id: string | null) => Category | undefined;
  /** The name with those of the categories it stands in: "Car › Petrol". */
  readonly categoryPath: (id: string | null) => string | undefined;
  /** The categories of a group, each followed by those below it. */
  readonly placed: (group: string) => readonly Placed<Category>[];
  readonly account: (id: string | null) => MoneyAccount | undefined;
  /** Goes up with every change, so that what is shown is read again. */
  readonly version: number;
  /** Changes something and reads everything shown again. The answer carries words people understand. */
  readonly send: <T = { id: string }>(
    method: "POST" | "PATCH" | "DELETE",
    path: string,
    body?: unknown,
  ) => Promise<T>;
  readonly refresh: () => void;
  /** Opens another book, or null for the page where books begin. */
  readonly choose: (book: string | null) => void;
}

const Context = createContext<Household | null>(null);

export function useHousehold(): Household {
  const value = useContext(Context);
  if (!value) throw new Error("No open book");
  return value;
}

export const errorText = (texts: Texts, error: unknown) => {
  const { code, field } = error instanceof ApiError ? error : new ApiError("other");
  for (const key of [`book.error.${code}.${field ?? ""}`, `book.error.${code}`])
    if (texts.has(key)) return texts.t(key);
  return texts.t("book.error.other");
};

export function HouseholdProvider({
  detail,
  texts,
  router,
  narrow,
  version,
  refresh,
  choose,
  onDone,
  children,
}: {
  readonly detail: BookDetail;
  readonly texts: Texts;
  readonly router: Router;
  readonly narrow: boolean;
  readonly version: number;
  readonly refresh: () => void;
  readonly choose: (book: string | null) => void;
  readonly onDone: (done: Done | null) => void;
  readonly children: ReactNode;
}) {
  const id = detail.book.id;
  const send = useCallback(
    async <T,>(method: "POST" | "PATCH" | "DELETE", path: string, body?: unknown): Promise<T> => {
      try {
        const { data, done } = await ask<T>(method, `/books/${id}${path}`, body);
        onDone(done);
        refresh();
        return data;
      } catch (error) {
        throw new Error(errorText(texts, error));
      }
    },
    [id, onDone, refresh, texts],
  );
  const value = useMemo<Household>(() => {
    const categories = new Map(detail.categories.map((c) => [c.id, c]));
    const order = inOrder(detail.categories);
    const placed = new Map(
      detail.groups.map((g) => [g.id, order.filter((p) => p.category.group_id === g.id)]),
    );
    const accounts = new Map(detail.accounts.map((a) => [a.id, a]));
    return {
      ...detail,
      ...{ texts, router, narrow, version, refresh, choose, send },
      t: (key, values) => texts.t(key, values),
      f: formats(texts.language),
      writes: detail.book.role !== "viewer",
      owner: detail.book.role === "owner",
      category: (c) => (c === null ? undefined : categories.get(c)),
      categoryPath: (c) =>
        (c === null ? undefined : pathOf((id) => categories.get(id), c)) || undefined,
      placed: (g) => placed.get(g) ?? [],
      account: (a) => (a === null ? undefined : accounts.get(a)),
    };
  }, [detail, texts, router, narrow, version, refresh, choose, send]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export interface Read<T> {
  readonly data: T | undefined;
  readonly error: string | undefined;
}

/** Reads something of the book, and again after every change; old values stay until the new are here. */
export function useRead<T>(path: string | null): Read<T> {
  const { book, texts, version } = useHousehold();
  const [state, setState] = useState<Read<T> & { path: string | null }>({
    ...{ data: undefined, error: undefined, path },
  });
  const url = path === null ? null : `/books/${book.id}${path}`;
  useEffect(() => {
    if (url === null) return;
    let current = true;
    ask<T>("GET", url).then(
      ({ data }) => current && setState({ data, error: undefined, path }),
      (error: unknown) =>
        current && setState({ data: undefined, error: errorText(texts, error), path }),
    );
    return () => {
      current = false;
    };
  }, [url, path, texts, version]);
  return state;
}
