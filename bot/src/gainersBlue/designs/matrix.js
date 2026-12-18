"use strict";
/**
 * 9 · MATRIX — nine holographic tiles in a 3×3 grid, the leader at the core,
 * over a rain of falling blue digits.
 *
 * hold   the rain falls (whole spans a loop), a scan beam passes down every
 *        tile, a highlight visits the tiles in rank order, the coins sway; a
 *        shine crosses the leader's gain
 * exit   the tiles de-res: they collapse to a line of light with a glitch
 * enter  they materialise again in rank order — a line that opens into the
 *        tile, a glitch, then the gain counts up
 */
const K = require("../kit");
const { F, TAU } = K;

const TW = 520;
const TH = 226;
const GX = 24;
const GY = 22;
const Y0 = 236;
// grid cell (col,row) for rank 1 … 9: the leader at the core, the rest round it clockwise
const CELLS = [[1, 1], [0, 0], [1, 0], [2, 0], [2, 1], [2, 2], [1, 2], [0, 2], [0, 1]];
const VISIT = [0.08, 0.5];
const SHINE = [0.52, 0.64];
const formOf = (i) => [0.74 + i * 0.019, 0.82 + i * 0.019];
const RAIN_COLS = 34;

function rainSprites(cv) {
  const r = K.rng(9909);
  const glyphs = "0123456789ABCDEF$%+";
  const out = [];
  for (let i = 0; i < 6; i++) {
    out.push(K.sprite(cv, 40, K.DH, (ctx) => {
      ctx.font = K.font(600, 20, F.m6);
      ctx.textAlign = "center";
      for (let y = 10; y < K.DH; y += 26) {
        const a = 0.15 + r() * 0.5;
        ctx.fillStyle = `rgba(110,170,255,${a})`;
        ctx.fillText(glyphs[Math.floor(r() * glyphs.length)], 20, y + 20);
      }
    }));
  }
  return out;
}

function scanSprite(cv) {
  return K.sprite(cv, TW, TH, (ctx) => {
    ctx.fillStyle = "rgba(160,210,255,.05)";
    for (let y = 0; y < TH; y += 4) ctx.fillRect(0, y, TW, 1.5);
  });
}

function build(cv, list) {
  const scratch = cv.createCanvas(4, 4).getContext("2d");
  const x0 = 960 - (3 * TW + 2 * GX) / 2;
  const tiles = list.map((c, i) => {
    const [col, row] = CELLS[i];
    const meta = K.metaOf(c);
    const lead = i === 0;
    return {
      i, c, lead, x: x0 + col * (TW + GX), y: Y0 + row * (TH + GY),
      tick: K.fitTo(scratch, K.tickerOf(c), 230, 700, lead ? 34 : 30, 14, F.d7),
      metaFit: meta ? K.fitTo(scratch, meta, 250, 600, 15, 10, F.m6) : null,
    };
  });
  const r = K.rng(9919);
  const rain = Array.from({ length: RAIN_COLS }, (_, i) => ({ x: (i + 0.5) * (K.DW / RAIN_COLS), s: Math.floor(r() * 6), k: 1 + Math.floor(r() * 2), ph: r(), a: 0.35 + r() * 0.5 }));
  return { tiles, rain, glyphs: rainSprites(cv), scan: scanSprite(cv), stage: K.stageSprite(cv) };
}

function formK(i, u) {
  if (u < K.HOLD_END) return 1;
  if (u < K.EXIT_END) return 1 - K.easeIn(K.seg(u, [K.HOLD_END, K.EXIT_END - 0.01]));
  return K.easeOut(K.seg(u, formOf(i)));
}

/** A glitch offset: non-zero only in short windows, and never at frame 0. */
function glitch(i, u) {
  const wins = [[0.3 + i * 0.011, 0.31 + i * 0.011]];
  if (u >= K.HOLD_END && u < K.EXIT_END) return 18 * K.seg(u, [K.HOLD_END, K.HOLD_END + 0.012]) * Math.sin(TAU * 9 * u + i);
  const f = formOf(i);
  if (u >= f[0] && u < f[0] + 0.03) return 22 * Math.sin(TAU * 11 * u + i);
  for (const w of wins) if (u >= w[0] && u < w[1]) return 10 * Math.sin(TAU * 40 * u + i);
  return 0;
}

function drawTile(ctx, B, t, u) {
  const k = formK(t.i, u);
  if (!(k > 0.01)) return;
  const { x, y } = t;
  const sy = Math.max(0.02, k);
  const cy = y + TH / 2;
  const g = glitch(t.i, u);
  // the visit: a highlight that passes the tiles in rank order
  let lit = 0;
  if (u >= VISIT[0] && u < VISIT[1]) {
    const pos = K.seg(u, VISIT) * (B.tiles.length + 0.6) - 0.3;
    lit = Math.max(0, 1 - Math.abs(pos - t.i - 0.5) / 0.8);
  }
  ctx.save();
  ctx.translate(0, cy);
  ctx.scale(1, sy);
  ctx.translate(g, -cy);
  K.glow(ctx, x + TW / 2, cy, TW * 0.7, K.GLOW, (t.lead ? 0.3 : 0.12) + 0.25 * lit);
  K.kit.roundRect(ctx, x, y, TW, TH, 14);
  const bg = ctx.createLinearGradient(x, y, x, y + TH);
  bg.addColorStop(0, t.lead ? "rgba(40,96,220,.55)" : "rgba(26,70,170,.4)");
  bg.addColorStop(1, "rgba(6,16,42,.72)");
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.drawImage(B.scan, x, y, TW, TH);
  ctx.strokeStyle = `rgba(150,205,255,${(t.lead ? 0.7 : 0.35) + 0.35 * lit})`;
  ctx.lineWidth = t.lead ? 2.2 : 1.4;
  ctx.stroke();
  // corner brackets
  ctx.strokeStyle = t.lead ? "rgba(210,238,255,.95)" : "rgba(170,215,255,.7)";
  ctx.lineWidth = 2.6;
  const L = 22;
  for (const [cx, cy2, dx, dy] of [[x, y, 1, 1], [x + TW, y, -1, 1], [x, y + TH, 1, -1], [x + TW, y + TH, -1, -1]]) {
    ctx.beginPath(); ctx.moveTo(cx + dx * L, cy2 + dy * 2); ctx.lineTo(cx + dx * 2, cy2 + dy * 2); ctx.lineTo(cx + dx * 2, cy2 + dy * L); ctx.stroke();
  }
  // a scan beam passing down the tile, once a loop
  ctx.save();
  K.kit.roundRect(ctx, x, y, TW, TH, 14);
  ctx.clip();
  const sp = (u + t.i * 0.11) % 1;
  const by = y - 40 + (TH + 80) * sp;
  const sg = ctx.createLinearGradient(0, by - 30, 0, by + 30);
  sg.addColorStop(0, "rgba(170,220,255,0)");
  sg.addColorStop(0.5, "rgba(170,220,255,.16)");
  sg.addColorStop(1, "rgba(170,220,255,0)");
  ctx.fillStyle = sg;
  ctx.fillRect(x, by - 30, TW, 60);
  ctx.restore();
  // contents
  const ca = K.clamp01((k - 0.5) / 0.5);
  ctx.globalAlpha *= ca;
  K.drawCoin(ctx, t.c, x + 78, cy + 6, t.lead ? 54 : 46, 0.16 * Math.sin(TAU * (u + t.i * 0.13)));
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.font = K.font(700, 14, F.m7);
  ctx.fillStyle = K.LABEL;
  K.tracked(ctx, x + 22, y + 34, t.lead ? "01 · TOP GAINER" : String(t.i + 1).padStart(2, "0"), 3);
  ctx.font = K.font(700, t.tick.size, F.d7);
  ctx.fillStyle = K.INK;
  ctx.fillText(t.tick.text, x + 150, cy + 2);
  if (t.metaFit) {
    ctx.font = K.font(600, t.metaFit.size, F.m6);
    ctx.fillStyle = K.SOFT;
    ctx.fillText(t.metaFit.text, x + 150, cy + 34);
  }
  if (B.showPct && t.c.pctLabel) {
    const gk = u >= K.EXIT_END ? K.easeOut(K.seg(u, [formOf(t.i)[0] + 0.02, formOf(t.i)[1] + 0.02])) : 1;
    const shine = t.lead && u >= SHINE[0] && u < SHINE[1] ? K.seg(u, SHINE) : null;
    K.drawGain(ctx, K.countLabel(t.c, gk, u), x + TW - 26, y + 62, t.lead ? 40 : 34, { align: "right", shine });
  }
  ctx.restore();
  // the line of light a tile collapses to / opens from
  if (k < 0.98) {
    ctx.save();
    ctx.globalAlpha = Math.sin(Math.PI * k) * 0.9;
    const lg = ctx.createLinearGradient(x, 0, x + TW, 0);
    lg.addColorStop(0, "rgba(150,210,255,0)");
    lg.addColorStop(0.5, "rgba(230,246,255,1)");
    lg.addColorStop(1, "rgba(150,210,255,0)");
    ctx.fillStyle = lg;
    ctx.fillRect(x + g, cy - 2, TW, 4);
    ctx.restore();
  }
}

function compose(ctx, B, u) {
  K.begin(ctx, B, u, { cam: 0.008 });
  // the rain
  for (const c of B.rain) {
    const spr = B.glyphs[c.s];
    const off = (((c.ph + u * c.k) % 1) + 1) % 1 * K.DH;
    ctx.save();
    ctx.globalAlpha = c.a;
    ctx.drawImage(spr, c.x - 20, off - K.DH);
    ctx.drawImage(spr, c.x - 20, off);
    ctx.restore();
  }
  const fade = ctx.createLinearGradient(0, 0, 0, K.DH);
  fade.addColorStop(0, "rgba(3,8,23,.7)");
  fade.addColorStop(0.5, "rgba(4,12,34,.38)");
  fade.addColorStop(1, "rgba(2,5,13,.9)");
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, K.DW, K.DH);
  K.glow(ctx, 960, 590, 900, "#1D4ED8", 0.34 * (0.85 + 0.15 * Math.sin(TAU * u)));
  for (const t of [...B.tiles].reverse()) drawTile(ctx, B, t, u);
  K.finish(ctx, B);
}

module.exports = { n: 9, name: "Matrix", build, compose };
