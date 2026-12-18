#!/usr/bin/env node
"use strict";
/**
 * Does every vote show the token's OWN DexVote video? Reads the same database
 * and video folder as the running server and prints, per active token, whether
 * its vote video is rendered, plus whether this box can render at all.
 *
 * Exits 1 when the renderer is down or some token has no video yet, so a green
 * run means every vote post uses the token's own intro.
 */
const fs = require("fs");
const config = require("../src/config");
const { connect } = require("../src/db");
const { Token } = require("../src/models");
const { createActivationVideo, VOTE: VOTE_CLIP } = require("../src/bot/activationVideo");

const line = (ok, text) => console.log(`${ok ? "✓" : "✗"} ${text}`);

(async () => {
  console.log("DexVote vote videos\n");
  const quiet = { log() {}, warn() {} };
  const video = createActivationVideo({ renderEnabled: true, log: quiet });
  const check = await video.probe();
  const canRender = Boolean(check && check.ok);
  line(canRender, canRender ? "this server can render videos" : "this server cannot render videos: run npm --prefix dexvote/video run check");
  line(fs.existsSync(VOTE_CLIP), `generic vote clip ${fs.existsSync(VOTE_CLIP) ? "present" : "MISSING"} (server/assets/vote.mp4)`);

  await connect(config.mongoUri);
  const tokens = await Token.find({ active: true }, { tokenKey: 1, symbol: 1, name: 1, logoUrl: 1, periodVotes: 1 })
    .sort({ periodVotes: -1 })
    .lean();
  const seen = new Set();
  const missing = [];
  let own = 0;
  for (const t of tokens) {
    if (seen.has(t.tokenKey)) continue;
    seen.add(t.tokenKey);
    if (video.voteReady(t)) own += 1;
    else missing.push(t);
  }
  line(missing.length === 0, `${own} of ${seen.size} active token(s) have their own vote video`);
  for (const t of missing.slice(0, 20)) console.log(`    · $${String(t.symbol || "").replace(/^\$+/, "")} — not rendered yet${t.logoUrl ? "" : " (no logo: gets a monogram)"}`);
  if (missing.length > 20) console.log(`    · …and ${missing.length - 20} more`);
  if (missing.length && canRender) {
    console.log("\n  The running server renders them by itself, a few every 5 minutes (busiest first).");
    console.log("  If this list does not shrink, read why: pm2 logs dexvote --lines 300 --nostream | grep -F '[video]'");
  }
  process.exit(canRender && !missing.length ? 0 : 1);
})().catch((e) => {
  console.error(`✗ ${e.message}`);
  process.exit(1);
});
