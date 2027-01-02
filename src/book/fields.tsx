/** Fields and the form every page of the book uses, on top of the family's save bar and picker. */
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  CheckField,
  DATE_TEXTS_DE,
  DATE_TEXTS_EN,
  DateInput,
  Field,
  HELP_SIGN_TEXTS_DE,
  HELP_SIGN_TEXTS_EN,
  HelpSign,
  Picker,
  PICKER_TEXTS_DE,
  PICKER_TEXTS_EN,
  SAVE_BAR_TEXTS_DE,
  SAVE_BAR_TEXTS_EN,
  SaveBar,
  sameState,
  useDraft,
  type DateInputProps,
  type FieldLink,
  type PickerItem,
} from "@basis-app/ui";
import { withBelow, type Placed } from "../../shared/categories.ts";
import type { Category } from "../../shared/model.ts";
import { manualHref, type ManualSection } from "../../shared/manual.ts";
import { parseMoney } from "../../shared/money.ts";
import { useHousehold } from "./household.tsx";
import { BookIcon } from "./icons.tsx";

/** A title with the "?" of the family behind it, which opens the matching section of the manual. */
export function Titled({
  help,
  children,
}: {
  readonly help: ManualSection;
  readonly children: string;
}) {
  const { texts } = useHousehold();
  return (
    <>
      {children}{" "}
      <HelpSign
        href={manualHref(texts.language, help)}
        about={children}
        texts={texts.language.startsWith("de") ? HELP_SIGN_TEXTS_DE : HELP_SIGN_TEXTS_EN}
      />
    </>
  );
}

export { CheckField, Field };

/** A day, with the calendar of the family behind it. */
export function DayInput(props: Omit<DateInputProps, "locale" | "texts">) {
  const { texts } = useHousehold();
  const de = texts.language.startsWith("de");
  return (
    <DateInput {...props} locale={texts.language} texts={de ? DATE_TEXTS_DE : DATE_TEXTS_EN} />
  );
}

/** An amount as it is typed; `null` while it cannot be read. */
export const cents = (text: string) => parseMoney(text);

export function MoneyInput({
  value,
  onChange,
  label,
  autoFocus,
  className,
  percent,
  ...link
}: Partial<FieldLink> & {
  readonly value: string;
  /** The field holds a percentage. */
  readonly percent?: boolean;
  readonly onChange: (value: string) => void;
  /** Needed where no `Field` names it. */
  readonly label?: string;
  readonly autoFocus?: boolean;
  readonly className?: string;
}) {
  const { t, f } = useHousehold();
  const bad = value.trim() !== "" && cents(value) === null;
  return (
    <input
      className={`ba-input book-input-money ${className ?? ""}`}
      inputMode="decimal"
      autoComplete="off"
      placeholder={percent ? "0" : f.plain(0)}
      value={value}
      aria-label={label}
      {...link}
      aria-invalid={bad || undefined}
      title={bad ? t("book.error.invalid.amount") : undefined}
      autoFocus={autoFocus}
      onChange={(e) => onChange(e.target.value)}
      onBlur={() => {
        const read = cents(value);
        if (read !== null) onChange(percent ? f.number(read) : f.plain(read));
      }}
    />
  );
}

export function AccountSelect({
  value,
  onChange,
  none,
  without,
  ...link
}: Partial<FieldLink> & {
  readonly value: string;
  readonly onChange: (id: string) => void;
  /** Offers to choose none, in these words. */
  readonly none?: string;
  readonly without?: string;
}) {
  const { accounts } = useHousehold();
  return (
    <select {...link} className="ba-input" value={value} onChange={(e) => onChange(e.target.value)}>
      {none !== undefined && <option value="">{none}</option>}
      {accounts
        .filter((a) => (!a.closed || a.id === value) && a.id !== without)
        .map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
    </select>
  );
}

/** The bookings of a time as a table for a spreadsheet. */
export const useCsvHref = () => {
  const { book, texts } = useHousehold();
  return (time: { readonly from?: string; readonly to?: string } = {}) =>
    `/api/v1/books/${book.id}/export.csv?${new URLSearchParams({
      ...time,
      language: texts.language.startsWith("de") ? "de" : "en",
    }).toString()}`;
};

/** Sets an entry in by how deep it lies. */
export const depthStyle = (depth: number) =>
  depth > 0 ? { paddingInlineStart: `${depth * 1.25}rem` } : undefined;

/** What can be chosen; a hidden category stays while something below it is shown. */
export const offered = (list: readonly Placed<Category>[], value: string | null = null) => {
  const all = list.map((p) => p.category);
  return list.filter(({ category: c }) => {
    if (!c.hidden || c.id === value) return true;
    const below = withBelow(all, c.id);
    return all.some((o) => below.has(o.id) && (!o.hidden || o.id === value));
  });
};

/** All categories for a select, set in by how deep they lie. */
export function CategoryOptions({
  without,
  group,
}: {
  /** Leaves out this category and everything below it. */
  readonly without?: string | undefined;
  /** Offers each group too, in these words, as `group:<id>`. */
  readonly group?: (name: string) => string;
}) {
  const { groups, categories, placed } = useHousehold();
  const left = without === undefined ? undefined : withBelow(categories, without);
  return groups.map((g) => (
    <optgroup key={g.id} label={g.name}>
      {group && <option value={`group:${g.id}`}>{group(g.name)}</option>}
      {placed(g.id)
        .filter((p) => !left?.has(p.category.id))
        .map(({ category: c, depth }) => (
          <option key={c.id} value={c.id}>
            {"\u2003".repeat(depth)}
            {c.name}
          </option>
        ))}
    </optgroup>
  ));
}

/** Choosing a category by typing a few letters; the usual ones stand on top. */
export function CategoryPicker({
  value,
  onChange,
  label,
  labelledBy,
  suggested,
  income,
}: {
  readonly value: string | null;
  readonly onChange: (id: string | null) => void;
  readonly label: string;
  readonly labelledBy?: string;
  readonly suggested?: string | null | undefined;
  /** Shows the groups of income first. */
  readonly income?: boolean;
}) {
  const { t, texts, groups, placed, category, categoryPath } = useHousehold();
  const sorted = [...groups].sort(
    (a, b) => Number(b.income === (income === true)) - Number(a.income === (income === true)),
  );
  const proposal = category(suggested ?? null);
  return (
    <Picker
      showValue
      value={value ?? ""}
      groups={[
        { items: [{ id: "", label: t("book.no-category") }] },
        ...sorted.map((g) => ({
          title: g.name,
          items: offered(placed(g.id), value).map(({ category: c, depth }) => ({
            ...{ id: c.id, label: c.name, depth, disabled: c.hidden && c.id !== value },
          })),
        })),
      ].filter((g) => g.items.length > 0)}
      suggestions={
        proposal
          ? [
              {
                ...{ id: proposal.id, label: proposal.name },
                ...(proposal.parent_id ? { hint: categoryPath(proposal.parent_id) } : {}),
              } as PickerItem,
            ]
          : undefined
      }
      onPick={(item) => onChange(item.id || null)}
      locale={texts.language}
      {...(labelledBy ? { labelledBy } : {})}
      texts={{
        ...(texts.language.startsWith("de") ? PICKER_TEXTS_DE : PICKER_TEXTS_EN),
        label,
        search: t("book.category.search"),
      }}
    />
  );
}

/** A picker with its visible name above it. */
export const CategoryField = (props: Omit<Parameters<typeof CategoryPicker>[0], "labelledBy">) => (
  <Field label={props.label}>
    {(link) => <CategoryPicker {...props} labelledBy={link["aria-labelledby"]} />}
  </Field>
);

/**
 * The form for one thing of the book: keeps what is typed, saves it as one step, and goes on when the book
 * was changed elsewhere meanwhile.
 */
export function EditForm<T>({
  saved,
  id,
  item,
  resource,
  toRequest,
  close,
  opened,
  removeLabel,
  mainLabel,
  invalid,
  children,
}: {
  readonly saved: T;
  /** Without it the form creates something new. */
  readonly id?: string | undefined;
  /** Named in the main button: "Save {item}". */
  readonly item: string;
  readonly resource: string;
  readonly toRequest: (value: T) => unknown;
  readonly close: () => void;
  /** After something new was created; default: `close`. */
  readonly opened?: (id: string) => void;
  readonly removeLabel?: string | undefined;
  readonly mainLabel?: string | undefined;
  readonly invalid?: ((value: T) => boolean) | undefined;
  readonly children: (value: T, set: (change: Partial<T>) => void) => ReactNode;
}) {
  const { texts, send, writes } = useHousehold();
  const words = texts.language.startsWith("de") ? SAVE_BAR_TEXTS_DE : SAVE_BAR_TEXTS_EN;
  const [base, setBase] = useState(saved);
  const [value, setValue] = useState(saved);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  // Read again after a change elsewhere: takes the new state unless something is being typed.
  const latest = useRef({ base, value });
  latest.current = { base, value };
  useEffect(() => {
    if (sameState(saved, latest.current.base)) return;
    if (sameState(latest.current.base, latest.current.value)) setValue(saved);
    setBase(saved);
  }, [saved]);
  const draft = useDraft(base, value, {
    isNew: id === undefined,
    reset: () => {
      setValue(base);
      setError(undefined);
    },
    close,
    texts: words,
    off: !writes,
  });
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(undefined);
    try {
      await work();
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  };
  const save = (event: FormEvent) => {
    event.preventDefault();
    if (!writes || busy) return;
    void run(async () => {
      const body = toRequest(value);
      if (id === undefined) {
        const made = await send("POST", `/${resource}`, body);
        (opened ?? close)(made.id);
      } else {
        await send("PATCH", `/${resource}/${id}`, body);
        setBase(value);
      }
    });
  };
  return (
    <form className="book-form" onSubmit={save} onKeyDown={draft.onKeyDown}>
      <fieldset disabled={!writes}>
        {children(value, (change) => setValue((old) => ({ ...old, ...change })))}
      </fieldset>
      <SaveBar
        draft={draft}
        item={item}
        texts={words}
        busy={busy}
        readOnly={!writes}
        {...(mainLabel ? { mainLabel } : {})}
        {...(invalid ? { invalid: invalid(value) } : {})}
        {...(error ? { message: { tone: "bad", text: error } } : {})}
        {...(id !== undefined && removeLabel && writes
          ? {
              remove: {
                label: removeLabel,
                icon: <BookIcon name="trash" size={16} />,
                onClick: () =>
                  run(async () => {
                    await send("DELETE", `/${resource}/${id}`);
                    close();
                  }),
              },
            }
          : {})}
      />
    </form>
  );
}
