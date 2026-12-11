"use strict";
/**
 * 1 · HALO — the one gainer as a giant coin inside three tilted rings of light,
 * rays turning behind it, the gain huge underneath.
 *
 * hold   the rays turn (one ray-step a loop), a comet of light runs round each
 *        ring, the coin sways and turns a full circle; a shine crosses the gain
 * exit   the coin falls away into the distance, the rings close
 * enter  the rings open, the coin flies in from the camera spinning and lands
 *        with a flash; the ticker rises and the gain counts up
 */
const K = require("../kit");
const { F, TAU } = K;

const CX = 960;
const CY = 430;
const R = 168;
const RAYS = 18;
const RINGS = [
  { rx: 330, ry: 74, tilt: -0.32, k: 1, ph: 0.0 },
  { rx: 300, ry: 64, tilt: 0.36, k: 2, ph: 0.35 },
  { rx: 372, ry: 52, tilt: 0.04, k: 1, ph: 0.62 },
];
const SPIN = [0.1, 0.3];
const SHINE = [0.32, 0.46];
const FLASH = [0.9, 0.955];

function raysSprite(cv) {
  const S = 1500, c = S / 2;
  return K.sprite(cv, S, S, (ctx) => {
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, S, S);
    ctx.globalCompositeOperation = "lighter";
    for (let i = 0; i < RAYS; i++) {
      const a = (i / RAYS) * TAU;
      const g = ctx.createRadialGradient(c, c, 0, c, c, c);
      g.addColorStop(0, "rgb(70,110,170)");
      g.addColorStop(0.35, "rgb(34,62,120)");
      g.addColorStop(1, "rgb(0,0,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(c, c);
      ctx.arc(c, c, c, a - 0.045, a + 0.045);
      ctx.closePath();
      ctx.fill();
    }
  });
}

function build(cv, list) {
  const scratch = cv.createCanvas(4, 4).getContext("2d");
  const c = list[0];
  const meta = K.metaOf(c);
  return {
    c,
    tick: K.fitTo(scratch, K.tickerOf(c), 1300, 700, 66, 30, F.d7),
    name: c.name && c.name !== c.symbol ? K.fitTo(scratch, String(c.name), 900, 500, 26, 16, F.d5) : null,
    metaFit: meta ? K.fitTo(scratch, meta, 1100, 600, 20, 14, F.m6) : null,
    rays: raysSprite(cv),
    stage: K.stageSprite(cv),
    dust: K.makeDust(4410, 90, [300, 120, 1620, 980]),
  };
}

function ringPoint(rg, th, s) {
  const x = rg.rx * s * Math.cos(th), y = rg.ry * s * Math.sin(th);
  return [CX + x * Math.cos(rg.tilt) - y * Math.sin(rg.tilt), CY + x * Math.sin(rg.tilt) + y * Math.cos(rg.tilt)];
}

/** Half a ring and its comet: `front` = the half nearer the camera (sin θ > 0). */
function drawRing(ctx, rg, u, s, a, front) {
  if (!(a > 0.01) || !(s > 0.01)) return;
  ctx.save();
  ctx.globalAlpha = a;
  ctx.lineCap = "round";
  const from = front ? 0 : Math.PI, to = front ? Math.PI : TAU;
  ctx.strokeStyle = front ? "rgba(150,205,255,.55)" : "rgba(110,170,255,.28)";
  ctx.lineWidth = front ? 2.4 : 1.6;
  ctx.beginPath();
  for (let i = 0; i <= 48; i++) {
    const p = ringPoint(rg, from + ((to - from) * i) / 48, s);
    if (i) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]);
  }
  ctx.stroke();
  const head = TAU * (rg.k * u + rg.ph);
  for (let i = 0; i < 26; i++) {
    const t0 = head - 1.3 + (1.3 * i) / 26, t1 = t0 + 1.3 / 26 + 0.004;
    const mid = (t0 + t1) / 2;
    if ((Math.sin(mid) > 0) !== front) continue;
    const p0 = ringPoint(rg, t0, s), p1 = ringPoint(rg, t1, s);
    const k = Math.pow((i + 1) / 26, 2);
    ctx.strokeStyle = `rgba(220,240,255,${0.95 * k})`;
    ctx.lineWidth = 2 + 4 * k;
    ctx.beginPath(); ctx.moveTo(p0[0], p0[1]); ctx.lineTo(p1[0], p1[1]); ctx.stroke();
  }
  const hp = ringPoint(rg, head, s);
  if ((Math.sin(head) > 0) === front) K.glow(ctx, hp[0], hp[1], 34, "#CFE8FF", 0.85);
  ctx.restore();
}

function coinState(u) {
  if (u < K.HOLD_END) return { s: 1, a: 1, spin: TAU * K.easeIO(K.seg(u, SPIN)) };
  if (u < K.EXIT_END) {
    const t = K.easeIn(K.seg(u, [K.HOLD_END, K.EXIT_END - 0.01]));
    return { s: 1 - 0.75 * t, a: 1 - t, spin: Math.PI * t };
  }
  const t = K.seg(u, [0.78, 0.9]);
  const e = K.easeOut(t);
  return { s: K.lerp(2.6, 1, e), a: K.clamp01(t * 3), spin: 2 * TAU * (1 - e) };
}

function compose(ctx, B, u) {
  K.begin(ctx, B, u, { cy: 0.42 });
  const breathe = 0.85 + 0.15 * Math.sin(TAU * u);
  const ringK = K.life(u, [0.72, 0.84], { ease: K.easeBack });
  // rays and the bloom behind the coin
  ctx.save();
  ctx.translate(CX, CY);
  ctx.rotate((TAU / RAYS) * u);
  ctx.globalCompositeOperation = "lighter";
  ctx.globalAlpha = 0.55 * breathe * K.clamp01(ringK);
  ctx.drawImage(B.rays, -B.rays.width / 2, -B.rays.height / 2);
  ctx.restore();
  K.glow(ctx, CX, CY, 620, "#2563EB", 0.42 * breathe);
  K.drawDust(ctx, B.dust, u);
  for (const rg of RINGS) drawRing(ctx, rg, u, ringK, K.clamp01(ringK), false);
  // the coin
  const st = coinState(u);
  const bob = 8 * Math.sin(TAU * 2 * u);
  const sway = 0.16 * Math.sin(TAU * u);
  K.glow(ctx, CX, CY + bob, 330, K.GLOW, 0.5 * st.a);
  K.drawCoin(ctx, B.c, CX, CY + bob, R * st.s, 0.18 + sway + st.spin, st.a);
  const gt = Math.pow(Math.max(0, Math.sin(TAU * (u * 2 + 0.1))), 24);
  K.star(ctx, CX + R * 0.6, CY + bob - R * 0.7, 20, gt * st.a);
  for (const rg of RINGS) drawRing(ctx, rg, u, ringK, K.clamp01(ringK), true);
  // the landing
  if (u >= FLASH[0] && u < FLASH[1]) {
    const fk = 1 - K.seg(u, FLASH);
    K.glow(ctx, CX, CY, R * 3.2, "#D6ECFF", 0.6 * fk);
    ctx.save();
    ctx.globalAlpha = fk;
    ctx.strokeStyle = "rgba(220,240,255,.9)";
    ctx.lineWidth = 3 + 5 * fk;
    const g = 1 - fk;
    ctx.beginPath(); ctx.arc(CX, CY, R * (1.05 + 1.4 * g), 0, TAU); ctx.stroke();
    const w = 1200 * (0.4 + 0.6 * g);
    const lg = ctx.createLinearGradient(CX - w, 0, CX + w, 0);
    lg.addColorStop(0, "rgba(140,200,255,0)");
    lg.addColorStop(0.5, `rgba(235,246,255,${0.85 * fk})`);
    lg.addColorStop(1, "rgba(140,200,255,0)");
    ctx.fillStyle = lg;
    ctx.fillRect(CX - w, CY - 3, w * 2, 6);
    ctx.restore();
  }
  // the type
  const tk = K.life(u, [0.86, 0.92]);
  const gk = K.life(u, [0.88, 0.96]);
  const lift = (k) => 18 * (1 - k);
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.globalAlpha = tk;
  ctx.font = K.font(700, 18, F.m7);
  ctx.fillStyle = K.LABEL;
  K.tracked(ctx, CX, 682 + lift(tk), "01 · TOP GAINER", 5, "center");
  ctx.font = K.font(700, B.tick.size, F.d7);
  ctx.fillStyle = K.INK;
  let tickY = 750;
  if (B.name) {
    const w = ctx.measureText(B.tick.text).width;
    ctx.textAlign = "left";
    ctx.font = K.font(500, B.name.size, F.d5);
    const wn = ctx.measureText(B.name.text).width;
    const x0 = CX - (w + 24 + wn) / 2;
    ctx.font = K.font(700, B.tick.size, F.d7);
    ctx.fillStyle = K.INK;
    ctx.fillText(B.tick.text, x0, tickY + lift(tk));
    ctx.font = K.font(500, B.name.size, F.d5);
    ctx.fillStyle = K.SOFT;
    ctx.fillText(B.name.text, x0 + w + 24, tickY + lift(tk));
    ctx.textAlign = "center";
  } else {
    ctx.fillText(B.tick.text, CX, tickY + lift(tk));
  }
  ctx.restore();
  let metaY = 812;
  if (B.showPct && B.c.pctLabel) {
    ctx.save();
    ctx.globalAlpha = gk;
    const shine = u >= SHINE[0] && u < SHINE[1] ? K.seg(u, SHINE) : null;
    K.drawGain(ctx, K.countLabel(B.c, gk, u), CX, 912 + lift(gk), 150, { align: "center", shine });
    ctx.restore();
    metaY = 966;
  }
  if (B.metaFit) {
    ctx.save();
    ctx.globalAlpha = tk;
    ctx.textAlign = "center";
    ctx.font = K.font(600, B.metaFit.size, F.m6);
    ctx.fillStyle = K.SOFT;
    ctx.fillText(B.metaFit.text, CX, metaY + lift(tk));
    ctx.restore();
  }
  K.finish(ctx, B);
}

module.exports = { n: 1, name: "Halo", build, compose };
