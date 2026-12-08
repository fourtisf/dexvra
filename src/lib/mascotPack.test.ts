// The Dexbot mascot pack — public/brand/mascot.
//
// Every file in the pack is RENDERED from one model (scripts/mascot/dexbot.frag)
// through one pose table (scripts/mascot/dexbot.js). What can go wrong is
// therefore not the drawing but the pack drifting from its source: a pose added
// to the table and never rendered, a sticker Telegram would refuse, a mode
// number the shader does not implement — each of which fails silently and
// looks like a finished pack.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";

const ROOT = process.cwd();
const DIR = join(ROOT, "public", "brand", "mascot");
const require = createRequire(import.meta.url);
// Loading the table must not need a browser: this suite runs where none is installed.
const { POSES, stickerPoses } = require(join(ROOT, "scripts", "mascot", "dexbot.js"));
const MANIFEST = JSON.parse(readFileSync(join(DIR, "manifest.json"), "utf8"));

const png = (file: string) => {
  const b = readFileSync(join(DIR, file));
  assert.equal(b.subarray(1, 4).toString("latin1"), "PNG", `${file} is not a PNG`);
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20), colourType: b[25], bytes: b.length };
};

test("the manifest lists exactly the sticker poses of the pose table, in its order", () => {
  const ids = MANIFEST.poses.map((p: { id: string }) => p.id);
  assert.deepEqual(ids, stickerPoses(), "a pose was added or removed without re-rendering the pack");
  assert.ok(ids.length >= 8, "the pack has too few poses to be the pack");
  // the still the avatar is cut from is a pose, and deliberately not a sticker
  assert.ok(POSES.idle && POSES.idle.sticker === false);
  assert.ok(!ids.includes("idle"));
});

test("every sticker is something Telegram accepts: a 512px PNG with alpha, at most 512 KB", () => {
  assert.equal(MANIFEST.stickerPx, 512);
  for (const p of MANIFEST.poses) {
    const f = png(p.sticker);
    assert.equal(f.width, 512, `${p.sticker} width`);
    assert.equal(f.height, 512, `${p.sticker} height`);
    assert.equal(f.colourType, 6, `${p.sticker} has no alpha channel — a sticker on a solid square`);
    assert.ok(f.bytes <= 512 * 1024, `${p.sticker} is ${f.bytes} bytes — Telegram refuses a static sticker over 512 KB`);
  }
});

test("every pose has its transparent image, and each names what it is for", () => {
  for (const p of MANIFEST.poses) {
    const b = readFileSync(join(DIR, p.image));
    assert.equal(b.subarray(0, 4).toString("latin1"), "RIFF", `${p.image} is not a WebP`);
    assert.equal(b.subarray(8, 12).toString("latin1"), "WEBP", `${p.image} is not a WebP`);
    assert.ok(p.label && p.use, `${p.id} has no label or use`);
    assert.equal(p.label, POSES[p.id].label);
  }
});

test("the poster, the cut-out and the avatar are there, and are what they claim", () => {
  const hero = readFileSync(join(DIR, MANIFEST.hero));
  assert.equal(hero.readUInt16BE(0), 0xffd8, "the poster is not a JPEG");
  const body = png(MANIFEST.body);
  assert.equal(body.colourType, 6, "the cut-out has no alpha");
  assert.ok(body.width >= 1024);
  const av = png(MANIFEST.avatar);
  assert.equal(av.width, av.height, "an avatar is square");
  assert.ok(av.width >= 640, "Telegram and X both want at least 640px");
});

test("no file in the pack is left over from a pose that no longer exists", () => {
  for (const sub of ["stickers", "poses"]) {
    const want = new Set(MANIFEST.poses.map((p: { sticker: string; image: string }) => (sub === "stickers" ? p.sticker : p.image)));
    const have = require("node:fs").readdirSync(join(DIR, sub)).map((f: string) => `${sub}/${f}`);
    assert.deepEqual(have.sort(), [...want].sort(), `${sub}/ and the manifest disagree`);
  }
  assert.ok(existsSync(join(DIR, "manifest.json")) && statSync(join(DIR, "manifest.json")).size > 0);
});

// A mode number the shader does not implement does not throw: the eye falls
// through to the last branch (crossed eyes), the mouth to the wavy one. A pose
// would render, and render WRONG.
test("every pose asks only for modes the shader implements", () => {
  const frag = readFileSync(join(ROOT, "scripts", "mascot", "dexbot.frag"), "utf8");
  const highest = (name: string) => Math.max(...[...frag.matchAll(new RegExp(`\\b${name} == (\\d+)`, "g"))].map((m) => Number(m[1])));
  // the last branch of each ladder is the fall-through, one past the highest number tested
  const limits = { eye: highest("m") + 1, mouth: highest("uMouth") + 1, screen: highest("uScreen") + 1, hand: 2 };
  assert.ok(limits.eye >= 9 && limits.mouth >= 5 && limits.screen >= 2, `could not read the shader's ladders: ${JSON.stringify(limits)}`);
  for (const [id, p] of Object.entries(POSES) as [string, Record<string, unknown>][]) {
    for (const k of ["eye", "mouth", "screen"] as const) {
      const v = (p[k] ?? 0) as number;
      assert.ok(Number.isInteger(v) && v >= 0 && v <= limits[k], `${id}.${k} = ${v} — the shader has no such mode`);
    }
    for (const h of (p.hand ?? [0, 0]) as number[]) assert.ok([0, 1, 2].includes(h), `${id}.hand = ${h}`);
    for (const arm of (p.arms ?? []) as number[][][]) assert.equal(arm.length, 4, `${id}: an arm is shoulder, elbow, wrist, finger direction`);
  }
});

test("MIDNIGHT is the finish that was chosen, and what an unspecified render gets", () => {
  assert.equal(MANIFEST.finish, "midnight");
  const src = readFileSync(join(ROOT, "scripts", "mascot", "dexbot.js"), "utf8");
  assert.match(src, /finish: job\.finish \?\? 1/, "a render that names no finish must be the Midnight one");
});
