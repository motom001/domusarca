/** What the app says about itself, in "About" of the menu under the person's name and in "My account". */
import type { AboutApp } from "@basis-app/workbench";
import { repository } from "../package.json";
import { APP } from "../shared/app.ts";
import { manualHref } from "../shared/manual.ts";
import { version } from "./version.ts";

const source = `https://github.com/${repository}`;

export const about = (language: string): AboutApp => ({
  name: APP.name,
  version,
  licence: "Apache-2.0",
  source,
  manual: manualHref(language, "begin"),
  releases: `${source}/releases`,
  // Written by the build (vite.config.ts), so `npm run dev` has none.
  ...(import.meta.env.PROD ? { notices: "/third-party-notices.txt" } : {}),
  support: APP.sponsor,
});
