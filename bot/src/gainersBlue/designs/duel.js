"use strict";
/**
 * 2 · DUEL — the top two on either side of a slanted seam of crackling light.
 * The leader's side is the brighter, its coin the larger.
 *
 * hold   the seam crackles and a pulse of light runs along it, sparks fly off
 *        it; the coins float, sway and each turns a full circle; a shine
 *        crosses the leader's gain
 * exit   the two halves slide apart and fade, the seam flares out
 * enter  the halves slide back in, the seam STRIKES with a flash, the coins
 *        spin in and the gains count up
 */
const K = require("../kit");
const { F, TAU } = K;

const SEAM = [[1090, 170], [830, 1010]];
const SIDES = [
  { place: 0, cx: 520, cy: 440, r: 150, dir: -1, sway: 0.2, ty: 700, px: 112, tick: 54 },
  { place: 1, cx: 1420, cy: 470, r: 118, dir: 1, sway: -0.3, ty: 712, px: 84, tick: 42 },
];
const SPIN = [[0.1, 0.27], [0.32, 0.48]];
const SHINE = [0.3, 0.44];
const STRIKE = [0.85, 0.905];

const seamX = (y) => K.lerp(SEAM[0][0], SEAM[1][0], (y - SEAM[0][1]) / (SEAM[1][1] - SEAM[0][1]));

function build(cv, list) {
  const scratch = cv.createCanvas(4, 4).getContext("2d");
  const sides = SIDES.filter((s) => s.place < list.length).map((s) => {
    const c = list[s.place];
    const meta = K.metaOf(c);
    return {
      ...s, c,
      tickFit: K.fitTo(scratch, K.tickerOf(c), 640, 700, s.tick, 22, F.d7),
      metaFit: meta ? K.fitTo(scratch, meta, 640, 600, s.place ? 17 : 19, 12, F.m6) : null,
    };
  });
  const r = K.rng(2202);
  const sparks = Array.from({ length: 40 }, () => ({ t: r(), k: 1 + Math.floor(r() * 2), side: r() < 0.5 ? -1 : 1, len: 40 + r() * 120, ph: r() }));
  return { sides, sparks, stage: K.stageSprite(cv), dust: K.makeDust(2209, 80, [120, 160, 1800, 1000]) };
}

function slide(u) {
  if (u < K.HOLD_END) return 0;
  if (u < K.EXIT_END) return K.easeIn(K.seg(u, [K.HOLD_END, K.EXIT_END - 0.01]));
  return 1 - K.easeOut(K.seg(u, [0.74, 0.86]));
}

/** The seam's jagged path at u: a fixed spine, a crackle made of whole-cycle waves. */
function seamPath(u, amp) {
  const pts = [];
  const N = 26;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const y = K.lerp(SEAM[0][1], SEAM[1][1], t);
    const x = seamX(y);
    const j = i === 0 || i === N ? 0 : amp * (Math.sin(TAU * (3 * u + i * 0.37)) * 0.6 + Math.sin(TAU * (7 * u + i * 1.13)) * 0.4);
    pts.push([x + j, y]);
  }
  return pts;
}

function drawSeam(ctx, B, u, strength) {
  if (!(strength > 0.01)) return;
  const pts = seamPath(u, 14 * strength);
  ctx.save();
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  const pass = (w, col) => {
    ctx.strokeStyle = col;
    ctx.lineWidth = w;
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
    ctx.stroke();
  };
  ctx.globalAlpha = strength;
  pass(28, "rgba(60,130,255,.12)");
  pass(14, "rgba(90,160,255,.25)");
  pass(5, "rgba(170,215,255,.8)");
  pass(2, "rgba(245,251,255,.95)");
  // a pulse running down the seam, twice a loop
  const pt = (2 * u) % 1;
  const y = K.lerp(SEAM[0][1], SEAM[1][1], pt);
  K.glow(ctx, seamX(y), y, 90, "#CFE8FF", 0.7 * strength * Math.sin(Math.PI * pt));
  // sparks flying off it
  for (const s of B.sparks) {
    const ph = (s.k * u + s.ph) % 1;
    const yy = K.lerp(SEAM[0][1], SEAM[1][1], s.t);
    const x0 = seamX(yy);
    const d = s.len * ph;
    const a = Math.sin(Math.PI * ph) * strength;
    ctx.strokeStyle = `rgba(200,230,255,${0.75 * a})`;
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(x0 + s.side * d, yy - d * 0.35); ctx.lineTo(x0 + s.side * (d + 14), yy - (d + 14) * 0.35); ctx.stroke();
  }
  ctx.restore();
}

function drawSide(ctx, B, s, u, off, a) {
  const x = s.dir * off;
  ctx.save();
  ctx.translate(x, 0);
  // a ghost numeral behind, the rank
  ctx.save();
  ctx.globalAlpha = a;
  ctx.font = K.font(700, 560, F.d7);
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.strokeStyle = "rgba(120,175,255,.10)";
  ctx.lineWidth = 3;
  ctx.strokeText(String(s.place + 1), s.cx + (s.place ? 150 : -170), 820);
  ctx.restore();
  // the side's own light
  K.glow(ctx, s.cx, s.cy, s.place ? 520 : 640, s.place ? "#1D4ED8" : "#2563EB", (s.place ? 0.34 : 0.48) * a);
  const sp = TAU * K.easeIO(K.seg(u, SPIN[s.place]));
  const enter = u >= K.EXIT_END ? 2 * TAU * (1 - K.easeOut(K.seg(u, [0.76, 0.88]))) : 0;
  const bob = 8 * Math.sin(TAU * (2 * u + s.place * 0.4));
  const sway = 0.15 * Math.sin(TAU * (u + s.place * 0.3));
  K.drawCoin(ctx, s.c, s.cx, s.cy + bob, s.r, s.sway + sway + (u < K.HOLD_END ? sp : 0) + enter, a);
  const gt = Math.pow(Math.max(0, Math.sin(TAU * (u * 2 + s.place * 0.5))), 24);
  K.star(ctx, s.cx + s.r * 0.6, s.cy + bob - s.r * 0.7, s.place ? 12 : 17, gt * a);
  // the type
  const tk = K.life(u, [0.86, 0.93]);
  const gk = K.life(u, [0.87, 0.96]);
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.globalAlpha = a * tk;
  ctx.font = K.font(700, 17, F.m7);
  ctx.fillStyle = K.LABEL;
  K.tracked(ctx, s.cx, s.ty - 70, s.place ? "02" : "01 · TOP GAINER", 5, "center");
  ctx.font = K.font(700, s.tickFit.size, F.d7);
  ctx.fillStyle = K.INK;
  ctx.fillText(s.tickFit.text, s.cx, s.ty);
  let metaY = s.ty + 46;
  if (B.showPct && s.c.pctLabel) {
    ctx.globalAlpha = a * gk;
    const shine = s.place === 0 && u >= SHINE[0] && u < SHINE[1] ? K.seg(u, SHINE) : null;
    K.drawGain(ctx, K.countLabel(s.c, gk, u), s.cx, s.ty + 20 + s.px, s.px, { align: "center", shine });
    metaY = s.ty + s.px + 64;
  }
  if (s.metaFit) {
    ctx.globalAlpha = a * tk;
    ctx.font = K.font(600, s.metaFit.size, F.m6);
    ctx.fillStyle = K.SOFT;
    ctx.fillText(s.metaFit.text, s.cx, metaY);
  }
  ctx.restore();
}

function compose(ctx, B, u) {
  K.begin(ctx, B, u, { cy: 0.5 });
  K.drawDust(ctx, B.dust, u);
  // diagonal light streaks behind, one pass a loop
  ctx.save();
  for (let i = 0; i < 6; i++) {
    const p = (u + i / 6) % 1;
    const x = -400 + 2700 * p;
    const g = ctx.createLinearGradient(x - 160, 0, x + 160, 0);
    g.addColorStop(0, "rgba(80,140,255,0)");
    g.addColorStop(0.5, "rgba(80,140,255,.05)");
    g.addColorStop(1, "rgba(80,140,255,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(x - 120 + 260, 0); ctx.lineTo(x + 120 + 260, 0); ctx.lineTo(x + 120 - 260, K.DH); ctx.lineTo(x - 120 - 260, K.DH);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
  const sl = slide(u);
  const a = 1 - sl;
  for (const s of B.sides) drawSide(ctx, B, s, u, 700 * sl, a);
  let strength = 1;
  if (u >= K.HOLD_END && u < K.EXIT_END) strength = 1 - K.seg(u, [K.HOLD_END, 0.68]);
  else if (u >= K.EXIT_END && u < STRIKE[0]) strength = 0;
  drawSeam(ctx, B, u, strength);
  if (u >= STRIKE[0] && u < STRIKE[1]) {
    const fk = 1 - K.seg(u, STRIKE);
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.fillStyle = `rgba(60,110,200,${0.35 * fk})`;
    ctx.fillRect(0, 0, K.DW, K.DH);
    ctx.restore();
    drawSeam(ctx, B, u, fk);
  }
  K.finish(ctx, B);
}

module.exports = { n: 2, name: "Duel", build, compose };
