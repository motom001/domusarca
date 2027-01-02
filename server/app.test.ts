import { randomBytes } from "node:crypto";
import { memoryStore, setPasswordTestParameters } from "@basis-app/server";
import { forEveryone, type ViewAnswer } from "@basis-app/workbench/areas";
import { STANDARD_AREAS } from "@basis-app/workbench";
import { unboundRoutes } from "@basis-app/workbench/server";
import { APP } from "../shared/app.ts";
import { areas } from "../shared/areas.ts";
import { SETUP } from "../shared/setup.ts";
import { WORK } from "../shared/work.ts";
import { createApp } from "./app.ts";
import { HouseholdDb } from "./household/db.ts";

const ORIGIN = "http://app.invalid";
const PASSWORD = "a made-up password 42";

describe("the server", () => {
  let app: ReturnType<typeof createApp>;
  let cookie = "";

  const call = (path: string, init: RequestInit = {}) =>
    app.handler(
      new Request(`${ORIGIN}${path}`, {
        ...init,
        headers: { cookie, origin: ORIGIN, ...init.headers },
      }),
      { address: "127.0.0.1", origin: ORIGIN, https: false },
    );
  const send = (path: string, method: string, body: unknown) =>
    call(path, {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const json = async <T>(answer: ReturnType<typeof call>) => (await answer)?.json() as Promise<T>;
  const signIn = async (email = "admin@example.org") => {
    const response = await call("/signin", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ email, password: PASSWORD }).toString(),
    });
    cookie = response?.headers.get("set-cookie")?.split(";")[0] ?? "";
    return response;
  };

  // Cheap password hashes, so the tests are fast.
  beforeAll(() => setPasswordTestParameters({ m: 64, t: 1, p: 1 }));
  afterAll(() => setPasswordTestParameters(null));
  beforeEach(async () => {
    cookie = "";
    app = createApp({
      store: memoryStore(),
      household: new HouseholdDb(),
      key: randomBytes(32),
      publicUrl: ORIGIN,
      dataDir: ".",
      out: () => {},
    });
    const made = await send("/api/setup", "POST", {
      name: "Ada",
      email: "admin@example.org",
      password: PASSWORD,
    });
    expect(made?.status).toBe(201);
  });

  it("leads to the setup assistant until somebody has set it up, and then never again", async () => {
    const again = { name: "Eve", email: "eve@example.org", password: PASSWORD };
    expect((await send("/api/setup", "POST", again))?.status).toBeGreaterThanOrEqual(400);
    const fresh = createApp({
      store: memoryStore(),
      household: new HouseholdDb(),
      key: randomBytes(32),
      publicUrl: ORIGIN,
      dataDir: ".",
      out: () => {},
    });
    expect(await fresh.waiting()).toBe(true);
    const page = await fresh.handler(
      new Request(`${ORIGIN}${WORK}`, { headers: { accept: "text/html" } }),
      {
        ...{ address: "127.0.0.1", origin: ORIGIN, https: false },
      },
    );
    expect(page?.headers.get("location")).toBe(SETUP);
    expect(await app.waiting()).toBe(false);
  });

  it("shows nothing before sign-in", async () => {
    const page = await call("/workbench/log");
    expect(page?.status).toBe(303);
    expect(page?.headers.get("location")).toBe("/signin?next=%2Fworkbench%2Flog");
    expect((await call("/api/v1/books"))?.status).toBe(401);
    expect(await (await call("/signin"))?.text()).toContain(APP.name);
  });

  it("signs in and shows the Workbench with every area", async () => {
    const response = await signIn();
    expect(response?.status).toBe(303);
    expect(response?.headers.get("location")).toBe(WORK);
    expect((await call("/"))?.headers.get("location")).toBe(WORK);
    for (const path of ["frame", "overview", "designs", "region", "languages", "log", "errors"])
      expect((await call(`/api/workbench/${path}`))?.status, path).toBe(200);
    expect((await call("/api/workbench/versions"))?.status).toBe(200);
    expect((await call("/api/accounts"))?.status).toBe(200);
  });

  it("leaves My account to the page in the browser, after sign-in", async () => {
    const closed = await call("/account/security/devices");
    expect(closed?.status).toBe(303);
    expect(closed?.headers.get("location")).toBe("/signin?next=%2Faccount%2Fsecurity%2Fdevices");
    await signIn();
    for (const path of ["/account", "/account/security", "/account/security/devices"])
      expect(await call(path), path).toBeNull();
    // The server's own pages below it stay.
    expect((await call("/account/second-factor"))?.status).toBe(200);
  });

  it("offers passkeys at sign-in and under My account", async () => {
    expect(await (await call("/signin"))?.text()).toContain("/signin/passkey");
    expect((await call("/signin/passkey"))?.status).toBe(200);
    await signIn();
    expect((await call("/api/passkeys"))?.status).toBe(200);
    expect((await call("/api/passkeys/requirement"))?.status).toBe(200);
  });

  it("carries the app's own logo and colour", async () => {
    const look = (await (await call("/_basis/brand.css"))?.text()) ?? "";
    expect(look).toContain(APP.colour);
    expect(await (await call("/_basis/logo.svg"))?.text()).toContain("<svg");
    await signIn();
    const { brand } = await json<{ brand: { logo: string } }>(call("/api/look"));
    expect(await (await call(brand.logo))?.text()).toContain("<svg");
  });

  it("lets an API key in, and one that only reads change nothing", async () => {
    await signIn();
    const make = (level: string) =>
      json<{ token: string }>(send("/api/keys", "POST", { name: level, level }));
    const [write, read] = [await make("write"), await make("read")];
    cookie = "";
    const as = (token: string) => ({
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    });
    const body = JSON.stringify({ name: "Home" });
    const added = await call("/api/v1/books", { method: "POST", body, ...as(write.token) });
    expect(added?.status).toBe(201);
    expect(await json(call("/api/v1/books", as(read.token)))).toMatchObject({
      books: [{ name: "Home", role: "owner" }],
    });
    expect((await call("/api/v1/books", { method: "POST", body, ...as(read.token) }))?.status).toBe(
      403,
    );
    expect((await call("/api/v1/books", as("bas_key_unknown")))?.status).toBe(401);
    const api = await json<{ paths: object }>(call("/api/v1/openapi.json", as(read.token)));
    expect(Object.keys(api.paths)).toContain("/books/{book}/transactions");
  });

  it("gives everyone the work area, and the Workbench only to those who manage something", async () => {
    await signIn();
    const made = await json<{ link: { link: string } }>(
      send("/api/accounts", "POST", { email: "lea@example.org", name: "Lea" }),
    );
    const { pathname } = new URL(made.link.link);
    cookie = "";
    await call(pathname, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ password: PASSWORD, repeat: PASSWORD }).toString(),
    });
    await signIn("lea@example.org");
    expect((await call("/api/v1/books"))?.status).toBe(200);
    expect(await json(call("/api/workbench/frame"))).toMatchObject({ managed: [] });
    for (const path of ["log", "errors", "versions", "designs"])
      expect((await call(`/api/workbench/${path}`))?.status, path).toBe(403);
  });

  it("brings every standard area and hides what few people need", async () => {
    await signIn();
    const { installation } = await json<ViewAnswer>(call("/api/workbench/view"));
    const shown = areas.all().filter((a) => forEveryone(areas, installation, a.path));
    expect(shown.map((a) => a.path)).toEqual([
      "users",
      "sign-in-protection",
      "region",
      "languages",
      "designs",
      "logging",
      "log",
      "errors",
      "health",
      "versions",
    ]);
    for (const path of STANDARD_AREAS) expect(areas.get(path), path).toBeDefined();
  });

  it("lets only admins in while it is being maintained", async () => {
    await signIn();
    expect(await json(call("/api/status"))).toMatchObject({ maintenance: "off" });
    expect((await send("/api/maintenance/on", "POST", { leadMinutes: 30 }))?.status).toBe(200);
    const admin = cookie;
    cookie = "";
    expect(await (await call("/signin"))?.text()).toContain(`Maintenance of ${APP.name}`);
    expect((await call("/api/maintenance"))?.status).toBe(401);
    cookie = admin;
    expect((await call("/api/v1/books"))?.status).toBe(200);
    expect((await send("/api/maintenance/off", "POST", {}))?.status).toBe(200);
  });

  it("tells in the log what happened and who asked, and lets an admin choose how it is kept", async () => {
    await signIn();
    await send("/api/v1/books", "POST", { name: "Home" });
    const entries = app.log.entries().map((e) => `${e.level} ${e.module} ${e.text}`);
    expect(entries).toContain("info accounts signin.password");
    expect(entries).toContain("info http POST /api/v1/books");
    expect(app.log.entries({ module: "http" })[0]?.account).toBeTruthy();
    const saved = await json<{ settings: { level: string } }>(
      send("/api/workbench/log/settings", "PUT", { level: "error" }),
    );
    expect(saved.settings.level).toBe("error");
    expect(app.log.enabled("info")).toBe(false);
  });

  it("opens nothing until a required second factor is set up", async () => {
    // A sign-in in the same millisecond as the change already counts as later.
    const nextMoment = () => new Promise((done) => setTimeout(done, 5));
    await signIn();
    await nextMoment();
    const required = "/api/account/second-factor/requirement";
    expect((await send(required, "PUT", { admin: true }))?.status).toBe(200);
    // Who was signed in before goes on, with a notice.
    expect(await json(call("/api/account"))).toMatchObject({ setUp: "second-factor" });
    await nextMoment();
    await signIn();
    for (const path of ["/api/v1/books", "/api/account", "/api/workbench/frame", "/api/oidc"])
      expect((await call(path))?.status, path).toBe(401);
    expect((await call(WORK))?.headers.get("location")).toMatch(/^\/signin\?next=/u);
    expect((await call("/signin"))?.headers.get("location")).toMatch(/^\/signin\/required/u);
    expect(await (await call("/signin/required"))?.text()).toContain("/signin/second-factor");
  });

  it("brings the whole sign-in protection with the users", async () => {
    for (let i = 0; i < 5; i++)
      await call("/signin", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ email: "lea@example.org", password: "wrong" }).toString(),
      });
    await signIn();
    expect(areas.get("sign-in-protection")).toBeDefined();
    const path = "/api/account/sign-in-protection";
    const block = { kind: "pair", email: "lea@example.org", address: "127.0.0.1" };
    expect(await json(call(path))).toMatchObject({ blocks: [block] });
    expect(await json(send(`${path}/unlock`, "POST", block))).toMatchObject({ blocks: [] });
    expect((await call("/api/account/second-factor/requirement"))?.status).toBe(200);
    // Sign-in through a provider is off until an admin sets it up; then the sign-in page offers it.
    expect(await (await call("/signin"))?.text()).not.toContain("/signin/provider");
    const provider = { issuer: "https://login.example.org", clientId: "app", enabled: true };
    expect((await send("/api/oidc", "PUT", provider))?.status).toBe(200);
    cookie = "";
    expect(await (await call("/signin"))?.text()).toContain("/signin/provider");
  });

  it("takes reports from everyone who is signed in, and shows them in the Workbench", async () => {
    expect((await send("/api/reports", "POST", { text: "Empty page" }))?.status).toBe(401);
    await signIn();
    const { id } = await json<{ id: string }>(send("/api/reports", "POST", { text: "Empty page" }));
    expect(await json(call("/api/reports/mine"))).toMatchObject([{ id, beginning: "Empty page" }]);
    expect(await json(call("/api/workbench/reports"))).toMatchObject([{ id, text: "Empty page" }]);
    expect(await json(call("/api/workbench/counts"))).toMatchObject({ errors: 1 });
  });

  it("finds people and the manual in the search of the Workbench", async () => {
    await signIn();
    const { entries } = await json<{ entries: object[] }>(call("/api/workbench/search?lang=en"));
    expect(entries).toMatchObject([{ area: "users", title: "Ada", text: "admin@example.org" }]);
    for (const [language, path, word] of [
      ["en", "manual.html#pots", "pot"],
      ["de", "de/handbuch.html#pots", "Topf"],
    ] as const) {
      const manual = await json<{ href: string; sections: { path: string; text: string }[] }>(
        call(`/api/workbench/search/manual?lang=${language}`),
      );
      expect(manual.href).toBe("https://motom001.github.io/domusarca/");
      expect(manual.sections.find((s) => s.path === path)?.text).toContain(word);
    }
  });

  it("binds every route of the Workbench to an area", () => {
    const routes = [
      ["GET", "/api/workbench/log"],
      ["PUT", "/api/workbench/log/settings"],
      ["GET", "/api/workbench/errors"],
      ["GET", "/api/workbench/reports"],
      ["GET", "/api/workbench/versions"],
      ["POST", "/api/workbench/versions/check"],
      ["GET", "/api/workbench/health"],
      ["GET", "/api/maintenance"],
      ["POST", "/api/maintenance/on"],
      ["POST", "/api/maintenance/off"],
    ].map(([method = "", path = ""]) => ({ method, path }));
    expect(unboundRoutes(app.rules, routes)).toEqual([]);
  });
});
