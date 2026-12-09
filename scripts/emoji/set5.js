// The fifth set ("trade bot intinya harus semua lengkap"): every emoji the
// trade bot (tradebot/) prints that the pack did not have. Found the same way
// as the fourth set — by scanning what the code prints — and held there by
// tradebot/emojiPackCoverage.test.js.
//
//   📍 the CA snipe          🌊 the entry row of a receipt   ✏️ edit
//   🧑‍💻 the dev snipe       🎛️ the snipe setup panel        💸 spent
//   ⌨️ the one-line arm      🔓 / 🔐 withdrawals, security   ▫️ ▪️ ☑️ wallet toggles
//   ↗️ a transaction link    📩 import, one receipt per wallet   ↔️ buy ⇄ sell
//   🏁 a closed position     ⛔ a break that stops trading   ⚖️ the token's tax
//   🐢 normal speed          🩺 watcher health               🎒 what you hold
//   🚩 an active freeze authority   🆔 your Telegram ID     💾 a backup written
//   ⬅️ back                   🔀 another token               🛠️ the admin panel
//   🗄️ the store backup
//
// 🌍 (language), ❔ and the clock faces 🕒 🕐 are the globe, the question and
// the clock already in the pack: ALIASES in emoji.js.
//
// And three STATUS DOTS. In the trade bot 🟢 🔴 ⚪ are a state — a switch ON or
// OFF, a profit or a loss, a loop healthy or stale, a wallet in or out of the
// selection — not a trade. The pack's 🟢 and 🔴 are the BUY and SELL badges and
// its ⚪ is the Sonic chain mark: right for a buy alert, wrong for "Master
// switch: 🟢 ON". So they have dots of their own, uploaded under the same
// characters (TRADE_BOT in emoji.js says which the trade bot means).
//
// Appended after the fourth set.

const K = require("./kit");
const { TAU, PAL, win, bump, wave, lerp, rr, rgba, linear, radial, glow, strokeIcon, fillIcon, label, sparkle, twinkle } = K;

const B = PAL.brand, R = PAL.red;
const SET5 = [];
const icon = (id, labelText, emoji, use, draw, pal = B) => SET5.push({ id, group: "icon", label: labelText, emoji, use, pal, draw });
const dot = (g, x, y, r, c) => { g.beginPath(); g.arc(x, y, r, 0, TAU); g.fillStyle = c; g.fill(); };

icon("location", "Snipe by CA", "📍", "the CA snipe, a pinned token", (g, t) => {
  // it drops in place and the ground ripples
  const hop = bump(t, 0.3, 0.07);
  const u = win(t, 0.34, 0.7);
  if (u > 0 && u < 1) { g.save(); g.globalAlpha = (1 - u) * 0.8; g.beginPath(); g.ellipse(50, 73, 6 + 16 * u, 2 + 5 * u, 0, 0, TAU); g.strokeStyle = B.a; g.lineWidth = 1.8; g.stroke(); g.restore(); }
  g.beginPath(); g.ellipse(50, 73, 7, 2.4, 0, 0, TAU); g.fillStyle = rgba(B.deep, 0.8); g.fill();
  g.save(); g.translate(0, -7 * hop);
  fillIcon(g, B, 1 + hop, () => { g.beginPath(); g.moveTo(50, 72); g.bezierCurveTo(40, 60, 32, 52, 32, 42); g.arc(50, 42, 18, Math.PI, 0); g.bezierCurveTo(68, 52, 60, 60, 50, 72); g.closePath(); }, { y0: 24, y1: 72 });
  dot(g, 50, 42, 6.5, "#04120C");
  g.restore();
});

icon("wave", "Wave", "🌊", "the entry of a fill, mass snipe", (g, t) => {
  // three swells roll through, one behind the other
  [[38, 4.5, 0], [52, 5.5, 0.18], [66, 4.5, 0.36]].forEach(([y0, amp, ph], i) => {
    strokeIcon(g, B, 0.8 + 0.2 * i, 5, () => {
      g.beginPath();
      for (let x = 24; x <= 76; x += 2) { const y = y0 + amp * Math.sin(TAU * (x / 26 - t + ph)); x === 24 ? g.moveTo(x, y) : g.lineTo(x, y); }
    });
  });
});

icon("edit", "Edit", "✏️", "edit", (g, t) => {
  // the pencil writes a little stroke, then the stroke fades before the loop ends
  const u = win(t, 0.3, 0.62), fade = 1 - win(t, 0.78, 0.94);
  const wob = u > 0 && u < 1 ? 2.2 * Math.sin(TAU * 3 * u) : 0;
  if (u > 0 && fade > 0) {
    g.save(); g.globalAlpha = fade;
    strokeIcon(g, B, 0.7, 2.6, () => { g.beginPath(); for (let i = 0; i <= 24; i++) { const k = (i / 24) * u; const x = 26 + 26 * k, y = 76 + 2.2 * Math.sin(TAU * 3 * k); i ? g.lineTo(x, y) : g.moveTo(x, y); } });
    g.restore();
  }
  g.save(); g.translate(u > 0 && u < 1 ? 26 * u : 0, wob);
  g.translate(30, 70); g.rotate(Math.PI / 4);
  // tip at the origin, the body running up-right
  fillIcon(g, B, 1, () => { g.beginPath(); g.moveTo(0, 0); g.lineTo(-6.5, -11); g.lineTo(-6.5, -52); g.lineTo(6.5, -52); g.lineTo(6.5, -11); g.closePath(); }, { y0: -52, y1: 0 });
  g.fillStyle = rgba(B.deep, 0.75); g.fillRect(-6.5, -45, 13, 3.4);
  g.beginPath(); g.moveTo(0, 0); g.lineTo(-2.6, -4.4); g.lineTo(2.6, -4.4); g.closePath(); g.fillStyle = "#04120C"; g.fill();
  g.restore();
});

icon("dev", "Dev", "🧑‍💻", "the dev snipe, a developer's wallet", (g, t) => {
  // the developer types; the screen's lines change
  const type = Math.max(0, Math.sin(TAU * 4 * t)) * 1.2;
  strokeIcon(g, B, 1, 4.2, () => { g.beginPath(); g.arc(50, 32, 8, 0, TAU); g.moveTo(34, 54); g.bezierCurveTo(34, 44, 42, 42, 50, 42); g.bezierCurveTo(58, 42, 66, 44, 66, 54); });
  // the laptop, in front
  fillIcon(g, B, 1, () => { g.beginPath(); g.moveTo(30, 50); g.lineTo(70, 50); g.lineTo(70, 68); g.lineTo(30, 68); g.closePath(); }, { y0: 50, y1: 68 });
  rr(g, 33, 53, 34, 12, 2); g.fillStyle = "#04120C"; g.fill();
  [0, 1].forEach((r) => { const len = 8 + 14 * ((Math.sin(TAU * (t * 2 + r * 0.37)) + 1) / 2); g.fillStyle = r ? B.b : B.a; g.fillRect(36, 56 + r * 5, len, 2); });
  fillIcon(g, B, 1, () => rr(g, 24, 68 - type * 0.3, 52, 5, 2), { y0: 68, y1: 73 });
});

icon("panel", "Snipe setup", "🎛️", "the snipe setup panel", (g, t) => {
  strokeIcon(g, B, 1, 4.2, () => rr(g, 24, 28, 52, 44, 7));
  // three sliders, each moving on its own beat
  [36, 50, 64].forEach((x, i) => {
    strokeIcon(g, B, 0.5, 2.4, () => { g.beginPath(); g.moveTo(x, 36); g.lineTo(x, 64); });
    const y = 50 + 9 * Math.sin(TAU * (t + i * 0.3));
    glow(g, B, 1.2, () => { rr(g, x - 5, y - 3.5, 10, 7, 3); g.fillStyle = K.face(g, B, y - 4, y + 4); g.fill(); });
  });
});

icon("moneywings", "Spent", "💸", "spent, money out", (g, t) => {
  // a banknote flies off, wings flapping
  const flap = Math.sin(TAU * 4 * t);
  const fly = -3 * bump(t, 0.4, 0.15) + 1.5 * wave(t, 1);
  g.save(); g.translate(0, fly); g.translate(50, 54); g.rotate(-0.12); g.translate(-50, -54);
  for (const s of [-1, 1]) {
    g.save(); g.translate(50 + s * 14, 46); g.scale(s, 1); g.rotate(-0.3 - 0.35 * flap);
    glow(g, B, 0.8, () => { g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(8, -14, 22, -16, 28, -10); g.bezierCurveTo(20, -8, 16, -2, 18, 2); g.bezierCurveTo(10, 0, 4, 2, 0, 0); g.closePath(); g.fillStyle = "#EAFBF4"; g.fill(); });
    g.restore();
  }
  fillIcon(g, B, 1, () => rr(g, 30, 46, 40, 22, 3), { y0: 46, y1: 68 });
  g.beginPath(); g.arc(50, 57, 6, 0, TAU); g.lineWidth = 1.6; g.strokeStyle = rgba(B.deep, 0.75); g.stroke();
  g.font = "800 9px DxSora"; g.fillStyle = B.deep; const w = g.measureText("$").width; g.fillText("$", 50 - w / 2, 60.2);
  g.restore();
});

icon("keyboard", "Type it", "⌨️", "the one-line arm, type it", (g, t) => {
  strokeIcon(g, B, 1, 4.2, () => rr(g, 22, 34, 56, 32, 6));
  // keys pressed in turn
  const keys = [];
  for (let r = 0; r < 2; r++) for (let c = 0; c < 6; c++) keys.push([29 + c * 8, 42 + r * 8]);
  keys.forEach(([x, y], i) => {
    const p = bump(t, (i * 0.37) % 1, 0.04);
    rr(g, x - 3, y - 2.6 + p, 6, 5.2, 1.4); g.fillStyle = p > 0.2 ? B.top : rgba(B.b, 0.8); g.fill();
  });
  rr(g, 36, 57, 28, 4.6, 1.6); g.fillStyle = rgba(B.a, 0.85 - 0.3 * bump(t, 0.6, 0.05)); g.fill();
});

function lockBody(g, p, k) { fillIcon(g, p, k, () => rr(g, 31, 46, 38, 29, 6), { y0: 46, y1: 75 }); }
icon("unlock", "Unlocked", "🔓", "unlocked", (g, t) => {
  // the shackle swings open
  const sw = 0.18 * Math.sin(TAU * t);
  // lifted clear of the body and swung out on its right leg
  g.save(); g.translate(0, -2); g.translate(61, 47); g.rotate(0.42 + sw); g.translate(-61, -47);
  strokeIcon(g, B, 1, 5, () => { g.beginPath(); g.moveTo(39, 44); g.lineTo(39, 38); g.arc(50, 38, 11, Math.PI, 0); g.lineTo(61, 47); });
  g.restore();
  lockBody(g, B, 1);
  g.beginPath(); g.arc(50, 58, 3.6, 0, TAU); g.moveTo(48.6, 58); g.lineTo(48.6, 66); g.lineTo(51.4, 66); g.lineTo(51.4, 58); g.fillStyle = "#04120C"; g.fill();
});

icon("lockkey", "Security", "🔐", "security, key recovery", (g, t) => {
  strokeIcon(g, B, 1, 5, () => { g.beginPath(); g.moveTo(39, 47); g.lineTo(39, 38); g.arc(50, 38, 11, Math.PI, 0); g.lineTo(61, 47); });
  lockBody(g, B, 1);
  // the key turns in it
  const turn = 0.6 * bump(t, 0.36, 0.08);
  g.save(); g.translate(62, 64); g.rotate(-0.6 + turn); g.translate(-62, -64);
  glow(g, B, 1, () => {
    g.beginPath(); g.arc(70, 64, 6, 0, TAU); g.moveTo(64, 64); g.lineTo(50, 64);
    g.lineWidth = 3.6; g.strokeStyle = "#EAFBF4"; g.lineCap = "round"; g.stroke();
  });
  g.restore();
});

// the wallet toggles: an empty box, a filled one, a ticked one
icon("sq-off", "Off", "▫️", "a wallet that is off", (g, t) => {
  const k = 0.5 + 0.5 * bump(t, 0.4, 0.12);
  rr(g, 32, 32, 36, 36, 7); g.fillStyle = "#07101A"; g.fill();
  rr(g, 32, 32, 36, 36, 7); g.lineWidth = 4; g.strokeStyle = rgba(B.a, 0.45 + 0.4 * k); g.stroke();
  rr(g, 38, 38, 24, 24, 4); g.fillStyle = rgba(B.a, 0.06 + 0.16 * k); g.fill();
});
icon("sq-on", "On", "▪️", "a wallet that is on", (g, t) => {
  const pop = bump(t, 0.32, 0.07);
  g.save(); g.translate(50, 50); g.scale(1 + 0.08 * pop, 1 + 0.08 * pop); g.translate(-50, -50);
  fillIcon(g, B, 1 + pop, () => rr(g, 32, 32, 36, 36, 7), { y0: 32, y1: 68 });
  g.restore();
  twinkle(g, 66, 34, 5, t, 0.5);
});
icon("checkbox", "Select all", "☑️", "select all", (g, t) => {
  const tick = win(t, 0.3, 0.5);
  strokeIcon(g, B, 1, 4.4, () => rr(g, 30, 30, 40, 40, 8));
  // the tick draws itself, holds, and is there at rest
  const k = t < 0.3 || t >= 0.5 ? 1 : tick;
  if (k > 0.02) strokeIcon(g, B, 1.2, 5.4, () => {
    const pts = [[38, 50], [47, 59], [63, 41]];
    g.beginPath(); g.moveTo(...pts[0]);
    const d1 = Math.hypot(9, 9), d2 = Math.hypot(16, 18), s = k * (d1 + d2);
    if (s <= d1) g.lineTo(lerp(38, 47, s / d1), lerp(50, 59, s / d1));
    else { g.lineTo(...pts[1]); const q = (s - d1) / d2; g.lineTo(lerp(47, 63, q), lerp(59, 41, q)); }
  });
});

icon("external", "Open", "↗️", "open the transaction", (g, t) => {
  // the arrow leaves through the corner and comes back
  const L = 70, o = L * win(t, 0.5, 0.82);
  strokeIcon(g, B, 0.8, 4, () => { g.beginPath(); g.moveTo(46, 30); g.lineTo(30, 30); g.lineTo(30, 70); g.lineTo(70, 70); g.lineTo(70, 54); });
  g.save(); rr(g, 30, 24, 46, 46, 0); g.clip();
  for (const d of [o, o - L]) {
    g.save(); g.translate(d * 0.7, -d * 0.7);
    strokeIcon(g, B, 1, 5.4, () => { g.beginPath(); g.moveTo(46, 54); g.lineTo(68, 32); g.moveTo(54, 31); g.lineTo(69, 31); g.lineTo(69, 46); });
    g.restore();
  }
  g.restore();
});

icon("inbox", "Message", "📩", "a message in, import", (g, t) => {
  // the arrow drops a letter into the envelope
  const u = win(t, 0.3, 0.6);
  strokeIcon(g, B, 1, 4.2, () => { rr(g, 26, 42, 48, 32, 5); g.moveTo(26, 46); g.lineTo(50, 62); g.lineTo(74, 46); });
  // it drops in and fades; then a new one fades in at the top before the loop ends
  const y = u < 1 ? lerp(20, 34, u) : 20;
  g.save(); g.globalAlpha = u < 1 ? 1 - Math.pow(u, 4) : win(t, 0.7, 0.95);
  fillIcon(g, B, 1, () => { g.beginPath(); g.moveTo(50, y + 14); g.lineTo(41, y + 4); g.lineTo(46, y + 4); g.lineTo(46, y - 6); g.lineTo(54, y - 6); g.lineTo(54, y + 4); g.lineTo(59, y + 4); g.closePath(); }, { y0: y - 6, y1: y + 14 });
  g.restore();
});

icon("leftright", "Switch", "↔️", "switch between buy and sell", (g, t) => {
  // the two heads push out and back
  const p = 4 * Math.sin(TAU * t);
  strokeIcon(g, B, 1, 5.4, () => { g.beginPath(); g.moveTo(30 - p, 50); g.lineTo(70 + p, 50); });
  strokeIcon(g, B, 1, 5.4, () => { g.beginPath(); g.moveTo(40 - p, 40); g.lineTo(30 - p, 50); g.lineTo(40 - p, 60); g.moveTo(60 + p, 40); g.lineTo(70 + p, 50); g.lineTo(60 + p, 60); });
});

icon("finish", "Closed", "🏁", "a closed position", (g, t) => {
  // the chequered flag waves
  strokeIcon(g, B, 1, 4, () => { g.beginPath(); g.moveTo(32, 26); g.lineTo(32, 76); });
  const cols = 5, rows = 4, W = 36, H = 26;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const x0 = 33 + (c * W) / cols, x1 = 33 + ((c + 1) * W) / cols;
    const off = (x) => 3 * Math.sin(TAU * (t - (x - 33) / 40));
    const y0 = 28 + (r * H) / rows, y1 = 28 + ((r + 1) * H) / rows;
    g.beginPath(); g.moveTo(x0, y0 + off(x0)); g.lineTo(x1, y0 + off(x1)); g.lineTo(x1, y1 + off(x1)); g.lineTo(x0, y1 + off(x0)); g.closePath();
    g.fillStyle = (r + c) % 2 ? "#07101A" : (c % 2 ? B.b : B.a); g.fill();
  }
});

icon("noentry", "No entry", "⛔", "a break that stops users trading", (g, t) => {
  const p = bump(t, 0.3, 0.06) + bump(t, 0.44, 0.06);
  g.save(); g.translate(50, 50); g.scale(1 + 0.06 * p, 1 + 0.06 * p); g.translate(-50, -50);
  fillIcon(g, R, 1 + p, () => { g.beginPath(); g.arc(50, 50, 24, 0, TAU); });
  rr(g, 35, 46, 30, 8, 3); g.fillStyle = "#FFF1F4"; g.fill();
  g.restore();
}, R);

icon("scales", "Tax", "⚖️", "the token's tax, a fair launch", (g, t) => {
  // the beam tips and settles level
  const a = 0.18 * Math.sin(TAU * t);
  strokeIcon(g, B, 1, 4.2, () => { g.beginPath(); g.moveTo(50, 28); g.lineTo(50, 72); g.moveTo(40, 72); g.lineTo(60, 72); });
  g.save(); g.translate(50, 34); g.rotate(a);
  strokeIcon(g, B, 1, 4.2, () => { g.beginPath(); g.moveTo(-22, 0); g.lineTo(22, 0); });
  for (const s of [-1, 1]) {
    g.save(); g.translate(s * 20, 0); g.rotate(-a);
    strokeIcon(g, B, 0.6, 1.6, () => { g.beginPath(); g.moveTo(0, 0); g.lineTo(-7, 16); g.moveTo(0, 0); g.lineTo(7, 16); });
    fillIcon(g, B, 1, () => { g.beginPath(); g.moveTo(-9, 16); g.lineTo(9, 16); g.quadraticCurveTo(0, 26, -9, 16); g.closePath(); }, { y0: 16, y1: 22 });
    g.restore();
  }
  g.restore();
  dot(g, 50, 30, 3, "#FFFFFF");
});

icon("turtle", "Normal speed", "🐢", "normal speed", (g, t) => {
  // it plods along: head bobbing, legs stepping
  const step = Math.sin(TAU * 2 * t);
  g.save(); g.translate(0, 0.8 * Math.abs(step));
  for (const [x, ph] of [[38, 0], [60, 0.5]]) { const s = Math.sin(TAU * (2 * t + ph)); fillIcon(g, B, 0.6, () => rr(g, x - 4 + 2 * s, 58, 8, 12, 3), { y0: 58, y1: 70 }); }
  fillIcon(g, B, 1, () => { g.beginPath(); g.arc(70 + step, 54, 7, 0, TAU); }, { y0: 47, y1: 61 });
  dot(g, 73 + step, 52, 1.4, "#04120C");
  fillIcon(g, B, 1, () => { g.beginPath(); g.moveTo(28, 62); g.bezierCurveTo(28, 40, 66, 40, 66, 62); g.closePath(); }, { y0: 41, y1: 62 });
  g.save(); g.strokeStyle = rgba(B.deep, 0.6); g.lineWidth = 1.6;
  g.beginPath(); g.moveTo(40, 61); g.lineTo(43, 49); g.lineTo(51, 46); g.lineTo(59, 49); g.lineTo(62, 61); g.moveTo(43, 49); g.lineTo(47, 61); g.moveTo(59, 49); g.lineTo(55, 61); g.stroke(); g.restore();
  g.restore();
});

icon("health", "Health", "🩺", "watcher health", (g, t) => {
  // the heart beats twice, and a pulse of light runs along the line, lighting
  // the trace behind it
  const beat = 1 + 0.08 * (bump(t, 0.36, 0.045) + 0.6 * bump(t, 0.47, 0.045));
  g.save(); g.translate(50, 50); g.scale(beat, beat); g.translate(-50, -50);
  strokeIcon(g, B, 0.8, 4, () => { g.beginPath(); g.arc(50, 50, 24, 0, TAU); });
  const pts = [[29, 52], [38, 52], [42, 44], [47, 62], [52, 36], [57, 56], [60, 52], [71, 52]];
  strokeIcon(g, B, 0.7, 3.2, () => { g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p))); });
  const u = win(t, 0.25, 0.75);
  if (u > 0 && u < 1) {
    const seg = [];
    let total = 0;
    for (let i = 1; i < pts.length; i++) { const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); seg.push(d); total += d; }
    let d = u * total, i = 0;
    while (i < seg.length - 1 && d > seg[i]) { d -= seg[i]; i++; }
    const k = d / seg[i];
    const hx = lerp(pts[i][0], pts[i + 1][0], k), hy = lerp(pts[i][1], pts[i + 1][1], k);
    // the trace it has drawn, lit, fading as the pulse leaves
    g.save(); g.globalAlpha = Math.sin(Math.PI * u);
    strokeIcon(g, B, 1.7, 4, () => { g.beginPath(); g.moveTo(...pts[0]); for (let q = 1; q <= i; q++) g.lineTo(...pts[q]); g.lineTo(hx, hy); });
    g.restore();
    sparkle(g, hx, hy, 7 * Math.sin(Math.PI * u), 1);
  }
  g.restore();
});

icon("backpack", "You hold", "🎒", "what you hold, your bags", (g, t) => {
  const hop = bump(t, 0.34, 0.07);
  g.save(); g.translate(0, -4 * hop);
  strokeIcon(g, B, 1, 4, () => { g.beginPath(); g.moveTo(43, 30); g.bezierCurveTo(43, 22, 57, 22, 57, 30); });
  fillIcon(g, B, 1 + hop, () => { g.beginPath(); g.moveTo(32, 74); g.lineTo(32, 42); g.bezierCurveTo(32, 32, 68, 32, 68, 42); g.lineTo(68, 74); g.closePath(); }, { y0: 32, y1: 74 });
  rr(g, 38, 54, 24, 14, 3); g.fillStyle = rgba(B.deep, 0.7); g.fill();
  g.fillStyle = "#EAFBF4"; g.fillRect(47, 52, 6, 4);
  g.restore();
});

icon("redflag", "Red flag", "🚩", "a red flag, a risk", (g, t) => {
  strokeIcon(g, R, 1, 4, () => { g.beginPath(); g.moveTo(34, 26); g.lineTo(34, 76); });
  fillIcon(g, R, 1.2, () => {
    g.beginPath(); g.moveTo(35, 28);
    for (let x = 35; x <= 70; x += 2.5) g.lineTo(x, 28 + 3 * Math.sin(TAU * (t - (x - 35) / 35)));
    for (let x = 70; x >= 35; x -= 2.5) g.lineTo(x, 50 + 3 * Math.sin(TAU * (t - (x - 35) / 35)));
    g.closePath();
  }, { y0: 25, y1: 53 });
}, R);

icon("id", "ID", "🆔", "your Telegram ID", (g, t) => {
  const pop = bump(t, 0.32, 0.07);
  strokeIcon(g, B, 1, 4, () => rr(g, 24, 32, 52, 36, 6));
  g.save(); g.translate(50, 50); g.scale(1 + 0.08 * pop, 1 + 0.08 * pop); g.translate(-50, -50);
  label(g, B, 1 + pop, "ID", 24, 50, 51, 40);
  g.restore();
});

icon("save", "Saved", "💾", "a backup written", (g, t) => {
  // the shutter slides, a tick appears
  const s = 5 * bump(t, 0.32, 0.07);
  fillIcon(g, B, 1, () => { g.beginPath(); g.moveTo(28, 26); g.lineTo(64, 26); g.lineTo(72, 34); g.lineTo(72, 74); g.lineTo(28, 74); g.closePath(); }, { y0: 26, y1: 74 });
  rr(g, 38 + s, 26, 22, 14, 1.6); g.fillStyle = "#07101A"; g.fill();
  g.fillStyle = "#EAFBF4"; g.fillRect(52 + s, 29, 4, 8);
  rr(g, 34, 50, 32, 20, 2); g.fillStyle = "#07101A"; g.fill();
  const tick = bump(t, 0.5, 0.08);
  g.save(); g.globalAlpha = 0.4 + 0.6 * tick;
  strokeIcon(g, B, 1 + tick, 3.6, () => { g.beginPath(); g.moveTo(43, 60); g.lineTo(48, 65); g.lineTo(58, 55); });
  g.restore();
});

icon("back", "Back", "⬅️", "back", (g, t) => {
  // the arrow leaves on the left and comes back in from the right
  const L = 78, o = -L * win(t, 0.52, 0.86);
  g.save(); K.tilePath(g); g.clip();
  for (const dx of [o, o + L]) {
    g.save(); g.translate(dx, 0);
    fillIcon(g, B, 1, () => { g.beginPath(); g.moveTo(76, 43); g.lineTo(50, 43); g.lineTo(50, 30); g.lineTo(24, 50); g.lineTo(50, 70); g.lineTo(50, 57); g.lineTo(76, 57); g.closePath(); }, { y0: 30, y1: 70 });
    g.restore();
  }
  g.restore();
});

icon("shuffle", "Another token", "🔀", "pick another token", (g, t) => {
  // the two paths cross, a light runs along each, and the arrows push on as
  // the lights arrive
  const p = 6 * bump(t, 0.72, 0.09);
  const curve = (flip) => { g.beginPath(); g.moveTo(26, flip ? 64 : 36); g.bezierCurveTo(44, flip ? 64 : 36, 50, flip ? 36 : 64, 70 + p, flip ? 36 : 64); };
  strokeIcon(g, B, 1, 4.6, () => curve(false));
  strokeIcon(g, B, 1, 4.6, () => curve(true));
  strokeIcon(g, B, 1 + p / 6, 4.6, () => { g.beginPath(); g.moveTo(63 + p, 29); g.lineTo(71 + p, 36); g.lineTo(63 + p, 43); g.moveTo(63 + p, 57); g.lineTo(71 + p, 64); g.lineTo(63 + p, 71); });
  const u = win(t, 0.3, 0.7);
  if (u > 0 && u < 1) {
    // a cubic, evaluated at u
    const B3 = (p0, p1, p2, p3) => (1 - u) ** 3 * p0 + 3 * (1 - u) ** 2 * u * p1 + 3 * (1 - u) * u * u * p2 + u ** 3 * p3;
    sparkle(g, B3(26, 44, 50, 70), B3(36, 36, 64, 64), 7 * Math.sin(Math.PI * u), 1);
    sparkle(g, B3(26, 44, 50, 70), B3(64, 64, 36, 36), 7 * Math.sin(Math.PI * u), 1);
  }
});

icon("tools", "Admin", "🛠️", "the admin panel, settings", (g, t) => {
  // the wrench gives a turn
  const turn = 0.35 * bump(t, 0.34, 0.08);
  g.save(); g.translate(50, 50); g.rotate(-Math.PI / 4 + turn); g.translate(-50, -50);
  strokeIcon(g, B, 1, 6, () => { g.beginPath(); g.moveTo(50, 40); g.lineTo(50, 74); });
  strokeIcon(g, B, 1, 4.6, () => { g.beginPath(); g.arc(50, 33, 9, Math.PI * 0.25, Math.PI * 0.75, true); });
  g.restore();
  g.save(); g.translate(50, 50); g.rotate(Math.PI / 4); g.translate(-50, -50);
  strokeIcon(g, B, 1, 4.2, () => { g.beginPath(); g.moveTo(50, 46); g.lineTo(50, 74); });
  fillIcon(g, B, 1, () => rr(g, 43, 26, 14, 18, 3), { y0: 26, y1: 44 });
  g.restore();
});

icon("cabinet", "Archive", "🗄️", "the store backup, an archive", (g, t) => {
  // a drawer slides out and back
  const out = 6 * bump(t, 0.36, 0.08);
  strokeIcon(g, B, 1, 4.2, () => rr(g, 30, 24, 40, 52, 5));
  [0, 1, 2].forEach((i) => {
    const dx = i === 1 ? out : 0;
    rr(g, 34 + dx, 29 + i * 15, 32, 12, 2); g.fillStyle = i === 1 && out > 0.5 ? rgba(B.a, 0.35) : "#07101A"; g.fill();
    g.lineWidth = 1.6; g.strokeStyle = rgba(B.a, 0.7); g.stroke();
    rr(g, 46 + dx, 33 + i * 15, 8, 3, 1.5); g.fillStyle = B.a; g.fill();
  });
});

// ── the status dots ─────────────────────────────────────────────────────────
// A lit sphere on the tile. ON sends a ring out once a loop, OFF dims and lights
// again, NEUTRAL is a hollow ring that breathes. Frame 0 is each at rest.
const statusDot = (id, labelText, emoji, use, pal, mode) => icon(id, labelText, emoji, use, (g, t) => {
  const cx = 50, cy = 50;
  const breathe = mode === "none" ? 1 + 0.07 * bump(t, 0.45, 0.14) : 1;
  const r = 19 * breathe;
  if (mode === "on") {
    // the ring goes out and fades; nothing of it is left at the loop's ends
    const u = win(t, 0.3, 0.74), a = (1 - u) * win(t, 0.3, 0.36);
    if (a > 0.004) { g.beginPath(); g.arc(cx, cy, r + 3 + 17 * u, 0, TAU); g.lineWidth = 3.2 * (1 - 0.6 * u); g.strokeStyle = rgba(pal.a, 0.85 * a); g.stroke(); }
  }
  if (mode === "none") {
    strokeIcon(g, pal, 0.8, 5, () => { g.beginPath(); g.arc(cx, cy, r, 0, TAU); });
    g.beginPath(); g.arc(cx, cy, r - 4.5, 0, TAU); g.fillStyle = rgba(pal.c, 0.16); g.fill();
    return;
  }
  const lit = mode === "off" ? 1 - 0.45 * bump(t, 0.46, 0.1) : 1 + 0.25 * bump(t, 0.3, 0.06);
  g.save();
  g.globalAlpha = Math.min(1, lit);
  glow(g, pal, 1.8 * lit, () => {
    g.beginPath(); g.arc(cx, cy, r, 0, TAU);
    g.fillStyle = radial(g, cx - 6, cy - 7, 2, r + 5, [[0, pal.top], [0.32, pal.a], [0.78, pal.b], [1, pal.c]]);
    g.fill();
  });
  g.restore();
  // the highlight of a glossy sphere
  g.beginPath(); g.ellipse(cx - 6, cy - 8, 6.5, 3.6, -0.55, 0, TAU); g.fillStyle = rgba("#FFFFFF", 0.5 * Math.min(1, lit)); g.fill();
});
statusDot("dot-on", "On", "🟢", "on · profit · healthy (a status dot, not a buy)", B, "on");
statusDot("dot-off", "Off", "🔴", "off · loss · down (a status dot, not a sell)", R, "off");
statusDot("dot-none", "Neutral", "⚪", "off · nothing · neutral (a status dot, not a chain)", PAL.silver, "none");

module.exports = { SET5 };
