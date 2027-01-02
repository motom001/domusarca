/** The process behind `restoreApart`: makes the book in a database of its own, beside the real one. */
import { createReadStream, createWriteStream, readFileSync } from "node:fs";
import { open } from "node:fs/promises";
import { join } from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGunzip } from "node:zlib";
import { answerWith } from "../own-process-answer.ts";
import { createBook, newRowFields } from "./api.ts";
import { restoreBook } from "./book-file.ts";
import { HouseholdDb } from "./db.ts";
import { Refused } from "./fields.ts";
import { MADE, ORDER, type Order } from "./restore.ts";

/** A book of 250,000 bookings has 170 MB; a file that unpacks to more than this is none of ours. */
const MOST_UNPACKED = 400 * 1024 * 1024;

/** Puts what was sent into the folder, unpacked when it came packed with gzip. */
async function receive(folder: string): Promise<string> {
  const sent = join(folder, "sent");
  await pipeline(process.stdin, createWriteStream(sent));
  const file = await open(sent);
  const { buffer } = await file.read(Buffer.alloc(2), 0, 2, 0);
  await file.close();
  if (buffer[0] !== 0x1f || buffer[1] !== 0x8b) return sent;
  const plain = join(folder, "plain");
  let size = 0;
  const limit = new Transform({
    transform(chunk: Buffer, _, next) {
      size += chunk.length;
      if (size > MOST_UNPACKED) next(new Refused("too-large", "file", 413));
      else next(null, chunk);
    },
  });
  try {
    await pipeline(createReadStream(sent), createGunzip(), limit, createWriteStream(plain));
  } catch (error) {
    // Packed wrongly or cut off.
    if ((error as { code?: string }).code?.startsWith("Z_")) throw new Refused("file-book");
    throw error;
  }
  return plain;
}

await answerWith(async () => {
  const folder = process.cwd();
  const { caller, name, look } = JSON.parse(readFileSync(join(folder, ORDER), "utf8")) as Order;
  const path = await receive(folder);
  const db = new HouseholdDb(join(folder, MADE));
  try {
    return restoreBook(db, {
      ...{ path, name, look, by: caller.name },
      make: (book) => createBook(db, caller, { name: book.name }, book.source),
      fieldsOf: newRowFields,
    });
  } finally {
    db.close();
  }
});
