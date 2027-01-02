/**
 * Opens an export of Actual in a process of its own, because the database in it comes from outside. That
 * process may read the code of the app and write one temporary folder. It sees neither the data folder nor
 * the settings, starts no programs, and is ended when it takes too long or needs too much memory.
 */
import { spawn } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { deserialize } from "node:v8";
import { MB } from "@basis-app/packages/archive";
import { Refused } from "../household/fields.ts";
import type { ActualBook } from "./actual-file.ts";

export const LIMITS = { seconds: 120, memory: 1024, answer: 400 * MB };

/** What the process answers, as `v8.serialize` writes it. */
export type ActualAnswer =
  | { readonly book: ActualBook }
  | { readonly refused: { readonly code: string; readonly field: string | null } }
  | { readonly failed: string };

const app = (path: string) =>
  realpathSync(fileURLToPath(new URL(`../../${path}`, import.meta.url)));

/** The arguments for Node.js; exported so a test can look at what the process may do. */
export const fence = (folder: string) => [
  "--permission",
  ...["server", "shared", "node_modules", "package.json"].map((p) => `--allow-fs-read=${app(p)}`),
  `--allow-fs-read=${folder}`,
  `--allow-fs-write=${folder}`,
  `--max-old-space-size=${LIMITS.memory}`,
  "--no-warnings",
];

export async function readActual(
  file: Uint8Array,
  worker = app("server/imports/actual-worker.ts"),
  seconds = LIMITS.seconds,
): Promise<ActualBook> {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "domusarca-import-")));
  try {
    const answer = await run([...fence(folder), worker], folder, file, seconds);
    if ("book" in answer) return answer.book;
    if ("refused" in answer) throw new Refused(answer.refused.code, answer.refused.field);
    throw new Error(`The export could not be read: ${answer.failed}`);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

function run(args: string[], folder: string, file: Uint8Array, seconds: number) {
  return new Promise<ActualAnswer>((resolve, reject) => {
    const child = spawn(process.execPath, args, {
      cwd: folder,
      // Nothing of the app's environment goes along.
      env: { TMPDIR: folder },
      stdio: ["pipe", "pipe", "ignore"],
      timeout: seconds * 1000,
      killSignal: "SIGKILL",
    });
    const parts: Buffer[] = [];
    let size = 0;
    child.stdout.on("data", (part: Buffer) => {
      size += part.length;
      if (size > LIMITS.answer) child.kill("SIGKILL");
      else parts.push(part);
    });
    child.on("error", reject);
    child.on("close", (code) => {
      // Ended by a limit, or the file brought it down: either way the file cannot be used.
      if (code !== 0) return reject(new Refused("actual-file", "file"));
      resolve(deserialize(Buffer.concat(parts)) as ActualAnswer);
    });
    // A process that has ended already does not read on; "close" says why.
    child.stdin.on("error", () => {});
    child.stdin.end(file);
  });
}
