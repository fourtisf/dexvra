// The pack's manifest has ONE writer.
//
// Two scripts render into public/brand/mascot — the stills (render-pack.js)
// and the animated stickers (render-anim.js) — and each of them used to be
// able to write "the manifest" from what it alone knew. Whichever ran last
// would then drop the other's half. So the manifest is composed HERE, from the
// pose table, and both scripts end by calling write(): it lists a file for
// every pose the table says should have one, and src/lib/mascotPack.test.ts
// fails on any listed file that was never rendered.
const fs = require("fs");
const path = require("path");
const { POSES, stickerPoses } = require("./dexbot");
const { ANIMS, loopSeconds } = require("./motion");

// What Telegram takes. A static sticker is a 512px PNG of at most 512 KB; a
// video sticker is a WebM (VP9, alpha allowed, no audio), 512px on its longer
// side, at most 3 seconds, at most 30 frames a second and at most 256 KB.
const STICKER_PX = 512;
const VIDEO = { px: 512, fps: 30, maxSeconds: 3, maxBytes: 256 * 1024 };

function build() {
  const names = stickerPoses();
  return {
    mascot: "Dexbot",
    finish: "midnight",
    source: "scripts/mascot",
    hero: "dexbot-hero.jpg",
    body: "dexbot.png",
    avatar: "dexbot-avatar.png",
    stickerPx: STICKER_PX,
    animated: { format: "webm", codec: "vp9", alpha: true, px: VIDEO.px, fps: VIDEO.fps },
    poses: names.map((n) => ({
      id: n, label: POSES[n].label, use: POSES[n].note,
      sticker: `stickers/dexbot-${n}.png`, image: `poses/dexbot-${n}.webp`,
      ...(ANIMS[n] ? { animated: `animated/dexbot-${n}.webm`, seconds: loopSeconds(n), caption: ANIMS[n].caption.text } : {}),
    })),
  };
}

function write(outDir) {
  fs.writeFileSync(path.join(outDir, "manifest.json"), JSON.stringify(build(), null, 2) + "\n");
}

module.exports = { STICKER_PX, VIDEO, build, write };
