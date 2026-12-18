"use strict";
/**
 * 6 · HIVE — a honeycomb of glass hexagons: the leader in the large middle cell,
 * the other five round it (the top cell is the title's), over a faint comb
 * that fills the whole stage.
 *
 * hold   a light runs round every cell's edge; a wave of light ripples out from
 *        the middle and each cell flares as it passes; the coins turn in turn;
 *        a shine crosses the leader's gain
 * exit   the cells turn a little and shrink to nothing
 * enter  the middle cell springs open, then the others one by one; the gains
 *        count up as each opens
 */
const K = require("../kit");
const { F, TAU } = K;

const C = [960, 566];
const R = 162; // a small cell's circumradius (flat-top)
const R1 = 212; // the middle cell's
const D = 0.866 * (R + R1) + 14;
const SLOTS = [
  { place: 0, x: C[0], y: C[1], r: R1 },
  { place: 1, x: C[0] - D * 0.866, y: C[1] - D * 0.5, r: R },
  { place: 2, x: C[0] + D * 0.866, y: C[1] - D * 0.5, r: R },
  { place: 3, x: C[0] - D * 0.866, y: C[1] + D * 0.5, r: R },
  { place: 4, x: C[0] + D * 0.866, y: C[1] + D * 0.5, r: R },
  { place: 5, x: C[0], y: C[1] + D, r: R },
];
const WAVE = [0.06, 0.34];
const SHINE = [0.36, 0.5];
const spinOf = (p) => [0.1 + p * 0.07, 0.24 + p * 0.07];
const openOf = (p) => (p === 0 ? [0.74, 0.83] : [0.79 + (p - 1) * 0.024, 0.87 + (p - 1) * 0.024]);

function hexPath(ctx, x, y, r, rot = 0) {
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = rot + (i / 6) * TAU;
    const px = x + r * Math.cos(a), py = y + r * Math.sin(a);
    if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
  }
  ctx.closePath();
}

function build(cv, list) {
  const scratch = cv.createCanvas(4, 4).getContext("2d");
  const cells = SLOTS.filter((s) => s.place < list.length).map((s) => {
    const c = list[s.place];
    const lead = s.place === 0;
    const meta = K.metaOf(c);
    const inner = (lead ? 198 : 150) * 1.45; // in the contents' own units (see drawCell)
    return {
      ...s, c, lead,
      tick: K.fitTo(scratch, K.tickerOf(c), inner, 700, lead ? 36 : 25, 14, F.d7),
      metaFit: meta ? K.fitTo(scratch, meta, inner * (lead ? 0.78 : 0.92), 600, lead ? 16 : 13, 10, F.m6) : null,
    };
  });
  const stage = K.stageSprite(cv, (ctx) => {
    ctx.strokeStyle = "rgba(100,150,240,.07)";
    ctx.lineWidth = 1.2;
    const r = 58, w = r * 1.5, h = r * 1.732;
    for (let col = -1; col * w < K.DW + w; col++) {
      for (let row = -1; row * h < K.DH + h; row++) {
        const x = col * w, y = row * h + (col % 2 ? h / 2 : 0);
        hexPath(ctx, x, y, r - 3);
        ctx.stroke();
      }
    }
    const fade = ctx.createRadialGradient(960, 560, 200, 960, 560, 1100);
    fade.addColorStop(0, "rgba(3,8,23,0)");
    fade.addColorStop(1, "rgba(3,8,23,.85)");
    ctx.fillStyle = fade;
    ctx.fillRect(0, 0, K.DW, K.DH);
  });
  return { cells, stage, dust: K.makeDust(6606, 70, [200, 200, 1720, 1020]) };
}

function openK(p, u) {
  if (u < K.HOLD_END) return 1;
  if (u < K.EXIT_END) return 1 - K.easeIn(K.seg(u, [K.HOLD_END, K.EXIT_END - 0.01]));
  return K.easeBack(K.seg(u, openOf(p)));
}

function drawCell(ctx, B, cell, u) {
  const k = openK(cell.place, u);
  if (!(k > 0.01)) return;
  const exiting = u >= K.HOLD_END && u < K.EXIT_END;
  const rot = exiting ? 0.5 * (1 - k) : 0;
  const r = cell.r * k;
  const bob = 4 * Math.sin(TAU * (2 * u + cell.place * 0.19));
  const x = cell.x, y = cell.y + bob;
  // the ripple: how close the wave is to this cell
  let flare = 0;
  if (u >= WAVE[0] && u < WAVE[1]) {
    const front = K.seg(u, WAVE) * 520;
    const dist = Math.hypot(cell.x - C[0], cell.y - C[1]);
    flare = Math.max(0, 1 - Math.abs(front - dist) / 120);
  }
  ctx.save();
  ctx.globalAlpha = K.clamp01(k * 1.5);
  K.glow(ctx, x, y, r * 1.5, K.GLOW, (cell.lead ? 0.42 : 0.24) + 0.35 * flare);
  hexPath(ctx, x, y, r, rot);
  const g = ctx.createLinearGradient(x, y - r, x, y + r);
  g.addColorStop(0, cell.lead ? "rgba(52,104,220,.62)" : "rgba(40,84,190,.5)");
  g.addColorStop(1, "rgba(8,20,50,.78)");
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = `rgba(170,215,255,${(cell.lead ? 0.75 : 0.45) + 0.25 * flare})`;
  ctx.lineWidth = cell.lead ? 2.6 : 1.8;
  ctx.stroke();
  hexPath(ctx, x, y, r * 0.9, rot);
  ctx.strokeStyle = "rgba(140,195,255,.16)";
  ctx.lineWidth = 1.2;
  ctx.stroke();
  // a light running round the edge, once a loop
  const head = (u + cell.place * 0.161) % 1;
  ctx.lineCap = "round";
  for (let i = 0; i < 14; i++) {
    const t0 = head - 0.13 + (0.13 * i) / 14;
    const p0 = edgePoint(x, y, r, rot, t0), p1 = edgePoint(x, y, r, rot, t0 + 0.13 / 14 + 0.002);
    ctx.strokeStyle = `rgba(220,240,255,${0.9 * Math.pow((i + 1) / 14, 2)})`;
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(p0[0], p0[1]); ctx.lineTo(p1[0], p1[1]); ctx.stroke();
  }
  ctx.restore();
  if (!(k > 0.6)) return;
  // contents (scaled with the cell as it opens)
  const s = Math.min(1, k);
  const ck = K.clamp01((k - 0.6) / 0.4);
  ctx.save();
  ctx.globalAlpha = ck;
  ctx.translate(x, y);
  const lead = cell.lead;
  const fit = cell.r / (lead ? 198 : 150); // contents are laid out for a 198 / 150 cell
  ctx.scale(s * fit, s * fit);
  const spin = u < K.HOLD_END ? TAU * K.easeIO(K.seg(u, spinOf(cell.place))) : 0;
  const coinY = lead ? -62 : -54, coinR = lead ? 64 : 42;
  K.drawCoin(ctx, cell.c, 0, coinY, coinR, 0.14 * Math.sin(TAU * (u + cell.place * 0.2)) + spin);
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.font = K.font(700, lead ? 14 : 12, F.m7);
  ctx.fillStyle = K.LABEL;
  K.tracked(ctx, 0, lead ? -142 : -108, lead ? "01 · TOP GAINER" : String(cell.place + 1).padStart(2, "0"), 3, "center");
  ctx.font = K.font(700, cell.tick.size, F.d7);
  ctx.fillStyle = K.INK;
  ctx.fillText(cell.tick.text, 0, lead ? 34 : 14);
  let metaY = lead ? 72 : 42;
  if (B.showPct && cell.c.pctLabel) {
    const gk = u >= K.EXIT_END ? K.clamp01((k - 0.2) / 0.8) : 1;
    const shine = lead && u >= SHINE[0] && u < SHINE[1] ? K.seg(u, SHINE) : null;
    K.drawGain(ctx, K.countLabel(cell.c, gk, u), 0, lead ? 98 : 52, lead ? 60 : 32, { align: "center", shine });
    metaY = lead ? 132 : 78;
  }
  if (cell.metaFit) {
    ctx.font = K.font(600, cell.metaFit.size, F.m6);
    ctx.fillStyle = K.SOFT;
    ctx.fillText(cell.metaFit.text, 0, metaY);
  }
  ctx.restore();
}

/** A point `t` (0 … 1) of the way round a flat-top hexagon's edge. */
function edgePoint(x, y, r, rot, t) {
  const tt = ((t % 1) + 1) % 1;
  const side = Math.floor(tt * 6), f = tt * 6 - side;
  const a0 = rot + (side / 6) * TAU, a1 = rot + ((side + 1) / 6) * TAU;
  return [x + r * K.lerp(Math.cos(a0), Math.cos(a1), f), y + r * K.lerp(Math.sin(a0), Math.sin(a1), f)];
}

function compose(ctx, B, u) {
  K.begin(ctx, B, u);
  const breathe = 0.85 + 0.15 * Math.sin(TAU * u);
  K.glow(ctx, C[0], C[1], 820, "#1D4ED8", 0.34 * breathe);
  K.drawDust(ctx, B.dust, u);
  if (u >= WAVE[0] && u < WAVE[1]) {
    const t = K.seg(u, WAVE);
    ctx.save();
    ctx.globalAlpha = Math.sin(Math.PI * t) * 0.5;
    ctx.strokeStyle = "rgba(170,215,255,.8)";
    ctx.lineWidth = 3;
    hexPath(ctx, C[0], C[1], 120 + 560 * t);
    ctx.stroke();
    ctx.restore();
  }
  for (const cell of [...B.cells].reverse()) drawCell(ctx, B, cell, u);
  K.finish(ctx, B);
}

module.exports = { n: 6, name: "Hive", build, compose };
