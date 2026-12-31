/**
 * The work area: the household book, next to the Workbench where the app is run. Its pages are
 * `/book/<view>` and `/book/<view>/<what is open>`; `/book` alone is the overview.
 */
export const WORK = "/book";

export const VIEWS = [
  "bookings",
  "pots",
  "reports",
  "outlook",
  "plans",
  "ways",
  "wealth",
  "import",
  "settings",
] as const;
export type View = "overview" | (typeof VIEWS)[number];

const PAGE = new RegExp(`^${WORK}(?:/(${VIEWS.join("|")})(?:/([\\w-]+))?)?/?$`, "u");
export const isWorkPage = (pathname: string) => PAGE.test(pathname);

export const workHref = (view: View = "overview", entry?: string) =>
  view === "overview" ? WORK : `${WORK}/${view}${entry === undefined ? "" : `/${entry}`}`;

/** Which view an address shows, and what is open in it. */
export function workPlace(pathname: string): { view: View; entry: string | undefined } {
  const [, view, entry] = PAGE.exec(pathname) ?? [];
  return { view: (view as View | undefined) ?? "overview", entry };
}
