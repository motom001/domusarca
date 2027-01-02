import { readFileSync } from "node:fs";
import { MANUAL_SECTIONS, manualHref } from "./manual.ts";

describe("the manual", () => {
  it("opens in the language of the page", () => {
    expect(manualHref("de", "pots")).toBe(
      "https://motom001.github.io/domusarca/de/handbuch.html#pots",
    );
    expect(manualHref("en", "pots")).toBe("https://motom001.github.io/domusarca/manual.html#pots");
  });

  it.each(["manual.html", "de/handbuch.html"])("has every section in %s", (file) => {
    const page = readFileSync(new URL(`../pages/${file}`, import.meta.url), "utf8");
    for (const section of MANUAL_SECTIONS) expect(page).toContain(`id="${section}"`);
  });
});
