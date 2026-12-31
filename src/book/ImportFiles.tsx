/** Files of the bank: choose one, see what would happen with every line, then read it in. */
import { useEffect, useRef, useState } from "react";
import {
  Button,
  ButtonRow,
  Card,
  Disclosure,
  Facts,
  Notice,
  SectionTitle,
  Tag,
  buttonLook,
} from "@basis-app/ui";
import {
  COLUMN_ROLES,
  type ColumnRole,
  type FileLine,
  type FilePreview,
  type LineChoice,
} from "../../shared/bank-files.ts";
import { workHref } from "../../shared/work.ts";
import { ask } from "./client.ts";
import { AccountSelect, Field } from "./fields.tsx";
import { errorText, useHousehold } from "./household.tsx";

const FORMATS = { csv: "CSV", camt: "CAMT.053", mt940: "MT940" } as const;
/** More lines than this are shown only when asked for. */
const FIRST = 50;

interface Chosen {
  readonly name: string;
  readonly content: string;
}
interface Result {
  readonly added: number;
  readonly joined: number;
  readonly purchases: number;
  readonly sorted: number;
}

const base64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(new Error("unreadable"));
    reader.readAsDataURL(file);
  });

export function ImportFiles() {
  const { t, texts, writes } = useHousehold();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<Chosen>();
  const [result, setResult] = useState<Result>();
  const [error, setError] = useState<string>();
  const choose = async (picked: File) => {
    setError(undefined);
    setResult(undefined);
    try {
      setFile({ name: picked.name, content: await base64(picked) });
    } catch (e) {
      setError(errorText(texts, e));
    }
  };
  return (
    <Card label={t("book.import.files")}>
      <SectionTitle>{t("book.import.files")}</SectionTitle>
      <p className="app-quiet">{t("book.file.lead")}</p>
      {error && <Notice tone="bad">{error}</Notice>}
      {result && (
        <Notice tone="good">
          {t("book.file.added", { count: result.added })}
          {result.joined > 0 && ` ${t("book.file.joined", { count: result.joined })}`}
          {result.sorted > 0 && ` ${t("book.file.sorted", { count: result.sorted })}`}
          {result.purchases > 0 && ` ${t("book.file.purchases", { count: result.purchases })}`}
        </Notice>
      )}
      {writes && (
        <ButtonRow>
          <Button kind={file ? "secondary" : "primary"} onClick={() => input.current?.click()}>
            {t(file ? "book.file.other" : "book.file.choose")}
          </Button>
          {result && (
            <a href={workHref("bookings")} {...buttonLook({ kind: "secondary" })}>
              {t("book.file.look")}
            </a>
          )}
        </ButtonRow>
      )}
      <input
        ref={input}
        type="file"
        hidden
        aria-label={t("book.file.choose")}
        accept=".csv,.txt,.xml,.sta,.mt940,.940,.camt,.c53"
        onChange={(e) => {
          const picked = e.target.files?.[0];
          // The same file again after a correction is a change, too.
          e.target.value = "";
          if (picked) void choose(picked);
        }}
      />
      {file && (
        <Preview
          key={file.content}
          file={file}
          close={(done) => {
            setFile(undefined);
            setResult(done);
          }}
        />
      )}
    </Card>
  );
}

function Preview({
  file,
  close,
}: {
  readonly file: Chosen;
  readonly close: (done?: Result) => void;
}) {
  const { t, f, texts, book, account, send, version } = useHousehold();
  const [chosenAccount, setChosenAccount] = useState<string>();
  const [columns, setColumns] = useState<readonly ColumnRole[]>();
  const [choices, setChoices] = useState<Readonly<Record<number, LineChoice>>>({});
  const [opening, setOpening] = useState<boolean>();
  const [data, setData] = useState<FilePreview>();
  const [error, setError] = useState<string>();
  const [showColumns, setShowColumns] = useState(false);
  const [reading, setReading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [again, setAgain] = useState(0);

  // The server works out the preview, so it and the reading in can never say different things.
  useEffect(() => {
    let current = true;
    setReading(true);
    ask<FilePreview>("POST", `/books/${book.id}/files/preview`, {
      content: file.content,
      ...(chosenAccount ? { account_id: chosenAccount } : {}),
      ...(columns ? { columns: columns.map((role) => ({ role })) } : {}),
      choices: Object.entries(choices).map(([nr, what]) => ({ nr: Number(nr), do: what })),
    })
      .then(
        (answer) => {
          if (!current) return;
          setData(answer.data);
          setError(undefined);
        },
        (e: unknown) => {
          if (!current) return;
          setData(undefined);
          setError(errorText(texts, e));
        },
      )
      .finally(() => current && setReading(false));
    return () => {
      current = false;
    };
  }, [file.content, book.id, chosenAccount, columns, choices, version, again, texts]);

  if (!data)
    return error ? (
      <Notice tone="bad">{error}</Notice>
    ) : (
      <p className="app-quiet">{t("book.loading")}</p>
    );

  const id = data.account_id;
  const roles = data.columns?.map((c) => c.role) ?? [];
  const complete =
    data.columns === null ||
    (roles.includes("date") &&
      (roles.includes("amount") || (roles.includes("out") && roles.includes("in"))));
  const { balance, skipped } = data;
  const difference = balance ? balance.file - balance.book : 0;
  const mayOpen = balance?.opening === true && difference !== 0;
  // An account without bookings had something on it before; elsewhere a booking may be missing.
  const opens = mayOpen && (opening ?? account(id)?.last === null);
  const moving = data.lines.filter((l) => l.do !== "leave").length;
  const usual = data.usual_account_id !== id && account(data.usual_account_id);
  const set = (nr: number, what: LineChoice) => setChoices((old) => ({ ...old, [nr]: what }));

  const save = async () => {
    setBusy(true);
    setError(undefined);
    try {
      close(
        await send<Result>("POST", "/files", {
          content: file.content,
          account_id: id,
          ...(data.columns ? { columns: roles.map((role) => ({ role })) } : {}),
          choices: Object.entries(choices).map(([nr, what]) => ({ nr: Number(nr), do: what })),
          opening: opens,
          state: data.state,
        }),
      );
    } catch (e) {
      setBusy(false);
      setError((e as Error).message);
      // Lines may belong to other bookings now.
      setChoices({});
      setAgain((n) => n + 1);
    }
  };

  return (
    <div className="book-file" aria-busy={reading}>
      <Facts
        framed={false}
        rows={[{ label: t("book.file.name"), value: `${file.name} (${FORMATS[data.format]})` }]}
      />
      <Field label={t("book.file.account")}>
        <AccountSelect
          value={id ?? ""}
          {...(id === null ? { none: t("book.file.account.none") } : {})}
          onChange={(next) => {
            setChosenAccount(next);
            setChoices({});
            setOpening(undefined);
          }}
        />
      </Field>
      {id !== null && usual && (
        <Notice tone="warn">{t("book.file.account.usual", { account: usual.name })}</Notice>
      )}
      {data.columns && (
        <div>
          <Disclosure
            open={showColumns || !complete}
            controls="book-file-columns"
            onToggle={() => setShowColumns((o) => !o)}
          >
            {t("book.file.columns")}
          </Disclosure>
          {(showColumns || !complete) && (
            <div id="book-file-columns" className="book-file">
              {!complete && <Notice tone="warn">{t("book.file.columns.missing")}</Notice>}
              <div className="book-pair">
                {data.columns.map((c, i) => (
                  <Field
                    key={i}
                    label={c.name || t("book.file.column", { nr: i + 1 })}
                    hint={c.sample && t("book.file.column.sample", { sample: c.sample })}
                  >
                    <select
                      value={c.role}
                      onChange={(e) => {
                        const role = e.target.value as ColumnRole;
                        setColumns(roles.map((r, n) => (n === i ? role : r)));
                        setChoices({});
                      }}
                    >
                      {COLUMN_ROLES.map((r) => (
                        <option key={r} value={r}>
                          {t(`book.file.role.${r}`)}
                        </option>
                      ))}
                    </select>
                  </Field>
                ))}
              </div>
              <p className="book-foot">{t("book.file.columns.hint")}</p>
            </div>
          )}
        </div>
      )}
      {complete && data.lines.length === 0 && <Notice>{t("book.file.none")}</Notice>}
      {id !== null && (
        <>
          <Lines
            kind="typed"
            lines={data.lines.filter((l) => l.match?.known === false)}
            set={set}
          />
          <Lines kind="new" lines={data.lines.filter((l) => !l.match)} set={set} />
          <Lines kind="known" lines={data.lines.filter((l) => l.match?.known)} set={set} />
        </>
      )}
      {skipped.pending > 0 && <Notice>{t("book.file.pending", { count: skipped.pending })}</Notice>}
      {skipped.currency > 0 && (
        <Notice tone="warn">{t("book.file.currency", { count: skipped.currency })}</Notice>
      )}
      {skipped.unread.length > 0 && (
        <Notice tone="warn">
          {t("book.file.unread", { count: skipped.unread.length })} {skipped.unread.join("; ")}
        </Notice>
      )}
      {id !== null && data.lines.length > 0 && (
        <Notice tone={!balance ? "info" : difference === 0 ? "good" : "warn"}>
          {!balance
            ? t("book.file.balance.none")
            : difference === 0
              ? t("book.file.balance.good", {
                  amount: f.money(balance.file),
                  day: f.day(balance.date),
                })
              : t("book.file.balance.off", {
                  day: f.day(balance.date),
                  file: f.money(balance.file),
                  book: f.money(balance.book),
                  difference: f.money(Math.abs(difference)),
                })}
        </Notice>
      )}
      {mayOpen && (
        <label className="book-check">
          <input type="checkbox" checked={opens} onChange={(e) => setOpening(e.target.checked)} />
          <span>
            {t("book.file.opening")}
            <small className="app-quiet">{t("book.file.opening.hint")}</small>
          </span>
        </label>
      )}
      {error && <Notice tone="bad">{error}</Notice>}
      <ButtonRow>
        <Button onClick={() => close()}>{t("book.file.cancel")}</Button>
        <Button
          kind="primary"
          busy={busy}
          disabled={busy || reading || id === null || (moving === 0 && !opens)}
          onClick={() => void save()}
        >
          {moving > 0
            ? t("book.file.go", { count: moving })
            : t(opens ? "book.file.go.opening" : "book.file.go.nothing")}
        </Button>
      </ButtonRow>
    </div>
  );
}

/** Lines with the same fate below one head; those already in the book stay folded. */
function Lines({
  kind,
  lines,
  set,
}: {
  readonly kind: "new" | "typed" | "known";
  readonly lines: readonly FileLine[];
  readonly set: (nr: number, what: LineChoice) => void;
}) {
  const { t, f } = useHousehold();
  const [open, setOpen] = useState(kind !== "known");
  const [all, setAll] = useState(false);
  if (lines.length === 0) return null;
  // What happens without a word, and the one other way for each kind.
  const [usual, other] = (
    { new: ["add", "leave"], typed: ["join", "add"], known: ["leave", "add"] } as const
  )[kind];
  const words = {
    new: ["book.file.leave", "book.file.take", "book.file.left"],
    typed: ["book.file.apart", "book.file.join", "book.file.taken"],
    known: ["book.file.take", "book.file.leave", "book.file.taken"],
  }[kind] as [string, string, string];
  return (
    <section>
      <Disclosure open={open} controls={`book-file-${kind}`} onToggle={() => setOpen((o) => !o)}>
        {t(`book.file.${kind}`, { count: lines.length })}
      </Disclosure>
      {open && (
        <div id={`book-file-${kind}`}>
          {kind === "typed" && <p className="app-quiet">{t("book.file.typed.hint")}</p>}
          <ul className="book-rows">
            {(all ? lines : lines.slice(0, FIRST)).map((l) => (
              <li key={l.nr}>
                <span className="book-rows__day">{f.shortDay(l.date)}</span>
                <span className="book-rows__name">
                  {l.payee || l.note || t("book.no-payee")}
                  {l.payee && l.note && <span className="app-quiet"> · {l.note}</span>}
                  {l.do !== usual && <Tag small>{t(words[2])}</Tag>}
                  {kind === "typed" && l.match && (
                    <small className="app-quiet book-file__match">
                      {t("book.file.match", {
                        payee: l.match.payee || t("book.no-payee"),
                        day: f.day(l.match.date),
                      })}
                    </small>
                  )}
                </span>
                <span className="book-money">{f.signed(l.amount)}</span>
                <Button small onClick={() => set(l.nr, l.do === usual ? other : usual)}>
                  {t(l.do === usual ? words[0] : words[1])}
                </Button>
              </li>
            ))}
          </ul>
          {!all && lines.length > FIRST && (
            <Button small onClick={() => setAll(true)}>
              {t("book.file.all", { count: lines.length })}
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
