// The web app's boot stamp — what /api/version answers the deploy with.
//
// The deploy of 16ad246 ended red over a restart that had taken, because the
// only place the web app said which commit it was running sat behind a market
// read. These pin the three things that make the new answer both instant and
// honest: it is taken at boot, it is shared across bundles, and the route that
// serves it imports nothing that can wait.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { bootStamp, markBoot, _resetBoot } from "./bootStamp.ts";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const code = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const ROUTE = code(read("src/app/api/version/route.ts"));
const HOOK = code(read("src/instrumentation.ts"));

test("nothing recorded is null — never a guess", () => {
  _resetBoot();
  assert.equal(bootStamp(), null);
});

test("the boot is recorded with the commit and the time", () => {
  _resetBoot();
  markBoot("abc1234", 1_700_000_000_000);
  assert.deepEqual(bootStamp(), { build: "abc1234", at: 1_700_000_000_000 });
});

test("⚠️ the FIRST record wins — a process boots once", () => {
  // A second register() must not move the commit or the boot time of a process
  // that is still the same process.
  _resetBoot();
  markBoot("abc1234", 1000);
  markBoot("fffffff", 2000);
  assert.deepEqual(bootStamp(), { build: "abc1234", at: 1000 });
});

test("⚠️ one stamp for every bundle — the hook writes it, the route reads it", async () => {
  // Next builds the instrumentation hook and each route as separate bundles,
  // so a module-level variable is one copy per bundle and the route would read
  // a stamp nobody wrote. Two copies of the module, one process.
  _resetBoot();
  const hook = await import("./bootStamp.ts?bundle=hook");
  const route = await import("./bootStamp.ts?bundle=route");
  assert.notEqual(hook, route, "the two imports are one module — this test would prove nothing");
  hook.markBoot("abc1234", 5);
  assert.deepEqual(route.bootStamp(), { build: "abc1234", at: 5 });
});

test("⚠️ the route imports nothing that can wait", () => {
  // The whole point: "which commit are you?" must not queue behind the market.
  const imports = [...ROUTE.matchAll(/from\s+"([^"]+)"/g)].map((m) => m[1]).sort();
  assert.deepEqual(imports, ["@/lib/bootStamp", "next/server"]);
  assert.ok(!/await\s/.test(ROUTE), "the route awaits something");
});

test("⚠️ the route never answers with the commit inlined into its own file", () => {
  // A route is loaded from disk on first request. After `next build` an OLD
  // process would read the NEW commit out of this file, and the deploy would
  // print a green tick over a restart that did not take.
  assert.ok(!/NEXT_PUBLIC_BUILD/.test(ROUTE), "the route reads the build inlined at build time");
  assert.match(ROUTE, /build: boot\?\.build \?\? null/);
  assert.match(ROUTE, /force-dynamic/, "a prerendered answer is the build on DISK, not the process's");
});

test("the hook records the boot BEFORE anything that can fail", () => {
  const mark = HOOK.indexOf("markBoot(");
  assert.ok(mark > 0, "register() never records the boot");
  assert.ok(mark < HOOK.indexOf("gtBanner"), "a banner that throws would lose the stamp");
  assert.ok(HOOK.indexOf('NEXT_RUNTIME !== "nodejs"') < mark, "the edge runtime must not record a boot");
});

test("⚠️ the route is a file git will actually commit", () => {
  // Its first name was /api/build — and .gitignore carries `build/`, which
  // swallows ANY directory of that name. The route existed here, passed every
  // test and answered on the built site, and would never have reached the
  // server: the deploy would have fallen back to /api/tokens for ever, with
  // nothing anywhere saying the fix had not arrived. `git check-ignore` exits
  // 0 for an ignored path and 1 for one git will take.
  const file = "src/app/api/version/route.ts";
  assert.ok(read(file).length > 0);
  const r = spawnSync("git", ["check-ignore", "-q", file], { cwd: process.cwd() });
  assert.equal(r.status, 1, `${file} is ignored by git — it will not be deployed`);
});
