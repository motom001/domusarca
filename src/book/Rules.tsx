/** Rules that give bookings their categories: the list in its order, and one rule with what it fits. */
import { useEffect, useMemo, useState } from "react";
import {
  Button,
  ButtonRow,
  Card,
  ColumnHead,
  Notice,
  SectionTitle,
  Tag,
  buttonLook,
} from "@basis-app/ui";
import type { Transaction } from "../../shared/model.ts";
import {
  DIRECTIONS,
  partsFitAll,
  tellingWords,
  type Direction,
  type Rule,
  type RulePart,
  type RulePreview,
} from "../../shared/rules.ts";
import { workHref } from "../../shared/work.ts";
import { PartsEditor, type PartDraft } from "./Bookings.tsx";
import { ask } from "./client.ts";
import {
  AccountSelect,
  CategoryField,
  cents,
  EditForm,
  Field,
  MoneyInput,
  Titled,
} from "./fields.tsx";
import { useHousehold, useRead, type Household } from "./household.tsx";

/** What a rule does, in one line: "Groceries" or "30 % Drinks, rest Groceries". */
function gives({ t, f, categoryPath }: Household, rule: Rule) {
  const name = (p: RulePart) => categoryPath(p.category_id) ?? t("book.no-category");
  if (rule.parts.length === 1) return name(rule.parts[0] as RulePart);
  return rule.parts
    .map((p) =>
      p.mode === "rest"
        ? `${t("book.split.rest")} ${name(p)}`
        : `${p.mode === "percent" ? f.percent(p.share ?? 0) : f.money(p.amount ?? 0)} ${name(p)}`,
    )
    .join(", ");
}

export function Rules() {
  const household = useHousehold();
  const { t, rules, account, writes, send } = household;
  const [error, setError] = useState<string>();
  const move = (at: number, by: number) => () => {
    const order = rules.map((r) => ({ id: r.id }));
    const [one] = order.splice(at, 1);
    if (one) order.splice(at + by, 0, one);
    setError(undefined);
    send("POST", "/rules/order", { rules: order }).catch((e: Error) => setError(e.message));
  };
  return (
    <div className="book-page">
      <ColumnHead
        title={<Titled help="rules">{t("book.settings.rules")}</Titled>}
        lead={t("book.rules.lead")}
      />
      {error && <Notice tone="bad">{error}</Notice>}
      {writes && (
        <ButtonRow>
          <a href={workHref("settings", "rule-new")} {...buttonLook({ kind: "create" })}>
            + {t("book.rule")}
          </a>
        </ButtonRow>
      )}
      {rules.length === 0 ? (
        <p className="app-quiet">{t("book.rules.none")}</p>
      ) : (
        <Card label={t("book.settings.rules")}>
          <ul className="book-rows">
            {rules.map((r, i) => (
              <li key={r.id}>
                <span className="book-rows__name">
                  <a href={workHref("settings", `rule-${r.id}`)}>{r.words}</a>{" "}
                  {r.paused && <Tag small>{t("book.rule.paused")}</Tag>}
                  <span className="book-rows__under app-quiet">
                    {gives(household, r)}
                    {r.account_id && ` · ${account(r.account_id)?.name ?? ""}`}
                  </span>
                </span>
                {writes && rules.length > 1 && (
                  <span className="book-inline">
                    <Button
                      small
                      disabled={i === 0}
                      aria-label={t("book.rule.up", { name: r.words })}
                      title={t("book.rule.up", { name: r.words })}
                      onClick={move(i, -1)}
                    >
                      ↑
                    </Button>
                    <Button
                      small
                      disabled={i === rules.length - 1}
                      aria-label={t("book.rule.down", { name: r.words })}
                      title={t("book.rule.down", { name: r.words })}
                      onClick={move(i, 1)}
                    >
                      ↓
                    </Button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

interface RuleDraft {
  readonly words: string;
  readonly account_id: string;
  readonly direction: Direction;
  readonly least: string;
  readonly most: string;
  readonly category_id: string | null;
  /** Empty for a single category. */
  readonly parts: readonly PartDraft[];
  readonly paused: boolean;
}

const partsOf = (d: RuleDraft): RulePart[] =>
  d.parts.length === 0
    ? [{ category_id: d.category_id, mode: "rest" }]
    : d.parts.map((p) => ({
        category_id: p.category_id,
        mode: p.mode,
        ...(p.note ? { note: p.note } : {}),
        ...(p.mode === "amount" ? { amount: Math.abs(cents(p.value) ?? 0) } : {}),
        ...(p.mode === "percent" ? { share: cents(p.value) ?? 0 } : {}),
      }));
const limit = (text: string) => (text.trim() === "" ? null : Math.abs(cents(text) ?? 0));
const limitsOf = (d: RuleDraft) => ({
  ...{ words: d.words, account_id: d.account_id || null, direction: d.direction },
  ...{ least: limit(d.least), most: limit(d.most) },
});

/** A rule, or a new one; `?from=` names the booking it is made from. */
export function RulePage({ rule }: { readonly rule?: Rule }) {
  const { t, router } = useHousehold();
  const from = new URLSearchParams(router.useLocation().search).get("from");
  const { data, error } = useRead<Transaction>(!rule && from ? `/transactions/${from}` : null);
  if (!rule && from && !data && !error) return <p className="book-wait">{t("book.loading")}</p>;
  return <RuleForm {...(rule ? { rule } : {})} {...(data ? { from: data } : {})} />;
}

function RuleForm({ rule, from }: { readonly rule?: Rule; readonly from?: Transaction }) {
  const { t, f, router } = useHousehold();
  const saved = useMemo<RuleDraft>(() => {
    const parts: readonly RulePart[] =
      rule?.parts ??
      from?.parts.map((p) => ({
        ...{ category_id: p.category_id, mode: p.mode, note: p.note },
        ...(p.mode === "amount" ? { amount: Math.abs(p.amount) } : {}),
        ...(p.mode === "percent" ? { share: p.share ?? 0 } : {}),
      })) ??
      [];
    return {
      words: rule?.words ?? tellingWords(from?.payee || from?.note || ""),
      account_id: rule?.account_id ?? "",
      direction: rule?.direction ?? (from ? (from.amount > 0 ? "in" : "out") : "any"),
      least: rule?.least == null ? "" : f.plain(rule.least),
      most: rule?.most == null ? "" : f.plain(rule.most),
      category_id: parts.length === 1 ? (parts[0]?.category_id ?? null) : null,
      parts:
        parts.length > 1
          ? parts.map((p) => ({
              ...{ category_id: p.category_id, mode: p.mode, note: p.note ?? "" },
              value:
                p.mode === "rest"
                  ? ""
                  : p.mode === "percent"
                    ? f.number(p.share ?? 0)
                    : f.plain(p.amount ?? 0),
            }))
          : [],
      paused: rule?.paused ?? false,
    };
  }, [rule, from, f]);
  return (
    <div className="book-page book-page--form">
      <ColumnHead
        {...(rule ? { over: t("book.rule") } : {})}
        title={rule?.words ?? t("book.rule.new")}
        lead={t("book.rule.lead")}
      />
      <EditForm<RuleDraft>
        saved={saved}
        id={rule?.id}
        item={t("book.rule")}
        resource="rules"
        close={() => router.go(workHref("settings", "rules"))}
        opened={(id) => router.go(workHref("settings", `rule-${id}`))}
        removeLabel={t("book.rule.remove")}
        invalid={(d) => d.words.trim() === "" || !partsFitAll(partsOf(d))}
        toRequest={(d) => ({ ...limitsOf(d), parts: partsOf(d), paused: d.paused })}
      >
        {(d, set) => (
          <>
            <Field label={t("book.rule.words")} hint={t("book.rule.words.hint")}>
              <input
                value={d.words}
                maxLength={300}
                required
                autoFocus={!rule}
                onChange={(e) => set({ words: e.target.value })}
              />
            </Field>
            <div className="book-pair">
              <Field label={t("book.rule.direction")}>
                <select
                  value={d.direction}
                  onChange={(e) => set({ direction: e.target.value as Direction })}
                >
                  {DIRECTIONS.map((x) => (
                    <option key={x} value={x}>
                      {t(`book.rule.direction.${x}`)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={t("book.account")}>
                <AccountSelect
                  value={d.account_id}
                  none={t("book.all-accounts")}
                  onChange={(account_id) => set({ account_id })}
                />
              </Field>
              <Field label={t("book.rule.least")}>
                <MoneyInput value={d.least} onChange={(least) => set({ least })} />
              </Field>
              <Field label={t("book.rule.most")}>
                <MoneyInput value={d.most} onChange={(most) => set({ most })} />
              </Field>
            </div>
            {d.parts.length === 0 ? (
              <>
                <CategoryField
                  label={t("book.category")}
                  value={d.category_id}
                  income={d.direction === "in"}
                  onChange={(category_id) => set({ category_id })}
                />
                <ButtonRow>
                  <Button
                    onClick={() =>
                      set({
                        parts: [
                          { category_id: null, mode: "percent", value: "", note: "" },
                          { category_id: d.category_id, mode: "rest", value: "", note: "" },
                        ],
                      })
                    }
                  >
                    {t("book.split")}
                  </Button>
                </ButtonRow>
              </>
            ) : (
              <PartsEditor
                draft={{ amount: "100", way: d.direction === "in" ? "in" : "out", parts: d.parts }}
                set={set}
                status={t(partsFitAll(partsOf(d)) ? "book.rule.example" : "book.rule.parts")}
              />
            )}
            {rule && (
              <label className="book-check">
                <input
                  type="checkbox"
                  checked={d.paused}
                  onChange={(e) => set({ paused: e.target.checked })}
                />
                <span>{t("book.rule.pause")}</span>
              </label>
            )}
            <Fits draft={d} {...(rule ? { rule } : {})} changed={d !== saved} />
          </>
        )}
      </EditForm>
    </div>
  );
}

/** What the rule fits as it stands in the form, a moment after the last key. */
function Fits({
  draft,
  rule,
  changed,
}: {
  readonly draft: RuleDraft;
  readonly rule?: Rule;
  readonly changed: boolean;
}) {
  const { t, f, book, send, writes, version } = useHousehold();
  const [preview, setPreview] = useState<RulePreview>();
  const [error, setError] = useState<string>();
  const wanted = JSON.stringify({ ...limitsOf(draft), ...(rule ? { id: rule.id } : {}) });
  const empty = !/[\p{L}\p{N}]/u.test(draft.words);
  useEffect(() => {
    if (empty) {
      setPreview(undefined);
      return;
    }
    let current = true;
    const later = setTimeout(() => {
      ask<RulePreview>("POST", `/books/${book.id}/rules/preview`, JSON.parse(wanted)).then(
        ({ data }) => current && setPreview(data),
        () => current && setPreview(undefined),
      );
    }, 250);
    return () => {
      current = false;
      clearTimeout(later);
    };
  }, [wanted, empty, book.id, version]);
  if (!preview) return null;
  const words = t("book.rule.fits", { count: preview.fits });
  return (
    <Card label={t("book.rule.fits.title")}>
      <SectionTitle>{t("book.rule.fits.title")}</SectionTitle>
      <p role="status">
        {words}
        {preview.open > 0 && ` ${t("book.rule.open", { count: preview.open })}`}
      </p>
      {preview.examples.length > 0 && (
        <ul className="book-rows">
          {preview.examples.map((x) => (
            <li key={x.id}>
              <span className="book-rows__day">{f.shortDay(x.date)}</span>
              <span className="book-rows__name">{x.payee || x.note}</span>
              <span className="book-money">{f.signed(x.amount)}</span>
            </li>
          ))}
        </ul>
      )}
      {error && <Notice tone="bad">{error}</Notice>}
      {preview.open > 0 &&
        writes &&
        !draft.paused &&
        (rule && !changed ? (
          <ButtonRow>
            <Button
              onClick={() => {
                setError(undefined);
                send("POST", "/rules/apply", { rule: rule.id }).catch((e: Error) =>
                  setError(e.message),
                );
              }}
            >
              {t("book.rule.apply", { count: preview.open })}
            </Button>
          </ButtonRow>
        ) : (
          <p className="app-quiet">{t("book.rule.save-first")}</p>
        ))}
    </Card>
  );
}
