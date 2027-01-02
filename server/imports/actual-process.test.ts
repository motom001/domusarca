import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readActual } from "./actual-process.ts";

describe("the process that opens an export of Actual", () => {
  let folder: string;
  beforeAll(() => (folder = mkdtempSync(join(tmpdir(), "fence-test-"))));
  afterAll(() => rmSync(folder, { recursive: true }));

  /** Runs `code` in place of the worker and says what it reports. */
  const inside = async (code: string) => {
    // It lies in `server`, which the process may read.
    const worker = new URL(`./fence-${process.pid}-${Math.random()}.mjs`, import.meta.url);
    writeFileSync(
      worker,
      `import { serialize } from "node:v8";
let failed; try { ${code}; failed = "allowed"; } catch (e) { failed = e.code; }
process.stdout.write(serialize({ failed }));`,
    );
    try {
      return await readActual(new Uint8Array(), worker.pathname, 5).then(
        () => "a book",
        (error: Error) => error.message,
      );
    } finally {
      rmSync(worker);
    }
  };

  it("sees no data, starts no program and gets no settings", async () => {
    const secret = join(folder, "household.db");
    writeFileSync(secret, "secret");
    const fs = `const fs = await import("node:fs")`;
    expect(await inside(`${fs}; fs.readFileSync(${JSON.stringify(secret)})`)).toContain(
      "ERR_ACCESS_DENIED",
    );
    expect(await inside(`${fs}; fs.writeFileSync(${JSON.stringify(secret)}, "")`)).toContain(
      "ERR_ACCESS_DENIED",
    );
    expect(
      await inside(`(await import("node:child_process")).execFileSync("/bin/true")`),
    ).toContain("ERR_ACCESS_DENIED");
    process.env.DOMUSARCA_TEST = "x";
    expect(
      await inside(`if (!process.env.DOMUSARCA_TEST) throw { code: "no settings" }`),
    ).toContain("no settings");
    delete process.env.DOMUSARCA_TEST;
  }, 20_000);

  it("is ended when it takes too long", async () => {
    await expect(inside("while (true);")).resolves.toBe("actual-file: file");
  }, 20_000);

  it("says what is wrong with a file that is no export", async () => {
    await expect(readActual(new TextEncoder().encode("no zip"))).rejects.toMatchObject({
      code: "actual-file",
      field: "file",
    });
  }, 20_000);
});
