/*
 * deployScript.test.ts — scripts/deploy.sh is DRIVEN, not read.
 *
 * `bash -n` proves syntax, and every defect this repo has had in a script was a
 * runtime shape: a probe that hung, a scan that reported a busy pair as dead, a
 * check that named the wrong layer. The deploy script decides which of four
 * processes to restart and then asserts what each one is running, so what has
 * to be measured is what it RUNS — not what it says.
 *
 * It is driven against a real temp git repo (the script does real fetch/merge)
 * with `npm`, `pm2` and `curl` stubbed on PATH. The pm2 stub models the one
 * thing the verification turns on: `pm2 logs --nostream` reads a FILE that
 * still holds every earlier boot, so a new line has to be waited for rather
 * than read off the end.
 */
import test from "node:test";
import assert from "node:assert";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const REPO = path.resolve(import.meta.dirname, "..", "..");
const SCRIPT = fs.readFileSync(path.join(REPO, "scripts", "deploy.sh"), "utf8");

type World = {
  dir: string; stub: string;
  /** Extra environment for the next run (an operator's shell, a hand-over). */
  env: Record<string, string>;
  run: (...args: string[]) => { out: string; code: number };
};

/** The first hex run on the reported page — a webpack chunk name, not a commit. */
const PAGE_CHUNK = "a37b60cbb7983921";

function sh(cwd: string, cmd: string) {
  return execFileSync("bash", ["-c", cmd], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

/** A repo with an origin, the real script, and stubbed npm/pm2/curl. */
function world(procs = ["dexvra-bot", "dexvra-adminbot", "dexvra-tradebot"]): World {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dep-"));
  const origin = path.join(root, "origin.git");
  const dir = path.join(root, "work");
  const stub = path.join(root, "stub");
  fs.mkdirSync(stub, { recursive: true });

  sh(root, `git init --bare -q "${origin}"`);
  fs.mkdirSync(dir, { recursive: true });
  sh(dir, `git init -q -b main && git config user.email t@t && git config user.name t`);
  fs.mkdirSync(path.join(dir, "scripts"), { recursive: true });
  fs.mkdirSync(path.join(dir, "bot"), { recursive: true });
  fs.mkdirSync(path.join(dir, "tradebot"), { recursive: true });
  fs.mkdirSync(path.join(dir, "shared"), { recursive: true });
  fs.writeFileSync(path.join(dir, "scripts", "deploy.sh"), SCRIPT);
  fs.writeFileSync(path.join(dir, "package.json"), "{}\n");
  fs.writeFileSync(path.join(dir, "package-lock.json"), "{}\n");
  fs.writeFileSync(path.join(dir, "bot", "ecosystem.config.js"), "module.exports={}\n");
  fs.writeFileSync(path.join(dir, "bot", "package-lock.json"), "{}\n");
  fs.writeFileSync(path.join(dir, "tradebot", "package-lock.json"), "{}\n");
  // DexVote's three packages, as in the real repo: a DexVote that is BEHIND is
  // rebuilt on a pull that brought none of them.
  for (const pkg of ["server", "web", "video"]) {
    fs.mkdirSync(path.join(dir, "dexvote", pkg), { recursive: true });
    fs.writeFileSync(path.join(dir, "dexvote", pkg, "package-lock.json"), "{}\n");
  }
  fs.writeFileSync(path.join(dir, "src.txt"), "web\n");
  // As the real .gitignore does — a stamp file must never make the tree dirty.
  fs.writeFileSync(path.join(dir, ".gitignore"), ".run/\n");
  sh(dir, `git add -A && git commit -qm base && git remote add origin "${origin}" && git push -q origin main`);

  // Each process's log starts with ONE old boot line, exactly as a box that has
  // been up for a while does — so a verification that reads the end of the file
  // without waiting reports the OLD sha as current.
  fs.writeFileSync(path.join(stub, "procs"), procs.join("\n") + "\n");
  fs.writeFileSync(path.join(stub, "newsha"), "0000000");
  for (const p of procs) fs.writeFileSync(path.join(stub, `log_${p}`), "[boot] build 0000000\n");
  procs.forEach((p, i) => fs.writeFileSync(path.join(stub, `pid_${p}`), String(1000 + i * 100)));
  fs.writeFileSync(path.join(stub, "calls"), "");

  fs.writeFileSync(path.join(stub, "pm2"), `#!/usr/bin/env bash
S="${stub}"
echo "pm2 $*" >> "$S/calls"
# A boot prints the log line and — when $S/stampfiles exists, i.e. the process
# runs code that has shared/buildStamp.js — writes .run/build/<pid>.json the
# way the real processes do. The pid changes on every restart, as pm2's does.
boot() {
  echo "[boot] build $(cat "$S/newsha")" >> "$S/log_$1"
  if [ -f "$S/stampfiles" ]; then
    mkdir -p "${dir}/.run/build"
    printf '{"sha":"%s","pid":%s,"at":%s}\n' "$(cat "$S/newsha")" "$(cat "$S/pid_$1")" "$(date +%s%3N)" > "${dir}/.run/build/$(cat "$S/pid_$1").json"
  fi
}
newpid() { echo $(( $(cat "$S/pid_$1" 2>/dev/null || echo 1000) + 1 )) > "$S/pid_$1"; }
case "$1" in
  describe) grep -qx "$2" "$S/procs" && exit 0 || exit 1 ;;
  logs)     cat "$S/log_$2" 2>/dev/null; exit 0 ;;
  pid)      cat "$S/pid_$2" 2>/dev/null || echo 0; exit 0 ;;
  restart)
    if [ "$2" = "ecosystem.config.js" ]; then newpid dexvra-bot; newpid dexvra-adminbot;
    elif [ "$2" != "dexvra" ]; then newpid "$2";
    else rm -f "$S/websha"; fi   # a restarted web app serves the new build
    # A real process takes a moment to boot and print. $S/bootdelay models that,
    # which is the only way a test can tell "read the end of the log" from
    # "wait for a line this restart produced".
    D="$(cat "$S/bootdelay" 2>/dev/null || echo 0)"
    if [ "$2" = "ecosystem.config.js" ]; then ( sleep "$D"; boot dexvra-bot; boot dexvra-adminbot ) &
    elif [ "$2" != "dexvra" ]; then ( sleep "$D"; boot "$2" ) & fi
    exit 0 ;;
esac
exit 0
`, { mode: 0o755 });

  fs.writeFileSync(path.join(stub, "npm"), `#!/usr/bin/env bash
echo "npm $* (cwd=\${PWD##*/})" >> "${stub}/calls"
exit 0
`, { mode: 0o755 });

  // curl is URL-AWARE, because the things the web app serves are different
  // facts: /api/version is the commit the process booted on and answers at once;
  // /api/tokens carries the same stamp behind the market read; the PAGE carries
  // none, and is full of chunk names that are hex and are not commits.
  //
  // $S/apicold models a process that has just restarted: its first N reads of
  // /api/tokens do not come back inside the caller's deadline (the cold board
  // wait), exactly as on the box. Exit 28 is curl's own code for a timeout.
  //
  // $S/nobuildroute models a web app on a build OLDER than /api/version: the
  // route is a 404, which \`curl -f\` reports as exit 22 with no body.
  fs.writeFileSync(path.join(stub, "curl"), `#!/usr/bin/env bash
S="${stub}"
url=""; quiet=0
for a in "$@"; do case "$a" in http*) url="$a" ;; -o) quiet=1 ;; esac; done
echo "curl $url" >> "$S/calls"
# \`-o /dev/null\` is the "does it answer at all" probe: no body reaches stdout.
if [ "$quiet" = "1" ]; then echo "                   HTTP 200"; exit 0; fi
case "$url" in
  */api/version)
    [ -f "$S/nobuildroute" ] && exit 22
    printf '{"ok":true,"build":"%s","bootedAt":%s}' "$(cat "$S/websha" 2>/dev/null || cat "$S/newsha")" "$(date +%s%3N)" ;;
  */api/tokens)
    n="$(cat "$S/apicold" 2>/dev/null || echo 0)"
    if [ "$n" -gt 0 ]; then echo $((n - 1)) > "$S/apicold"; exit 28; fi
    printf '{"build":"%s"}' "$(cat "$S/websha" 2>/dev/null || cat "$S/newsha")" ;;
  *)
    printf '<!doctype html><link rel="preload" href="/_next/static/chunks/webpack-${PAGE_CHUNK}.js"/><script src="/_next/static/chunks/fd9d1056-75eadcc199d52817.js"></script>' ;;
esac
exit 0
`, { mode: 0o755 });

  const env: Record<string, string> = {};
  const run = (...args: string[]) => {
    try {
      const out = execFileSync("bash", ["scripts/deploy.sh", ...args], {
        cwd: dir, encoding: "utf8",
        // The web-stamp wait is 60s on the box; a test that drives a web app
        // which NEVER serves its stamp must not sit through it.
        env: { DEPLOY_WEB_WAIT_S: "5", ...process.env, ...env, PATH: `${stub}:${process.env.PATH}` },
        stdio: ["ignore", "pipe", "pipe"],
        // A script that hands over to itself for ever must FAIL a test, not
        // hang the suite — no healthy run here takes a tenth of this.
        timeout: 120_000,
      });
      return { out, code: 0 };
    } catch (e: any) {
      return { out: String(e?.stdout ?? "") + String(e?.stderr ?? ""), code: e?.status ?? 1 };
    }
  };
  return { dir, stub, env, run };
}

/** Commit files upstream so the box has something to fast-forward to. */
function push(w: World, files: string[]) {
  for (const f of files) {
    const abs = path.join(w.dir, f);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.appendFileSync(abs, "x\n");
  }
  sh(w.dir, `git add -A && git commit -qm "change" && git push -q origin main`);
  const head = sh(w.dir, `git rev-parse --short HEAD`).trim();
  // Rewind so the script has a real pull to do, the way the box does.
  sh(w.dir, `git reset -q --hard HEAD~1`);
  fs.writeFileSync(path.join(w.stub, "newsha"), head);
  return head;
}

const calls = (w: World) => fs.readFileSync(path.join(w.stub, "calls"), "utf8");

/** The verification line for one process, with the colour codes stripped. */
function verdictLine(out: string, proc: string) {
  const plain = out.replace(/\x1b\[[0-9;]*m/g, "");
  return plain.split("\n").find((l) => l.startsWith(`· ${proc} `))?.trim() ?? "";
}

/** One process's line in the VERIFYING step. `verdictLine` finds the FIRST
 *  "· <proc> …" line, which for DexVote is the install step's
 *  "· dexvote (server + website)". */
function verifyLine(out: string, proc: string) {
  const plain = out.replace(/\x1b\[[0-9;]*m/g, "");
  const at = plain.indexOf("▸ Verifying");
  return at < 0 ? "" : (plain.slice(at).split("\n").find((l) => l.startsWith(`· ${proc} `)) ?? "").trim();
}

/** The web app's line in the VERIFYING step. `verdictLine` finds the first
 *  "· dexvra …" line, which for a restarted web app is the one the Restarting
 *  step prints ("· dexvra (web app)"). */
function webVerdict(out: string) {
  const plain = out.replace(/\x1b\[[0-9;]*m/g, "");
  const at = plain.indexOf("▸ Verifying");
  return at < 0 ? "" : (plain.slice(at).split("\n").find((l) => l.startsWith("· dexvra ")) ?? "").trim();
}

test("a tradebot-only change does not rebuild or restart the web app", () => {
  const w = world();
  push(w, ["tradebot/solana.js"]);
  const r = w.run();
  assert.equal(r.code, 0, r.out);
  const c = calls(w);
  assert.ok(!/npm run build/.test(c), "a bot-only deploy must not pay for a Next build:\n" + c);
  assert.ok(!/pm2 restart dexvra --update-env/.test(c), "the web app must not be restarted");
  assert.ok(/pm2 restart dexvra-tradebot/.test(c), "the tradebot must be restarted");
  assert.ok(!/pm2 restart ecosystem/.test(c), "the bot suite is untouched by a tradebot change");
});

test("…and the web app being on an older commit is then NOT a failure", () => {
  // It is CORRECT for a bot-only deploy, and calling it red would leave this
  // command permanently red on a healthy box — the chart:preview state.
  const w = world();
  const before = sh(w.dir, `git rev-parse --short HEAD`).trim();
  push(w, ["tradebot/solana.js"]);
  fs.writeFileSync(path.join(w.stub, "websha"), before);
  const r = w.run();
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /no web file changed since/);
});

test("⚠️ a web app behind on WEB files is now RESTARTED by the deploy, not only reported", () => {
  // The real shape: an EARLIER deploy pulled a web change and left the web app
  // un-restarted. This deploy's own pull is tradebot-only — and it used to say
  // "behind on WEB files; re-run with --all" and stop there, which made the
  // scope a thing an operator had to remember again.
  const w = world();
  const stale = sh(w.dir, `git rev-parse --short HEAD`).trim();           // A
  sh(w.dir, `echo a >> src.txt && git add -A && git commit -qm web`);     // B — already on the box
  sh(w.dir, `git push -q origin main`);
  sh(w.dir, `mkdir -p tradebot && echo x >> tradebot/x.js && git add -A && git commit -qm trade`);
  sh(w.dir, `git push -q origin main`);                                   // C — upstream only
  const head = sh(w.dir, `git rev-parse --short HEAD`).trim();
  sh(w.dir, `git reset -q --hard HEAD~1`);                                // the box sits at B
  fs.writeFileSync(path.join(w.stub, "newsha"), head);
  fs.writeFileSync(path.join(w.stub, "websha"), stale);                   // the web app never left A
  const r = w.run();
  assert.equal(r.code, 0, r.out);
  const c = calls(w);
  assert.ok(/npm run build/.test(c), "the stale web app must be rebuilt:\n" + c);
  assert.ok(/pm2 restart dexvra --update-env/.test(c), "…and restarted");
  assert.match(r.out, new RegExp(`dexvra was running ${stale}, and files of its own changed since`));
});

test("⚠️ THE REPORTED STATE: the checkout moved WITHOUT a deploy — the next deploy finishes the job", () => {
  // `ab8deda is checked out, but not everything is running it`: HEAD reached
  // the box by a `git pull` typed by hand (or a deploy that died after the
  // merge), so this run had nothing to pull — and restarted nothing.
  const w = world();
  const old = sh(w.dir, `git rev-parse --short HEAD`).trim();
  sh(w.dir, `echo x >> bot/x.js && echo a >> src.txt && git add -A && git commit -qm "bot+web" && git push -q origin main`);
  const head = sh(w.dir, `git rev-parse --short HEAD`).trim();             // the box is ALREADY here
  fs.writeFileSync(path.join(w.stub, "newsha"), head);
  fs.writeFileSync(path.join(w.stub, "websha"), old);
  for (const proc of ["dexvra-bot", "dexvra-adminbot", "dexvra-tradebot"]) {
    fs.writeFileSync(path.join(w.stub, `log_${proc}`), `[boot] build ${old}\n`);
  }
  const r = w.run();
  assert.equal(r.code, 0, r.out);
  const c = calls(w);
  assert.ok(/pm2 restart ecosystem/.test(c), "both bots were left on the old code:\n" + c);
  assert.ok(/pm2 restart dexvra --update-env/.test(c), "the web app was left on the old code");
  assert.ok(!/pm2 restart dexvra-tradebot/.test(c), "nothing of the tradebot's own changed — it is not restarted");
  assert.match(verdictLine(r.out, "dexvra-bot"), new RegExp(head));
  assert.match(verdictLine(r.out, "dexvra-tradebot"), /older, and nothing of its own changed/);
});

test("a ROOT-LEVEL markdown change rebuilds nothing — Next reads no CLAUDE.md", () => {
  const w = world();
  const before = sh(w.dir, `git rev-parse --short HEAD`).trim();
  push(w, ["CLAUDE.md"]);
  fs.writeFileSync(path.join(w.stub, "websha"), before);
  const r = w.run();
  assert.equal(r.code, 0, r.out);
  const c = calls(w);
  assert.ok(!/npm run build/.test(c), "a doc commit paid for a Next build:\n" + c);
  assert.ok(!/pm2 restart/.test(c));
  assert.match(r.out, /no web file changed since/, "…and the web app on the older commit is not 'behind'");
});

test("a dexvote/ change installs, builds and restarts DexVote alone — no Next build", () => {
  const w = world(["dexvra-bot", "dexvra-adminbot", "dexvra-tradebot", "dexvote"]);
  const before = sh(w.dir, `git rev-parse --short HEAD`).trim();
  push(w, ["dexvote/server/src/app.js", "dexvote/web/src/App.jsx", "dexvote/video/render.js"]);
  fs.writeFileSync(path.join(w.stub, "websha"), before);
  const r = w.run();
  assert.equal(r.code, 0, r.out);
  const c = calls(w);
  assert.match(c, /npm ci --omit=dev --no-audit --no-fund \(cwd=server\)/, "DexVote's server deps:\n" + c);
  // The video renderer: a deploy that never installed it left the Playwright
  // pin off the box, and every vote posted the generic clip.
  assert.match(c, /npm ci --no-audit --no-fund \(cwd=video\)/, "DexVote's video renderer deps:\n" + c);
  assert.match(c, /npm exec --no -- playwright install chromium \(cwd=video\)/, "…and its Chromium:\n" + c);
  assert.match(c, /npm run build \(cwd=web\)/, "DexVote's website is built");
  assert.ok(/pm2 restart dexvote --update-env/.test(c), "DexVote is restarted");
  assert.ok(!/npm run build \(cwd=work\)/.test(c), "a DexVote change must not pay for a Next build:\n" + c);
  assert.ok(!/pm2 restart dexvra --update-env/.test(c), "the web app is untouched");
  assert.ok(!/pm2 restart ecosystem/.test(c), "the bot suite is untouched");
  assert.match(r.out, /no web file changed since/, "…and the web app on the older commit is not 'behind'");
});

test("a dexvote/ change on a box that does not run DexVote restarts nothing, and says how to start it", () => {
  const w = world();
  const before = sh(w.dir, `git rev-parse --short HEAD`).trim();
  push(w, ["dexvote/server/src/app.js"]);
  fs.writeFileSync(path.join(w.stub, "websha"), before);
  const r = w.run();
  assert.equal(r.code, 0, r.out);
  const c = calls(w);
  assert.ok(!/pm2 restart/.test(c), c);
  assert.ok(!/cwd=server|cwd=web/.test(c), "nothing is installed for an app this box does not run");
  assert.match(r.out, /dexvote\s+not running under pm2/);
  assert.match(r.out, /pm2 start ecosystem\.config\.js && pm2 save/);
});

// ── DexVote is asked what it is RUNNING, and verified, like every other process ──
//
// 2026-12-18: the code that announces system points was on main, the operator
// ran `npm run deploy`, and DexVote stayed on the build of 10:18 UTC. The
// checkout had already moved, so there was nothing new to pull; step 2c asked
// the web app and the bots what they were running and never asked DexVote, and
// step 7 printed "every process is on the commit it should be" without having
// read it. These drive each of those states.
const WITH_DEXVOTE = ["dexvra-bot", "dexvra-adminbot", "dexvra-tradebot", "dexvote"];

/** A box whose checkout is ALREADY at a new commit that changed `files`, with
 *  every process but `stale` booted on it. Returns [old, head]. */
function movedWithout(w: World, files: string[], stale: string[]) {
  const old = sh(w.dir, `git rev-parse --short HEAD`).trim();
  for (const f of files) {
    const abs = path.join(w.dir, f);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.appendFileSync(abs, "x\n");
  }
  sh(w.dir, `git add -A && git commit -qm "moved" && git push -q origin main`);
  const head = sh(w.dir, `git rev-parse --short HEAD`).trim();
  fs.writeFileSync(path.join(w.stub, "newsha"), head);
  for (const proc of WITH_DEXVOTE) {
    fs.writeFileSync(path.join(w.stub, `log_${proc}`), `[boot] build ${stale.includes(proc) ? old : head}\n`);
  }
  return [old, head];
}

test("⚠️ THE REPORTED STATE: DexVote left on the old code by a checkout that moved — the next deploy rebuilds and restarts it", () => {
  const w = world(WITH_DEXVOTE);
  const [old, head] = movedWithout(w, ["dexvote/server/src/bot/poster.js"], ["dexvote"]);
  const r = w.run();
  assert.equal(r.code, 0, r.out);
  const c = calls(w);
  assert.match(r.out, /nothing new to pull/, "the state this is about: the pull brought nothing");
  assert.match(r.out, new RegExp(`dexvote was running ${old}, and files of its own changed since`), r.out);
  assert.match(c, /npm ci --omit=dev --no-audit --no-fund \(cwd=server\)/, "its whole deploy, not a bare restart:\n" + c);
  assert.match(c, /npm run build \(cwd=web\)/, "…the website is built too");
  assert.ok(/pm2 restart dexvote --update-env/.test(c), "DexVote was left on the old code:\n" + c);
  assert.ok(!/pm2 restart ecosystem/.test(c), "the bots are on HEAD — untouched");
  assert.ok(!/pm2 restart dexvra --update-env/.test(c), "the web app is on HEAD — untouched");
  assert.ok(!/npm run build \(cwd=work\)/.test(c), "no Next build for a DexVote that was behind");
  assert.match(verifyLine(r.out, "dexvote"), new RegExp(`^· dexvote +${head}$`), "…and it is verified on HEAD");
});

test("…and a DexVote on an older commit with nothing of its OWN changed since is left alone, and is not red", () => {
  const w = world(WITH_DEXVOTE);
  const [old] = movedWithout(w, ["bot/x.js"], ["dexvra-bot", "dexvra-adminbot", "dexvote"]);
  const r = w.run();
  assert.equal(r.code, 0, r.out);
  const c = calls(w);
  assert.ok(/pm2 restart ecosystem/.test(c), "the bots ARE behind on a bot file");
  assert.ok(!/pm2 restart dexvote/.test(c), "a bot file is not DexVote's:\n" + c);
  assert.ok(!/cwd=server|cwd=web/.test(c), "nothing is installed or built for it");
  assert.match(verifyLine(r.out, "dexvote"), new RegExp(`${old} \\(older, and nothing of its own changed since`));
});

test("the stamp writer in shared/ is DexVote's file too — and no other file of shared/ is", () => {
  // A pull that brings it…
  let w = world(WITH_DEXVOTE);
  push(w, ["shared/buildStamp.js"]);
  let r = w.run();
  assert.equal(r.code, 0, r.out);
  assert.ok(/pm2 restart dexvote --update-env/.test(calls(w)), "DexVote requires shared/buildStamp.js:\n" + calls(w));
  assert.ok(/pm2 restart ecosystem/.test(calls(w)), "…and it is still everybody else's");
  // …a checkout that moved over it…
  w = world(WITH_DEXVOTE);
  movedWithout(w, ["shared/buildStamp.js"], ["dexvote"]);
  r = w.run();
  assert.equal(r.code, 0, r.out);
  assert.ok(/pm2 restart dexvote --update-env/.test(calls(w)), "behind on the one shared file it requires:\n" + calls(w));
  // …and any OTHER shared file, which DexVote does not load.
  w = world(WITH_DEXVOTE);
  push(w, ["shared/launchpads/pads.js"]);
  r = w.run();
  assert.equal(r.code, 0, r.out);
  assert.ok(/pm2 restart ecosystem/.test(calls(w)));
  assert.ok(!/pm2 restart dexvote/.test(calls(w)), "a launchpad change must not rebuild DexVote:\n" + calls(w));
  assert.ok(!/cwd=server|cwd=web/.test(calls(w)));
});

test("⚠️ DexVote is VERIFIED: one this deploy restarted that never says its commit is red", () => {
  // Before, the deploy ended "every process is on the commit it should be"
  // without having read DexVote at all.
  const w = world(WITH_DEXVOTE);
  const before = sh(w.dir, `git rev-parse --short HEAD`).trim();
  push(w, ["dexvote/server/src/app.js"]);
  fs.writeFileSync(path.join(w.stub, "websha"), before);
  // The stub's DexVote is restarted and never boots.
  const pm2 = path.join(w.stub, "pm2");
  const body = fs.readFileSync(pm2, "utf8");
  const booting = `elif [ "$2" != "dexvra" ]; then ( sleep "$D"; boot "$2" ) & fi`;
  assert.ok(body.includes(booting), "the stub changed shape — this test would drive nothing");
  fs.writeFileSync(pm2, body.replace(booting, `elif [ "$2" != "dexvra" ] && [ "$2" != "dexvote" ]; then ( sleep "$D"; boot "$2" ) & fi`));
  fs.writeFileSync(path.join(w.stub, "log_dexvote"), "");
  const r = w.run();
  assert.equal(r.code, 1, r.out);
  assert.match(verifyLine(r.out, "dexvote"), /no build stamp — did it start\?/);
  assert.doesNotMatch(r.out, /every process is on the commit it should be/);
});

test("…and one that comes back on the WRONG commit is red", () => {
  const w = world(WITH_DEXVOTE);
  const before = sh(w.dir, `git rev-parse --short HEAD`).trim();
  push(w, ["dexvote/server/src/app.js"]);
  fs.writeFileSync(path.join(w.stub, "websha"), before);
  // Every process the stub boots prints newsha: make DexVote's the old commit.
  const pm2 = path.join(w.stub, "pm2");
  const body = fs.readFileSync(pm2, "utf8");
  const line = `echo "[boot] build $(cat "$S/newsha")" >> "$S/log_$1"`;
  assert.ok(body.includes(line), "the stub changed shape — this test would drive nothing");
  fs.writeFileSync(pm2, body.replace(line, `echo "[boot] build ${before}" >> "$S/log_$1"`));
  const r = w.run();
  assert.equal(r.code, 1, r.out);
  assert.match(verifyLine(r.out, "dexvote"), new RegExp(`${before} — the restart did not take`));
});

test("⚠️ …and a STALE DexVote boot line is never read as this boot", () => {
  // The log still holds the boot from BEFORE the restart, on this very commit
  // (a restart typed by hand after a pull). A DexVote that then fails to come
  // back must not pass on that old line.
  const w = world(WITH_DEXVOTE);
  const head = sh(w.dir, `git rev-parse --short HEAD`).trim();
  fs.writeFileSync(path.join(w.stub, "newsha"), head);
  for (const proc of WITH_DEXVOTE) fs.writeFileSync(path.join(w.stub, `log_${proc}`), `[boot] build ${head}\n`);
  const pm2 = path.join(w.stub, "pm2");
  const body = fs.readFileSync(pm2, "utf8");
  const booting = `elif [ "$2" != "dexvra" ]; then ( sleep "$D"; boot "$2" ) & fi`;
  assert.ok(body.includes(booting), "the stub changed shape — this test would drive nothing");
  fs.writeFileSync(pm2, body.replace(booting, `elif [ "$2" != "dexvra" ] && [ "$2" != "dexvote" ]; then ( sleep "$D"; boot "$2" ) & fi`));
  const r = w.run("--all");
  assert.equal(r.code, 1, r.out);
  assert.ok(/pm2 restart dexvote --update-env/.test(calls(w)), "--all restarts DexVote");
  assert.match(verifyLine(r.out, "dexvote"), /no build stamp — did it start\?/);
});

test("a restarted DexVote is read from its stamp FILE, and the green claim then covers it", () => {
  const w = world(WITH_DEXVOTE);
  const before = sh(w.dir, `git rev-parse --short HEAD`).trim();
  const head = push(w, ["dexvote/server/src/app.js"]);
  fs.writeFileSync(path.join(w.stub, "websha"), before);
  fs.writeFileSync(path.join(w.stub, "stampfiles"), "");
  fs.writeFileSync(path.join(w.stub, "bootdelay"), "2");
  // No boot LINE at all: only .run/build/<new pid>.json can answer.
  const pm2 = path.join(w.stub, "pm2");
  fs.writeFileSync(pm2, fs.readFileSync(pm2, "utf8").replace('echo "[boot] build $(cat "$S/newsha")" >> "$S/log_$1"', "true"));
  const r = w.run();
  assert.equal(r.code, 0, r.out);
  assert.match(verifyLine(r.out, "dexvote"), new RegExp(`^· dexvote +${head}$`));
  assert.match(r.out, /every process is on the commit it should be/);
});

test("an UNTOUCHED DexVote that has never said its commit is said, not failed", () => {
  // A DexVote still on code older than its boot stamp, on a deploy that does
  // not touch it: "we could not read it" is not "it is stale".
  const w = world(WITH_DEXVOTE);
  push(w, ["bot/x.js"]);
  fs.writeFileSync(path.join(w.stub, "log_dexvote"), "[dexvote] API + website on :8080\n");
  const r = w.run();
  assert.equal(r.code, 0, r.out);
  assert.ok(!/pm2 restart dexvote/.test(calls(w)));
  assert.match(verifyLine(r.out, "dexvote"), /stamp not readable — not restarted/);
});

test("a box that does not run DexVote is neither asked nor verified about it", () => {
  const w = world();
  push(w, ["bot/x.js"]);
  const r = w.run();
  assert.equal(r.code, 0, r.out);
  assert.equal(verifyLine(r.out, "dexvote"), "");
  assert.ok(!/pm2 (logs|pid|restart) dexvote/.test(calls(w)), calls(w));
});

test("DexVote publishes its boot stamp, and requires nothing of shared/ but the stamp writer", () => {
  // The two facts DEXVOTE_PATHS and step 2c rest on, read off the real app.
  const server = path.join(REPO, "dexvote", "server", "src");
  assert.match(fs.readFileSync(path.join(server, "index.js"), "utf8"),
    /\[boot\] build \$\{require\("\.\/lib\/build"\)\.publish\(\)\}/, "DexVote's boot does not print and write its stamp");
  const required: string[] = [];
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) walk(f);
      else if (/\.js$/.test(e.name)) {
        for (const m of fs.readFileSync(f, "utf8").matchAll(/require\(\s*["'`]([^"'`]*\/shared\/[^"'`]+)["'`]\s*\)/g)) required.push(m[1]);
      }
    }
  };
  walk(server);
  assert.ok(required.length > 0, "the scan found no require of shared/ at all — it would pass on anything");
  for (const r of required) assert.match(r, /\/shared\/buildStamp$/, `DexVote requires ${r}: add it to DEXVOTE_PATHS in scripts/deploy.sh`);
  assert.match(SCRIPT, /^DEXVOTE_PATHS='\^dexvote\/\|\^shared\/buildStamp\\\.js\$'$/m);
});

test("a web-only change does not restart the bots", () => {
  const w = world();
  push(w, ["src.txt"]);
  const r = w.run();
  assert.equal(r.code, 0, r.out);
  const c = calls(w);
  assert.ok(/npm run build/.test(c));
  assert.ok(/pm2 restart dexvra --update-env/.test(c));
  assert.ok(!/pm2 restart ecosystem/.test(c), "the bot suite is untouched by a web change");
  assert.ok(!/pm2 restart dexvra-tradebot/.test(c));
});

test("⚠️ shared/ restarts everything — it is required by all three packages", () => {
  const w = world();
  push(w, ["shared/launchpads.js"]);
  const r = w.run();
  assert.equal(r.code, 0, r.out);
  const c = calls(w);
  assert.ok(/npm run build/.test(c), "shared/ reaches the web app");
  assert.ok(/pm2 restart ecosystem/.test(c), "shared/ reaches the bot suite");
  assert.ok(/pm2 restart dexvra-tradebot/.test(c), "shared/ reaches the tradebot");
});

test("the bot suite is restarted through the ECOSYSTEM FILE, never by name", () => {
  // Restarting dexvra-bot by name leaves dexvra-adminbot on the old code, which
  // fails silently and reads as a missing feature rather than a stale process.
  const w = world();
  push(w, ["bot/src/x.js"]);
  const r = w.run();
  assert.equal(r.code, 0, r.out);
  const c = calls(w);
  assert.ok(/pm2 restart ecosystem\.config\.js/.test(c));
  assert.ok(!/pm2 restart dexvra-bot\b/.test(c), "never by name — the sibling would be left behind");
  assert.ok(!/pm2 restart dexvra-adminbot\b/.test(c));
});

test("⚠️ a bot that comes back on the WRONG sha fails the deploy", () => {
  const w = world();
  push(w, ["bot/src/x.js"]);
  fs.writeFileSync(path.join(w.stub, "newsha"), "deadbee");   // not what was checked out
  const r = w.run();
  assert.equal(r.code, 1, "the whole point of step 5 is that this is caught");
  assert.match(r.out, /the restart did not take/);
  assert.match(r.out, /not everything is running it/);
});

test("⚠️ and a STALE log line is never read as this boot", () => {
  // pm2 logs --nostream reads the file, which still holds every earlier boot.
  // Reading the end of it without waiting reports a three-day-old stamp as
  // current — the reassuring reading this verification exists to refuse. The
  // stub delays the new line so the two behaviours are distinguishable at all.
  const w = world();
  fs.writeFileSync(path.join(w.stub, "bootdelay"), "3");
  const head = push(w, ["bot/src/x.js"]);
  const r = w.run();
  assert.equal(r.code, 0, r.out);
  const log = fs.readFileSync(path.join(w.stub, "log_dexvra-bot"), "utf8");
  assert.match(log, /^\[boot\] build 0000000/, "the old line is still first in the file");
  assert.ok(
    verdictLine(r.out, "dexvra-bot").includes(head),
    `it must wait for THIS boot, not read the old line: ${verdictLine(r.out, "dexvra-bot")}`,
  );
});

test("⚠️ an untouched bot on a real older commit is fine, not red", () => {
  // The permanently-red rule, on the branch the web app already had a test for.
  // A bot sitting on a commit whose bot/ and shared/ files match HEAD's is
  // CORRECT after a web-only deploy, and calling it stale teaches the reader to
  // ignore the red.
  const w = world();
  const old = sh(w.dir, `git rev-parse --short HEAD`).trim();
  for (const proc of ["dexvra-bot", "dexvra-adminbot", "dexvra-tradebot"]) {
    fs.writeFileSync(path.join(w.stub, `log_${proc}`), `[boot] build ${old}\n`);
  }
  push(w, ["src.txt"]);                       // web only
  const r = w.run();
  assert.equal(r.code, 0, r.out);
  assert.match(verdictLine(r.out, "dexvra-bot"), /older, and nothing of its own changed/);
});

test("⚠️ a +dirty stamp is a failure — that checkout is not what main says", () => {
  const w = world();
  const head = push(w, ["src.txt"]);          // web only: the bots are not restarted
  fs.writeFileSync(path.join(w.stub, "log_dexvra-bot"), `[boot] build ${head}+dirty\n`);
  const r = w.run();
  assert.equal(r.code, 1, "somebody edited files on the box — say so");
  assert.match(verdictLine(r.out, "dexvra-bot"), /uncommitted changes/);
});

test("⚠️ a process this deploy RESTARTED that prints no boot stamp is a failure", () => {
  // "did it start?" — a process pm2 lists but that never booted answers every
  // `pm2 describe` perfectly well. The stub's adminbot never boots.
  const w = world();
  push(w, ["bot/x.js"]);
  const pm2 = path.join(w.stub, "pm2");
  fs.writeFileSync(pm2, fs.readFileSync(pm2, "utf8").replace("boot dexvra-adminbot", "true"));
  fs.writeFileSync(path.join(w.stub, "log_dexvra-adminbot"), "");
  const r = w.run();
  assert.equal(r.code, 1);
  assert.match(verdictLine(r.out, "dexvra-adminbot"), /no build stamp/);
});

test("⚠️ THE REPORTED STATE: an UNTOUCHED process whose boot line scrolled away is said, not failed", () => {
  // `da073b4`: a bot+web deploy, the tradebot correctly not restarted, and its
  // `[boot] build` line long gone from a log the snipe loop fills several lines
  // a second. The deploy ended red — "did it start?" — over a healthy process.
  const w = world();
  push(w, ["bot/x.js", "src.txt"]);
  fs.writeFileSync(path.join(w.stub, "log_dexvra-tradebot"), "[snipe] tick\n".repeat(50));
  const r = w.run();
  assert.equal(r.code, 0, r.out);
  assert.match(verdictLine(r.out, "dexvra-tradebot"), /stamp not readable — not restarted/);
});

test("⚠️ the STAMP FILE answers where the log line cannot", () => {
  // The process that wrote .run/build/<pid>.json is the one pm2 says is running
  // — so the file is read however much has been logged since.
  const w = world();
  const old = sh(w.dir, `git rev-parse --short HEAD`).trim();
  push(w, ["bot/x.js"]);
  fs.mkdirSync(path.join(w.dir, ".run", "build"), { recursive: true });
  const pid = fs.readFileSync(path.join(w.stub, "pid_dexvra-tradebot"), "utf8").trim();
  fs.writeFileSync(path.join(w.dir, ".run", "build", `${pid}.json`), JSON.stringify({ sha: old, pid: Number(pid), at: 1 }));
  fs.writeFileSync(path.join(w.stub, "log_dexvra-tradebot"), "[snipe] tick\n".repeat(50));
  const r = w.run();
  assert.equal(r.code, 0, r.out);
  assert.match(verdictLine(r.out, "dexvra-tradebot"), new RegExp(`${old} \\(older, and nothing of its own changed since`));
});

test("⚠️ a restarted process is read from ITS OWN new stamp file — never the old pid's", () => {
  const w = world();
  push(w, ["bot/x.js"]);
  fs.writeFileSync(path.join(w.stub, "stampfiles"), "");
  fs.writeFileSync(path.join(w.stub, "bootdelay"), "2");
  // The OLD process's file, still on disk with a stale sha.
  fs.mkdirSync(path.join(w.dir, ".run", "build"), { recursive: true });
  const oldPid = fs.readFileSync(path.join(w.stub, "pid_dexvra-bot"), "utf8").trim();
  fs.writeFileSync(path.join(w.dir, ".run", "build", `${oldPid}.json`), JSON.stringify({ sha: "deadbee", pid: Number(oldPid), at: 1 }));
  // …and a log whose boot line never comes, so only the NEW file can pass it.
  const pm2 = path.join(w.stub, "pm2");
  fs.writeFileSync(pm2, fs.readFileSync(pm2, "utf8").replace('echo "[boot] build $(cat "$S/newsha")" >> "$S/log_$1"', "true"));
  const r = w.run();
  assert.equal(r.code, 0, r.out);
  assert.match(verdictLine(r.out, "dexvra-bot"), new RegExp(fs.readFileSync(path.join(w.stub, "newsha"), "utf8").trim()));
});

test("…and a stamp file OLDER than the restart is not this boot's", () => {
  // pm2 answering the old pid for a moment must not make a stale file pass.
  const w = world();
  push(w, ["bot/x.js"]);
  const pm2 = path.join(w.stub, "pm2");
  // Restart without a new pid, and without booting — only the stale file exists.
  fs.writeFileSync(pm2, fs.readFileSync(pm2, "utf8")
    .replace("newpid dexvra-bot; newpid dexvra-adminbot;", "true;")
    .replace("boot dexvra-bot; boot dexvra-adminbot", "true"));
  const head = fs.readFileSync(path.join(w.stub, "newsha"), "utf8").trim();
  fs.mkdirSync(path.join(w.dir, ".run", "build"), { recursive: true });
  const pid = fs.readFileSync(path.join(w.stub, "pid_dexvra-bot"), "utf8").trim();
  fs.writeFileSync(path.join(w.dir, ".run", "build", `${pid}.json`), JSON.stringify({ sha: head, pid: Number(pid), at: 1 }));
  const r = w.run();
  assert.equal(r.code, 1, r.out);
  assert.doesNotMatch(verdictLine(r.out, "dexvra-bot"), new RegExp(`^· dexvra-bot +${head}$`));
});

test("nothing new to pull restarts nothing, and still verifies", () => {
  const w = world();
  fs.writeFileSync(path.join(w.stub, "newsha"), sh(w.dir, `git rev-parse --short HEAD`).trim());
  const r = w.run();
  assert.equal(r.code, 0, r.out);
  const c = calls(w);
  assert.ok(!/npm run build/.test(c), "a second run is a report, not another rebuild");
  assert.ok(!/pm2 restart/.test(c), "nothing is restarted");
  assert.match(r.out, /nothing new to pull/);
  assert.match(r.out, /every process is on/, "it still says what is running");
});

test("--all forces everything even with nothing to pull", () => {
  const w = world();
  fs.writeFileSync(path.join(w.stub, "newsha"), sh(w.dir, `git rev-parse --short HEAD`).trim());
  const r = w.run("--all");
  assert.equal(r.code, 0, r.out);
  const c = calls(w);
  assert.ok(/npm run build/.test(c));
  assert.ok(/pm2 restart ecosystem/.test(c));
  assert.ok(/pm2 restart dexvra-tradebot/.test(c));
});

test("--with-bots still works — it is in CLAUDE.md and in muscle memory", () => {
  const w = world();
  push(w, ["src.txt"]);
  const r = w.run("--with-bots");
  assert.equal(r.code, 0, r.out);
  assert.ok(/pm2 restart ecosystem/.test(calls(w)));
});

test("a process this box does not run is skipped, not failed", () => {
  const w = world(["dexvra-bot", "dexvra-adminbot"]);   // no tradebot here
  push(w, ["shared/x.js"]);
  const r = w.run();
  assert.equal(r.code, 0, r.out);
  assert.ok(!/dexvra-tradebot/.test(r.out.replace(/pm2 describe.*/g, "")));
});

test("it refuses to deploy over uncommitted work", () => {
  const w = world();
  fs.writeFileSync(path.join(w.dir, "src.txt"), "edited on the box\n");
  const r = w.run();
  assert.equal(r.code, 1);
  assert.match(r.out, /working tree has changes/);
});

test("npm ci is not run for a package this deploy does not touch", () => {
  // `npm ci` DELETES node_modules and reinstalls — minutes spent to arrive at
  // the bytes already on disk.
  const w = world();
  push(w, ["tradebot/x.js"]);
  w.run();
  const c = calls(w);
  assert.ok(/npm ci .*cwd=tradebot/.test(c), "the package that changed is installed:\n" + c);
  assert.ok(!/npm ci .*cwd=bot\)/.test(c), "the one that did not is skipped");
});

// ── the web app's stamp ─────────────────────────────────────────────────────
//
// The deploy of 16ad246 ended
//
//     · dexvra   a37b60cbb7983921 — the restart did not take
//     ✗ 16ad246 is checked out, but not everything is running it.
//
// over a web app that had restarted onto 16ad246. /api/tokens had not answered
// inside the 8 seconds it was given (a restarted process waits that long for
// its cold board), so the step fell back to the PAGE and took the first run of
// hex it found — a webpack chunk name.

test("⚠️ THE REPORTED STATE: a web app still cold after its restart is WAITED for, not read off the page", () => {
  const w = world();
  const head = push(w, ["src.txt"]);
  // A build older than /api/version, so the stamp can only come from /api/tokens
  // — and its first two reads do not come back in time.
  fs.writeFileSync(path.join(w.stub, "nobuildroute"), "");
  fs.writeFileSync(path.join(w.stub, "apicold"), "2");
  const r = w.run();
  assert.equal(r.code, 0, r.out);
  const line = webVerdict(r.out);
  assert.ok(line.includes(head), `the web app's own stamp was not read: "${line}"`);
  assert.ok(!/did not take/.test(r.out), "a restart that took was reported as one that did not:\n" + r.out);
  assert.ok(!r.out.includes(PAGE_CHUNK), "a chunk name off the page was read as a commit:\n" + r.out);
});

test("⚠️ a web app that never serves its stamp is UNREADABLE — never a hex run off the page", () => {
  // "We could not read it" and "it is running something else" are different
  // facts. The page has no stamp to give, so it is never asked for one.
  const w = world();
  push(w, ["src.txt"]);
  fs.writeFileSync(path.join(w.stub, "nobuildroute"), "");
  fs.writeFileSync(path.join(w.stub, "apicold"), "999");
  const r = w.run();
  assert.match(r.out, /stamp unreadable/);
  assert.ok(!r.out.includes(PAGE_CHUNK), "a chunk name off the page was read as a commit:\n" + r.out);
  assert.ok(!/did not take|behind on WEB files/.test(r.out), "an unreadable stamp was judged as a stale one:\n" + r.out);
  // …and it is not a failure either: the app answers, and nothing says it is stale.
  assert.equal(r.code, 0, r.out);
  // ⚠️ But "every process is on its commit" is a CLAIM, and it is not made here.
  assert.ok(!/every process is on the commit it should be/.test(r.out), "a green tick over a stamp nobody read:\n" + r.out);
  assert.match(r.out, /did not report its build yet/);
  assert.match(r.out, /npm run deploy again/, "the way to settle it is not named");
});

test("a web app that really IS on another commit after its restart is still red", () => {
  // The fix must not turn the check off: a stamp that was READ and is wrong is
  // exactly what this step exists to catch.
  const w = world();
  push(w, ["src.txt"]);
  const pm2 = path.join(w.stub, "pm2");
  // The restart leaves the old build serving.
  fs.writeFileSync(pm2, fs.readFileSync(pm2, "utf8").replace('else rm -f "$S/websha"; fi', "fi"));
  fs.writeFileSync(path.join(w.stub, "websha"), "0000000");
  const r = w.run();
  assert.notEqual(r.code, 0, r.out);
  assert.match(webVerdict(r.out), /0000000 — the restart did not take/);
});

test("⚠️ the stamp read is given LONGER than the cold board wait it races", () => {
  // A restarted process answers /api/tokens only after waiting up to
  // COLD_WAIT_MS for its board. A read that allows no more than that loses the
  // race on every cold start — which is what sent this step to the page.
  const idx = fs.readFileSync(path.join(REPO, "src", "lib", "providers", "index.ts"), "utf8");
  const cold = Number(String(/const COLD_WAIT_MS = ([\d_]+);/.exec(idx)?.[1] ?? "").replace(/_/g, ""));
  assert.ok(cold > 0, "COLD_WAIT_MS was not found — this guard is measuring nothing");
  const max = Number(/^WEB_STAMP_MAX_S=(\d+)$/m.exec(SCRIPT)?.[1] ?? 0);
  assert.ok(max > 0, "WEB_STAMP_MAX_S was not found in the deploy script");
  assert.ok(max * 1000 >= cold + 5000, `the stamp read allows ${max}s against a ${cold}ms cold wait`);
  // …and it is the allowance the read actually uses.
  const code = SCRIPT.replace(/^\s*#.*$/gm, "");
  assert.match(code, /curl -fsS --max-time "\$WEB_STAMP_MAX_S" http:\/\/127\.0\.0\.1:3005\/api\/tokens/);
  // No hex is ever taken from the PAGE: the only read of `/` discards its body.
  for (const m of code.matchAll(/curl[^\n|]*http:\/\/127\.0\.0\.1:3005\/(?!api\/)[^\n]*/g)) {
    assert.ok(/-o \/dev\/null/.test(m[0]), `the page is read for content: ${m[0].trim()}`);
  }
});

// ── /api/version: the stamp no longer waits on the market ─────────────────────
//
// Giving /api/tokens twenty seconds out-waits the cold board; it does not stop
// the deploy's one question — "which commit are you?" — from being queued
// behind a market read. /api/version answers from the stamp taken at boot.

test("⚠️ the web app's commit is read from /api/version — a cold board no longer matters", () => {
  const w = world();
  const head = push(w, ["src.txt"]);
  // /api/tokens NEVER comes back in time. Before /api/version that was an
  // unreadable stamp and a second run; now it is not even asked.
  fs.writeFileSync(path.join(w.stub, "apicold"), "999");
  const r = w.run();
  assert.equal(r.code, 0, r.out);
  assert.ok(webVerdict(r.out).includes(head), `the boot stamp was not read: "${webVerdict(r.out)}"`);
  assert.match(r.out, /every process is on the commit it should be/);
  assert.ok(!/api\/tokens/.test(calls(w)), "the market route was asked although /api/version had answered:\n" + calls(w));
});

test("…and it is asked BEFORE /api/tokens, by the one reader both steps use", () => {
  const code = SCRIPT.replace(/^\s*#.*$/gm, "");
  const build = code.indexOf("http://127.0.0.1:3005/api/version");
  const tokens = code.indexOf("http://127.0.0.1:3005/api/tokens");
  assert.ok(build > 0 && tokens > build, "the instant stamp must be the first thing asked");
  // ONE reader: a second curl of either route is a second idea of the stamp.
  assert.equal((code.match(/3005\/api\/version/g) ?? []).length, 1);
  assert.equal((code.match(/3005\/api\/tokens/g) ?? []).length, 1);
  assert.ok((code.match(/\$\(web_stamp\)/g) ?? []).length >= 2, "step 2c and step 7 must both read through web_stamp");
});

test("a web app on a build older than /api/version is still read — from /api/tokens", () => {
  const w = world();
  const head = push(w, ["src.txt"]);
  fs.writeFileSync(path.join(w.stub, "nobuildroute"), "");
  const r = w.run();
  assert.equal(r.code, 0, r.out);
  assert.ok(webVerdict(r.out).includes(head), webVerdict(r.out));
  assert.match(calls(w), /api\/tokens/, "the fallback was never asked");
});

// ── the script hands over to the copy its own pull brought ──────────────────
//
// 2e83241 fixed the false "the restart did not take" — and the deploy that
// PULLED 2e83241 was still verified by the old copy, because bash keeps
// executing the file it opened. The operator had to be told to `git pull`
// first, by hand.

/** Put `boxScript` on the box and `newScript` (+ files) one commit upstream. */
function scriptUpdate(w: World, boxScript: string, newScript: string, files: string[] = []) {
  const file = path.join(w.dir, "scripts", "deploy.sh");
  fs.writeFileSync(file, boxScript);
  sh(w.dir, `git add -A && git commit -qm "the copy the box runs" && git push -q origin main`);
  const box = sh(w.dir, `git rev-parse --short HEAD`).trim();
  fs.writeFileSync(file, newScript);
  for (const f of files) {
    const abs = path.join(w.dir, f);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.appendFileSync(abs, "x\n");
  }
  sh(w.dir, `git add -A && git commit -qm "a fix to the deploy script" && git push -q origin main`);
  const head = sh(w.dir, `git rev-parse --short HEAD`).trim();
  sh(w.dir, `git reset -q --hard HEAD~1`);
  fs.writeFileSync(path.join(w.stub, "newsha"), head);
  // The bots' logs keep the harness default — a stamp that names no commit —
  // ON PURPOSE. Step 2c cannot decide anything from it, so the only thing that
  // can give the copy taking over its scope is the starting commit it is
  // handed. With readable stamps, 2c would restart what is behind by itself
  // and these tests could not tell a hand-over that carries the scope from one
  // that drops it.
  return { box, head };
}

/** A copy whose VERIFY step is the broken one: it must never get that far. */
const OLD_COPY = SCRIPT.replace('step "Verifying"', 'die "the OLD copy of deploy.sh verified this deploy"');

test("⚠️ THE REPORTED STATE: a fix to deploy.sh is used by the deploy that carries it", () => {
  assert.notEqual(OLD_COPY, SCRIPT, "the fixture did not change the script — this test would prove nothing");
  const w = world();
  const { box, head } = scriptUpdate(w, OLD_COPY, SCRIPT, ["tradebot/x.js"]);
  const r = w.run();
  assert.ok(!/OLD copy of deploy\.sh verified/.test(r.out), "the deploy was verified by the copy it had just replaced:\n" + r.out);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /run by the new copy/);
  assert.match(r.out, new RegExp(`continuing the deploy that started at ${box}`));
  assert.match(r.out, /every process is on the commit it should be/);
  assert.ok(webVerdict(r.out).includes(head), webVerdict(r.out));
});

test("⚠️ …and the copy that takes over still deploys the WHOLE pull", () => {
  // The new copy starts at the top and finds nothing left to pull. Without the
  // starting commit handed over, its scope would be "nothing changed" — and
  // the tradebot file this pull brought would never be restarted onto.
  const w = world();
  scriptUpdate(w, OLD_COPY, SCRIPT, ["tradebot/x.js"]);
  const r = w.run();
  assert.equal(r.code, 0, r.out);
  const c = calls(w);
  assert.ok(/pm2 restart dexvra-tradebot/.test(c), "the pull's tradebot change was dropped by the hand-over:\n" + c);
  assert.ok(/npm ci .*cwd=tradebot/.test(c), "…and its dependencies were not installed");
  assert.ok(!/nothing new to pull/.test(r.out), r.out);
});

test("the hand-over happens ONCE, and options survive it", () => {
  const w = world();
  scriptUpdate(w, OLD_COPY, SCRIPT);
  const r = w.run("--with-bots");
  assert.equal(r.code, 0, r.out);
  const starts = (r.out.match(/▸ Checking the working tree/g) ?? []).length;
  assert.equal(starts, 2, `the old copy and the new one each start once — saw ${starts}`);
  assert.ok(/pm2 restart ecosystem/.test(calls(w)), "--with-bots was lost across the hand-over");
});

test("a pull that does not touch deploy.sh does not hand over", () => {
  const w = world();
  push(w, ["src.txt"]);
  const r = w.run();
  assert.equal(r.code, 0, r.out);
  assert.ok(!/run by the new copy/.test(r.out));
  assert.equal((r.out.match(/▸ Checking the working tree/g) ?? []).length, 1);
});

test("a starting commit that is not this checkout's history is ignored", () => {
  // DEXVRA_DEPLOY_FROM is how one copy tells the next where the deploy began.
  // Left behind in an operator's shell, or naming a commit this checkout does
  // not have, it must change nothing.
  const w = world();
  fs.writeFileSync(path.join(w.stub, "newsha"), sh(w.dir, `git rev-parse --short HEAD`).trim());
  w.env.DEXVRA_DEPLOY_FROM = "deadbeefdeadbeef";
  const r = w.run();
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /nothing new to pull/);
  assert.ok(!/pm2 restart/.test(calls(w)));
});

test("⚠️ …and one that is AHEAD of the checkout cannot swallow the pull", () => {
  // A real commit, but not an ancestor: the upstream head this very run is
  // about to pull. Believed, the deploy would start and end on the same commit
  // — "nothing new to pull" — and restart nothing over a real change.
  const w = world();
  const head = push(w, ["tradebot/x.js"]);
  w.env.DEXVRA_DEPLOY_FROM = head;
  const r = w.run();
  assert.equal(r.code, 0, r.out);
  assert.ok(/pm2 restart dexvra-tradebot/.test(calls(w)), "the pull was swallowed by a starting commit from the future:\n" + r.out);
  assert.ok(!/nothing new to pull/.test(r.out));
});

// ⚠️ EVERY PACKAGE THE SERVER RUNS MUST BE INSTALLED BY THE DEPLOY.
// dexvote/video (the DexVote video renderer) had its own package.json and
// lockfile, and deploy.sh never ran `npm ci` there. Its Playwright pin
// therefore never reached the box, every render failed, and votes posted the
// generic clip for days, with nothing but a pm2 log line to say so. A new
// package directory now fails this test until the deploy installs it, or it
// is listed below with the reason it needs nothing.
const NEEDS_NO_INSTALL: Record<string, string> = {
  dexvote: "scripts only (install:all, build, start, test); no dependencies of its own",
};
test("every package.json in the repo is installed by deploy.sh (or exempt with a reason)", () => {
  const sh = fs.readFileSync(path.join(REPO, "scripts", "deploy.sh"), "utf8");
  const dirs = execFileSync("git", ["ls-files", "*package.json"], { cwd: REPO, encoding: "utf8" })
    .split("\n")
    .filter((f) => f && !f.includes("node_modules/") && !f.startsWith(".next/"))
    .map((f) => path.posix.dirname(f));
  assert.ok(dirs.includes("dexvote/video"), "the scan sees dexvote/video (vacuity check)");
  const missing = dirs.filter((d) => {
    if (NEEDS_NO_INSTALL[d]) {
      const pkg = JSON.parse(fs.readFileSync(path.join(REPO, d, "package.json"), "utf8"));
      assert.ok(!pkg.dependencies || !Object.keys(pkg.dependencies).length, `${d} is exempt but has dependencies`);
      return false;
    }
    if (d === ".") return !/^\s*npm ci --no-audit --no-fund\s*$/m.test(sh);
    const esc = d.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
    return !new RegExp(`cd ${esc} && npm ci`).test(sh);
  });
  assert.deepEqual(missing, [], "these packages are never installed by npm run deploy");
});
