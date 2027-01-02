import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { prepareBooks } from "./aside.ts";

describe("preparing the books aside", () => {
  let dir: string;
  beforeEach(() => (dir = mkdtempSync(join(tmpdir(), "aside-"))));
  afterEach(() => rmSync(dir, { recursive: true }));

  it("makes one copy a day while the app goes on answering", async () => {
    let ticks = 0;
    const clock = setInterval(() => ticks++, 1);
    const first = await prepareBooks(join(dir, "household.db"), join(dir, "backups"));
    clearInterval(clock);
    expect(ticks).toBeGreaterThan(0);
    expect(readdirSync(join(dir, "backups"))).toEqual([first.made]);
    expect(await prepareBooks(join(dir, "household.db"), join(dir, "backups"))).toEqual({
      made: null,
      failed: null,
    });
  });

  it("says when only the copy fails, and fails when the books cannot be opened", async () => {
    writeFileSync(join(dir, "backups"), "no folder");
    const copy = await prepareBooks(join(dir, "household.db"), join(dir, "backups"));
    expect(copy.made).toBeNull();
    expect(copy.failed).toContain("EEXIST");
    writeFileSync(join(dir, "broken.db"), "this is no database, only words".repeat(50));
    await expect(prepareBooks(join(dir, "broken.db"), join(dir, "copies"))).rejects.toThrow();
  });
});
