#!/usr/bin/env node
// Renders the Dexbot mascot pack into public/brand/mascot.
//
//   npm run mascot:render                    the whole pack (a few minutes)
//   npm run mascot:render -- --draft         small and fast, to LOOK at a change
//   npm run mascot:render -- --pose alert    one pose only
//   npm run mascot:render -- --only avatar   only the files whose name contains this
//
// Every file in the pack comes from the one model (dexbot.frag) through the
// one pose table (dexbot.js), so a sticker, the avatar and the poster can
// never drift into three slightly different robots. The manifest written at
// the end is what src/lib/mascotPack.test.ts reads.
const fs = require("fs");
const path = require("path");
const { POSES, render, stickerPoses } = require("./dexbot");

const argv = process.argv.slice(2);
const flag = (k) => argv.includes(`--${k}`);
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : d; };

const OUT = path.resolve(opt("out", path.join(__dirname, "..", "..", "public", "brand", "mascot")));
const DRAFT = flag("draft");
const only = opt("pose", "");
const names = stickerPoses().filter((n) => !only || only.split(",").includes(n));
for (const n of only ? only.split(",") : []) {
  if (!POSES[n]) { console.error(`no such pose: ${n} — the poses are: ${Object.keys(POSES).join(", ")}`); process.exit(1); }
}

// Telegram takes a static sticker as a 512px PNG of at most 512 KB.
const STICKER_PX = 512;
const q = (full, draft) => (DRAFT ? draft : full);

const jobs = [
  ...names.map((n) => ({ name: `stickers/dexbot-${n}.png`, pose: n, kind: "sticker", w: q(1024, 512), aa: q(2, 1), size: STICKER_PX })),
  ...names.map((n) => ({ name: `poses/dexbot-${n}.webp`, pose: n, kind: "cutout", marks: true, w: q(1024, 512), aa: q(3, 1), format: "image/webp", quality: 0.92 })),
];
if (!only) {
  jobs.unshift(
    { name: "dexbot-hero.jpg", pose: "hello", kind: "hero", w: q(1400, 560), h: q(1750, 700), aa: q(3, 1), format: "image/jpeg", quality: 0.93 },
    { name: "dexbot.png", pose: "hello", kind: "cutout", w: q(1400, 560), aa: q(3, 1) },
    { name: "dexbot-avatar.png", pose: "idle", kind: "avatar", camera: "avatar", w: q(1280, 640), aa: q(2, 1), size: 640 },
  );
}

const pick = opt("only", "");
if (pick) for (let i = jobs.length - 1; i >= 0; i--) if (!jobs[i].name.includes(pick)) jobs.splice(i, 1);

(async () => {
  const t0 = Date.now();
  console.log(`rendering ${jobs.length} file(s) into ${path.relative(process.cwd(), OUT) || "."}${DRAFT ? "  (draft quality)" : ""}`);
  const done = await render(jobs, { log: (m) => console.log("  " + m) });
  for (const { name, buffer } of done) {
    const f = path.join(OUT, name);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, buffer);
  }
  if (!only && !pick && !DRAFT) {
    const manifest = {
      mascot: "Dexbot",
      finish: "midnight",
      source: "scripts/mascot",
      hero: "dexbot-hero.jpg",
      body: "dexbot.png",
      avatar: "dexbot-avatar.png",
      stickerPx: STICKER_PX,
      poses: names.map((n) => ({
        id: n, label: POSES[n].label, use: POSES[n].note,
        sticker: `stickers/dexbot-${n}.png`, image: `poses/dexbot-${n}.webp`,
      })),
    };
    fs.writeFileSync(path.join(OUT, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  } else {
    console.log("manifest left as it was — it is written by a full, non-draft run only");
  }
  console.log(`done in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
})().catch((e) => { console.error(String(e.message || e).slice(0, 4000)); process.exit(1); });
