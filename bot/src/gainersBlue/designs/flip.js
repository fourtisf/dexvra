"use strict";
/**
 * 4 · FLIP — four tall glass cards, rank 1 to 4, that turn over. The back of
 * every card is the Dexvra gem.
 *
 * hold   a wave runs along the row: each card turns a full circle in turn; the
 *        cards float, a sheen crosses each glass, a shine crosses the leader's gain
 * exit   the cards turn to their backs and sink away
 * enter  they rise back showing the gem, then turn over one by one, and each
 *        gain counts up as its card lands face up
 */
const K = require("../kit");
const { F, TAU } = K;

const W = 380;
const H = 600;
const GAP = 32;
const TOP = 296;
const SHINE = [0.5, 0.62];

const waveOf = (i) => [0.1 + i * 0.065, 0.24 + i * 0.065];
const riseOf = (i) => [0.72 + i * 0.03, 0.8 + i * 0.03];
const turnOf = (i) => [0.78 + i * 0.035, 0.86 + i * 0.035];

function cardCanvas(cv) {
  const c = cv.createCanvas(Math.round(W * K.K), Math.round(H * K.K));
  return c;
}

function backSprite(cv) {
  const c = cardCanvas(cv);
  const ctx = c.getContext("2d");
  ctx.scale(K.K, K.K);
  K.kit.roundRect(ctx, 2, 2, W - 4, H - 4, 26);
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, "#14347F");
  g.addColorStop(0.5, "#0A1C4A");
  g.addColorStop(1, "#050E28");
  ctx.fillStyle = g;
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.strokeStyle = "rgba(120,175,255,.10)";
  ctx.lineWidth = 1.2;
  for (let i = -H; i < W + H; i += 26) { ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i - H, H); ctx.stroke(); }
  ctx.restore();
  K.glow(ctx, W / 2, H / 2, 220, "#3B82F6", 0.45);
  K.kit.drawGem(ctx, W / 2 - 80, H / 2 - 84, 160);
  ctx.strokeStyle = "rgba(170,215,255,.6)";
  ctx.lineWidth = 2;
  K.kit.roundRect(ctx, 2, 2, W - 4, H - 4, 26);
  ctx.stroke();
  ctx.strokeStyle = "rgba(170,215,255,.18)";
  K.kit.roundRect(ctx, 16, 16, W - 32, H - 32, 18);
  ctx.stroke();
  return c;
}

function build(cv, list) {
  const scratch = cv.createCanvas(4, 4).getContext("2d");
  const max = Math.max(...list.map((c) => Number(c.pct) || 0), 0);
  const total = W * list.length + GAP * (list.length - 1);
  const cards = list.map((c, i) => {
    const meta = K.metaOf(c);
    return {
      i, c, x: 960 - total / 2 + i * (W + GAP),
      tick: K.fitTo(scratch, K.tickerOf(c), W - 60, 700, 42, 20, F.d7),
      name: c.name && c.name !== c.symbol ? K.fitTo(scratch, String(c.name), W - 60, 500, 22, 14, F.d5) : null,
      metaFit: meta ? K.fitTo(scratch, meta, W - 50, 600, 17, 12, F.m6) : null,
      frac: max > 0 ? Math.max(0, (Number(c.pct) || 0) / max) : 0,
      cv: cardCanvas(cv),
    };
  });
  return { cards, back: backSprite(cv), stage: K.stageSprite(cv), dust: K.makeDust(4404, 90, [80, 200, 1840, 1000]) };
}

/** Paint a card's face into its own canvas, at loop position u. */
function paintFront(B, card, u, gk) {
  const ctx = card.cv.getContext("2d");
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, card.cv.width, card.cv.height);
  ctx.setTransform(K.K, 0, 0, K.K, 0, 0);
  const lead = card.i === 0;
  K.kit.roundRect(ctx, 2, 2, W - 4, H - 4, 26);
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, lead ? "#1E4AA8" : "#173C8C");
  g.addColorStop(0.55, lead ? "#0F2A6A" : "#0C2257");
  g.addColorStop(1, "#06112E");
  ctx.fillStyle = g;
  ctx.fill();
  ctx.save();
  ctx.clip();
  K.glow(ctx, W / 2, 170, 260, "#4A8CFF", lead ? 0.5 : 0.32);
  // the ghost rank numeral
  ctx.font = K.font(700, 300, F.d7);
  ctx.textAlign = "right";
  ctx.textBaseline = "alphabetic";
  ctx.strokeStyle = "rgba(150,200,255,.12)";
  ctx.lineWidth = 2.5;
  ctx.strokeText(String(card.i + 1), W - 18, 300);
  // a sheen crossing the glass, once a loop
  const sp = ((u + card.i * 0.17) % 1) * (W + H) * 1.4 - H * 0.4;
  const sg = ctx.createLinearGradient(sp - 90, 0, sp + 90, 0);
  sg.addColorStop(0, "rgba(190,225,255,0)");
  sg.addColorStop(0.5, "rgba(190,225,255,.10)");
  sg.addColorStop(1, "rgba(190,225,255,0)");
  ctx.fillStyle = sg;
  ctx.save();
  ctx.transform(1, 0, -0.5, 1, 0, 0);
  ctx.fillRect(sp - 90 + H * 0.25, 0, 180, H);
  ctx.restore();
  ctx.restore();
  ctx.strokeStyle = lead ? "rgba(190,228,255,.8)" : "rgba(150,200,255,.42)";
  ctx.lineWidth = lead ? 2.5 : 1.8;
  K.kit.roundRect(ctx, 2, 2, W - 4, H - 4, 26);
  ctx.stroke();
  // rank and the leader's tag
  ctx.textAlign = "left";
  ctx.font = K.font(700, 18, F.m7);
  ctx.fillStyle = K.LABEL;
  K.tracked(ctx, 28, 48, String(card.i + 1).padStart(2, "0"), 4);
  if (lead) {
    ctx.font = K.font(700, 13, F.m7);
    const tw = 112;
    ctx.fillStyle = "rgba(120,180,255,.2)";
    K.kit.roundRect(ctx, W - 28 - tw, 28, tw, 28, 14);
    ctx.fill();
    ctx.fillStyle = "#CFE6FF";
    ctx.textBaseline = "middle";
    K.tracked(ctx, W - 28 - tw / 2, 43, "TOP GAINER", 2, "center");
    ctx.textBaseline = "alphabetic";
  }
  // the coin
  const bob = 5 * Math.sin(TAU * (2 * u + card.i * 0.25));
  K.drawCoin(ctx, card.c, W / 2, 178 + bob, 92, 0.16 * Math.sin(TAU * (u + card.i * 0.2)));
  // type
  ctx.textAlign = "center";
  ctx.font = K.font(700, card.tick.size, F.d7);
  ctx.fillStyle = K.INK;
  ctx.fillText(card.tick.text, W / 2, 334);
  if (card.name) {
    ctx.font = K.font(500, card.name.size, F.d5);
    ctx.fillStyle = K.SOFT;
    ctx.fillText(card.name.text, W / 2, 368);
  }
  if (B.showPct && card.c.pctLabel) {
    const shine = lead && u >= SHINE[0] && u < SHINE[1] ? K.seg(u, SHINE) : null;
    K.drawGain(ctx, K.countLabel(card.c, gk, u), W / 2, 452, 70, { align: "center", shine });
  }
  if (card.metaFit) {
    ctx.font = K.font(600, card.metaFit.size, F.m6);
    ctx.fillStyle = K.SOFT;
    ctx.fillText(card.metaFit.text, W / 2, B.showPct && card.c.pctLabel ? 494 : 452);
  }
  // the bar: the gain against the day's best
  if (B.showPct && card.c.pctLabel) {
    const bx = 40, bw = W - 80, by = 532;
    ctx.fillStyle = "rgba(120,170,255,.16)";
    K.kit.roundRect(ctx, bx, by, bw, 8, 4);
    ctx.fill();
    const fw = Math.max(8, bw * card.frac * K.clamp01(gk));
    const bg = ctx.createLinearGradient(bx, 0, bx + bw, 0);
    bg.addColorStop(0, "#3B82F6");
    bg.addColorStop(1, "#BFE6FF");
    ctx.fillStyle = bg;
    K.kit.roundRect(ctx, bx, by, fw, 8, 4);
    ctx.fill();
  }
}

function cardState(i, u) {
  if (u < K.HOLD_END) return { turn: TAU * K.easeIO(K.seg(u, waveOf(i))), dy: 0, a: 1, gk: 1 };
  if (u < K.EXIT_END) {
    const t = K.seg(u, [K.HOLD_END, K.EXIT_END - 0.01]);
    return { turn: Math.PI * K.easeIO(K.clamp01(t * 1.6)), dy: 260 * K.easeIn(t), a: 1 - K.easeIn(t), gk: 1 };
  }
  const r = K.seg(u, riseOf(i));
  const tw = turnOf(i);
  const t = K.seg(u, tw);
  return {
    turn: Math.PI * (1 - K.easeOut(t)),
    dy: 300 * (1 - K.easeOut(r)),
    a: K.clamp01(r * 2.5),
    gk: K.easeOut(K.seg(u, [tw[0] + 0.03, tw[1] + 0.025])),
  };
}

function compose(ctx, B, u) {
  K.begin(ctx, B, u);
  const breathe = 0.85 + 0.15 * Math.sin(TAU * u);
  K.glow(ctx, 960, 560, 900, "#1D4ED8", 0.34 * breathe);
  K.glow(ctx, 960, 920, 1000, "#2563EB", 0.25, 0.14);
  K.drawDust(ctx, B.dust, u);
  for (const card of B.cards) {
    const st = cardState(card.i, u);
    if (!(st.a > 0.01)) continue;
    const cos = Math.cos(st.turn);
    const sx = Math.max(0.02, Math.abs(cos));
    const bob = 6 * Math.sin(TAU * (2 * u + card.i * 0.21));
    const y = TOP + st.dy + bob - (card.i === 0 ? 14 : 0);
    const cx = card.x + W / 2;
    // the reflection on the floor
    K.glow(ctx, cx, TOP + H + 40, W * 0.7 * sx, "#3B82F6", 0.28 * st.a, 0.12);
    ctx.save();
    ctx.globalAlpha = st.a;
    ctx.translate(cx, y + H / 2);
    if (cos >= 0) {
      paintFront(B, card, u, st.gk);
      ctx.scale(sx, 1);
      ctx.drawImage(card.cv, -W / 2, -H / 2, W, H);
    } else {
      ctx.scale(sx, 1);
      ctx.drawImage(B.back, -W / 2, -H / 2, W, H);
    }
    // the card goes darker as it turns edge-on
    const shade = 1 - sx;
    if (shade > 0.02) {
      ctx.globalAlpha = st.a * 0.55 * shade;
      ctx.fillStyle = "#020814";
      K.kit.roundRect(ctx, -W / 2, -H / 2, W, H, 26);
      ctx.fill();
    }
    ctx.restore();
    if (card.i === 0 && cos >= 0) K.glow(ctx, cx, y - 6, 160, "#8CC8FF", 0.2 * st.a, 0.25);
  }
  K.finish(ctx, B);
}

module.exports = { n: 4, name: "Flip", build, compose };
