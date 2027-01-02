/**
 * Reads a large JSON file piece by piece: an object whose lists hold one row after the other. Only one row is in
 * memory at a time, so a book of any size needs the same room.
 */
import { closeSync, openSync, readSync } from "node:fs";

/** Far more than a row ever has; a file that is one long piece is none of ours. */
const MOST_PIECE = 16 * 1024 * 1024;
const CHUNK = 256 * 1024;

export class NoJson extends Error {}

export type Piece =
  /** A list begins. */
  | { readonly key: string; readonly list: true }
  /** A row of that list. */
  | { readonly key: string; readonly row: string }
  /** Any other value. */
  | { readonly key: string; readonly value: unknown };

const QUOTE = 0x22;
const BACKSLASH = 0x5c;
const COMMA = 0x2c;
const COLON = 0x3a;
const [OPEN, CLOSE, OPEN_LIST, CLOSE_LIST] = [0x7b, 0x7d, 0x5b, 0x5d];
const isSpace = (c: number) => c === 0x20 || c === 0x0a || c === 0x0d || c === 0x09;

export const parse = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    throw new NoJson();
  }
};

export function* jsonRows(path: string): Generator<Piece> {
  const file = openSync(path, "r");
  try {
    yield* pieces(file);
  } finally {
    closeSync(file);
  }
}

function* pieces(file: number): Generator<Piece> {
  const chunk = Buffer.alloc(CHUNK);
  const utf8 = new TextDecoder("utf-8", { fatal: true });
  /** The piece so far, as far as it lies in earlier chunks. */
  let before: Buffer[] = [];
  let length = 0;
  let from = 0;
  // Where we are: before the object, before ":", in its value, in a list, behind a list, behind the object.
  let at: "start" | "key" | "value" | "list" | "after" | "end" = "start";
  let key = "";
  const keys = new Set<string>();
  /** Brackets open inside the piece. */
  let depth = 0;
  let text = false;
  let escaped = false;
  /** Whether the piece has anything but space in it. */
  let filled = false;
  let first = true;

  const take = (to: number) => {
    const part = chunk.subarray(from, to);
    const whole = before.length > 0 ? Buffer.concat([...before, part]) : part;
    before = [];
    length = 0;
    from = to + 1;
    filled = false;
    first = false;
    try {
      return utf8.decode(whole);
    } catch {
      throw new NoJson();
    }
  };

  for (let position = 0; ;) {
    const size = readSync(file, chunk, 0, CHUNK, position);
    if (size === 0) break;
    from = 0;
    let i = 0;
    if (position === 0 && size > 2 && chunk.readUIntBE(0, 3) === 0xefbbbf) i = 3;
    position += size;
    for (; i < size; i++) {
      const c = chunk[i] as number;
      if (text) {
        if (escaped) escaped = false;
        else if (c === BACKSLASH) escaped = true;
        else if (c === QUOTE) text = false;
        continue;
      }
      if (isSpace(c)) continue;
      if (at === "start" || at === "after" || at === "end") {
        if (at === "start" && c === OPEN) at = "key";
        else if (at === "after" && c === COMMA) at = "key";
        else if (at === "after" && c === CLOSE) at = "end";
        else throw new NoJson();
        from = i + 1;
        continue;
      }
      if (at === "value" && !filled && c === OPEN_LIST) {
        yield { key, list: true };
        at = "list";
        from = i + 1;
        first = true;
        continue;
      }
      if (depth === 0) {
        if (at === "key" && c === COLON) {
          const name = parse(take(i));
          if (typeof name !== "string" || keys.has(name)) throw new NoJson();
          keys.add((key = name));
          at = "value";
          continue;
        }
        if (at === "value" && (c === COMMA || c === CLOSE)) {
          yield { key, value: parse(take(i)) };
          at = c === COMMA ? "key" : "end";
          continue;
        }
        if (at === "list" && (c === COMMA || c === CLOSE_LIST)) {
          // Nothing between the brackets is a list without rows; anywhere else it is a mistake.
          if (filled || !first || c === COMMA) yield { key, row: take(i) };
          if (c === CLOSE_LIST) at = "after";
          continue;
        }
        if (at === "key" && c === CLOSE && !filled && keys.size === 0) {
          at = "end";
          continue;
        }
      }
      filled = true;
      if (c === QUOTE) text = true;
      else if (c === OPEN || c === OPEN_LIST) depth++;
      else if (c === CLOSE || c === CLOSE_LIST) {
        if (depth === 0) throw new NoJson();
        depth--;
      }
    }
    if (at !== "start" && at !== "after" && at !== "end" && from < size) {
      const part = Buffer.from(chunk.subarray(from, size));
      before.push(part);
      length += part.length;
      if (length > MOST_PIECE) throw new NoJson();
    }
  }
  if (at !== "end") throw new NoJson();
}
