// The sixth set ("ok tambahkan semuanya"): the last emoji the main bot prints
// in a message that the pack did not have, found by auditing all of bot/src,
// not only the templates.
//
//   📬 a broadcast delivered (the Mass DM receipt and report)
//   📭 a broadcast that reached nobody
//   📃 the token row of the buy bot's setup reply in a group
//
// What that audit found and this set does NOT draw: button labels (Telegram
// shows no custom emoji on a button), the ops-channel reports (the Bot API
// cannot send custom emoji to a channel), the admin bot's own screens, and
// internal fallback characters (tokenEmoji's letters, the old chain aliases).
//
// These are the MAIN bot's, so they go in the "Dexvra" set, which has room
// (emoji.js PACKS), appended after the fifth set like every set before it.

const K = require("./kit");
const { TAU, PAL, win, bump, lerp, rr, rgba, linear, glow, strokeIcon, fillIcon, sparkle } = K;

const B = PAL.brand, R = PAL.red;
const SET6 = [];
const icon = (id, labelText, emoji, use, draw, pal = B) => SET6.push({ id, group: "icon", label: labelText, emoji, use, pal, draw });

// a mailbox seen from the side: the post, the round-topped box, the door at the
// front, and the flag on its far side (up = there is mail)
function mailbox(g, p, t, { flag, door = 0 }) {
  strokeIcon(g, p, 0.8, 4.4, () => { g.beginPath(); g.moveTo(50, 62); g.lineTo(50, 80); });
  fillIcon(g, p, 1, () => {
    g.beginPath(); g.moveTo(26, 64); g.lineTo(26, 46); g.arc(38, 46, 12, Math.PI, Math.PI * 1.5); g.lineTo(62, 34);
    g.arc(62, 46, 12, Math.PI * 1.5, 0); g.lineTo(74, 64); g.closePath();
  }, { y0: 34, y1: 64 });
  // the open mouth behind the door
  g.beginPath(); g.ellipse(30, 50, 3.6, 10, 0, 0, TAU); g.fillStyle = rgba(p.deep, 0.95); g.fill();
  // the door swings out from its bottom hinge
  g.save(); g.translate(28, 62); g.rotate(-door * 1.25); g.translate(-28, -62);
  g.beginPath(); g.ellipse(28, 50, 4, 12, 0, 0, TAU); g.fillStyle = linear(g, 24, 38, 32, 62, [[0, p.top], [1, p.b]]); g.fill();
  g.restore();
  // the flag on the box's far side: a pole pivoting at its foot, raised by
  // `flag` (1 up … 0 down, lying along the box towards the door), with a
  // pennant at its top. Down never points away from the box: that end is the
  // edge of the tile.
  g.save(); g.translate(70, 54); g.rotate(-(Math.PI / 2) * (1 - flag)); g.translate(-70, -54);
  glow(g, p, 1.4, () => {
    g.beginPath(); g.moveTo(70, 54); g.lineTo(70, 26); g.lineWidth = 3.2; g.lineCap = "round"; g.strokeStyle = p.top; g.stroke();
    g.beginPath(); g.moveTo(70, 26); g.lineTo(83, 26); g.lineTo(83, 36); g.lineTo(70, 36); g.closePath();
    g.fillStyle = linear(g, 70, 26, 83, 36, [[0, "#FFFFFF"], [1, p.top]]); g.fill();
  });
  g.beginPath(); g.arc(70, 54, 2.6, 0, TAU); g.fillStyle = p.c; g.fill();
  g.restore();
}

icon("mailbox", "Delivered", "📬", "a broadcast delivered (the Mass DM receipt)", (g, t) => {
  // a letter drops into the box, and the flag gives a proud wave
  const u = win(t, 0.24, 0.5);
  const wave = 0.22 * Math.sin(TAU * 2 * win(t, 0.5, 0.78)) * (1 - win(t, 0.5, 0.78));
  mailbox(g, B, t, { flag: 1 - wave, door: 0.55 * bump(t, 0.42, 0.1) });
  if (u > 0 && u < 1) {
    const y = lerp(10, 44, u), a = u < 0.8 ? 1 : (1 - u) / 0.2;
    g.save(); g.globalAlpha = a;
    g.save(); g.translate(30, y); g.rotate(-0.25); g.translate(-30, -y);
    rr(g, 21, y - 6, 18, 12, 1.5); g.fillStyle = "#EAF6FF"; g.fill();
    g.beginPath(); g.moveTo(21, y - 6); g.lineTo(30, y + 1); g.lineTo(39, y - 6); g.lineWidth = 1.4; g.strokeStyle = rgba(B.c, 0.9); g.stroke();
    g.restore(); g.restore();
  }
  if (t > 0.48 && t < 0.62) sparkle(g, 33, 38, 5 * Math.sin(Math.PI * (t - 0.48) / 0.14), 1);
});

icon("mailbox-empty", "Delivered to nobody", "📭", "a broadcast that reached nobody", (g, t) => {
  // the flag is down; the door swings open on nothing, and shuts
  const door = win(t, 0.26, 0.4) * (1 - win(t, 0.58, 0.72));
  const droop = 0.14 * bump(t, 0.8, 0.06); // the flag twitches, and falls back
  mailbox(g, R, t, { flag: droop, door: 0.9 * door });
  // a little puff of dust out of the empty box while it is open
  if (door > 0.05) {
    for (let i = 0; i < 3; i++) {
      const k = win(t, 0.36 + 0.04 * i, 0.6 + 0.04 * i);
      if (k <= 0 || k >= 1) continue;
      g.beginPath(); g.arc(22 - 10 * k, 50 - 8 * k + i * 6, 2.2 + 2 * k, 0, TAU);
      g.fillStyle = rgba(R.a, 0.5 * (1 - k)); g.fill();
    }
  }
}, R);

icon("page", "Token", "📃", "the token row of the buy bot's setup reply (a page)", (g, t) => {
  // the lines are wiped and written again, one after another
  const curl = 9;
  fillIcon(g, B, 1, () => { g.beginPath(); g.moveTo(32, 22); g.lineTo(68, 22); g.lineTo(68, 78 - curl); g.lineTo(68 - curl, 78); g.lineTo(32, 78); g.closePath(); }, { y0: 22, y1: 78 });
  g.beginPath(); g.moveTo(68, 78 - curl); g.lineTo(68 - curl, 78 - curl); g.lineTo(68 - curl, 78); g.closePath(); g.fillStyle = rgba(B.deep, 0.75); g.fill();
  const out = win(t, 0.22, 0.3);
  const rows = [[24, 34], [24, 44], [16, 54], [20, 64]]; // [width, y]
  rows.forEach(([w, y], i) => {
    const back = win(t, 0.34 + 0.1 * i, 0.42 + 0.1 * i);
    const k = out < 1 ? 1 - out : back; // full at rest, wiped, then written again in turn
    if (k <= 0.01) return;
    rr(g, 38, y - 2, w * k, 4, 2);
    g.fillStyle = rgba(B.deep, 0.85); g.fill();
  });
  // the pen's light at the end of the line being written
  rows.forEach(([w, y], i) => {
    const a = 0.34 + 0.1 * i, b = 0.42 + 0.1 * i;
    if (t > a && t < b) sparkle(g, 38 + w * win(t, a, b), y, 4.5 * Math.sin(Math.PI * (t - a) / (b - a)), 1);
  });
});

module.exports = { SET6 };
