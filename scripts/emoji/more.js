// The second set of Dexvra emoji ("tambahkan emoji2 penting lainyaa").
//
// Picked from what the bots actually say: the emoji the templates, the buy
// alert and the trade bot use most that the first set did not have (🐋 for a
// whale buy, 💰, 🔹 as the list bullet, 📌, 💬, the 🥇🥈🥉 podium, ⚙️, 🏠,
// 📥/📤 for deposits and withdrawals, ⛽ gas…), plus what a crypto chat says
// (🐂 🐻 💀 🪂), plus the text badges a premium pack carries (CA, MC, LP…).
//
// They are APPENDED after the first set's chains, never slotted in between: a
// pack half-uploaded in @Stickers keeps its numbering (a test freezes the
// first set's order).

const K = require("./kit");
const { TAU, PAL, win, bump, wave, lerp, rr, rgba, linear, radial, glow, strokeIcon, fillIcon, label, sparkle, twinkle } = K;

const B = PAL.brand, R = PAL.red;
const MORE = [];
const icon = (id, labelText, emoji, use, draw, pal = B) => MORE.push({ id, group: "icon", label: labelText, emoji, use, pal, draw });

// A filled dot.
const dot = (g, x, y, r, color) => { g.beginPath(); g.arc(x, y, r, 0, TAU); g.fillStyle = color; g.fill(); };

icon("whale", "Whale", "🐋", "a whale buy", (g, t) => {
  // it rides the swell, its tail raised, and blows: a small spout always (so
  // it reads as a whale at rest), a big one once a loop
  const bob = 1.6 * wave(t, 1);
  const blow = bump(t, 0.36, 0.09);
  g.save(); g.translate(0, bob);
  const h = 6 + 12 * blow;
  g.save(); g.globalAlpha = 0.7 + 0.3 * blow;
  strokeIcon(g, B, 0.8 + blow, 2.6, () => {
    g.beginPath();
    g.moveTo(63, 42); g.lineTo(63, 42 - h);
    g.moveTo(63, 42 - h + 2); g.quadraticCurveTo(57, 42 - h - 4, 54, 42 - h + 2 + 3 * blow);
    g.moveTo(63, 42 - h + 2); g.quadraticCurveTo(69, 42 - h - 4, 72, 42 - h + 2 + 3 * blow);
  });
  g.restore();
  const body = () => {
    g.beginPath();
    g.moveTo(37, 63);
    g.bezierCurveTo(41, 51, 52, 45, 63, 46);
    g.bezierCurveTo(73, 47, 80, 54, 79, 62);
    g.bezierCurveTo(78, 70, 69, 74, 57, 74);
    g.lineTo(46, 74);
    g.bezierCurveTo(41, 74, 38, 70, 37, 66);
    g.closePath();
    // the tail stock and its two flukes, raised behind
    g.moveTo(40, 66);
    g.bezierCurveTo(35, 60, 31, 54, 29, 48);
    g.bezierCurveTo(24, 48, 19, 45, 17, 40);
    g.bezierCurveTo(23, 39, 27, 41, 30, 43);
    g.bezierCurveTo(30, 38, 32, 34, 36, 31);
    g.bezierCurveTo(37, 37, 36, 42, 34, 47);
    g.bezierCurveTo(37, 53, 41, 58, 45, 62);
    g.closePath();
  };
  fillIcon(g, B, 1, body, { y0: 31, y1: 74 });
  g.save(); g.strokeStyle = rgba(B.deep, 0.55); g.lineWidth = 1.6; g.lineCap = "round";
  g.beginPath(); g.moveTo(47, 68); g.quadraticCurveTo(62, 72, 76, 65); g.stroke();
  g.beginPath(); g.moveTo(58, 66); g.quadraticCurveTo(62, 70, 66, 68); g.stroke(); g.restore();
  dot(g, 69, 57, 2.1, "#04120C");
  g.restore();
});

icon("moneybag", "Money", "💰", "money, profit, raised", (g, t) => {
  const hop = bump(t, 0.34, 0.07);
  // two coins pop out of the neck as it lands
  for (let i = 0; i < 2; i++) {
    const u = win(t, 0.38 + i * 0.06, 0.62 + i * 0.06);
    if (u <= 0 || u >= 1) continue;
    const x = 50 + (i ? 1 : -1) * 16 * u, y = 30 - 22 * u + 30 * u * u;
    g.save(); g.globalAlpha = Math.min(1, 3 * (1 - u));
    glow(g, B, 1, () => { g.beginPath(); g.ellipse(x, y, 4.6, 4.6, 0, 0, TAU); g.fillStyle = K.face(g, B, y - 5, y + 5); g.fill(); });
    g.restore();
  }
  g.save(); g.translate(0, -5 * hop);
  const bag = () => {
    g.beginPath();
    g.moveTo(44, 37);
    g.bezierCurveTo(31, 46, 28, 60, 32, 68);
    g.bezierCurveTo(36, 77, 64, 77, 68, 68);
    g.bezierCurveTo(72, 60, 69, 46, 56, 37);
    g.closePath();
    g.moveTo(44, 35); g.lineTo(39, 26); g.lineTo(50, 30); g.lineTo(61, 26); g.lineTo(56, 35); g.closePath();
  };
  fillIcon(g, B, 1 + hop, bag, { y0: 26, y1: 76 });
  rr(g, 42, 33, 16, 4.6, 2.3); g.fillStyle = "#04120C"; g.fill();
  g.font = "800 22px DxSora"; g.fillStyle = "#04120C";
  const w = g.measureText("$").width; g.fillText("$", 50 - w / 2, 66);
  g.restore();
});

icon("bullet", "Bullet", "🔹", "a list bullet", (g, t) => {
  // a small cut stone that turns over once a loop
  const sx = Math.max(0.08, Math.abs(Math.cos(TAU * win(t, 0.45, 0.85))));
  g.save(); g.translate(50, 50); g.scale(sx, 1); g.translate(-50, -50);
  const d = () => { g.beginPath(); g.moveTo(50, 31); g.lineTo(69, 50); g.lineTo(50, 69); g.lineTo(31, 50); g.closePath(); };
  fillIcon(g, B, 1.2, d, { y0: 31, y1: 69 });
  g.save(); g.strokeStyle = rgba(B.deep, 0.5); g.lineWidth = 1.4;
  g.beginPath(); g.moveTo(31, 50); g.lineTo(69, 50); g.moveTo(50, 31); g.lineTo(50, 69); g.stroke(); g.restore();
  g.beginPath(); g.moveTo(50, 33); g.lineTo(48.5, 48.5); g.lineTo(33, 50); g.closePath();
  g.fillStyle = `rgba(255,255,255,${0.25 + 0.4 * bump(t, 0.3, 0.06)})`; g.fill();
  g.restore();
  twinkle(g, 66, 34, 5, t, 0.3);
});

icon("pin", "Pinned", "📌", "pinned", (g, t) => {
  // it is pulled out and pushed back in
  const lift = -7 * bump(t, 0.36, 0.06);
  g.save(); g.translate(50, 50); g.rotate(0.55); g.translate(-50, -50); g.translate(0, lift);
  strokeIcon(g, B, 0.8, 2.6, () => { g.beginPath(); g.moveTo(50, 58); g.lineTo(50, 78); });
  fillIcon(g, B, 1, () => {
    g.beginPath();
    g.moveTo(42, 26); g.lineTo(58, 26); g.lineTo(56, 30); g.lineTo(56, 44);
    g.lineTo(63, 52); g.lineTo(63, 57); g.lineTo(37, 57); g.lineTo(37, 52); g.lineTo(44, 44); g.lineTo(44, 30); g.closePath();
  }, { y0: 26, y1: 57 });
  g.restore();
});

icon("clip", "Attached", "📎", "attached, a file", (g, t) => {
  const r = 0.14 * Math.sin(TAU * t) * bump(t, 0.4, 0.15);
  g.save(); g.translate(50, 50); g.rotate(-0.45 + r); g.translate(-50, -50);
  strokeIcon(g, B, 1, 4.6, () => {
    g.beginPath();
    g.moveTo(44, 40);
    g.lineTo(44, 64); g.arc(50, 64, 6, Math.PI, 0, true); g.lineTo(56, 32);
    g.arc(46, 32, 10, 0, Math.PI, true); g.lineTo(36, 66);
    g.arc(50, 66, 14, Math.PI, 0, true); g.lineTo(64, 40);
  });
  g.restore();
});

icon("chat", "Chat", "💬", "community, a message", (g, t) => {
  const bubble = () => { rr(g, 24, 28, 52, 36, 12); g.moveTo(36, 64); g.lineTo(32, 75); g.lineTo(46, 64); };
  glow(g, B, 1, () => { bubble(); g.fillStyle = linear(g, 0, 28, 0, 64, [[0, rgba(B.a, 0.18)], [1, rgba(B.c, 0.08)]]); g.fill(); });
  strokeIcon(g, B, 1, 4.4, bubble);
  // someone typing: three dots in turn, twice a loop
  [38, 50, 62].forEach((x, i) => {
    const h = Math.max(bump(t, 0.12 + i * 0.08, 0.05), bump(t, 0.62 + i * 0.08, 0.05));
    glow(g, B, 1 + h, () => dot(g, x, 46 - 4 * h, 3.6, i === 1 ? B.a : B.b));
  });
});

function medal(n, pal, emoji) {
  icon(`medal${n}`, n === 1 ? "1st" : n === 2 ? "2nd" : "3rd", emoji, `place ${n}, the podium`, (g, t) => {
    // it swings on its ribbon
    const a = 0.13 * Math.sin(TAU * t);
    g.save(); g.translate(50, 20); g.rotate(a); g.translate(-50, -20);
    // the ribbon, two straps
    for (const [x0, x1] of [[38, 47], [62, 53]]) {
      g.beginPath(); g.moveTo(x0 - 5, 20); g.lineTo(x0 + 5, 20); g.lineTo(x1 + 4, 44); g.lineTo(x1 - 4, 44); g.closePath();
      g.fillStyle = linear(g, 0, 20, 0, 44, [[0, rgba(B.c, 0.9)], [1, rgba(B.deep, 0.95)]]); g.fill();
    }
    glow(g, pal, 1.2, () => { g.beginPath(); g.arc(50, 58, 19, 0, TAU); g.fillStyle = linear(g, 32, 40, 68, 76, [[0, pal.top], [0.4, pal.a], [1, pal.c]]); g.fill(); });
    g.beginPath(); g.arc(50, 58, 14.5, 0, TAU); g.lineWidth = 1.6; g.strokeStyle = rgba(pal.deep, 0.45); g.stroke();
    g.font = "800 20px DxSora"; g.fillStyle = pal.deep;
    const s = String(n), m = g.measureText(s);
    g.fillText(s, 50 - m.width / 2, 58 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
    g.restore();
    twinkle(g, 64, 46, 5, t, 0.32);
  }, pal);
}
medal(1, B, "🥇");
medal(2, PAL.silver, "🥈");
medal(3, PAL.copper, "🥉");

icon("gift", "Giveaway", "🎁", "a giveaway, a reward", (g, t) => {
  const lid = bump(t, 0.36, 0.07);
  // sparks out of the box as the lid lifts
  if (lid > 0.05) { twinkle(g, 38, 34, 5, t, 0.4, 0.06); twinkle(g, 63, 30, 6, t, 0.44, 0.06); twinkle(g, 50, 24, 4, t, 0.48, 0.06); }
  fillIcon(g, B, 1, () => rr(g, 30, 48, 40, 26, 4), { y0: 48, y1: 74 });
  g.fillStyle = rgba(B.deep, 0.75); g.fillRect(47, 48, 6, 26);
  g.save(); g.translate(0, -8 * lid); g.translate(50, 44); g.rotate(-0.15 * lid); g.translate(-50, -44);
  fillIcon(g, B, 1 + lid, () => rr(g, 27, 39, 46, 10, 3), { y0: 39, y1: 49 });
  g.fillStyle = rgba(B.deep, 0.75); g.fillRect(47, 39, 6, 10);
  strokeIcon(g, B, 1, 3.6, () => {
    g.beginPath(); g.moveTo(50, 39); g.bezierCurveTo(44, 28, 34, 30, 38, 36); g.lineTo(50, 39);
    g.moveTo(50, 39); g.bezierCurveTo(56, 28, 66, 30, 62, 36); g.lineTo(50, 39);
  });
  g.restore();
});

icon("key", "Key", "🔑", "a key, access", (g, t) => {
  const turn = 0.5 * bump(t, 0.36, 0.08);
  g.save(); g.translate(50, 50); g.rotate(-Math.PI / 4 + turn); g.translate(-50, -50);
  strokeIcon(g, B, 1, 5, () => { g.beginPath(); g.arc(50, 33, 9, 0, TAU); });
  strokeIcon(g, B, 1, 5, () => { g.beginPath(); g.moveTo(50, 42); g.lineTo(50, 74); g.moveTo(50, 62); g.lineTo(57, 62); g.moveTo(50, 70); g.lineTo(58, 70); });
  g.restore();
  twinkle(g, 40, 34, 5, t, 0.5);
});

icon("gear", "Settings", "⚙️", "settings", (g, t) => {
  // an eighth of a turn: eight teeth look the same at both ends. The points are
  // turned by hand, not the context, so the colour stays put while it turns.
  const rot = (TAU / 8) * win(t, 0.3, 0.7);
  const P = (r, a) => [50 + r * Math.cos(a + rot), 50 + r * Math.sin(a + rot)];
  const gear = () => {
    g.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      const pts = [P(18, a - 0.3), P(25, a - 0.17), P(25, a + 0.17), P(18, a + 0.3)];
      pts.forEach((p, j) => (i === 0 && j === 0 ? g.moveTo(...p) : g.lineTo(...p)));
    }
    g.closePath();
    g.moveTo(...P(8, 0));
    g.arc(50, 50, 8, rot, rot + TAU, true);
  };
  g.save(); g.translate(0, 1.6); gear(); g.fillStyle = rgba(B.deep, 0.9); g.fill("evenodd"); g.restore();
  glow(g, B, 1, () => { gear(); g.fillStyle = radial(g, 50, 50, 4, 26, [[0, B.top], [0.5, B.a], [1, B.b]]); g.fill("evenodd"); });
});

icon("home", "Home", "🏠", "home, the menu", (g, t) => {
  // smoke from the chimney, and the window lit
  for (let i = 0; i < 2; i++) {
    const u = (t + i * 0.5) % 1;
    g.save(); g.globalAlpha = Math.sin(Math.PI * u) * 0.55;
    g.beginPath(); g.arc(64 + 3 * wave(u, 1), 30 - 16 * u, 2 + 2.5 * u, 0, TAU); g.fillStyle = B.top; g.fill(); g.restore();
  }
  strokeIcon(g, B, 1, 4.4, () => { g.beginPath(); g.moveTo(62, 36); g.lineTo(62, 28); g.lineTo(67, 28); g.lineTo(67, 40); });
  strokeIcon(g, B, 1, 4.6, () => { g.beginPath(); g.moveTo(24, 50); g.lineTo(50, 27); g.lineTo(76, 50); });
  strokeIcon(g, B, 1, 4.6, () => { g.beginPath(); g.moveTo(31, 45); g.lineTo(31, 74); g.lineTo(69, 74); g.lineTo(69, 45); });
  const lit = 0.5 + 0.5 * bump(t, 0.34, 0.1);
  glow(g, B, 1 + lit, () => { rr(g, 44, 56, 12, 18, 2); g.fillStyle = rgba(B.a, 0.35 + 0.6 * lit); g.fill(); });
});

icon("next", "Next", "➡️", "go, tap here, next", (g, t) => {
  // the arrow leaves on the right and comes back in from the left
  const L = 78, o = L * win(t, 0.52, 0.86);
  g.save(); K.tilePath(g); g.clip();
  for (const dx of [o, o - L]) {
    g.save(); g.translate(dx, 0);
    fillIcon(g, B, 1, () => {
      g.beginPath(); g.moveTo(24, 43); g.lineTo(50, 43); g.lineTo(50, 30); g.lineTo(76, 50); g.lineTo(50, 70); g.lineTo(50, 57); g.lineTo(24, 57); g.closePath();
    }, { y0: 30, y1: 70 });
    g.restore();
  }
  g.restore();
});

icon("eyes", "Watching", "👀", "watching, look", (g, t) => {
  // they look left, right, back, and blink
  const look = 4 * (bump(t, 0.25, 0.08) * -1 + bump(t, 0.5, 0.08));
  const blink = bump(t, 0.76, 0.025);
  for (const x of [38, 62]) {
    g.save(); g.translate(x, 50); g.scale(1, 1 - 0.9 * blink);
    glow(g, B, 0.8, () => { g.beginPath(); g.ellipse(0, 0, 11, 15, 0, 0, TAU); g.fillStyle = "#F4FFFA"; g.fill(); });
    g.lineWidth = 1.6; g.strokeStyle = rgba(B.a, 0.8); g.stroke();
    g.beginPath(); g.arc(look + 2, 3, 6.4, 0, TAU); g.fillStyle = K.face(g, B, -3, 9); g.fill();
    dot(g, look + 2, 3, 3, "#03070D");
    dot(g, look + 3.6, 0.8, 1.4, "#FFFFFF");
    g.restore();
  }
});

function heartPath(g, s = 1) {
  g.save(); g.translate(50, 52); g.scale(s, s); g.translate(-50, -52);
  g.beginPath();
  g.moveTo(50, 74);
  g.bezierCurveTo(30, 60, 24, 50, 24, 41);
  g.bezierCurveTo(24, 32, 31, 27, 38, 27);
  g.bezierCurveTo(44, 27, 48, 31, 50, 35);
  g.bezierCurveTo(52, 31, 56, 27, 62, 27);
  g.bezierCurveTo(69, 27, 76, 32, 76, 41);
  g.bezierCurveTo(76, 50, 70, 60, 50, 74);
  g.closePath();
  g.restore();
}
icon("heart", "Love", "❤️", "love, like", (g, t) => {
  const beat = bump(t, 0.3, 0.05) + 0.7 * bump(t, 0.42, 0.05);
  fillIcon(g, R, 1 + beat, () => heartPath(g, 1 + 0.1 * beat), { y0: 27, y1: 74 });
  g.save(); g.globalAlpha = 0.7; g.strokeStyle = "#FFFFFF"; g.lineWidth = 2.4; g.lineCap = "round";
  g.beginPath(); g.moveTo(32, 40); g.quadraticCurveTo(32, 33, 38, 32); g.stroke(); g.restore();
}, R);

icon("party", "Celebrate", "🎉", "celebrate, launch day", (g, t) => {
  const pop = win(t, 0.25, 0.85);
  // the burst: confetti flies out of the cone and falls, inside the loop
  if (pop > 0 && pop < 1) {
    const cols = ["#FFFFFF", B.a, B.b, R.b];
    for (let i = 0; i < 9; i++) {
      const a = -Math.PI / 4 + ((i - 4) / 4) * 0.9;
      const d = 34 * Math.sqrt(pop);
      const x = 40 + d * Math.cos(a) * (0.7 + (i % 3) * 0.15), y = 60 + d * Math.sin(a) * (0.7 + (i % 2) * 0.2) + 18 * pop * pop;
      g.save(); g.globalAlpha = Math.min(1, 4 * (1 - pop)); g.translate(x, y); g.rotate(i + TAU * pop * (i % 2 ? 1 : -1));
      g.fillStyle = cols[i % 4]; g.fillRect(-2.4, -1.2, 4.8, 2.4); g.restore();
    }
  }
  // the cone, and two streamers at rest
  strokeIcon(g, B, 0.8, 2.8, () => { g.beginPath(); g.moveTo(50, 44); g.quadraticCurveTo(56, 34, 66, 36); g.moveTo(55, 52); g.quadraticCurveTo(66, 50, 70, 58); });
  fillIcon(g, B, 1 + 0.8 * bump(t, 0.26, 0.05), () => { g.beginPath(); g.moveTo(26, 76); g.lineTo(38, 42); g.lineTo(60, 64); g.closePath(); }, { y0: 42, y1: 76 });
  g.save(); g.strokeStyle = rgba(B.deep, 0.55); g.lineWidth = 1.6;
  g.beginPath(); g.moveTo(33, 56); g.lineTo(46, 69); g.moveTo(30, 66); g.lineTo(38, 74); g.stroke(); g.restore();
  twinkle(g, 70, 28, 5, t, 0.5);
});

icon("idea", "Idea", "💡", "an idea, a tip", (g, t) => {
  const on = bump(t, 0.34, 0.1);
  // rays as it lights
  if (on > 0.05) {
    g.save(); g.globalAlpha = on; g.strokeStyle = B.top; g.lineWidth = 2.4; g.lineCap = "round";
    for (const a of [-2.6, -2.1, -1.57, -1.04, -0.54]) { g.beginPath(); g.moveTo(50 + 24 * Math.cos(a), 44 + 24 * Math.sin(a)); g.lineTo(50 + 30 * Math.cos(a), 44 + 30 * Math.sin(a)); g.stroke(); }
    g.restore();
  }
  const bulb = () => { g.beginPath(); g.moveTo(43, 62); g.bezierCurveTo(43, 55, 34, 51, 34, 42); g.bezierCurveTo(34, 33, 41, 27, 50, 27); g.bezierCurveTo(59, 27, 66, 33, 66, 42); g.bezierCurveTo(66, 51, 57, 55, 57, 62); g.closePath(); };
  glow(g, B, 1 + 2 * on, () => { bulb(); g.fillStyle = rgba(B.a, 0.18 + 0.55 * on); g.fill(); });
  strokeIcon(g, B, 1, 4.4, bulb);
  strokeIcon(g, B, 1, 4, () => { g.beginPath(); g.moveTo(44, 67); g.lineTo(56, 67); g.moveTo(46, 73); g.lineTo(54, 73); });
});

icon("calendar", "Date", "🗓️", "a date, an event", (g, t) => {
  // the page turns over once a loop
  const f = win(t, 0.4, 0.62);
  strokeIcon(g, B, 1, 4.4, () => rr(g, 27, 31, 46, 43, 6));
  fillIcon(g, B, 1, () => rr(g, 27, 31, 46, 11, 5), { y0: 31, y1: 42 });
  strokeIcon(g, B, 1, 4, () => { g.beginPath(); g.moveTo(38, 25); g.lineTo(38, 34); g.moveTo(62, 25); g.lineTo(62, 34); });
  g.save();
  const sy = Math.abs(Math.cos(Math.PI * f));
  g.translate(0, 46); g.scale(1, Math.max(0.05, sy)); g.translate(0, -46);
  for (let r = 0; r < 2; r++) for (let c = 0; c < 4; c++) dot(g, 35 + c * 10, 52 + r * 11, 2.6, r === 1 && c === 2 ? "#FFFFFF" : rgba(B.b, 0.85));
  g.restore();
});

icon("blocked", "Blocked", "🚫", "blocked, not allowed", (g, t) => {
  const p = bump(t, 0.32, 0.06) + bump(t, 0.46, 0.06);
  g.save(); g.translate(50, 50); g.scale(1 + 0.06 * p, 1 + 0.06 * p); g.translate(-50, -50);
  strokeIcon(g, R, 1 + p, 6, () => { g.beginPath(); g.arc(50, 50, 22, 0, TAU); });
  strokeIcon(g, R, 1 + p, 6, () => { g.beginPath(); g.moveTo(34.5, 34.5); g.lineTo(65.5, 65.5); });
  g.restore();
}, R);

function trayIcon(id, name, emoji, use, inward) {
  icon(id, name, emoji, use, (g, t) => {
    // the arrow drops into the tray (or rises out of it), once a loop
    const u = win(t, 0.3, 0.75);
    const dy = inward ? lerp(0, 22, u) : lerp(0, -22, u);
    const a = 1 - Math.pow(u, 3);
    strokeIcon(g, B, 1, 4.6, () => { g.beginPath(); g.moveTo(26, 56); g.lineTo(26, 72); g.lineTo(74, 72); g.lineTo(74, 56); });
    g.save(); K.tilePath(g); g.clip();
    for (const [off, al] of [[dy, a], [dy + (inward ? -22 : 22), 1 - a]]) {
      if (u === 0 && al < 1) continue;
      g.save(); g.globalAlpha = Math.max(0, Math.min(1, al)); g.translate(0, off);
      const arrow = () => {
        g.beginPath();
        if (inward) { g.moveTo(50, 62); g.lineTo(39, 50); g.lineTo(46, 50); g.lineTo(46, 30); g.lineTo(54, 30); g.lineTo(54, 50); g.lineTo(61, 50); }
        else { g.moveTo(50, 28); g.lineTo(39, 40); g.lineTo(46, 40); g.lineTo(46, 60); g.lineTo(54, 60); g.lineTo(54, 40); g.lineTo(61, 40); }
        g.closePath();
      };
      fillIcon(g, B, 1, arrow, { y0: 28, y1: 62 });
      g.restore();
    }
    g.restore();
  });
}
trayIcon("deposit", "Deposit", "📥", "a deposit", true);
trayIcon("withdraw", "Withdraw", "📤", "a withdrawal", false);

icon("receipt", "Receipt", "🧾", "a receipt, an order", (g, t) => {
  // it is printed: the paper feeds up a little and settles, and the total pops
  const feed = bump(t, 0.3, 0.08);
  g.save(); g.translate(0, -5 * feed);
  const paper = () => {
    g.beginPath(); g.moveTo(32, 24); g.lineTo(68, 24); g.lineTo(68, 72);
    for (let i = 0; i < 6; i++) g.lineTo(68 - 3 - i * 6, i % 2 ? 76 : 72), g.lineTo(68 - 6 - i * 6, i % 2 ? 72 : 76);
    g.lineTo(32, 72); g.closePath();
  };
  glow(g, B, 1, () => { paper(); g.fillStyle = rgba(B.a, 0.1); g.fill(); });
  strokeIcon(g, B, 1, 4, paper);
  const scan = win(t, 0.3, 0.65);
  [34, 43, 52].forEach((y, i) => {
    const lit = scan > 0 && scan < 1 ? Math.exp(-Math.pow((lerp(28, 64, scan) - y) / 4, 2)) : 0;
    strokeIcon(g, B, 0.6 + 1.6 * lit, 3.4, () => { g.beginPath(); g.moveTo(39, y); g.lineTo(i === 2 ? 52 : 61, y); });
  });
  const pop = bump(t, 0.7, 0.06);
  g.save(); g.translate(59, 62); g.scale(1 + 0.5 * pop, 1 + 0.5 * pop); g.translate(-59, -62);
  label(g, B, 1 + pop, "$", 15, 59, 62, null, { outline: false });
  g.restore();
  g.restore();
});

icon("tag", "Price tag", "🏷️", "a price, a tier", (g, t) => {
  // it swings from its hole
  const a = 0.18 * Math.sin(TAU * t);
  g.save(); g.translate(34, 34); g.rotate(a); g.translate(-34, -34);
  const tag = () => { g.beginPath(); g.moveTo(28, 28); g.lineTo(50, 28); g.lineTo(74, 52); g.lineTo(52, 74); g.lineTo(28, 50); g.closePath(); };
  fillIcon(g, B, 1, tag, { y0: 28, y1: 74 });
  dot(g, 37, 37, 4, "#04120C");
  g.save(); g.strokeStyle = rgba(B.deep, 0.5); g.lineWidth = 2; g.lineCap = "round";
  g.beginPath(); g.moveTo(46, 54); g.lineTo(56, 44); g.moveTo(51, 59); g.lineTo(61, 49); g.stroke(); g.restore();
  g.restore();
});

icon("briefcase", "Portfolio", "💼", "a portfolio, a bag", (g, t) => {
  const hop = bump(t, 0.34, 0.07);
  g.save(); g.translate(0, -4 * hop);
  strokeIcon(g, B, 1, 4.4, () => { g.beginPath(); g.moveTo(42, 37); g.lineTo(42, 31); g.lineTo(58, 31); g.lineTo(58, 37); });
  fillIcon(g, B, 1 + hop, () => rr(g, 25, 37, 50, 34, 6), { y0: 37, y1: 71 });
  g.fillStyle = rgba(B.deep, 0.6); g.fillRect(25, 50, 50, 2.4);
  rr(g, 45, 47, 10, 8, 2); g.fillStyle = "#04120C"; g.fill();
  g.restore();
});

function circledGlyph(id, name, emoji, use, ch, motion) {
  icon(id, name, emoji, use, (g, t) => {
    strokeIcon(g, B, 1, 4.6, () => { g.beginPath(); g.arc(50, 50, 24, 0, TAU); });
    g.save(); motion(g, t);
    label(g, B, 1, ch, 32, 50, 51, null);
    g.restore();
  });
}
circledGlyph("info", "Info", "ℹ️", "information", "i", (g, t) => { g.translate(0, -4 * bump(t, 0.34, 0.06)); });
circledGlyph("question", "Question", "❓", "a question, help", "?", (g, t) => { g.translate(50, 60); g.rotate(0.25 * Math.sin(TAU * 2 * t) * bump(t, 0.4, 0.14)); g.translate(-50, -60); });

icon("bull", "Bull", "🐂", "bullish", (g, t) => {
  // a nod, and a snort out of both nostrils
  const nod = 2 * bump(t, 0.3, 0.06);
  const puff = win(t, 0.34, 0.6);
  if (puff > 0 && puff < 1) for (const s of [-1, 1]) {
    g.save(); g.globalAlpha = Math.sin(Math.PI * puff) * 0.8;
    g.beginPath(); g.arc(50 + s * (9 + 10 * puff), 72 + 4 * puff, 2 + 3 * puff, 0, TAU); g.fillStyle = B.top; g.fill(); g.restore();
  }
  g.save(); g.translate(0, nod);
  strokeIcon(g, B, 1, 4.6, () => {
    g.beginPath(); g.moveTo(38, 42); g.bezierCurveTo(30, 42, 25, 36, 25, 27); g.bezierCurveTo(29, 33, 34, 35, 40, 36);
    g.moveTo(62, 42); g.bezierCurveTo(70, 42, 75, 36, 75, 27); g.bezierCurveTo(71, 33, 66, 35, 60, 36);
  });
  fillIcon(g, B, 1, () => {
    g.beginPath(); g.moveTo(38, 40); g.bezierCurveTo(40, 33, 60, 33, 62, 40); g.lineTo(60, 60); g.bezierCurveTo(59, 70, 41, 70, 40, 60); g.closePath();
  }, { y0: 33, y1: 70 });
  g.beginPath(); g.ellipse(50, 62, 9, 6, 0, 0, TAU); g.fillStyle = rgba(B.deep, 0.7); g.fill();
  dot(g, 46.5, 62, 1.6, "#03070D"); dot(g, 53.5, 62, 1.6, "#03070D");
  dot(g, 44, 48, 2, "#03070D"); dot(g, 56, 48, 2, "#03070D");
  g.restore();
});

icon("bear", "Bear", "🐻", "bearish", (g, t) => {
  const sway = 0.12 * Math.sin(TAU * t);
  g.save(); g.translate(50, 70); g.rotate(sway); g.translate(-50, -70);
  const head = () => { g.beginPath(); g.arc(34, 33, 8, 0, TAU); g.moveTo(74, 33); g.arc(66, 33, 8, 0, TAU); g.moveTo(74, 52); g.arc(50, 52, 24, 0, TAU); };
  fillIcon(g, R, 1, head, { y0: 25, y1: 76 });
  g.beginPath(); g.ellipse(50, 60, 10, 8, 0, 0, TAU); g.fillStyle = rgba(R.deep, 0.65); g.fill();
  dot(g, 50, 57, 2.6, "#1C0408");
  const blink = 1 - 0.9 * bump(t, 0.7, 0.025);
  for (const x of [41, 59]) { g.save(); g.translate(x, 47); g.scale(1, blink); dot(g, 0, 0, 2.4, "#1C0408"); g.restore(); }
  g.restore();
}, R);

icon("skull", "Rekt", "💀", "rekt, a rug", (g, t) => {
  const chatter = 1.6 * Math.max(0, Math.sin(TAU * 6 * t)) * bump(t, 0.4, 0.1);
  const glowEye = 0.5 + 0.5 * bump(t, 0.4, 0.12);
  fillIcon(g, R, 1, () => { g.beginPath(); g.moveTo(32, 50); g.bezierCurveTo(30, 32, 40, 25, 50, 25); g.bezierCurveTo(60, 25, 70, 32, 68, 50); g.lineTo(64, 58); g.lineTo(36, 58); g.closePath(); }, { y0: 25, y1: 58 });
  g.save(); g.translate(0, chatter);
  fillIcon(g, R, 1, () => rr(g, 38, 58, 24, 14, 3), { y0: 58, y1: 72 });
  g.fillStyle = rgba(R.deep, 0.8); for (const x of [44, 50, 56]) g.fillRect(x - 0.8, 60, 1.6, 10);
  g.restore();
  for (const x of [42, 58]) { g.beginPath(); g.ellipse(x, 45, 6, 6.6, 0, 0, TAU); g.fillStyle = "#1C0408"; g.fill(); glow(g, R, 1 + glowEye, () => dot(g, x, 45.5, 2 * glowEye, "#FFE0E6")); }
  g.beginPath(); g.moveTo(50, 52); g.lineTo(47.5, 56); g.lineTo(52.5, 56); g.closePath(); g.fillStyle = "#1C0408"; g.fill();
}, R);

icon("airdrop", "Airdrop", "🪂", "an airdrop", (g, t) => {
  // it drifts on the wind
  const sway = 0.14 * Math.sin(TAU * t);
  g.save(); g.translate(50, 30); g.rotate(sway); g.translate(-50, -30);
  const canopy = () => {
    g.beginPath(); g.moveTo(24, 40); g.bezierCurveTo(24, 22, 76, 22, 76, 40);
    for (let i = 0; i < 4; i++) g.quadraticCurveTo(76 - i * 13 - 6.5, 34, 76 - (i + 1) * 13, 40);
    g.closePath();
  };
  fillIcon(g, B, 1, canopy, { y0: 24, y1: 40 });
  strokeIcon(g, B, 0.6, 1.8, () => { g.beginPath(); for (const x of [26, 41, 59, 74]) { g.moveTo(x, 40); g.lineTo(x < 50 ? 45 : 55, 60); } });
  fillIcon(g, B, 1, () => rr(g, 42, 58, 16, 14, 2.5), { y0: 58, y1: 72 });
  g.fillStyle = rgba(B.deep, 0.7); g.fillRect(49, 58, 2, 14);
  g.restore();
});

icon("gas", "Gas", "⛽", "gas, the network fee", (g, t) => {
  // a drop falls from the nozzle once a loop
  const u = win(t, 0.35, 0.7);
  if (u > 0 && u < 1) { g.save(); g.globalAlpha = 1 - u; glow(g, B, 1, () => { g.beginPath(); g.arc(73, 54 + 18 * u, 2.4, 0, TAU); g.fillStyle = B.a; g.fill(); }); g.restore(); }
  strokeIcon(g, B, 1, 4.4, () => { rr(g, 30, 26, 26, 48, 4); });
  // the gauge's window fills and drains once a loop
  const level = 0.3 + 0.7 * (0.5 - 0.5 * Math.cos(TAU * t));
  rr(g, 35, 31, 16, 14, 2); g.fillStyle = "#03070D"; g.fill();
  g.save(); rr(g, 35, 31, 16, 14, 2); g.clip();
  fillIcon(g, B, 1, () => { g.beginPath(); g.rect(35, 45 - 14 * level, 16, 14 * level); }, { y0: 31, y1: 45 });
  g.restore();
  strokeIcon(g, B, 1, 3.6, () => { g.beginPath(); g.moveTo(56, 40); g.lineTo(64, 40); g.lineTo(64, 64); g.quadraticCurveTo(64, 70, 70, 68); g.lineTo(73, 52); g.lineTo(68, 44); g.moveTo(26, 74); g.lineTo(60, 74); });
});

// ── text badges ─────────────────────────────────────────────────────────────

const BADGES = [];
function badge(id, text, emoji, use, extra) {
  BADGES.push({
    id: `t-${id}`, group: "badge", label: text, emoji, use, pal: B,
    draw(g, t) {
      const pop = bump(t, 0.32, 0.07);
      g.save(); g.translate(50, 50); g.scale(1 + 0.07 * pop, 1 + 0.07 * pop); g.translate(-50, -50);
      label(g, B, 1 + pop, text, text.length <= 2 ? 40 : text.length === 3 ? 32 : 25, extra ? 57 : 50, 51, extra ? 50 : 68);
      g.restore();
      if (extra) extra(g, t);
      else twinkle(g, 77, 27, 5, t, 0.56);
    },
  });
}
badge("ca", "CA", "📄", "contract address");
badge("mc", "MC", "🏦", "market cap");
badge("lp", "LP", "💧", "liquidity pool");
badge("vol", "VOL", "📊", "volume");
badge("ath", "ATH", "🏔️", "all-time high");
badge("hot", "HOT", "🔥", "hot");
// LIVE carries the one red dot that means live everywhere
badge("live", "LIVE", "🔴", "live now", (g, t) => {
  const p = 0.5 + 0.5 * Math.cos(TAU * 2 * t);
  glow(g, R, 1 + p, () => dot(g, 20, 51, 4.2, R.b));
  g.save(); g.globalAlpha = 0.5 * (1 - p); g.strokeStyle = R.a; g.lineWidth = 1.4; g.beginPath(); g.arc(20, 51, 4.2 + 5 * (1 - p), 0, TAU); g.stroke(); g.restore();
});
badge("soon", "SOON", "🔜", "coming soon");
badge("gm", "GM", "☀️", "good morning");
badge("gn", "GN", "🌙", "good night");
badge("top", "TOP", "🔝", "top, the best");

module.exports = { MORE, BADGES };
