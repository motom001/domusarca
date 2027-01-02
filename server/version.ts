/**
 * The version of this build (rules of the family, "Releases"): a release is "0.4.0", a build between two
 * releases "0.4.0+1a2b3c4", so every build is told apart and nobody reads a whole commit.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import type { Component } from "@basis-app/workbench";

/** The last release; the release pull request raises it, nobody else does. */
export const released = (
  JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as {
    version: string;
  }
).version;

const git = (...args: string[]) =>
  execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();

/** For `npm run build`. `APP_VERSION` wins: an image is built without the history of git. */
export function versionOfBuild(run = git, given = process.env.APP_VERSION): string {
  if (given) return given;
  try {
    if (run("tag", "--points-at", "HEAD").split("\n").includes(`v${released}`)) return released;
    return `${released}+${run("rev-parse", "HEAD").slice(0, 7)}`;
  } catch {
    return released; // no git here
  }
}

/** For `npm start`: what the build has written beside the page. */
export function versionOfPage(): string {
  try {
    return readFileSync(new URL("../dist/version.txt", import.meta.url), "utf8").trim();
  } catch {
    return released;
  }
}

/** For `npm run build`: what runs in the app, from the lock file, without what only builds it. */
export function componentsOfBuild(lock: string): Component[] {
  const { packages } = JSON.parse(lock) as {
    packages: Record<
      string,
      { version?: string; license?: string; dev?: boolean; dependencies?: Record<string, string> }
    >;
  };
  const direct = packages[""]?.dependencies ?? {};
  return Object.entries(packages).flatMap(([path, { version = "", license = "", dev }]) => {
    const name = path.split("node_modules/").at(-1);
    if (!name || dev) return [];
    const level = path === `node_modules/${name}` && name in direct ? 1 : 2;
    return [{ kind: "npm", name, version, licence: license, level }];
  });
}

/** For the area Versions: what the build has written beside the page; null in `npm run dev`. */
export async function components() {
  try {
    const list = readFileSync(new URL("../dist/components.json", import.meta.url), "utf8");
    return { current: JSON.parse(list) as Component[] };
  } catch {
    return null;
  }
}
