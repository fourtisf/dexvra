"use strict";
/**
 * 5 · COMET — five comets of light racing to the right. How far each ran is its
 * gain against the day's best; the coin is the comet's head, the gain rides
 * just ahead of it.
 *
 * hold   sparks stream off every tail, the heads pulse, the far field streams
 *        past; a shine crosses the leader's gain
 * exit   the comets fly off to the right and fade
 * enter  they fire from the start line one after another, each gain counting
 *        up as its head travels
 */
const K = require("../kit");
const { F, TAU } = K;

const LABEL_X = K.M;
const X0 = 600;
const X1 = 1420;
const TOP = 250;
const BOTTOM = 1010;
const LEAD_H = 200;
const SHINE = [0.3, 0.44];
const fireOf = (i) => [0.74 + i * 0.022, 0.86 + i * 0.022];

function build(cv, list) {
  const scratch = cv.createCanvas(4, 4).getContext("2d");
  const max = Math.max(...list.map((c) => Number(c.pct) || 0), 0);
  const restH = list.length > 1 ? (BOTTOM - TOP - LEAD_H) / (list.length - 1) : 0;
  let y = TOP;
  const lanes = list.map((c, i) => {
    const lead = i === 0;
    const h = lead ? LEAD_H : restH;
    const meta = K.metaOf(c);
    const lane = {
      i, c, lead, y, h, mid: y + h / 2,
      len: (X1 - X0) * (max > 0 ? Math.max(0, (Number(c.pct) || 0) / max) : 0),
      r: lead ? 64 : 44,
      tick: K.fitTo(scratch, K.tickerOf(c), X0 - LABEL_X - 90, 700, lead ? 52 : 32, 16, F.d7),
      metaFit: meta ? K.fitTo(scratch, meta, X0 - LABEL_X - 70, 600, lead ? 18 : 15, 11, F.m6) : null,
    };
    y += h;
    return lane;
  });
  const r = K.rng(5505);
  const sparks = lanes.map(() => Array.from({ length: 22 }, () => ({ p: r(), k: 1 + Math.floor(r() * 3), dy: r() - 0.5, s: 0.8 + r() * 2 })));
  const field = Array.from({ length: 70 }, () => ({ y: 200 + r() * 820, x: r(), len: 60 + r() * 240, a: 0.05 + r() * 0.12, k: 1 + Math.floor(r() * 2) }));
  return { lanes, sparks, field, stage: K.stageSprite(cv) };
}

/** 0 … 1 how far the comet has run; > 1 while it flies off (exit). */
function runOf(i, u) {
  if (u < K.HOLD_END) return 1;
  if (u < K.EXIT_END) return 1 + K.easeIn(K.seg(u, [K.HOLD_END, K.EXIT_END - 0.01]));
  return K.easeOut(K.seg(u, fireOf(i)));
}

function compose(ctx, B, u) {
  K.begin(ctx, B, u, { cam: 0.008 });
  const breathe = 0.85 + 0.15 * Math.sin(TAU * u);
  K.glow(ctx, 1300, 380, 900, "#1F55D8", 0.3 * breathe);
  K.glow(ctx, 300, 900, 700, "#0F3BA8", 0.22);
  // the far field streaming past, whole passes a loop
  for (const f of B.field) {
    const x = ((((f.x - u * f.k) % 1) + 1) % 1) * (K.DW + f.len) - f.len;
    const g = ctx.createLinearGradient(x, 0, x + f.len, 0);
    g.addColorStop(0, "rgba(150,200,255,0)");
    g.addColorStop(1, `rgba(150,200,255,${f.a})`);
    ctx.strokeStyle = g;
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(x, f.y); ctx.lineTo(x + f.len, f.y); ctx.stroke();
  }
  for (const L of B.lanes) {
    const run = runOf(L.i, u);
    const fly = Math.max(0, run - 1);
    const a = 1 - fly;
    const head = X0 + L.len * Math.min(1, run) + 700 * fly;
    const labK = K.life(u, [fireOf(L.i)[0] + 0.01, fireOf(L.i)[0] + 0.06]);
    // lane hairline and track
    ctx.strokeStyle = "rgba(110,150,230,.10)";
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(LABEL_X, L.y + L.h); ctx.lineTo(K.DW - K.M, L.y + L.h); ctx.stroke();
    ctx.strokeStyle = "rgba(90,140,240,.14)";
    ctx.beginPath(); ctx.moveTo(X0, L.mid); ctx.lineTo(X1, L.mid); ctx.stroke();
    // the label block
    ctx.save();
    ctx.globalAlpha = labK;
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.font = K.font(700, L.lead ? 22 : 17, F.m7);
    ctx.fillStyle = L.lead ? "#9ED0FF" : "#5C76AA";
    K.tracked(ctx, LABEL_X, L.lead ? L.mid - 40 : L.mid + 6, String(L.i + 1).padStart(2, "0"), 3);
    if (L.lead) {
      ctx.font = K.font(600, 15, F.m6);
      ctx.fillStyle = "#7FA6E0";
      K.tracked(ctx, LABEL_X + 48, L.mid - 40, "TOP GAINER", 4);
    }
    const tx = L.lead ? LABEL_X : LABEL_X + 54;
    ctx.font = K.font(700, L.tick.size, F.d7);
    ctx.fillStyle = K.INK;
    ctx.fillText(L.tick.text, tx, L.lead ? L.mid + 16 : L.mid + 4);
    if (L.metaFit) {
      ctx.font = K.font(600, L.metaFit.size, F.m6);
      ctx.fillStyle = K.SOFT;
      ctx.fillText(L.metaFit.text, tx, L.lead ? L.mid + 50 : L.mid + 30);
    }
    ctx.restore();
    if (!(a > 0.01) || !(u >= fireOf(L.i)[0] || u < K.EXIT_END)) continue;
    ctx.save();
    ctx.globalAlpha = a;
    const th = L.lead ? 38 : 20;
    const tail0 = Math.max(X0, head - Math.max(L.len, 120) * (fly > 0 ? 1.4 : 1));
    const cg = ctx.createLinearGradient(tail0, 0, head, 0);
    cg.addColorStop(0, "rgba(40,90,220,0)");
    cg.addColorStop(0.6, `rgba(47,107,255,${L.lead ? 0.55 : 0.45})`);
    cg.addColorStop(1, `rgba(154,216,255,${L.lead ? 0.95 : 0.85})`);
    ctx.fillStyle = cg;
    ctx.beginPath(); ctx.moveTo(tail0, L.mid); ctx.lineTo(head, L.mid - th / 2); ctx.lineTo(head, L.mid + th / 2); ctx.closePath(); ctx.fill();
    const core = ctx.createLinearGradient(tail0, 0, head, 0);
    core.addColorStop(0, "rgba(255,255,255,0)");
    core.addColorStop(1, "rgba(235,247,255,.9)");
    ctx.strokeStyle = core;
    ctx.lineWidth = L.lead ? 2.6 : 1.6;
    ctx.beginPath(); ctx.moveTo(tail0 + (head - tail0) * 0.3, L.mid); ctx.lineTo(head, L.mid); ctx.stroke();
    // sparks streaming off the tail
    const span = Math.max(80, head - tail0);
    for (const s of B.sparks[L.i]) {
      const p = (s.p + u * s.k) % 1;
      const x = head - p * span * 0.8;
      const yy = L.mid + s.dy * th * (0.6 + 2.2 * p);
      ctx.fillStyle = `rgba(200,232,255,${0.7 * (1 - p)})`;
      ctx.beginPath(); ctx.arc(x, yy, s.s * (L.lead ? 1.3 : 1), 0, TAU); ctx.fill();
    }
    // the head
    const pulse = 0.85 + 0.15 * Math.sin(TAU * (3 * u + L.i * 0.2));
    K.glow(ctx, head, L.mid, L.r * (L.lead ? 4 : 3) * pulse, K.GLOW, L.lead ? 0.5 : 0.36);
    const spin = u >= K.EXIT_END ? 2 * TAU * (1 - K.easeOut(K.seg(u, fireOf(L.i)))) : 0;
    K.drawCoin(ctx, L.c, head, L.mid, L.r, 0.18 * Math.sin(TAU * (u + L.i * 0.17)) + spin);
    // the gain, riding ahead of the head
    if (B.showPct && L.c.pctLabel) {
      const shine = L.lead && u >= SHINE[0] && u < SHINE[1] ? K.seg(u, SHINE) : null;
      ctx.textBaseline = "middle";
      K.drawGain(ctx, K.countLabel(L.c, Math.min(1, run), u), head + L.r + (L.lead ? 30 : 20), L.mid + (L.lead ? 32 : 13), L.lead ? 92 : 38, { shine });
    }
    ctx.restore();
  }
  K.finish(ctx, B);
}

module.exports = { n: 5, name: "Comet", build, compose };
