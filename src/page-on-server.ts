/** For tests that run the page on the real API: a browser's document, but modules as Node loads them. */
import { builtinEnvironments, type Environment } from "vitest/runtime";

export default {
  ...builtinEnvironments.jsdom,
  name: "page-on-server",
  viteEnvironment: "ssr",
} satisfies Environment;
