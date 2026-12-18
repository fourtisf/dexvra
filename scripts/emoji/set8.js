// The eighth set ("saya ingin semuanya anda tambahkan yang belum … semua
// ecosystem dexvra pake emoji dexvra premium"): every emoji the main bot and
// the admin bot still print in a MESSAGE that the pack had no emoji for, found
// by scanning bot/src for emoji in text (not on a button, not in a callback
// toast, not in an internal table). Where the pack already draws the meaning,
// the character is an ALIAS (emoji.js), not a drawing here.
//
// Not drawn, and why: a button label and a callback's toast carry no custom
// emoji at all (Telegram draws none there), and a bot's message to a CHANNEL
// (the ops report) is in neither half of Telegram's rule for custom emoji.
//
// These fill a THIRD Telegram set, "Dexvra Extra" (emoji.js PACKS): the
// "Dexvra" set has 185 of its 200, and a set already published keeps its
// numbers, so the new ones go where there is room rather than splitting.

const K = require("./kit");
const { TAU, PAL, win, bump, lerp, rr, rgba, linear, radial, strokeIcon, fillIcon, sparkle, label, tilePath } = K;

const B = PAL.brand, R = PAL.red, S = PAL.silver;
const SET8 = [];
const icon = (id, labelText, emoji, use, draw, pal = B) => SET8.push({ id, group: "icon", label: labelText, emoji, use, pal, draw });

// a rounded rectangle ADDED to the current path (kit.rr() begins a new one)
function rrAdd(g, x, y, w, h, r) {
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}
const dot = (g, x, y, r, c) => { g.beginPath(); g.arc(x, y, r, 0, TAU); g.fillStyle = c; g.fill(); };
// a burst on a window: rises and falls inside [a, b], 0 outside (so 0 at t = 0 and 1)
const pulse = (t, a, b) => (t > a && t < b ? Math.sin(Math.PI * (t - a) / (b - a)) : 0);

icon("palette", "Palette", "🎨", "an artwork / design screen (the banner artwork menus)", (g, t) => {
  // the brush dips into a paint and sweeps a stroke across, and the paints glow in turn
  fillIcon(g, B, 1, () => {
    g.beginPath(); g.moveTo(50, 22); g.bezierCurveTo(74, 22, 82, 40, 78, 54); g.bezierCurveTo(74, 66, 62, 62, 60, 70);
    g.bezierCurveTo(58, 80, 44, 80, 34, 74); g.bezierCurveTo(20, 66, 18, 46, 26, 34); g.bezierCurveTo(32, 26, 40, 22, 50, 22); g.closePath();
  }, { y0: 22, y1: 80 });
  dot(g, 42, 62, 5.5, rgba(B.deep, 0.9)); // the thumb hole
  const paints = [[38, 36, "#FFFFFF"], [52, 32, B.a], [64, 40, B.c], [66, 53, S.b]];
  paints.forEach(([x, y, c], i) => { const k = bump(t, 0.2 + 0.12 * i, 0.06); dot(g, x, y, 4.6 + 1.4 * k, c); if (k > 0.3) sparkle(g, x + 3, y - 3, 3 * k, k); });
  // the brush: from the corner, it sweeps over the board and back
  const sw = pulse(t, 0.3, 0.8);
  const ang = -0.9 + 0.7 * sw;
  g.save(); g.translate(30, 78); g.rotate(ang);
  strokeIcon(g, S, 0.8, 4, () => { g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -30); });
  fillIcon(g, B, 1, () => { rr(g, -3.5, -40, 7, 11, 3); }, { y0: -40, y1: -29 });
  g.restore();
});

icon("magnet", "Magnet", "🧲", "fill from market (the auto-trend panel)", (g, t) => {
  // it pulls: three sparks fly up into its jaws, and it gives a tug as they land
  const pullK = bump(t, 0.6, 0.12);
  g.save(); g.translate(0, -5 * pullK);
  strokeIcon(g, B, 1 + 0.6 * pullK, 11, () => { g.beginPath(); g.moveTo(34, 30); g.lineTo(34, 52); g.arc(50, 52, 16, Math.PI, 0, true); g.lineTo(66, 30); });
  for (const x of [34, 66]) { rr(g, x - 6.5, 22, 13, 9, 2); g.fillStyle = linear(g, 0, 22, 0, 31, [[0, "#FFFFFF"], [1, S.b]]); g.fill(); }
  if (pullK > 0.05) {
    g.save(); g.globalAlpha = 0.7 * pullK;
    strokeIcon(g, B, 1, 2, () => { g.beginPath(); g.arc(50, 40, 12, Math.PI * 0.15, Math.PI * 0.85); });
    g.restore();
  }
  g.restore();
  for (let i = 0; i < 3; i++) {
    const a = 0.2 + 0.1 * i, b = a + 0.32;
    const u = win(t, a, b);
    if (u <= 0 || u >= 1) continue;
    const x0 = [30, 50, 70][i];
    sparkle(g, lerp(x0, 50, u), lerp(78, 40, u), 5 * Math.sin(Math.PI * u), 1);
  }
});

icon("film", "Film", "🎞️", "a GIF or video (the banner clip menus)", (g, t) => {
  // the strip runs through, exactly one frame per loop
  const shift = 20 * t;
  g.save(); g.beginPath(); rrAdd(g, 18, 30, 64, 40, 6); g.clip();
  fillIcon(g, B, 1, () => rr(g, 18, 30, 64, 40, 6), { y0: 30, y1: 70 });
  for (let i = -1; i < 5; i++) {
    const x = 18 + i * 20 + shift;
    rr(g, x + 3, 39, 14, 22, 2.5); g.fillStyle = linear(g, 0, 39, 0, 61, [[0, "#0E4A38"], [1, B.deep]]); g.fill();
    for (const y of [33, 64]) for (const dx of [3, 9, 15]) { rr(g, x + dx, y, 3.4, 3, 1); g.fillStyle = rgba(B.deep, 0.9); g.fill(); }
  }
  g.restore();
  if (t > 0.42 && t < 0.58) sparkle(g, 62, 44, 5 * pulse(t, 0.42, 0.58), 1);
});

icon("abc", "Letters", "🔤", "text on the artwork (the banner editor)", (g, t) => {
  // A, B and C pop in turn
  const L = ["A", "B", "C"];
  L.forEach((ch, i) => {
    const k = bump(t, 0.3 + 0.12 * i, 0.06);
    g.save(); g.translate(30 + 20 * i, 52); g.scale(1 + 0.22 * k, 1 + 0.22 * k); g.translate(-(30 + 20 * i), -52);
    label(g, B, 1 + k, ch, 30, 30 + 20 * i, 52 - 4 * k);
    g.restore();
  });
  strokeIcon(g, B, 0.6, 3, () => { g.beginPath(); g.moveTo(22, 72); g.lineTo(78, 72); });
});

icon("minus", "Remove", "➖", "smaller / remove (the editors)", (g, t) => {
  // the bar squeezes in, and springs back
  const k = bump(t, 0.4, 0.08) - 0.5 * bump(t, 0.52, 0.06);
  const w = 46 * (1 - 0.32 * k);
  fillIcon(g, B, 1 + 0.5 * Math.abs(k), () => rr(g, 50 - w / 2, 44, w, 12, 6), { y0: 44, y1: 56 });
  if (k > 0.3) { sparkle(g, 50 - w / 2 - 5, 50, 4 * k, k); sparkle(g, 50 + w / 2 + 5, 50, 4 * k, k); }
});

icon("free", "FREE", "🆓", "the free listing feed (Auto Listing)", (g, t) => {
  // the badge pops, and stars go off at its corners
  const k = bump(t, 0.42, 0.08);
  g.save(); g.translate(50, 50); g.scale(1 + 0.12 * k, 1 + 0.12 * k); g.translate(-50, -50);
  strokeIcon(g, B, 1 + k, 4, () => rr(g, 16, 32, 68, 36, 9));
  label(g, B, 1 + k, "FREE", 25, 50, 50, 58);
  g.restore();
  for (const [x, y, c] of [[18, 28, 0.44], [82, 72, 0.5], [82, 28, 0.56]]) {
    const q = bump(t, c, 0.05); if (q > 0.05) sparkle(g, x, y, 5 * q, q);
  }
});

icon("box", "Package", "📦", "a package (Auto Listing's packages)", (g, t) => {
  // the flaps open, a spark comes out, and they close
  const open = win(t, 0.2, 0.34) * (1 - win(t, 0.62, 0.76));
  fillIcon(g, B, 1, () => { g.beginPath(); g.moveTo(24, 44); g.lineTo(76, 44); g.lineTo(76, 76); g.lineTo(24, 76); g.closePath(); }, { y0: 44, y1: 76 });
  rr(g, 46, 44, 8, 32, 1); g.fillStyle = rgba("#FFFFFF", 0.45); g.fill(); // the tape
  // the two flaps, hinged at the top edge
  for (const [hx, dir] of [[24, -1], [76, 1]]) {
    g.save(); g.translate(hx, 44); g.rotate(dir * open * 1.9);
    g.beginPath(); g.moveTo(0, 0); g.lineTo(-dir * 26, 0); g.lineTo(-dir * 22, -10 * (1 - open) - 2); g.lineTo(0, -10 * (1 - open) - 2); g.closePath();
    g.fillStyle = linear(g, 0, -12, 0, 0, [[0, B.top], [1, B.b]]); g.fill();
    g.restore();
  }
  const out = pulse(t, 0.32, 0.66);
  if (out > 0.01) sparkle(g, 50, 40 - 16 * out, 7 * out, 1);
});

icon("dish", "Signal", "📡", "live data (the gainers sources)", (g, t) => {
  // a dish on its mast, facing up and right; rings go out from the feed
  const rot = -0.62;
  // the mast and its foot
  strokeIcon(g, S, 0.85, 4, () => { g.beginPath(); g.moveTo(38, 56); g.lineTo(38, 72); });
  fillIcon(g, S, 0.85, () => { g.beginPath(); g.moveTo(28, 76); g.lineTo(48, 76); g.lineTo(44, 70); g.lineTo(32, 70); g.closePath(); }, { y0: 70, y1: 76 });
  // the back of the bowl
  fillIcon(g, B, 1, () => { g.beginPath(); g.ellipse(40, 46, 24, 13, rot, 0, Math.PI); g.closePath(); }, { y0: 30, y1: 62 });
  // the open face: a darker inside under a bright rim
  g.beginPath(); g.ellipse(40, 46, 24, 7.5, rot, 0, TAU); g.fillStyle = rgba(B.deep, 0.9); g.fill();
  strokeIcon(g, B, 1, 3, () => { g.beginPath(); g.ellipse(40, 46, 24, 7.5, rot, 0, TAU); });
  // the arm to the feed at the focus
  strokeIcon(g, S, 0.9, 2.6, () => { g.beginPath(); g.moveTo(40, 46); g.lineTo(56, 32); });
  dot(g, 57, 31, 3.4, B.top);
  for (const c of [0.3, 0.5]) {
    const u = win(t, c - 0.08, c + 0.2);
    if (u <= 0 || u >= 1) continue;
    g.save(); g.globalAlpha = Math.sin(Math.PI * u);
    strokeIcon(g, B, 1, 2.8, () => { g.beginPath(); g.arc(57, 31, 6 + 16 * u, -1.35, 0.15); });
    g.restore();
  }
});

icon("broom", "Clear", "🧹", "clear history (Auto Listing)", (g, t) => {
  // it sweeps, and dust puffs off the floor
  const sw = Math.sin(TAU * 2 * t) * win(t, 0.12, 0.2) * (1 - win(t, 0.78, 0.86));
  g.save(); g.translate(56, 22); g.rotate(0.45 + 0.28 * sw); g.translate(-56, -22);
  strokeIcon(g, S, 0.8, 4, () => { g.beginPath(); g.moveTo(56, 22); g.lineTo(56, 56); });
  fillIcon(g, B, 1, () => { g.beginPath(); g.moveTo(46, 56); g.lineTo(66, 56); g.lineTo(72, 76); g.lineTo(40, 76); g.closePath(); }, { y0: 56, y1: 76 });
  for (const x of [46, 52, 58, 64]) { g.beginPath(); g.moveTo(x, 62); g.lineTo(x + (x - 56) * 0.3, 75); g.lineWidth = 1.2; g.strokeStyle = rgba(B.deep, 0.6); g.stroke(); }
  g.restore();
  for (let i = 0; i < 3; i++) {
    const q = pulse(t, 0.3 + 0.12 * i, 0.5 + 0.12 * i);
    if (q > 0.02) dot(g, 26 + 10 * i - 6 * q, 76 - 8 * q, 2 + 2.5 * q, rgba(B.a, 0.45 * q));
  }
});

icon("ruler", "Measure", "📐", "the artwork's box size (the banner editor)", (g, t) => {
  // a set square: it tips up to measure, a light runs up its long edge, ticking the marks
  const tip = bump(t, 0.47, 0.2);
  g.save(); g.translate(26, 74); g.rotate(-0.22 * tip); g.translate(-26, -74);
  fillIcon(g, B, 1, () => { g.beginPath(); g.moveTo(26, 74); g.lineTo(26, 26); g.lineTo(74, 74); g.closePath(); }, { y0: 26, y1: 74 });
  g.beginPath(); g.moveTo(33, 67); g.lineTo(33, 45); g.lineTo(55, 67); g.closePath(); g.fillStyle = rgba(B.deep, 0.85); g.fill();
  const u = win(t, 0.25, 0.7);
  for (let i = 1; i < 7; i++) {
    const y = 74 - i * 6.8, lit = u > 0 && u < 1 && (74 - y) / 48 < u;
    g.beginPath(); g.moveTo(26, y); g.lineTo(i % 2 ? 30 : 32, y); g.lineWidth = lit ? 2 : 1.4; g.strokeStyle = lit ? "#FFFFFF" : rgba(B.deep, 0.8); g.stroke();
  }
  if (u > 0 && u < 1) sparkle(g, lerp(74, 26, u), lerp(74, 26, u), 8 * Math.sin(Math.PI * u), 1);
  g.restore();
});

icon("dice", "Random", "🎲", "a random pick (the gainers rotation)", (g, t) => {
  // it is thrown: one full turn and a bounce
  const u = win(t, 0.2, 0.7);
  const y = -14 * Math.sin(Math.PI * u);
  g.save(); g.translate(50, 52 + y); g.rotate(TAU * u); g.translate(-50, -52);
  fillIcon(g, B, 1, () => rr(g, 30, 32, 40, 40, 9), { y0: 32, y1: 72 });
  for (const [x, y2] of [[40, 42], [60, 42], [50, 52], [40, 62], [60, 62]]) dot(g, x, y2, 3.6, rgba(B.deep, 0.92));
  g.restore();
  if (t > 0.66 && t < 0.78) sparkle(g, 72, 34, 5 * pulse(t, 0.66, 0.78), 1);
});

icon("lights", "Limit", "🚦", "today's cap is reached (Auto Listing)", (g, t) => {
  // the stop light is on; the lights run through once and come back to it
  fillIcon(g, S, 0.8, () => rr(g, 36, 18, 28, 64, 10), { y0: 18, y1: 82 });
  const run = win(t, 0.25, 0.35) * (1 - win(t, 0.7, 0.8));
  const lit = [
    [32, R.b, 1 - run],                                       // stop: on at rest
    [50, "#FFFFFF", pulse(t, 0.3, 0.55)],                     // the middle
    [68, B.a, pulse(t, 0.45, 0.75)],                          // go
  ];
  for (const [y, c, k] of lit) {
    dot(g, 50, y, 7.5, rgba("#071017", 0.95));
    if (k > 0.02) { g.save(); g.globalAlpha = k; g.shadowColor = c; g.shadowBlur = 8; dot(g, 50, y, 6.6, c); g.restore(); }
  }
});

icon("mouse", "Mouse", "🖱️", "the layout editor (the banner editor)", (g, t) => {
  // a click: the left button dips, and a ring goes out
  const click = bump(t, 0.4, 0.04) + bump(t, 0.52, 0.04);
  strokeIcon(g, S, 0.6, 2.6, () => { g.beginPath(); g.moveTo(50, 30); g.bezierCurveTo(50, 20, 62, 18, 66, 12); });
  fillIcon(g, B, 1, () => rr(g, 34, 30, 32, 48, 16), { y0: 30, y1: 78 });
  g.beginPath(); g.moveTo(50, 30); g.lineTo(50, 50); g.moveTo(34, 50); g.lineTo(66, 50); g.lineWidth = 1.6; g.strokeStyle = rgba(B.deep, 0.75); g.stroke();
  // the left button pressed in
  if (click > 0.02) { g.save(); g.beginPath(); rrAdd(g, 34, 30, 32, 48, 16); g.clip(); rr(g, 34, 30, 16, 20, 0); g.fillStyle = rgba(B.deep, 0.35 * click); g.fill(); g.restore(); }
  rr(g, 48, 36, 4, 8, 2); g.fillStyle = B.top; g.fill(); // the wheel
  for (const c of [0.42, 0.54]) {
    const u = win(t, c, c + 0.14);
    if (u <= 0 || u >= 1) continue;
    g.save(); g.globalAlpha = Math.sin(Math.PI * u);
    strokeIcon(g, B, 1, 2.2, () => { g.beginPath(); g.arc(30, 34, 4 + 9 * u, 0, TAU); });
    g.restore();
  }
});

icon("fishing", "Pool", "🎣", "the live pool (the gainers preview)", (g, t) => {
  // a bite: the float dips, the rod bends, rings spread on the water
  const bite = bump(t, 0.4, 0.06) + 0.6 * bump(t, 0.52, 0.05);
  const tipx = 72, tipy = 22 + 4 * bite;
  strokeIcon(g, B, 1, 4, () => { g.beginPath(); g.moveTo(24, 76); g.quadraticCurveTo(52, 46 + 6 * bite, tipx, tipy); });
  const fy = 62 + 5 * bite;
  g.beginPath(); g.moveTo(tipx, tipy); g.lineTo(tipx, fy - 4); g.lineWidth = 1.2; g.strokeStyle = rgba("#FFFFFF", 0.7); g.stroke();
  strokeIcon(g, B, 0.5, 2, () => { g.beginPath(); g.ellipse(tipx, 68, 12, 3, 0, 0, TAU); });
  g.save(); g.beginPath(); g.rect(0, 0, 100, 68); g.clip();
  dot(g, tipx, fy, 4.2, "#FFFFFF"); dot(g, tipx, fy + 2, 4.2, R.b);
  g.restore();
  const u = win(t, 0.4, 0.62);
  if (u > 0 && u < 1) { g.save(); g.globalAlpha = Math.sin(Math.PI * u); strokeIcon(g, B, 1, 2, () => { g.beginPath(); g.ellipse(tipx, 68, 6 + 14 * u, 2 + 3 * u, 0, 0, TAU); }); g.restore(); }
});

icon("swords", "Duel", "⚔️", "a head-to-head layout (Top 2 Duel)", (g, t) => {
  // the blades clash: they swing in, spark, and part
  const clash = win(t, 0.3, 0.42) * (1 - win(t, 0.56, 0.7));
  for (const d of [-1, 1]) {
    g.save(); g.translate(50, 54); g.rotate(d * (0.78 - 0.18 * clash)); g.translate(-50, -54);
    fillIcon(g, S, 1, () => { g.beginPath(); g.moveTo(48, 24); g.lineTo(50, 18); g.lineTo(52, 24); g.lineTo(52, 66); g.lineTo(48, 66); g.closePath(); }, { y0: 18, y1: 66 });
    fillIcon(g, B, 1, () => { rrAdd(g, 41, 64, 18, 5, 2.5); rrAdd(g, 47.5, 68, 5, 12, 2.5); }, { y0: 64, y1: 80 });
    g.restore();
  }
  const s = pulse(t, 0.38, 0.54);
  if (s > 0.02) { sparkle(g, 50, 40, 8 * s, 1); sparkle(g, 42, 34, 3.5 * s, s); sparkle(g, 59, 35, 3.5 * s, s); }
});

icon("cards", "Cards", "🃏", "a card layout (Top 4 Cards)", (g, t) => {
  // the card turns over once, showing its Dexvra back, and lands face up
  const u = win(t, 0.2, 0.7);
  const sx = Math.cos(TAU * u);
  g.save(); g.translate(50, 50); g.scale(Math.max(0.04, Math.abs(sx)), 1); g.translate(-50, -50);
  if (sx >= 0) {
    fillIcon(g, S, 1, () => rr(g, 32, 22, 36, 56, 6), { y0: 22, y1: 78 });
    label(g, B, 1, "★", 26, 50, 50);
    g.font = "800 10px DxSora"; g.fillStyle = B.c; g.fillText("A", 36, 33);
  } else {
    fillIcon(g, B, 1, () => rr(g, 32, 22, 36, 56, 6), { y0: 22, y1: 78 });
    g.save(); g.beginPath(); g.moveTo(50, 36); g.lineTo(60, 50); g.lineTo(50, 64); g.lineTo(40, 50); g.closePath(); g.fillStyle = rgba(B.deep, 0.75); g.fill(); g.restore();
  }
  g.restore();
});

icon("puzzle", "Mosaic", "🧩", "a mosaic layout (Top 9 Mosaic)", (g, t) => {
  // a piece slides in, clicks into its neighbour, and slides out again
  const inK = win(t, 0.2, 0.42) * (1 - win(t, 0.7, 0.9));
  const piece = (x, y, knob, pal) => fillIcon(g, pal, 1, () => {
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + 22, y); g.lineTo(x + 22, y + 7);
    if (knob) g.arc(x + 22, y + 11, 4.5, -Math.PI / 2, Math.PI / 2); else g.arc(x + 22, y + 11, 4.5, -Math.PI / 2, Math.PI / 2, true);
    g.lineTo(x + 22, y + 22); g.lineTo(x, y + 22); g.closePath();
  }, { y0: y, y1: y + 22 });
  piece(24, 38, true, B);
  // the right piece: its notch (reversed knob) facing the left piece
  g.save(); g.translate(lerp(26, 0, inK), 0);
  fillIcon(g, S, 1, () => {
    const x = 46, y = 38;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + 22, y); g.lineTo(x + 22, y + 22); g.lineTo(x, y + 22); g.lineTo(x, y + 15);
    g.arc(x, y + 11, 4.5, Math.PI / 2, -Math.PI / 2, true); g.closePath();
  }, { y0: 38, y1: 60 });
  g.restore();
  const s = pulse(t, 0.4, 0.52);
  if (s > 0.02) sparkle(g, 47, 32, 6 * s, 1);
});

icon("ticket", "Ticket", "🎟️", "a ticket layout (Golden Ticket)", (g, t) => {
  // the ticket swings, and a light runs along its perforation
  const sw = 0.12 * Math.sin(TAU * t);
  g.save(); g.translate(50, 50); g.rotate(-0.18 + sw); g.translate(-50, -50);
  fillIcon(g, B, 1, () => {
    g.beginPath(); g.moveTo(22, 36); g.lineTo(78, 36); g.arc(78, 50, 5, -Math.PI / 2, Math.PI / 2, true); g.lineTo(78, 64);
    g.lineTo(22, 64); g.lineTo(22, 55); g.arc(22, 50, 5, Math.PI / 2, -Math.PI / 2, true); g.closePath();
  }, { y0: 36, y1: 64 });
  for (let y = 39; y < 62; y += 4.4) dot(g, 62, y, 1.1, rgba(B.deep, 0.85));
  label(g, B, 0.6, "★", 14, 40, 50);
  const u = win(t, 0.3, 0.6);
  if (u > 0 && u < 1) sparkle(g, 62, lerp(38, 62, u), 5 * Math.sin(Math.PI * u), 1);
  g.restore();
});

icon("capsule", "Capsule", "💊", "a capsule layout (Glass Capsules)", (g, t) => {
  // the capsule rolls one full turn
  g.save(); g.translate(50, 50); g.rotate(-0.7 + TAU * win(t, 0.25, 0.75)); g.translate(-50, -50);
  g.save(); g.beginPath(); rrAdd(g, 26, 40, 48, 20, 10); g.clip();
  g.fillStyle = linear(g, 0, 40, 0, 60, [[0, B.top], [0.5, B.a], [1, B.c]]); g.fillRect(26, 40, 24, 20);
  g.fillStyle = linear(g, 0, 40, 0, 60, [[0, "#FFFFFF"], [1, S.b]]); g.fillRect(50, 40, 24, 20);
  rr(g, 30, 43, 40, 4, 2); g.fillStyle = rgba("#FFFFFF", 0.45); g.fill();
  g.restore();
  g.restore();
  if (t > 0.72 && t < 0.86) sparkle(g, 72, 36, 5 * pulse(t, 0.72, 0.86), 1);
});

icon("planet", "Planet", "🪐", "an orbit layout (Orbit Seven)", (g, t) => {
  // a moon goes once round the ringed planet
  const a = TAU * t + 0.6;
  const mx = 50 + 30 * Math.cos(a), my = 50 + 10 * Math.sin(a);
  const behind = Math.sin(a) < 0;
  if (behind) dot(g, mx, my, 3.4, S.a);
  strokeIcon(g, S, 0.6, 3, () => { g.beginPath(); g.ellipse(50, 50, 30, 9, -0.2, Math.PI, TAU); });
  fillIcon(g, B, 1, () => { g.beginPath(); g.arc(50, 50, 16, 0, TAU); }, { y0: 34, y1: 66 });
  strokeIcon(g, S, 0.6, 3, () => { g.beginPath(); g.ellipse(50, 50, 30, 9, -0.2, 0, Math.PI); });
  if (!behind) dot(g, mx, my, 3.4, "#FFFFFF");
});

icon("mute", "Muted", "🔇", "no channel post / a locked group (silent)", (g, t) => {
  // the speaker tries to sound, and the cross cuts it off
  fillIcon(g, B, 1, () => { g.beginPath(); g.moveTo(24, 42); g.lineTo(34, 42); g.lineTo(48, 30); g.lineTo(48, 70); g.lineTo(34, 58); g.lineTo(24, 58); g.closePath(); }, { y0: 30, y1: 70 });
  const tryK = pulse(t, 0.25, 0.45);
  if (tryK > 0.02) { g.save(); g.globalAlpha = tryK; strokeIcon(g, B, 1, 2.6, () => { g.beginPath(); g.arc(50, 50, 12, -0.6, 0.6); }); g.restore(); }
  const cut = 1 + 0.25 * bump(t, 0.48, 0.05);
  g.save(); g.translate(66, 50); g.scale(cut, cut); g.translate(-66, -50);
  strokeIcon(g, R, 1, 4.6, () => { g.beginPath(); g.moveTo(58, 42); g.lineTo(74, 58); g.moveTo(74, 42); g.lineTo(58, 58); });
  g.restore();
});

icon("news", "News", "📰", "a cover-story layout (Cover Story)", (g, t) => {
  // the headline is set, and the columns fill in under it
  fillIcon(g, S, 0.8, () => rr(g, 22, 24, 56, 52, 5), { y0: 24, y1: 76 });
  const head = win(t, 0.22, 0.32) * (1 - win(t, 0.72, 0.8));
  rr(g, 28, 30, 44 * (0.35 + 0.65 * (1 - head * 0.8)), 7, 2); g.fillStyle = B.c; g.fill();
  rr(g, 28, 41, 18, 14, 2); g.fillStyle = linear(g, 28, 41, 46, 55, [[0, B.a], [1, B.c]]); g.fill();
  const rows = [[50, 43], [50, 48], [50, 53], [28, 60], [28, 65], [28, 70]];
  rows.forEach(([x, y], i) => {
    const k = 1 - head + head * win(t, 0.34 + 0.05 * i, 0.4 + 0.05 * i);
    rr(g, x, y - 1.2, (x === 50 ? 22 : 44) * k, 2.4, 1.2); g.fillStyle = rgba(S.deep, 0.75); g.fill();
  });
});

module.exports = { SET8 };
