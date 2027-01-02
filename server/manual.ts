/** The manual of the website for the search of the Workbench: its sections, with their text. */
import { readFileSync } from "node:fs";
import type { ManualSource } from "@basis-app/workbench/server";
import { manualHref } from "../shared/manual.ts";

const NAMED: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  nbsp: " ",
};
const withoutHtml = (html: string) =>
  html
    .replace(/<[^>]*>/gu, " ")
    .replace(/&(\w+);/gu, (whole, name: string) => NAMED[name] ?? whole)
    .replace(/\s+/gu, " ")
    .trim();

const PAGES = { en: "manual.html", de: "de/handbuch.html" };
/** Where the website begins; the path of a page follows. */
const START = manualHref("en", "begin").split(PAGES.en)[0] as string;

export function sectionsOf(path: string, html: string) {
  const page = withoutHtml(/<title>([\s\S]*?)<\/title>/u.exec(html)?.[1] ?? "");
  return [...html.matchAll(/<section id="([\w-]+)"[^>]*>([\s\S]*?)<\/section>/gu)].map(
    ([, id, body = ""]) => ({
      path: `${path}#${id}`,
      title: withoutHtml(/<h2[^>]*>([\s\S]*?)<\/h2>/u.exec(body)?.[1] ?? ""),
      page,
      isPage: false,
      text: withoutHtml(body.replace(/<h2[\s\S]*?<\/h2>/u, "")),
    }),
  );
}

export const manual: ManualSource = {
  href: START,
  load: async (language) => {
    const path = language.startsWith("de") ? PAGES.de : PAGES.en;
    try {
      return sectionsOf(path, readFileSync(new URL(`../pages/${path}`, import.meta.url), "utf8"));
    } catch {
      return null; // a build without the manual
    }
  },
};
