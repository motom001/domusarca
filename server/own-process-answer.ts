/** The other side of `own-process.ts`: does the work and writes the answer. */
import { serialize } from "node:v8";
import { Refused } from "./household/fields.ts";
import type { Answer } from "./own-process.ts";

export async function answerWith<T>(work: () => T | Promise<T>) {
  let answer: Answer<T>;
  try {
    answer = { done: await work() };
  } catch (error) {
    answer =
      error instanceof Refused
        ? { refused: { code: error.code, field: error.field, status: error.status } }
        : { failed: String(error) };
  }
  process.stdout.write(serialize(answer));
}
