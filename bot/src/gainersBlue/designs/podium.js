"use strict";
/**
 * 3 · PODIUM — the top three as 3D coins on lit glass pedestals under three
 * sweeping spotlights. Each pedestal is the plaque: rank, ticker, gain, price · MC.
 *
 * hold   the coins float and sway and each turns a full circle in turn; a light
 *        runs round every rim; a shine crosses the leader's gain
 * exit   the coins lift off, the pedestals sink into the floor
 * enter  the pedestals rise (2, 3, then 1), each coin drops in spinning and
 *        lands with a flash and a ring; the plaques write themselves
 */
const K = require("../kit");
const { F, TAU, HOLD_END, EXIT_END } = K;

const FLOOR = 860;
const DROP = 360;
const FLASH = 0.055;
const SLOTS = [
  { place: 1, cx: 560, top: 690, rx: 220, r: 104, sway: 0.55 },
  { place: 2, cx: 1360, top: 716, rx: 212, r: 100, sway: -0.55 },
  { place: 0, cx: 960, top: 600, rx: 266, r: 150, sway: 0.22 },
];
const ENTER = [
  { rise: [0.76, 0.85], drop: [0.84, 0.92], plaque: [0.9, 0.955] },
  { rise: [0.72, 0.8], drop: [0.79, 0.86], plaque: [0.85, 0.9] },
  { rise: [0.74, 0.82], drop: [0.81, 0.88], plaque: [0.87, 0.92] },
];
const SPIN = [[0.1, 0.27], [0.3, 0.43], [0.38, 0.51]];
const SHINE = [0.3, 0.44];

function rise(place, u) {
  if (u < HOLD_END) return 1;
  if (u < EXIT_END) return 1 - K.easeIn(K.seg(u, [HOLD_END, EXIT_END - 0.01]));
  const w = ENTER[place].rise;
  return u < w[0] ? 0 : K.easeBack(K.seg(u, w));
}

function coinState(place, u) {
  if (u < HOLD_END) return { dy: 0, alpha: 1, spin: TAU * K.easeIO(K.seg(u, SPIN[place])) };
  if (u < EXIT_END) {
    const t = K.easeIn(K.seg(u, [HOLD_END, EXIT_END - 0.01]));
    return { dy: -150 * t, alpha: 1 - t, spin: Math.PI * t };
  }
  const w = ENTER[place].drop;
  if (u < w[0]) return { dy: -DROP, alpha: 0, spin: 0 };
  const t = K.seg(u, w);
  const e = K.easeOut(t);
  return { dy: -DROP * (1 - e), alpha: K.clamp01(t * 4), spin: 2 * TAU * (1 - e) };
}

function flashOf(place, u) {
  const dt = u - ENTER[place].drop[1];
  return dt < 0 || dt > FLASH ? 0 : 1 - dt / FLASH;
}

function plaqueOf(place, u) {
  if (u < HOLD_END) return 1;
  if (u < EXIT_END) return 1 - K.seg(u, [HOLD_END, HOLD_END + 0.015]);
  return K.easeOut(K.seg(u, ENTER[place].plaque));
}

function build(cv, list) {
  const scratch = cv.createCanvas(4, 4).getContext("2d");
  const slots = SLOTS.filter((s) => s.place < list.length).map((s) => {
    const c = list[s.place];
    const lead = s.place === 0;
    const meta = K.metaOf(c);
    return {
      ...s, c, lead,
      tick: K.fitTo(scratch, K.tickerOf(c), s.rx * 1.7, 700, lead ? 42 : 30, 18, F.d7),
      metaFit: meta ? K.fitTo(scratch, meta, s.rx * 1.75, 600, lead ? 18 : 15, 12, F.m6) : null,
    };
  });
  return {
    slots,
    stage: K.stageSprite(cv, (ctx) => {
      const fl = ctx.createLinearGradient(0, FLOOR - 40, 0, K.DH);
      fl.addColorStop(0, "rgba(10,24,60,0)");
      fl.addColorStop(0.15, "rgba(8,20,52,.8)");
      fl.addColorStop(1, "rgba(2,5,13,1)");
      ctx.fillStyle = fl;
      ctx.fillRect(0, FLOOR - 40, K.DW, K.DH);
    }),
    cone: K.coneSprite(cv),
    dust: K.makeDust(20261211, 110, [520, 90, 1400, FLOOR - 50]),
  };
}

function pedestal(ctx, s, top, u) {
  const { cx, rx, lead } = s;
  const ry = rx * 0.2;
  if (FLOOR - top > 2) {
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(cx, FLOOR, rx, ry, 0, 0, Math.PI);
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
    const vg = ctx.createLinearGradient(0, top, 0, FLOOR + ry);
    vg.addColorStop(0, "rgba(160,210,255,.18)");
    vg.addColorStop(0.3, "rgba(0,0,0,0)");
    vg.addColorStop(1, "rgba(0,0,0,.45)");
    ctx.fillStyle = vg;
    ctx.fillRect(cx - rx, top - ry, rx * 2, FLOOR - top + ry * 2);
    const sx = cx - rx + ((u + (lead ? 0 : 0.37)) % 1) * rx * 2.6 - rx * 0.3;
    const sh = ctx.createLinearGradient(sx - 60, 0, sx + 60, 0);
    sh.addColorStop(0, "rgba(170,215,255,0)");
    sh.addColorStop(0.5, "rgba(170,215,255,.07)");
    sh.addColorStop(1, "rgba(170,215,255,0)");
    ctx.fillStyle = sh;
    ctx.fillRect(sx - 60, top - ry, 120, FLOOR - top + ry * 2);
    ctx.strokeStyle = K.kit.hexA("#5FB0FF", 0.55);
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(cx, FLOOR - 14, rx, ry, 0, 0, Math.PI); ctx.stroke();
    ctx.restore();
  }
  ctx.beginPath(); ctx.ellipse(cx, top, rx, ry, 0, 0, TAU);
  const tg = ctx.createRadialGradient(cx, top, 0, cx, top, rx);
  tg.addColorStop(0, lead ? "#5C9BFF" : "#3F78E0");
  tg.addColorStop(1, "#122C6A");
  ctx.fillStyle = tg;
  ctx.fill();
  ctx.strokeStyle = K.kit.hexA("#BFE2FF", 0.85);
  ctx.lineWidth = 2.2;
  ctx.stroke();
  ctx.strokeStyle = K.kit.hexA("#7CC0FF", 0.35);
  ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.ellipse(cx, top, rx * 0.82, ry * 0.82, 0, 0, TAU); ctx.stroke();
  const head = TAU * u + s.place * 2.1;
  ctx.save();
  ctx.lineCap = "round";
  for (let i = 0; i < 16; i++) {
    const a0 = head - 0.9 + (0.9 * i) / 16;
    ctx.strokeStyle = `rgba(215,238,255,${0.85 * Math.pow((i + 1) / 16, 2)})`;
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.ellipse(cx, top, rx, ry, 0, a0, a0 + 0.9 / 16 + 0.01); ctx.stroke();
  }
  ctx.restore();
}

function plaque(ctx, B, s, k, u) {
  const ry = s.rx * 0.2;
  const y0 = s.top + ry + (s.lead ? 48 : 36);
  const lift = 12 * (1 - k);
  ctx.save();
  ctx.globalAlpha = k;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.font = K.font(700, s.lead ? 17 : 15, F.m7);
  ctx.fillStyle = K.LABEL;
  K.tracked(ctx, s.cx, y0 + lift, s.lead ? "01 · TOP GAINER" : String(s.place + 1).padStart(2, "0"), 4, "center");
  ctx.font = K.font(700, s.tick.size, F.d7);
  ctx.fillStyle = K.INK;
  ctx.fillText(s.tick.text, s.cx, y0 + (s.lead ? 46 : 34) + lift);
  let metaY = y0 + (s.lead ? 76 : 58);
  if (B.showPct && s.c.pctLabel) {
    const shine = s.lead && u >= SHINE[0] && u < SHINE[1] ? K.seg(u, SHINE) : null;
    K.drawGain(ctx, K.countLabel(s.c, k, u), s.cx, y0 + (s.lead ? 116 : 80) + lift, s.lead ? 66 : 42, { align: "center", shine });
    metaY = y0 + (s.lead ? 150 : 108);
  }
  if (s.metaFit) {
    ctx.font = K.font(600, s.metaFit.size, F.m6);
    ctx.fillStyle = K.SOFT;
    ctx.fillText(s.metaFit.text, s.cx, metaY + lift);
  }
  ctx.restore();
}

function compose(ctx, B, u) {
  K.begin(ctx, B, u);
  const breathe = 0.85 + 0.15 * Math.sin(TAU * u);
  K.glow(ctx, 960, 520, 760, "#2059E0", 0.32 * breathe);
  K.glow(ctx, 960, FLOOR, 900, "#1C4BD0", 0.3, 0.22);
  const lead = B.slots.find((s) => s.lead);
  const tgt = lead.top + 80;
  K.drawCone(ctx, B.cone, 240, -60, lead.cx - 60 + 150 * Math.sin(TAU * u), tgt);
  K.drawCone(ctx, B.cone, 1680, -60, lead.cx + 60 - 150 * Math.sin(TAU * u + 1.1), tgt);
  K.drawCone(ctx, B.cone, lead.cx, -80, lead.cx, tgt, breathe);
  K.drawDust(ctx, B.dust, u);
  K.glow(ctx, 960, FLOOR, 620, "#3C8CFF", 0.35 * breathe, 0.16);
  for (const s of B.slots) {
    const r = rise(s.place, u);
    const top = FLOOR - (FLOOR - s.top) * r;
    pedestal(ctx, s, top, u);
    K.glow(ctx, s.cx, top, s.rx * 0.8, "#8CC8FF", (s.lead ? 0.45 : 0.3) * K.clamp01(r * 2), 0.2);
    const st = coinState(s.place, u);
    const bob = 7 * Math.sin(TAU * (2 * u + s.place * 0.31));
    const sway = 0.14 * Math.sin(TAU * (u + s.place * 0.27));
    const cy = s.top - s.r - 14 + bob + st.dy;
    K.glow(ctx, s.cx, cy, s.lead ? 300 : 200, K.GLOW, (s.lead ? 0.4 : 0.22) * st.alpha);
    K.drawCoin(ctx, s.c, s.cx, cy, s.r, s.sway + sway + st.spin, st.alpha);
    const gt = Math.pow(Math.max(0, Math.sin(TAU * (u * 2 + s.place * 0.23))), 24);
    K.star(ctx, s.cx + s.r * 0.62, cy - s.r * 0.68, s.lead ? 16 : 11, gt * st.alpha);
    const fk = flashOf(s.place, u);
    if (fk > 0) {
      const ry = s.rx * 0.2, g = 1 - fk;
      ctx.save();
      ctx.globalAlpha = fk;
      ctx.strokeStyle = "rgba(210,236,255,.9)";
      ctx.lineWidth = 3 + 4 * fk;
      ctx.beginPath(); ctx.ellipse(s.cx, s.top, s.rx * (0.5 + 0.9 * g), ry * (0.5 + 0.9 * g), 0, 0, TAU); ctx.stroke();
      ctx.restore();
      K.glow(ctx, s.cx, s.top - s.r * 0.5, s.r * 3, "#BFE2FF", 0.55 * fk);
      if (s.lead) {
        const w = 1100 * (0.4 + 0.6 * g);
        const lg = ctx.createLinearGradient(s.cx - w, 0, s.cx + w, 0);
        lg.addColorStop(0, "rgba(140,200,255,0)");
        lg.addColorStop(0.5, `rgba(235,246,255,${0.8 * fk})`);
        lg.addColorStop(1, "rgba(140,200,255,0)");
        ctx.fillStyle = lg;
        ctx.fillRect(s.cx - w, cy - 3, w * 2, 6);
      }
    }
    const pk = plaqueOf(s.place, u);
    if (pk > 0.01 && r > 0.98) plaque(ctx, B, s, pk, u);
  }
  K.finish(ctx, B);
}

module.exports = { n: 3, name: "Podium", build, compose, _clock: { rise, coinState, flashOf, plaqueOf } };
