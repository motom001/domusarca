/** Opens an export of Actual in a process of its own, because the database in it comes from outside. */
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MB } from "@basis-app/packages/archive";
import { Refused } from "../household/fields.ts";
import { inApp, runApart } from "../own-process.ts";
import type { ActualBook } from "./actual-file.ts";

export const LIMITS = { seconds: 120, memory: 1024, answer: 400 * MB };

export async function readActual(
  file: Uint8Array,
  worker = inApp("server/imports/actual-worker.ts"),
  seconds = LIMITS.seconds,
): Promise<ActualBook> {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "domusarca-import-")));
  try {
    return await runApart<ActualBook>({
      ...{ worker, folder, seconds, input: file, memory: LIMITS.memory, most: LIMITS.answer },
      broken: () => new Refused("actual-file", "file"),
    });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
