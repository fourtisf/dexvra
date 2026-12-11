// The ninth set: what the first audit AFTER set 8 still named. `npm run
// emoji:audit` on the box read 173 of 174 templates as entirely Dexvra's; the
// one left was the operator's saved "Banner: title prompt", which carries
// ANOTHER pack's premium 🖥 (U+1F5A5) — Dexvra had no desktop screen, so that
// emoji kept its old pack's picture.
//
//   🖥️ a desktop screen (the banner title prompt)
//
// It goes in "Dexvra Extra" (emoji.js PACKS), appended after set 8, so a set
// already published keeps its numbers and `npm run emoji:publish` adds just
// this one to the end.

const K = require("./kit");
const { win, lerp, rr, rgba, linear, strokeIcon, fillIcon, sparkle } = K;

const B = K.PAL.brand, S = K.PAL.silver;
const SET9 = [];
const icon = (id, labelText, emoji, use, draw, pal = B) => SET9.push({ id, group: "icon", label: labelText, emoji, use, pal, draw });

icon("desktop", "Screen", "🖥️", "a screen (the banner title prompt)", (g, t) => {
  // a desktop screen showing a chart; the chart is drawn again, point by point,
  // and a sparkle marks its tip as it lands (frame 0 and the end: drawn in full)
  // the stand and its foot
  fillIcon(g, S, 0.85, () => { g.beginPath(); g.moveTo(45, 62); g.lineTo(55, 62); g.lineTo(57, 72); g.lineTo(43, 72); g.closePath(); }, { y0: 62, y1: 72 });
  fillIcon(g, S, 0.85, () => rr(g, 34, 71, 32, 5, 2.5), { y0: 71, y1: 76 });
  // the bezel, and the screen inside it
  fillIcon(g, S, 0.9, () => rr(g, 18, 22, 64, 42, 5), { y0: 22, y1: 64 });
  rr(g, 22, 26, 56, 33, 3); g.fillStyle = linear(g, 22, 26, 22, 59, [[0, "#0B2A33"], [1, "#06161C"]]); g.fill();
  // the chart, redrawn on a window (and in full outside it)
  const pts = [[26, 53], [33, 49], [39, 51], [45, 43], [52, 45], [59, 37], [66, 39], [73, 31]];
  const u = win(t, 0.28, 0.66), draw = u > 0 && u < 1 ? u : 1;
  const upto = draw * (pts.length - 1);
  const n = Math.floor(upto), f = upto - n;
  const path = pts.slice(0, n + 1);
  if (n < pts.length - 1) path.push([lerp(pts[n][0], pts[n + 1][0], f), lerp(pts[n][1], pts[n + 1][1], f)]);
  // the area under it
  g.beginPath(); g.moveTo(path[0][0], 57);
  for (const [x, y] of path) g.lineTo(x, y);
  g.lineTo(path[path.length - 1][0], 57); g.closePath();
  g.fillStyle = linear(g, 0, 31, 0, 57, [[0, rgba(B.a, 0.45)], [1, rgba(B.a, 0)]]); g.fill();
  strokeIcon(g, B, 1, 2.6, () => { g.beginPath(); path.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); });
  const tip = path[path.length - 1];
  if (u > 0 && u < 1) sparkle(g, tip[0], tip[1], 5, 1);
  // the power light under the screen, lit while it draws
  g.beginPath(); g.arc(50, 61.5, 1.3, 0, Math.PI * 2); g.fillStyle = u > 0 && u < 1 ? B.top : rgba(B.a, 0.5); g.fill();
});

module.exports = { SET9 };
