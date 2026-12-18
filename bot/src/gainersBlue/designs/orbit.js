"use strict";
/**
 * 7 · ORBIT — the leader is a sun in the middle; the other six ride a tilted
 * orbit round it, the nearer ones larger. Each carries its own ticker, gain and
 * price · MC.
 *
 * hold   the whole orbit turns ONE full revolution (every coin passes behind the
 *        sun and comes back to its place), lights run round the ring, the
 *        sun's corona turns; a shine crosses the leader's gain
 * exit   the coins fly outwards and fade, the sun dims
 * enter  the sun ignites with a flash, then the coins spiral in to their
 *        places one by one; the gains count up as they arrive
 */
const K = require("../kit");
const { F, TAU } = K;

const SUN = [960, 560];
const SUN_R = 122;
const ORB = { cx: 960, cy: 600, rx: 650, ry: 232 };
// orbit angles (y down: sin > 0 is the near side), place 1 … 6
const ANGLES = [120, 60, 180, 0, 240, 300].map((d) => (d * Math.PI) / 180);
const REV = [0.16, 0.46];
const SHINE = [0.5, 0.62];
const IGNITE = [0.72, 0.8];
const arriveOf = (i) => [0.78 + i * 0.02, 0.88 + i * 0.02];
const SPIKES = 12;

function coronaSprite(cv) {
  const S = 900, c = S / 2;
  return K.sprite(cv, S, S, (ctx) => {
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, S, S);
    ctx.globalCompositeOperation = "lighter";
    for (let i = 0; i < SPIKES; i++) {
      const a = (i / SPIKES) * TAU;
      const g = ctx.createRadialGradient(c, c, 0, c, c, c);
      g.addColorStop(0, "rgb(90,140,210)");
      g.addColorStop(0.3, "rgb(40,80,150)");
      g.addColorStop(1, "rgb(0,0,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(c, c);
      ctx.arc(c, c, c, a - 0.06, a + 0.06);
      ctx.closePath();
      ctx.fill();
    }
  });
}

function build(cv, list) {
  const scratch = cv.createCanvas(4, 4).getContext("2d");
  const lead = list[0];
  const leadMeta = K.metaOf(lead);
  const sats = list.slice(1).map((c, i) => {
    const meta = K.metaOf(c);
    return {
      i, c, ang: ANGLES[i],
      tick: K.fitTo(scratch, K.tickerOf(c), 300, 700, 28, 14, F.d7),
      metaFit: meta ? K.fitTo(scratch, meta, 300, 600, 15, 11, F.m6) : null,
    };
  });
  return {
    lead,
    leadTick: K.fitTo(scratch, K.tickerOf(lead), 600, 700, 44, 22, F.d7),
    leadMeta: leadMeta ? K.fitTo(scratch, leadMeta, 600, 600, 18, 12, F.m6) : null,
    sats,
    corona: coronaSprite(cv),
    stage: K.stageSprite(cv),
    dust: K.makeDust(7707, 110, [120, 180, 1800, 1020]),
  };
}

function revOf(u) {
  return u < K.HOLD_END ? TAU * K.easeIO(K.seg(u, REV)) : 0;
}

/** Where satellite i is at u: [x, y, depth 0 (far) … 1 (near), alpha, radial scale]. */
function satPos(s, u) {
  let ang = s.ang + revOf(u);
  let rs = 1, a = 1;
  if (u >= K.HOLD_END && u < K.EXIT_END) {
    const t = K.easeIn(K.seg(u, [K.HOLD_END, K.EXIT_END - 0.01]));
    rs = 1 + 0.9 * t;
    a = 1 - t;
  } else if (u >= K.EXIT_END) {
    const t = K.seg(u, arriveOf(s.i));
    const e = K.easeOut(t);
    rs = K.lerp(2.2, 1, e);
    ang += -1.6 * (1 - e);
    a = K.clamp01(t * 2.5);
  }
  const x = ORB.cx + ORB.rx * rs * Math.cos(ang);
  const y = ORB.cy + ORB.ry * rs * Math.sin(ang);
  return { x, y, depth: (Math.sin(ang) + 1) / 2, a, ang };
}

function drawOrbitHalf(ctx, u, front, a) {
  ctx.save();
  ctx.globalAlpha = a;
  const from = front ? 0 : Math.PI, to = front ? Math.PI : TAU;
  ctx.strokeStyle = front ? "rgba(150,205,255,.42)" : "rgba(110,170,255,.2)";
  ctx.lineWidth = front ? 2.2 : 1.4;
  ctx.beginPath();
  ctx.ellipse(ORB.cx, ORB.cy, ORB.rx, ORB.ry, 0, from, to);
  ctx.stroke();
  ctx.strokeStyle = front ? "rgba(150,205,255,.14)" : "rgba(110,170,255,.08)";
  ctx.beginPath();
  ctx.ellipse(ORB.cx, ORB.cy, ORB.rx * 0.82, ORB.ry * 0.82, 0, from, to);
  ctx.stroke();
  ctx.lineCap = "round";
  for (const [k, ph] of [[1, 0], [1, 0.5]]) {
    const head = TAU * (k * u + ph);
    for (let i = 0; i < 24; i++) {
      const t0 = head - 0.9 + (0.9 * i) / 24, t1 = t0 + 0.9 / 24 + 0.004;
      if ((Math.sin((t0 + t1) / 2) > 0) !== front) continue;
      const kk = Math.pow((i + 1) / 24, 2);
      ctx.strokeStyle = `rgba(220,240,255,${0.9 * kk})`;
      ctx.lineWidth = 2 + 3 * kk;
      ctx.beginPath(); ctx.ellipse(ORB.cx, ORB.cy, ORB.rx, ORB.ry, 0, t0, t1); ctx.stroke();
    }
  }
  ctx.restore();
}

function drawSat(ctx, B, s, u) {
  const p = satPos(s, u);
  if (!(p.a > 0.01)) return;
  const sc = 0.78 + 0.22 * p.depth;
  const r = 56 * sc;
  ctx.save();
  ctx.globalAlpha = p.a * (0.55 + 0.45 * p.depth);
  K.glow(ctx, p.x, p.y, r * 2.8, K.GLOW, 0.35);
  K.drawCoin(ctx, s.c, p.x, p.y, r, 0.2 * Math.sin(TAU * (u + s.i * 0.17)));
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.font = K.font(700, Math.round(13 * sc + 2), F.m7);
  ctx.fillStyle = K.LABEL;
  K.tracked(ctx, p.x, p.y - r - 12, String(s.i + 2).padStart(2, "0"), 3, "center");
  ctx.font = K.font(700, Math.max(12, Math.round(s.tick.size * sc)), F.d7);
  ctx.fillStyle = K.INK;
  ctx.fillText(s.tick.text, p.x, p.y + r + 30 * sc);
  let metaY = p.y + r + 54 * sc;
  if (B.showPct && s.c.pctLabel) {
    const gk = u >= K.EXIT_END ? K.easeOut(K.seg(u, arriveOf(s.i))) : 1;
    K.drawGain(ctx, K.countLabel(s.c, gk, u), p.x, p.y + r + 66 * sc, Math.round(34 * sc), { align: "center" });
    metaY = p.y + r + 90 * sc;
  }
  if (s.metaFit) {
    ctx.font = K.font(600, Math.max(10, Math.round(s.metaFit.size * sc)), F.m6);
    ctx.fillStyle = K.SOFT;
    ctx.fillText(s.metaFit.text, p.x, metaY);
  }
  ctx.restore();
}

function compose(ctx, B, u) {
  K.begin(ctx, B, u, { cy: 0.5 });
  const breathe = 0.85 + 0.15 * Math.sin(TAU * u);
  let sunK = 1;
  if (u >= K.HOLD_END && u < K.EXIT_END) sunK = 1 - 0.85 * K.easeIn(K.seg(u, [K.HOLD_END, K.EXIT_END - 0.01]));
  else if (u >= K.EXIT_END) sunK = 0.15 + 0.85 * K.easeBack(K.seg(u, IGNITE));
  K.glow(ctx, SUN[0], SUN[1], 900, "#1D4ED8", 0.34 * breathe * K.clamp01(sunK));
  K.drawDust(ctx, B.dust, u);
  // the corona
  ctx.save();
  ctx.translate(SUN[0], SUN[1]);
  ctx.rotate((TAU / SPIKES) * u);
  ctx.globalCompositeOperation = "lighter";
  ctx.globalAlpha = 0.6 * breathe * K.clamp01(sunK);
  ctx.scale(sunK, sunK);
  ctx.drawImage(B.corona, -B.corona.width / 2, -B.corona.height / 2);
  ctx.restore();
  drawOrbitHalf(ctx, u, false, 1);
  const order = [...B.sats].sort((a, b) => satPos(a, u).depth - satPos(b, u).depth);
  for (const s of order) if (satPos(s, u).depth < 0.5) drawSat(ctx, B, s, u);
  // the sun
  const bob = 6 * Math.sin(TAU * 2 * u);
  K.glow(ctx, SUN[0], SUN[1] + bob, SUN_R * 2.6, "#7FB8FF", 0.5 * K.clamp01(sunK));
  K.drawCoin(ctx, B.lead, SUN[0], SUN[1] + bob, SUN_R * Math.max(0.01, sunK), 0.16 * Math.sin(TAU * u), K.clamp01(sunK * 1.2));
  if (u >= IGNITE[1] && u < IGNITE[1] + 0.05) {
    const fk = 1 - K.seg(u, [IGNITE[1], IGNITE[1] + 0.05]);
    K.glow(ctx, SUN[0], SUN[1], SUN_R * 3.4, "#E0F0FF", 0.7 * fk);
  }
  drawOrbitHalf(ctx, u, true, 1);
  // the leader's plate, under the sun
  const tk = K.life(u, [0.8, 0.86]);
  ctx.save();
  ctx.globalAlpha = tk;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.font = K.font(700, 16, F.m7);
  ctx.fillStyle = K.LABEL;
  K.tracked(ctx, SUN[0], SUN[1] - SUN_R - 26, "01 · TOP GAINER", 4, "center");
  ctx.font = K.font(700, B.leadTick.size, F.d7);
  ctx.fillStyle = K.INK;
  ctx.fillText(B.leadTick.text, SUN[0], SUN[1] + SUN_R + 56);
  let metaY = SUN[1] + SUN_R + 92;
  if (B.showPct && B.lead.pctLabel) {
    const gk = K.life(u, [0.8, 0.9]);
    const shine = u >= SHINE[0] && u < SHINE[1] ? K.seg(u, SHINE) : null;
    K.drawGain(ctx, K.countLabel(B.lead, gk, u), SUN[0], SUN[1] + SUN_R + 134, 76, { align: "center", shine });
    metaY = SUN[1] + SUN_R + 170;
  }
  if (B.leadMeta) {
    ctx.font = K.font(600, B.leadMeta.size, F.m6);
    ctx.fillStyle = K.SOFT;
    ctx.fillText(B.leadMeta.text, SUN[0], metaY);
  }
  ctx.restore();
  for (const s of order) if (satPos(s, u).depth >= 0.5) drawSat(ctx, B, s, u);
  K.finish(ctx, B);
}

module.exports = { n: 7, name: "Orbit", build, compose };
