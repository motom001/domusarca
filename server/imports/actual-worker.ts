/** The process behind `readActual`: the file comes in, the book goes out, and nothing else. */
import { buffer } from "node:stream/consumers";
import { serialize } from "node:v8";
import { Refused } from "../household/fields.ts";
import { readActualFile } from "./actual-file.ts";
import type { ActualAnswer } from "./actual-process.ts";

function answer(file: Uint8Array): ActualAnswer {
  try {
    return { book: readActualFile(file) };
  } catch (error) {
    if (error instanceof Refused) return { refused: { code: error.code, field: error.field } };
    return { failed: String(error) };
  }
}

process.stdout.write(serialize(answer(await buffer(process.stdin))));
