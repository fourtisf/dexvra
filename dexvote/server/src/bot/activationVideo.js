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

/** Runs video/check.js; { ok, out }. */
function spawnCheck({ timeoutMs = 120000 } = {}) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(path.dirname(RENDER_SCRIPT), "check.js")], { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    const add = (d) => (out = (out + d).slice(-4000));
    child.stdout.on("data", add);
    child.stderr.on("data", add);
    const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
    child.on("error", (e) => {
      clearTimeout(timer);
      resolve({ ok: false, out: String(e.message) });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ ok: code === 0, out });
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
  failAlertAfter = 3,
  repeatMs = 12 * 60 * 60 * 1000,
  probeImpl = spawnCheck,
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

  // ── The SYMPTOM is reported, not only logged ──────────────────────────────
  // Votes posted the generic clip for days because the renderer was missing on
  // the server, and the only trace was a pm2 log line: the operator found it by
  // looking at the group. Now a renderer that goes down (missing, refused, or
  // failing renders in a row) calls the status listener ONCE, and a render that
  // works again after that calls it once more. poster.js turns both into a
  // message to the reports channel (or the operators' DMs).
  let listener = () => {};
  let down = null; // the reason, while down
  let fails = 0;
  const fixLine = `npm --prefix ${path.dirname(RENDER_SCRIPT)} run check`;
  let downSaidAt = 0;
  function setDown(reason, fix = fixLine) {
    // Once per outage, and again every repeatMs while it lasts: one message is
    // scrolled past by day two.
    if (down && now() - downSaidAt < repeatMs) return;
    down = reason;
    downSaidAt = now();
    try {
      listener({ ok: false, reason, fix });
    } catch (_) {}
  }
  function setUp() {
    fails = 0;
    if (!down) return;
    down = null;
    try {
      listener({ ok: true });
    } catch (_) {}
  }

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
  /**
   * The DexVote clip alone (diamond → the DexVote logo, held): it names no token
   * and says nothing about a vote. A SYSTEM POINT post uses it, and never the
   * token's own vote video ("+1 vote", "Dexvoted") or the ACTIVATED video.
   */
  const brandClip = () => (voteClip && exists(voteClip) ? voteClip : null);

  async function doRender(token, out, scene = "activated", logo = token.logoUrl || "") {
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
        logo,
        ticker: symbolOf(token),
        name: token.name || "",
        chain: chainName(token.chain),
        out: tmp,
        timeoutMs,
      });
      if (!exists(tmp)) throw new Error("render wrote nothing");
      fs.renameSync(tmp, out);
      setUp();
      log.log(`[video] the ${what} is ready (${Math.round((Date.now() - started) / 1000)}s): ${path.basename(out)}`);
      return out;
    } catch (e) {
      fs.rmSync(tmp, { force: true });
      const msg = String((e && e.message) || e);
      if (/ENOENT|Cannot find module|Executable doesn't exist|ffmpeg|requires Node|Node\.js \d+ or higher/i.test(msg)) {
        // No usable renderer on this server: rest, the generic clips stay meanwhile.
        offUntil = now() + retryMs;
        setDown(`renderer unavailable: ${msg.split("\n")[0]}`);
        log.warn(
          `[video] per-token videos are paused for ${Math.round(retryMs / 60000)} min (renderer unavailable): ${msg.split("\n")[0]}` +
            ` — run: npm --prefix ${path.dirname(RENDER_SCRIPT)} run check`
        );
      } else {
        log.warn(`[video] render failed for ${token.tokenKey}: ${msg.split("\n")[0]}`);
        fails += 1;
        if (fails >= failAlertAfter) setDown(`${fails} renders in a row failed, the last: ${msg.split("\n")[0]}`);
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

  /**
   * A token with no artwork gets a monogram (its first letter on a disc in a
   * colour of its own) instead of the generic clip, so EVERY vote shows the
   * same DexVote intro (2026-12-18: "bot selalu make gif yang di gambar ke 2").
   */
  function monogramFor(token) {
    const sym = symbolOf(token);
    const letter = (sym.match(/[A-Za-z0-9]/) || ["$"])[0].toUpperCase();
    const h = parseInt(crypto.createHash("sha1").update(token.tokenKey || sym).digest("hex").slice(0, 6), 16) % 360;
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">` +
      `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">` +
      `<stop offset="0" stop-color="hsl(${h},70%,58%)"/><stop offset="1" stop-color="hsl(${(h + 40) % 360},75%,38%)"/></linearGradient></defs>` +
      `<rect width="512" height="512" fill="url(#g)"/>` +
      `<text x="256" y="256" dy=".35em" text-anchor="middle" font-family="Inter,Arial,sans-serif" font-weight="800" font-size="260" fill="#fff">${letter}</text></svg>`;
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `mono-${letter}-${h}.svg`);
    if (!exists(file)) fs.writeFileSync(file, svg);
    return file;
  }

  /** The token's vote video (the intro scene), rendered in the same one-at-a-time queue. */
  function renderVote(token) {
    if (!on() || !symbolOf(token)) return Promise.resolve(null);
    const out = votePathFor(token);
    if (exists(out)) return Promise.resolve(out);
    if (inflight.has(out)) return inflight.get(out);
    const p = (chain = chain.then(() => doRender(token, out, "intro", token.logoUrl || monogramFor(token))));
    inflight.set(out, p);
    p.finally(() => inflight.delete(out));
    return p;
  }

  /** How many renders are queued or running (the pre-render job keeps the queue short). */
  const busy = () => inflight.size;

  /**
   * At boot: can this server render at all? Runs video/check.js (the one owner
   * of that question, the same check the deploy prints). A box that cannot is
   * reported at once, not at the first vote, and rendering rests meanwhile.
   */
  async function probe() {
    if (!renderEnabled) return null;
    let r;
    try {
      r = await probeImpl();
    } catch (e) {
      r = { ok: false, out: String((e && e.message) || e) };
    }
    if (r.ok) {
      log.log("[video] renderer check passed: per-token videos are on");
      setUp();
      return r;
    }
    const lines = String(r.out || "").split("\n").map((l) => l.trim());
    const bad = lines.find((l) => l.startsWith("✗")) || lines.find(Boolean) || "the check failed";
    const fix = (lines.find((l) => l.startsWith("fix:")) || "").replace(/^fix:\s*/, "") || fixLine;
    offUntil = now() + retryMs;
    log.warn(`[video] renderer check failed: ${bad} — fix: ${fix}`);
    setDown(bad.replace(/^✗\s*/, ""), fix);
    return r;
  }

  const media = (p) => fileIds.get(p) || { source: fs.readFileSync(p), filename: "dexvote-activated.mp4" };
  function remember(p, msg) {
    const m = msg && typeof msg === "object" ? msg : {};
    const id = (m.animation && m.animation.file_id) || (m.video && m.video.file_id) || (m.document && m.document.file_id);
    if (p && id) fileIds.set(p, id);
  }

  return {
    probe,
    setStatusListener(fn) {
      listener = typeof fn === "function" ? fn : () => {};
    },
    get down() {
      return down;
    },
    pick,
    pickVote,
    brandClip,
    voteReady,
    votePathFor,
    renderVote,
    busy,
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
