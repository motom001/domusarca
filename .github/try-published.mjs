/**
 * Tries DomusArca the way the README installs it: docker-compose.yml with an empty folder "data", then the same
 * folder again. Run in a folder that holds only the two. Everything typed in here is made up.
 */
import { execFileSync } from "node:child_process";

const HOME = "http://localhost:8090";
const compose = (...args) =>
  execFileSync("docker", ["compose", ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  });
const need = (fine, what) => {
  if (!fine) throw new Error(what);
  console.log(`ok: ${what}`);
};

/** Opens the address from the moment the container starts; answers every page it saw on the way to the app. */
async function start(name) {
  const began = Date.now();
  compose("up", "--detach");
  console.log(`${name}: docker compose up took ${Date.now() - began} ms`);
  const seen = [];
  while (Date.now() - began < 90_000) {
    let now = "no answer";
    try {
      const page = await fetch(HOME, { signal: AbortSignal.timeout(10_000) });
      now = `${page.status} ${/<title>(.*?)<\/title>/u.exec(await page.text())?.[1] ?? ""}`;
    } catch {
      // Nobody listens yet.
    }
    if (seen.at(-1) !== now) {
      seen.push(now);
      console.log(`${name}: after ${Date.now() - began} ms: ${now}`);
    }
    const status = await fetch(`${HOME}/api/status`).then(
      (r) => (r.ok ? r.json() : null),
      () => null,
    );
    if (status) return { page: now, status };
    await new Promise((wake) => setTimeout(wake, 20));
  }
  throw new Error(`${name}: DomusArca did not start in 90 seconds`);
}

let cookie = "";
const ask = async (method, path, body) => {
  const answer = await fetch(`${HOME}${path}`, {
    method,
    headers: { "content-type": "application/json", origin: HOME, ...(cookie ? { cookie } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (answer.headers.getSetCookie().length > 0)
    cookie = answer.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .join("; ");
  const text = await answer.text();
  return { status: answer.status, body: text.startsWith("{") ? JSON.parse(text) : text };
};

const first = await start("empty folder");
console.log(`version ${first.status.version}`);
const account = {
  ...{ email: "sam@example.org", password: "made-up-horse-battery-9", name: "Sam", language: "en" },
};
need((await ask("POST", "/api/setup", account)).status < 300, "the setup makes the first account");
const made = await ask("POST", "/api/v1/books", { name: "Trial", start: "example" });
need(made.status === 201, "a book with made-up bookings is there");

compose("down");
await start("filled folder");
const { status, body } = await ask("GET", "/api/v1/books");
need(status === 200 && body.books?.[0]?.name === "Trial", "account and book outlive the container");
need((await ask("POST", "/api/setup", account)).status >= 400, "nobody can set it up again");

const image = JSON.parse(compose("images", "--format", "json"))[0];
const [{ Config: config, Architecture: kind }] = JSON.parse(
  execFileSync("docker", ["inspect", image.ID], { encoding: "utf8" }),
);
console.log(`image ${image.Repository}:${image.Tag} (${kind})`, config.Labels);
need(config.Labels["de.basis-app.id"] === "domusarca", "the image says which app it is");
