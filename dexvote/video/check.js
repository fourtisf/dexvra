#!/usr/bin/env node
// Can this server render DexVote's per-token videos? Checks, in order:
// the Node version Playwright accepts, Playwright itself, its Chromium, and ffmpeg.
// Prints the exact fix for the first thing missing. Usage: npm --prefix dexvote/video run check
"use strict";
const { execFileSync } = require("child_process");
const path = require("path");
const fs = require("fs");

const ok = (m) => console.log(`✓ ${m}`);
const fail = (m, fix) => {
  console.log(`✗ ${m}`);
  if (fix) console.log(`  fix: ${fix}`);
  process.exitCode = 1;
};

async function main() {
  const here = __dirname;
  let core;
  try {
    core = JSON.parse(fs.readFileSync(path.join(here, "node_modules", "playwright-core", "package.json"), "utf8"));
  } catch {
    return fail("Playwright is not installed", `cd ${here} && npm ci`);
  }
  const need = Number(String((core.engines && core.engines.node) || "").replace(/[^0-9.]/g, "").split(".")[0]) || 0;
  const have = Number(process.versions.node.split(".")[0]);
  if (have < need) {
    return fail(
      `Playwright ${core.version} needs Node ${need}+, this server runs Node ${process.versions.node}`,
      `pin video/package.json to a Playwright release that accepts Node ${have} (1.61.x is the last for Node 18)`
    );
  }
  ok(`Node ${process.versions.node} · Playwright ${core.version}`);

  try {
    const { chromium } = require(path.join(here, "node_modules", "playwright"));
    const b = await chromium.launch();
    await b.close();
    ok("Chromium launches");
  } catch (e) {
    fail(`Chromium does not launch: ${String(e.message).split("\n")[0]}`, `cd ${here} && npx playwright install --with-deps chromium`);
  }

  try {
    const v = execFileSync("ffmpeg", ["-version"], { encoding: "utf8" }).split("\n")[0];
    ok(v);
  } catch {
    fail("ffmpeg is not installed", "apt-get install -y ffmpeg");
  }

  if (!process.exitCode) console.log("\nThe server can render per-token videos. Restart DexVote once: pm2 restart dexvote");
}

main().catch((e) => fail(String(e && e.message)));
