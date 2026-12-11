"use strict";
/**
 * PODIUM — the animated Top-Gainers board (2026-12).
 *
 * "saya ingin vidio animasi premium". ✨ Lumen (a dark table with thin bars) was
 * rejected as "looks shit": it was the terminal-style board the operator had
 * already turned down before 💠 Prism. Three concepts were drawn as stills
 * (Podium, Ascend, Velocity); this is Podium, animated.
 *
 * What it looks like (16:9):
 *   • a stage in Dexvra blue under three spotlights, a haze of dust in the light;
 *   • the TOP THREE as 3D coins (the token's own logo on the face, the Dexvra gem
 *     on the back) standing on lit glass pedestals; the leader's pedestal is the
 *     tallest and in the middle. Each pedestal is the token's plaque: rank,
 *     ticker, the gain, price · MC;
 *   • ranks 4–10 as a rail of glass tiles along the foot;
 *   • the header: the Dexvra mark, TOP N GAINERS, 24H CHANGE · the date.
 *
 * How it moves (8 s loop, 24 fps; FRAME 0 IS THE FULL BOARD — Telegram's
 * thumbnail, the X still and the admin preview's first look):
 *   always        the spotlights sweep, the glows breathe, dust rises through the
 *                 light, the coins float and sway, a light runs round every
 *                 pedestal's rim, the camera breathes in — all in WHOLE cycles
 *   hold          the leader's coin turns a full circle (the gem on its back
 *                 catches the light), then the two beside it; a shine crosses
 *                 the leader's gain; a light runs along the rail
 *   exit  .64–.71 the coins lift off and fade, the pedestals sink into the floor,
 *                 the rail drops away
 *   enter .72–.98 the pedestals rise (3, 2, then 1), each coin drops in spinning
 *                 and LANDS with a flash and a ring of light, the plaques write
 *                 themselves and every gain counts up to its figure; the rail
 *                 tiles rise in one by one
 *
 * The rules every gainers board keeps (gainersPrism.js states them too):
 *   • render NEVER throws — a failure resolves null and the caller posts nothing;
 *   • no number is invented: a missing figure is left out, the % is fmtPct (the
 *     caption's own formatter), and a count-up only ever settles ON that figure;
 *   • 📈 off removes every %, 🏦 / 💲 off the cap / price — decided once, on copies;
 *   • 🏦 MC on means EVERY card prints its cap, the rail included, and so does
 *     the price.
 */
const fss = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const kit = require("./helpers/canvasKit");
const { toSendBuffer } = require("./helpers/encodeImage");
const { fmtCap, fmtPrice, fmtPct } = require("./helpers/format");
const log = require("./helpers/logger");

const { F, roundRect, drawBrandMark, drawGem, hexA } = kit;

// ── geometry (design space 1920×1080, drawn at 1600×900 through K) ──────────
const DW = 1920;
const DH = 1080;
const OUT_W = 1600;
const OUT_H = 900;
const K = OUT_W / DW;
const M = 96;

// ── timeline ────────────────────────────────────────────────────────────────
const FPS = 24;
const SECONDS = 8;
const HOLD_END = 0.64;
const EXIT_END = 0.71;
const TAU = Math.PI * 2;
// Each podium place's entrance: the pedestal rises, the coin drops and lands,
// the plaque writes itself. Index = place (0 leads). Everything is over by .98.
const ENTER = [
  { rise: [0.76, 0.85], drop: [0.84, 0.92], plaque: [0.9, 0.955] },
  { rise: [0.72, 0.8], drop: [0.79, 0.86], plaque: [0.85, 0.9] },
  { rise: [0.74, 0.82], drop: [0.81, 0.88], plaque: [0.87, 0.92] },
];
const DROP = 360; // how far above its pedestal a coin starts its drop
const FLASH = 0.055; // how long a landing's flash lasts (loop fraction)
const SPIN = [[0.1, 0.27], [0.3, 0.43], [0.38, 0.51]]; // a full turn each, in the hold
const GAIN_SHINE = [0.3, 0.44];
const RAIL_SWEEP = [0.44, 0.6];
const RAIL_ENTER = 0.84; // tile j enters at RAIL_ENTER + j * RAIL_STAGGER
const RAIL_STAGGER = 0.011;
const RAIL_DUR = 0.07;

// ── palette: Dexvra blue ────────────────────────────────────────────────────
const INK = "#F4F8FF";
const SOFT = "#9FB4D8";
const DIM = "#7F95BD";
const LABEL = "#8FC8FF";

const TEMPLATES = {};
const IDS = [];
for (let n = 1; n <= 10; n++) {
  const id = `podium${n}`;
  IDS.push(id);
  TEMPLATES[id] = { n, label: `👑 Podium Top ${n}`, button: `👑${n}` };
}

// ── small helpers ───────────────────────────────────────────────────────────
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const seg = (u, [a, b]) => clamp01((u - a) / (b - a));
const easeOut = (t) => 1 - Math.pow(1 - t, 3);
const easeIn = (t) => t * t * t;
const easeIO = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeBack = (t) => {
  const c1 = 1.4, c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};
const font = (w, px, fam) => `${w} ${px}px ${fam}`;

/** kit.roundRect BEGINS a path; this one ADDS to the current one (several rects, one clip). */
function rrAdd(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function tracked(ctx, x, y, text, tr, align = "left") {
  const chars = [...String(text)];
  const ws = chars.map((ch) => ctx.measureText(ch).width);
  const total = ws.reduce((a, b) => a + b, 0) + tr * Math.max(0, chars.length - 1);
  let cx = align === "center" ? x - total / 2 : align === "right" ? x - total : x;
  const prev = ctx.textAlign;
  ctx.textAlign = "left";
  chars.forEach((ch, i) => { ctx.fillText(ch, cx, y); cx += ws[i] + tr; });
  ctx.textAlign = prev;
  return total;
}

/** The largest size ≤ `size` (and ≥ `min`) at which `text` fits `maxW`; cut with … past the floor. */
function fitTo(ctx, text, maxW, w, size, min, fam) {
  let s = size;
  ctx.font = font(w, s, fam);
  while (s > min && ctx.measureText(text).width > maxW) { s -= 1; ctx.font = font(w, s, fam); }
  const chars = [...String(text)];
  let out = text;
  while (chars.length > 2 && ctx.measureText(out).width > maxW) { chars.pop(); out = chars.join("") + "…"; }
  return { text: out, size: s };
}

function glow(ctx, x, y, r, col, a, sy = 1) {
  if (a <= 0.002) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, sy);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
  g.addColorStop(0, hexA(col, a));
  g.addColorStop(1, hexA(col, 0));
  ctx.fillStyle = g;
  ctx.fillRect(-r, -r, r * 2, r * 2);
  ctx.restore();
}

function gainGrad(ctx, x0, y0, x1, y1) {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  g.addColorStop(0, "#F2F9FF");
  g.addColorStop(0.45, "#8FD3FF");
  g.addColorStop(1, "#3B82FF");
  return g;
}

function metaOf(c) {
  const parts = [];
  if (c.price > 0) parts.push(fmtPrice(c.price));
  if (c.mcap > 0) parts.push(`MC ${fmtCap(c.mcap)}`);
  return parts.join("  ·  ");
}

// ── layout ──────────────────────────────────────────────────────────────────
// `place` 0 is the leader. Pedestals are drawn back to front: the sides first.
function layoutFor(n) {
  if (n === 1) {
    return { floorY: 880, rail: null, slots: [{ place: 0, cx: 960, top: 600, rx: 300, r: 160, sway: 0.2 }] };
  }
  if (n === 2) {
    return {
      floorY: 860,
      rail: null,
      slots: [
        { place: 1, cx: 1250, top: 660, rx: 220, r: 104, sway: -0.5 },
        { place: 0, cx: 780, top: 600, rx: 270, r: 142, sway: 0.24 },
      ],
    };
  }
  const big = n === 3;
  const floorY = big ? 860 : 770;
  const slots = [
    { place: 1, cx: big ? 560 : 590, top: big ? 690 : 600, rx: big ? 220 : 210, r: big ? 102 : 94, sway: 0.55 },
    { place: 2, cx: big ? 1360 : 1330, top: big ? 716 : 628, rx: big ? 212 : 200, r: big ? 98 : 90, sway: -0.55 },
    { place: 0, cx: 960, top: big ? 630 : 552, rx: big ? 262 : 250, r: big ? 140 : 132, sway: 0.22 },
  ];
  let rail = null;
  if (n > 3) {
    const k = n - 3, gap = 14, H = 150;
    const W = Math.min(k <= 3 ? 340 : 280, (1728 - gap * (k - 1)) / k);
    const total = W * k + gap * (k - 1);
    rail = { x0: 960 - total / 2, y: 880, W, H, gap };
  }
  return { floorY, slots, rail };
}

// ── prerendered layers ──────────────────────────────────────────────────────
function sprite(cv, w, h, draw) {
  const c = cv.createCanvas(Math.max(1, Math.ceil(w)), Math.max(1, Math.ceil(h)));
  draw(c.getContext("2d"));
  return c;
}

/** The static stage: sky, haze, the floor. Drawn at OUTPUT size. */
function stageSprite(cv, floorY) {
  return sprite(cv, OUT_W, OUT_H, (ctx) => {
    ctx.scale(K, K);
    const bg = ctx.createLinearGradient(0, 0, 0, DH);
    bg.addColorStop(0, "#030817");
    bg.addColorStop(0.6, "#061533");
    bg.addColorStop(1, "#02050D");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, DW, DH);
    const fl = ctx.createLinearGradient(0, floorY - 40, 0, DH);
    fl.addColorStop(0, "rgba(10,24,60,0)");
    fl.addColorStop(0.15, "rgba(8,20,52,.8)");
    fl.addColorStop(1, "rgba(2,5,13,1)");
    ctx.fillStyle = fl;
    ctx.fillRect(0, floorY - 40, DW, DH);
  });
}

/** One soft cone of light, pointing DOWN from (W/2, 0), LEN long — drawn OPAQUE on black
 *  and added to the frame with "lighter". A sprite of faint semi-transparent slivers
 *  stores colours at alpha 2–6/255, and un-premultiplying those quantised values
 *  printed green and magenta bands across every beam. Light ADDS, so it is added. */
const CONE_W = 640;
const CONE_LEN = 1000;
function coneSprite(cv) {
  return sprite(cv, CONE_W, CONE_LEN, (ctx) => {
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, CONE_W, CONE_LEN);
    const half = CONE_W / 2;
    // row by row: a soft-edged band whose width opens with the distance and whose
    // light falls off along it
    for (let y = 0; y < CONE_LEN; y += 2) {
      const t = y / CONE_LEN;
      const w = 46 + (half - 46) * t;
      const fall = Math.pow(1 - t, 1.6) * (0.35 + 0.65 * Math.min(1, t * 6));
      const g = ctx.createLinearGradient(half - w, 0, half + w, 0);
      const c = (k) => `rgb(${Math.round(88 * fall * k)},${Math.round(130 * fall * k)},${Math.round(188 * fall * k)})`;
      g.addColorStop(0, c(0));
      g.addColorStop(0.25, c(0.45));
      g.addColorStop(0.5, c(1));
      g.addColorStop(0.75, c(0.45));
      g.addColorStop(1, c(0));
      ctx.fillStyle = g;
      ctx.fillRect(half - w, y, w * 2, 2);
    }
    // a little noise so the soft falloff does not band once encoded
    const img = ctx.getImageData(0, 0, CONE_W, CONE_LEN);
    const d = img.data;
    let seed = 99991;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 2] === 0) continue;
      seed = (seed * 16807) % 2147483647;
      const n = (seed / 2147483647) * 3 - 1.5;
      d[i] = Math.max(0, d[i] + n); d[i + 1] = Math.max(0, d[i + 1] + n); d[i + 2] = Math.max(0, d[i + 2] + n);
    }
    ctx.putImageData(img, 0, 0);
  });
}

function vignetteSprite(cv) {
  return sprite(cv, OUT_W, OUT_H, (ctx) => {
    ctx.scale(K, K);
    const vg = ctx.createRadialGradient(960, 540, 650, 960, 540, 1250);
    vg.addColorStop(0, "rgba(0,0,0,0)");
    vg.addColorStop(1, "rgba(0,0,0,.5)");
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, DW, DH);
  });
}

// ── build: everything that does not move with the clock ─────────────────────
function build(cv, list, { dateText = "", showPct = true }) {
  const n = list.length;
  const L = layoutFor(n);
  const scratch = cv.createCanvas(4, 4).getContext("2d");
  const max = Math.max(...list.map((c) => Number(c.pct) || 0), 0);
  const slots = L.slots.map((s) => {
    const c = list[s.place];
    const lead = s.place === 0;
    const tick = fitTo(scratch, `$${String(c.symbol || "").replace(/^\$/, "")}`, s.rx * 1.7, 700, lead ? 40 : 30, 18, F.d7);
    const meta = metaOf(c);
    const metaFit = meta ? fitTo(scratch, meta, s.rx * 1.75, 600, lead ? 17 : 15, 11, F.m6) : null;
    return { ...s, c, lead, tick, metaFit };
  });
  const rail = L.rail
    ? list.slice(3).map((c, j) => {
      const x = L.rail.x0 + j * (L.rail.W + L.rail.gap);
      const tick = fitTo(scratch, `$${String(c.symbol || "").replace(/^\$/, "")}`, L.rail.W - 96, 700, 22, 13, F.d7);
      const meta = metaOf(c);
      const metaFit = meta ? fitTo(scratch, meta, L.rail.W - 36, 600, 15, 12, F.m6) : null;
      return { c, j, x, tick, metaFit };
    })
    : [];
  let seed = 20261211;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const dust = Array.from({ length: 110 }, () => ({
    x: 520 + rnd() * 880,
    y: 90 + rnd() * (L.floorY - 140),
    r: 0.6 + rnd() * 1.9,
    a: 0.12 + rnd() * 0.4,
    k: 1 + Math.floor(rnd() * 2), // whole rises per loop
    ph: rnd(),
    sw: 6 + rnd() * 14,
  }));
  return {
    n, max, list, slots, rail, railGeom: L.rail, floorY: L.floorY, dust,
    dateText: String(dateText || "").toUpperCase(),
    showPct,
    stage: stageSprite(cv, L.floorY),
    cone: coneSprite(cv),
    vignette: vignetteSprite(cv),
  };
}

// ── the coin ────────────────────────────────────────────────────────────────
/** A coin at `turn` radians round its vertical axis: the logo face, or the Dexvra gem on its back. */
function drawCoin(ctx, c, cx, cy, r, turn, alpha = 1) {
  if (alpha <= 0.01) return;
  const a = ((turn % TAU) + TAU) % TAU;
  const cos = Math.cos(a);
  const sx = Math.max(0.035, Math.abs(cos));
  const back = cos < 0;
  const thick = r * 0.2;
  const off = thick * Math.abs(Math.sin(a));
  const side = Math.sin(a) >= 0 ? 1 : -1;
  ctx.save();
  ctx.globalAlpha = alpha;
  if (off > 0.5) {
    const ex = cx - side * off;
    const eg = ctx.createLinearGradient(0, cy - r, 0, cy + r);
    eg.addColorStop(0, "#9CC2FF");
    eg.addColorStop(0.5, "#2C55B4");
    eg.addColorStop(1, "#0D2054");
    ctx.fillStyle = eg;
    ctx.beginPath();
    ctx.ellipse(ex, cy, r * sx, r, 0, 0, TAU);
    ctx.fill();
    ctx.fillRect(Math.min(ex, cx), cy - r, Math.abs(cx - ex), r * 2);
    ctx.strokeStyle = "rgba(10,25,70,.4)";
    ctx.lineWidth = 1.3;
    for (let i = -9; i <= 9; i++) {
      const yy = cy + (r * i) / 10;
      ctx.beginPath(); ctx.moveTo(Math.min(ex, cx), yy); ctx.lineTo(Math.max(ex, cx), yy); ctx.stroke();
    }
  }
  const rg = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
  rg.addColorStop(0, "#D6E8FF");
  rg.addColorStop(0.45, "#4277E0");
  rg.addColorStop(1, "#0B1E4A");
  ctx.fillStyle = rg;
  ctx.beginPath(); ctx.ellipse(cx, cy, r * sx, r, 0, 0, TAU); ctx.fill();
  const fr = r * 0.86;
  ctx.save();
  ctx.beginPath(); ctx.ellipse(cx, cy, fr * sx, fr, 0, 0, TAU); ctx.clip();
  ctx.translate(cx, cy);
  ctx.scale(back ? -sx : sx, 1);
  if (back) {
    const bg = ctx.createRadialGradient(0, -fr * 0.3, 0, 0, 0, fr);
    bg.addColorStop(0, "#1A3A8A");
    bg.addColorStop(1, "#050E28");
    ctx.fillStyle = bg;
    ctx.fillRect(-fr, -fr, fr * 2, fr * 2);
    drawGem(ctx, -fr * 0.62, -fr * 0.66, fr * 1.24);
  } else if (c.img) {
    kit.drawLogoDisc(ctx, c.img, 0, 0, fr, { backdrop: "#0A1636" });
  } else {
    const fg = ctx.createLinearGradient(-fr, -fr, fr, fr);
    fg.addColorStop(0, "#1B3E8F");
    fg.addColorStop(1, "#071431");
    ctx.fillStyle = fg;
    ctx.fillRect(-fr, -fr, fr * 2, fr * 2);
    ctx.fillStyle = "#DCEBFF";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = font(700, fr * 0.72, F.d7);
    ctx.fillText([...String(c.symbol || "?").replace(/^\$/, "")].slice(0, 2).join("").toUpperCase(), 0, fr * 0.05);
  }
  ctx.restore();
  ctx.save();
  ctx.beginPath(); ctx.ellipse(cx, cy, r * sx, r, 0, 0, TAU); ctx.clip();
  const gl = ctx.createLinearGradient(cx - r, cy - r, cx + r * 0.2, cy + r * 0.4);
  gl.addColorStop(0, "rgba(255,255,255,.30)");
  gl.addColorStop(0.45, "rgba(255,255,255,.04)");
  gl.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = gl;
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  ctx.restore();
  ctx.strokeStyle = "rgba(220,235,255,.55)";
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.ellipse(cx, cy, fr * sx, fr, 0, 0, TAU); ctx.stroke();
  ctx.restore();
}

function star(ctx, x, y, s, a) {
  if (a <= 0.01) return;
  ctx.save();
  ctx.globalAlpha = a;
  ctx.fillStyle = "#F2F9FF";
  ctx.beginPath();
  ctx.moveTo(x, y - s); ctx.quadraticCurveTo(x, y, x + s, y); ctx.quadraticCurveTo(x, y, x, y + s);
  ctx.quadraticCurveTo(x, y, x - s, y); ctx.quadraticCurveTo(x, y, x, y - s);
  ctx.fill();
  glow(ctx, x, y, s * 2.2, "#BFE2FF", 0.5 * a);
  ctx.restore();
}

// ── the pedestal ────────────────────────────────────────────────────────────
function drawPedestal(ctx, s, top, floorY, u, a) {
  const { cx, rx, lead } = s;
  const ry = rx * 0.2;
  if (a <= 0.01) return;
  ctx.save();
  ctx.globalAlpha = a;
  if (floorY - top > 2) {
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(cx, floorY, rx, ry, 0, 0, Math.PI);
    ctx.lineTo(cx - rx, top);
    ctx.ellipse(cx, top, rx, ry, 0, Math.PI, 0, true);
    ctx.closePath();
    const bg = ctx.createLinearGradient(cx - rx, 0, cx + rx, 0);
    bg.addColorStop(0, "#08142F");
    bg.addColorStop(0.28, lead ? "#1B3F94" : "#14306F");
    bg.addColorStop(0.5, lead ? "#2A5BC9" : "#1E428F");
    bg.addColorStop(0.72, lead ? "#16357D" : "#112960");
    bg.addColorStop(1, "#050C1E");
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.clip();
    const vg = ctx.createLinearGradient(0, top, 0, floorY + ry);
    vg.addColorStop(0, "rgba(160,210,255,.18)");
    vg.addColorStop(0.3, "rgba(0,0,0,0)");
    vg.addColorStop(1, "rgba(0,0,0,.45)");
    ctx.fillStyle = vg;
    ctx.fillRect(cx - rx, top - ry, rx * 2, floorY - top + ry * 2);
    // a soft vertical sheen drifting across the body, once a loop
    const sx = cx - rx + ((u + (lead ? 0 : 0.37)) % 1) * rx * 2.6 - rx * 0.3;
    const sh = ctx.createLinearGradient(sx - 60, 0, sx + 60, 0);
    sh.addColorStop(0, "rgba(170,215,255,0)");
    sh.addColorStop(0.5, "rgba(170,215,255,.07)");
    sh.addColorStop(1, "rgba(170,215,255,0)");
    ctx.fillStyle = sh;
    ctx.fillRect(sx - 60, top - ry, 120, floorY - top + ry * 2);
    ctx.strokeStyle = hexA("#5FB0FF", 0.55);
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(cx, floorY - 14, rx, ry, 0, 0, Math.PI); ctx.stroke();
    ctx.restore();
  }
  ctx.beginPath(); ctx.ellipse(cx, top, rx, ry, 0, 0, TAU);
  const tg = ctx.createRadialGradient(cx, top, 0, cx, top, rx);
  tg.addColorStop(0, lead ? "#5C9BFF" : "#3F78E0");
  tg.addColorStop(1, "#122C6A");
  ctx.fillStyle = tg;
  ctx.fill();
  ctx.strokeStyle = hexA("#BFE2FF", 0.85);
  ctx.lineWidth = 2.2;
  ctx.stroke();
  ctx.strokeStyle = hexA("#7CC0FF", 0.35);
  ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.ellipse(cx, top, rx * 0.82, ry * 0.82, 0, 0, TAU); ctx.stroke();
  // a light running round the rim, once a loop
  const head = TAU * u + (lead ? 0 : s.place * 2.1);
  ctx.lineCap = "round";
  for (let i = 0; i < 16; i++) {
    const a0 = head - 0.9 + (0.9 * i) / 16;
    ctx.strokeStyle = `rgba(215,238,255,${0.85 * Math.pow((i + 1) / 16, 2)})`;
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.ellipse(cx, top, rx, ry, 0, a0, a0 + 0.9 / 16 + 0.01); ctx.stroke();
  }
  ctx.restore();
}

// ── the clock: where each thing is at loop position u ───────────────────────
function pedestalRise(place, u) {
  if (u < HOLD_END) return 1;
  if (u < EXIT_END) return 1 - easeIn(seg(u, [HOLD_END, EXIT_END]));
  const w = ENTER[place].rise;
  if (u < w[0]) return 0;
  return easeBack(seg(u, w));
}

/** { dy, alpha, spin } for a place's coin. */
function coinState(place, u) {
  if (u < HOLD_END) {
    const w = SPIN[place];
    return { dy: 0, alpha: 1, spin: TAU * easeIO(seg(u, w)) };
  }
  if (u < EXIT_END) {
    const t = easeIn(seg(u, [HOLD_END, EXIT_END - 0.01]));
    return { dy: -150 * t, alpha: 1 - t, spin: Math.PI * t };
  }
  const w = ENTER[place].drop;
  if (u < w[0]) return { dy: -DROP, alpha: 0, spin: 0 };
  const t = seg(u, w);
  const e = easeOut(t);
  return { dy: -DROP * (1 - e), alpha: clamp01(t * 4), spin: 2 * TAU * (1 - e) };
}

/** How far into its landing flash a place is: 0 (none) … 1 (just landed). */
function flashOf(place, u) {
  const land = ENTER[place].drop[1];
  const dt = u - land;
  if (dt < 0 || dt > FLASH) return 0;
  return 1 - dt / FLASH;
}

/** 0 … 1: how written the plaque is (alpha and the count-up). */
function plaqueOf(place, u) {
  if (u < HOLD_END) return 1;
  if (u < EXIT_END) return 1 - seg(u, [HOLD_END, HOLD_END + 0.015]);
  return easeOut(seg(u, ENTER[place].plaque));
}

function railOf(j, u) {
  if (u < HOLD_END) return 1;
  if (u < EXIT_END) return 1 - easeIn(seg(u, [HOLD_END, EXIT_END - 0.01]));
  const a = RAIL_ENTER + j * RAIL_STAGGER;
  return easeOut(seg(u, [a, a + RAIL_DUR]));
}

/** The % a count-up shows at progress k: the real figure once settled, never past it. */
function countLabel(c, k, u) {
  if (!c.pctLabel) return "";
  if (k >= 0.999 || u < EXIT_END) return c.pctLabel;
  return fmtPct((Number(c.pct) || 0) * k);
}

// ── compose one frame ───────────────────────────────────────────────────────
function compose(ctx, B, u) {
  u = ((u % 1) + 1) % 1;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.drawImage(B.stage, 0, 0);
  // the camera breathes in a little, and back, once a loop
  const cam = 1 + 0.012 * (1 - Math.cos(TAU * u)) / 2;
  const tx = (DW / 2) * (1 - cam), ty = (DH * 0.55) * (1 - cam);
  ctx.setTransform(K * cam, 0, 0, K * cam, tx * K, ty * K);

  const breathe = 0.85 + 0.15 * Math.sin(TAU * u);
  glow(ctx, 960, 470, 760, "#2059E0", 0.32 * breathe);
  glow(ctx, 960, B.floorY, 900, "#1C4BD0", 0.3, 0.22);

  // spotlights: two sweeping in from the corners, one straight down on the leader
  const lead = B.slots.find((s) => s.lead);
  const tgtY = lead.top + 80;
  const beams = [
    { x0: 240, y0: -60, x1: lead.cx - 60 + 150 * Math.sin(TAU * u), y1: tgtY, a: 1 },
    { x0: 1680, y0: -60, x1: lead.cx + 60 - 150 * Math.sin(TAU * u + 1.1), y1: tgtY, a: 1 },
    { x0: lead.cx, y0: -80, x1: lead.cx, y1: tgtY, a: 1.25 * breathe },
  ];
  for (const b of beams) {
    const ang = Math.atan2(b.y1 - b.y0, b.x1 - b.x0) - Math.PI / 2;
    const len = Math.hypot(b.x1 - b.x0, b.y1 - b.y0);
    ctx.save();
    ctx.translate(b.x0, b.y0);
    ctx.rotate(ang);
    ctx.scale(0.85, len / CONE_LEN);
    ctx.globalAlpha = Math.min(1, b.a);
    ctx.globalCompositeOperation = "lighter";
    ctx.drawImage(B.cone, -CONE_W / 2, 0);
    ctx.restore();
  }
  // dust rising through the light (whole rises per loop, so the loop is exact)
  const span = B.floorY - 140;
  for (const d of B.dust) {
    const y = 90 + ((((d.y - 90) - u * d.k * span) % span) + span) % span;
    const x = d.x + d.sw * Math.sin(TAU * (u * d.k + d.ph));
    const tw = 0.6 + 0.4 * Math.sin(TAU * (2 * u + d.ph));
    ctx.fillStyle = hexA("#CFE6FF", d.a * tw);
    ctx.beginPath(); ctx.arc(x, y, d.r, 0, TAU); ctx.fill();
  }
  // the floor's pool of light
  glow(ctx, 960, B.floorY, 620, "#3C8CFF", 0.35 * breathe, 0.16);

  // the podium
  for (const s of B.slots) {
    const rise = pedestalRise(s.place, u);
    const fullH = B.floorY - s.top;
    const top = B.floorY - fullH * rise;
    drawPedestal(ctx, s, top, B.floorY, u, 1);
    glow(ctx, s.cx, top, s.rx * 0.8, "#8CC8FF", (s.lead ? 0.45 : 0.3) * clamp01(rise * 2), 0.2);
    // the coin
    const st = coinState(s.place, u);
    const bob = 7 * Math.sin(TAU * (2 * u + s.place * 0.31));
    const sway = 0.14 * Math.sin(TAU * (u + s.place * 0.27));
    const cy = s.top - s.r - 14 + bob + st.dy;
    if (s.lead) glow(ctx, s.cx, cy, 300, "#5AA6FF", 0.4 * st.alpha);
    else glow(ctx, s.cx, cy, 200, "#5AA6FF", 0.22 * st.alpha);
    drawCoin(ctx, s.c, s.cx, cy, s.r, s.sway + sway + st.spin, st.alpha);
    // a glint on the rim
    const gt = Math.pow(Math.max(0, Math.sin(TAU * (u * 2 + s.place * 0.23))), 24);
    star(ctx, s.cx + s.r * 0.62, cy - s.r * 0.68, s.lead ? 16 : 11, gt * st.alpha);
    // the landing: a flash and a ring across the pedestal top
    const fk = flashOf(s.place, u);
    if (fk > 0) {
      const ry = s.rx * 0.2;
      const grow = 1 - fk;
      ctx.save();
      ctx.globalAlpha = fk;
      ctx.strokeStyle = "rgba(210,236,255,.9)";
      ctx.lineWidth = 3 + 4 * fk;
      ctx.beginPath(); ctx.ellipse(s.cx, s.top, s.rx * (0.5 + 0.9 * grow), ry * (0.5 + 0.9 * grow), 0, 0, TAU); ctx.stroke();
      ctx.restore();
      glow(ctx, s.cx, s.top - s.r * 0.5, s.r * 3, "#BFE2FF", 0.55 * fk);
      if (s.lead) {
        const w = 1100 * (0.4 + 0.6 * grow);
        const g = ctx.createLinearGradient(s.cx - w, 0, s.cx + w, 0);
        g.addColorStop(0, "rgba(140,200,255,0)");
        g.addColorStop(0.5, `rgba(235,246,255,${0.8 * fk})`);
        g.addColorStop(1, "rgba(140,200,255,0)");
        ctx.fillStyle = g;
        ctx.fillRect(s.cx - w, cy - 3, w * 2, 6);
      }
    }
    // the plaque
    const pk = plaqueOf(s.place, u);
    if (pk > 0.01 && rise > 0.98) drawPlaque(ctx, B, s, pk, u);
  }

  // the rail
  for (const t of B.rail) {
    const k = railOf(t.j, u);
    if (k > 0.01) drawTile(ctx, B, t, k, u);
  }
  if (B.rail.length && u >= RAIL_SWEEP[0] && u < RAIL_SWEEP[1]) railSweep(ctx, B, seg(u, RAIL_SWEEP));

  // the header and the vignette do not move with the camera
  ctx.setTransform(K, 0, 0, K, 0, 0);
  drawHeader(ctx, B);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.drawImage(B.vignette, 0, 0);
}

function drawPlaque(ctx, B, s, k, u) {
  const ry = s.rx * 0.2;
  const y0 = s.top + ry + (s.lead ? 46 : 36);
  const c = s.c;
  ctx.save();
  ctx.globalAlpha = k;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  const lift = 12 * (1 - k);
  ctx.font = font(700, s.lead ? 17 : 15, F.m7);
  ctx.fillStyle = LABEL;
  tracked(ctx, s.cx, y0 + lift, s.lead ? "01 · TOP GAINER" : String(s.place + 1).padStart(2, "0"), 4, "center");
  ctx.font = font(700, s.tick.size, F.d7);
  ctx.fillStyle = INK;
  ctx.fillText(s.tick.text, s.cx, y0 + (s.lead ? 44 : 34) + lift);
  let metaY = y0 + (s.lead ? 72 : 58);
  if (B.showPct && c.pctLabel) {
    const label = countLabel(c, k, u);
    const px = s.lead ? 64 : 42;
    ctx.font = font(700, px, F.d7);
    const w = ctx.measureText(label).width;
    const fy = y0 + (s.lead ? 112 : 80) + lift;
    ctx.fillStyle = gainGrad(ctx, s.cx - w / 2, fy - px, s.cx + w / 2, fy);
    ctx.fillText(label, s.cx, fy);
    // a shine across the leader's gain (hold only) — in the glyphs, never a box
    if (s.lead && u >= GAIN_SHINE[0] && u < GAIN_SHINE[1]) {
      const t = seg(u, GAIN_SHINE);
      const bx = s.cx - w / 2 - 140 + (w + 280) * easeIO(t);
      const g = ctx.createLinearGradient(bx - 90, 0, bx + 90, 0);
      g.addColorStop(0, "rgba(255,255,255,0)");
      g.addColorStop(0.5, `rgba(255,255,255,${0.9 * Math.sin(Math.PI * t)})`);
      g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = g;
      ctx.fillText(label, s.cx, fy);
    }
    metaY = y0 + (s.lead ? 146 : 108);
  }
  if (s.metaFit) {
    ctx.font = font(600, s.metaFit.size, F.m6);
    ctx.fillStyle = SOFT;
    ctx.fillText(s.metaFit.text, s.cx, metaY + lift);
  }
  ctx.restore();
}

function drawTile(ctx, B, t, k, u) {
  const { W, H, y } = B.railGeom;
  const x = t.x;
  const yy = y + 70 * (1 - k);
  ctx.save();
  ctx.globalAlpha = k;
  roundRect(ctx, x, yy, W, H, 18);
  const g = ctx.createLinearGradient(0, yy, 0, yy + H);
  g.addColorStop(0, "rgba(40,80,170,.34)");
  g.addColorStop(1, "rgba(8,18,44,.6)");
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = "rgba(140,190,255,.28)";
  ctx.lineWidth = 1.4;
  ctx.stroke();
  const hl = ctx.createLinearGradient(x, 0, x + W, 0);
  hl.addColorStop(0, "rgba(150,210,255,0)");
  hl.addColorStop(0.5, "rgba(150,210,255,.8)");
  hl.addColorStop(1, "rgba(150,210,255,0)");
  ctx.strokeStyle = hl;
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(x + 20, yy + 1); ctx.lineTo(x + W - 20, yy + 1); ctx.stroke();
  ctx.restore();
  const sway = 0.25 * Math.sin(TAU * (u + t.j * 0.13));
  drawCoin(ctx, t.c, x + 44, yy + 48, 26, sway, k);
  ctx.save();
  ctx.globalAlpha = k;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.font = font(700, 15, F.m7);
  ctx.fillStyle = "#6F8FC8";
  tracked(ctx, x + 82, yy + 38, String(t.j + 4).padStart(2, "0"), 3);
  ctx.font = font(700, t.tick.size, F.d7);
  ctx.fillStyle = INK;
  ctx.fillText(t.tick.text, x + 82, yy + 66);
  if (B.showPct && t.c.pctLabel) {
    const label = countLabel(t.c, k, u);
    ctx.font = font(700, 30, F.d7);
    ctx.fillStyle = gainGrad(ctx, x + 20, yy + 88, x + W, yy + 120);
    ctx.fillText(label, x + 20, yy + 112);
  }
  if (t.metaFit) {
    ctx.font = font(600, t.metaFit.size, F.m6);
    ctx.fillStyle = SOFT;
    ctx.fillText(t.metaFit.text, x + 20, yy + (B.showPct && t.c.pctLabel ? 136 : 112));
  }
  ctx.restore();
}

/** A light running along the rail, tile to tile (hold only). */
function railSweep(ctx, B, t) {
  const { x0, W, H, y, gap } = B.railGeom;
  const total = B.rail.length * W + (B.rail.length - 1) * gap;
  const bx = x0 - 200 + (total + 400) * easeIO(t);
  const a = Math.sin(Math.PI * t);
  ctx.save();
  ctx.beginPath();
  B.rail.forEach((r) => rrAdd(ctx, r.x, y, W, H, 18));
  ctx.clip();
  const g = ctx.createLinearGradient(bx - 160, 0, bx + 160, 0);
  g.addColorStop(0, "rgba(160,215,255,0)");
  g.addColorStop(0.5, `rgba(160,215,255,${0.16 * a})`);
  g.addColorStop(1, "rgba(160,215,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(bx - 160, y, 320, H);
  ctx.restore();
}

function drawHeader(ctx, B) {
  drawBrandMark(ctx, M, 64, 50);
  ctx.fillStyle = "#EAF2FF";
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.font = font(700, 25, F.d7);
  tracked(ctx, M + 66, 90, "DEXVRA", 8);
  ctx.textBaseline = "alphabetic";
  ctx.font = font(700, 58, F.d7);
  const a = B.n === 1 ? "TOP " : `TOP ${B.n} `, b = B.n === 1 ? "GAINER" : "GAINERS";
  const wa = ctx.measureText(a).width, wb = ctx.measureText(b).width;
  const x0 = 960 - (wa + wb) / 2;
  ctx.fillStyle = INK;
  ctx.fillText(a, x0, 128);
  ctx.fillStyle = gainGrad(ctx, x0 + wa, 80, x0 + wa + wb, 128);
  ctx.fillText(b, x0 + wa, 128);
  ctx.font = font(600, 16, F.m6);
  ctx.fillStyle = DIM;
  tracked(ctx, 960, 166, B.dateText ? `24H CHANGE  ·  ${B.dateText}` : "24H CHANGE", 4, "center");
  ctx.font = font(600, 15, F.m6);
  ctx.fillStyle = "#5A6F9C";
  ctx.textBaseline = "middle";
  tracked(ctx, DW - M, 90, "DEXVRA.IO", 4, "right");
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
    log.warn(`[podium] ${o && o.template} still failed: ${e.message}`);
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

/** Render a Podium board: { media (MP4), mediaType: "animation", ext: "mp4", still (PNG) } or null. Never throws. */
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
    file = path.join(os.tmpdir(), `dexvra-podium-${process.pid}-${Date.now()}-${Math.floor(Math.random() * 1e6)}.mp4`);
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
    log.info(`[podium] ${o.template} rendered in ${Date.now() - t0}ms (${b.n} coins, ${Math.round(media.length / 1024)} KB)`);
    return { media, mediaType: "animation", ext: "mp4", still: stillPng };
  } catch (e) {
    log.warn(`[podium] ${o && o.template} render failed after ${Date.now() - t0}ms: ${e.message}`);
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
  _internals: { frames, board, prepare, compose, countLabel, coinState, pedestalRise, flashOf, plaqueOf, railOf, ENTER, SPIN },
};
