#!/usr/bin/env node
// Renders the DexVote videos.
//
//   intro (default, 1800x782, 8s): a 3D Dexvra diamond assembles from its facets,
//     becomes the DexVote logo, then a glass token card (logo, $TICKER, name · chain)
//     slides in and its "Dexvote" button gets pressed.
//   activated (1080x1080, 5s loop, no audio so Telegram plays it as a GIF): a switch
//     whose knob is a transparent 3D Dexvra diamond rolls on, then "ACTIVATED" (for $TICKER).
//   vote (1080x1080, 4s loop, no audio): the media of every vote post. A 3D Dexvra diamond
//     drops in with a shockwave, "+1" floats up, then the DexVote wordmark and a NEW VOTE pill.
//
//   node video/render.js --logo ./logo.png --ticker PTY --name "Pitaya" --chain Solana --out dexvote-PTY.mp4
//   node video/render.js --scene activated --logo ./logo.png --ticker PTY --out activated-PTY.mp4
//   node video/render.js --scene activated --out activated.mp4          (no token)
//   node video/render.js --scene vote --out server/assets/vote.mp4      (old generic vote clip)
//   node video/render.js --scene brand --gif --out server/assets/vote.mp4
//     the generic vote clip: the intro's opening (diamond → DexVote logo), held,
//     so a vote without its own video still shows the same DexVote intro
//
// Options:
//   --scene    intro | brand | activated | vote (default intro)
//   --until    stop the scene at this second (brand: 3.8)
//   --hold     then hold that frame this many seconds (brand: 2.2)
//   --logo     path or http(s) URL of the token logo (square works best)
//   --ticker   token symbol, with or without the leading $
//   --name     token name shown under the ticker (optional)
//   --chain    chain shown under the ticker, e.g. Solana (optional)
//   --out      output .mp4 (default dexvote-<TICKER>.mp4)
//   --fps      frames per second (default 30; 60 is smoother but some phones refuse it)
//   --scale    render scale (default 1)
//   --size     output width in px (GIF-like scenes default to 720: Telegram downloads a GIF whole
//              before it plays, and a 1080px file at high bitrate stutters and starts late on phones)
//   --still    also write a PNG of the last frame next to the video
//   --gif      no audio track, light encode, so Telegram's sendAnimation plays it as a looping GIF
//              (the bot renders the intro this way as the per-token vote video)
//
// Needs Playwright with Chromium and ffmpeg (libx264) on PATH.
"use strict";
const path = require("path");
const fs = require("fs");
const { spawn } = require("child_process");

function args() {
  const a = process.argv.slice(2), o = {};
  for (let i = 0; i < a.length; i++) {
    if (!a[i].startsWith("--")) continue;
    const k = a[i].slice(2), v = a[i + 1];
    if (v === undefined || v.startsWith("--")) o[k] = true; else { o[k] = v; i++; }
  }
  return o;
}

async function logoDataUrl(src) {
  let buf, type;
  if (/^https?:\/\//i.test(src)) {
    const r = await fetch(src);
    if (!r.ok) throw new Error(`logo download failed: HTTP ${r.status}`);
    buf = Buffer.from(await r.arrayBuffer());
    type = (r.headers.get("content-type") || "").split(";")[0];
  } else {
    buf = fs.readFileSync(src);
  }
  if (!type || !type.startsWith("image/")) {
    const ext = path.extname(src).toLowerCase();
    type = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".svg": "image/svg+xml" }[ext] || "image/png";
  }
  return `data:${type};base64,${buf.toString("base64")}`;
}

async function main() {
  const o = args();
  const brand = o.scene === "brand"; // the intro scene, no token, cut at the logo and held
  const scene = ["activated", "vote"].includes(o.scene) ? o.scene : "intro";
  if (scene === "intro" && !brand ? !o.logo || !o.ticker : o.logo && !o.ticker) {
    console.error("usage: node video/render.js [--scene intro|activated|vote] --logo <file|url> --ticker <SYMBOL> [--out file.mp4] [--fps 30]");
    process.exit(2);
  }
  const ticker = o.ticker && o.ticker !== true ? "$" + String(o.ticker).replace(/^\$+/, "").toUpperCase() : "";
  const fps = Number(o.fps) || 30;
  const scale = Number(o.scale) || 1;
  const out = path.resolve(o.out || `${brand ? "brand" : scene === "intro" ? "dexvote" : scene}${ticker ? "-" + ticker.slice(1) : ""}.mp4`);

  const { chromium } = require("playwright");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1800, height: 782 }, deviceScaleFactor: scale });
    await page.goto("file://" + path.join(__dirname, { intro: "scene.html", activated: "scene-activated.html", vote: "scene-vote.html" }[scene]));
    const { w: W, h: H } = await page.evaluate(() => window.SIZE || { w: 1800, h: 782 });
    const gifLike = o.gif === true || brand || (await page.evaluate(() => !!window.GIFLIKE));
    await page.setViewportSize({ width: W, height: H });
    await page.evaluate((p) => window.setup(p), {
      // A logo that will not download costs the logo, not the video.
      logo: o.logo ? await logoDataUrl(o.logo).catch((e) => (console.error(`logo skipped: ${e.message}`), "")) : "",
      ticker,
      name: typeof o.name === "string" ? o.name : "",
      chain: typeof o.chain === "string" ? o.chain : "",
    });
    const DUR = await page.evaluate(() => window.DURATION);
    const until = Math.min(DUR, Number(o.until) || (brand ? 3.8 : DUR));
    const holdFrames = Math.round((Number(o.hold) || (brand ? 2.2 : 0)) * fps);
    const frames = Math.round(until * fps) + holdFrames;

    // GIF-like loops are played inline by Telegram: keep them light (720px, ~1 Mbps cap, short GOP).
    const outW = Number(o.size) || (gifLike && scale === 1 ? (W === H ? 720 : 960) : W * scale);
    const outH = Math.round((outW * H) / W / 2) * 2;
    const light = gifLike && outW <= 960;
    const ff = spawn("ffmpeg", [
      "-y", "-loglevel", "error",
      "-f", "image2pipe", "-framerate", String(fps), "-c:v", "png", "-i", "-",
      // intro: a silent audio track, as some players will not open an MP4 without one;
      // GIF-like scenes: no audio, so Telegram's sendAnimation loops it like a GIF
      ...(gifLike ? [] : ["-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo"]),
      // Main profile, the level the size and frame rate need: plays on phones, browsers and Telegram
      "-c:v", "libx264", "-profile:v", "main", "-level:v", scale > 1 ? "5.1" : fps > 30 ? "4.2" : light ? "3.1" : "4.0",
      "-preset", "slow", "-crf", light ? "24" : "18", "-pix_fmt", "yuv420p",
      ...(light ? ["-maxrate", "1200k", "-bufsize", "2400k", "-g", String(fps), "-tune", "animation"] : []),
      ...(gifLike ? ["-an"] : ["-c:a", "aac", "-b:a", "64k", "-shortest"]),
      "-vf", `scale=${outW}:${outH}:flags=lanczos`,
      "-movflags", "+faststart", out,
    ], { stdio: ["pipe", "inherit", "inherit"] });
    const done = new Promise((res, rej) => ff.on("close", (c) => (c === 0 ? res() : rej(new Error("ffmpeg exited " + c)))));

    for (let i = 0; i < frames; i++) {
      await page.evaluate((t) => window.render(t), Math.min(i / fps, until));
      const png = await page.screenshot({ type: "png" });
      if (!ff.stdin.write(png)) await new Promise((r) => ff.stdin.once("drain", r));
      if (i % fps === 0) process.stdout.write(`\rframe ${i}/${frames}`);
    }
    ff.stdin.end();
    await done;
    if (o.still) {
      await page.evaluate((t) => window.render(t), DUR - 0.01);
      await page.screenshot({ path: out.replace(/\.mp4$/i, "") + ".png" });
    }
    console.log(`\rwrote ${out} (${frames} frames @ ${fps}fps)`);
  } finally {
    await browser.close();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
