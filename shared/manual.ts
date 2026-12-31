/** Where a "?" in the book leads: the sections of the manual on the website (`pages/manual.html` and its German twin). */
import { repository } from "../package.json";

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

const [owner, name] = repository.split("/");
export const manualHref = (language: string, section: ManualSection) =>
  `https://${owner}.github.io/${name}/${language.startsWith("de") ? "de/handbuch" : "manual"}.html#${section}`;
