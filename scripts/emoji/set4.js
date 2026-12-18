// The fourth set ("anda cek emoji premium apa saja yang kita pake dan anda
// tambahkan agar paham"): found by AUDITING what the bot actually prints. Every
// emoji in the public templates (channel posts, the buy alert, the raid card,
// the pay and review cards, the trending board) was compared with the pack, and
// these are the ones that had no counterpart:
//
//   🖼️ the review card's Logo row      ⌛ a raid or a prompt that ran out
//   📣 the Mass DM add-on on the pay card   🗑️ removing a group's buy bot
//   📝 the raid card's quoted post       📂 the review card's Contract row
//   🧪 the admin test order              ➕ "Add to your group"
//   🛑 a raid stopped                    ⏸️ a raid waiting
//   👆 "this is your broadcast"          ▶️ a banner ad's link
//   🌩️ the trending board's "just entered" mark
//
// The rest of what the audit found is ALREADY in the pack under another
// character (🔎 → search, 🐦 → X, 👜 → wallet, 🟡 → the BNB Chain mark): see
// ALIASES in emoji.js, which a test holds to the templates.
//
// Appended after the third set, like every set before it.

const K = require("./kit");
const { TAU, PAL, win, bump, wave, lerp, rr, rgba, linear, glow, strokeIcon, fillIcon, label, sparkle, twinkle } = K;

const B = PAL.brand, R = PAL.red;
const SET4 = [];
const icon = (id, labelText, emoji, use, draw, pal = B) => SET4.push({ id, group: "icon", label: labelText, emoji, use, pal, draw });
const dot = (g, x, y, r, c) => { g.beginPath(); g.arc(x, y, r, 0, TAU); g.fillStyle = c; g.fill(); };

icon("picture", "Picture", "🖼️", "a logo, an image (the review card)", (g, t) => {
  // the sun comes up over the hills once a loop
  const sun = win(t, 0.3, 0.6) * (1 - win(t, 0.8, 0.95));
  strokeIcon(g, B, 1, 4.4, () => rr(g, 25, 29, 50, 42, 6));
  g.save(); rr(g, 27, 31, 46, 38, 4); g.clip();
  glow(g, B, 1 + sun, () => dot(g, 61, 52 - 10 * sun, 5, B.top));
  fillIcon(g, B, 1, () => { g.beginPath(); g.moveTo(25, 71); g.lineTo(40, 50); g.lineTo(50, 62); g.lineTo(57, 55); g.lineTo(75, 71); g.closePath(); }, { y0: 50, y1: 71 });
  g.restore();
});

icon("timesup", "Time's up", "⌛", "expired, time's up", (g, t) => {
  // every grain has run through; it gives a little shake, twice
  const shake = 0.12 * (bump(t, 0.3, 0.04) - bump(t, 0.38, 0.04) + bump(t, 0.46, 0.04));
  g.save(); g.translate(50, 50); g.rotate(shake); g.translate(-50, -50);
  const glass = () => { g.beginPath(); g.moveTo(36, 28); g.lineTo(64, 28); g.lineTo(52, 50); g.lineTo(64, 72); g.lineTo(36, 72); g.lineTo(48, 50); g.closePath(); };
  g.save(); glass(); g.clip();
  g.fillStyle = K.face(g, R, 50, 72); g.fillRect(30, 52, 40, 20);
  g.restore();
  strokeIcon(g, R, 1, 4, glass);
  strokeIcon(g, R, 1, 4.6, () => { g.beginPath(); g.moveTo(32, 26); g.lineTo(68, 26); g.moveTo(32, 74); g.lineTo(68, 74); });
  g.restore();
}, R);

icon("broadcast", "Broadcast", "📣", "a broadcast to every user (the Mass DM)", (g, t) => {
  // a cheering horn: three waves go out, again and again
  for (let i = 0; i < 3; i++) {
    const u = (t * 2 + i / 3) % 1; // whole cycles a loop, or the waves jump at the seam
    g.save(); g.globalAlpha = Math.sin(Math.PI * u) * 0.9;
    strokeIcon(g, B, 0.7, 3, () => { g.beginPath(); g.arc(56, 50, 12 + 16 * u, -0.6, 0.6); });
    g.restore();
  }
  const tilt = 0.08 * bump(t, 0.3, 0.07);
  g.save(); g.translate(40, 50); g.rotate(-0.25 - tilt); g.translate(-40, -50);
  fillIcon(g, B, 1, () => { g.beginPath(); g.moveTo(26, 45); g.lineTo(58, 32); g.lineTo(58, 68); g.lineTo(26, 55); g.closePath(); }, { y0: 32, y1: 68 });
  rr(g, 22, 44, 8, 12, 2); g.fillStyle = rgba(B.deep, 0.9); g.fill();
  g.restore();
});

icon("trash", "Remove", "🗑️", "remove, delete", (g, t) => {
  // the lid lifts and drops
  const lift = bump(t, 0.34, 0.06);
  g.save(); g.translate(0, -5 * lift); g.translate(50, 33); g.rotate(-0.25 * lift); g.translate(-50, -33);
  strokeIcon(g, B, 1, 4.6, () => { g.beginPath(); g.moveTo(28, 33); g.lineTo(72, 33); g.moveTo(43, 33); g.lineTo(44, 27); g.lineTo(56, 27); g.lineTo(57, 33); });
  g.restore();
  strokeIcon(g, B, 1, 4.6, () => { g.beginPath(); g.moveTo(33, 39); g.lineTo(36, 74); g.lineTo(64, 74); g.lineTo(67, 39); });
  strokeIcon(g, B, 0.7, 3.4, () => { g.beginPath(); g.moveTo(44, 46); g.lineTo(45, 66); g.moveTo(56, 46); g.lineTo(55, 66); });
});

icon("memo", "Note", "📝", "a note, the post being raided", (g, t) => {
  strokeIcon(g, B, 1, 4.4, () => rr(g, 26, 26, 38, 48, 5));
  // a pencil writes a line, once a loop
  const u = win(t, 0.25, 0.7);
  const lines = [[33, 38, 56], [33, 47, 56], [33, 56, 48]];
  lines.forEach(([x0, y, x1], i) => {
    const k = Math.min(1, Math.max(0, u * 3 - i));
    const len = (x1 - x0) * (u === 0 ? 1 : k);
    if (len > 0.3) strokeIcon(g, B, 0.7, 3.2, () => { g.beginPath(); g.moveTo(x0, y); g.lineTo(x0 + len, y); });
  });
  const seg = Math.min(2, Math.floor(u * 3)), k = u * 3 - seg;
  const [x0, y, x1] = lines[seg];
  const px = u > 0 && u < 1 ? lerp(x0, x1, k) : 70, py = u > 0 && u < 1 ? y : 64;
  g.save(); g.translate(px, py); g.rotate(-0.7);
  fillIcon(g, B, 1, () => { g.beginPath(); g.moveTo(0, 0); g.lineTo(4, -5); g.lineTo(4, -26); g.lineTo(-4, -26); g.lineTo(-4, -5); g.closePath(); }, { y0: -26, y1: 0 });
  g.restore();
});

icon("folder", "Folder", "📂", "a folder, details", (g, t) => {
  // it opens, and a page peeks out
  const open = bump(t, 0.34, 0.08);
  strokeIcon(g, B, 1, 4.4, () => { g.beginPath(); g.moveTo(26, 70); g.lineTo(26, 32); g.lineTo(42, 32); g.lineTo(47, 38); g.lineTo(70, 38); g.lineTo(70, 46); });
  g.save(); g.translate(0, -6 * open);
  g.beginPath(); rr(g, 36, 34, 26, 22, 2); g.fillStyle = "#EAFBF4"; g.globalAlpha = 0.85; g.fill(); g.globalAlpha = 1;
  g.restore();
  fillIcon(g, B, 1, () => { g.beginPath(); g.moveTo(26, 70); g.lineTo(34 - 3 * open, 48); g.lineTo(78 - 3 * open, 48); g.lineTo(70, 70); g.closePath(); }, { y0: 48, y1: 70 });
});

icon("test", "Test", "🧪", "a test run", (g, t) => {
  // it bubbles
  for (let i = 0; i < 3; i++) {
    const u = (t + i / 3) % 1;
    g.save(); g.globalAlpha = Math.sin(Math.PI * u);
    dot(g, 46 + i * 5 + 2 * wave(u, 1), lerp(64, 24, u), 2 + i * 0.4, B.top);
    g.restore();
  }
  g.save(); g.translate(50, 50); g.rotate(-0.35); g.translate(-50, -50);
  g.save(); rr(g, 42, 30, 16, 46, 8); g.clip();
  fillIcon(g, B, 1, () => { g.beginPath(); g.rect(42, 54 + 2 * wave(t, 2), 16, 30); }, { y0: 52, y1: 76 });
  g.restore();
  strokeIcon(g, B, 1, 4, () => { g.beginPath(); g.moveTo(42, 30); g.lineTo(42, 68); g.arc(50, 68, 8, Math.PI, 0, true); g.lineTo(58, 30); g.moveTo(39, 30); g.lineTo(61, 30); });
  g.restore();
});

icon("plus", "Add", "➕", "add", (g, t) => {
  const pop = bump(t, 0.32, 0.07);
  // a full turn (a quarter would look the same, but its colour gradient would
  // turn with it, and the seam would jump)
  const rot = TAU * win(t, 0.36, 0.7);
  g.save(); g.translate(50, 50); g.scale(1 + 0.1 * pop, 1 + 0.1 * pop); g.rotate(rot); g.translate(-50, -50);
  strokeIcon(g, B, 1 + pop, 9, () => { g.beginPath(); g.moveTo(50, 28); g.lineTo(50, 72); g.moveTo(28, 50); g.lineTo(72, 50); });
  g.restore();
});

icon("stop", "Stop", "🛑", "stopped", (g, t) => {
  const p = bump(t, 0.3, 0.06) + bump(t, 0.44, 0.06);
  g.save(); g.translate(50, 50); g.scale(1 + 0.06 * p, 1 + 0.06 * p); g.translate(-50, -50);
  fillIcon(g, R, 1 + p, () => {
    g.beginPath();
    for (let i = 0; i < 8; i++) { const a = Math.PI / 8 + (i * TAU) / 8; const x = 50 + 25 * Math.cos(a), y = 50 + 25 * Math.sin(a); i ? g.lineTo(x, y) : g.moveTo(x, y); }
    g.closePath();
  });
  g.font = "800 13px DxSora"; g.fillStyle = "#FFF1F4";
  const w = g.measureText("STOP").width; g.fillText("STOP", 50 - w / 2, 55);
  g.restore();
}, R);

icon("pause", "Paused", "⏸️", "paused, waiting", (g, t) => {
  // the bars breathe, one after the other
  [41, 59].forEach((x, i) => {
    const h = 40 * (1 - 0.18 * bump(t, 0.3 + i * 0.1, 0.07));
    fillIcon(g, B, 1, () => rr(g, x - 6, 50 - h / 2, 12, h, 4), { y0: 30, y1: 70 });
  });
});

function pointingHand(g) {
  g.beginPath();
  g.moveTo(44, 54); g.lineTo(44, 28); g.arc(48, 28, 4, Math.PI, 0); g.lineTo(52, 48);
  g.moveTo(52, 46); g.arc(56, 46, 4, Math.PI, 0); g.lineTo(60, 50);
  g.moveTo(60, 48); g.arc(64, 48, 4, Math.PI, 0); g.lineTo(68, 62);
  g.bezierCurveTo(68, 70, 62, 76, 54, 76); g.lineTo(50, 76);
  g.bezierCurveTo(45, 76, 41, 73, 38, 68); g.lineTo(32, 58);
  g.bezierCurveTo(30, 54, 34, 50, 38, 53); g.lineTo(44, 58);
}
icon("pointup", "See above", "👆", "see above", (g, t) => {
  const n = 4 * (bump(t, 0.3, 0.05) + bump(t, 0.46, 0.05));
  g.save(); g.translate(0, -n - 2);
  glow(g, B, 1, () => { pointingHand(g); g.fillStyle = rgba(B.a, 0.14); g.fill(); });
  strokeIcon(g, B, 1, 4.2, () => pointingHand(g));
  g.restore();
});

icon("play", "Play", "▶️", "play, open the link", (g, t) => {
  // pressed, with a ring going out
  const pop = bump(t, 0.32, 0.06);
  const u = win(t, 0.32, 0.62);
  if (u > 0 && u < 1) { g.save(); g.globalAlpha = 1 - u; strokeIcon(g, B, 0.6, 2, () => { g.beginPath(); g.arc(50, 50, 22 + 12 * u, 0, TAU); }); g.restore(); }
  g.save(); g.translate(50, 50); g.scale(1 - 0.08 * pop, 1 - 0.08 * pop); g.translate(-50, -50);
  strokeIcon(g, B, 1 + pop, 4.4, () => { g.beginPath(); g.arc(50, 50, 22, 0, TAU); });
  fillIcon(g, B, 1 + pop, () => { g.beginPath(); g.moveTo(44, 38); g.lineTo(62, 50); g.lineTo(44, 62); g.closePath(); }, { y0: 38, y1: 62 });
  g.restore();
});

icon("newmark", "Just in", "🌩️", "just entered the trending board", (g, t) => {
  // a storm cloud that strikes, twice a loop
  const flash = bump(t, 0.3, 0.03) + 0.7 * bump(t, 0.38, 0.03);
  const cloud = () => {
    g.beginPath();
    g.moveTo(30, 54); g.bezierCurveTo(22, 54, 22, 42, 31, 42); g.bezierCurveTo(31, 31, 46, 28, 51, 36);
    g.bezierCurveTo(56, 28, 72, 31, 70, 44); g.bezierCurveTo(78, 44, 79, 54, 70, 54); g.closePath();
  };
  const bolt = () => { g.beginPath(); g.moveTo(52, 50); g.lineTo(43, 63); g.lineTo(50, 63); g.lineTo(46, 76); g.lineTo(58, 59); g.lineTo(51, 59); g.lineTo(55, 50); g.closePath(); };
  fillIcon(g, B, 1 + 2 * flash, bolt, { y0: 50, y1: 76 });
  if (flash > 0.03) { bolt(); g.fillStyle = `rgba(255,255,255,${Math.min(1, flash)})`; g.fill(); }
  glow(g, B, 0.8, () => { cloud(); g.fillStyle = linear(g, 0, 30, 0, 56, [[0, "#DDE8F2"], [1, "#8FA2B8"]]); g.fill(); });
  if (flash > 0.03) { g.save(); g.globalAlpha = 0.5 * Math.min(1, flash); cloud(); g.fillStyle = "#FFFFFF"; g.fill(); g.restore(); }
});

module.exports = { SET4 };
