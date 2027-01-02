/** What the app says about itself, in one place for the browser and the server. */
export const APP = {
  name: "DomusArca",
  /** Every setting from the environment starts with it: `DOMUSARCA_PORT`, `DOMUSARCA_DATA_DIR` … */
  prefix: "DOMUSARCA",
  /** The app's one colour; the logo in `public/logo.svg` was made from it. */
  colour: "#0f5e5c",
  /** Worked out from it by the starter: text on the colour, and both for dark mode. */
  colourInk: "#ffffff",
  colourDark: "#639695",
  colourDarkInk: "#111111",
  /** Where "Support the project" leads, at the bottom left of both places and in "About". */
  sponsor: "https://github.com/sponsors/motom001",
} as const;

/** What the page keeps in the browser (column widths, font size) starts with this. */
export const STORAGE_PREFIX = `${APP.prefix.toLowerCase()}:`;
