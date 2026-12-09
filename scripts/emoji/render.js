#!/usr/bin/env node
// Renders the Dexvra premium emoji pack (scripts/emoji/emoji.js) into Telegram
// video emoji: one 100×100 WebM (VP9 with alpha, no audio, 30 fps, a 2-second
// loop) per emoji in public/brand/emoji, and the manifest beside them.
//
//   node scripts/emoji/render.js                     the whole pack
//   node scripts/emoji/render.js --only n1,fire      some of it
//   node scripts/emoji/render.js --sheet FILE.png    also a contact sheet (frame 0 of each, labelled)
//   node scripts/emoji/render.js --preview FILE.mp4  also every emoji playing at once, in a grid
//   node scripts/emoji/render.js --upload DIR        also the pack in upload order (001_n1.webm …)
//   node scripts/emoji/render.js --manifest-only     the manifest alone (an emoji's character changed, not its picture)
//   node scripts/emoji/render.js --look FILE.png --at 0,0.35
//                                                    no encode: a sheet of every emoji at those loop
//                                                    positions, enlarged, to LOOK at a change
//
// Drawn with @napi-rs/canvas (the copy bot/ ships, so nothing new to install)
// at four times the size and stepped down, which is what keeps a 5-unit stroke
// clean at 100 pixels. Encoded with an ffmpeg that has libvpx-vp9 (FFMPEG_PATH,
// else the one on PATH).
//
// WHAT TELEGRAM TAKES for a video emoji: exactly 100×100, at most 3 seconds, at
// most 30 frames a second, VP9, no audio — and at most 64 KB. (Telegram's page
// says 256 KB for video stickers; for custom EMOJI this repo has already been
// refused past 64 KB — bot/src/tokenEmoji.js records STICKER_VIDEO_BIG.) The
// encode searches for the best quality inside BUDGET.

const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFile, execFileSync } = require("child_process");

const ROOT = path.join(__dirname, "..", "..");
const { C, frame, loadChains, loadFaces, PX } = require("./draw");
const { renderFaces } = require("./face");
const { ALL, PACKS } = require("./emoji");

const FPS = 30;
const SECONDS = 2;
const FRAMES = FPS * SECONDS;
const BUDGET = 64_000;   // under 64 KB whichever way it is counted

const argv = process.argv.slice(2);
const opt = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : null; };
const ONLY = opt("--only") ? new Set(opt("--only").split(",")) : null;
const OUT = path.resolve(opt("--out") || path.join(ROOT, "public", "brand", "emoji"));
const SHEET = opt("--sheet");
const PREVIEW = opt("--preview");
const UPLOAD = opt("--upload");
const LOOK = opt("--look");
const AT = (opt("--at") || "0").split(",").map(Number);
const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";

const ff = (args) => execFileSync(FFMPEG, ["-y", "-loglevel", "error", ...args], { stdio: ["ignore", "inherit", "inherit"] });
const ffAsync = (args) => new Promise((resolve, reject) => execFile(FFMPEG, ["-y", "-loglevel", "error", ...args], (err) => (err ? reject(err) : resolve())));
const CODEC = (deadline) => ["-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p", "-b:v", "0", "-deadline", deadline, "-cpu-used", "0", "-auto-alt-ref", "0", "-an"];

// Two passes (the first measures the frames, the second spends the bytes where
// they are needed) at the best quality that fits BUDGET. Everything for one
// emoji lives in its own frame folder, so several encode at once.
async function encode(dir, out) {
  const input = ["-framerate", String(FPS), "-i", path.join(dir, "%03d.png")];
  const log = path.join(dir, "pass");
  await ffAsync([...input, ...CODEC("good"), "-crf", "20", "-pass", "1", "-passlogfile", log, "-f", "null", os.devNull]);
  const tmp = path.join(dir, "try.webm");
  const at = async (crf) => {
    await ffAsync([...input, ...CODEC("best"), "-metadata:s:v:0", "alpha_mode=1", "-fflags", "+bitexact", "-flags:v", "+bitexact",
      "-crf", String(crf), "-pass", "2", "-passlogfile", log, tmp]);
    return fs.statSync(tmp).size;
  };
  // the lowest crf (the best quality) that fits; size falls as crf rises. At
  // 100px nearly every emoji fits at the top of the range, so that is tried
  // first and the search only runs for one that does not.
  let lo = 4, hi = 50, best = null;
  { const size = await at(lo); if (size <= BUDGET) { best = { crf: lo, size }; fs.copyFileSync(tmp, out); hi = lo - 1; } else lo += 1; }
  while (lo <= hi) {
    const crf = (lo + hi) >> 1;
    const size = await at(crf);
    if (size <= BUDGET) { best = { crf, size }; fs.copyFileSync(tmp, out); hi = crf - 1; } else lo = crf + 1;
  }
  for (const f of fs.readdirSync(dir)) if (f.startsWith("pass") || f === "try.webm") fs.rmSync(path.join(dir, f), { force: true });
  if (!best) throw new Error(`${path.basename(out)}: no quality fits ${BUDGET} bytes`);
  return best;
}

async function main() {
  const t0 = Date.now();
  // the manifest alone (an emoji's character or label changed, its picture did not)
  if (argv.includes("--manifest-only")) { writeManifest(); return console.log(`  manifest → ${path.join(OUT, "manifest.json")}`); }
  const list = ALL.filter((e) => !ONLY || ONLY.has(e.id));
  if (!list.length) throw new Error("nothing to render");
  // the Dexbot faces need their 3D frames first (a Chromium, once; then cached)
  const faces = list.filter((e) => e.face).map((e) => e.id);
  if (faces.length) await renderFaces(faces, { workers: Math.max(1, Math.min(4, Number(opt("--workers")) || 2)) });
  const A = { chains: await loadChains(), faces: await loadFaces() };
  if (LOOK) return look(list, A);
  fs.mkdirSync(OUT, { recursive: true });
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "dexvra-emoji-"));
  const results = [];
  for (const e of list) {
    const dir = path.join(work, e.id);
    fs.mkdirSync(dir);
    for (let i = 0; i < FRAMES; i++) {
      fs.writeFileSync(path.join(dir, `${String(i).padStart(3, "0")}.png`), frame(e, i / FRAMES, A).toBuffer("image/png"));
    }
    results.push({ e, dir });
  }
  // encoded a core at a time (--jobs N to change it)
  const jobs = Math.max(1, Number(opt("--jobs")) || os.cpus().length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(jobs, results.length) }, async () => {
    while (next < results.length) {
      const r = results[next++];
      const { crf, size } = await encode(r.dir, path.join(OUT, `${r.e.id}.webm`));
      Object.assign(r, { crf, size });
      console.log(`  ${r.e.id.padEnd(16)} ${(size / 1024).toFixed(1).padStart(5)} KB  crf ${crf}`);
    }
  }));

  if (!ONLY) writeManifest();
  if (SHEET) await sheet(results, SHEET);
  if (PREVIEW) await preview(results, PREVIEW, work);
  if (UPLOAD) upload(results, UPLOAD);
  fs.rmSync(work, { recursive: true, force: true });
  console.log(`${results.length} emoji in ${((Date.now() - t0) / 1000).toFixed(0)}s → ${OUT}`);
}

// A sheet of every emoji at each loop position asked for, drawn at 2× (the
// size Telegram's picker shows them on a phone), on the chat's dark background.
async function look(list, A) {
  const cols = 12, cell = 220;
  for (const t of AT) {
    const rows = Math.ceil(list.length / cols);
    const c = C.createCanvas(cols * cell, rows * cell);
    const g = c.getContext("2d");
    g.fillStyle = "#0E1621";
    g.fillRect(0, 0, c.width, c.height);
    for (const [i, e] of list.entries()) {
      const f = frame(e, t, A);
      g.imageSmoothingQuality = "high";
      g.drawImage(f, (i % cols) * cell + 10, Math.floor(i / cols) * cell + 10, 200, 200);
    }
    const file = AT.length > 1 ? path.resolve(LOOK).replace(/\.png$/, `-${t}.png`) : path.resolve(LOOK);
    fs.writeFileSync(file, c.toBuffer("image/png"));
    console.log(`  look ${t} → ${file}`);
  }
}

// The manifest has one writer, and it lists every emoji in the table.
function writeManifest() {
  const m = {
    pack: "Dexvra",
    source: "scripts/emoji",
    video: { format: "webm", codec: "vp9", alpha: true, px: PX, fps: FPS, seconds: SECONDS, maxBytes: BUDGET },
    // Telegram takes at most 200 emoji in one set, so the pack is uploaded as more than one (emoji.js PACKS)
    sets: PACKS.map((p) => ({ ...p, count: ALL.filter((e) => e.pack === p.n).length })),
    emoji: ALL.map((e, i) => ({ n: i + 1, id: e.id, set: e.pack, group: e.group, label: e.label, emoji: e.emoji, use: e.use, file: `${e.id}.webm` })),
  };
  fs.writeFileSync(path.join(OUT, "manifest.json"), JSON.stringify(m, null, 2) + "\n");
}

// Frame 0 of each, on the chat's dark background, labelled.
async function sheet(results, file) {
  const cols = 12, cell = 128, lab = 18, head = 70;
  const rows = Math.ceil(results.length / cols);
  const c = C.createCanvas(cols * cell, head + rows * (cell + lab));
  const g = c.getContext("2d");
  g.fillStyle = "#0E1621";
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = "#E8F2FF";
  g.font = "800 26px DxSora";
  g.fillText("Dexvra premium emoji", 24, 44);
  for (const [i, r] of results.entries()) {
    const x = (i % cols) * cell, y = head + Math.floor(i / cols) * (cell + lab);
    const img = await C.loadImage(path.join(r.dir, "000.png"));
    g.drawImage(img, x + 14, y + 4, 100, 100);
    g.fillStyle = "#8FA3BF";
    g.font = "600 12px DxSora";
    const s = `${i + 1}. ${r.e.id}`;
    g.fillText(s, x + cell / 2 - g.measureText(s).width / 2, y + 120);
  }
  fs.writeFileSync(path.resolve(file), c.toBuffer("image/png"));
  console.log(`  sheet → ${file}`);
}

// Every emoji playing at once, three loops.
async function preview(results, file, work) {
  const cols = 12, cell = 128, head = 70;
  const rows = Math.ceil(results.length / cols);
  const W = cols * cell, H = head + rows * cell;
  const dir = path.join(work, "_grid");
  fs.mkdirSync(dir);
  const c = C.createCanvas(W, H + (H % 2)); // one canvas for every frame (see draw.js)
  const g = c.getContext("2d");
  for (let f = 0; f < FRAMES; f++) {
    g.fillStyle = "#0E1621";
    g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = "#E8F2FF";
    g.font = "800 26px DxSora";
    g.fillText("Dexvra premium emoji", 24, 44);
    for (const [i, r] of results.entries()) {
      const img = await C.loadImage(path.join(r.dir, `${String(f).padStart(3, "0")}.png`));
      g.drawImage(img, (i % cols) * cell + 6, head + Math.floor(i / cols) * cell + 6, 116, 116);
    }
    fs.writeFileSync(path.join(dir, `${String(f).padStart(3, "0")}.png`), c.toBuffer("image/png"));
  }
  ff(["-stream_loop", "2", "-framerate", String(FPS), "-i", path.join(dir, "%03d.png"),
    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18", "-movflags", "+faststart", path.resolve(file)]);
  console.log(`  preview → ${file}`);
}

// The pack in the order it is uploaded, numbered, so @Stickers gets them in
// the order of the manifest.
// One folder per Telegram set (emoji.js PACKS), each file named with the
// emoji's number in the whole pack, so the folders sort in upload order and the
// numbers are the ones the usage map gives.
function upload(results, dir) {
  for (const r of results) {
    const p = PACKS.find((x) => x.n === r.e.pack);
    const sub = path.join(dir, `set${p.n}-${p.short}`);
    fs.mkdirSync(sub, { recursive: true });
    const n = ALL.indexOf(r.e) + 1;
    fs.copyFileSync(path.join(OUT, `${r.e.id}.webm`), path.join(sub, `${String(n).padStart(3, "0")}_${r.e.id}.webm`));
  }
}

main().catch((err) => { console.error(err); process.exit(1); });
