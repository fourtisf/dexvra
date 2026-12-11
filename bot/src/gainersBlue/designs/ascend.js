"use strict";
/**
 * 8 · ASCEND — eight glass columns on a mirrored floor, the leader tallest in
 * the middle, the rest stepping down outwards. A column's height is its gain
 * against the day's best; its coin floats on top, its gain above that, and its
 * ticker, price and MC are on the floor in front.
 *
 * hold   the camera drifts sideways and back (real parallax), light climbs
 *        inside every column, the coins float; a shine crosses the leader's gain
 * exit   the columns sink into the floor and the coins fall with them
 * enter  the columns grow from the floor, rank 8 first and the leader last,
 *        each coin riding its top up while its gain counts with the height
 */
const K = require("../kit");
const { F, TAU } = K;

const CX = 960;
const CY = 750;
const FOCAL = 1500;
const CAM = { y: 250, d: 1500, pitch: 0.07 };
const COL_W = 112;
const MAX_H = 400;
const MIN_H = 14;
const SHINE = [0.3, 0.44];
const growOf = (rank, n) => {
  const j = n - rank; // the last rank first
  return [0.73 + j * 0.022, 0.83 + j * 0.022];
};

function projector(camX) {
  const cp = Math.cos(CAM.pitch), sp = Math.sin(CAM.pitch);
  return (x, y, z) => {
    const vx = x - camX, vy = y - CAM.y, vz = z + CAM.d;
    const yc = vy * cp + vz * sp;
    const zc = -vy * sp + vz * cp;
    return [CX + (FOCAL * vx) / zc, CY - (FOCAL * yc) / zc, zc];
  };
}

function poly(ctx, pts) {
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
  ctx.closePath();
}

function build(cv, list) {
  const scratch = cv.createCanvas(4, 4).getContext("2d");
  const n = list.length;
  const max = Math.max(...list.map((c) => Number(c.pct) || 0), 0);
  const order = [];
  for (let r = n; r >= 1; r--) if (r % 2 === 1) order.push(r);
  for (let r = 2; r <= n; r++) if (r % 2 === 0) order.push(r);
  const gap = 196;
  const lead = order.indexOf(1);
  const cols = order.map((rank, i) => {
    const k = i - lead, c0 = i - (n - 1) / 2;
    const c = list[rank - 1];
    // price and MC on two lines: one line is wider than the gap between columns
    const lines = [c.price > 0 ? K.fmtPrice(c.price) : null, c.mcap > 0 ? `MC ${K.fmtCap(c.mcap)}` : null].filter(Boolean)
      .map((t) => K.fitTo(scratch, t, 170, 600, rank === 1 ? 16 : 14, 10, F.m6));
    return {
      rank, c, x: c0 * gap, z: 10 * k * k, lines,
      h: MIN_H + (MAX_H - MIN_H) * (max > 0 ? Math.max(0, (Number(c.pct) || 0) / max) : 0),
      tick: K.fitTo(scratch, K.tickerOf(c), 180, 700, rank === 1 ? 32 : 23, 13, F.d7),
    };
  });
  return { cols, stage: K.stageSprite(cv), dust: K.makeDust(8808, 90, [160, 160, 1760, 760]) };
}

function heightK(rank, n, u) {
  if (u < K.HOLD_END) return 1;
  if (u < K.EXIT_END) return 1 - K.easeIn(K.seg(u, [K.HOLD_END, K.EXIT_END - 0.01]));
  return K.easeOut(K.seg(u, growOf(rank, n)));
}

function column(ctx, P, col, h, mirror, u) {
  const { x, z } = col;
  const w = COL_W;
  const lead = col.rank === 1;
  const sgn = mirror ? -1 : 1;
  const x0 = x - w / 2, x1 = x + w / 2, z0 = z - w / 2, z1 = z + w / 2;
  const Q = (a, b, c) => P(a, sgn * b, c);
  const fb0 = Q(x0, 0, z0), fb1 = Q(x1, 0, z0), ft0 = Q(x0, h, z0), ft1 = Q(x1, h, z0);
  const bt0 = Q(x0, h, z1), bt1 = Q(x1, h, z1), bb0 = Q(x0, 0, z1), bb1 = Q(x1, 0, z1);
  const camLeft = P(x, 0, z)[0] < CX; // the column stands left of the camera → its right face shows
  const side = camLeft ? [fb1, bb1, bt1, ft1] : [bb0, fb0, ft0, bt0];
  poly(ctx, side);
  const sg = ctx.createLinearGradient(0, ft0[1], 0, fb0[1] + 1);
  sg.addColorStop(0, K.kit.hexA("#5FA8FF", lead ? 0.5 : 0.32));
  sg.addColorStop(1, K.kit.hexA("#163C9C", lead ? 0.75 : 0.6));
  ctx.fillStyle = sg;
  ctx.fill();
  poly(ctx, [fb0, fb1, ft1, ft0]);
  const fg = ctx.createLinearGradient(0, ft0[1], 0, fb0[1] + 1);
  fg.addColorStop(0, K.kit.hexA("#9ED4FF", lead ? 0.62 : 0.42));
  fg.addColorStop(0.55, K.kit.hexA("#3C7DFF", lead ? 0.62 : 0.5));
  fg.addColorStop(1, K.kit.hexA("#1A47C2", lead ? 0.85 : 0.72));
  ctx.fillStyle = fg;
  ctx.fill();
  if (!mirror && h > 4) {
    ctx.save();
    poly(ctx, [fb0, fb1, ft1, ft0]);
    ctx.clip();
    // a streak down the glass, and a light climbing inside it once a loop
    const sx0 = fb0[0] + (fb1[0] - fb0[0]) * 0.14, sx1 = fb0[0] + (fb1[0] - fb0[0]) * 0.3;
    const hg = ctx.createLinearGradient(sx0, 0, sx1, 0);
    hg.addColorStop(0, "rgba(255,255,255,0)");
    hg.addColorStop(0.5, "rgba(255,255,255,.26)");
    hg.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = hg;
    ctx.fillRect(sx0, ft0[1], sx1 - sx0, fb0[1] - ft0[1]);
    const lp = (u + col.rank * 0.137) % 1;
    const ly = K.lerp(fb0[1], ft0[1], lp);
    const lg = ctx.createLinearGradient(0, ly - 50, 0, ly + 50);
    lg.addColorStop(0, "rgba(200,235,255,0)");
    lg.addColorStop(0.5, `rgba(200,235,255,${0.3 * Math.sin(Math.PI * lp)})`);
    lg.addColorStop(1, "rgba(200,235,255,0)");
    ctx.fillStyle = lg;
    ctx.fillRect(fb0[0] - 10, ly - 50, fb1[0] - fb0[0] + 20, 100);
    ctx.restore();
  }
  poly(ctx, [ft0, ft1, bt1, bt0]);
  const tg = ctx.createLinearGradient(ft0[0], ft0[1], bt1[0], bt1[1]);
  tg.addColorStop(0, K.kit.hexA("#F2FAFF", lead ? 0.98 : 0.85));
  tg.addColorStop(1, K.kit.hexA("#8CCBFF", 0.75));
  ctx.fillStyle = tg;
  ctx.fill();
  ctx.strokeStyle = K.kit.hexA("#CFE8FF", mirror ? 0.25 : 0.7);
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(...ft0); ctx.lineTo(...ft1); ctx.lineTo(...bt1); ctx.lineTo(...bt0); ctx.closePath();
  ctx.moveTo(...ft0); ctx.lineTo(...fb0); ctx.moveTo(...ft1); ctx.lineTo(...fb1);
  if (camLeft) { ctx.moveTo(...bt1); ctx.lineTo(...bb1); } else { ctx.moveTo(...bt0); ctx.lineTo(...bb0); }
  ctx.stroke();
}

function compose(ctx, B, u) {
  K.begin(ctx, B, u, { cam: 0 });
  const n = B.cols.length;
  const P = projector(120 * Math.sin(TAU * u));
  const breathe = 0.85 + 0.15 * Math.sin(TAU * u);
  const lead = B.cols.find((c) => c.rank === 1);
  K.glow(ctx, 960, 560, 900, "#1E4FD8", 0.32 * breathe);
  K.drawDust(ctx, B.dust, u);
  const hs = new Map(B.cols.map((c) => [c.rank, c.h * heightK(c.rank, n, u)]));
  const lt = P(lead.x, hs.get(1), lead.z);
  K.glow(ctx, lt[0], lt[1] - 160, 520, "#6FB4FF", 0.3 * breathe);
  const order = [...B.cols].sort((a, b) => b.z - a.z || Math.abs(P(b.x, 0, b.z)[0] - CX) - Math.abs(P(a.x, 0, a.z)[0] - CX));
  // the floor: reflections, the mirror's tint, the grid, pools of light
  const horizon = P(0, 0, 3000)[1];
  ctx.save();
  ctx.beginPath(); ctx.rect(0, horizon, K.DW, K.DH); ctx.clip();
  ctx.globalAlpha = 0.3;
  for (const c of order) column(ctx, P, c, hs.get(c.rank), true, u);
  ctx.restore();
  const fl = ctx.createLinearGradient(0, horizon, 0, K.DH);
  fl.addColorStop(0, "rgba(3,8,22,.55)");
  fl.addColorStop(0.35, "rgba(3,8,22,.72)");
  fl.addColorStop(1, "rgba(2,5,13,.96)");
  ctx.fillStyle = fl;
  ctx.fillRect(0, horizon, K.DW, K.DH);
  ctx.strokeStyle = "rgba(120,170,255,.07)";
  ctx.lineWidth = 1;
  for (let gx = -2400; gx <= 2400; gx += 120) {
    const a = P(gx, 0, -300), b = P(gx, 0, 3000);
    ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
  }
  for (let gz = -300; gz <= 3000; gz += 120) {
    const a = P(-2400, 0, gz), b = P(2400, 0, gz);
    ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
  }
  for (const c of B.cols) {
    const p = P(c.x, 0, c.z);
    K.glow(ctx, p[0], p[1], c.rank === 1 ? 260 : 140, "#4A9BFF", (c.rank === 1 ? 0.55 : 0.3) * K.clamp01(hs.get(c.rank) / 60 + 0.3), 0.28);
  }
  for (const c of order) column(ctx, P, c, hs.get(c.rank), false, u);
  // coins and gains on the tops
  for (const c of order) {
    const h = hs.get(c.rank);
    const k = heightK(c.rank, n, u);
    const top = P(c.x, h, c.z);
    const isLead = c.rank === 1;
    const r = isLead ? 58 : 40;
    const bob = 5 * Math.sin(TAU * (2 * u + c.rank * 0.13));
    const cy = top[1] - r - (isLead ? 24 : 16) + bob;
    const a = u >= K.EXIT_END ? K.clamp01(k * 3) : K.clamp01(k * 1.5);
    if (!(a > 0.01)) continue;
    if (isLead) K.glow(ctx, top[0], cy, 240, K.GLOW, 0.36 * a);
    K.drawCoin(ctx, c.c, top[0], cy, r, 0.18 * Math.sin(TAU * (u + c.rank * 0.11)), a);
    if (B.showPct && c.c.pctLabel) {
      ctx.save();
      ctx.globalAlpha = a;
      const shine = isLead && u >= SHINE[0] && u < SHINE[1] ? K.seg(u, SHINE) : null;
      K.drawGain(ctx, K.countLabel(c.c, k, u), top[0], cy - r - (isLead ? 20 : 12), isLead ? 76 : 32, { align: "center", shine });
      ctx.restore();
    }
  }
  // plates on the floor
  for (const c of order) {
    const b = P(c.x, 0, c.z - COL_W / 2 - 10);
    const k = heightK(c.rank, n, u);
    const isLead = c.rank === 1;
    const y0 = b[1] + (isLead ? 32 : 28);
    ctx.save();
    ctx.globalAlpha = K.clamp01(u >= K.EXIT_END ? k * 2 : k * 1.2);
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.font = K.font(700, isLead ? 17 : 14, F.m7);
    ctx.fillStyle = isLead ? "#8FC8FF" : "#5E7CB0";
    K.tracked(ctx, b[0], y0, String(c.rank).padStart(2, "0"), 3, "center");
    ctx.font = K.font(700, c.tick.size, F.d7);
    ctx.fillStyle = K.INK;
    ctx.fillText(c.tick.text, b[0], y0 + (isLead ? 36 : 30));
    c.lines.forEach((ln, i) => {
      ctx.font = K.font(600, ln.size, F.m6);
      ctx.fillStyle = "#8EA3C7";
      ctx.fillText(ln.text, b[0], y0 + (isLead ? 60 : 50) + i * (isLead ? 21 : 18));
    });
    ctx.restore();
  }
  K.finish(ctx, B);
}

module.exports = { n: 8, name: "Ascend", build, compose };
