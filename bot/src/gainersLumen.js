"use strict";
/**
 * LUMEN — a clean, premium animated Top-Gainers board (2026-12).
 *
 * "buatkan viido top gainer lgi yang lebih premium bagus clean". Where 💠 Prism
 * is crystal and gem-cut cards, Lumen is the quiet one: a near-black field, one
 * soft aurora in the brand's own mint → cyan (the Dexvra mark's gradient),
 * hairlines instead of boxes, and the type doing the work.
 *
 * What it looks like (16:9):
 *   • a header strip — the Dexvra mark and wordmark on the left, TOP GAINERS ·
 *     24H and the date on the right, a hairline under it;
 *   • the LEADER on the left: its coin in a thin brand ring with a soft halo,
 *     the ticker large, the name, the gain huge in the brand gradient, then the
 *     price and market cap;
 *   • the rest as a LEADERBOARD on the right: rank, coin, ticker, name, price ·
 *     MC, the gain on the right and a thin bar under each row whose length is
 *     its gain against the day's best;
 *   • one coin alone takes the whole stage, centred.
 *
 * How it moves (8 s loop, FRAME 0 IS THE FULL BOARD — Telegram's thumbnail, the
 * X still and the preview's first look):
 *   always       the aurora drifts and breathes in whole cycles; a light runs
 *                round the leader's ring once a loop
 *   hold         a light sweeps across the leader's gain, then a highlight runs
 *                down the leaderboard row by row
 *   exit  .62–.69  the leader slides left, the rows lift away, all fading
 *   enter .70–.97  the leader rises back in, then the rows one by one, the bars
 *                  filling and every gain counting up to its figure
 *
 * The rules every gainers board keeps (gainersPrism.js states them too):
 *   • render NEVER throws — a failure resolves null and the caller posts nothing;
 *   • no number is invented: a missing figure is left out, the % is fmtPct (the
 *     caption's own formatter), a bar is pct / max(pct);
 *   • 📈 off removes every % AND every bar, 🏦 / 💲 off the cap / price —
 *     decided once, on copies.
 */
const fss = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const kit = require("./helpers/canvasKit");
const { toSendBuffer } = require("./helpers/encodeImage");
const { fmtCap, fmtPrice, fmtPct } = require("./helpers/format");
const log = require("./helpers/logger");

const { F, drawBrandMark, roundRect } = kit;

// ── geometry (design space 1920×1080, drawn at 1600×900 through K) ──────────
const DW = 1920;
const DH = 1080;
const OUT_W = 1600;
const OUT_H = 900;
const K = OUT_W / DW;
const M = 96; // side margin
const HEAD_Y = 172; // the header hairline
const BODY = [226, 952]; // where the board stands
const FOOT_Y = 1012;
const SPLIT = 740; // leader | leaderboard
const LIST_X = 800;
const PAD = 260; // a sprite's margin, for the leader's halo

// ── timeline ────────────────────────────────────────────────────────────────
const FPS = 24;
const SECONDS = 8;
const HOLD_END = 0.62;
const EXIT_END = 0.69;
const ENTER_START = 0.7;
const SETTLED = 0.97;

// ── palette: the Dexvra mark's own gradient on near-black ───────────────────
const MINT = "#4BFCA6";
const CYAN = "#22D3EE";
const DEEP = "#12B9E0";
const INK = "#F3F7FA";
const SOFT = "#B8C4D2";
const DIM = "#7D8A9C";
const FAINT = "#4B5667";
const BRAND = [[0, MINT], [0.55, CYAN], [1, DEEP]];
const GAIN = [[0, "#C9FFE5"], [0.45, MINT], [1, CYAN]];
const LOSS = [[0, "#FFD0D8"], [1, "#FF6B81"]];

const TEMPLATES = Object.fromEntries(Array.from({ length: 10 }, (_, i) => {
  const n = i + 1;
  const id = `lumen${n}`;
  return [id, { id, n, label: `✨ Lumen Top ${n}`, button: `✨${n}`, lumen: true }];
}));
const IDS = Object.keys(TEMPLATES);

// ── small helpers ───────────────────────────────────────────────────────────
const TAU = Math.PI * 2;
const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const easeOut = (t) => 1 - Math.pow(1 - clamp(t), 3);
const easeIn = (t) => clamp(t) * clamp(t) * clamp(t);
const easeIO = (t) => { const u = clamp(t); return u * u * (3 - 2 * u); };
const font = (px, fam) => `${Math.max(6, Math.round(px))}px ${fam}`;

function lin(ctx, x0, y0, x1, y1, stops) {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  for (const [o, c] of stops) g.addColorStop(o, c);
  return g;
}
const capOf = (ctx) => ctx.measureText("H").actualBoundingBoxAscent || 0;
function trackedW(ctx, text, t) {
  const cs = [...String(text)];
  return cs.reduce((a, c) => a + ctx.measureText(c).width, 0) + t * Math.max(0, cs.length - 1);
}
/** Letter-spaced text, aligned l / c / r on x; returns its width. */
function tracked(ctx, text, x, y, t, align = "l") {
  const w = trackedW(ctx, text, t);
  let cx = align === "c" ? x - w / 2 : align === "r" ? x - w : x;
  const prev = ctx.textAlign;
  ctx.textAlign = "left";
  for (const ch of [...String(text)]) {
    ctx.fillText(ch, cx, y);
    cx += ctx.measureText(ch).width + t;
  }
  ctx.textAlign = prev;
  return w;
}
/** Largest size ≤ px (down to min) that fits maxW, then an ellipsis. */
function fitFont(ctx, text, maxW, px, min, fam) {
  let s = Math.round(px);
  ctx.font = font(s, fam);
  while (s > min && ctx.measureText(text).width > maxW) ctx.font = font(--s, fam);
  if (ctx.measureText(text).width <= maxW) return { text, px: s };
  let out = String(text);
  while (out.length > 2 && ctx.measureText(out + "…").width > maxW) out = out.slice(0, -1);
  return { text: out + "…", px: s };
}

const tickerOf = (c) => `$${String((c && (c.symbol || c.name)) || "?").replace(/^\$+/, "").slice(0, 14)}`;
const nameOf = (c) => {
  const n = String((c && c.name) || "").trim();
  return n && n.toLowerCase().replace(/^\$/, "") !== tickerOf(c).slice(1).toLowerCase() ? n : "";
};
const pctNum = (c) => { const v = Number(c && c.pct); return Number.isFinite(v) ? v : null; };
/** "$0.001266  ·  MC $12.4M" — whichever figures exist; "" when none. */
const metaOf = (c) => [c && c.price ? fmtPrice(c.price) : "", c && c.mcap ? `MC ${fmtCap(c.mcap)}` : ""].filter(Boolean).join("  ·  ");

/** A canvas in OUTPUT pixels that draws in DESIGN units, design (dx, dy) at its (0, 0). */
function layer(cv, w, h, dx = 0, dy = 0) {
  const c = cv.createCanvas(Math.max(1, Math.ceil(w * K)), Math.max(1, Math.ceil(h * K)));
  const ctx = c.getContext("2d");
  ctx.setTransform(K, 0, 0, K, -dx * K, -dy * K);
  ctx.textBaseline = "alphabetic";
  return { c, ctx };
}

/** A coin: the token's logo (or a monogram) in a thin brand ring. */
function drawCoin(ctx, c, cx, cy, d, { ring = 2, glow = 0 } = {}) {
  const r = d / 2;
  ctx.save();
  if (glow) {
    const g = ctx.createRadialGradient(cx, cy, r * 0.6, cx, cy, r * 2.3);
    g.addColorStop(0, `rgba(34,211,238,${glow})`);
    g.addColorStop(1, "rgba(34,211,238,0)");
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(cx, cy, r * 2.3, 0, TAU); ctx.fill();
  }
  ctx.shadowColor = "rgba(0,0,0,0.5)";
  ctx.shadowBlur = d * 0.12;
  ctx.shadowOffsetY = d * 0.04;
  ctx.fillStyle = "#0B1118";
  ctx.beginPath(); ctx.arc(cx, cy, r + ring, 0, TAU); ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.clip();
  let drawn = false;
  if (c.img) {
    try { kit.drawLogoDisc(ctx, c.img, cx, cy, r, { backdrop: "#0B1118" }); drawn = true; } catch { c.img = null; }
  }
  if (!drawn) {
    ctx.fillStyle = lin(ctx, cx - r, cy - r, cx + r, cy + r, [[0, "#173A3A"], [1, "#0A1A24"]]);
    ctx.fillRect(cx - r, cy - r, d, d);
    ctx.font = font(d * 0.36, F.d7);
    ctx.fillStyle = lin(ctx, cx - r, cy - r, cx + r, cy + r, BRAND);
    ctx.textAlign = "center";
    ctx.fillText(tickerOf(c).slice(1, 3).toUpperCase() || "?", cx, cy + capOf(ctx) / 2);
    ctx.textAlign = "left";
  }
  // a cap of light on the top half
  const gl = ctx.createLinearGradient(0, cy - r, 0, cy + r * 0.1);
  gl.addColorStop(0, "rgba(255,255,255,0.18)");
  gl.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = gl;
  ctx.fillRect(cx - r, cy - r, d, r * 1.1);
  ctx.restore();
  ctx.save();
  ctx.lineWidth = ring;
  ctx.strokeStyle = lin(ctx, cx - r, cy - r, cx + r, cy + r, [[0, "rgba(75,252,166,0.9)"], [0.5, "rgba(34,211,238,0.55)"], [1, "rgba(18,185,224,0.25)"]]);
  ctx.beginPath(); ctx.arc(cx, cy, r + ring / 2, 0, TAU); ctx.stroke();
  ctx.restore();
}

/** A hairline fading out at both ends. */
function hairline(ctx, x0, x1, y, a = 0.12, vertical = false) {
  const g = vertical ? ctx.createLinearGradient(0, x0, 0, x1) : ctx.createLinearGradient(x0, 0, x1, 0);
  g.addColorStop(0, "rgba(255,255,255,0)");
  g.addColorStop(0.12, `rgba(255,255,255,${a})`);
  g.addColorStop(0.88, `rgba(255,255,255,${a})`);
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  if (vertical) ctx.fillRect(y, x0, 1.2, x1 - x0);
  else ctx.fillRect(x0, y, x1 - x0, 1.2);
}

/** The gain as the figure is at fraction t of its count-up (the label itself at 1). */
function gainAt(c, t) {
  if (!c.pctLabel) return "";
  const v = pctNum(c);
  if (t >= 1 || v == null) return c.pctLabel;
  return fmtPct(v * easeOut(t));
}

// ── the static board ────────────────────────────────────────────────────────
function backdropBase(cv) {
  const { c, ctx } = layer(cv, DW, DH);
  ctx.fillStyle = lin(ctx, 0, 0, 0, DH, [[0, "#070B10"], [0.6, "#05080C"], [1, "#030507"]]);
  ctx.fillRect(0, 0, DW, DH);
  // a whisper of a grid, fading toward the edges
  ctx.save();
  ctx.globalAlpha = 0.035;
  ctx.strokeStyle = "#9FE8E0";
  ctx.lineWidth = 1;
  for (let x = M; x <= DW - M; x += 96) { ctx.beginPath(); ctx.moveTo(x, HEAD_Y); ctx.lineTo(x, FOOT_Y - 40); ctx.stroke(); }
  for (let y = HEAD_Y; y <= FOOT_Y - 40; y += 96) { ctx.beginPath(); ctx.moveTo(M, y); ctx.lineTo(DW - M, y); ctx.stroke(); }
  ctx.restore();
  return c;
}

/** The vignette and film over everything, drawn once. */
function vignette(cv) {
  const { c, ctx } = layer(cv, DW, DH);
  ctx.save();
  ctx.translate(DW / 2, DH * 0.5);
  ctx.scale(1, (DH / DW) * 1.3);
  const v = ctx.createRadialGradient(0, 0, DW * 0.3, 0, 0, DW * 0.75);
  v.addColorStop(0, "rgba(0,0,0,0)");
  v.addColorStop(1, "rgba(0,0,0,0.62)");
  ctx.fillStyle = v;
  ctx.fillRect(-DW, -DW, DW * 2, DW * 2);
  ctx.restore();
  return c;
}

function chrome(cv, { dateText, n }) {
  const { c, ctx } = layer(cv, DW, DH);
  drawBrandMark(ctx, M - 4, 84, 60);
  ctx.font = font(30, F.d7);
  ctx.fillStyle = INK;
  tracked(ctx, "DEXVRA", M + 74, 126, 6);

  ctx.font = font(34, F.d7);
  ctx.fillStyle = INK;
  const title = n > 1 ? `TOP ${n} GAINERS` : "TOP GAINER";
  const tw = tracked(ctx, title, DW - M, 118, 5, "r");
  ctx.font = font(18, F.m7);
  ctx.fillStyle = MINT;
  const tag = "24H";
  const gw = trackedW(ctx, tag, 3) + 24;
  roundRect(ctx, DW - M - tw - 22 - gw, 92, gw, 32, 9);
  ctx.fillStyle = "rgba(75,252,166,0.10)";
  ctx.fill();
  ctx.strokeStyle = "rgba(75,252,166,0.45)";
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.fillStyle = MINT;
  tracked(ctx, tag, DW - M - tw - 22 - gw / 2, 114, 3, "c");
  if (dateText) {
    ctx.font = font(19, F.m6);
    ctx.fillStyle = DIM;
    tracked(ctx, String(dateText).toUpperCase(), DW - M, 148, 2.4, "r");
  }
  hairline(ctx, M - 40, DW - M + 40, HEAD_Y, 0.11);

  hairline(ctx, M - 40, DW - M + 40, FOOT_Y - 30, 0.07);
  ctx.font = font(17, F.m6);
  ctx.fillStyle = FAINT;
  tracked(ctx, "RANKED BY 24H CHANGE", M, FOOT_Y + 8, 3);
  ctx.fillStyle = DIM;
  tracked(ctx, "FIND THE NEXT MOONSHOT  ·  DEXVRA.IO", DW - M, FOOT_Y + 8, 3, "r");
  return c;
}

/**
 * The leader, as sprites: `body` (everything that does not count) and a
 * `fig(ctx, t)` that draws the gain at count-up fraction t, in design units.
 * The block is centred vertically in its box; the sprite carries PAD round it
 * so the halo is never cut square.
 */
function leader(cv, c, { box, centred, showPct }) {
  const [x0, by0, x1, by1] = box;
  const W = x1 - x0;
  const hasName = Boolean(nameOf(c));
  const hasFig = Boolean(showPct && c.pctLabel);
  const dd = centred ? 250 : 216;
  const height = (centred ? 54 : 40) + dd + (centred ? 120 : 112) + (hasName ? 46 : 0) + (hasFig ? (centred ? 150 : 140) + 62 : 64) + 10;
  const y0 = by0 + Math.max(0, (by1 - by0 - height) / 2);
  const { c: body, ctx } = layer(cv, W + PAD * 2, by1 - by0 + PAD * 2, x0 - PAD, by0 - PAD);
  const ax = centred ? (x0 + x1) / 2 : x0;
  const al = centred ? "c" : "l";
  const d = dd;
  const cx = centred ? ax : x0 + d / 2 + 6;
  const cy = y0 + (centred ? 54 : 40) + d / 2;
  const ring = [cx, cy, d / 2 + 3];

  // the rank label
  ctx.font = font(20, F.m7);
  ctx.fillStyle = MINT;
  if (centred) tracked(ctx, "01  —  TOP GAINER", ax, y0 + 16, 4, "c");
  else {
    const lx = x0 + d + 54;
    tracked(ctx, "01", lx, cy - 18, 4);
    ctx.fillStyle = FAINT;
    tracked(ctx, "TOP GAINER", lx, cy + 18, 4);
  }
  drawCoin(ctx, c, cx, cy, d, { ring: 3, glow: 0.2 });

  // ticker and name
  let y = cy + d / 2 + (centred ? 120 : 112);
  const tick = fitFont(ctx, tickerOf(c), W - 10, centred ? 108 : 92, 44, F.d7);
  ctx.font = font(tick.px, F.d7);
  ctx.fillStyle = INK;
  ctx.textAlign = centred ? "center" : "left";
  ctx.fillText(tick.text, ax, y);
  const name = nameOf(c);
  if (name) {
    const nf = fitFont(ctx, name, W - 10, 30, 18, F.d5);
    ctx.font = font(nf.px, F.d5);
    ctx.fillStyle = DIM;
    ctx.fillText(nf.text, ax, y + 46);
  }
  ctx.textAlign = "left";

  // the big figure: the gain, or — with 📈 off — nothing big at all
  const figY = y + (name ? 46 : 0) + (centred ? 150 : 140);
  const fig = showPct && c.pctLabel;
  const meta = metaOf(c);
  if (meta) {
    const mf = fitFont(ctx, meta, W - 10, 28, 18, F.m6);
    ctx.font = font(mf.px, F.m6);
    ctx.fillStyle = SOFT;
    ctx.textAlign = centred ? "center" : "left";
    ctx.fillText(mf.text, ax, fig ? figY + 62 : y + (name ? 46 : 0) + 64);
    ctx.textAlign = "left";
  }
  const figPx = centred ? 168 : 150;
  const loss = (pctNum(c) || 0) < 0;
  const drawFig = (g, t) => {
    if (!fig) return;
    const text = gainAt(c, t);
    const f = fitFont(g, c.pctLabel, W - 10, figPx, 60, F.d7); // sized on the FINAL label, so it never jumps
    g.font = font(f.px, F.d7);
    const w = g.measureText(text).width;
    const left = centred ? ax - w / 2 : ax;
    const cap = capOf(g) || f.px * 0.7;
    g.fillStyle = lin(g, left, figY - cap, left + Math.max(w, 1), figY, loss ? LOSS : GAIN);
    g.fillText(text, left, figY);
  };
  // where the settled figure sits, for the light that crosses it
  let figBox = null;
  if (fig) {
    const f = fitFont(ctx, c.pctLabel, W - 10, figPx, 60, F.d7);
    ctx.font = font(f.px, F.d7);
    const w = ctx.measureText(c.pctLabel).width;
    figBox = { text: c.pctLabel, px: f.px, left: centred ? ax - w / 2 : ax, y: figY, w };
  }
  return { body, ox: x0 - PAD, oy: by0 - PAD, drawFig, ring, fig: figBox, hasFig: !!fig };
}

/** One leaderboard row: a sprite and its counting figures. */
function row(cv, c, { x0, x1, y, h, rank, max, showPct }) {
  const { c: body, ctx } = layer(cv, x1 - x0 + 40, h, x0 - 20, y);
  const mid = y + h / 2;
  const scale = clamp(h / 110, 0.62, 1.25);
  // rank
  ctx.font = font(26 * scale, F.m7);
  ctx.fillStyle = rank <= 3 ? SOFT : FAINT;
  tracked(ctx, String(rank).padStart(2, "0"), x0, mid + 9 * scale, 1.5);
  // coin
  const d = Math.min(72, h * 0.56);
  const cx = x0 + 70 + d / 2;
  drawCoin(ctx, c, cx, mid - (showPct ? 4 * scale : 0), d, { ring: 2 });
  // ticker, name, figures
  const tx = cx + d / 2 + 24;
  const pctW = showPct && c.pctLabel ? 230 * scale : 0;
  const textW = x1 - tx - pctW - 24;
  const tk = fitFont(ctx, tickerOf(c), textW, 34 * scale, 18, F.d7);
  ctx.font = font(tk.px, F.d7);
  ctx.fillStyle = INK;
  const meta = metaOf(c);
  const tickY = meta && h >= 64 ? mid - 4 * scale : mid + 10 * scale;
  ctx.fillText(tk.text, tx, tickY);
  const tkw = ctx.measureText(tk.text).width;
  const name = nameOf(c);
  if (name && textW - tkw > 80) {
    const nf = fitFont(ctx, name, textW - tkw - 18, 22 * scale, 13, F.d5);
    ctx.font = font(nf.px, F.d5);
    ctx.fillStyle = DIM;
    ctx.fillText(nf.text, tx + tkw + 16, tickY);
  }
  if (meta && h >= 64) {
    const mf = fitFont(ctx, meta, textW, 19 * scale, 12, F.m6);
    ctx.font = font(mf.px, F.m6);
    ctx.fillStyle = DIM;
    ctx.fillText(mf.text, tx, tickY + 32 * scale);
  }
  // the bar's track (its fill counts up with the figure)
  const bar = showPct && c.pctLabel && pctNum(c) != null && pctNum(c) > 0 && max > 0;
  const by = y + h - 9;
  if (bar) {
    roundRect(ctx, tx, by, x1 - tx, 3, 1.5);
    ctx.fillStyle = "rgba(255,255,255,0.06)";
    ctx.fill();
  }
  const frac = bar ? clamp(pctNum(c) / max, 0.025, 1) : 0;
  const loss = (pctNum(c) || 0) < 0;
  const figs = (g, t) => {
    if (bar) {
      const w = (x1 - tx) * frac * easeOut(t);
      if (w > 1) {
        roundRect(g, tx, by, w, 3, 1.5);
        g.fillStyle = lin(g, tx, 0, tx + (x1 - tx) * frac, 0, BRAND);
        g.fill();
      }
    }
    if (pctW) {
      g.font = font(36 * scale, F.d7);
      const text = gainAt(c, t);
      const w = g.measureText(text).width;
      const cap = capOf(g) || 26 * scale;
      const fy = mid + 12 * scale - (meta && h >= 64 ? 6 * scale : 0);
      g.fillStyle = lin(g, x1 - w, fy - cap, x1, fy, loss ? LOSS : GAIN);
      g.fillText(text, x1 - w, fy);
    }
  };
  return { body, ox: x0 - 20, oy: y, figs, box: [x0, y, x1, y + h] };
}

function build(cv, coins, { dateText, showPct }) {
  const n = coins.length;
  const base = backdropBase(cv);
  const vig = vignette(cv);
  const top = chrome(cv, { dateText, n });
  const max = Math.max(0, ...coins.map(pctNum).filter((v) => v != null));
  const centred = n === 1;
  const hero = leader(cv, coins[0], {
    box: centred ? [M + 200, BODY[0], DW - M - 200, BODY[1]] : [M, BODY[0], SPLIT - 40, BODY[1]],
    centred,
    showPct,
  });
  const rows = [];
  if (!centred) {
    const k = n - 1;
    const avail = BODY[1] - BODY[0] + 8;
    const h = Math.min(k <= 2 ? 170 : 132, avail / k);
    const y0 = BODY[0] + Math.max(0, (avail - h * k) / 2) - 4;
    for (let i = 0; i < k; i++) {
      rows.push(row(cv, coins[i + 1], { x0: LIST_X, x1: DW - M, y: y0 + i * h, h, rank: i + 2, max, showPct }));
    }
  }
  // the settled board on one transparent sheet: what every resting frame draws
  const { c: stage, ctx: s } = layer(cv, DW, DH);
  s.setTransform(1, 0, 0, 1, 0, 0);
  s.drawImage(hero.body, Math.round(hero.ox * K), Math.round(hero.oy * K));
  for (const r of rows) s.drawImage(r.body, Math.round(r.ox * K), Math.round(r.oy * K));
  s.setTransform(K, 0, 0, K, 0, 0);
  if (!centred) {
    hairline(s, BODY[0] + 10, BODY[1] - 10, SPLIT + 20, 0.09, true);
    rows.forEach((r, i) => { if (i < rows.length - 1) hairline(s, LIST_X - 10, DW - M + 10, r.box[3], 0.05); });
  }
  hero.drawFig(s, 1);
  for (const r of rows) r.figs(s, 1);
  return { n, base, vig, top, hero, rows, stage, centred };
}

// ── motion ──────────────────────────────────────────────────────────────────
/** The aurora: two soft blobs on closed paths, one cycle per loop. */
function aurora(ctx, u) {
  const a = TAU * u;
  const blob = (cx, cy, rw, rh, rgb, alpha) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, rh / rw);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rw);
    g.addColorStop(0, `rgba(${rgb},${alpha})`);
    g.addColorStop(0.5, `rgba(${rgb},${alpha * 0.35})`);
    g.addColorStop(1, `rgba(${rgb},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(-rw, -rw, rw * 2, rw * 2);
    ctx.restore();
  };
  blob(1460 + 120 * Math.cos(a), 40 + 60 * Math.sin(a), 1000, 520, "34,211,238", 0.13 + 0.03 * Math.sin(a * 2));
  blob(420 + 90 * Math.sin(a), 520 + 50 * Math.cos(a), 760, 620, "75,252,166", 0.075 + 0.02 * Math.cos(a));
  blob(1700 - 80 * Math.sin(a), 980, 700, 380, "18,185,224", 0.08);
}

const resting = (u) => u < HOLD_END || u >= SETTLED;

/** [alpha, dx, dy, count-up t] for the leader (i = -1) or row i, at u. */
function stateAt(B, i, u) {
  if (u < HOLD_END || u >= SETTLED) return [1, 0, 0, 1];
  const k = Math.max(1, B.rows.length);
  if (u < EXIT_END) {
    const lag = i < 0 ? 0 : (i / k) * 0.35;
    const t = easeIn(clamp(((u - HOLD_END) / (EXIT_END - HOLD_END) - lag) / (1 - lag)));
    return i < 0 ? [1 - t, -70 * t, 0, 1] : [1 - t, 0, -34 * t, 1];
  }
  if (u < ENTER_START) return [0, 0, 0, 0];
  const span = SETTLED - ENTER_START - 0.02;
  const start = ENTER_START + (i < 0 ? 0 : 0.035 + (i / k) * span * 0.55);
  const dur = i < 0 ? 0.11 : 0.08;
  const t = (u - start) / dur;
  if (t <= 0) return [0, 0, 0, 0];
  const ft = clamp((u - start) / (dur * 2.2));
  const e = easeOut(t);
  return i < 0 ? [e, 0, 40 * (1 - e), ft] : [e, 0, 44 * (1 - e), ft];
}

/** Draw loop position u ∈ [0,1) onto ctx (output pixels). */
function compose(ctx, B, u) {
  u = ((u % 1) + 1) % 1;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  ctx.drawImage(B.base, 0, 0);
  ctx.setTransform(K, 0, 0, K, 0, 0);
  aurora(ctx, u);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(B.vig, 0, 0);
  ctx.drawImage(B.top, 0, 0);
  if (resting(u)) {
    ctx.setTransform(K, 0, 0, K, 0, 0);
    if (u < HOLD_END) rowHighlight(ctx, B, u);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(B.stage, 0, 0);
  } else {
    const items = [[-1, B.hero.body, B.hero.ox, B.hero.oy, (g, t) => B.hero.drawFig(g, t)],
      ...B.rows.map((r, i) => [i, r.body, r.ox, r.oy, (g, t) => r.figs(g, t)])];
    for (const [i, body, ox, oy, figs] of items) {
      const [a, dx, dy, ft] = stateAt(B, i, u);
      if (a <= 0.003) continue;
      ctx.globalAlpha = a;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(body, Math.round((ox + dx) * K), Math.round((oy + dy) * K));
      ctx.setTransform(K, 0, 0, K, dx * K, dy * K);
      figs(ctx, ft);
      ctx.globalAlpha = 1;
    }
    ctx.setTransform(K, 0, 0, K, 0, 0);
    if (!B.centred) {
      const a = Math.min(...[-1, 0].map((i) => stateAt(B, i, u)[0]));
      ctx.globalAlpha = Math.max(0, a);
      hairline(ctx, BODY[0] + 10, BODY[1] - 10, SPLIT + 20, 0.09, true);
      ctx.globalAlpha = 1;
    }
  }
  ctx.setTransform(K, 0, 0, K, 0, 0);
  ringRun(ctx, B, u);
  if (u < HOLD_END) figSweep(ctx, B, u);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

/** A light running round the leader's ring, once a loop (and with it). */
function ringRun(ctx, B, u) {
  const [a] = stateAt(B, -1, u);
  if (a <= 0.01) return;
  const [cx, cy, r] = B.hero.ring;
  const head = -Math.PI / 2 + TAU * u;
  ctx.save();
  ctx.globalAlpha = a;
  ctx.lineCap = "round";
  ctx.shadowColor = "rgba(75,252,166,0.9)";
  ctx.shadowBlur = 16;
  const steps = 18;
  for (let i = 0; i < steps; i++) {
    const a0 = head - 1.1 + (1.1 * i) / steps;
    ctx.strokeStyle = `rgba(200,255,232,${0.9 * Math.pow((i + 1) / steps, 2)})`;
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(cx, cy, r, a0, a0 + 1.1 / steps + 0.01); ctx.stroke();
  }
  ctx.restore();
}

/** A light across the leader's gain (hold only) — in the glyphs, never the box round them. */
function figSweep(ctx, B, u) {
  const s0 = 0.08;
  const dur = 0.18;
  const f = B.hero.fig;
  if (!f || u < s0 || u >= s0 + dur) return;
  const t = (u - s0) / dur;
  const bx = f.left - 160 + (f.w + 320) * easeIO(t);
  const k = Math.sin(Math.PI * t);
  ctx.save();
  ctx.font = font(f.px, F.d7);
  const g = ctx.createLinearGradient(bx - 110, 0, bx + 110, 0);
  g.addColorStop(0, "rgba(255,255,255,0)");
  g.addColorStop(0.5, `rgba(240,255,250,${0.85 * k})`);
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillText(f.text, f.left, f.y);
  ctx.restore();
}

/** A soft highlight running down the leaderboard, row by row (hold only). */
function rowHighlight(ctx, B, u) {
  const k = B.rows.length;
  if (!k) return;
  const s0 = 0.26;
  const s1 = 0.58;
  if (u < s0 || u >= s1) return;
  const pos = ((u - s0) / (s1 - s0)) * (k + 0.6) - 0.3;
  B.rows.forEach((r, i) => {
    const near = 1 - Math.abs(pos - i - 0.5) / 0.9;
    if (near <= 0) return;
    const [x0, y0, x1, y1] = r.box;
    const a = 0.11 * easeIO(near);
    ctx.save();
    const g = ctx.createLinearGradient(x0 - 30, 0, x1 + 20, 0);
    g.addColorStop(0, `rgba(75,252,166,${a * 1.4})`);
    g.addColorStop(0.5, `rgba(34,211,238,${a * 0.7})`);
    g.addColorStop(1, "rgba(34,211,238,0)");
    ctx.fillStyle = g;
    roundRect(ctx, x0 - 30, y0 + 4, x1 - x0 + 50, y1 - y0 - 8, 14);
    ctx.fill();
    ctx.fillStyle = `rgba(75,252,166,${Math.min(1, a * 8)})`;
    roundRect(ctx, x0 - 30, y0 + 16, 3, y1 - y0 - 32, 1.5);
    ctx.fill();
    ctx.restore();
  });
}

// ── public API ──────────────────────────────────────────────────────────────
const isTemplate = (id) => Object.prototype.hasOwnProperty.call(TEMPLATES, id);
const countOf = (id) => (TEMPLATES[id] ? TEMPLATES[id].n : 0);
const labelOf = (id) => (TEMPLATES[id] ? TEMPLATES[id].label : String(id));
const buttonOf = (id) => (TEMPLATES[id] ? TEMPLATES[id].button : String(id));

/** The coins this render may draw: COPIES, the hidden figures removed, the % label made once. */
function prepare(coins, n, { showPct, showMcap, showPrice }) {
  return (coins || []).filter(Boolean).slice(0, n).map((c) => ({
    ...c,
    ...(showMcap === false ? { mcap: null } : {}),
    ...(showPrice === false ? { price: null } : {}),
    pctLabel: showPct === false ? "" : fmtPct(c.pct),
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
  const cv = kit.canvasLib();
  if (!cv || !isTemplate(template)) return null;
  const list = prepare(coins, countOf(template), { showPct, showMcap, showPrice });
  if (!list.length) return null;
  await decodeLogos(cv, list);
  return { cv, B: build(cv, list, { dateText, showPct: showPct !== false }), n: list.length };
}

/** The still (= frame 0). PNG Buffer, or null. Never throws. */
async function still(o) {
  try {
    const b = await board(o);
    if (!b) return null;
    const out = b.cv.createCanvas(OUT_W, OUT_H);
    compose(out.getContext("2d"), b.B, 0);
    return toSendBuffer(out);
  } catch (e) {
    log.warn(`[lumen] ${o && o.template} still failed: ${e.message}`);
    return null;
  }
}

/** Frames as RGBA buffers — the test seam (`us` = loop positions). */
async function frames(o, us) {
  const b = await board(o);
  if (!b) return null;
  const out = b.cv.createCanvas(OUT_W, OUT_H);
  const ctx = out.getContext("2d");
  return us.map((u) => { compose(ctx, b.B, u); return Buffer.from(out.data()); });
}

function ffmpegPath() {
  try { return require("@ffmpeg-installer/ffmpeg").path; } catch { return null; }
}

function encoder(outPath, fps) {
  const bin = ffmpegPath();
  if (!bin) throw new Error("ffmpeg unavailable");
  const p = spawn(bin, [
    "-y", "-loglevel", "error",
    "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${OUT_W}x${OUT_H}`, "-r", String(fps), "-i", "pipe:0",
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "19", "-pix_fmt", "yuv420p",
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

/** Render a Lumen board: { media (MP4), mediaType: "animation", ext: "mp4", still (PNG) } or null. Never throws. */
async function render(o = {}) {
  const t0 = Date.now();
  let file = null;
  try {
    const b = await board(o);
    if (!b) return null;
    const out = b.cv.createCanvas(OUT_W, OUT_H);
    const ctx = out.getContext("2d");
    compose(ctx, b.B, 0);
    const stillPng = toSendBuffer(out);
    const fps = Number(o.fps) > 0 ? Number(o.fps) : FPS;
    const count = Number(o.frames) > 0 ? Math.round(Number(o.frames)) : Math.round(fps * SECONDS);
    file = path.join(os.tmpdir(), `dexvra-lumen-${process.pid}-${Date.now()}-${Math.floor(Math.random() * 1e6)}.mp4`);
    const enc = encoder(file, fps);
    try {
      for (let f = 0; f < count; f++) {
        compose(ctx, b.B, f / count);
        await enc.write(out.data()); // a LIVE view: the write lands before the next frame
        await new Promise((r) => setImmediate(r));
      }
    } catch (e) {
      enc.kill();
      throw e;
    }
    await enc.end();
    const media = fss.readFileSync(file);
    log.info(`[lumen] ${o.template} rendered in ${Date.now() - t0}ms (${b.n} coins, ${Math.round(media.length / 1024)} KB)`);
    return { media, mediaType: "animation", ext: "mp4", still: stillPng };
  } catch (e) {
    log.warn(`[lumen] ${o && o.template} render failed after ${Date.now() - t0}ms: ${e.message}`);
    return null;
  } finally {
    if (file) fss.promises.unlink(file).catch(() => {});
  }
}

module.exports = {
  IDS,
  TEMPLATES,
  OUT_W,
  OUT_H,
  FPS,
  SECONDS,
  isTemplate,
  countOf,
  labelOf,
  buttonOf,
  still,
  render,
  available: () => Boolean(kit.canvasLib() && ffmpegPath()),
  _internals: { frames, board, prepare },
};
