/**
 * Runs one piece of work on a file from outside in a Node.js process of its own. That process may read the code
 * of the app and use one folder. It sees neither the books nor the settings and starts no programs. When it takes
 * too long or needs more memory than there is, it ends alone and the app goes on.
 */
import { spawn } from "node:child_process";
import { realpathSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { deserialize } from "node:v8";
import { Refused } from "./household/fields.ts";

export interface Job {
  /** The file of the worker, below the folder of the app. */
  readonly worker: string;
  /** The only folder it may use. */
  readonly folder: string;
  readonly args?: readonly string[];
  readonly input: Uint8Array;
  readonly seconds: number;
  /** For what the code makes, in MB. */
  readonly memory: number;
  /** Of the answer, in bytes. */
  readonly most: number;
  /** What to say when the file brought the process down. */
  readonly broken: () => Refused;
}

/** What a process answers, as `v8.serialize` writes it. */
export type Answer<T> =
  | { readonly done: T }
  | {
      readonly refused: {
        readonly code: string;
        readonly field: string | null;
        readonly status: number;
      };
    }
  | { readonly failed: string };

export const inApp = (path: string) =>
  realpathSync(fileURLToPath(new URL(`../${path}`, import.meta.url)));

/** The arguments for Node.js; exported so a test can look at what the process may do. */
export const fence = (folder: string, memory: number) => [
  "--permission",
  ...["server", "shared", "node_modules", "package.json"].map((p) => `--allow-fs-read=${inApp(p)}`),
  `--allow-fs-read=${folder}`,
  `--allow-fs-write=${folder}`,
  `--max-old-space-size=${memory}`,
  "--no-warnings",
];

/** Node.js ends itself this way when its own limit is reached, the system with SIGKILL when nothing is left. */
const STARVED = new Set<NodeJS.Signals | number | null>([
  ...(["SIGKILL", "SIGABRT", "SIGSEGV", "SIGTRAP", "SIGILL"] as const),
  ...[132, 133, 134, 137, 139],
]);

export async function runApart<T>(job: Job): Promise<T> {
  const answer = await run<T>(job);
  if ("done" in answer) return answer.done;
  if ("refused" in answer) {
    const { code, field, status } = answer.refused;
    throw new Refused(code, field, status);
  }
  throw new Error(`The work in a process of its own failed: ${answer.failed}`);
}

const run = <T>({ worker, folder, args = [], input, seconds, memory, most, broken }: Job) =>
  new Promise<Answer<T>>((resolve, reject) => {
    const child = spawn(process.execPath, [...fence(folder, memory), worker, ...args], {
      cwd: folder,
      // Nothing of the app's environment goes along.
      env: { TMPDIR: folder },
      stdio: ["pipe", "pipe", "ignore"],
    });
    try {
      // When memory runs out, Linux ends this process and not the app.
      writeFileSync(`/proc/${child.pid}/oom_score_adj`, "1000");
    } catch {
      // Another system, or one that does not allow it.
    }
    let stopped = false;
    const stop = () => {
      stopped = true;
      child.kill("SIGKILL");
    };
    const late = setTimeout(stop, seconds * 1000);
    const parts: Buffer[] = [];
    let size = 0;
    child.stdout.on("data", (part: Buffer) => {
      size += part.length;
      if (size > most) stop();
      else parts.push(part);
    });
    child.on("error", (error) => {
      clearTimeout(late);
      reject(error);
    });
    child.on("close", (code, signal) => {
      clearTimeout(late);
      if (!stopped && (STARVED.has(signal) || STARVED.has(code)))
        return reject(new Refused("no-memory", null, 507));
      if (code !== 0) return reject(broken());
      resolve(deserialize(Buffer.concat(parts)) as Answer<T>);
    });
    // A process that has ended already does not read on; "close" says why.
    child.stdin.on("error", () => {});
    child.stdin.end(input);
  });
