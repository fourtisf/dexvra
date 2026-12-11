"use strict";
/**
 * 10 · STAIRWAY — a glass staircase climbing left to right, rank 10 on the
 * bottom step and the leader on the top one under a beam of light. Each step's
 * face is its plaque (rank, ticker, gain, price, MC); its coin stands on top.
 *
 * hold   a light runs up the staircase twice a loop, a sheen crosses the
 *        glass, the coins float and turn in turn; a shine crosses the
 *        leader's gain
 * exit   the steps drop through the floor, top step first
 * enter  the staircase builds itself from the bottom: each step rises, then
 *        its coin drops onto it and its gain counts up
 */
const K = require("../kit");
const { F, TAU } = K;

const FLOOR = 1000;
const STEP_W = 162;
const BASE_H = 210;
const RISE = 44;
const DEPTH = [30, -20]; // the oblique offset of a step's top face
const SHINE = [0.3, 0.44];
const spinOf = (j) => [0.06 + j * 0.035, 0.16 + j * 0.035];
const riseOf = (j) => [0.72 + j * 0.016, 0.79 + j * 0.016];
const dropOf = (j) => [0.76 + j * 0.016, 0.83 + j * 0.016];

function build(cv, list) {
  const scratch = cv.createCanvas(4, 4).getContext("2d");
  const n = list.length;
  const x0 = 960 - (n * STEP_W) / 2 - DEPTH[0] / 2;
  // j = 0 is the bottom step (the LAST rank); j = n − 1 is the leader's
  const steps = list.map((c, idx) => {
    const j = n - 1 - idx;
    const lead = idx === 0;
    const lines = [c.price > 0 ? K.fmtPrice(c.price) : null, c.mcap > 0 ? `MC ${K.fmtCap(c.mcap)}` : null].filter(Boolean)
      .map((t) => K.fitTo(scratch, t, STEP_W - 26, 600, 14, 10, F.m6));
    return {
      c, idx, j, lead, x: x0 + j * STEP_W, h: BASE_H + j * RISE,
      tick: K.fitTo(scratch, K.tickerOf(c), STEP_W - 24, 700, 24, 12, F.d7),
      lines,
    };
  });
  return {
    steps,
    stage: K.stageSprite(cv, (ctx) => {
      const fl = ctx.createLinearGradient(0, FLOOR - 30, 0, K.DH);
      fl.addColorStop(0, "rgba(10,24,60,0)");
      fl.addColorStop(0.3, "rgba(6,16,42,.85)");
      fl.addColorStop(1, "rgba(2,5,13,1)");
      ctx.fillStyle = fl;
      ctx.fillRect(0, FLOOR - 30, K.DW, K.DH);
    }),
    cone: K.coneSprite(cv),
    dust: K.makeDust(10101, 90, [200, 180, 1800, 960]),
  };
}

/** How far a step has risen (1 = in place, 0 = below the floor). */
function stepK(j, n, u) {
  if (u < K.HOLD_END) return 1;
  if (u < K.EXIT_END) {
    // the top step leaves first
    const d = (n - 1 - j) * 0.004;
    return 1 - K.easeIn(K.seg(u, [K.HOLD_END + d, K.EXIT_END - 0.02 + d * 0.3]));
  }
  return K.easeOut(K.seg(u, riseOf(j)));
}

function drawStep(ctx, s, top, a, u) {
  const { x } = s;
  const w = STEP_W;
  const [dx, dy] = DEPTH;
  ctx.save();
  ctx.globalAlpha = a;
  // the top face
  ctx.beginPath();
  ctx.moveTo(x, top); ctx.lineTo(x + w, top); ctx.lineTo(x + w + dx, top + dy); ctx.lineTo(x + dx, top + dy); ctx.closePath();
  const tg = ctx.createLinearGradient(x, top + dy, x + w, top);
  tg.addColorStop(0, s.lead ? "rgba(230,245,255,.95)" : "rgba(190,225,255,.8)");
  tg.addColorStop(1, s.lead ? "rgba(140,200,255,.9)" : "rgba(110,170,255,.65)");
  ctx.fillStyle = tg;
  ctx.fill();
  // the face
  ctx.beginPath();
  ctx.rect(x, top, w, FLOOR - top);
  const fg = ctx.createLinearGradient(0, top, 0, FLOOR);
  fg.addColorStop(0, s.lead ? "rgba(70,130,255,.72)" : "rgba(52,108,230,.58)");
  fg.addColorStop(0.6, s.lead ? "rgba(30,74,190,.75)" : "rgba(24,60,160,.66)");
  fg.addColorStop(1, "rgba(10,26,70,.85)");
  ctx.fillStyle = fg;
  ctx.fill();
  ctx.save();
  ctx.clip();
  // a sheen crossing the glass, once a loop
  const sp = (u + s.j * 0.07) % 1;
  const sx = x - 120 + (w + 240) * sp;
  const sg = ctx.createLinearGradient(sx - 50, 0, sx + 50, 0);
  sg.addColorStop(0, "rgba(200,232,255,0)");
  sg.addColorStop(0.5, "rgba(200,232,255,.12)");
  sg.addColorStop(1, "rgba(200,232,255,0)");
  ctx.fillStyle = sg;
  ctx.fillRect(sx - 50, top, 100, FLOOR - top);
  ctx.restore();
  ctx.strokeStyle = s.lead ? "rgba(200,235,255,.85)" : "rgba(160,210,255,.45)";
  ctx.lineWidth = 1.6;
  ctx.strokeRect(x, top, w, FLOOR - top);
  ctx.restore();
}

function compose(ctx, B, u) {
  K.begin(ctx, B, u, { cy: 0.6 });
  const n = B.steps.length;
  const breathe = 0.85 + 0.15 * Math.sin(TAU * u);
  const lead = B.steps.find((s) => s.lead);
  K.glow(ctx, lead.x + STEP_W / 2, FLOOR - lead.h, 700, "#2563EB", 0.4 * breathe);
  K.glow(ctx, 960, FLOOR, 1000, "#1C4BD0", 0.3, 0.18);
  K.drawCone(ctx, B.cone, lead.x + STEP_W / 2 + 60, -80, lead.x + STEP_W / 2, FLOOR - lead.h - 40, breathe, 0.7);
  K.drawDust(ctx, B.dust, u);
  const tops = B.steps.map((s) => FLOOR - s.h * stepK(s.j, n, u));
  // steps, bottom first
  const byJ = [...B.steps].sort((a, b) => a.j - b.j);
  for (const s of byJ) {
    const k = stepK(s.j, n, u);
    if (!(k > 0.005)) continue;
    drawStep(ctx, s, tops[s.idx], K.clamp01(k * 3), u);
  }
  // the light climbing the stairs: along the front top edges, twice a loop
  for (const ph of [0, 0.5]) {
    const p = (2 * u + ph) % 1;
    const fj = p * n;
    const j = Math.min(n - 1, Math.floor(fj));
    const s = byJ[j];
    if (!s) continue;
    const x = s.x + (fj - j) * STEP_W;
    const y = tops[s.idx];
    // only in the hold, faded in from frame 0 and out before the exit, so the loop has no seam
    const a = Math.sin(Math.PI * p) * K.seg(u, [0, 0.06]) * (1 - K.seg(u, [0.58, 0.63]));
    K.glow(ctx, x, y, 70, "#DDF0FF", 0.7 * a);
  }
  // coins and plaques
  for (const s of byJ) {
    const top = tops[s.idx];
    const k = stepK(s.j, n, u);
    const r = s.lead ? 62 : 40;
    let dy = 0, ca = 1;
    if (u >= K.HOLD_END && u < K.EXIT_END) ca = K.clamp01(k * 2);
    else if (u >= K.EXIT_END) {
      const t = K.seg(u, dropOf(s.j));
      dy = -220 * (1 - K.easeOut(t));
      ca = K.clamp01(t * 3);
    }
    const bob = 5 * Math.sin(TAU * (2 * u + s.j * 0.11));
    const cx = s.x + STEP_W / 2 + DEPTH[0] / 2;
    const cy = top + DEPTH[1] / 2 - r - 8 + bob + dy;
    if (ca > 0.01) {
      if (s.lead) K.glow(ctx, cx, cy, 260, K.GLOW, 0.42 * ca);
      const spin = u < K.HOLD_END ? TAU * K.easeIO(K.seg(u, spinOf(s.j))) : 0;
      K.drawCoin(ctx, s.c, cx, cy, r, 0.16 * Math.sin(TAU * (u + s.j * 0.1)) + spin, ca);
    }
    // the plaque on the step's face
    const pk = u >= K.EXIT_END ? K.easeOut(K.seg(u, [dropOf(s.j)[0] + 0.02, dropOf(s.j)[1] + 0.02])) : K.clamp01(k * 2 - 1);
    if (!(pk > 0.01)) continue;
    ctx.save();
    ctx.globalAlpha = pk;
    const px = s.x + 14;
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.font = K.font(700, 13, F.m7);
    ctx.fillStyle = s.lead ? "#D6ECFF" : K.LABEL;
    K.tracked(ctx, px, top + 26, s.lead ? "01 · TOP" : String(s.idx + 1).padStart(2, "0"), 2);
    ctx.font = K.font(700, s.tick.size, F.d7);
    ctx.fillStyle = K.INK;
    ctx.fillText(s.tick.text, px, top + 56);
    let ly = top + 80;
    if (B.showPct && s.c.pctLabel) {
      const shine = s.lead && u >= SHINE[0] && u < SHINE[1] ? K.seg(u, SHINE) : null;
      K.drawGain(ctx, K.countLabel(s.c, pk, u), px, top + 92, s.lead ? 34 : 28, { shine });
      ly = top + 118;
    }
    s.lines.forEach((ln, i) => {
      ctx.font = K.font(600, ln.size, F.m6);
      ctx.fillStyle = "#B4C6E4";
      ctx.fillText(ln.text, px, ly + i * 19);
    });
    ctx.restore();
  }
  K.finish(ctx, B);
}

module.exports = { n: 10, name: "Stairway", build, compose };
