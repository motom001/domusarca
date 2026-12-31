import { project } from "@basis-app/tooling/vitest";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      project("code", { test: { include: ["{shared,server,src}/**/*.test.ts"] } }),
      // The page with the real API behind it.
      project("page", {
        test: { environment: "./src/page-on-server.ts", include: ["src/**/*.test.tsx"] },
      }),
    ],
  },
});
