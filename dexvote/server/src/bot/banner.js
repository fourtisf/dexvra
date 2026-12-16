"use strict";
/**
 * Token banners (FourVote's bannerBuilder): the token's logo and $TICKER
 * composited onto a base image. One base per kind:
 *
 *   activation · vote · reminder · trending
 *
 * An operator replaces a base by sending a photo to the bot with the
 * caption `/dvbanner <kind>` (saved to DATA_DIR/banners/<kind>.png). With
 * no upload, a built-in gradient is drawn.
 *
 * Rendered banners are cached per (token, kind) for CACHE_MS. A banner
 * must never cost a post: buildBanner() never throws and returns null on
 * failure, and every caller then posts text instead.
 */
const fs = require("fs");
const path = require("path");
const config = require("../config");

const W = 1280;
const H = 640;
const CACHE_MS = 6 * 3600 * 1000;
const LOGO_TIMEOUT_MS = 8000;
const KINDS = ["activation", "vote", "reminder", "trending"];

const LABEL = {
  activation: "DEXVOTE IS LIVE",
  vote: "NEW DEXVOTE",
  reminder: "VOTE NOW",
  trending: "TRENDING",
};

let _sharp;
function sharp() {
  if (_sharp === undefined) {
    try {
      _sharp = require("sharp");
    } catch (_) {
      _sharp = null;
    }
  }
  return _sharp;
}

const bannerDir = () => path.join(config.dataDir, "banners");
const cacheDir = () => path.join(bannerDir(), "cache");
const basePath = (kind) => path.join(bannerDir(), `${kind}.png`);

const xmlEsc = (s) =>
  String(s == null ? "" : s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

function safeName(s) {
  return String(s || "").replace(/[^A-Za-z0-9_-]+/g, "_").slice(0, 120);
}

function defaultBaseSvg(kind) {
  const accent = kind === "trending" ? ["#ff7a18", "#ff2d55"] : ["#22d3ee", "#a855f7"];
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#070b1a"/><stop offset="1" stop-color="#141a3a"/>
    </linearGradient>
    <linearGradient id="ac" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="${accent[0]}"/><stop offset="1" stop-color="${accent[1]}"/>
    </linearGradient>
    <radialGradient id="glow" cx="0.28" cy="0.5" r="0.45">
      <stop offset="0" stop-color="${accent[1]}" stop-opacity="0.35"/><stop offset="1" stop-color="${accent[1]}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#bg)"/>
  <rect width="${W}" height="${H}" fill="url(#glow)"/>
  <rect x="0" y="${H - 14}" width="${W}" height="14" fill="url(#ac)"/>
</svg>`);
}

/** Overlay positions on the 1280×640 canvas; an operator can move them (🎨 Logo Overlay). */
const DEFAULT_LAYOUT = Object.freeze({ logoSize: 340, logoX: 140, logoY: 150, tickerX: 556, tickerY: 0, tickerSize: 0 });

function layoutOf(raw) {
  const out = { ...DEFAULT_LAYOUT };
  for (const k of Object.keys(DEFAULT_LAYOUT)) {
    const n = Number(raw && raw[k]);
    if (Number.isFinite(n)) out[k] = Math.round(n);
  }
  out.logoSize = Math.min(600, Math.max(80, out.logoSize));
  out.logoX = Math.min(W - out.logoSize, Math.max(0, out.logoX));
  out.logoY = Math.min(H - out.logoSize, Math.max(0, out.logoY));
  out.tickerX = Math.min(W - 100, Math.max(0, out.tickerX));
  out.tickerY = Math.min(H, Math.max(0, out.tickerY));
  out.tickerSize = Math.min(260, Math.max(0, out.tickerSize));
  return out;
}

function overlaySvg({ kind, symbol, brand, layout = DEFAULT_LAYOUT }) {
  const sym = `$${String(symbol || "TOKEN").replace(/^\$+/, "")}`;
  // Shrink long tickers so they never run off the banner (0 = automatic).
  const size = layout.tickerSize || (sym.length <= 6 ? 150 : sym.length <= 9 ? 116 : sym.length <= 13 ? 86 : 64);
  const ty = layout.tickerY || 250 + 40 + size;
  const tx = layout.tickerX;
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
  <defs><linearGradient id="t" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#c7d2fe"/>
  </linearGradient></defs>
  <text x="${tx + 4}" y="${ty - size - 40}" font-family="DejaVu Sans, Inter, Arial, sans-serif" font-size="44" font-weight="700" fill="${kind === "trending" ? "#fdba74" : "#7dd3fc"}" letter-spacing="6">${xmlEsc(LABEL[kind] || "")}</text>
  <text x="${tx}" y="${ty}" font-family="DejaVu Sans, Inter, Arial, sans-serif" font-size="${size}" font-weight="800" fill="url(#t)">${xmlEsc(sym.slice(0, 18))}</text>
  <text x="${tx + 4}" y="${Math.min(H - 40, ty + 120)}" font-family="DejaVu Sans, Inter, Arial, sans-serif" font-size="34" font-weight="600" fill="#94a3b8">${xmlEsc(brand || "DexVote")}</text>
</svg>`);
}

function monogramSvg(symbol, d) {
  const t = String(symbol || "?").replace(/^\$+/, "").slice(0, 2).toUpperCase();
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${d}" height="${d}">
  <defs><linearGradient id="m" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#22d3ee"/><stop offset="1" stop-color="#a855f7"/></linearGradient></defs>
  <circle cx="${d / 2}" cy="${d / 2}" r="${d / 2}" fill="url(#m)"/>
  <text x="50%" y="50%" dy="0.35em" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="${Math.round(d * 0.38)}" font-weight="800" fill="#fff">${xmlEsc(t)}</text>
</svg>`);
}

async function fetchLogo(url, fetchImpl = fetch) {
  try {
    const u = new URL(String(url || ""));
    if (u.protocol !== "https:") return null;
  } catch (_) {
    return null;
  }
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), LOGO_TIMEOUT_MS);
  try {
    const res = await fetchImpl(url, { signal: ctrl.signal });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return buf.length > 0 && buf.length < 10 * 1024 * 1024 ? buf : null;
  } catch (_) {
    return null;
  } finally {
    clearTimeout(t);
  }
}

async function roundLogo(s, input, d) {
  const mask = Buffer.from(`<svg width="${d}" height="${d}"><circle cx="${d / 2}" cy="${d / 2}" r="${d / 2}"/></svg>`);
  return s(input).resize(d, d, { fit: "cover" }).composite([{ input: mask, blend: "dest-in" }]).png().toBuffer();
}

/**
 * @param {object} token  Token doc (symbol, logoUrl, tokenKey)
 * @param {string} kind   activation | vote | reminder | trending
 * @returns {Promise<string|null>} path to a PNG, or null
 */
async function buildBanner(token, kind = "vote", { brand = "DexVote", layout: rawLayout, fetchImpl, log = console } = {}) {
  const s = sharp();
  if (!s || !KINDS.includes(kind)) return null;
  try {
    fs.mkdirSync(cacheDir(), { recursive: true });
    const layout = layoutOf(rawLayout);
    // The file name carries the inputs, so a layout/logo change draws a new banner.
    const lh = require("crypto")
      .createHash("sha1")
      .update(JSON.stringify([layout, brand, token.symbol, token.logoUrl]))
      .digest("hex")
      .slice(0, 8);
    const out = path.join(cacheDir(), `${safeName(token.tokenKey || token._id)}_${kind}_${lh}.png`);
    const base = basePath(kind);
    const baseMtime = fs.existsSync(base) ? fs.statSync(base).mtimeMs : 0;
    if (fs.existsSync(out)) {
      const st = fs.statSync(out);
      if (Date.now() - st.mtimeMs < CACHE_MS && st.mtimeMs > baseMtime) return out;
    }

    const bg = baseMtime
      ? await s(base).resize(W, H, { fit: "cover" }).png().toBuffer()
      : await s(defaultBaseSvg(kind)).png().toBuffer();

    const D = layout.logoSize;
    let logo = null;
    const raw = await fetchLogo(token.logoUrl, fetchImpl);
    if (raw) logo = await roundLogo(s, raw, D).catch(() => null);
    if (!logo) logo = await s(monogramSvg(token.symbol, D)).png().toBuffer();
    const ring = Buffer.from(
      `<svg width="${D + 24}" height="${D + 24}"><circle cx="${(D + 24) / 2}" cy="${(D + 24) / 2}" r="${(D + 24) / 2 - 4}" fill="none" stroke="#ffffff" stroke-opacity="0.85" stroke-width="8"/></svg>`
    );

    await s(bg)
      .composite([
        { input: ring, left: Math.max(0, layout.logoX - 12), top: Math.max(0, layout.logoY - 12) },
        { input: logo, left: layout.logoX, top: layout.logoY },
        { input: overlaySvg({ kind, symbol: token.symbol, brand, layout }), left: 0, top: 0 },
      ])
      .png()
      .toFile(out + ".tmp");
    fs.renameSync(out + ".tmp", out);
    return out;
  } catch (e) {
    log.warn(`[banner] ${kind} for ${token.symbol}: ${e.message}`);
    return null;
  }
}

/** Save an operator-uploaded base image (Buffer) for one kind. */
async function saveBase(kind, buf) {
  const s = sharp();
  if (!s) throw new Error("sharp is not installed");
  if (!KINDS.includes(kind)) throw new Error(`kind must be one of ${KINDS.join(", ")}`);
  fs.mkdirSync(bannerDir(), { recursive: true });
  await s(buf).resize(W, H, { fit: "cover" }).png().toFile(basePath(kind) + ".tmp");
  fs.renameSync(basePath(kind) + ".tmp", basePath(kind));
  return basePath(kind);
}

/** "Regenerate all banners": drop every rendered banner (only files in our own cache dir). */
function clearCache() {
  const dir = cacheDir();
  if (!fs.existsSync(dir)) return 0;
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".png"));
  files.forEach((f) => fs.unlinkSync(path.join(dir, f)));
  return files.length;
}

const hasBase = (kind) => fs.existsSync(basePath(kind));

function resetBase(kind) {
  if (fs.existsSync(basePath(kind))) fs.unlinkSync(basePath(kind));
}

module.exports = { buildBanner, saveBase, resetBase, clearCache, hasBase, layoutOf, DEFAULT_LAYOUT, KINDS };
