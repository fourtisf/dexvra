// DexVote is served at https://dexvra.io/dexvote: dexvra.io (Next.js) forwards
// /dexvote/* to this server with the path intact. Every public route must
// answer under the path of PUBLIC_URL as well as at the root, and the links the
// bot hands out must point at it.
const fs = require("fs");
const os = require("os");
const path = require("path");
const request = require("supertest");

const ENV = { ...process.env };
afterEach(() => {
  process.env = { ...ENV };
  jest.resetModules();
});

function load(env) {
  Object.assign(process.env, env);
  let mods;
  jest.isolateModules(() => {
    mods = {
      config: require("../src/config"),
      app: require("../src/app"),
      render: require("../src/bot/render"),
    };
  });
  return mods;
}

function fakeDist() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dv-dist-"));
  fs.mkdirSync(path.join(dir, "assets"));
  fs.writeFileSync(path.join(dir, "index.html"), "<!doctype html><title>DexVote</title>");
  fs.writeFileSync(path.join(dir, "assets", "app.js"), "console.log('dv')");
  return dir;
}

test("basePathOf reads the path of PUBLIC_URL", () => {
  const { config } = load({});
  const b = config.basePathOf;
  expect(b("https://dexvra.io/dexvote")).toBe("/dexvote");
  expect(b("https://dexvra.io/dexvote/")).toBe("/dexvote");
  expect(b("https://vote.dexvra.io")).toBe("");
  expect(b("https://vote.dexvra.io/")).toBe("");
  expect(b("not a url")).toBe("");
  expect(b("https://dexvra.io/a b")).toBe("");
});

test("the default PUBLIC_URL is https://dexvra.io/dexvote", () => {
  delete process.env.PUBLIC_URL;
  const { config } = load({});
  expect(config.publicUrl).toBe("https://dexvra.io/dexvote");
  expect(config.basePath).toBe("/dexvote");
});

test("the site, its assets and the API answer under /dexvote and at the root", async () => {
  const { app } = load({ PUBLIC_URL: "https://dexvra.io/dexvote", WEB_DIST: fakeDist() });
  const a = app.createApp({ relaySecret: "s".repeat(32) });

  for (const p of ["/dexvote", "/dexvote/", "/dexvote/?view=rank", "/"]) {
    const r = await request(a).get(p);
    expect([p, r.status, r.text]).toEqual([p, 200, "<!doctype html><title>DexVote</title>"]);
  }
  for (const p of ["/dexvote/assets/app.js", "/assets/app.js"]) {
    const r = await request(a).get(p);
    expect([p, r.status, r.text]).toEqual([p, 200, "console.log('dv')"]);
  }
  for (const p of ["/dexvote/health", "/health"]) {
    const r = await request(a).get(p);
    expect([p, r.status, r.body.ok]).toEqual([p, 200, true]);
  }
  // An unknown API route is the API's 404, not the SPA's index.html.
  const api = await request(a).get("/dexvote/api/no-such-route");
  expect(api.text).not.toContain("<title>DexVote</title>");
});

test("the relay endpoint is NOT reachable through the public base path", async () => {
  const { app } = load({ PUBLIC_URL: "https://dexvra.io/dexvote", WEB_DIST: fakeDist() });
  const a = app.createApp({ relaySecret: "s".repeat(32) });
  a.set("tgRelay", async () => ({ handled: true, awaiting: [] }));
  const head = { "x-dexvote-relay-secret": "s".repeat(32) };
  const root = await request(a).post("/internal/telegram").set(head).send({ update_id: 1 });
  expect(root.status).toBe(200);
  const viaBase = await request(a).post("/dexvote/internal/telegram").set(head).send({ update_id: 1 });
  expect(viaBase.status).toBe(404);
});

test("the visitor's IP survives nginx and the Next.js proxy (two loopback hops)", async () => {
  const { app } = load({ PUBLIC_URL: "https://dexvra.io/dexvote", WEB_DIST: path.join(os.tmpdir(), "dv-no-dist") });
  const a = app.createApp({ relaySecret: "s".repeat(32) });
  a.get("/ip-probe", (req, res) => res.send(req.ip));
  const r = await request(a).get("/ip-probe").set("X-Forwarded-For", "203.0.113.9, 127.0.0.1");
  expect(r.text).toBe("203.0.113.9");
});

test("bot links point at the site without a redirect", () => {
  let { render } = load({ PUBLIC_URL: "https://dexvra.io/dexvote" });
  expect(render.siteUrl("rank")).toBe("https://dexvra.io/dexvote?view=rank");
  expect(render.siteUrl("")).toBe("https://dexvra.io/dexvote");
  delete process.env.MINIAPP_SHORT_NAME;
  expect(render.leaderboardUrl("trending")).toBe("https://dexvra.io/dexvote?view=trending");

  jest.resetModules();
  ({ render } = load({ PUBLIC_URL: "https://vote.dexvra.io/" }));
  expect(render.siteUrl("rank")).toBe("https://vote.dexvra.io/?view=rank");
  expect(render.siteUrl("")).toBe("https://vote.dexvra.io/");
});

test("HSTS does not reach the subdomains of dexvra.io", async () => {
  const { app } = load({ PUBLIC_URL: "https://dexvra.io/dexvote", WEB_DIST: fakeDist() });
  const r = await request(app.createApp({ relaySecret: "s".repeat(32) })).get("/dexvote/health");
  expect(r.headers["strict-transport-security"]).toBe("max-age=15552000");
});

// dexvra.io/dexvote is a page of dexvra.io (its sidebar and header) that frames
// this app at /dexvote/app; the Mini App's web_app buttons open /app directly.
test("the Mini App opens the app itself, and the server serves it at <base>/app", async () => {
  let { render, app } = load({ PUBLIC_URL: "https://dexvra.io/dexvote", WEB_DIST: fakeDist() });
  expect(render.appUrl("rank")).toBe("https://dexvra.io/dexvote/app?view=rank");
  expect(render.appUrl("")).toBe("https://dexvra.io/dexvote/app");
  const r = await request(app.createApp({ relaySecret: "s".repeat(32) })).get("/dexvote/app?view=rank&embed=1").expect(200);
  expect(r.text).toContain("<title>DexVote</title>");
  jest.resetModules();
  ({ render } = load({ PUBLIC_URL: "https://vote.dexvra.io/" }));
  expect(render.appUrl("rank")).toBe("https://vote.dexvra.io/app?view=rank");
});

test("every web_app button opens the app, never the dexvra.io page", () => {
  const src = fs.readFileSync(path.join(__dirname, "../src/bot/index.js"), "utf8");
  const webApps = src.match(/web_app: \{ url: render\.\w+\(/g) || [];
  expect(webApps.length).toBeGreaterThan(0);
  for (const w of webApps) expect(w).toBe("web_app: { url: render.appUrl(");
});
