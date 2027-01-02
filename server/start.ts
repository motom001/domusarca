/** Opens the data folder and starts the app with it; for `main.ts` and for `npm run dev`. */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { loadServerKey, sqliteStore } from "@basis-app/server";
import { createApp } from "./app.ts";
import { HouseholdDb } from "./household/db.ts";
import { dataDir, publicUrl } from "./settings.ts";

export async function startApp(options: { readonly version?: string } = {}) {
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const store = sqliteStore({ path: join(dataDir, "app.db") });
  const key = loadServerKey(join(dataDir, "server.key"));
  const household = new HouseholdDb(join(dataDir, "household.db"));
  const app = createApp({ store, household, key, publicUrl, ...options });
  const backup = () => {
    try {
      household.backup(join(dataDir, "backups"));
    } catch (error) {
      app.log.module("household").error("The daily copy failed", { error: String(error) });
    }
  };
  backup();
  setInterval(backup, 3_600_000).unref();
  // No account and no password here: whoever opens the fresh app sets it up in the browser.
  const hint = (await app.waiting())
    ? "Open it in the browser now and set it up."
    : "Set up already.";
  return { app, hint };
}
