// The drawing kit every Dexvra emoji is made from.
//
// One emoji is a 100×100 tile, drawn in a 100-unit space (the caller scales the
// context, so a number here is a pixel of the shipped emoji). The tile is the
// brand mark's own badge — the dark rounded square with the mint→cyan rim of
// src/components/Logo.tsx — made into glass: lit from inside in the glyph's
// colour, a gloss on its top half, a light that runs round the rim, and a shine
// that crosses it once a loop.
//
// THE LOOP: t runs 0 → 1 over one loop, and every motion here is periodic in t
// (f(0) === f(1)), so the last frame leads into the first with no jump. Frame 0
// is the emoji AT REST: Telegram shows the first frame wherever it does not
// play the animation (a picker before it loads, a client with motion off), so
// a shine half way across or a glyph mid-pop at t = 0 would be the emoji most
// people see. bump() and win() are 0 at t = 0 for every window the table uses,
// and a test checks it.

const TAU = Math.PI * 2;

// The brand: Logo.tsx's gradient. Red is the site's own --red, for what is
// down, sold, or a warning — the one other colour the site uses on a move.
// There is no gold or yellow anywhere in this pack ("ga usah ada gambar
// kuningnya" — said of the NEW LISTING sticker, and kept for the emoji).
const PAL = {
  brand: { top: "#D8FFEC", a: "#4BFCA6", b: "#22D3EE", c: "#12B9E0", deep: "#04261A", glow: "rgba(61,245,159,0.55)", rim: ["#4BFCA6", "#22D3EE", "#12B9E0"] },
  red: { top: "#FFE0E6", a: "#FF8FA3", b: "#FF5C7A", c: "#E8405F", deep: "#2A0710", glow: "rgba(255,92,122,0.55)", rim: ["#FF8FA3", "#FF5C7A", "#E8405F"] },
  // the second and third medals: silver, and a copper that is red-brown, not gold
  silver: { top: "#FFFFFF", a: "#E8EEF6", b: "#AEB9CB", c: "#7D8AA0", deep: "#141A24", glow: "rgba(220,230,245,0.45)", rim: ["#E8EEF6", "#AEB9CB", "#7D8AA0"] },
  copper: { top: "#FFE6DC", a: "#FFB49A", b: "#E07A5F", c: "#B8573F", deep: "#2A0F08", glow: "rgba(224,122,95,0.5)", rim: ["#FFB49A", "#E07A5F", "#B8573F"] },
};

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const smooth = (x) => { x = clamp(x); return x * x * (3 - 2 * x); };
// 0 before a, 1 after b, eased between.
const win = (t, a, b) => smooth((t - a) / (b - a));
// A bell centred on c, width w, measured round the loop (so a bump near the
// end of the loop is still a bump near its start, and nothing jumps).
const bump = (t, c, w) => { let d = (((t - c) % 1) + 1.5) % 1 - 0.5; return Math.exp(-(d / w) * (d / w)); };
// A periodic wave: whole turns per loop only, so it is periodic.
const wave = (t, turns = 1, phase = 0) => Math.sin(TAU * (t * turns + phase));
const lerp = (a, b, k) => a + (b - a) * k;

function rr(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

const TILE = { x: 5, y: 5, w: 90, h: 90, r: 22 };
const tilePath = (g) => rr(g, TILE.x, TILE.y, TILE.w, TILE.h, TILE.r);

function linear(g, x0, y0, x1, y1, stops) {
  const gr = g.createLinearGradient(x0, y0, x1, y1);
  for (const [o, c] of stops) gr.addColorStop(o, c);
  return gr;
}
function radial(g, x, y, r0, r1, stops) {
  const gr = g.createRadialGradient(x, y, r0, x, y, r1);
  for (const [o, c] of stops) gr.addColorStop(o, c);
  return gr;
}

// hex + alpha → rgba()
function rgba(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

// The glyph's face: light at the top, the brand gradient down it. y0/y1 are
// the glyph's own top and bottom, so a small glyph and a big one shade alike.
const face = (g, p, y0 = 24, y1 = 76) => linear(g, 0, y0, 0, y1, [[0, p.top], [0.32, p.a], [0.72, p.b], [1, p.c]]);
const diag = (g, p) => linear(g, 26, 24, 74, 76, [[0, p.a], [0.55, p.b], [1, p.c]]);

// ── the tile ────────────────────────────────────────────────────────────────

// Behind the glyph: the glass, lit from inside in the glyph's colour.
function tileBack(g, p, t, opts = {}) {
  g.save();
  tilePath(g);
  g.fillStyle = linear(g, 0, 5, 0, 95, [[0, "#182334"], [0.5, "#0C121C"], [1, "#05070C"]]);
  g.fill();
  g.clip();
  // the inner light, breathing once a loop
  const k = opts.glow == null ? 1 : opts.glow;
  const breathe = 0.85 + 0.15 * (0.5 - 0.5 * Math.cos(TAU * t));
  g.fillStyle = radial(g, 50, 70, 2, 62, [[0, rgba(p.b, 0.30 * k * breathe)], [0.55, rgba(p.c, 0.10 * k * breathe)], [1, rgba(p.c, 0)]]);
  g.fillRect(0, 0, 100, 100);
  // a soft cool light from the top left
  g.fillStyle = radial(g, 28, 12, 0, 60, [[0, "rgba(255,255,255,0.07)"], [1, "rgba(255,255,255,0)"]]);
  g.fillRect(0, 0, 100, 100);
  g.restore();
}

// In front of the glyph: the gloss, the rim, the light running round it, and
// the shine. `shineAt` is where in the loop the shine crosses (it is gone by
// the end of its window, so frame 0 never has one).
function tileFront(g, p, t, opts = {}) {
  const shineAt = opts.shineAt == null ? 0.18 : opts.shineAt;
  g.save();
  tilePath(g);
  g.clip();
  // the gloss on the top half
  g.beginPath();
  g.moveTo(5, 5);
  g.lineTo(95, 5);
  g.lineTo(95, 38);
  g.bezierCurveTo(70, 46, 30, 46, 5, 40);
  g.closePath();
  g.fillStyle = linear(g, 0, 5, 0, 46, [[0, "rgba(255,255,255,0.11)"], [1, "rgba(255,255,255,0)"]]);
  g.fill();
  // the shine: a diagonal band that crosses once, in [shineAt, shineAt + 0.3]
  const s = win(t, shineAt, shineAt + 0.3);
  if (opts.shine !== false && s > 0 && s < 1) {
    const x = lerp(-50, 150, s);
    g.translate(x, 50);
    g.rotate(-0.62);
    g.fillStyle = linear(g, -16, 0, 16, 0, [[0, "rgba(255,255,255,0)"], [0.5, "rgba(255,255,255,0.30)"], [1, "rgba(255,255,255,0)"]]);
    g.fillRect(-16, -90, 32, 180);
  }
  g.restore();

  // the rim, in the palette's gradient
  g.save();
  rr(g, TILE.x + 1.2, TILE.y + 1.2, TILE.w - 2.4, TILE.h - 2.4, TILE.r - 1.2);
  g.lineWidth = 2.4;
  g.strokeStyle = linear(g, 9, 12, 91, 88, [[0, rgba(p.rim[0], 0.85)], [0.55, rgba(p.rim[1], 0.7)], [1, rgba(p.rim[2], 0.85)]]);
  g.stroke();
  // a hairline of light along the top inside edge
  rr(g, TILE.x + 3, TILE.y + 3, TILE.w - 6, TILE.h - 6, TILE.r - 3);
  g.lineWidth = 0.9;
  g.strokeStyle = linear(g, 0, 8, 0, 60, [[0, "rgba(255,255,255,0.32)"], [0.4, "rgba(255,255,255,0.05)"], [1, "rgba(255,255,255,0)"]]);
  g.stroke();
  // the light that runs round the rim: one full turn a loop, starting at the
  // top, so it is periodic and frame 0 has it at the top edge
  const a0 = -Math.PI / 2 + TAU * t;
  const cg = g.createConicGradient(a0, 50, 50);
  cg.addColorStop(0, "rgba(255,255,255,0.95)");
  cg.addColorStop(0.05, rgba(p.rim[0], 0.0));
  cg.addColorStop(0.95, rgba(p.rim[1], 0.0));
  cg.addColorStop(1, "rgba(255,255,255,0.95)");
  rr(g, TILE.x + 1.2, TILE.y + 1.2, TILE.w - 2.4, TILE.h - 2.4, TILE.r - 1.2);
  g.lineWidth = 2.8;
  g.strokeStyle = cg;
  g.shadowColor = p.glow;
  g.shadowBlur = 5;
  g.stroke();
  g.restore();
}

// ── glyph helpers ───────────────────────────────────────────────────────────

// Draw fn() with the glyph's glow behind it.
function glow(g, p, k, fn) {
  // ⚠️ A shadow is still drawn under globalAlpha 0 (measured: an arrow faded to
  // nothing left its glow behind, and the loop's last frame did not match its
  // first). Nothing invisible is drawn at all.
  if (g.globalAlpha <= 0.004) return;
  g.save();
  g.shadowColor = p.glow;
  g.shadowBlur = 7 * k;
  fn();
  g.restore();
}

// A stroked outline icon in the palette, glowing.
function strokeIcon(g, p, k, w, build) {
  glow(g, p, k, () => {
    build();
    g.lineCap = "round";
    g.lineJoin = "round";
    g.lineWidth = w;
    g.strokeStyle = diag(g, p);
    g.stroke();
  });
}

// A filled icon: dark depth under it, the face on top.
function fillIcon(g, p, k, build, opts = {}) {
  const y0 = opts.y0 == null ? 24 : opts.y0, y1 = opts.y1 == null ? 76 : opts.y1;
  g.save();
  g.translate(0, 1.6);
  build();
  g.fillStyle = rgba(p.deep, 0.9);
  g.fill();
  g.restore();
  glow(g, p, k, () => {
    build();
    g.fillStyle = face(g, p, y0, y1);
    g.fill();
  });
}

// Bold text in the brand face, centred on (x, y), shrunk to fit maxW.
function label(g, p, k, str, size, x, y, maxW, opts = {}) {
  let s = size;
  g.font = `800 ${s}px DxSora`;
  let w = g.measureText(str).width;
  if (maxW && w > maxW) { s = (s * maxW) / w; g.font = `800 ${s}px DxSora`; w = g.measureText(str).width; }
  const m = g.measureText(str);
  const asc = m.actualBoundingBoxAscent, desc = m.actualBoundingBoxDescent;
  const by = y + (asc - desc) / 2; // baseline that centres the ink
  const x0 = x - w / 2;
  g.textBaseline = "alphabetic";
  // depth
  for (let i = 3; i >= 1; i--) {
    g.fillStyle = rgba(p.deep, 0.95);
    g.fillText(str, x0, by + i * 0.6);
  }
  glow(g, p, k, () => {
    g.fillStyle = face(g, p, by - asc, by + desc);
    g.fillText(str, x0, by);
  });
  if (opts.outline !== false) {
    g.lineWidth = 0.7;
    g.strokeStyle = "rgba(255,255,255,0.22)";
    g.strokeText(str, x0, by);
  }
  return { size: s, w, asc, desc, by };
}

// A four-pointed sparkle at (x, y), radius r, opacity a.
function sparkle(g, x, y, r, a, color = "#FFFFFF") {
  if (a <= 0.01 || r <= 0.05) return;
  g.save();
  g.globalAlpha = clamp(a);
  g.translate(x, y);
  g.shadowColor = "rgba(255,255,255,0.9)";
  g.shadowBlur = 4;
  g.beginPath();
  g.moveTo(0, -r);
  g.quadraticCurveTo(0, 0, r, 0);
  g.quadraticCurveTo(0, 0, 0, r);
  g.quadraticCurveTo(0, 0, -r, 0);
  g.quadraticCurveTo(0, 0, 0, -r);
  g.closePath();
  g.fillStyle = color;
  g.fill();
  g.restore();
}

// A twinkle: a sparkle that appears and goes, peaking at c.
const twinkle = (g, x, y, r, t, c, w = 0.07) => { const k = bump(t, c, w); sparkle(g, x, y, r * k, k); };

module.exports = {
  TAU, PAL, clamp, smooth, win, bump, wave, lerp, rr, rgba, linear, radial, face, diag,
  TILE, tilePath, tileBack, tileFront, glow, strokeIcon, fillIcon, label, sparkle, twinkle,
};
