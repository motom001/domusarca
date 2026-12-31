/**
 * Every text of the app, in English and German. The Workbench brings its own words; here are the
 * names of the app's areas and the texts of its pages. A test checks that both languages are complete.
 */
import type { Dictionary } from "@basis-app/workbench";
import { BOOK_TEXTS } from "./book-texts.ts";

const en = {
  "app.work": "Household book",
  "workbench.area.log.name": "Log",
  "workbench.area.log.when": "read the technical log, switch on debug mode",
  "workbench.area.errors.name": "Errors",
  "workbench.area.errors.when": "errors in the browser and on the server",
  "workbench.area.versions.name": "Versions",
  "workbench.area.versions.when": "the running version and the check for newer ones",

  "books.card": "Household books",

  ...BOOK_TEXTS.en,
} satisfies Dictionary;

const de: Record<keyof typeof en, string> = {
  "app.work": "Haushaltsbuch",
  "workbench.area.log.name": "Protokoll",
  "workbench.area.log.when": "das technische Protokoll lesen, Fehlersuche einschalten",
  "workbench.area.errors.name": "Fehler",
  "workbench.area.errors.when": "Fehler im Browser und auf dem Server",
  "workbench.area.versions.name": "Versionen",
  "workbench.area.versions.when": "die laufende Version und die Suche nach neueren",

  "books.card": "Haushaltsbücher",

  ...BOOK_TEXTS.de,
};

export const TEXTS = { en, de };
