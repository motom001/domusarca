import { randomBytes } from "node:crypto";
import { memoryStore, setPasswordTestParameters } from "@basis-app/server";
import { APP } from "../shared/app.ts";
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
});
