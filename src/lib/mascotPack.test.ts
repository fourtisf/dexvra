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
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";

const ROOT = process.cwd();
const DIR = join(ROOT, "public", "brand", "mascot");
const require = createRequire(import.meta.url);
// Loading the table must not need a browser: this suite runs where none is installed.
const { POSES, BASE, ANIMS, stickerPoses, frameAt, loopSeconds } = require(join(ROOT, "scripts", "mascot", "dexbot.js"));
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
  const field = { stickers: "sticker", poses: "image", animated: "animated" } as const;
  for (const sub of ["stickers", "poses", "animated"] as const) {
    const want = new Set(MANIFEST.poses.map((p: Record<string, string>) => p[field[sub]]));
    const have = readdirSync(join(DIR, sub)).map((f: string) => `${sub}/${f}`);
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

// ── the animated stickers ───────────────────────────────────────────────────
//
// A Telegram video sticker is a WebM: VP9, an alpha channel, no audio, 512px,
// at most 3 seconds, at most 30 frames a second, at most 256 KB. A file that
// breaks any of these is not a worse sticker, it is one @Stickers refuses —
// and nothing about a .webm on disk says which it is. So the container is
// READ: Matroska is a tree of (id, size, payload), and the six facts Telegram
// checks are six elements of it.
type El = { id: number; start: number; end: number };
const MASTERS = new Set([0x18538067, 0x1549a966, 0x1654ae6b, 0xae, 0xe0, 0x1f43b675, 0xa0]);
function* elements(b: Buffer, from: number, to: number): Generator<El> {
  let p = from;
  while (p < to) {
    let len = 1;
    while (len <= 4 && !(b[p] & (0x80 >> (len - 1)))) len++;
    let id = 0;
    for (let i = 0; i < len; i++) id = id * 256 + b[p + i];
    p += len;
    let n = 1;
    while (n <= 8 && !(b[p] & (0x80 >> (n - 1)))) n++;
    let size = b[p] & (0xff >> n);
    for (let i = 1; i < n; i++) size = size * 256 + b[p + i];
    p += n;
    const end = Math.min(p + size, to);
    yield { id, start: p, end };
    p = end;
  }
}
function webm(file: string) {
  const b = readFileSync(join(DIR, file));
  assert.equal(b.readUInt32BE(0), 0x1a45dfa3, `${file} is not a WebM (no EBML header)`);
  const out = { bytes: b.length, codecs: [] as string[], trackTypes: [] as number[], width: 0, height: 0, alphaMode: 0, scale: 1_000_000, duration: 0, frames: 0, alphaFrames: 0 };
  const uint = (e: El) => { let v = 0; for (let i = e.start; i < e.end; i++) v = v * 256 + b[i]; return v; };
  const walk = (from: number, to: number) => {
    for (const e of elements(b, from, to)) {
      if (e.id === 0x86) out.codecs.push(b.subarray(e.start, e.end).toString("latin1"));
      else if (e.id === 0x83) out.trackTypes.push(uint(e));
      else if (e.id === 0xb0) out.width = uint(e);
      else if (e.id === 0xba) out.height = uint(e);
      else if (e.id === 0x53c0) out.alphaMode = uint(e);
      else if (e.id === 0x2ad7b1) out.scale = uint(e);
      else if (e.id === 0x4489) out.duration = e.end - e.start === 4 ? b.readFloatBE(e.start) : b.readDoubleBE(e.start);
      else if (e.id === 0xa3 || e.id === 0xa1) out.frames++; // SimpleBlock, or the Block of a BlockGroup
      else if (e.id === 0x75a1) out.alphaFrames++; // BlockAdditions: where the alpha plane of a frame lives
      if (MASTERS.has(e.id)) walk(e.start, e.end);
    }
  };
  walk(0, b.length);
  return { ...out, seconds: (out.duration * out.scale) / 1e9 };
}

test("every sticker pose is animated, and the manifest lists the file", () => {
  for (const p of MANIFEST.poses) {
    assert.ok(ANIMS[p.id], `${p.id} is a sticker with no animation`);
    assert.equal(p.animated, `animated/dexbot-${p.id}.webm`);
    assert.equal(p.seconds, loopSeconds(p.id), `${p.id}: the manifest's loop length is not the table's — the pack was not re-rendered`);
  }
  for (const id of Object.keys(ANIMS)) assert.ok(stickerPoses().includes(id), `an animation for ${id}, which is not a sticker pose`);
});

test("every animated sticker is something Telegram accepts: VP9 with alpha, no audio, 512px, ≤ 3 s, ≤ 30 fps, ≤ 256 KB", () => {
  assert.equal(MANIFEST.animated.px, 512);
  assert.ok(MANIFEST.animated.fps <= 30);
  for (const p of MANIFEST.poses) {
    const f = webm(p.animated);
    assert.deepEqual(f.codecs, ["V_VP9"], `${p.animated}: one VP9 track and nothing else`);
    assert.deepEqual(f.trackTypes, [1], `${p.animated} carries a track that is not video — Telegram refuses a sticker with audio`);
    assert.equal(f.width, 512, `${p.animated} width`);
    assert.equal(f.height, 512, `${p.animated} height`);
    assert.equal(f.alphaMode, 1, `${p.animated} does not declare an alpha channel — a sticker on a black square`);
    assert.ok(f.frames > 0 && f.alphaFrames === f.frames, `${p.animated}: ${f.alphaFrames} of ${f.frames} frames carry an alpha plane`);
    assert.ok(f.bytes <= 256 * 1024, `${p.animated} is ${f.bytes} bytes — Telegram refuses a video sticker over 256 KB`);
    assert.ok(f.seconds > 0.5 && f.seconds <= 3, `${p.animated} runs ${f.seconds}s — Telegram refuses a video sticker over 3 seconds`);
    assert.ok(f.frames / f.seconds <= 30.5, `${p.animated} is ${(f.frames / f.seconds).toFixed(1)} fps — the limit is 30`);
    // the file is this table's loop, at the manifest's frame rate — not an older render
    assert.equal(f.frames, Math.round(p.seconds * MANIFEST.animated.fps), `${p.animated} has ${f.frames} frames`);
  }
});

const flat = (o: unknown) => JSON.stringify(o, (_k, v) => (typeof v === "number" ? Math.round(v * 1e9) / 1e9 + 0 : v));

// A sticker loops for ever, so its last frame is followed by its first. Motion
// that does not come back to where it started is a jump every 2.4 seconds.
test("every animation is a seamless loop — and it does move", () => {
  for (const id of stickerPoses()) {
    assert.equal(flat(frameAt(id, 1)), flat(frameAt(id, 0)), `${id}: the end of the loop is not its start`);
    assert.notEqual(flat(frameAt(id, 0.37)), flat(frameAt(id, 0)), `${id} does not move`);
    assert.ok(loopSeconds(id) <= 3, `${id}: a loop of ${loopSeconds(id)}s is over Telegram's 3 seconds`);
  }
});

// The end meeting the start is not enough. A wave that runs three and a HALF
// times also ends where it began — moving the other way, so the hand snaps
// back at the seam. What a loop needs is that the seam bends no harder than
// the motion bends anywhere else. (The marks are left out: one is born at the
// seam on purpose, and "a mark never pops" below is their rule.)
test("the seam of every loop is as smooth as the rest of it", () => {
  const KEYS = ["arms", "palm", "head", "bodyYaw", "lean", "spread", "gaze", "glow", "beam", "prop", "offset", "eyeScale", "blink"];
  const vec = (P: Record<string, unknown>): number[] => KEYS.flatMap((k) => [P[k]].flat(3) as number[]);
  let compared = 0;
  for (const id of stickerPoses()) {
    const N = Math.round(loopSeconds(id) * 30);
    const f = Array.from({ length: N }, (_, i) => vec(frameAt(id, i / N)));
    const bend = (i: number) => f[i].map((v, c) => Math.abs(f[(i + N - 1) % N][c] - 2 * v + f[(i + 1) % N][c]));
    const inside = f[0].map(() => 0);
    for (let i = 1; i < N - 1; i++) bend(i).forEach((b, c) => { if (b > inside[c]) inside[c] = b; });
    for (const i of [0, N - 1]) {
      bend(i).forEach((b, c) => {
        if (inside[c] > 0) compared++;
        assert.ok(b <= inside[c] * 1.5 + 1e-9, `${id}: value ${c} bends ${b.toFixed(4)} at the seam and at most ${inside[c].toFixed(4)} anywhere else — the motion does not carry across the loop`);
      });
    }
  }
  assert.ok(compared > 200, "nothing moves — this test is looking at nothing");
});

// The same silent failures as a still (a mode the shader lacks renders WRONG,
// not an error), plus two a still cannot have: a number that is not one (a NaN
// uniform draws garbage) and a mark kind the renderer has no branch for (it
// draws nothing).
test("every frame of every animation asks only for what the shader and the renderer can draw", () => {
  const frag = readFileSync(join(ROOT, "scripts", "mascot", "dexbot.frag"), "utf8");
  const js = readFileSync(join(ROOT, "scripts", "mascot", "dexbot.js"), "utf8");
  const highest = (name: string) => Math.max(...[...frag.matchAll(new RegExp(`\\b${name} == (\\d+)`, "g"))].map((m) => Number(m[1])));
  const limits: Record<string, number> = { eye: highest("m") + 1, mouth: highest("uMouth") + 1, screen: highest("uScreen") + 1 };
  const kinds = new Set([...js.matchAll(/kind === "(\w+)"/g)].map((m) => m[1]).filter((k) => !["hero", "sticker", "cutout", "avatar"].includes(k)));
  assert.ok(kinds.has("spark") && kinds.has("heart") && kinds.has("text") && kinds.has("streak"), `could not read the mark kinds: ${[...kinds]}`);
  const finite = (v: unknown, where: string): void => {
    if (Array.isArray(v)) v.forEach((x, i) => finite(x, `${where}[${i}]`));
    else if (typeof v === "number") assert.ok(Number.isFinite(v), `${where} is ${v}`);
  };
  for (const id of stickerPoses()) {
    const N = Math.round(loopSeconds(id) * 30);
    for (let i = 0; i < N; i++) {
      const P = frameAt(id, i / N);
      for (const k of ["eye", "mouth", "screen"]) assert.ok(Number.isInteger(P[k]) && P[k] >= 0 && P[k] <= limits[k], `${id} frame ${i}: ${k} = ${P[k]}`);
      for (const k of Object.keys(BASE)) finite(P[k], `${id} frame ${i}: ${k}`);
      for (const m of P.marks) assert.ok(kinds.has(m[0]), `${id} frame ${i}: no renderer for a "${m[0]}" mark`);
      assert.ok(P.eyeScale > 0.5, `${id} frame ${i}: the eyes are divided by eyeScale`);
      assert.ok(P.blink >= 0 && P.blink <= 1);
    }
  }
});

// The white outline is cut from what is opaque, so a mark that appeared at
// full size (or faded in) would have its outline snap on in one frame. A mark
// is born and gone by its SIZE, a little each frame.
test("a mark never pops: it is there in every frame, and grows or shrinks a little at a time", () => {
  let moving = 0;
  for (const id of stickerPoses()) {
    const N = Math.round(loopSeconds(id) * 30);
    let prev = frameAt(id, (N - 1) / N).marks;
    for (let i = 0; i < N; i++) {
      const marks = frameAt(id, i / N).marks;
      assert.equal(marks.length, prev.length, `${id} frame ${i}: a mark appeared or vanished outright`);
      marks.forEach((m: unknown[], j: number) => {
        assert.equal(m[0], prev[j][0], `${id} frame ${i}: mark ${j} changed kind`);
        const step = Math.abs((m[3] as number) - (prev[j][3] as number));
        if (step > 0) moving++;
        assert.ok(step <= 0.02, `${id} frame ${i}: mark ${j} changed size by ${step.toFixed(3)} of the frame in one frame`);
      });
      prev = marks;
    }
  }
  assert.ok(moving > 100, "no mark changes size at all — this test is looking at nothing");
});

// The motion uniforms were added to a shader whose stills are committed. At
// rest they are exact no-ops (0, or 1 for a scale), which is what keeps a
// re-rendered still byte-identical — and a float uniform nobody sets is 0, so
// an eye scale that the renderer forgot would divide every eye by zero.
test("a still is still a still: the motion is at rest in every pose, and the renderer sets every uniform the shader declares", () => {
  assert.deepEqual([BASE.offset, BASE.blink, BASE.eyeScale, BASE.spin, BASE.wave, BASE.tear], [[0, 0, 0], 0, 1, 0, 0, [0, 1]]);
  for (const [id, p] of Object.entries(POSES) as [string, Record<string, unknown>][]) {
    for (const k of ["offset", "blink", "eyeScale", "spin", "wave", "tear"]) assert.ok(!(k in p), `${id} sets ${k}: motion belongs to the animation, not to the still`);
  }
  const frag = readFileSync(join(ROOT, "scripts", "mascot", "dexbot.frag"), "utf8");
  const js = readFileSync(join(ROOT, "scripts", "mascot", "dexbot.js"), "utf8");
  const uniforms = [...frag.matchAll(/^uniform\s+\w+\s+(u\w+)/gm)].map((m) => m[1]);
  assert.ok(uniforms.length >= 20 && uniforms.includes("uEyeScale"), `could not read the shader's uniforms: ${uniforms}`);
  for (const u of uniforms) assert.ok(js.includes(`U("${u}")`), `the shader declares ${u} and the renderer never sets it`);
});

// Two scripts render into the pack. Each writing "the manifest" from what it
// alone knows is how the one that ran last drops the other's half.
test("the manifest has one writer, and it is the manifest on disk", () => {
  const m = require(join(ROOT, "scripts", "mascot", "manifest.js"));
  assert.deepEqual(MANIFEST, m.build(), "manifest.json is not what the pose table says — re-render, or the table changed without one");
  for (const f of ["render-pack.js", "render-anim.js"]) {
    const src = readFileSync(join(ROOT, "scripts", "mascot", f), "utf8").replace(/\/\/[^\n]*/g, "");
    assert.match(src, /manifest\.write\(OUT\)/, `${f} does not write the manifest through the one writer`);
    assert.doesNotMatch(src, /manifest\.json/, `${f} writes manifest.json itself`);
  }
});
