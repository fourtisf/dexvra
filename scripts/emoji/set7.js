// The seventh set ("semua emoji … premium lama diganti dengan emoji dexvra"):
// the characters the operator's saved templates carry as ANOTHER pack's premium
// emoji that Dexvra had nothing for, found by `npm run emoji:audit` on the box.
//
//   🏹 the raid panel's and the welcome card's bow
//   🎙 a microphone (the welcome card)
//   ☎️ a telephone (the welcome card)
//   📱 a phone (the banner title prompt)
//
// The rest of that audit's list had a Dexvra emoji of the same meaning and is
// an ALIAS, not a drawing (emoji.js ALIASES: 🐳 🔐 🤍 💚 😜 🆗 ⏩).
//
// They are the MAIN bot's, so they go in the "Dexvra" set, appended after the
// sixth like every set before it, so a set already published keeps its numbers
// and `npm run emoji:publish` adds just these to the end.

const K = require("./kit");
const { TAU, PAL, win, bump, lerp, rr, rgba, linear, strokeIcon, fillIcon, sparkle, tilePath } = K;

// A rounded rectangle ADDED to the current path. kit.rr() begins a new path,
// so three of them in one build left only the last: the telephone's handset
// was drawn as one lone earpiece until a look at the frames said so.
function rrAdd(g, x, y, w, h, r) {
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

const B = PAL.brand;
const SET7 = [];
const icon = (id, labelText, emoji, use, draw, pal = B) => SET7.push({ id, group: "icon", label: labelText, emoji, use, pal, draw });

icon("bow", "Bow", "🏹", "a bow and arrow (the raid panel, the welcome card)", (g, t) => {
  // the string is drawn back, the arrow flies off, and a new one is nocked
  const pull = 12 * win(t, 0.14, 0.44) * (1 - win(t, 0.47, 0.5));
  const twang = 2.4 * Math.sin(TAU * 6 * win(t, 0.5, 0.66)) * (1 - win(t, 0.5, 0.66));
  // the arrow flies OFF the tile: clipped to it, never drawn over the rim
  g.save(); tilePath(g); g.clip();
  g.translate(50, 50); g.rotate(-0.62); g.translate(-52, -50);
  // the bow: limbs bulging towards the target, the grip at the middle
  strokeIcon(g, B, 1, 4.6, () => { g.beginPath(); g.moveTo(42, 22); g.quadraticCurveTo(66, 50, 42, 78); });
  // the string, pulled back to the nock
  const sx = 42 - pull + twang;
  strokeIcon(g, B, 0.9, 3, () => { g.beginPath(); g.moveTo(42, 22); g.lineTo(sx, 50); g.lineTo(42, 78); });
  const arrow = (x0, a) => {
    if (a <= 0.01) return;
    g.save(); g.globalAlpha = a;
    strokeIcon(g, B, 1, 3.2, () => { g.beginPath(); g.moveTo(x0, 50); g.lineTo(x0 + 38, 50); });
    fillIcon(g, B, 1, () => { g.beginPath(); g.moveTo(x0 + 46, 50); g.lineTo(x0 + 36, 43.5); g.lineTo(x0 + 36, 56.5); g.closePath(); }, { y0: 43, y1: 57 });
    strokeIcon(g, B, 0.8, 2.6, () => { g.beginPath(); g.moveTo(x0 + 2, 50); g.lineTo(x0 - 4, 44); g.moveTo(x0 + 2, 50); g.lineTo(x0 - 4, 56); g.moveTo(x0 + 8, 50); g.lineTo(x0 + 2, 44); g.moveTo(x0 + 8, 50); g.lineTo(x0 + 2, 56); });
    g.restore();
  };
  // nocked (and drawn back) until the release; then it flies and fades
  const fly = win(t, 0.5, 0.64);
  if (t < 0.5) arrow(sx, 1);
  else arrow(42 + 60 * fly, 1 - win(t, 0.56, 0.64));
  // the next arrow, nocked before the loop comes round
  if (t >= 0.5) arrow(42, win(t, 0.76, 0.94));
  g.restore();
  if (t > 0.5 && t < 0.62) sparkle(g, 76, 28, 6 * Math.sin(Math.PI * (t - 0.5) / 0.12), 1);
});

icon("mic", "Microphone", "🎙️", "a microphone (the welcome card)", (g, t) => {
  // it speaks: two rings of sound go out to both sides, the grille lights up
  const talk = bump(t, 0.38, 0.1) + bump(t, 0.6, 0.1);
  strokeIcon(g, B, 0.9, 4, () => { g.beginPath(); g.arc(50, 40, 18, 0.15 * Math.PI, 0.85 * Math.PI); });
  strokeIcon(g, B, 0.9, 4, () => { g.beginPath(); g.moveTo(50, 58); g.lineTo(50, 71); g.moveTo(38, 74); g.lineTo(62, 74); });
  fillIcon(g, B, 1 + 0.6 * talk, () => rr(g, 39, 18, 22, 36, 11), { y0: 18, y1: 54 });
  // the grille: dark slots across the head
  g.save(); rr(g, 39, 18, 22, 36, 11); g.clip();
  for (const y of [27, 33, 39, 45]) { rr(g, 42, y - 1.4, 16, 2.8, 1.4); g.fillStyle = rgba(B.deep, 0.55 - 0.3 * Math.min(1, talk)); g.fill(); }
  g.restore();
  // the sound: arcs leaving the head on both sides
  for (const [c, w] of [[0.36, 0.2], [0.58, 0.2]]) {
    const u = win(t, c - 0.06, c - 0.06 + w);
    if (u <= 0 || u >= 1) continue;
    const r = 24 + 14 * u, a = Math.sin(Math.PI * u);
    g.save(); g.globalAlpha = a;
    strokeIcon(g, B, 1, 3, () => { g.beginPath(); g.arc(50, 36, r, -0.42, 0.42); });
    strokeIcon(g, B, 1, 3, () => { g.beginPath(); g.arc(50, 36, r, Math.PI - 0.42, Math.PI + 0.42); });
    g.restore();
  }
});

icon("telephone", "Telephone", "☎️", "a telephone (the welcome card)", (g, t) => {
  // it rings: the handset rattles on its cradle, twice, with the ring in the air
  const ring = win(t, 0.18, 0.22) * (1 - win(t, 0.4, 0.44)) + win(t, 0.5, 0.54) * (1 - win(t, 0.72, 0.76));
  const shake = 0.13 * Math.sin(TAU * 20 * t) * ring;
  // the base, with its dial
  fillIcon(g, B, 1, () => { g.beginPath(); g.moveTo(28, 74); g.lineTo(72, 74); g.lineTo(65, 48); g.lineTo(35, 48); g.closePath(); }, { y0: 48, y1: 74 });
  g.beginPath(); g.arc(50, 61, 8.5, 0, TAU); g.fillStyle = rgba(B.deep, 0.85); g.fill();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU - Math.PI / 2;
    g.beginPath(); g.arc(50 + 5.4 * Math.cos(a), 61 + 5.4 * Math.sin(a), 1.2, 0, TAU); g.fillStyle = rgba(B.a, 0.9); g.fill();
  }
  // the handset, lifted a little and rattled while it rings
  g.save(); g.translate(50, 40); g.rotate(shake); g.translate(0, -2.5 * ring); g.translate(-50, -40);
  fillIcon(g, B, 1 + 0.5 * ring, () => {
    g.beginPath();
    rrAdd(g, 30, 34, 40, 8, 4);
    rrAdd(g, 22, 31, 16, 14, 5);
    rrAdd(g, 62, 31, 16, 14, 5);
  }, { y0: 31, y1: 45 });
  g.restore();
  // the ring, in the air above both ends
  if (ring > 0.02) {
    g.save(); g.globalAlpha = ring;
    for (const [x, d] of [[22, -1], [78, 1]]) {
      strokeIcon(g, B, 1, 2.6, () => { g.beginPath(); g.arc(x, 30, 7, d < 0 ? Math.PI * 1.1 : -0.75, d < 0 ? Math.PI * 1.75 : -0.1); });
      strokeIcon(g, B, 1, 2.6, () => { g.beginPath(); g.arc(x, 30, 12, d < 0 ? Math.PI * 1.1 : -0.75, d < 0 ? Math.PI * 1.75 : -0.1); });
    }
    g.restore();
  }
});

icon("mobile", "Phone", "📱", "a phone (the banner title prompt)", (g, t) => {
  // it buzzes, and a notification drops onto the screen and is read
  const buzz = win(t, 0.2, 0.24) * (1 - win(t, 0.38, 0.42));
  const dx = 1.6 * Math.sin(TAU * 24 * t) * buzz;
  g.save(); g.translate(dx, 0);
  fillIcon(g, B, 1, () => rr(g, 34, 17, 32, 66, 8), { y0: 17, y1: 83 });
  // the screen
  rr(g, 37.5, 23, 25, 52, 4); g.fillStyle = linear(g, 0, 23, 0, 75, [[0, "#0B3A2A"], [1, B.deep]]); g.fill();
  // the speaker slot and the home bar
  rr(g, 45, 19.6, 10, 1.8, 0.9); g.fillStyle = rgba(B.deep, 0.8); g.fill();
  rr(g, 44, 78.4, 12, 1.8, 0.9); g.fillStyle = rgba(B.deep, 0.8); g.fill();
  // the apps: a small grid of lit tiles
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
    rr(g, 40.5 + c * 7, 50 + r * 7, 5, 5, 1.4); g.fillStyle = rgba(c === 1 && r === 0 ? B.b : B.a, 0.55); g.fill();
  }
  // the notification: it slides down, sits, and fades
  const drop = win(t, 0.3, 0.38), gone = win(t, 0.74, 0.86);
  const a = drop * (1 - gone);
  if (a > 0.01) {
    g.save(); g.globalAlpha = a;
    const y = lerp(18, 28, drop);
    rr(g, 39.5, y, 21, 12, 3.5); g.fillStyle = linear(g, 0, y, 0, y + 12, [[0, B.top], [1, B.a]]); g.fill();
    g.beginPath(); g.arc(44, y + 6, 2.2, 0, TAU); g.fillStyle = B.c; g.fill();
    rr(g, 48, y + 3.6, 10, 1.8, 0.9); g.fillStyle = rgba(B.deep, 0.7); g.fill();
    rr(g, 48, y + 6.8, 7, 1.8, 0.9); g.fillStyle = rgba(B.deep, 0.5); g.fill();
    g.restore();
  }
  g.restore();
  // the buzz, as lines either side
  if (buzz > 0.02) {
    g.save(); g.globalAlpha = buzz;
    strokeIcon(g, B, 1, 2.6, () => { g.beginPath(); g.moveTo(27, 40); g.lineTo(27, 52); g.moveTo(22, 43); g.lineTo(22, 49); g.moveTo(73, 40); g.lineTo(73, 52); g.moveTo(78, 43); g.lineTo(78, 49); });
    g.restore();
  }
  if (t > 0.36 && t < 0.48) sparkle(g, 60, 26, 5 * Math.sin(Math.PI * (t - 0.36) / 0.12), 1);
});

module.exports = { SET7 };
