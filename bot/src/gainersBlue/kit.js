"use strict";
/**
 * The shared kit of the 💎 Sapphire set (gainersBlue/): ten animated Top-Gainers
 * designs, one per count, all in Dexvra blue. Everything two designs would
 * otherwise each write their own copy of lives here: the coin, the light, the
 * type, the clock and the header. A second copy of the coin is how two designs
 * come to draw one token two ways.
 *
 * Design space is 1920×1080, drawn at 1600×900 through K. Every design runs the
 * same 8-second loop and the same three phases, so the set reads as one family:
 *   hold   0 → .64   the board, alive (whole-cycle motion only)
 *   exit .64 → .71   it leaves
 *   enter .72 → .98  it builds itself again, the gains counting up
 * FRAME 0 IS THE FULL BOARD (Telegram's thumbnail), and t = 1 draws t = 0.
 */
const kit = require("../helpers/canvasKit");
const { fmtCap, fmtPrice, fmtPct } = require("../helpers/format");

const { F } = kit;

const DW = 1920;
const DH = 1080;
const OUT_W = 1600;
const OUT_H = 900;
const K = OUT_W / DW;
const M = 96;
const TAU = Math.PI * 2;
const FPS = 24;
const SECONDS = 8;
const HOLD_END = 0.64;
const EXIT_END = 0.71;

// ── palette: Dexvra blue ────────────────────────────────────────────────────
const INK = "#F4F8FF";
const SOFT = "#9FB4D8";
const DIM = "#7F95BD";
const LABEL = "#8FC8FF";
const GLOW = "#5AA6FF";

// ── easing and the clock ────────────────────────────────────────────────────
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const seg = (u, [a, b]) => clamp01((u - a) / (b - a));
const lerp = (a, b, t) => a + (b - a) * t;
const easeOut = (t) => 1 - Math.pow(1 - t, 3);
const easeIn = (t) => t * t * t;
const easeIO = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeBack = (t) => {
  const c1 = 1.4, c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};

/**
 * How present a thing is at u: 1 in the hold, fading out over the exit (it is
 * gone by EXIT_END), 0 until its own entrance window `w`, then eased in.
 */
function life(u, w, { exitEnd = EXIT_END - 0.01, ease = easeOut } = {}) {
  if (u < HOLD_END) return 1;
  if (u < EXIT_END) return 1 - easeIn(seg(u, [HOLD_END, exitEnd]));
  return ease(seg(u, w));
}

/** The % a count-up shows: the real figure outside the entrance, never past it. */
function countLabel(c, k, u) {
  if (!c.pctLabel) return "";
  if (k >= 0.999 || u < EXIT_END) return c.pctLabel;
  return fmtPct((Number(c.pct) || 0) * k);
}

// ── type ────────────────────────────────────────────────────────────────────
const font = (w, px, fam) => `${w} ${px}px ${fam}`;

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

const tickerOf = (c) => `$${String(c.symbol || "").replace(/^\$/, "")}`;

/** "price · MC cap", whichever of the two this board may print. "" for neither. */
function metaOf(c) {
  const parts = [];
  if (c.price > 0) parts.push(fmtPrice(c.price));
  if (c.mcap > 0) parts.push(`MC ${fmtCap(c.mcap)}`);
  return parts.join("  ·  ");
}

function gainGrad(ctx, x0, y0, x1, y1) {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  g.addColorStop(0, "#F2F9FF");
  g.addColorStop(0.45, "#8FD3FF");
  g.addColorStop(1, "#3B82FF");
  return g;
}

/** A gain drawn in the gain gradient, with an optional shine crossing it (0 … 1, or null). */
function drawGain(ctx, label, x, y, px, { align = "left", shine = null } = {}) {
  if (!label) return 0;
  ctx.save();
  ctx.font = font(700, px, F.d7);
  ctx.textAlign = align;
  ctx.textBaseline = "alphabetic";
  const w = ctx.measureText(label).width;
  const x0 = align === "center" ? x - w / 2 : align === "right" ? x - w : x;
  ctx.fillStyle = gainGrad(ctx, x0, y - px, x0 + w, y);
  ctx.fillText(label, x, y);
  if (shine != null && shine > 0 && shine < 1) {
    const bx = x0 - 140 + (w + 280) * easeIO(shine);
    const g = ctx.createLinearGradient(bx - 90, 0, bx + 90, 0);
    g.addColorStop(0, "rgba(255,255,255,0)");
    g.addColorStop(0.5, `rgba(255,255,255,${0.9 * Math.sin(Math.PI * shine)})`);
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillText(label, x, y);
  }
  ctx.restore();
  return w;
}

// ── shapes and light ────────────────────────────────────────────────────────
/** kit.roundRect BEGINS a path; this one ADDS to the current one. */
function rrAdd(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function glow(ctx, x, y, r, col, a, sy = 1) {
  if (!(a > 0.002) || !(r > 0)) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, sy);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
  g.addColorStop(0, kit.hexA(col, Math.min(1, a)));
  g.addColorStop(1, kit.hexA(col, 0));
  ctx.fillStyle = g;
  ctx.fillRect(-r, -r, r * 2, r * 2);
  ctx.restore();
}

/** A glass panel: a blue wash, a hairline, a lit top edge. */
function glassPanel(ctx, x, y, w, h, r, { a = 1, lead = false, path = null } = {}) {
  ctx.save();
  ctx.globalAlpha *= a;
  if (path) path(); else kit.roundRect(ctx, x, y, w, h, r);
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, lead ? "rgba(60,110,220,.42)" : "rgba(40,80,170,.34)");
  g.addColorStop(1, "rgba(8,18,44,.62)");
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = lead ? "rgba(170,215,255,.55)" : "rgba(140,190,255,.28)";
  ctx.lineWidth = lead ? 2 : 1.4;
  ctx.stroke();
  if (!path) {
    const hl = ctx.createLinearGradient(x, 0, x + w, 0);
    hl.addColorStop(0, "rgba(150,210,255,0)");
    hl.addColorStop(0.5, "rgba(170,220,255,.85)");
    hl.addColorStop(1, "rgba(150,210,255,0)");
    ctx.strokeStyle = hl;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x + r, y + 1); ctx.lineTo(x + w - r, y + 1); ctx.stroke();
  }
  ctx.restore();
}

/** A four-pointed glint. */
function star(ctx, x, y, s, a) {
  if (!(a > 0.01)) return;
  ctx.save();
  ctx.globalAlpha *= a;
  ctx.fillStyle = "#F2F9FF";
  ctx.beginPath();
  ctx.moveTo(x, y - s); ctx.quadraticCurveTo(x, y, x + s, y); ctx.quadraticCurveTo(x, y, x, y + s);
  ctx.quadraticCurveTo(x, y, x - s, y); ctx.quadraticCurveTo(x, y, x, y - s);
  ctx.fill();
  ctx.restore();
  glow(ctx, x, y, s * 2.2, "#BFE2FF", 0.5 * a);
}

// ── the coin ────────────────────────────────────────────────────────────────
/** A coin at `turn` radians round its vertical axis: the logo face, or the Dexvra gem on its back. */
function drawCoin(ctx, c, cx, cy, r, turn = 0, alpha = 1) {
  if (!(alpha > 0.01) || !(r > 0.5)) return;
  const a = ((turn % TAU) + TAU) % TAU;
  const cos = Math.cos(a);
  const sx = Math.max(0.035, Math.abs(cos));
  const back = cos < 0;
  const thick = r * 0.2;
  const off = thick * Math.abs(Math.sin(a));
  const side = Math.sin(a) >= 0 ? 1 : -1;
  ctx.save();
  ctx.globalAlpha *= alpha;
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
    if (r > 30) {
      ctx.strokeStyle = "rgba(10,25,70,.4)";
      ctx.lineWidth = 1.3;
      for (let i = -9; i <= 9; i++) {
        const yy = cy + (r * i) / 10;
        ctx.beginPath(); ctx.moveTo(Math.min(ex, cx), yy); ctx.lineTo(Math.max(ex, cx), yy); ctx.stroke();
      }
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
    kit.drawGem(ctx, -fr * 0.62, -fr * 0.66, fr * 1.24);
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
  ctx.lineWidth = Math.max(1, r / 60);
  ctx.beginPath(); ctx.ellipse(cx, cy, fr * sx, fr, 0, 0, TAU); ctx.stroke();
  ctx.restore();
}

// ── prerendered layers ──────────────────────────────────────────────────────
function sprite(cv, w, h, draw) {
  const c = cv.createCanvas(Math.max(1, Math.ceil(w)), Math.max(1, Math.ceil(h)));
  draw(c.getContext("2d"));
  return c;
}

/** The deep-blue backdrop at OUTPUT size; `extra(ctx)` draws in design space on top. */
function stageSprite(cv, extra) {
  return sprite(cv, OUT_W, OUT_H, (ctx) => {
    ctx.scale(K, K);
    const bg = ctx.createLinearGradient(0, 0, 0, DH);
    bg.addColorStop(0, "#030817");
    bg.addColorStop(0.6, "#061533");
    bg.addColorStop(1, "#02050D");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, DW, DH);
    if (extra) extra(ctx);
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

/**
 * One soft cone of light pointing DOWN from (W/2, 0), drawn OPAQUE on black and
 * ADDED to the frame (drawCone uses "lighter"). Faint semi-transparent slivers
 * store colours at alpha 2–6/255, and un-premultiplying those printed green and
 * magenta bands across every beam. Light adds, so it is added.
 */
const CONE_W = 640;
const CONE_LEN = 1000;
function coneSprite(cv) {
  return sprite(cv, CONE_W, CONE_LEN, (ctx) => {
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, CONE_W, CONE_LEN);
    const half = CONE_W / 2;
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

/** A cone of light from (x0,y0) to (x1,y1), `wide` its spread, `a` its strength (≤ 1). */
function drawCone(ctx, cone, x0, y0, x1, y1, a = 1, wide = 0.85) {
  if (!(a > 0.01)) return;
  const ang = Math.atan2(y1 - y0, x1 - x0) - Math.PI / 2;
  const len = Math.hypot(x1 - x0, y1 - y0);
  ctx.save();
  ctx.translate(x0, y0);
  ctx.rotate(ang);
  ctx.scale(wide, len / CONE_LEN);
  ctx.globalAlpha = Math.min(1, a);
  ctx.globalCompositeOperation = "lighter";
  ctx.drawImage(cone, -CONE_W / 2, 0);
  ctx.restore();
}

/** Seeded dust: drifting motes that rise a WHOLE number of spans a loop. */
function makeDust(seedIn, n, box) {
  let seed = seedIn;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  return {
    box,
    motes: Array.from({ length: n }, () => ({
      x: box[0] + rnd() * (box[2] - box[0]),
      y: box[1] + rnd() * (box[3] - box[1]),
      r: 0.6 + rnd() * 1.9,
      a: 0.12 + rnd() * 0.4,
      k: 1 + Math.floor(rnd() * 2),
      ph: rnd(),
      sw: 6 + rnd() * 14,
    })),
  };
}

function drawDust(ctx, dust, u, col = "#CFE6FF") {
  const [, y0, , y1] = dust.box;
  const span = y1 - y0;
  for (const d of dust.motes) {
    const y = y0 + ((((d.y - y0) - u * d.k * span) % span) + span) % span;
    const x = d.x + d.sw * Math.sin(TAU * (u * d.k + d.ph));
    const tw = 0.6 + 0.4 * Math.sin(TAU * (2 * u + d.ph));
    ctx.fillStyle = kit.hexA(col, d.a * tw);
    ctx.beginPath(); ctx.arc(x, y, d.r, 0, TAU); ctx.fill();
  }
}

/** A seeded random stream, for layouts that must be the same every render. */
function rng(seedIn) {
  let seed = seedIn;
  return () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
}

// ── the header every design wears ───────────────────────────────────────────
function drawHeader(ctx, B, { align = "center", y = 128 } = {}) {
  kit.drawBrandMark(ctx, M, 64, 50);
  ctx.fillStyle = "#EAF2FF";
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.font = font(700, 25, F.d7);
  tracked(ctx, M + 66, 90, "DEXVRA", 8);
  ctx.textBaseline = "alphabetic";
  ctx.font = font(700, 58, F.d7);
  const a = B.n === 1 ? "TOP " : `TOP ${B.n} `;
  const b = B.n === 1 ? "GAINER" : "GAINERS";
  const wa = ctx.measureText(a).width, wb = ctx.measureText(b).width;
  const x0 = align === "right" ? DW - M - (wa + wb) : 960 - (wa + wb) / 2;
  ctx.fillStyle = INK;
  ctx.fillText(a, x0, y);
  ctx.fillStyle = gainGrad(ctx, x0 + wa, y - 48, x0 + wa + wb, y);
  ctx.fillText(b, x0 + wa, y);
  ctx.font = font(600, 16, F.m6);
  ctx.fillStyle = DIM;
  const sub = B.dateText ? `24H CHANGE  ·  ${B.dateText}` : "24H CHANGE";
  if (align === "right") tracked(ctx, DW - M, y + 38, sub, 4, "right");
  else tracked(ctx, 960, y + 38, sub, 4, "center");
  if (align !== "right") {
    ctx.font = font(600, 15, F.m6);
    ctx.fillStyle = "#5A6F9C";
    ctx.textBaseline = "middle";
    tracked(ctx, DW - M, 90, "DEXVRA.IO", 4, "right");
  }
}

// ── a frame's frame ─────────────────────────────────────────────────────────
/** Draw the backdrop and set the camera: a slow breathe in and back, once a loop. */
function begin(ctx, B, u, { cam = 0.012, cy = 0.55 } = {}) {
  // EVERY piece of context state a design may leave behind is reset here. The
  // still is drawn on a fresh context and the video frames on one the previous
  // frame has used, so a leaked textBaseline (the header leaves "middle") drew
  // the Halo's price line 7px higher in the video than in the thumbnail — and a
  // seam check comparing two LATER frames could not see it.
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.lineCap = "butt";
  ctx.lineJoin = "miter";
  ctx.lineWidth = 1;
  ctx.shadowBlur = 0;
  ctx.shadowColor = "rgba(0,0,0,0)";
  ctx.drawImage(B.stage, 0, 0);
  const s = 1 + cam * (1 - Math.cos(TAU * u)) / 2;
  const tx = (DW / 2) * (1 - s), ty = (DH * cy) * (1 - s);
  ctx.setTransform(K * s, 0, 0, K * s, tx * K, ty * K);
}

/** The header (still — it does not move with the camera) and the vignette. */
function finish(ctx, B, headerOpts) {
  ctx.setTransform(K, 0, 0, K, 0, 0);
  ctx.globalAlpha = 1;
  drawHeader(ctx, B, headerOpts);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(B.vignette, 0, 0);
}

module.exports = {
  kit, F, fmtPct, fmtPrice, fmtCap, begin, finish,
  DW, DH, OUT_W, OUT_H, K, M, TAU, FPS, SECONDS, HOLD_END, EXIT_END,
  INK, SOFT, DIM, LABEL, GLOW,
  clamp01, seg, lerp, easeOut, easeIn, easeIO, easeBack, life, countLabel,
  font, tracked, fitTo, tickerOf, metaOf, gainGrad, drawGain,
  rrAdd, glow, glassPanel, star, drawCoin,
  sprite, stageSprite, vignetteSprite, coneSprite, drawCone, CONE_W, CONE_LEN,
  makeDust, drawDust, rng, drawHeader,
};
