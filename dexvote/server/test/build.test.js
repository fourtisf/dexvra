// The boot stamp: which commit this DexVote process is running (src/lib/build.js).
//
// 2026-12-18: the code that announces system points was on main, the operator
// ran `npm run deploy`, and DexVote stayed on the earlier build. It printed no
// commit, so the deploy could neither ask what it was running nor verify it.
// The deploy's side of this is driven in src/lib/deployScript.test.ts (repo
// root); this is DexVote's side: it says its commit, once, at boot.
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const request = require("supertest");

const REPO = path.join(__dirname, "..", "..", "..");
const head = () => execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: __dirname, encoding: "utf8" }).trim();
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "dv-stamp-"));

afterEach(() => {
  jest.dontMock("node:child_process");
  jest.resetModules();
});

test("the stamp is this checkout's commit, spelled the way the bots spell it", () => {
  const build = require("../src/lib/build");
  expect(build.sha()).toBe(head());
  // +dirty / +untracked depend on the tree the suite runs in; the sha does not.
  expect(build.stamp()).toMatch(new RegExp(`^${head()}(\\+dirty)?(\\+untracked)?$`));
});

test("publish() writes this pid's stamp file through shared/buildStamp.js, and returns what it wrote", () => {
  const dir = tmp();
  const build = require("../src/lib/build");
  expect(build.booted()).toBeNull();
  const s = build.publish({ dir, force: true });
  const file = JSON.parse(fs.readFileSync(path.join(dir, `${process.pid}.json`), "utf8"));
  expect(file).toMatchObject({ sha: s, pid: process.pid });
  expect(file.at).toBeGreaterThan(Date.now() - 60000);
  expect(build.booted()).toBe(s);
  // The file is the repo's ONE stamp format: the reader the deploy's tests use reads it back.
  expect(require(path.join(REPO, "shared", "buildStamp")).readStamp(process.pid, dir).sha).toBe(s);
});

test("outside pm2 nothing is written: a test or a one-off script leaves no stamp in the checkout", () => {
  expect(process.env.pm_id == null || process.env.pm_id === "").toBe(true);
  const dir = path.join(REPO, ".run", "build");
  const before = fs.existsSync(dir) ? fs.readdirSync(dir).sort() : null;
  const build = require("../src/lib/build");
  const s = build.publish();
  expect(s).toMatch(new RegExp(`^${head()}`));
  expect(fs.existsSync(dir) ? fs.readdirSync(dir).sort() : null).toEqual(before);
  expect(build.booted()).toBe(s); // /health still has it
});

test("a stamp file that cannot be written never costs the boot", () => {
  const dir = tmp();
  const blocked = path.join(dir, "a-file");
  fs.writeFileSync(blocked, "x"); // a FILE where the directory should be
  const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
  const build = require("../src/lib/build");
  let s;
  expect(() => {
    s = build.publish({ dir: path.join(blocked, "build"), force: true });
  }).not.toThrow();
  expect(s).toMatch(new RegExp(`^${head()}`));
  expect(warn).toHaveBeenCalledWith(expect.stringMatching(/build stamp file not written/));
  warn.mockRestore();
});

test("/health serves the commit taken at BOOT, never one read when it is asked", async () => {
  // After a `git pull` an OLD process must not answer with the NEW commit:
  // that is a green tick over a restart that never happened. Git answers
  // "aaaaaaa" at boot and "bbbbbbb" afterwards; /health must keep the first.
  let now = "aaaaaaa";
  jest.doMock("node:child_process", () => ({
    execFileSync: (cmd, args) => (args[0] === "rev-parse" ? `${now}\n` : ""),
  }));
  const build = require("../src/lib/build");
  const { createApp } = require("../src/app");
  const app = createApp({ relaySecret: "s".repeat(32) });

  let r = await request(app).get("/health");
  expect(r.body).toMatchObject({ ok: true, build: null, bootedAt: null }); // nothing published: no guess

  expect(build.publish({ dir: tmp(), force: true })).toBe("aaaaaaa");
  now = "bbbbbbb";
  expect(build.sha()).toBe("bbbbbbb"); // the checkout has moved under the process…
  r = await request(app).get("/health");
  expect(r.body.build).toBe("aaaaaaa"); // …and the process still says what it BOOTED on
  expect(typeof r.body.bootedAt).toBe("number");
  expect(typeof r.body.uptimeSec).toBe("number");
});

test("the boot prints the stamp before anything can fail on the way up", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "src", "index.js"), "utf8");
  const stampAt = src.indexOf('console.log(`[boot] build ${require("./lib/build").publish()}`)');
  expect(stampAt).toBeGreaterThan(-1);
  expect(stampAt).toBeLessThan(src.indexOf("await connect(config.mongoUri)"));
});
