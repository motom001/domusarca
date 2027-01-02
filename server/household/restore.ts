/**
 * Brings a book back from its file. A process of its own reads the file and makes the book in a database beside
 * the real one; only a finished book is taken over, in one step. Whatever goes wrong before, such as too little
 * memory, leaves the books as they were, and the app goes on answering.
 */
import { mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { BookReport } from "../../shared/model.ts";
import { inApp, runApart } from "../own-process.ts";
import type { HouseholdDb } from "./db.ts";
import { Refused } from "./fields.ts";

/** What the process finds in its folder, and what it leaves there. */
export const ORDER = "order.json";
export const MADE = "made.db";
const FOLDER = "restoring-";

export interface Order {
  readonly caller: { readonly person: string; readonly name: string };
  readonly name?: string | undefined;
  /** Only says what is in the file. */
  readonly look: boolean;
}

export async function restoreApart(
  db: HouseholdDb,
  file: Uint8Array,
  order: Order,
  memory = 512,
): Promise<BookReport> {
  // Beside the books, where there is room: `/tmp` of a container often lies in memory.
  const place = db.file ? dirname(db.file) : tmpdir();
  const folder = realpathSync(mkdtempSync(join(place, FOLDER)));
  try {
    writeFileSync(join(folder, ORDER), JSON.stringify(order));
    const report = await runApart<BookReport>({
      worker: inApp("server/household/restore-worker.ts"),
      ...{ folder, memory, input: file, seconds: 1800, most: 1024 * 1024 },
      broken: () => new Refused("file-book"),
    });
    if (!order.look) await db.takeIn(join(folder, MADE));
    return report;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/** For the start: what is left when the app was ended in the middle. */
export function clearRestores(folder: string) {
  for (const name of readdirSync(folder))
    if (name.startsWith(FOLDER)) rmSync(join(folder, name), { recursive: true, force: true });
}
