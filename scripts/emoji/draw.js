// One frame of one emoji: the tile, the glyph, the glass in front of it.
//
// Its own module so the test can render frames (to check that a loop's end is
// its start) without running the renderer. Needs @napi-rs/canvas — the copy
// bot/ ships.
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..", "..");
const C = require(path.join(ROOT, "bot", "node_modules", "@napi-rs", "canvas"));
const K = require("./kit");
const { CHAIN_IDS } = require("./emoji");

const PX = 100;          // what ships
const SS = 4;            // drawn at four times that

C.GlobalFonts.registerFromPath(path.join(ROOT, "bot", "assets", "fonts", "Sora-800.ttf"), "DxSora");

// The chains' marks, loaded at 512px: an SVG loaded at its own 24px and drawn
// at 54 is a blur.
async function loadChains() {
  const out = {};
  for (const id of CHAIN_IDS) {
    let svg = fs.readFileSync(path.join(ROOT, "public", "chains", `${id}.svg`), "utf8");
    svg = svg.replace(/<svg([^>]*?)\swidth="[^"]*"/, "<svg$1").replace(/<svg([^>]*?)\sheight="[^"]*"/, "<svg$1").replace(/<svg/, '<svg width="512" height="512"');
    out[id] = await C.loadImage(Buffer.from(svg));
  }
  return out;
}

// One frame of one emoji, at PX.
// opts.shine === false leaves the shine out (the test does, to see whether the
// GLYPH moves — the shine crosses every emoji).
//
// ⚠️ The canvases are made ONCE and reused: a canvas holds native memory the
// garbage collector does not see, and three new ones per frame over a whole
// pack (139 emoji × 60 frames) ran the box out of memory. So the canvas
// returned is only good until the next call — read it (toBuffer,
// getImageData, drawImage) before asking for another frame.
const steps = [];
for (let s = PX * SS; s >= PX; s /= 2) {
  const c = C.createCanvas(s, s);
  const cg = c.getContext("2d");
  cg.imageSmoothingEnabled = true;
  cg.imageSmoothingQuality = "high";
  steps.push({ c, cg, s });
}
function frame(e, t, A, opts = {}) {
  const { cg: g } = steps[0];
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, PX * SS, PX * SS);
  g.save();
  g.scale(SS, SS);
  // an emoji with tile: false is drawn bare (the raid card's bar segments,
  // which sit side by side and must read as one bar)
  if (e.tile !== false) K.tileBack(g, e.pal, t);
  g.save();
  e.draw(g, t, A);
  g.restore();
  if (e.tile !== false) K.tileFront(g, e.pal, t, { shine: opts.shine });
  g.restore();
  // stepped down by halves: each step averages four pixels, so nothing aliases
  for (let i = 1; i < steps.length; i++) {
    const { cg, s } = steps[i];
    cg.clearRect(0, 0, s, s);
    cg.drawImage(steps[i - 1].c, 0, 0, s, s);
  }
  return steps[steps.length - 1].c;
}

// The Dexbot faces' frames (scripts/emoji/face.js), decoded — only for the
// faces whose frames have been rendered.
const loadFaces = () => require("./face").loadFaces(C);

module.exports = { C, frame, loadChains, loadFaces, PX, SS };
