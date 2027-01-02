/** The process behind `readActual`: the file comes in, the book goes out, and nothing else. */
import { buffer } from "node:stream/consumers";
import { answerWith } from "../own-process-answer.ts";
import { readActualFile } from "./actual-file.ts";

await answerWith(async () => readActualFile(await buffer(process.stdin)));
