"use strict";
/**
 * 💎 SAPPHIRE — ten animated Top-Gainers designs, one per count, all Dexvra blue.
 *
 * "buatkan 10 media gif berbedaa dengan konsep berbeda piwarna biru premium",
 * after 👑 Podium. Like the premium still set (gainersPremium.js), each count
 * has its own concept rather than one layout stretched across ten counts:
 *
 *   1 Halo      one giant coin inside turning rings of light
 *   2 Duel      two coins on either side of a seam of energy
 *   3 Podium    3D coins on lit pedestals under spotlights
 *   4 Flip      four glass cards that turn over
 *   5 Comet     five comets of light racing; the distance is the gain
 *   6 Hive      a honeycomb, the leader in the middle
 *   7 Orbit     the leader a sun, six coins on a tilted orbit
 *   8 Ascend    eight glass columns; the height is the gain
 *   9 Matrix    nine holographic tiles over falling light
 *  10 Stairway  a glass staircase climbing to the leader
 *
 * A short board draws the design FOR ITS COUNT: Top 10 handed six gainers is
 * the Hive (the rule gainersPremium.js `ladder()` states for the stills).
 *
 * The contract is Prism's: render NEVER throws (null → nothing is posted),
 * frame 0 is the still, the loop is exact, nothing is invented (a missing
 * figure is left out, the % is fmtPct), 📈 / 🏦 / 💲 off are decided once on
 * copies, and every card prints its own MC and price.
 */
const fss = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const K = require("./kit");
const { toSendBuffer } = require("../helpers/encodeImage");
const log = require("../helpers/logger");

const DESIGNS = [
  require("./designs/halo"),
  require("./designs/duel"),
  require("./designs/podium"),
  require("./designs/flip"),
  require("./designs/comet"),
  require("./designs/hive"),
  require("./designs/orbit"),
  require("./designs/ascend"),
  require("./designs/matrix"),
  require("./designs/stairway"),
];
const BY_N = new Map(DESIGNS.map((d) => [d.n, d]));

const TEMPLATES = {};
const IDS = [];
for (const d of DESIGNS) {
  const id = `blue${d.n}`;
  IDS.push(id);
  TEMPLATES[id] = { n: d.n, name: d.name, label: `💎 ${d.name} · Top ${d.n}`, button: `💎${d.n}` };
}

const isTemplate = (id) => Object.prototype.hasOwnProperty.call(TEMPLATES, id);
const countOf = (id) => (TEMPLATES[id] ? TEMPLATES[id].n : 0);
const labelOf = (id) => (TEMPLATES[id] ? TEMPLATES[id].label : String(id));
const buttonOf = (id) => (TEMPLATES[id] ? TEMPLATES[id].button : String(id));
/** The design a board of `n` coins is drawn with. */
const designFor = (n) => BY_N.get(Math.max(1, Math.min(10, n)));

/** The coins this render may draw: COPIES, the hidden figures removed, the % label made once. */
function prepare(coins, n, { showPct, showMcap, showPrice }) {
  return (coins || []).filter(Boolean).slice(0, n).map((c) => ({
    ...c,
    ...(showMcap === false ? { mcap: null } : {}),
    ...(showPrice === false ? { price: null } : {}),
    pctLabel: showPct === false ? "" : K.fmtPct(c.pct),
  }));
}

async function decodeLogos(cv, list) {
  await Promise.all(list.map(async (c) => {
    c.img = null;
    if (!c.logo) return;
    try { c.img = await cv.loadImage(c.logo); } catch { c.img = null; }
  }));
}

async function board({ template, coins, dateText = "", showPct = true, showMcap = true, showPrice = true }) {
  const cv = K.kit.canvasLib();
  if (!cv || !isTemplate(template)) return null;
  const list = prepare(coins, countOf(template), { showPct, showMcap, showPrice });
  if (!list.length) return null;
  await decodeLogos(cv, list);
  const design = designFor(list.length);
  const B = design.build(cv, list, { dateText: String(dateText || "").toUpperCase(), showPct: showPct !== false });
  B.n = list.length;
  B.list = list;
  B.dateText = String(dateText || "").toUpperCase();
  B.showPct = showPct !== false;
  B.vignette = B.vignette || K.vignetteSprite(cv);
  return { cv, B, design, n: list.length };
}

/** The still (= frame 0). PNG Buffer, or null. Never throws. */
async function still(o) {
  try {
    const b = await board(o);
    if (!b) return null;
    const out = b.cv.createCanvas(K.OUT_W, K.OUT_H);
    b.design.compose(out.getContext("2d"), b.B, 0);
    return toSendBuffer(out);
  } catch (e) {
    log.warn(`[sapphire] ${o && o.template} still failed: ${e.message}`);
    return null;
  }
}

/** Frames as RGBA buffers — the test seam (`us` = loop positions). */
async function frames(o, us) {
  const b = await board(o);
  if (!b) return null;
  const out = b.cv.createCanvas(K.OUT_W, K.OUT_H);
  const ctx = out.getContext("2d");
  return us.map((u) => { b.design.compose(ctx, b.B, ((u % 1) + 1) % 1); return Buffer.from(out.data()); });
}

function ffmpegPath() {
  try { return require("@ffmpeg-installer/ffmpeg").path; } catch { return null; }
}

function encoder(outPath, fps) {
  const bin = ffmpegPath();
  if (!bin) throw new Error("ffmpeg unavailable");
  const p = spawn(bin, [
    "-y", "-loglevel", "error",
    "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${K.OUT_W}x${K.OUT_H}`, "-r", String(fps), "-i", "pipe:0",
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p",
    "-movflags", "+faststart", "-an", outPath,
  ], { stdio: ["pipe", "ignore", "pipe"] });
  let err = "";
  let failed = null;
  p.stderr.on("data", (d) => (err += d));
  const done = new Promise((resolve, reject) => {
    p.on("error", (e) => { failed = e; reject(e); });
    p.on("close", (code) => (code === 0 ? resolve(outPath) : reject(new Error(err.trim() || `ffmpeg exited ${code}`))));
  });
  done.catch(() => {});
  p.stdin.on("error", (e) => (failed = failed || e));
  return {
    write(frame) {
      if (failed) return Promise.reject(failed);
      return new Promise((resolve, reject) => p.stdin.write(frame, (e) => (e ? reject(failed || e) : resolve())));
    },
    end() { p.stdin.end(); return done; },
    kill() { try { p.kill("SIGKILL"); } catch { /* already gone */ } },
  };
}

/** Render: { media (MP4), mediaType: "animation", ext: "mp4", still (PNG) } or null. Never throws. */
async function render(o = {}) {
  const t0 = Date.now();
  let file = null;
  try {
    const b = await board(o);
    if (!b) return null;
    const out = b.cv.createCanvas(K.OUT_W, K.OUT_H);
    const ctx = out.getContext("2d");
    b.design.compose(ctx, b.B, 0);
    const stillPng = toSendBuffer(out);
    const fps = Number(o.fps) > 0 ? Number(o.fps) : K.FPS;
    const count = Number(o.frames) > 0 ? Math.round(Number(o.frames)) : Math.round(fps * K.SECONDS);
    file = path.join(os.tmpdir(), `dexvra-sapphire-${process.pid}-${Date.now()}-${Math.floor(Math.random() * 1e6)}.mp4`);
    const enc = encoder(file, fps);
    try {
      for (let f = 0; f < count; f++) {
        b.design.compose(ctx, b.B, f / count);
        await enc.write(out.data()); // a LIVE view: the write lands before the next frame
        await new Promise((r) => setImmediate(r));
      }
    } catch (e) {
      enc.kill();
      throw e;
    }
    await enc.end();
    const media = fss.readFileSync(file);
    log.info(`[sapphire] ${o.template} (${b.design.name}) rendered in ${Date.now() - t0}ms (${b.n} coins, ${Math.round(media.length / 1024)} KB)`);
    return { media, mediaType: "animation", ext: "mp4", still: stillPng };
  } catch (e) {
    log.warn(`[sapphire] ${o && o.template} render failed after ${Date.now() - t0}ms: ${e.message}`);
    return null;
  } finally {
    if (file) fss.promises.unlink(file).catch(() => {});
  }
}

module.exports = {
  IDS,
  TEMPLATES,
  DESIGNS,
  OUT_W: K.OUT_W,
  OUT_H: K.OUT_H,
  FPS: K.FPS,
  SECONDS: K.SECONDS,
  isTemplate,
  countOf,
  labelOf,
  buttonOf,
  designFor,
  still,
  render,
  available: () => Boolean(K.kit.canvasLib() && ffmpegPath()),
  _internals: { frames, board, prepare },
};
