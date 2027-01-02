/**
 * Every text of the app, in English and German. The Workbench brings its own words; here are the
 * names of the app's areas and the texts of its pages. A test checks that both languages are complete.
 */
import type { Dictionary } from "@basis-app/workbench";
import { BOOK_TEXTS } from "./book-texts.ts";

const en = {
  "app.work": "Household book",

  "books.card": "Household books",

  ...BOOK_TEXTS.en,
} satisfies Dictionary;

const de: Record<keyof typeof en, string> = {
  "app.work": "Haushaltsbuch",

  "books.card": "Haushaltsbücher",

  ...BOOK_TEXTS.de,
};

export const TEXTS = { en, de };
