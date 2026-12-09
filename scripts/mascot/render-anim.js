#!/usr/bin/env node
// Renders the Dexbot ANIMATED stickers into public/brand/mascot/animated.
//
//   npm run mascot:animate                    every sticker (about twenty-five minutes on four cores)
//   npm run mascot:animate -- --pose hello    one pose only (several: hello,sad)
//   npm run mascot:animate -- --draft         half the frames, small: to LOOK at a motion
//                                             (written to the temp folder, never into the pack)
//   npm run mascot:animate -- --frames DIR    keep the PNG frames in the folder DIR
//   npm run mascot:animate -- --frames-only   stop after the frames (with --frames): nothing is encoded
//   npm run mascot:animate -- --encode-only   encode the frames already in --frames DIR: nothing is rendered
//   npm run mascot:animate -- --cache DIR     where the marched passes are kept (default: the temp folder)
//   npm run mascot:animate -- --workers N     browsers rendering side by side (default: one per CPU, at most 4)
//
// The march (the 3D render of a pose) is the slow part, and it is kept: a frame
// whose pose was marched before is composited from the kept passes. So changing
// a caption or an effect re-renders in seconds, and only a changed POSE is
// marched again.
//
// A Telegram video sticker is a WebM (VP9 with an alpha channel, no audio),
// 512px, at most 3 seconds, at most 30 frames a second and at most 256 KB.
// Each one here is the same pose as its still, asked for at every phase of one
// loop (dexbot.js `frameAt`), so the moving robot and the still one are the
// same robot.
//
// The size limit is the hard part: it is a property of the picture, not of a
// setting, so the quality is SEARCHED for. Every sticker is encoded at the
// best quality that still fits, and one that cannot be made to fit fails the
// run rather than being written too large for Telegram to take.
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const { render, stickerPoses } = require("./dexbot");
const { ANIMS, loopSeconds } = require("./motion");
const manifest = require("./manifest");

const argv = process.argv.slice(2);
const flag = (k) => argv.includes(`--${k}`);
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : d; };

const OUT = path.resolve(opt("out", path.join(__dirname, "..", "..", "public", "brand", "mascot")));
const DRAFT = flag("draft");
const KEEP = opt("frames", "");
const ENCODE_ONLY = flag("encode-only");
if (ENCODE_ONLY && !KEEP) { console.error("--encode-only encodes the frames in --frames DIR: name the folder"); process.exit(1); }
const CACHE = path.resolve(opt("cache", path.join(os.tmpdir(), "dexbot-march-cache")));
const only = opt("pose", "");
// One browser draws on ONE core: SwiftShader does not spread a draw across
// them, so a single render left three of four cores idle and took twice as
// long as it needed to. Frames are independent, so each worker is its own
// browser with its own share of them (the march cache is shared: a pass is
// written under a temporary name and renamed).
const WORKERS = Math.max(1, Math.min(Number(opt("workers", 0)) || Math.min(os.cpus().length, 4), 8));
for (const n of only ? only.split(",") : []) {
  if (!ANIMS[n]) { console.error(`no animation for: ${n} — the animated poses are: ${Object.keys(ANIMS).join(", ")}`); process.exit(1); }
}
const names = stickerPoses().filter((n) => ANIMS[n] && (!only || only.split(",").includes(n)));

const { VIDEO } = manifest;
const FPS = DRAFT ? 15 : VIDEO.fps;
const PX = DRAFT ? 256 : VIDEO.px;
// Under the limit whichever way "256 KB" is read: 256,000 bytes or 262,144.
// (It was 250,000: a margin that cost every sticker 2% of its bytes for
// nothing, and the size is the only thing that limits the picture.)
const BUDGET = 255_000;

// FFMPEG_PATH wins; otherwise the build the bot already ships; otherwise PATH.
function ffmpegPath() {
  if (process.env.FFMPEG_PATH) return process.env.FFMPEG_PATH;
  try { return require(path.join(__dirname, "..", "..", "bot", "node_modules", "@ffmpeg-installer", "ffmpeg")).path; } catch { return "ffmpeg"; }
}
const FFMPEG = ffmpegPath();

const framesRoot = KEEP ? path.resolve(KEEP) : fs.mkdtempSync(path.join(os.tmpdir(), "dexbot-anim-"));
const frameCount = (n) => Math.round(loopSeconds(n) * FPS);
const frameFile = (n, i) => path.join(framesRoot, n, `${String(i).padStart(3, "0")}.png`);

const ff = (args) => execFileSync(FFMPEG, ["-y", "-loglevel", "error", ...args], { stdio: ["ignore", "inherit", "inherit"] });
const input = (name) => ["-framerate", String(FPS), "-i", path.join(framesRoot, name, "%03d.png")];
// The file that ships is encoded at "best", not "good": measured on LFG (the
// busiest sticker) at the same quality setting, it came out smaller AND sharper
// (29.47 dB against 29.34, 1% fewer bytes), so it often fits a step lower.
// "best" is about three times slower, so the SEARCH runs at "good" and only the
// final one or two encodes are "best" (eleven minutes a sticker searched at
// "best" throughout). (Measured and NOT taken: an alternate reference frame,
// and a target bitrate instead of a quality setting — at the same size the
// first was no better and the second was 1.4 dB worse.)
const CODEC = (deadline) => [
  "-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p", "-b:v", "0", "-deadline", deadline, "-cpu-used", "0",
  // an alternate reference frame is one the alpha plane cannot follow
  "-auto-alt-ref", "0", "-an",
];

// Two passes: the first only measures the frames, and the second spends the
// bytes where that says they are needed. Measured on the first sticker, the
// same picture quality came out a quarter smaller than in one pass — and under
// a fixed 256 KB that is a quarter more quality. The first pass does not
// depend on the quality asked for, so ONE serves every quality tried.
const firstPass = (name, log) => ff([...input(name), ...CODEC("good"), "-crf", "30", "-pass", "1", "-passlogfile", log, "-f", "null", os.devNull]);
// crf: libvpx's quality dial — lower is better, and larger
function encode(name, crf, log, out, deadline = "good") {
  ff([
    ...input(name), ...CODEC(deadline), "-metadata:s:v:0", "alpha_mode=1",
    // no random ids or dates in the container: the same frames give the same file
    "-fflags", "+bitexact", "-flags:v", "+bitexact",
    "-crf", String(crf), "-pass", "2", "-passlogfile", log, out,
  ]);
  return fs.statSync(out).size;
}

// The best quality that fits. Size falls as crf rises, so this is a bisection
// for the lowest crf whose file is inside the budget.
function encodeToFit(name, out) {
  const log = path.join(framesRoot, `${name}.pass`);
  const tmp = out + ".try.webm";
  firstPass(name, log);
  let lo = 16, hi = 56, best = null;
  while (lo <= hi) {
    const crf = (lo + hi) >> 1;
    const size = encode(name, crf, log, tmp);
    if (size <= BUDGET) { best = { crf, size }; fs.copyFileSync(tmp, out); hi = crf - 1; } else lo = crf + 1;
  }
  // then the shipping encode at "best": a step lower if that fits (it is the
  // smaller of the two), else at the step the search found
  if (best) {
    for (const crf of [best.crf - 1, best.crf]) {
      const size = encode(name, crf, log, tmp, "best");
      if (size <= BUDGET) { best = { crf, size, deadline: "best" }; fs.copyFileSync(tmp, out); break; }
    }
  }
  fs.rmSync(tmp, { force: true });
  for (const f of fs.readdirSync(framesRoot)) if (f.startsWith(`${name}.pass`)) fs.rmSync(path.join(framesRoot, f), { force: true });
  if (!best) throw new Error(`${name}: no quality fits ${BUDGET} bytes — the motion is too busy for a Telegram video sticker`);
  return best;
}

(async () => {
  const t0 = Date.now();
  const jobs = [];
  for (const n of names) {
    fs.mkdirSync(path.join(framesRoot, n), { recursive: true });
    const N = frameCount(n);
    if (ENCODE_ONLY) {
      // the frames on disk must be this loop's frames, every one of them: a folder
      // left from an older, shorter loop would encode a sticker that skips
      const have = fs.readdirSync(path.join(framesRoot, n)).filter((f) => /^\d{3}\.png$/.test(f)).length;
      if (have !== N) { console.error(`${n}: ${have} frame(s) in ${path.join(framesRoot, n)}, and its loop has ${N}`); process.exit(1); }
      continue;
    }
    for (let i = 0; i < N; i++) {
      jobs.push({
        name: `${n} ${i + 1}/${N}`, pose: n, u: i / N, index: i, kind: "sticker",
        w: PX, aa: DRAFT ? 1 : 2, tile: 256, emisScale: 0.5, maskScale: 2, markOutline: true,
      });
    }
  }
  const total = names.reduce((s, n) => s + frameCount(n), 0);
  console.log(`${names.length} sticker(s), ${total} frame(s) at ${PX}px, ${FPS} fps${DRAFT ? "  (draft)" : ""} — ${jobs.length} to render on ${WORKERS} worker(s)`);
  let done = 0;
  if (jobs.length) {
    const shares = Array.from({ length: WORKERS }, (_, w) => jobs.filter((_, i) => i % WORKERS === w)).filter((s) => s.length);
    await Promise.all(shares.map((share) => render(share, {
      cache: CACHE,
      log: (m) => { if (m.startsWith("marched")) console.log("  " + m); },
      each: ({ buffer, job }) => {
        fs.writeFileSync(frameFile(job.pose, job.index), buffer);
        if (++done % 24 === 0 || done === jobs.length) console.log(`  rendered ${done}/${jobs.length}  (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
      },
    })));
  }

  // A draft is for looking at, and the pack's test fails on any file in
  // animated/ that the manifest does not list: a draft never lands there.
  if (flag("frames-only")) { console.log(`frames in ${framesRoot} — nothing encoded`); return; }
  const dir = DRAFT && !opt("out", "") ? path.join(os.tmpdir(), "dexbot-anim-draft") : path.join(OUT, "animated");
  fs.mkdirSync(dir, { recursive: true });
  for (const n of names) {
    const out = path.join(dir, `dexbot-${n}.webm`);
    const { crf, size } = encodeToFit(n, out);
    console.log(`  ${out}  ${(size / 1024).toFixed(0)} KB  crf ${crf}  ${loopSeconds(n)}s`);
  }

  if (!only && !DRAFT) manifest.write(OUT);
  else console.log("manifest left as it was — it is written by a full, non-draft run only");
  if (!KEEP) fs.rmSync(framesRoot, { recursive: true, force: true });
  console.log(`done in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
})().catch((e) => { console.error(String(e.message || e).slice(0, 4000)); process.exit(1); });
