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
function frame(e, t, A, opts = {}) {
  const big = C.createCanvas(PX * SS, PX * SS);
  const g = big.getContext("2d");
  g.scale(SS, SS);
  K.tileBack(g, e.pal, t);
  g.save();
  e.draw(g, t, A);
  g.restore();
  K.tileFront(g, e.pal, t, { shine: opts.shine });
  // stepped down by halves: each step averages four pixels, so nothing aliases
  let src = big;
  for (let s = (PX * SS) / 2; s >= PX; s /= 2) {
    const c = C.createCanvas(s, s);
    const cg = c.getContext("2d");
    cg.imageSmoothingEnabled = true;
    cg.imageSmoothingQuality = "high";
    cg.drawImage(src, 0, 0, s, s);
    src = c;
  }
  return src;
}

module.exports = { C, frame, loadChains, PX, SS };
