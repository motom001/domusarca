/** Setting up the book: its categories, who may see it, what was changed, and taking it along. */
import { useMemo, useState } from "react";
import {
  Button,
  ButtonRow,
  Card,
  ColumnHead,
  EntryList,
  ListEntry,
  ListHead,
  Notice,
  SectionTitle,
  Tag,
  buttonLook,
} from "@basis-app/ui";
import {
  ROLES,
  type Category,
  type Change,
  type Group,
  type Report,
  type Role,
} from "../../shared/model.ts";
import { workHref } from "../../shared/work.ts";
import { bookingsHref } from "./Bookings.tsx";
import { CategoryOptions, depthStyle, EditForm, Field, useCsvHref, Titled } from "./fields.tsx";
import { useHousehold, useRead } from "./household.tsx";
import { RulePage, Rules } from "./Rules.tsx";

const SECTIONS = ["categories", "rules", "people", "history", "data"] as const;
type Section = (typeof SECTIONS)[number];

const sectionOf = (entry: string | undefined): Section | undefined =>
  SECTIONS.find((s) => s === entry) ??
  (/^(?:category|group)-/u.test(entry ?? "")
    ? "categories"
    : entry?.startsWith("rule-")
      ? "rules"
      : undefined);

export function SettingsList({ current }: { readonly current: string | undefined }) {
  const { t } = useHousehold();
  return (
    <>
      <ListHead title={t("book.view.settings")} />
      <EntryList>
        {SECTIONS.map((s) => (
          <ListEntry
            key={s}
            title={t(`book.settings.${s}`)}
            sub={t(`book.settings.${s}.lead`)}
            href={workHref("settings", s)}
            current={sectionOf(current) === s}
          />
        ))}
      </EntryList>
    </>
  );
}

export function SettingsPage({ entry }: { readonly entry: string | undefined }) {
  const { t, categories, groups, rules } = useHousehold();
  const [, what, id] = /^(category|group|rule)-(.+)$/u.exec(entry ?? "") ?? [];
  if (what === "category") {
    const category = categories.find((c) => c.id === id);
    if (category || id === "new")
      return <CategoryForm key={id} {...(category ? { category } : {})} />;
    return <Notice tone="warn">{t("book.error.not-found")}</Notice>;
  }
  if (what === "group") {
    const group = groups.find((g) => g.id === id);
    if (group || id === "new") return <GroupForm key={id} {...(group ? { group } : {})} />;
    return <Notice tone="warn">{t("book.error.not-found")}</Notice>;
  }
  if (what === "rule") {
    const rule = rules.find((r) => r.id === id);
    if (rule || id === "new") return <RulePage key={id} {...(rule ? { rule } : {})} />;
    return <Notice tone="warn">{t("book.error.not-found")}</Notice>;
  }
  switch (sectionOf(entry)) {
    case "rules":
      return <Rules />;
    case "people":
      return <People />;
    case "history":
      return <History />;
    case "data":
      return <Data />;
    default:
      return <Categories />;
  }
}

function Categories() {
  const { t, groups, placed, writes } = useHousehold();
  return (
    <div className="book-page">
      <ColumnHead
        title={<Titled help="sorting">{t("book.settings.categories")}</Titled>}
        lead={t("book.categories.lead")}
      />
      {writes && (
        <ButtonRow>
          <a href={workHref("settings", "category-new")} {...buttonLook({ kind: "create" })}>
            + {t("book.category")}
          </a>
          <a href={workHref("settings", "group-new")} {...buttonLook({ kind: "create" })}>
            + {t("book.group")}
          </a>
        </ButtonRow>
      )}
      <div className="book-columns">
        {groups.map((g) => (
          <Card key={g.id} label={g.name}>
            <SectionTitle
              action={
                writes && (
                  <a href={workHref("settings", `group-${g.id}`)} {...buttonLook({ small: true })}>
                    {t("book.group.change")}
                  </a>
                )
              }
            >
              {g.name}
            </SectionTitle>
            <EntryList>
              {placed(g.id).map(({ category: c, depth }) => (
                <ListEntry
                  key={c.id}
                  title={<span style={depthStyle(depth)}>{c.name}</span>}
                  href={workHref("settings", `category-${c.id}`)}
                  tag={c.hidden && <Tag small>{t("book.category.hidden")}</Tag>}
                />
              ))}
            </EntryList>
          </Card>
        ))}
      </div>
    </div>
  );
}

const byId = (list: readonly { readonly id: string; readonly name: string }[]) =>
  list.map((g) => (
    <option key={g.id} value={g.id}>
      {g.name}
    </option>
  ));

function CategoryForm({ category }: { readonly category?: Category }) {
  const { t, router, groups, category: find, categoryPath, send, writes } = useHousehold();
  const { search } = router.useLocation();
  const above = category ? category.parent_id : new URLSearchParams(search).get("in");
  const [into, setInto] = useState("");
  const [error, setError] = useState<string>();
  const saved = useMemo(
    () => ({
      name: category?.name ?? "",
      place:
        find(above)?.id ??
        `group:${category?.group_id ?? groups.find((g) => !g.income)?.id ?? groups[0]?.id ?? ""}`,
      hidden: category?.hidden ?? false,
    }),
    [category, groups, find, above],
  );
  const back = () => router.go(workHref("settings", "categories"));
  return (
    <div className="book-page book-page--form">
      <ColumnHead
        {...(category ? { over: categoryPath(category.parent_id) ?? t("book.category") } : {})}
        title={category?.name ?? t("book.category.new")}
        {...(category
          ? {
              lead: (
                <a href={bookingsHref({ category: category.id })}>{t("book.category.bookings")}</a>
              ),
            }
          : {})}
      />
      {category && writes && (
        <ButtonRow>
          <a
            href={`${workHref("settings", "category-new")}?in=${category.id}`}
            {...buttonLook({ kind: "create" })}
          >
            + {t("book.category.below")}
          </a>
        </ButtonRow>
      )}
      <EditForm<{ name: string; place: string; hidden: boolean }>
        saved={saved}
        id={category?.id}
        item={t("book.category")}
        resource="categories"
        close={back}
        removeLabel={t("book.category.remove")}
        invalid={(d) => d.name.trim() === "" || d.place === "group:"}
        toRequest={({ place, ...d }) => ({
          ...d,
          ...(place.startsWith("group:")
            ? { group_id: place.slice(6), parent_id: null }
            : { parent_id: place }),
        })}
      >
        {(d, set) => (
          <>
            <Field label={t("book.name")}>
              <input
                value={d.name}
                maxLength={80}
                required
                autoFocus={!category}
                onChange={(e) => set({ name: e.target.value })}
              />
            </Field>
            <Field label={t("book.category.in")}>
              <select value={d.place} onChange={(e) => set({ place: e.target.value })}>
                <CategoryOptions
                  without={category?.id}
                  group={(name) => t("book.category.direct", { name })}
                />
              </select>
            </Field>
            {category && (
              <label className="book-check">
                <input
                  type="checkbox"
                  checked={d.hidden}
                  onChange={(e) => set({ hidden: e.target.checked })}
                />
                <span>
                  {t("book.category.hide")}
                  <small className="app-quiet">{t("book.category.hide.hint")}</small>
                </span>
              </label>
            )}
          </>
        )}
      </EditForm>
      {category && writes && (
        <Card label={t("book.category.merge")}>
          <SectionTitle>{t("book.category.merge")}</SectionTitle>
          <p className="app-quiet">{t("book.category.merge.lead")}</p>
          <form
            className="book-inline"
            onSubmit={(e) => {
              e.preventDefault();
              send("POST", `/categories/${category.id}/merge`, { into }).then(back, (x: Error) =>
                setError(x.message),
              );
            }}
          >
            <Field label={t("book.category.into")}>
              <select value={into} onChange={(e) => setInto(e.target.value)}>
                <option value="">{t("book.please-choose")}</option>
                <CategoryOptions without={category.id} />
              </select>
            </Field>
            <Button type="submit" disabled={!into}>
              {t("book.category.merge.go")}
            </Button>
          </form>
          {error && <Notice tone="bad">{error}</Notice>}
        </Card>
      )}
    </div>
  );
}

function GroupForm({ group }: { readonly group?: Group }) {
  const { t, router, groups } = useHousehold();
  const saved = useMemo(
    () => ({
      name: group?.name ?? "",
      income: group?.income ?? false,
      position: group?.position ?? Math.max(0, ...groups.map((g) => g.position + 1)),
    }),
    [group, groups],
  );
  return (
    <div className="book-page book-page--form">
      <ColumnHead
        {...(group ? { over: t("book.group") } : {})}
        title={group?.name ?? t("book.group.new")}
      />
      <EditForm<{ name: string; income: boolean; position: number }>
        saved={saved}
        id={group?.id}
        item={t("book.group")}
        resource="groups"
        close={() => router.go(workHref("settings", "categories"))}
        removeLabel={t("book.group.remove")}
        invalid={(d) => d.name.trim() === ""}
        toRequest={(d) => d}
      >
        {(d, set) => (
          <>
            <Field label={t("book.name")}>
              <input
                value={d.name}
                maxLength={80}
                required
                autoFocus={!group}
                onChange={(e) => set({ name: e.target.value })}
              />
            </Field>
            <label className="book-check">
              <input
                type="checkbox"
                checked={d.income}
                onChange={(e) => set({ income: e.target.checked })}
              />
              <span>{t("book.group.income")}</span>
            </label>
          </>
        )}
      </EditForm>
    </div>
  );
}

function People() {
  const { t, owner, members, send } = useHousehold();
  const { data } = useRead<{ people: readonly { id: string; name: string }[] }>(
    owner ? "/people" : null,
  );
  const [person, setPerson] = useState("");
  const [role, setRole] = useState<Role>("editor");
  const [error, setError] = useState<string>();
  const act = (work: Promise<unknown>) => {
    setError(undefined);
    work.then(
      () => setPerson(""),
      (e: Error) => setError(e.message),
    );
  };
  const others = (data?.people ?? []).filter((p) => !members.some((m) => m.person_id === p.id));
  const roles = ROLES.map((r) => (
    <option key={r} value={r}>
      {t(`book.role.${r}`)}
    </option>
  ));
  return (
    <div className="book-page book-page--form">
      <ColumnHead
        title={<Titled help="together">{t("book.settings.people")}</Titled>}
        lead={t("book.people.lead")}
      />
      {error && <Notice tone="bad">{error}</Notice>}
      <Card label={t("book.settings.people")}>
        <ul className="book-rows">
          {members.map((m) => (
            <li key={m.id}>
              <span className="book-rows__name">{m.name}</span>
              {owner ? (
                <span className="book-inline">
                  <span className="app-field">
                    <select
                      aria-label={t("book.role.of", { name: m.name })}
                      value={m.role}
                      onChange={(e) =>
                        act(
                          send("POST", "/members", {
                            ...{ person_id: m.person_id, name: m.name, role: e.target.value },
                          }),
                        )
                      }
                    >
                      {roles}
                    </select>
                  </span>
                  <Button onClick={() => act(send("DELETE", `/members/${m.id}`))}>
                    {t("book.people.remove")}
                  </Button>
                </span>
              ) : (
                <span className="app-quiet">{t(`book.role.${m.role}`)}</span>
              )}
            </li>
          ))}
        </ul>
      </Card>
      {owner && (
        <Card label={t("book.people.add")}>
          <SectionTitle>{t("book.people.add")}</SectionTitle>
          {others.length === 0 ? (
            <p className="app-quiet">{t("book.people.nobody")}</p>
          ) : (
            <form
              className="book-inline"
              onSubmit={(e) => {
                e.preventDefault();
                const name = others.find((p) => p.id === person)?.name;
                if (name) act(send("POST", "/members", { person_id: person, name, role }));
              }}
            >
              <Field label={t("book.people.who")}>
                <select value={person} onChange={(e) => setPerson(e.target.value)}>
                  <option value="">{t("book.please-choose")}</option>
                  {byId(others)}
                </select>
              </Field>
              <Field label={t("book.role")}>
                <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
                  {roles}
                </select>
              </Field>
              <Button type="submit" kind="primary" disabled={!person}>
                {t("book.people.let-in")}
              </Button>
            </form>
          )}
        </Card>
      )}
    </div>
  );
}

function History() {
  const { t, texts, send, writes } = useHousehold();
  const { data } = useRead<{ changes: readonly Change[] }>("/changes?limit=100");
  const [error, setError] = useState<string>();
  const time = useMemo(
    () => new Intl.DateTimeFormat(texts.language, { dateStyle: "medium", timeStyle: "short" }),
    [texts.language],
  );
  return (
    <div className="book-page book-page--form">
      <ColumnHead
        title={<Titled help="undo">{t("book.settings.history")}</Titled>}
        lead={t("book.history.lead")}
      />
      {error && <Notice tone="warn">{error}</Notice>}
      {data?.changes.length === 0 && <p className="app-quiet">{t("book.history.none")}</p>}
      {(data?.changes.length ?? 0) > 0 && (
        <Card label={t("book.settings.history")}>
          <ul className="book-rows">
            {data?.changes.map((c) => (
              <li key={c.id}>
                <span className="book-rows__name">
                  {t(`book.done.${c.what}`)}
                  {c.detail && `: ${c.detail}`}
                  <small className="app-quiet">
                    {time.format(new Date(c.at))}, {c.by}
                  </small>
                </span>
                {c.undone ? (
                  <Tag small>{t("book.history.undone")}</Tag>
                ) : (
                  writes &&
                  c.what !== "book.start" && (
                    <Button
                      small
                      onClick={() => {
                        setError(undefined);
                        send("POST", `/changes/${c.id}/undo`).catch((e: Error) =>
                          setError(e.message),
                        );
                      }}
                    >
                      {t("book.undo")}
                    </Button>
                  )
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

function Data() {
  const { t, book, owner, send, choose, today } = useHousehold();
  const [name, setName] = useState(book.name);
  const [confirm, setConfirm] = useState("");
  const { data: report } = useRead<Report>("/report");
  const [year, setYear] = useState("");
  const csvHref = useCsvHref();
  const newest = Number(today.slice(0, 4));
  const years = newest - Number((report?.first ?? today).slice(0, 4)) + 1;
  const [error, setError] = useState<string>();
  const fail = (e: Error) => setError(e.message);
  return (
    <div className="book-page book-page--form">
      <ColumnHead title={t("book.settings.data")} lead={t("book.data.lead")} />
      {error && <Notice tone="bad">{error}</Notice>}
      {owner && (
        <Card label={t("book.data.name")}>
          <SectionTitle>{t("book.data.name")}</SectionTitle>
          <form
            className="book-inline"
            onSubmit={(e) => {
              e.preventDefault();
              setError(undefined);
              send("PATCH", "", { name }).catch(fail);
            }}
          >
            <Field label={t("book.name")}>
              <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Button type="submit" disabled={!name.trim() || name === book.name}>
              {t("book.data.rename")}
            </Button>
          </form>
        </Card>
      )}
      <Card label={t("book.data.export")}>
        <SectionTitle>
          <Titled help="take-along">{t("book.data.export")}</Titled>
        </SectionTitle>
        <p>{t("book.data.export.lead")}</p>
        <ButtonRow>
          <a
            href={`/api/v1/books/${book.id}/export`}
            download={`${book.name}.json`}
            {...buttonLook()}
          >
            {t("book.data.export.go")}
          </a>
        </ButtonRow>
        <p>{t("book.data.restore.lead")}</p>
        <ButtonRow>
          <Button onClick={() => choose(null)}>{t("book.data.restore.go")}</Button>
        </ButtonRow>
      </Card>
      <Card label={t("book.data.csv")}>
        <SectionTitle>{t("book.data.csv")}</SectionTitle>
        <p>{t("book.data.csv.lead")}</p>
        <div className="book-inline">
          <Field label={t("book.data.csv.time")}>
            <select value={year} onChange={(e) => setYear(e.target.value)}>
              <option value="">{t("book.data.csv.all")}</option>
              {Array.from({ length: years }, (_, i) => newest - i).map((y) => (
                <option key={y}>{y}</option>
              ))}
            </select>
          </Field>
          <a
            href={csvHref(year ? { from: `${year}-01-01`, to: `${year}-12-31` } : {})}
            download={`${[book.name, year].filter(Boolean).join(" ")}.csv`}
            {...buttonLook()}
          >
            {t("book.data.csv.go")}
          </a>
        </div>
      </Card>
      {owner && (
        <Card label={t("book.data.remove")}>
          <SectionTitle>{t("book.data.remove")}</SectionTitle>
          <p>{t("book.data.remove.lead", { name: book.name })}</p>
          <form
            className="book-inline"
            onSubmit={(e) => {
              e.preventDefault();
              setError(undefined);
              send("DELETE", `?confirm=${encodeURIComponent(confirm)}`).then(
                () => choose(""),
                fail,
              );
            }}
          >
            <Field label={t("book.data.remove.confirm")}>
              <input
                value={confirm}
                autoComplete="off"
                onChange={(e) => setConfirm(e.target.value)}
              />
            </Field>
            <Button type="submit" kind="danger" disabled={confirm !== book.name}>
              {t("book.data.remove.go")}
            </Button>
          </form>
        </Card>
      )}
    </div>
  );
}
