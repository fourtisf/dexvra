"use strict";
/**
 * The ACTIVATED video (video/scene-activated.html) as the activation banner.
 *
 *   pick(token)   → the token's own render when it exists, else the generic
 *                   one shipped in server/assets (no token on it), else null
 *   render(token) → makes the token's own render in the background (logo +
 *                   $TICKER), one at a time, cached under DATA_DIR/videos
 *   media(path)   → what to hand Telegram: the file_id once Telegram has the
 *                   file, the bytes before that
 *
 * Rendering needs Chromium (Playwright) and ffmpeg on the server. Without
 * them the first attempt fails, is logged once, and the bot keeps posting the
 * generic video: a missing renderer never costs a post.
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { spawn } = require("child_process");
const config = require("../config");

const GENERIC = path.join(__dirname, "..", "..", "assets", "activated.mp4");
// The vote clip (video/scene-vote.html): the media of every vote, reminder and trending post.
const VOTE = path.join(__dirname, "..", "..", "assets", "vote.mp4");
const RENDER_SCRIPT = path.join(__dirname, "..", "..", "..", "video", "render.js");
// Bump when video/scene-activated.html changes, so cached renders are redone.
const SCENE_VERSION = 3; // 3: light 720px encode

// Bump when video/scene.html (the per-token vote video) changes.
const VOTE_SCENE_VERSION = 1;
const CHAIN_NAMES = { solana: "Solana", sol: "Solana", eth: "Ethereum", ethereum: "Ethereum", bsc: "BNB Chain", base: "Base", robinhood: "Robinhood", tron: "Tron", elysium: "Elysium" };
const chainName = (c) => CHAIN_NAMES[String(c || "").toLowerCase()] || String(c || "");

function spawnRender({ scene = "activated", logo, ticker, name, chain, out, timeoutMs }) {
  return new Promise((resolve, reject) => {
    const args = [RENDER_SCRIPT, "--scene", scene, "--ticker", ticker, "--out", out];
    if (logo) args.push("--logo", logo);
    if (scene === "intro") {
      args.push("--gif");
      if (name) args.push("--name", name);
      if (chain) args.push("--chain", chain);
    }
    const child = spawn(process.execPath, args, { stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    child.stderr.on("data", (d) => {
      err = (err + d).slice(-2000);
    });
    const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(err.trim() || `render exited ${code}`));
    });
  });
}

function createActivationVideo({
  dir = path.join(config.dataDir, "videos"),
  generic = GENERIC,
  voteClip = VOTE,
  renderEnabled = config.videoRender,
  renderImpl = spawnRender,
  timeoutMs = 10 * 60 * 1000,
  retryMs = 30 * 60 * 1000,
  now = Date.now,
  log = console,
} = {}) {
  const fileIds = new Map(); // local path → Telegram file_id
  const inflight = new Map(); // cache path → Promise<path|null>
  let chain = Promise.resolve();
  // A renderer that is missing (or refuses this Node) rests for retryMs, then is
  // tried again: a server fixed without a restart (npm ci, playwright install)
  // starts rendering on its own, instead of posting the generic clip for ever.
  let offUntil = 0;
  const on = () => !!renderEnabled && now() >= offUntil;

  const symbolOf = (token) => String(token.symbol || "").replace(/^\$+/, "").trim();
  function pathFor(token) {
    const key = crypto
      .createHash("sha1")
      .update([SCENE_VERSION, token.tokenKey, symbolOf(token), token.logoUrl || ""].join("|"))
      .digest("hex")
      .slice(0, 20);
    return path.join(dir, `activated-${key}.mp4`);
  }
  /** The token's own vote video: the DexVote intro (token card, +1 vote, Dexvoted). Needs a logo. */
  function votePathFor(token) {
    const key = crypto
      .createHash("sha1")
      .update(["vote", VOTE_SCENE_VERSION, token.tokenKey, symbolOf(token), token.name || "", token.logoUrl || ""].join("|"))
      .digest("hex")
      .slice(0, 20);
    return path.join(dir, `vote-${key}.mp4`);
  }
  const exists = (p) => {
    try {
      return fs.statSync(p).size > 0;
    } catch {
      return false;
    }
  };
  const ready = (token) => (exists(pathFor(token)) ? pathFor(token) : null);
  const pick = (token) => ready(token) || (generic && exists(generic) ? generic : null);
  const voteReady = (token) => (exists(votePathFor(token)) ? votePathFor(token) : null);
  /**
   * The token's own vote video, else the generic vote clip, else the ACTIVATED
   * video (so a missing file never costs the post its video).
   */
  const pickVote = (token) => voteReady(token) || (voteClip && exists(voteClip) ? voteClip : pick(token));

  async function doRender(token, out, scene = "activated") {
    if (!on()) return null;
    if (exists(out)) return out;
    fs.mkdirSync(dir, { recursive: true });
    const tmp = `${out}.${process.pid}.tmp.mp4`;
    const started = Date.now();
    const what = `${scene === "intro" ? "vote" : "ACTIVATED"} video for $${symbolOf(token)}`;
    log.log(`[video] rendering the ${what}…`);
    try {
      await renderImpl({
        scene,
        logo: token.logoUrl || "",
        ticker: symbolOf(token),
        name: token.name || "",
        chain: chainName(token.chain),
        out: tmp,
        timeoutMs,
      });
      if (!exists(tmp)) throw new Error("render wrote nothing");
      fs.renameSync(tmp, out);
      log.log(`[video] the ${what} is ready (${Math.round((Date.now() - started) / 1000)}s): ${path.basename(out)}`);
      return out;
    } catch (e) {
      fs.rmSync(tmp, { force: true });
      const msg = String((e && e.message) || e);
      if (/ENOENT|Cannot find module|Executable doesn't exist|ffmpeg|requires Node|Node\.js \d+ or higher/i.test(msg)) {
        // No usable renderer on this server: rest, the generic clips stay meanwhile.
        offUntil = now() + retryMs;
        log.warn(
          `[video] per-token videos are paused for ${Math.round(retryMs / 60000)} min (renderer unavailable): ${msg.split("\n")[0]}` +
            ` — run: npm --prefix ${path.dirname(RENDER_SCRIPT)} run check`
        );
      } else {
        log.warn(`[video] render failed for ${token.tokenKey}: ${msg.split("\n")[0]}`);
      }
      return null;
    }
  }

  /** The token's own video, rendering it (queued, one at a time) when needed. */
  function render(token) {
    if (!on() || !symbolOf(token)) return Promise.resolve(null);
    const out = pathFor(token);
    if (exists(out)) return Promise.resolve(out);
    if (inflight.has(out)) return inflight.get(out);
    const p = (chain = chain.then(() => doRender(token, out)));
    inflight.set(out, p);
    p.finally(() => inflight.delete(out));
    return p;
  }

  /** The token's vote video (the intro scene), rendered in the same one-at-a-time queue. */
  const noLogo = new Set();
  function renderVote(token) {
    if (!on() || !symbolOf(token)) return Promise.resolve(null);
    if (!token.logoUrl) {
      // Said once per token: without a logo the card would be empty, so the generic clip stays.
      if (!noLogo.has(token.tokenKey)) {
        noLogo.add(token.tokenKey);
        log.log(`[video] $${symbolOf(token)} has no logo: its votes keep the generic vote clip`);
      }
      return Promise.resolve(null);
    }
    const out = votePathFor(token);
    if (exists(out)) return Promise.resolve(out);
    if (inflight.has(out)) return inflight.get(out);
    const p = (chain = chain.then(() => doRender(token, out, "intro")));
    inflight.set(out, p);
    p.finally(() => inflight.delete(out));
    return p;
  }

  const media = (p) => fileIds.get(p) || { source: fs.readFileSync(p), filename: "dexvote-activated.mp4" };
  function remember(p, msg) {
    const m = msg && typeof msg === "object" ? msg : {};
    const id = (m.animation && m.animation.file_id) || (m.video && m.video.file_id) || (m.document && m.document.file_id);
    if (p && id) fileIds.set(p, id);
  }

  return {
    pick,
    pickVote,
    voteReady,
    votePathFor,
    renderVote,
    ready,
    render,
    media,
    remember,
    pathFor,
    get renderEnabled() {
      return on();
    },
  };
}

module.exports = { createActivationVideo, GENERIC, VOTE, SCENE_VERSION };
