import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { jsonRows, NoJson } from "./json-rows.ts";

describe("reading a large JSON file row by row", () => {
  let dir: string;
  beforeAll(() => (dir = mkdtempSync(join(tmpdir(), "rows-"))));
  afterAll(() => rmSync(dir, { recursive: true }));

  const read = (text: string | Uint8Array) => {
    writeFileSync(join(dir, "f.json"), text);
    const out: Record<string, unknown> = {};
    for (const piece of jsonRows(join(dir, "f.json")))
      if ("value" in piece) out[piece.key] = piece.value;
      else if ("list" in piece) out[piece.key] = [];
      else (out[piece.key] as unknown[]).push(JSON.parse(piece.row));
    return out;
  };

  it("reads the same as JSON.parse, however it is written and wherever a chunk ends", () => {
    const value = {
      format: "x",
      version: 1,
      book: { name: 'A "quoted" \\ name, with ] } and [', list: [1, [2]] },
      empty: [],
      nothing: null,
      rows: Array.from({ length: 3000 }, (_, i) => ({
        ...{ id: `ü${i}`, note: `€ \\" ${"ä".repeat(i % 300)}`, deep: [{ a: [] }] },
      })),
      plain: [1, "two", null, [3]],
    };
    for (const text of [JSON.stringify(value), `\ufeff${JSON.stringify(value, null, 2)}\n`])
      expect(read(text)).toEqual(value);
    expect(read(" { } ")).toEqual({});
  });

  it("refuses what is no JSON", () => {
    for (const text of [
      ...["", "x", "[]", "{", '{"a":1', '{"a":[1,2}', '{"a":[1,]}', '{"a":[,1]}', '{"a":1,}'],
      ...['{"a":1}}', '{"a":1} x', '{"a"}', "{a:1}", '{"a":[1] 2}', '{"a":1,"a":2}', '{"a":"b}'],
      ...['{"a":[{"b":1]}', '{"a":}', '{"a":[1 2]}'],
    ])
      expect(() => read(text), text).toThrow();
    expect(() => read(Uint8Array.of(0x7b, 0x22, 0xff, 0x22, 0x3a, 0x31, 0x7d))).toThrow(NoJson);
  });
});
