/**
 * `npm run dev`: one process and one address for the page and the server. Vite restarts by itself
 * when a file of the server changes, because this file imports it.
 */
import { readFileSync } from "node:fs";
import { licenceNotices } from "@basis-app/licenses/vite";
import { fromNode, toNode } from "@basis-app/server";
import { defineConfig, type Plugin } from "vite";
import { APP } from "./shared/app.ts";
import { port } from "./server/settings.ts";
import { startApp } from "./server/start.ts";
import { componentsOfBuild, released, versionOfBuild } from "./server/version.ts";

const appServer = (): Plugin => ({
  name: "app-server",
  apply: "serve",
  async configureServer(vite) {
    const { app, hint } = await startApp();
    console.log(`\n  ${APP.name}: ${hint}`);
    vite.middlewares.use((req, res, next) => {
      const answer = async () => {
        const { request, info } = fromNode(req);
        const response = await app.handler(request, info);
        // What the app does not answer (the page and its sources) is Vite's.
        if (response) await toNode(response, res);
        else next();
      };
      answer().catch(next);
    });
  },
});

/** Writes the version and the parts of the app beside the page, for the area Versions. */
const versionFile = (version: string): Plugin => ({
  name: "version-file",
  apply: "build",
  generateBundle() {
    this.emitFile({ type: "asset", fileName: "version.txt", source: `${version}\n` });
    const parts = componentsOfBuild(readFileSync("package-lock.json", "utf8"));
    this.emitFile({ type: "asset", fileName: "components.json", source: JSON.stringify(parts) });
  },
});

export default defineConfig(({ command }) => {
  const version = command === "build" ? versionOfBuild() : released;
  return {
    // The notices of everything in the page, as its licences ask for; "About" leads there.
    plugins: [appServer(), versionFile(version), licenceNotices({ app: APP.name })],
    define: { "import.meta.env.VITE_VERSION": JSON.stringify(version) },
    server: { port, strictPort: true },
    // The Workbench comes in one piece; the page is for signed-in people, who load it once.
    build: { chunkSizeWarningLimit: 1000 },
  };
});
