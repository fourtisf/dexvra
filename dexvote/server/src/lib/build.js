"use strict";
/**
 * Which commit is this DexVote process running?
 *
 * 2026-12-18: the code that announces system points was merged, the operator
 * ran `npm run deploy`, and nothing was announced. DexVote was still the build
 * of 10:18 UTC: the checkout had already moved, so the deploy had "nothing new
 * to pull", and DexVote was the one process it never asked what it was RUNNING
 * and never verified. It printed no stamp, so there was nothing to ask.
 *
 * So DexVote says its commit the way the bots do (bot/src/helpers/build.js,
 * tradebot/build.js): read from git at BOOT, printed as `[boot] build <sha>`,
 * and written to `<repo>/.run/build/<pid>.json` (shared/buildStamp.js), which
 * is what `npm run deploy` reads. `/health` serves the same boot stamp, so it
 * can be read from outside the box too.
 *
 * TAKEN AT BOOT, never on request: a stamp read from git when somebody asks
 * would answer with the NEW commit from an OLD process right after a pull,
 * which is a green tick over a restart that never happened.
 *
 * shared/buildStamp.js is the ONE file of the repo's shared/ this app requires.
 * scripts/deploy.sh counts it among DexVote's own files (DEXVOTE_PATHS), and
 * src/lib/deployScript.test.ts fails if this app requires another one.
 */
const { execFileSync } = require("node:child_process");

function git(args) {
  return execFileSync("git", args, {
    cwd: __dirname,
    encoding: "utf8",
    timeout: 3000,
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();
}

/** Short commit sha of the checkout this file lives in, or "unknown". */
function sha() {
  try {
    return git(["rev-parse", "--short", "HEAD"]) || "unknown";
  } catch (_) {
    return "unknown"; // not a git checkout (a tarball, a container copy)
  }
}

/** `tracked`: a file git knows was edited (the code is not what `main` says).
 *  `untracked`: a file git has never seen (usually debris beside the code). */
function status() {
  try {
    return {
      tracked: git(["status", "--porcelain", "--untracked-files=no"]).length > 0,
      untracked: git(["ls-files", "--others", "--exclude-standard"]).length > 0,
    };
  } catch (_) {
    return { tracked: false, untracked: false };
  }
}

/** The same spelling as the bots: `<sha>`, `+dirty`, `+untracked`. */
function stamp() {
  const s = status();
  return `${sha()}${s.tracked ? "+dirty" : ""}${s.untracked ? "+untracked" : ""}`;
}

let boot = null;

/**
 * Take the stamp ONCE, at boot: remember it for `/health` and write the pid's
 * stamp file for the deploy. Returns it so the boot line can print it.
 * Best-effort: a stamp can never cost a boot.
 * @param {object} [opts]  passed to shared/buildStamp.writeStamp (tests: dir, force)
 */
function publish(opts) {
  const s = stamp();
  boot = { build: s, at: Date.now() };
  try {
    require("../../../../shared/buildStamp").writeStamp(s, opts);
  } catch (e) {
    console.warn(`[boot] build stamp file not written (${e.message}): the deploy falls back to the log line`);
  }
  return s;
}

/** The stamp taken at boot, or null when this process never published one. */
const booted = () => (boot ? boot.build : null);
/** When it was taken (ms), or null. */
const bootedAt = () => (boot ? boot.at : null);

module.exports = { sha, status, stamp, publish, booted, bootedAt };
