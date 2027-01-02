/**
 * Moves an export of Actual into DomusArca on the command line:
 *
 *   node server/migrate.ts export.zip [--look] [--book <name or id>] [--person <email>]
 *
 * It works on the data folder of the app (DOMUSARCA_DATA_DIR), also while the app runs.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { dropRoot, sqliteStore } from "@basis-app/server";
import { APP } from "../shared/app.ts";
import { today } from "../shared/dates.ts";
import { createBook } from "./household/api.ts";
import { HouseholdDb } from "./household/db.ts";
import { Refused } from "./household/fields.ts";
import { readActual } from "./imports/actual-process.ts";
import { reportLines } from "./imports/actual-report.ts";
import { takeOver } from "./imports/actual.ts";
import { dataDir } from "./settings.ts";

const USAGE = `node server/migrate.ts export.zip [--look] [--book <name or id>] [--person <email>]

  export.zip   From Actual: Settings, Export data
  --look       Only say what would come and change nothing
  --book       Add to this book; default the book that came from Actual before, or a new one
  --person     Who owns the new book; needed when there are several accounts`;

class Stop extends Error {}

/** In a container the command starts as root, but the data belongs to the user the app runs as. */
function becomeDataOwner() {
  process.umask(0o077);
  if (process.getuid?.() !== 0 || !existsSync(dataDir)) return;
  const { uid, gid } = statSync(dataDir);
  if (uid !== 0) dropRoot(APP.name, { uid, gid });
}

async function run(): Promise<string> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      look: { type: "boolean", default: false },
      book: { type: "string" },
      person: { type: "string" },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  const [file] = positionals;
  if (values.help) return USAGE;
  if (!file || positionals.length > 1) throw new Stop(USAGE);
  becomeDataOwner();
  if (!existsSync(file)) throw new Stop(`There is no file ${file}.`);
  if (!existsSync(join(dataDir, "app.db")))
    throw new Stop(
      `No data in ${dataDir}. Start DomusArca and set it up, or set DOMUSARCA_DATA_DIR.`,
    );

  const people = await sqliteStore({ path: join(dataDir, "app.db") }).accounts.list();
  const email = values.person?.toLowerCase();
  const [person, second] = people.filter((p) => !email || p.email.toLowerCase() === email);
  if (!person)
    throw new Stop(
      email
        ? `No account ${values.person}.`
        : "There is no account yet. Open DomusArca in the browser and set it up first.",
    );
  if (second) throw new Stop("There are several accounts. Say whose book it is with --person.");

  const db = new HouseholdDb(join(dataDir, "household.db"));
  try {
    const books = db.all<{ id: string; name: string; source: string | null }>(
      `SELECT b.id, b.name, b.source FROM books b JOIN members m ON m.book_id = b.id
       WHERE m.person_id = ? AND m.role <> 'viewer'`,
      person.id,
    );
    const fits = books.filter((b) =>
      values.book ? b.id === values.book || b.name === values.book : b.source === "actual",
    );
    if (fits.length > 1) throw new Stop("Several books fit. Name one by its id with --book.");
    if (values.book && !fits[0]) throw new Stop(`No book ${values.book} for ${person.email}.`);
    const actual = await readActual(readFileSync(file));
    const name = actual.name.slice(0, 80) || "Actual";
    const { report } = takeOver(db, {
      ...{ actual, by: person.name, today: today(), look: values.look },
      book: () =>
        fits[0]?.id ?? createBook(db, { person: person.id, name: person.name }, { name }, "actual"),
    });
    return reportLines(report, { look: values.look, into: fits[0]?.name ?? null }).join("\n");
  } finally {
    db.close();
  }
}

try {
  console.log(await run());
} catch (error) {
  if (error instanceof Refused)
    console.error("This is not an export of Actual (a ZIP with db.sqlite). Nothing was changed.");
  else if (error instanceof Stop || (error as { code?: string }).code?.startsWith("ERR_PARSE_ARGS"))
    console.error((error as Error).message);
  else throw error;
  process.exitCode = 1;
}
