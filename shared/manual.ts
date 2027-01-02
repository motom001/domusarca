/** Where a "?" in the book leads: the sections of the manual on the website (`pages/manual.html` and its German twin). */
import packageFile from "../package.json" with { type: "json" };

export const MANUAL_SECTIONS = [
  "begin",
  "overview",
  "bookings",
  "enter",
  "split",
  "refunds",
  "several",
  "proposals",
  "paypal",
  "import",
  "actual",
  "sorting",
  "rules",
  "pots",
  "plans",
  "plan",
  "outlook",
  "ways",
  "reports",
  "wealth",
  "correct",
  "loans",
  "together",
  "undo",
  "take-along",
] as const;
export type ManualSection = (typeof MANUAL_SECTIONS)[number];

const [owner, name] = packageFile.repository.split("/");
export const manualHref = (language: string, section: ManualSection) =>
  `https://${owner}.github.io/${name}/${language.startsWith("de") ? "de/handbuch" : "manual"}.html#${section}`;

/** The one address for the foot of the Workbench; the page itself goes to the language of the browser. */
export const MANUAL = manualHref("en", "begin").replace("#begin", "?auto");
