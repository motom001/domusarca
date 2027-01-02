/**
 * Brings the books up to date and makes the copy of the day in a thread of its own. With many years of bookings
 * both take seconds, and the page has to answer meanwhile.
 */
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import { HouseholdDb } from "./db.ts";

export interface Copy {
  /** The name of the copy, null when today's was there already. */
  readonly made: string | null;
  readonly failed: string | null;
}
interface Work {
  readonly file: string;
  readonly folder: string;
  readonly start: boolean;
}

/** Opens the books once, which brings them up to date, and copies them. Fails only when they cannot be opened. */
export const prepareBooks = (file: string, folder: string, start = false): Promise<Copy> =>
  new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), {
      workerData: { file, folder, start } satisfies Work,
    });
    worker.once("message", resolve);
    worker.once("error", reject);
    worker.once("exit", () => reject(new Error("The books could not be prepared")));
  });

function work({ file, folder, start }: Work): Copy {
  const db = new HouseholdDb(file);
  try {
    // Only before the app runs: later it may be a book that is just coming in.
    if (start) db.clearUnfinished();
    return { made: db.backup(folder), failed: null };
  } catch (error) {
    return { made: null, failed: String(error) };
  } finally {
    db.close();
  }
}

if (!isMainThread && parentPort) parentPort.postMessage(work(workerData as Work));
