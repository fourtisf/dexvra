// The third set ("ok tambahkan semuanya"): what the bots post that the first
// two sets still did not have.
//
//   tier  — the tier badge on every listing and trending post (the admin
//           bot's `tier_emojis`: Diamond, Gold, Platinum, Silver, Bronze,
//           Xpress), each uploaded under the character that template ships
//   raid  — the raid card's own icons (bot/src/raid/card.js STYLE_DEFAULT:
//           ❤️ 💬 🔁 🤝 ▰ ▱); ❤️ and 💬 were in the second set, and the bar's
//           segments are uploaded under 🟩 ⬜ (▰ ▱ are not emoji)
//   small — 💲 the buy alert's USD row, 💳, 👇 👉, ⏱️, 🔻
//
// Gold has no gold in it: "ga usah ada gambar kuningnya" is the standing rule,
// so each tier is told apart by its EMBLEM (the glyph packages.js gives it: ◆
// ★ ◈ ● ● ⚡) and its metal is brand, platinum, silver or copper.
//
// "nomor 1 sampai 5 emojinyaa untuk tier paket listing trending": each ranked
// tier carries its TIER NUMBER, big, with its emblem small above it —
// Diamond 1, Gold 2, Platinum 3, Silver 4, Bronze 5, packages.js's own `rank`
// ("Tier #1" … "Tier #5"). ⚠️ The first cut printed 2 on Silver and 3 on
// Bronze: the MEDAL numbers of the characters they are uploaded under (🥈 🥉),
// which is not the tier a buyer paid for. Xpress is unranked and keeps its bolt.
//
// Appended after the second set, like it was after the first.

const K = require("./kit");
const { TAU, PAL, win, bump, wave, lerp, rr, rgba, linear, glow, strokeIcon, fillIcon, label, sparkle, twinkle } = K;

const B = PAL.brand, R = PAL.red;
const PLAT = { top: "#FFFFFF", a: "#EAF4FF", b: "#BFD6F2", c: "#8EAACF", deep: "#0E1828", glow: "rgba(200,225,255,0.5)", rim: ["#EAF4FF", "#BFD6F2", "#8EAACF"] };

const SET3 = [];
const add = (e) => SET3.push(e);
const icon = (id, labelText, emoji, use, draw, pal = B, extra = {}) => add({ id, group: "icon", label: labelText, emoji, use, pal, draw, ...extra });

// ── tier badges ─────────────────────────────────────────────────────────────

// a pointy-topped hexagon of radius r about (50, 50), as a path
function hex(g, r, sx = 1) {
  g.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = -Math.PI / 2 + (i * TAU) / 6;
    const x = 50 + sx * r * Math.cos(a), y = 50 + r * Math.sin(a);
    i ? g.lineTo(x, y) : g.moveTo(x, y);
  }
  g.closePath();
}
function star(g, cx, cy, R1, R2) {
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? R2 : R1;
    i ? g.lineTo(cx + r * Math.cos(a), cy + r * Math.sin(a)) : g.moveTo(cx + r * Math.cos(a), cy + r * Math.sin(a));
  }
  g.closePath();
}
const EMBLEM = {
  diamond: (g) => { g.beginPath(); g.moveTo(41, 42); g.lineTo(46, 36); g.lineTo(54, 36); g.lineTo(59, 42); g.lineTo(50, 61); g.closePath(); },
  gold: (g) => star(g, 50, 51, 13.5, 6),
  platinum: (g) => { g.beginPath(); g.moveTo(50, 35); g.lineTo(64, 50); g.lineTo(50, 65); g.lineTo(36, 50); g.closePath(); g.moveTo(50, 43); g.lineTo(43, 50); g.lineTo(50, 57); g.lineTo(57, 50); g.closePath(); },
  silver: (g) => { g.beginPath(); g.arc(50, 50, 11, 0, TAU); },
  bronze: (g) => { g.beginPath(); g.arc(50, 50, 11, 0, TAU); },
  xpress: (g) => { g.beginPath(); g.moveTo(53, 34); g.lineTo(42, 52); g.lineTo(49, 52); g.lineTo(46, 66); g.lineTo(58, 47); g.lineTo(51, 47); g.closePath(); },
};
// the ranked tiers in packages.js order; rank is packages.js LISTING_TIERS `rank`
const TIERS = [
  ["diamond", "Diamond", "💎", B, 1],
  ["gold", "Gold", "🥇", B, 2],
  ["platinum", "Platinum", "🏆", PLAT, 3],
  ["silver", "Silver", "🥈", PAL.silver, 4],
  ["bronze", "Bronze", "🥉", PAL.copper, 5],
  ["xpress", "Xpress", "⚡", B, 0],
];
for (const [key, name, emoji, p, rank] of TIERS) {
  add({
    id: `tier-${key}`, group: "tier", label: name, emoji, rank, pal: p,
    use: rank ? `the ${name} tier badge (Tier #${rank}) on a listing or trending post` : `the ${name} tier badge on a listing or trending post`,
    draw(g, t) {
      // the number drawn is the ENTRY's rank (draw.js calls e.draw), so the test
      // can tell which number a badge draws by drawing it with each rank
      const rank = this.rank;
      // the badge turns over once a loop, like a coin
      const sx = Math.max(0.06, Math.abs(Math.cos(TAU * win(t, 0.52, 0.88))));
      const pop = bump(t, 0.3, 0.07);
      // a ranked badge sits 3 lower, so the crest and the hexagon together are centred in the tile
      g.save(); if (rank) g.translate(0, 3);
      g.save(); g.translate(50, 50); g.scale(sx, 1); g.translate(-50, -50);
      glow(g, p, 1.2 + pop, () => { hex(g, 31); g.fillStyle = linear(g, 26, 20, 74, 80, [[0, p.top], [0.35, p.a], [0.75, p.b], [1, p.c]]); g.fill(); });
      hex(g, 25); g.fillStyle = "#07101A"; g.fill();
      hex(g, 25); g.lineWidth = 1.2; g.strokeStyle = rgba(p.deep, 0.6); g.stroke();
      g.save(); g.translate(50, 50); g.scale(1 + 0.08 * pop, 1 + 0.08 * pop); g.translate(-50, -50);
      if (!rank) {
        // Xpress: the emblem, whole, cut from the metal
        glow(g, p, 1 + pop, () => { EMBLEM[key](g); g.fillStyle = K.face(g, p, 34, 66); g.fill("evenodd"); });
      } else {
        // a ranked tier: its number, big and centred in the badge, in the tier's metal
        label(g, p, 1 + pop, String(rank), 34, 50, 51, 30);
      }
      g.restore();
      if (rank) {
        // and its emblem as a crest on the badge's top point, so it never crowds the number
        const cy = 19.5;
        g.beginPath(); g.arc(50, cy, 8.2, 0, TAU); g.fillStyle = "#07101A"; g.fill();
        g.lineWidth = 1.6; g.strokeStyle = linear(g, 42, cy - 8, 58, cy + 8, [[0, p.top], [0.5, p.a], [1, p.c]]); g.stroke();
        g.save(); g.translate(50, cy + 0.4); g.scale(0.4, 0.4); g.translate(-50, -50);
        glow(g, p, 1 + pop, () => { EMBLEM[key](g); g.fillStyle = K.face(g, p, 34, 66); g.fill("evenodd"); });
        if (key === "diamond") { g.save(); g.strokeStyle = "rgba(7,16,26,0.55)"; g.lineWidth = 3; g.beginPath(); g.moveTo(41, 42); g.lineTo(59, 42); g.moveTo(46, 36); g.lineTo(48, 42); g.lineTo(50, 61); g.lineTo(52, 42); g.lineTo(54, 36); g.stroke(); g.restore(); }
        g.restore();
      }
      g.restore();
      g.restore();
      twinkle(g, 70, 26, 5.5, t, 0.42);
      if (key === "diamond" || key === "platinum") twinkle(g, 30, 70, 4, t, 0.6);
    },
  });
}

// ── the raid card ───────────────────────────────────────────────────────────

icon("repost", "Repost", "🔁", "a repost (the raid card)", (g, t) => {
  // a press, then a light runs round the loop
  const pop = bump(t, 0.3, 0.06);
  g.save(); g.translate(50, 50); g.scale(1 + 0.07 * pop, 1 + 0.07 * pop); g.translate(-50, -50);
  const loop = () => {
    g.beginPath();
    g.moveTo(30, 52); g.lineTo(30, 42); g.arcTo(30, 34, 38, 34, 8); g.lineTo(66, 34);
    g.moveTo(70, 48); g.lineTo(70, 58); g.arcTo(70, 66, 62, 66, 8); g.lineTo(34, 66);
  };
  strokeIcon(g, B, 1 + pop, 5, loop);
  strokeIcon(g, B, 1 + pop, 5, () => { g.beginPath(); g.moveTo(60, 27); g.lineTo(67, 34); g.lineTo(60, 41); g.moveTo(40, 59); g.lineTo(33, 66); g.lineTo(40, 73); });
  g.restore();
  const u = win(t, 0.4, 0.8);
  if (u > 0 && u < 1) {
    // round the loop: top edge, right side down, bottom edge, left side up
    const s = u * 4;
    const [x, y] = s < 1 ? [lerp(34, 66, s), 34] : s < 2 ? [70, lerp(38, 62, s - 1)] : s < 3 ? [lerp(66, 34, s - 2), 66] : [30, lerp(62, 38, s - 3)];
    sparkle(g, x, y, 5 * Math.sin(Math.PI * u), 1);
  }
});

icon("crew", "Crew", "🤝", "the raid crew, a deal", (g, t) => {
  // a handshake: the hands shake twice
  const sh = 3 * (bump(t, 0.3, 0.05) - bump(t, 0.4, 0.05) + bump(t, 0.5, 0.05));
  g.save(); g.translate(0, sh);
  // drawn in a 24-unit space (an outline handshake), scaled onto the tile
  g.translate(22, 22); g.scale(2.35, 2.35);
  strokeIcon(g, B, 0.5, 1.9, () => {
    g.beginPath();
    // left arm and the hand coming in
    g.moveTo(2, 14); g.lineTo(3, 3); g.moveTo(3, 4); g.lineTo(11, 4);
    // the right arm
    g.moveTo(21, 3); g.lineTo(22, 14); g.lineTo(20, 14);
    // the right hand over the left, fingers wrapped
    g.moveTo(21, 4); g.lineTo(18.7, 5.4); g.quadraticCurveTo(17.6, 5.9, 16.5, 5.1);
    g.bezierCurveTo(14.2, 3.4, 11.1, 3.7, 9.2, 5.7); g.lineTo(7.3, 7.6);
    g.quadraticCurveTo(6.4, 8.6, 7.5, 9.6); g.quadraticCurveTo(8.5, 10.5, 9.5, 9.6); g.lineTo(11.3, 7.8);
    g.quadraticCurveTo(12.8, 6.6, 14.3, 7.8); g.lineTo(19, 12.4); g.quadraticCurveTo(20, 13.6, 18.9, 14.6);
    g.quadraticCurveTo(17.8, 15.5, 16.8, 14.5); g.lineTo(14, 11.7);
    g.moveTo(16.5, 14.2); g.quadraticCurveTo(17.4, 15.4, 16.4, 16.4); g.quadraticCurveTo(15.3, 17.3, 14.3, 16.3); g.lineTo(12, 14);
    g.moveTo(13.8, 16.2); g.quadraticCurveTo(14.6, 17.4, 13.6, 18.3); g.quadraticCurveTo(12.6, 19.1, 11.6, 18.1); g.lineTo(9.6, 16.3);
    // the left hand's heel and wrist
    g.moveTo(3, 13.9); g.lineTo(9.3, 19.9); g.quadraticCurveTo(10.3, 20.9, 11.3, 20); g.quadraticCurveTo(12.3, 19, 11.4, 18);
  });
  g.restore();
  if (bump(t, 0.4, 0.12) > 0.2) twinkle(g, 50, 30, 5, t, 0.4, 0.06);
});

// The progress bar: ▰ and ▱ sit side by side on the raid card ("▰▰▰▱▱"), so
// they are drawn with NO tile — a slanted segment each, so a row of them reads
// as one bar. A light runs along the filled ones.
function segPath(g) { g.beginPath(); g.moveTo(22, 28); g.lineTo(98, 28); g.lineTo(78, 72); g.lineTo(2, 72); g.closePath(); }
// ⚠️ @Stickers takes a REAL emoji with every file, and ▰ ▱ are not emoji, so the
// two segments are uploaded under 🟩 and ⬜ — which is also what a reader
// without Premium sees: 🟩🟩🟩⬜⬜ is still a bar.
icon("bar-on", "Bar (filled)", "🟩", "a filled segment of the raid card's bar (▰)", (g, t) => {
  glow(g, B, 1.2, () => { segPath(g); g.fillStyle = linear(g, 0, 28, 0, 72, [[0, B.top], [0.3, B.a], [1, B.c]]); g.fill(); });
  g.save(); segPath(g); g.clip();
  // the gloss, and a light running through once a loop
  g.fillStyle = linear(g, 0, 28, 0, 50, [[0, "rgba(255,255,255,0.45)"], [1, "rgba(255,255,255,0)"]]);
  g.fillRect(0, 28, 100, 22);
  const x = lerp(-40, 140, win(t, 0.2, 0.7));
  g.translate(x, 50); g.rotate(0.42);
  g.fillStyle = linear(g, -14, 0, 14, 0, [[0, "rgba(255,255,255,0)"], [0.5, "rgba(255,255,255,0.75)"], [1, "rgba(255,255,255,0)"]]);
  g.fillRect(-14, -60, 28, 120);
  g.restore();
}, B, { tile: false });
icon("bar-off", "Bar (empty)", "⬜", "an empty segment of the raid card's bar (▱)", (g, t) => {
  segPath(g); g.fillStyle = "#0B121C"; g.fill();
  const k = 0.35 + 0.65 * bump(t, 0.45, 0.14);
  g.save(); segPath(g); g.clip();
  g.fillStyle = linear(g, 0, 28, 0, 72, [[0, rgba(B.a, 0.06 + 0.26 * k)], [1, rgba(B.c, 0.02 + 0.1 * k)]]);
  g.fillRect(0, 28, 100, 44);
  g.restore();
  segPath(g); g.lineWidth = 2.6; g.strokeStyle = rgba(B.a, 0.35 + 0.4 * k); g.stroke();
}, B, { tile: false });

// ── small ones ──────────────────────────────────────────────────────────────

icon("usd", "USD", "💲", "a dollar amount (the buy alert)", (g, t) => {
  const pop = bump(t, 0.32, 0.07);
  g.save(); g.translate(50, 50); g.scale(1 + 0.1 * pop, 1 + 0.1 * pop); g.rotate(0.12 * wave(t, 1) * bump(t, 0.6, 0.15)); g.translate(-50, -50);
  label(g, B, 1.2 + pop, "$", 58, 50, 51, null);
  g.restore();
  twinkle(g, 70, 28, 6, t, 0.5);
  twinkle(g, 29, 70, 4, t, 0.66);
});

icon("card", "Payment", "💳", "a payment", (g, t) => {
  // tapped: the card tilts towards the reader and the contactless waves go out
  const tap = bump(t, 0.32, 0.08);
  for (let i = 0; i < 3; i++) {
    const a = bump(t, 0.4 + i * 0.07, 0.06);
    if (a < 0.03) continue;
    g.save(); g.globalAlpha = a;
    strokeIcon(g, B, 0.8, 2.6, () => { g.beginPath(); g.arc(30, 40, 8 + i * 6, -1.1 - Math.PI / 2, 0.1 - Math.PI / 2 + 0.9); });
    g.restore();
  }
  g.save(); g.translate(56, 56); g.rotate(-0.08 - 0.1 * tap); g.scale(1 - 0.06 * tap, 1 - 0.06 * tap); g.translate(-56, -56);
  fillIcon(g, B, 1 + tap, () => rr(g, 28, 38, 54, 34, 6), { y0: 38, y1: 72 });
  g.fillStyle = rgba(B.deep, 0.85); g.fillRect(28, 46, 54, 6);
  rr(g, 34, 57, 11, 8, 2); g.fillStyle = "rgba(255,255,255,0.75)"; g.fill();
  g.fillStyle = rgba(B.deep, 0.7); g.fillRect(58, 63, 18, 2.6);
  g.restore();
});

// A hand pointing up, in a 100-unit space, as an outline.
function pointingHand(g) {
  g.beginPath();
  g.moveTo(44, 54); g.lineTo(44, 28); g.arc(48, 28, 4, Math.PI, 0); g.lineTo(52, 48);
  g.moveTo(52, 46); g.arc(56, 46, 4, Math.PI, 0); g.lineTo(60, 50);
  g.moveTo(60, 48); g.arc(64, 48, 4, Math.PI, 0); g.lineTo(68, 62);
  g.bezierCurveTo(68, 70, 62, 76, 54, 76); g.lineTo(50, 76);
  g.bezierCurveTo(45, 76, 41, 73, 38, 68); g.lineTo(32, 58);
  g.bezierCurveTo(30, 54, 34, 50, 38, 53); g.lineTo(44, 58);
}
function pointIcon(id, name, emoji, use, rot) {
  icon(id, name, emoji, use, (g, t) => {
    // it points, twice a loop
    const n = 4 * (bump(t, 0.3, 0.05) + bump(t, 0.46, 0.05));
    g.save(); g.translate(50, 50); g.rotate(rot); g.translate(0, -n); g.translate(-50, -52);
    glow(g, B, 1, () => { pointingHand(g); g.fillStyle = rgba(B.a, 0.14); g.fill(); });
    strokeIcon(g, B, 1, 4.2, () => pointingHand(g));
    g.restore();
  });
}
pointIcon("pointdown", "Tap below", "👇", "tap below", Math.PI);
pointIcon("pointright", "Tap here", "👉", "tap here", Math.PI / 2);

icon("stopwatch", "Timer", "⏱️", "a countdown, a trending window", (g, t) => {
  const press = bump(t, 0.06, 0.04) + bump(t, 0.96, 0.04);
  strokeIcon(g, B, 1, 4.6, () => { g.beginPath(); g.arc(50, 55, 21, 0, TAU); });
  strokeIcon(g, B, 1, 4.6, () => { g.beginPath(); g.moveTo(44, 26 + 2 * press); g.lineTo(56, 26 + 2 * press); g.moveTo(50, 27 + 2 * press); g.lineTo(50, 34); g.moveTo(67, 35); g.lineTo(71, 31); });
  // the hand goes round once a loop, and a lit sector follows it
  const a = -Math.PI / 2 + TAU * t;
  g.save(); g.beginPath(); g.moveTo(50, 55); g.arc(50, 55, 16, -Math.PI / 2, a); g.closePath();
  g.fillStyle = rgba(B.a, 0.22); g.fill(); g.restore();
  strokeIcon(g, B, 1.2, 4, () => { g.beginPath(); g.moveTo(50, 55); g.lineTo(50 + 15 * Math.cos(a), 55 + 15 * Math.sin(a)); });
  glow(g, B, 1, () => { g.beginPath(); g.arc(50, 55, 3, 0, TAU); g.fillStyle = "#FFFFFF"; g.fill(); });
});

icon("reddown", "Down", "🔻", "down, a dip", (g, t) => {
  const d = 5 * bump(t, 0.34, 0.07);
  g.save(); g.translate(0, d);
  fillIcon(g, R, 1 + d / 4, () => { g.beginPath(); g.moveTo(27, 33); g.lineTo(73, 33); g.lineTo(50, 70); g.closePath(); }, { y0: 33, y1: 70 });
  g.beginPath(); g.moveTo(33, 36); g.lineTo(50, 36); g.lineTo(46, 43); g.closePath(); g.fillStyle = "rgba(255,255,255,0.35)"; g.fill();
  g.restore();
}, R);

module.exports = { SET3, PLAT };
