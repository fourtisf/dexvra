// The Dexvra premium emoji pack: every emoji, what it is for, and how it moves.
//
// Each entry draws its GLYPH only; the renderer puts the tile behind it and the
// gloss, rim and shine in front (kit.js), so every emoji in the pack is the same
// glass tile and no two can drift apart. `draw(g, t, A)` gets the context (a
// 100-unit space), the loop position t in [0, 1), and the loaded assets.
//
// Three groups, in the order they are uploaded:
//   rank   — 1 to 20, for the trending board's positions (the board uses ten
//            today; twenty leaves room, and 10 is the one the board has never
//            had a premium emoji for)
//   icon   — what the bots say most often: buy, sell, liquidity, market cap,
//            a contract, a warning, the chains' socials…
//   chain  — every chain's own mark (public/chains/<chain>.svg, the marks the
//            site draws), on the same tile
//
// `emoji` is the character each one is uploaded under. Telegram shows it to
// anybody who cannot see the custom emoji, and @Stickers asks for it with every
// file.

const K = require("./kit");
const { TAU, PAL, win, bump, wave, lerp, rr, rgba, linear, glow, strokeIcon, fillIcon, label, sparkle, twinkle } = K;

const B = PAL.brand, R = PAL.red;

// ── ranks ───────────────────────────────────────────────────────────────────

const KEYCAP = ["1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣", "6️⃣", "7️⃣", "8️⃣", "9️⃣", "🔟"];

function rank(n) {
  return {
    id: `n${n}`, group: "rank", label: String(n), emoji: KEYCAP[n - 1] || "🔢", pal: B,
    use: n <= 10 ? `trending board position ${n}` : `rank ${n}`,
    draw(g, t) {
      // a pop as the shine crosses, and the top three keep two sparkles
      const pop = bump(t, 0.32, 0.07);
      g.save();
      g.translate(50, 51);
      g.scale(1 + 0.07 * pop, 1 + 0.07 * pop);
      g.translate(-50, -51);
      label(g, B, 1 + pop, String(n), 62, 50, 51, 66);
      g.restore();
      if (n <= 3) {
        twinkle(g, 76, 25, 6.5, t, 0.55, 0.08);
        twinkle(g, 25, 74, 4.5, t, 0.75, 0.07);
      }
    },
  };
}

// ── icons ───────────────────────────────────────────────────────────────────

const ICONS = [];
const icon = (id, labelText, emoji, use, draw, pal = B) => ICONS.push({ id, group: "icon", label: labelText, emoji, use, pal, draw });

// The brand gem (Logo.tsx's path, 48-unit space mapped onto the tile).
const GEM = (x, y) => [50 + (x - 24) * 1.62, 51 + (y - 24.5) * 1.62];
function gemPath(g) {
  const pts = [[15, 12], [33, 12], [39, 19], [24, 37], [9, 19]].map(([x, y]) => GEM(x, y));
  g.beginPath();
  g.moveTo(...pts[0]);
  for (const p of pts.slice(1)) g.lineTo(...p);
  g.closePath();
}
function gemFacets(g, a = 0.5) {
  g.save();
  g.strokeStyle = `rgba(10,14,22,${a})`;
  g.lineWidth = 1.6;
  g.lineJoin = "round";
  const seg = (a1, b1) => { g.beginPath(); g.moveTo(...GEM(...a1)); g.lineTo(...GEM(...b1)); g.stroke(); };
  seg([9, 19], [39, 19]); seg([15, 12], [20, 19]); seg([33, 12], [28, 19]);
  seg([20, 19], [24, 37]); seg([28, 19], [24, 37]);
  g.restore();
}

icon("dexvra", "Dexvra", "💎", "the Dexvra mark", (g, t) => {
  const k = 1 + 0.6 * bump(t, 0.32, 0.08);
  glow(g, B, k, () => { gemPath(g); g.fillStyle = linear(g, 28, 30, 72, 72, [[0, B.a], [0.55, B.b], [1, B.c]]); g.fill(); });
  gemFacets(g);
  // the highlight facet, catching the light as the shine crosses
  const h = 0.16 + 0.45 * bump(t, 0.3, 0.06);
  g.beginPath();
  for (const [i, p] of [[15.6, 12.5], [22, 12.5], [19, 18.5], [10.5, 18.5]].entries()) (i ? g.lineTo : g.moveTo).call(g, ...GEM(...p));
  g.closePath();
  g.fillStyle = `rgba(255,255,255,${h})`;
  g.fill();
  twinkle(g, ...GEM(37, 13), 6, t, 0.5);
  twinkle(g, ...GEM(11, 26), 4.5, t, 0.66);
  twinkle(g, ...GEM(27, 33), 3.5, t, 0.8);
});

icon("diamond", "Diamond", "💠", "Diamond tier, a gem", (g, t) => {
  // the facets shift a little either way, as if the stone turned in the light
  const s = 3 * wave(t, 1);
  const k = 1 + 0.5 * bump(t, 0.32, 0.08);
  const body = () => { g.beginPath(); g.moveTo(29, 41); g.lineTo(38, 29); g.lineTo(62, 29); g.lineTo(71, 41); g.lineTo(50, 73); g.closePath(); };
  glow(g, B, k, () => { body(); g.fillStyle = linear(g, 30, 29, 70, 73, [[0, rgba(B.a, 0.45)], [1, rgba(B.c, 0.25)]]); g.fill(); });
  strokeIcon(g, B, k, 4.6, body);
  strokeIcon(g, B, 0.6, 3, () => {
    g.beginPath();
    g.moveTo(29, 41); g.lineTo(71, 41);
    g.moveTo(44 + s, 29); g.lineTo(50 + s * 0.5, 41); g.lineTo(56 + s, 29);
    g.moveTo(50 + s * 0.5, 41); g.lineTo(50, 73);
    g.moveTo(38, 29); g.lineTo(42 + s * 0.6, 41); g.lineTo(50, 73);
    g.moveTo(62, 29); g.lineTo(58 + s * 0.6, 41); g.lineTo(50, 73);
  });
  twinkle(g, 66, 27, 6.5, t, 0.52);
  twinkle(g, 33, 48, 4.5, t, 0.7);
});

// A flame from bezier curves; f is the flicker (periodic offsets).
function flamePath(g, cx, base, w, h, f) {
  const tipX = cx + f.tip, tipY = base - h + f.lift;
  g.beginPath();
  g.moveTo(cx, base);
  g.bezierCurveTo(cx - w * 0.62, base, cx - w * 0.72 + f.l, base - h * 0.4, cx - w * 0.38 + f.l, base - h * 0.62);
  g.bezierCurveTo(cx - w * 0.26, base - h * 0.72, cx - w * 0.2, base - h * 0.62, cx - w * 0.14, base - h * 0.52);
  g.bezierCurveTo(cx - w * 0.12, base - h * 0.72, cx - w * 0.02, base - h * 0.86, tipX, tipY);
  g.bezierCurveTo(cx + w * 0.36 + f.r, base - h * 0.78, cx + w * 0.72 + f.r, base - h * 0.42, cx + w * 0.56, base - h * 0.16);
  g.bezierCurveTo(cx + w * 0.46, base - h * 0.02, cx + w * 0.24, base, cx, base);
  g.closePath();
}
icon("fire", "Fire", "🔥", "hot, trending", (g, t) => {
  const f = { tip: 3 * wave(t, 3), lift: 3 * wave(t, 2, 0.25), l: 2.5 * wave(t, 3, 0.4), r: 2.5 * wave(t, 2, 0.7) };
  const f2 = { tip: 2 * wave(t, 4, 0.2), lift: 2 * wave(t, 3), l: 1.5 * wave(t, 2), r: 1.5 * wave(t, 4, 0.3) };
  // embers rising: each takes the whole loop to rise, so they wrap
  for (let i = 0; i < 4; i++) {
    const u = (t + i / 4) % 1;
    const x = 50 + (i % 2 ? 1 : -1) * (8 + 6 * i) * 0.6 + 3 * wave(u, 1, i * 0.3);
    const y = lerp(64, 22, u);
    const a = Math.sin(Math.PI * u) * 0.9;
    g.save(); g.globalAlpha = a; g.fillStyle = B.top; g.shadowColor = B.glow; g.shadowBlur = 4;
    g.beginPath(); g.arc(x, y, 1.4, 0, TAU); g.fill(); g.restore();
  }
  const k = 1.1 + 0.25 * (0.5 + 0.5 * wave(t, 4));
  glow(g, B, k, () => { flamePath(g, 50, 75, 44, 52, f); g.fillStyle = K.face(g, B, 24, 76); g.fill(); });
  flamePath(g, 51, 75, 22, 26, f2);
  g.fillStyle = linear(g, 0, 50, 0, 76, [[0, "rgba(255,255,255,0.85)"], [1, rgba(B.top, 0.6)]]);
  g.fill();
});

icon("bolt", "Bolt", "⚡", "fast, Xpress", (g, t) => {
  const flash = bump(t, 0.3, 0.035) + 0.6 * bump(t, 0.38, 0.03);
  const shake = 1.2 * flash * wave(t, 18);
  g.save();
  g.translate(shake, 0);
  const body = () => { g.beginPath(); g.moveTo(57, 22); g.lineTo(33, 55); g.lineTo(48, 55); g.lineTo(43, 78); g.lineTo(67, 44); g.lineTo(52, 44); g.closePath(); };
  fillIcon(g, B, 1 + 2 * flash, body);
  if (flash > 0.02) { body(); g.fillStyle = `rgba(255,255,255,${0.7 * Math.min(1, flash)})`; g.fill(); }
  g.restore();
  // little arcs of electricity either side at the flash
  if (flash > 0.05) {
    g.save(); g.globalAlpha = Math.min(1, flash); g.strokeStyle = "#FFFFFF"; g.lineWidth = 1.6; g.shadowColor = B.glow; g.shadowBlur = 5; g.lineCap = "round";
    g.beginPath(); g.moveTo(26, 36); g.lineTo(31, 40); g.lineTo(28, 44); g.lineTo(33, 48); g.stroke();
    g.beginPath(); g.moveTo(74, 52); g.lineTo(69, 56); g.lineTo(72, 60); g.lineTo(67, 64); g.stroke();
    g.restore();
  }
});

icon("rocket", "Rocket", "🚀", "to the moon, launch", (g, t) => {
  const bob = 2.2 * wave(t, 2);
  g.save();
  g.translate(50, 50);
  g.rotate(Math.PI / 4);
  // speed lines streaming back
  for (let i = 0; i < 3; i++) {
    const u = (t * 2 + i / 3) % 1;
    const x = (i - 1) * 7;
    const y = lerp(16, 40, u);
    g.save(); g.globalAlpha = Math.sin(Math.PI * u) * 0.8; g.strokeStyle = B.top; g.lineWidth = 1.6; g.lineCap = "round";
    g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 8); g.stroke(); g.restore();
  }
  g.translate(0, bob);
  // the flame
  const fl = 1 + 0.25 * wave(t, 6) + 0.1 * wave(t, 4, 0.3);
  glow(g, B, 1.4, () => {
    g.beginPath(); g.moveTo(-6, 9); g.quadraticCurveTo(0, 9 + 18 * fl, 6, 9); g.closePath();
    g.fillStyle = linear(g, 0, 9, 0, 9 + 18 * fl, [[0, "#FFFFFF"], [0.4, B.a], [1, rgba(B.b, 0)]]);
    g.fill();
  });
  // fins
  const fins = () => { g.beginPath(); g.moveTo(-9, 0); g.lineTo(-16, 12); g.lineTo(-8, 10); g.closePath(); g.moveTo(9, 0); g.lineTo(16, 12); g.lineTo(8, 10); g.closePath(); };
  fillIcon(g, B, 1, fins, { y0: -2, y1: 14 });
  // the body
  const body = () => { g.beginPath(); g.moveTo(0, -27); g.bezierCurveTo(11, -18, 12, -4, 9, 10); g.lineTo(-9, 10); g.bezierCurveTo(-12, -4, -11, -18, 0, -27); g.closePath(); };
  fillIcon(g, B, 1, body, { y0: -27, y1: 10 });
  // the window
  g.beginPath(); g.arc(0, -8, 5, 0, TAU); g.fillStyle = "#07101A"; g.fill();
  g.lineWidth = 1.6; g.strokeStyle = "rgba(255,255,255,0.7)"; g.stroke();
  g.beginPath(); g.arc(-1.6, -9.6, 1.6, 0, TAU); g.fillStyle = "rgba(255,255,255,0.7)"; g.fill();
  g.restore();
});

icon("new", "New", "🆕", "a new listing", (g, t) => {
  // the letters hop in turn
  const letters = ["N", "E", "W"];
  g.font = "800 27px DxSora";
  const widths = letters.map((c) => g.measureText(c).width);
  const total = widths.reduce((a, b) => a + b, 0) + 2 * 1.5;
  let x = 50 - total / 2;
  letters.forEach((c, i) => {
    const hop = bump(t, 0.36 + i * 0.07, 0.05);
    const cx = x + widths[i] / 2;
    g.save();
    g.translate(0, -5 * hop);
    label(g, B, 1 + hop, c, 27, cx, 50, null);
    g.restore();
    x += widths[i] + 1.5;
  });
  twinkle(g, 77, 31, 5.5, t, 0.62);
  twinkle(g, 24, 68, 4, t, 0.78);
});

// A chunky arrow pointing up, centred on x, tip at y0, tail at y1.
function arrowUp(g, x, y0, y1, w = 34, sw = 13) {
  const head = (y1 - y0) * 0.5;
  g.beginPath();
  g.moveTo(x, y0);
  g.lineTo(x + w / 2, y0 + head);
  g.lineTo(x + sw / 2, y0 + head);
  g.lineTo(x + sw / 2, y1);
  g.lineTo(x - sw / 2, y1);
  g.lineTo(x - sw / 2, y0 + head);
  g.lineTo(x - w / 2, y0 + head);
  g.closePath();
}
function arrowDown(g, x, y0, y1, w, sw) {
  g.save(); g.translate(0, y0 + y1); g.scale(1, -1); arrowUp(g, x, y0, y1, w, sw); g.restore();
}

function tradeIcon(id, name, emoji, use, up) {
  const p = up ? B : R;
  icon(id, name, emoji, use, (g, t) => {
    const nudge = (bump(t, 0.3, 0.05) + 0.7 * bump(t, 0.46, 0.05)) * (up ? -4 : 4);
    g.save();
    g.translate(0, nudge);
    const a = () => { g.save(); g.translate(0, 0); (up ? arrowUp : arrowDown)(g, 50, 21, 56, 36, 13); g.restore(); };
    fillIcon(g, p, 1 + Math.abs(nudge) / 4, a, { y0: 21, y1: 56 });
    g.restore();
    label(g, p, 0.8, up ? "BUY" : "SELL", 16, 50, 70, 50);
  }, p);
}
tradeIcon("buy", "Buy", "🟢", "a buy", true);
tradeIcon("sell", "Sell", "🔴", "a sell", false);

// An arrow that leaves through the top and comes back in from the bottom, once
// a loop, inside the tile.
function loopArrow(id, name, emoji, use, up) {
  const p = up ? B : R;
  icon(id, name, emoji, use, (g, t) => {
    // far enough that the copy waiting below (or above) is wholly outside the tile
    const L = 78;
    const o = L * win(t, 0.52, 0.86) * (up ? -1 : 1);
    g.save();
    K.tilePath(g);
    g.clip();
    for (const dy of [o, o - L * (up ? -1 : 1)]) {
      g.save();
      g.translate(0, dy);
      fillIcon(g, p, 1, () => (up ? arrowUp : arrowDown)(g, 50, 23, 77, 44, 16), { y0: 23, y1: 77 });
      g.restore();
    }
    g.restore();
  }, p);
}
loopArrow("up", "Up", "⬆️", "up, a pump", true);
loopArrow("down", "Down", "⬇️", "down, a dump", false);

function trendIcon(id, name, emoji, use, up) {
  const p = up ? B : R;
  const pts = up ? [[26, 66], [41, 51], [51, 59], [71, 37]] : [[26, 36], [41, 51], [51, 43], [71, 65]];
  icon(id, name, emoji, use, (g, t) => {
    const end = pts[3];
    const nudge = 2.5 * bump(t, 0.72, 0.06);
    strokeIcon(g, p, 1, 6, () => { g.beginPath(); g.moveTo(...pts[0]); for (const q of pts.slice(1)) g.lineTo(...q); });
    // the arrowhead
    g.save();
    g.translate(end[0] + nudge, end[1] + (up ? -nudge : nudge));
    strokeIcon(g, p, 1, 6, () => {
      g.beginPath();
      if (up) { g.moveTo(-12, 0); g.lineTo(0, 0); g.lineTo(0, 12); } else { g.moveTo(-12, 0); g.lineTo(0, 0); g.lineTo(0, -12); }
    });
    g.restore();
    // a light running along the line
    const u = win(t, 0.38, 0.7);
    if (u > 0 && u < 1) {
      const seg = [];
      let total = 0;
      for (let i = 1; i < pts.length; i++) { const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); seg.push(d); total += d; }
      let s = u * total, i = 0;
      while (i < seg.length - 1 && s > seg[i]) { s -= seg[i]; i++; }
      const k = s / seg[i];
      const x = lerp(pts[i][0], pts[i + 1][0], k), y = lerp(pts[i][1], pts[i + 1][1], k);
      sparkle(g, x, y, 6 * Math.sin(Math.PI * u), 1);
    }
  }, p);
}
trendIcon("trend", "Trending up", "📈", "price up", true);
trendIcon("trenddown", "Trending down", "📉", "price down", false);

function candlesIcon(id, name, emoji, use, up) {
  const p = up ? B : R;
  // three candles, stepping up (or down)
  const C = up ? [[33, 58, 12], [50, 50, 18], [67, 40, 24]] : [[33, 40, 24], [50, 50, 18], [67, 58, 12]];
  icon(id, name, emoji, use, (g, t) => {
    C.forEach(([x, cy, h], i) => {
      const grow = 1 + 0.22 * bump(t, 0.32 + i * 0.1, 0.06);
      const hh = h * grow;
      strokeIcon(g, p, 0.7, 2.4, () => { g.beginPath(); g.moveTo(x, cy - hh / 2 - 6); g.lineTo(x, cy + hh / 2 + 6); });
      fillIcon(g, p, 1, () => rr(g, x - 5.5, cy - hh / 2, 11, hh, 2.5), { y0: cy - hh / 2, y1: cy + hh / 2 });
    });
  }, p);
}
candlesIcon("candles", "Candles up", "🕯️", "green candles", true);
candlesIcon("candlesdn", "Candles down", "🕯️", "red candles", false);

// The drop: liquidity.
function dropPath(g, s = 1, sx = 1) {
  g.save();
  g.translate(50, 50);
  g.scale(sx, s);
  g.translate(-50, -50);
  g.beginPath();
  g.moveTo(50, 21);
  g.bezierCurveTo(50, 21, 31, 43, 31, 56);
  g.bezierCurveTo(31, 67, 39.5, 75, 50, 75);
  g.bezierCurveTo(60.5, 75, 69, 67, 69, 56);
  g.bezierCurveTo(69, 43, 50, 21, 50, 21);
  g.closePath();
  g.restore();
}
icon("drop", "Liquidity", "💧", "liquidity", (g, t) => {
  const w = bump(t, 0.3, 0.07);
  const sy = 1 - 0.06 * w + 0.03 * bump(t, 0.42, 0.06), sx = 1 + 0.06 * w;
  fillIcon(g, B, 1 + w, () => dropPath(g, sy, sx));
  // bubbles rising inside the drop
  g.save();
  dropPath(g, sy, sx);
  g.clip();
  for (let i = 0; i < 3; i++) {
    const u = (t + i / 3) % 1;
    const x = 44 + i * 6 + 1.5 * wave(u, 1);
    const y = lerp(72, 40, u);
    g.globalAlpha = Math.sin(Math.PI * u) * 0.75;
    g.strokeStyle = "#FFFFFF"; g.lineWidth = 1.1;
    g.beginPath(); g.arc(x, y, 1.6 + i * 0.4, 0, TAU); g.stroke();
  }
  g.restore();
  // the highlight down its left side
  g.save();
  g.globalAlpha = 0.75;
  g.strokeStyle = "#FFFFFF"; g.lineWidth = 2.4; g.lineCap = "round";
  g.beginPath(); g.moveTo(39, 58); g.quadraticCurveTo(39, 65, 44, 68); g.stroke();
  g.restore();
});

icon("mcap", "Market cap", "🏦", "market cap", (g, t) => {
  // the columns rise in turn, lighting as they go, and lift the roof with them
  const r = [0, 1, 2, 3].map((i) => bump(t, 0.3 + i * 0.07, 0.05));
  const roof = -3 * Math.max(...r);
  strokeIcon(g, B, 1, 4.6, () => { g.beginPath(); g.moveTo(26, 39 + roof); g.lineTo(50, 25 + roof); g.lineTo(74, 39 + roof); g.closePath(); });
  strokeIcon(g, B, 1, 4.6, () => { g.beginPath(); g.moveTo(25, 72); g.lineTo(75, 72); });
  [33, 44.5, 55.5, 67].forEach((x, i) => {
    strokeIcon(g, B, 0.7 + 1.4 * r[i], 4.6, () => { g.beginPath(); g.moveTo(x, 45 - 6 * r[i]); g.lineTo(x, 65); });
  });
});

icon("volume", "Volume", "📊", "24h volume", (g, t) => {
  const base = [0.45, 0.8, 0.6, 1.0];
  base.forEach((h0, i) => {
    const h = 44 * Math.max(0.2, Math.min(1.05, h0 + 0.16 * wave(t, 2, i * 0.27)));
    const x = 28 + i * 12.5;
    fillIcon(g, B, 1, () => rr(g, x, 74 - h, 9, h, 2.5), { y0: 30, y1: 74 });
  });
});

// A coin turned on its vertical axis by angle a (radians): width |cos a|.
function coinSpin(g, a, drawFace, p = B) {
  const sx = Math.cos(a);
  const w = Math.max(0.06, Math.abs(sx));
  g.save();
  g.translate(50, 50);
  // the rim, seen edge-on as the coin turns
  g.save();
  g.scale(w, 1);
  glow(g, p, 1.1, () => {
    g.beginPath(); g.arc(0, 0, 25, 0, TAU);
    g.fillStyle = linear(g, -25, -25, 25, 25, [[0, p.a], [0.55, p.b], [1, p.c]]);
    g.fill();
  });
  g.beginPath(); g.arc(0, 0, 20.5, 0, TAU);
  g.fillStyle = sx >= 0 ? "#0A0E16" : "#0E1622";
  g.fill();
  g.lineWidth = 1.2; g.strokeStyle = rgba(p.a, 0.5); g.stroke();
  drawFace(g);
  g.restore();
  g.restore();
}
icon("dollar", "Price", "💵", "price", (g, t) => {
  const a = TAU * win(t, 0.5, 0.9);
  coinSpin(g, a, () => label(g, B, 0.9, "$", 30, 0, 1, null));
});

icon("coin", "Dexvra token", "🪙", "the Dexvra token", (g, t) => {
  const a = TAU * t; // one full, even turn a loop
  coinSpin(g, a, (gg) => {
    gg.save();
    gg.scale(0.62, 0.62);
    gg.translate(-50, -51);
    glow(gg, B, 1, () => { gemPath(gg); gg.fillStyle = linear(gg, 28, 30, 72, 72, [[0, B.a], [0.55, B.b], [1, B.c]]); gg.fill(); });
    gemFacets(gg, 0.45);
    gg.restore();
  });
});

icon("wallet", "Wallet", "👛", "wallet, balance", (g, t) => {
  // a coin drops into the wallet once a loop
  const u = win(t, 0.25, 0.5);
  if (u > 0 && u < 1) {
    const y = lerp(16, 46, u);
    g.save();
    g.globalAlpha = 1 - Math.pow(u, 6);
    glow(g, B, 1, () => { g.beginPath(); g.arc(57, y, 6, 0, TAU); g.fillStyle = K.face(g, B, y - 6, y + 6); g.fill(); });
    g.restore();
  }
  strokeIcon(g, B, 1, 4.6, () => { rr(g, 25, 36, 50, 36, 7); });
  strokeIcon(g, B, 1, 4.6, () => { g.beginPath(); g.moveTo(29, 36); g.lineTo(58, 26); g.lineTo(62, 36); });
  const pulse = 1 + 1.5 * bump(t, 0.52, 0.04);
  strokeIcon(g, B, pulse, 4.2, () => { rr(g, 55, 48, 20, 12, 4); });
  glow(g, B, pulse, () => { g.beginPath(); g.arc(63, 54, 2.4, 0, TAU); g.fillStyle = "#FFFFFF"; g.fill(); });
});

icon("contract", "Contract", "📄", "contract address", (g, t) => {
  strokeIcon(g, B, 1, 4.6, () => {
    g.beginPath(); g.moveTo(31, 25); g.lineTo(56, 25); g.lineTo(69, 38); g.lineTo(69, 75); g.lineTo(31, 75); g.closePath();
    g.moveTo(55, 25); g.lineTo(55, 39); g.lineTo(69, 39);
  });
  // the lines are wiped and typed out again, one after another, with a cursor
  const lines = [[38, 50, 62], [38, 58, 62], [38, 66, 54]];
  const wipe = win(t, 0.36, 0.46);
  lines.forEach(([x0, y, x1], i) => {
    const typed = win(t, 0.5 + i * 0.12, 0.62 + i * 0.12);
    const len = (x1 - x0) * (wipe < 1 ? 1 - wipe : typed);
    if (len > 0.3) strokeIcon(g, B, 0.8, 3.6, () => { g.beginPath(); g.moveTo(x0, y); g.lineTo(x0 + len, y); });
    if (wipe >= 1 && typed > 0 && typed < 1) glow(g, B, 1.5, () => { g.fillStyle = "#FFFFFF"; g.fillRect(x0 + len + 1.2, y - 3.4, 2, 6.8); });
  });
});

icon("copy", "Copy", "📋", "tap to copy", (g, t) => {
  const s = 3.2 * bump(t, 0.34, 0.07);
  strokeIcon(g, B, 0.8, 4.4, () => rr(g, 24 - s * 0.3, 24 - s * 0.3, 32, 36, 6));
  // the front sheet slides out and back, then a tick
  g.save();
  g.translate(s, s);
  g.beginPath(); rr(g, 42, 40, 32, 36, 6); g.fillStyle = "#0B111A"; g.fill();
  strokeIcon(g, B, 1, 4.4, () => rr(g, 42, 40, 32, 36, 6));
  g.restore();
  const tick = bump(t, 0.52, 0.06);
  if (tick > 0.02) {
    g.save(); g.globalAlpha = Math.min(1, tick * 1.4);
    strokeIcon(g, B, 1.5, 4, () => { g.beginPath(); g.moveTo(50, 58); g.lineTo(56, 64); g.lineTo(67, 52); });
    g.restore();
  }
});

icon("link", "Link", "🔗", "a link", (g, t) => {
  const s = 3.5 * bump(t, 0.34, 0.06);
  g.save();
  g.translate(50, 50);
  g.rotate(-Math.PI / 4);
  strokeIcon(g, B, 1, 5, () => rr(g, -24 - s, -7.5, 26, 15, 7.5));
  strokeIcon(g, B, 1, 5, () => rr(g, -2 + s, -7.5, 26, 15, 7.5));
  g.restore();
  if (s > 0.2) sparkle(g, 50, 50, 5 * s / 3.5, s / 3.5);
});

icon("search", "Search", "🔍", "search, scan", (g, t) => {
  const x = 4 * Math.cos(TAU * t) - 4, y = 4 * Math.sin(TAU * t);
  g.save();
  g.translate(x + 4, y);
  strokeIcon(g, B, 1, 5.2, () => { g.beginPath(); g.arc(45, 45, 14, 0, TAU); });
  strokeIcon(g, B, 1, 7, () => { g.beginPath(); g.moveTo(55.5, 55.5); g.lineTo(68, 68); });
  g.save(); g.globalAlpha = 0.55; g.strokeStyle = "#FFFFFF"; g.lineWidth = 2; g.lineCap = "round";
  g.beginPath(); g.arc(45, 45, 8.5, Math.PI * 1.1, Math.PI * 1.45); g.stroke(); g.restore();
  g.restore();
});

icon("warning", "Warning", "⚠️", "warning, risk", (g, t) => {
  const p1 = bump(t, 0.3, 0.05), p2 = bump(t, 0.45, 0.05);
  const s = 1 + 0.07 * (p1 + p2);
  g.save();
  g.translate(50, 52); g.scale(s, s); g.translate(-50, -52);
  const tri = () => { g.beginPath(); g.moveTo(50, 23); g.lineTo(76, 70); g.lineTo(24, 70); g.closePath(); };
  strokeIcon(g, R, 1 + 1.5 * (p1 + p2), 5, tri);
  g.lineJoin = "round";
  strokeIcon(g, R, 1, 5.4, () => { g.beginPath(); g.moveTo(50, 40); g.lineTo(50, 55); });
  glow(g, R, 1, () => { g.beginPath(); g.arc(50, 63, 3, 0, TAU); g.fillStyle = R.a; g.fill(); });
  g.restore();
}, R);

icon("clock", "Time", "⏰", "time, age", (g, t) => {
  strokeIcon(g, B, 1, 4.8, () => { g.beginPath(); g.arc(50, 50, 24, 0, TAU); });
  // the minute hand goes round once a loop; the hour hand stays at four
  const a = -Math.PI / 2 + TAU * t;
  strokeIcon(g, B, 1, 4.2, () => { g.beginPath(); g.moveTo(50, 50); g.lineTo(50 + 16 * Math.cos(a), 50 + 16 * Math.sin(a)); });
  const h = -Math.PI / 2 + TAU * (4 / 12);
  strokeIcon(g, B, 1, 4.6, () => { g.beginPath(); g.moveTo(50, 50); g.lineTo(50 + 10 * Math.cos(h), 50 + 10 * Math.sin(h)); });
  glow(g, B, 1, () => { g.beginPath(); g.arc(50, 50, 3, 0, TAU); g.fillStyle = "#FFFFFF"; g.fill(); });
});

function shieldPath(g) {
  g.beginPath();
  g.moveTo(50, 23);
  g.lineTo(71, 31);
  g.bezierCurveTo(71, 52, 63, 67, 50, 77);
  g.bezierCurveTo(37, 67, 29, 52, 29, 31);
  g.closePath();
}
icon("shield", "Safe", "🛡️", "safe, audited", (g, t) => {
  const ring = win(t, 0.3, 0.6);
  if (ring > 0 && ring < 1) {
    g.save(); g.globalAlpha = (1 - ring) * 0.7;
    g.translate(50, 50); g.scale(1 + 0.35 * ring, 1 + 0.35 * ring); g.translate(-50, -50);
    shieldPath(g); g.strokeStyle = B.a; g.lineWidth = 2; g.stroke(); g.restore();
  }
  glow(g, B, 1, () => { shieldPath(g); g.fillStyle = linear(g, 0, 23, 0, 77, [[0, rgba(B.a, 0.22)], [1, rgba(B.c, 0.08)]]); g.fill(); });
  strokeIcon(g, B, 1, 4.6, () => shieldPath(g));
  strokeIcon(g, B, 1 + bump(t, 0.32, 0.06), 5, () => { g.beginPath(); g.moveTo(41, 50); g.lineTo(48, 57); g.lineTo(60, 44); });
});

icon("verified", "Verified", "✅", "verified", (g, t) => {
  // twelve scallops turn a twelfth of a turn a loop — the same shape at both ends
  const rot = (TAU / 12) * t;
  const scallop = () => {
    g.beginPath();
    const n = 12;
    for (let i = 0; i <= n * 2; i++) {
      const a = rot + (i / (n * 2)) * TAU;
      const r = i % 2 ? 22.5 : 26;
      const x = 50 + r * Math.cos(a), y = 50 + r * Math.sin(a);
      i ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.closePath();
  };
  fillIcon(g, B, 1 + 0.6 * bump(t, 0.32, 0.07), () => { g.save(); scallop(); g.restore(); });
  g.save();
  g.strokeStyle = "#06120D"; g.lineWidth = 5.4; g.lineCap = "round"; g.lineJoin = "round";
  g.beginPath(); g.moveTo(40, 50); g.lineTo(47.5, 57.5); g.lineTo(61, 43); g.stroke();
  g.restore();
});

function ringBurst(g, p, t, c) {
  const u = win(t, c, c + 0.25);
  if (u <= 0 || u >= 1) return;
  g.save(); g.globalAlpha = (1 - u) * 0.8; g.strokeStyle = p.a; g.lineWidth = 2;
  g.beginPath(); g.arc(50, 50, 24 + 14 * u, 0, TAU); g.stroke(); g.restore();
}
icon("check", "Done", "✔️", "done, success", (g, t) => {
  ringBurst(g, B, t, 0.3);
  const pop = bump(t, 0.32, 0.06);
  g.save(); g.translate(50, 50); g.scale(1 + 0.08 * pop, 1 + 0.08 * pop); g.translate(-50, -50);
  strokeIcon(g, B, 1 + pop, 4.8, () => { g.beginPath(); g.arc(50, 50, 24, 0, TAU); });
  strokeIcon(g, B, 1 + pop, 6, () => { g.beginPath(); g.moveTo(39, 50); g.lineTo(47, 58); g.lineTo(62, 42); });
  g.restore();
});
icon("cross", "Failed", "❌", "failed, refused", (g, t) => {
  ringBurst(g, R, t, 0.3);
  const shake = 2.4 * bump(t, 0.34, 0.06) * wave(t, 14);
  g.save(); g.translate(shake, 0);
  strokeIcon(g, R, 1, 4.8, () => { g.beginPath(); g.arc(50, 50, 24, 0, TAU); });
  strokeIcon(g, R, 1, 6, () => { g.beginPath(); g.moveTo(41, 41); g.lineTo(59, 59); g.moveTo(59, 41); g.lineTo(41, 59); });
  g.restore();
}, R);

function person(g, x, y, s) {
  g.beginPath(); g.arc(x, y - 9 * s, 7 * s, 0, TAU);
  g.moveTo(x - 13 * s, y + 15 * s);
  g.bezierCurveTo(x - 13 * s, y + 3 * s, x - 7 * s, y + 1 * s, x, y + 1 * s);
  g.bezierCurveTo(x + 7 * s, y + 1 * s, x + 13 * s, y + 3 * s, x + 13 * s, y + 15 * s);
}
icon("holders", "Holders", "👥", "holders", (g, t) => {
  const b1 = -2 * bump(t, 0.32, 0.06), b2 = -2 * bump(t, 0.42, 0.06);
  g.save(); g.globalAlpha = 0.65; g.translate(0, b2);
  strokeIcon(g, B, 0.8, 4, () => person(g, 61, 46, 0.85));
  g.restore();
  g.save(); g.translate(0, b1);
  g.beginPath(); g.arc(44, 41, 8.6, 0, TAU); g.fillStyle = "#0B111A"; g.fill();
  strokeIcon(g, B, 1, 4.6, () => person(g, 44, 50, 1));
  g.restore();
});

icon("user", "User", "👤", "a user, a buyer", (g, t) => {
  ringBurst(g, B, t, 0.3);
  const b = -2.5 * bump(t, 0.34, 0.06);
  g.save(); g.translate(0, b);
  strokeIcon(g, B, 1, 4.8, () => person(g, 50, 52, 1.15));
  g.restore();
});

icon("bot", "Bot", "🤖", "the Dexvra bots", (g, t) => {
  // the antenna's light, the head, and two eyes that blink once a loop
  const blink = bump(t, 0.6, 0.025);
  const ant = 0.5 + 0.5 * (0.5 + 0.5 * wave(t, 2));
  strokeIcon(g, B, 1, 3.6, () => { g.beginPath(); g.moveTo(50, 33); g.lineTo(50, 25); });
  glow(g, B, 1 + ant, () => { g.beginPath(); g.arc(50, 23, 3.4, 0, TAU); g.fillStyle = `rgba(255,255,255,${0.6 + 0.4 * ant})`; g.fill(); });
  strokeIcon(g, B, 1, 4.6, () => rr(g, 28, 33, 44, 34, 11));
  strokeIcon(g, B, 1, 4.4, () => { g.beginPath(); g.moveTo(24, 46); g.lineTo(24, 54); g.moveTo(76, 46); g.lineTo(76, 54); });
  // the visor
  rr(g, 34, 41, 32, 17, 7); g.fillStyle = "#03070D"; g.fill();
  const eh = 7 * (1 - 0.88 * blink);
  for (const x of [43, 57]) glow(g, B, 1.4, () => { rr(g, x - 3, 49.5 - eh / 2, 6, eh, 3); g.fillStyle = K.face(g, B, 46, 53); g.fill(); });
});

icon("telegram", "Telegram", "✈️", "Telegram", (g, t) => {
  const x = 2.4 * Math.cos(TAU * t), y = 2.4 * Math.sin(TAU * t * 2) * 0.6;
  // streaks behind it
  for (let i = 0; i < 2; i++) {
    const u = (t * 2 + i / 2) % 1;
    g.save(); g.globalAlpha = Math.sin(Math.PI * u) * 0.7; g.strokeStyle = B.top; g.lineWidth = 1.6; g.lineCap = "round";
    const yy = 58 + i * 8, xx = lerp(40, 18, u);
    g.beginPath(); g.moveTo(xx, yy); g.lineTo(xx - 7, yy + 2); g.stroke(); g.restore();
  }
  g.save();
  g.translate(x, y);
  const plane = () => { g.beginPath(); g.moveTo(24, 50); g.lineTo(74, 30); g.lineTo(65, 72); g.lineTo(50, 61); g.lineTo(42, 69); g.lineTo(42, 57); g.closePath(); };
  fillIcon(g, B, 1, plane, { y0: 30, y1: 72 });
  g.save(); g.strokeStyle = "rgba(4,38,26,0.75)"; g.lineWidth = 2; g.lineCap = "round"; g.lineJoin = "round";
  g.beginPath(); g.moveTo(42, 57); g.lineTo(66, 37); g.stroke(); g.restore();
  g.restore();
});

icon("x", "X", "✖️", "X (Twitter)", (g, t) => {
  // the mark turns over once a loop, like a coin
  const sx = Math.max(0.05, Math.abs(Math.cos(TAU * win(t, 0.5, 0.88))));
  const k = 1 + 0.8 * bump(t, 0.32, 0.07);
  g.save(); g.translate(50, 50); g.scale(sx, 1); g.translate(-50, -50);
  fillIcon(g, B, k, () => { g.beginPath(); g.moveTo(29, 27); g.lineTo(40, 27); g.lineTo(71, 73); g.lineTo(60, 73); g.closePath(); }, { y0: 27, y1: 73 });
  strokeIcon(g, B, k, 4, () => { g.beginPath(); g.moveTo(69, 27); g.lineTo(53.5, 45); g.moveTo(46, 54); g.lineTo(31, 73); });
  g.restore();
});

icon("globe", "Website", "🌐", "website", (g, t) => {
  strokeIcon(g, B, 1, 4.4, () => { g.beginPath(); g.arc(50, 50, 24, 0, TAU); });
  g.save();
  g.beginPath(); g.arc(50, 50, 24, 0, TAU); g.clip();
  // two meridians turning: each comes back to where it started after a loop
  for (const ph of [0, 0.5]) {
    const rx = 24 * Math.abs(Math.cos(Math.PI * (t + ph)));
    strokeIcon(g, B, 0.6, 3, () => { g.beginPath(); g.ellipse(50, 50, Math.max(0.5, rx), 24, 0, 0, TAU); });
  }
  strokeIcon(g, B, 0.6, 3, () => { g.beginPath(); g.moveTo(26, 50); g.lineTo(74, 50); g.moveTo(30, 38); g.lineTo(70, 38); g.moveTo(30, 62); g.lineTo(70, 62); });
  g.restore();
});

icon("thumbsup", "Nice", "👍", "nice, approved", (g, t) => {
  const tilt = -0.22 * bump(t, 0.32, 0.07) + 0.08 * bump(t, 0.45, 0.06);
  g.save();
  g.translate(38, 70); g.rotate(tilt); g.translate(-38, -70);
  strokeIcon(g, B, 1, 4.6, () => { rr(g, 26, 47, 10, 26, 3); });
  strokeIcon(g, B, 1, 4.6, () => {
    g.beginPath();
    g.moveTo(40, 49); g.lineTo(48, 32); g.bezierCurveTo(50, 26, 59, 27, 58, 34); g.lineTo(56, 45);
    g.lineTo(67, 45); g.bezierCurveTo(72, 45, 75, 49, 73.5, 54); g.lineTo(69.5, 67);
    g.bezierCurveTo(68.5, 71, 65.5, 73, 61.5, 73); g.lineTo(40, 73); g.closePath();
  });
  g.restore();
  twinkle(g, 74, 28, 5.5, t, 0.5);
});

function multiplier(n) {
  icon(`x${n}`, `${n}×`, n === 2 ? "2️⃣" : n === 5 ? "5️⃣" : n === 10 ? "🔟" : "💯", `a ${n}× pump`, (g, t) => {
    const pop = bump(t, 0.32, 0.07);
    g.save(); g.translate(50, 50); g.scale(1 + 0.09 * pop, 1 + 0.09 * pop); g.translate(-50, -50);
    label(g, B, 1 + pop, `${n}×`, n >= 100 ? 30 : n >= 10 ? 34 : 40, 50, 50, 70);
    g.restore();
    twinkle(g, 77, 26, 5.5, t, 0.56);
  });
}
[2, 5, 10, 100].forEach(multiplier);

icon("megaphone", "Announcement", "📢", "an announcement", (g, t) => {
  // sound rings out of the bell, twice a loop
  for (let i = 0; i < 2; i++) {
    const u = (t * 2 + i * 0.5) % 1;
    g.save(); g.globalAlpha = Math.sin(Math.PI * u) * 0.9;
    strokeIcon(g, B, 0.6, 3.4, () => { g.beginPath(); g.arc(58, 49, 10 + 12 * u, -0.7, 0.7); });
    g.restore();
  }
  const shake = 1.2 * bump(t, 0.25, 0.08) * wave(t, 10);
  g.save(); g.translate(0, shake);
  strokeIcon(g, B, 1, 4.6, () => { g.beginPath(); g.moveTo(26, 44); g.lineTo(38, 44); g.lineTo(58, 32); g.lineTo(58, 66); g.lineTo(38, 54); g.lineTo(26, 54); g.closePath(); });
  strokeIcon(g, B, 1, 4.4, () => { g.beginPath(); g.moveTo(34, 55); g.lineTo(37, 68); g.lineTo(43, 68); g.lineTo(41, 56); });
  g.restore();
});

icon("lock", "Locked", "🔒", "locked liquidity", (g, t) => {
  // the shackle lifts and drops shut
  const lift = -5 * bump(t, 0.34, 0.06);
  g.save(); g.translate(0, lift);
  strokeIcon(g, B, 1, 5, () => { g.beginPath(); g.moveTo(39, 47); g.lineTo(39, 38); g.arc(50, 38, 11, Math.PI, 0); g.lineTo(61, 47); });
  g.restore();
  fillIcon(g, B, 1 + 1.5 * bump(t, 0.42, 0.04), () => rr(g, 31, 46, 38, 29, 6), { y0: 46, y1: 75 });
  g.beginPath(); g.arc(50, 58, 3.6, 0, TAU); g.moveTo(48.6, 58); g.lineTo(48.6, 66); g.lineTo(51.4, 66); g.lineTo(51.4, 58);
  g.fillStyle = "#04120C"; g.fill();
});

icon("crown", "Top", "👑", "number one", (g, t) => {
  const f = -2.5 * (0.5 - 0.5 * Math.cos(TAU * t)); // a float, 0 at t = 0
  g.save(); g.translate(0, f);
  const crown = () => { g.beginPath(); g.moveTo(26, 68); g.lineTo(24, 36); g.lineTo(38, 50); g.lineTo(50, 30); g.lineTo(62, 50); g.lineTo(76, 36); g.lineTo(74, 68); g.closePath(); };
  fillIcon(g, B, 1 + 0.6 * bump(t, 0.32, 0.07), crown, { y0: 30, y1: 68 });
  rr(g, 27, 63, 46, 6, 2); g.fillStyle = rgba(B.deep, 0.6); g.fill();
  g.restore();
  twinkle(g, 50, 26, 6, t, 0.5);
  twinkle(g, 24, 33, 4, t, 0.62);
  twinkle(g, 76, 33, 4, t, 0.74);
});

icon("trophy", "Winner", "🏆", "a win, top gainer", (g, t) => {
  // it hops, and lands with a glint
  const hop = bump(t, 0.34, 0.07);
  g.save(); g.translate(0, -6 * hop); g.translate(50, 72); g.rotate(0.12 * hop * wave(t, 6)); g.translate(-50, -72);
  strokeIcon(g, B, 1, 4.4, () => { g.beginPath(); g.arc(33, 37, 7, Math.PI * 0.5, Math.PI * 1.5); g.moveTo(67, 30); g.arc(67, 37, 7, -Math.PI * 0.5, Math.PI * 0.5); });
  fillIcon(g, B, 1 + 0.6 * hop, () => {
    g.beginPath(); g.moveTo(35, 26); g.lineTo(65, 26); g.lineTo(65, 40);
    g.bezierCurveTo(65, 50, 58, 56, 50, 56); g.bezierCurveTo(42, 56, 35, 50, 35, 40); g.closePath();
  }, { y0: 26, y1: 56 });
  strokeIcon(g, B, 1, 4.4, () => { g.beginPath(); g.moveTo(50, 56); g.lineTo(50, 66); g.moveTo(38, 72); g.lineTo(62, 72); g.moveTo(42, 66); g.lineTo(58, 66); });
  g.restore();
  twinkle(g, 61, 32, 6.5, t, 0.5);
  twinkle(g, 26, 28, 4.5, t, 0.62);
});

icon("target", "Snipe", "🎯", "a snipe, a target", (g, t) => {
  for (let i = 0; i < 2; i++) {
    const u = (t + i * 0.5) % 1;
    g.save(); g.globalAlpha = (1 - u) * 0.6;
    strokeIcon(g, B, 0.5, 2, () => { g.beginPath(); g.arc(50, 50, 8 + 20 * u, 0, TAU); });
    g.restore();
  }
  strokeIcon(g, B, 1, 4.2, () => { g.beginPath(); g.arc(50, 50, 22, 0, TAU); });
  strokeIcon(g, B, 1, 4.2, () => { g.beginPath(); g.arc(50, 50, 12, 0, TAU); });
  strokeIcon(g, B, 1, 3.6, () => { g.beginPath(); g.moveTo(50, 22); g.lineTo(50, 31); g.moveTo(50, 69); g.lineTo(50, 78); g.moveTo(22, 50); g.lineTo(31, 50); g.moveTo(69, 50); g.lineTo(78, 50); });
  glow(g, B, 1.4 + bump(t, 0.32, 0.06), () => { g.beginPath(); g.arc(50, 50, 3.6, 0, TAU); g.fillStyle = "#FFFFFF"; g.fill(); });
});

icon("swap", "Swap", "🔄", "a swap", (g, t) => {
  // a full turn a loop (half a turn would swap the colour gradient end for end)
  const a = TAU * win(t, 0.3, 0.75);
  const at = (ang, r = 21) => [50 + r * Math.cos(ang), 50 + r * Math.sin(ang)];
  g.save(); g.translate(50, 50); g.rotate(a); g.translate(-50, -50);
  for (const [s0, s1] of [[1.08, 1.9], [0.08, 0.9]]) {
    strokeIcon(g, B, 1, 5, () => { g.beginPath(); g.arc(50, 50, 21, Math.PI * s0, Math.PI * s1); });
    // the head at the arc's end, along its direction of travel
    const e = Math.PI * s1, [x, y] = at(e);
    const tx = -Math.sin(e), ty = Math.cos(e); // tangent, clockwise
    const nx = Math.cos(e), ny = Math.sin(e);
    strokeIcon(g, B, 1, 5, () => {
      g.beginPath();
      g.moveTo(x - 8 * tx + 7 * nx, y - 8 * ty + 7 * ny);
      g.lineTo(x + 1.5 * tx, y + 1.5 * ty);
      g.lineTo(x - 8 * tx - 7 * nx, y - 8 * ty - 7 * ny);
    });
  }
  g.restore();
});

function starPath(g, cx, cy, R1, R2, rot = 0) {
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + rot + (i * Math.PI) / 5;
    const r = i % 2 ? R2 : R1;
    i ? g.lineTo(cx + r * Math.cos(a), cy + r * Math.sin(a)) : g.moveTo(cx + r * Math.cos(a), cy + r * Math.sin(a));
  }
  g.closePath();
}
icon("star", "Star", "⭐", "a favourite, featured", (g, t) => {
  // a fifth of a turn: a five-pointed star looks the same at both ends
  const rot = (TAU / 5) * win(t, 0.3, 0.62);
  fillIcon(g, B, 1 + 0.6 * bump(t, 0.46, 0.08), () => starPath(g, 50, 52, 26, 11.5, rot));
  twinkle(g, 75, 26, 5, t, 0.66);
  twinkle(g, 25, 30, 4, t, 0.8);
});

icon("bell", "Alert", "🔔", "an alert", (g, t) => {
  const swing = 0.32 * Math.exp(-Math.pow((t - 0.42) / 0.12, 2)) * Math.sin(TAU * (t - 0.3) * 6);
  g.save();
  g.translate(50, 25); g.rotate(swing); g.translate(-50, -25);
  strokeIcon(g, B, 1, 4.6, () => {
    g.beginPath(); g.moveTo(30, 64); g.lineTo(70, 64);
    g.moveTo(34, 64); g.bezierCurveTo(36, 58, 35, 50, 36, 44); g.bezierCurveTo(37, 34, 43, 29, 50, 29);
    g.bezierCurveTo(57, 29, 63, 34, 64, 44); g.bezierCurveTo(65, 50, 64, 58, 66, 64);
  });
  glow(g, B, 1, () => { g.beginPath(); g.arc(50, 70, 4, 0, TAU); g.fillStyle = K.face(g, B, 66, 74); g.fill(); });
  g.restore();
  strokeIcon(g, B, 1, 3.6, () => { g.beginPath(); g.moveTo(50, 22); g.lineTo(50, 27); });
});

// A crescent: the part of circle 1 outside circle 2, as one closed path.
function crescentPath(g, x1, y1, r1, x2, y2, r2) {
  const dx = x2 - x1, dy = y2 - y1, d = Math.hypot(dx, dy);
  const a = (r1 * r1 - r2 * r2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, r1 * r1 - a * a));
  const px = x1 + (a * dx) / d, py = y1 + (a * dy) / d;
  const P = [[px + (h * -dy) / d, py + (h * dx) / d], [px - (h * -dy) / d, py - (h * dx) / d]];
  const ang = (cx, cy, q) => Math.atan2(q[1] - cy, q[0] - cx);
  const t1a = ang(x1, y1, P[0]), t1b = ang(x1, y1, P[1]);
  const t2a = ang(x2, y2, P[0]), t2b = ang(x2, y2, P[1]);
  const mid = (s0, s1, ccw) => { let e = s1; if (!ccw && e < s0) e += TAU; if (ccw && e > s0) e -= TAU; return (s0 + e) / 2; };
  // circle 1 the way round that stays OUTSIDE circle 2; circle 2 back the way that stays INSIDE circle 1
  const m1 = mid(t1a, t1b, false);
  const ccw1 = Math.hypot(x1 + r1 * Math.cos(m1) - x2, y1 + r1 * Math.sin(m1) - y2) < r2;
  const m2 = mid(t2b, t2a, false);
  const ccw2 = !(Math.hypot(x2 + r2 * Math.cos(m2) - x1, y2 + r2 * Math.sin(m2) - y1) < r1);
  g.beginPath();
  g.arc(x1, y1, r1, t1a, t1b, ccw1);
  g.arc(x2, y2, r2, t2b, t2a, ccw2);
  g.closePath();
}
icon("moon", "Moon", "🌕", "to the moon", (g, t) => {
  // it rocks gently, once a loop
  g.save(); g.translate(50, 52); g.rotate(0.16 * wave(t, 1)); g.translate(-50, -52);
  fillIcon(g, B, 1.2 + 0.4 * bump(t, 0.32, 0.08), () => crescentPath(g, 48, 52, 24, 60, 42, 19), { y0: 28, y1: 76 });
  g.restore();
  twinkle(g, 68, 66, 5, t, 0.3);
  twinkle(g, 74, 27, 4, t, 0.5);
  twinkle(g, 61, 51, 3, t, 0.72);
});

icon("siren", "Alert", "🚨", "scam alert, urgent", (g, t) => {
  // beams turn round the light, twice a loop
  const a = TAU * t * 2;
  g.save();
  g.beginPath(); K.tilePath(g); g.clip();
  for (const off of [0, Math.PI]) {
    g.save(); g.translate(50, 46); g.rotate(a + off);
    g.fillStyle = linear(g, 0, 0, 42, 0, [[0, rgba(R.b, 0.5)], [1, rgba(R.b, 0)]]);
    g.beginPath(); g.moveTo(0, 0); g.lineTo(46, -10); g.lineTo(46, 10); g.closePath(); g.fill();
    g.restore();
  }
  g.restore();
  fillIcon(g, R, 1.2 + 0.4 * (0.5 + 0.5 * wave(t, 4)), () => {
    g.beginPath(); g.moveTo(34, 64); g.lineTo(34, 47); g.bezierCurveTo(34, 37, 41, 30, 50, 30); g.bezierCurveTo(59, 30, 66, 37, 66, 47); g.lineTo(66, 64); g.closePath();
  }, { y0: 30, y1: 64 });
  rr(g, 28, 64, 44, 9, 3); g.fillStyle = "#1C0A10"; g.fill(); g.lineWidth = 2; g.strokeStyle = rgba(R.a, 0.7); g.stroke();
  g.save(); g.globalAlpha = 0.7; g.strokeStyle = "#FFFFFF"; g.lineWidth = 2.4; g.lineCap = "round";
  g.beginPath(); g.moveTo(41, 55); g.lineTo(41, 46); g.quadraticCurveTo(41, 39, 47, 37); g.stroke(); g.restore();
}, R);

icon("hourglass", "Pending", "⏳", "pending, waiting", (g, t) => {
  // the sand runs down, then the glass turns over — which puts it back as it
  // began. Everything here is the same picture turned upside down (the glass,
  // its colours, a full chamber), so the half turn is not a jump.
  const run = win(t, 0.05, 0.7), flip = win(t, 0.74, 0.94);
  const sym = () => linear(g, 50, 26, 50, 74, [[0, B.a], [0.5, B.c], [1, B.a]]);
  g.save();
  g.translate(50, 50); g.rotate(Math.PI * flip); g.translate(-50, -50);
  const glass = () => { g.beginPath(); g.moveTo(36, 28); g.lineTo(64, 28); g.lineTo(52, 50); g.lineTo(64, 72); g.lineTo(36, 72); g.lineTo(48, 50); g.closePath(); };
  // sand: the top chamber empties into the bottom one; a full chamber is the whole chamber
  g.save();
  glass(); g.clip();
  g.fillStyle = sym();
  const top = (1 - run) * 22, bot = run * 22;
  if (top > 0.2) g.fillRect(30, 50 - top, 40, top);
  if (bot > 0.2) g.fillRect(30, 72 - bot, 40, bot);
  if (run > 0 && run < 1) g.fillRect(49.2, 50, 1.6, 22);
  g.restore();
  glow(g, B, 1, () => {
    glass();
    g.moveTo(32, 26); g.lineTo(68, 26); g.moveTo(32, 74); g.lineTo(68, 74);
    g.lineWidth = 4.2; g.lineCap = "round"; g.lineJoin = "round"; g.strokeStyle = sym(); g.stroke();
  });
  g.restore();
});

icon("sparkle", "Sparkle", "✨", "new, shiny", (g, t) => {
  const s = (c, x, y, r) => { const k = 0.8 + 0.25 * bump(t, c, 0.1); glow(g, B, 1, () => { g.save(); g.translate(x, y); g.scale(k, k);
    g.beginPath(); g.moveTo(0, -r); g.quadraticCurveTo(0, 0, r, 0); g.quadraticCurveTo(0, 0, 0, r); g.quadraticCurveTo(0, 0, -r, 0); g.quadraticCurveTo(0, 0, 0, -r); g.closePath();
    g.fillStyle = K.face(g, B, -r, r); g.fill(); g.restore(); }); };
  s(0.3, 44, 54, 21);
  s(0.5, 69, 32, 10);
  s(0.7, 70, 68, 7);
});

// ── chains ──────────────────────────────────────────────────────────────────

const CHAINS = [
  ["solana", "Solana", "🟣"], ["ethereum", "Ethereum", "🔷"], ["bsc", "BNB Chain", "🔶"], ["base", "Base", "🔵"],
  ["robinhood", "Robinhood", "🪶"], ["tron", "Tron", "🔺"], ["sui", "Sui", "💧"], ["ton", "TON", "💎"],
  ["polygon", "Polygon", "🟪"], ["arbitrum", "Arbitrum", "🔵"], ["optimism", "Optimism", "🔴"], ["avalanche", "Avalanche", "🔺"],
  ["blast", "Blast", "🟨"], ["sonic", "Sonic", "⚪"], ["unichain", "Unichain", "🦄"], ["abstract", "Abstract", "🟩"],
  ["apechain", "ApeChain", "🦍"], ["aptos", "Aptos", "⚫"], ["berachain", "Berachain", "🐻"], ["hyperevm", "HyperEVM", "🟢"],
  ["plasma", "Plasma", "⚡"], ["sei", "Sei", "🔴"], ["elysium", "Elysium", "🌀"],
];
const CHAIN_LIST = CHAINS.map(([id, name, emoji]) => ({
  id: `chain-${id}`, chain: id, group: "chain", label: name, emoji, use: `${name} (the chain)`, pal: B,
  draw(g, t, A) {
    const img = A.chains[id];
    if (!img) throw new Error(`no mark loaded for ${id}`);
    // a coin flip of the mark, once a loop, in the second half
    const a = TAU * win(t, 0.55, 0.9);
    const sx = Math.max(0.04, Math.abs(Math.cos(a)));
    g.save();
    g.translate(50, 50);
    g.scale(sx, 1);
    g.shadowColor = "rgba(255,255,255,0.18)";
    g.shadowBlur = 6;
    g.drawImage(img, -27, -27, 54, 54);
    g.restore();
  },
}));

const RANKS = Array.from({ length: 20 }, (_, i) => rank(i + 1));
// The second set (more.js) is APPENDED: a pack half-uploaded in @Stickers keeps
// the numbering it was started with.
const { MORE, BADGES } = require("./more");
const { SET3 } = require("./set3");
const { FACE_LIST } = require("./face");
const { SET4 } = require("./set4");
const { SET5 } = require("./set5");
const { SET6 } = require("./set6");
const { SET7 } = require("./set7");
const { SET8 } = require("./set8");
const { SET9 } = require("./set9");
const ALL = [...RANKS, ...ICONS, ...CHAIN_LIST, ...MORE, ...BADGES, ...SET3, ...FACE_LIST, ...SET4, ...SET5, ...SET6, ...SET7, ...SET8, ...SET9];

// ⚠️ TELEGRAM TAKES AT MOST 200 EMOJI IN ONE SET, and the fifth set took the
// pack to 209. So it is a pack of two sets: "Dexvra" (the first four sets,
// 1–178, the one already being uploaded) and "Dexvra Trade" (the fifth set, the
// trade bot's, 179 on). Each emoji keeps its number across both — the usage map
// and the upload files say 179, never "pack 2, number 1" — and a message can mix
// custom emoji from any set, so the split costs the bots nothing. A set need not
// be one run of numbers: the sixth set (the main bot's) went back into "Dexvra",
// which had room, as 210–212. Each set's folder still sorts in upload order.
const PACKS = [
  { n: 1, name: "Dexvra", short: "Dexvra" },
  { n: 2, name: "Dexvra Trade", short: "DexvraTrade" },
  // the eighth set: the main and admin bots' remaining message emoji (set8.js).
  // Its own set because "Dexvra" has 185 of its 200 and a published set keeps
  // its numbers.
  { n: 3, name: "Dexvra Extra", short: "DexvraExtra" },
];
for (const e of ALL) e.pack = SET5.includes(e) ? 2 : SET8.includes(e) || SET9.includes(e) ? 3 : 1;

// Characters the bot prints that the pack covers with an emoji uploaded under
// ANOTHER character — the same thing, drawn once. bot/test/emojiPackCoverage
// holds every emoji in the public templates to the pack or to this list, so a
// new one in a template is a decision, not a gap.
const ALIASES = {
  "🔎": "search",     // the listing form's lookup
  "🐦": "x",          // the review card's X row
  "👜": "wallet",     // the pay card
  "🟡": "chain-bsc",  // BNB Chain's default board logo
  "▰": "bar-on",      // the raid card's bar (▰ ▱ are not emoji, so these are uploaded under 🟩 ⬜)
  "▱": "bar-off",
  // the trade bot (tradebot/emojiPackCoverage.test.js holds it here)
  "🌍": "globe",      // the language picker
  "❔": "question",
  "🕒": "clock",
  "🕐": "clock",
  // another pack's emoji the operator's saved templates carry (npm run
  // emoji:audit on the box), whose meaning Dexvra already draws: the spouting
  // whale is the whale, a heart of any colour the heart, 😜 Dexbot's own wink,
  // 🆗 the check, ⏩ ⏭ the next arrow, and the near-twins of set 7's drawings.
  // (🔐 is not here: the pack draws it, as "lockkey".)
  "🐳": "whale",
  "🔏": "lock",
  "🤍": "heart", "💚": "heart", "💙": "heart", "💜": "heart", "🧡": "heart", "🖤": "heart", "🩵": "heart", "🩷": "heart", "💛": "heart",
  "😜": "face-wink", "🤪": "face-wink", "😝": "face-wink",
  "🆗": "check",
  "⏩": "next", "⏭": "next",
  "📲": "mobile",
  "📞": "telephone",
  "🎤": "mic",
  // the main and admin bots' message text (set8.js's scan): the meaning is drawn already
  "👁": "eyes",        // a preview ("👁 Preview")
  "↩️": "back",        // back to the GIF default
  "😀": "face-hi",     // "😀 Swap emoji"
  "📁": "folder",      // broadcast history
  "🕵️": "search",      // a Mass DM review
  "🏛": "mcap",        // the Hall of Fame layout (a columned building, as the bank)
  "📅": "calendar",    // max per day
  "💱": "dollar",      // the price element
  "📏": "ruler",       // the box size
  "✍️": "memo",        // your values
  "☝️": "pointup",     // "the message above"
  "🏅": "medal1",      // the Medal Arc layout
  "📶": "volume",      // the Grand Staircase layout (rising bars)
  "🎚": "panel",       // the Equalizer layout (sliders)
  "🤫": "mute",        // "board only, no channel post"
  "♻️": "swap",        // ♻️ Reset default (round arrows)
  "🐌": "turtle",      // a slow order (the trade bot's "slow" is the turtle)
  "💨": "chain-sonic", // the board's plain fallback for Sonic
  "🐵": "chain-apechain", // the board's plain fallback for ApeChain
};
// What the TRADE BOT means by a character that the pack carries more than once.
// It prints 🟢 🔴 ⚪ as a state (ON/OFF, profit/loss, healthy/stale), so those
// are the status dots, not the BUY/SELL badges or the Sonic chain mark. Its
// chain emoji are matched by the chain's KEY (tradebot/chains.js), not by the
// character: it writes 🔷 for Arbitrum, which the pack has as Ethereum.
// ⬜ is its "not selected" box (the pack's ⬜ is the raid bar's empty segment),
// and ✖ is the "Cancel" a sentence points at on a button — the pack's ✖ is the
// X logo, so null: the trade bot prints it plain, never as a premium emoji.
const TRADE_BOT = { "🟢": "dot-on", "🔴": "dot-off", "⚪": "dot-none", "⬜": "sq-off", "✖": null };
// What the MAIN bot means by a character whose FIRST upload is something else.
// Its templates print every plain emoji as Dexvra's animated one (premium.js
// promoteEmoji), so this decides what "🟢 Buy bot on" turns into: a green status
// dot, not the BUY badge; 🔴 "Buy bot off" a red dot, not the SELL badge; ⚪ a
// hollow dot, not Sonic's mark; and 🌀 "Verifying your payment…" the hourglass,
// not Elysium's mark. A slot that means a chain or a tier is resolved by KEY,
// never through here (templates.js dx). null = the main bot means something
// else entirely, so it stays plain: ✖ is "Close" (the pack's ✖ is the X logo)
// and 🔢 is "a number" ("🔢 Max 5/day"; the pack's 🔢 is the rank 11).
const MAIN_BOT = { "🟢": "dot-on", "🔴": "dot-off", "⚪": "dot-none", "🌀": "hourglass", "✖": null, "🔢": null };

module.exports = { ALL, RANKS, ICONS, CHAINS: CHAIN_LIST, MORE, BADGES, SET3, SET4, SET5, FACES: FACE_LIST, ALIASES, TRADE_BOT, MAIN_BOT, PACKS, SET6, SET7, SET8, SET9, CHAIN_IDS: CHAINS.map((c) => c[0]) };
