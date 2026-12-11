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
const { POSES, BASE, CAMS, KIT, kitUniforms, stickerPoses } = require(join(ROOT, "scripts", "mascot", "dexbot.js"));
const { ANIMS, ANIM_CAM, frameAt, loopSeconds, projector, ik, kitPoint, handOf, offHead, headToBody, MUG_HANDLE, TROPHY_GRIP, PHONE_GRIP, MEGA_MOUTHPIECE, MOUTH, COIN_GRIP, PUMP_GRIP_UP } = require(join(ROOT, "scripts", "mascot", "motion.js"));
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

test("every sticker pose is animated, and the manifest lists the file and what it says", () => {
  for (const p of MANIFEST.poses) {
    assert.ok(ANIMS[p.id], `${p.id} is a sticker with no animation`);
    assert.equal(p.animated, `animated/dexbot-${p.id}.webm`);
    assert.equal(p.seconds, loopSeconds(p.id), `${p.id}: the manifest's loop length is not the table's — the pack was not re-rendered`);
    assert.equal(p.caption, ANIMS[p.id].caption.text);
  }
  for (const id of Object.keys(ANIMS)) assert.ok(stickerPoses().includes(id), `an animation for ${id}, which is not a sticker pose`);
});

// "stikernya bahasa inggris": the pack is used in English-speaking chats, and
// the first set was labelled in Indonesian. What a sticker SAYS and what the
// pack calls it are English, and are checked as text, not trusted.
test("the pack speaks English: every caption, label and use", () => {
  const indonesian = /\b(halo|sip|awas|sedih|suka|tidur|diam|dan|yang|untuk|sedang|harga|naik|rugi|gagal|sapaan|sambutan|setuju|berhasil|merayakan|menemukan|peringatan|risiko|terima kasih|apresiasi|memproses)\b/i;
  for (const [id, p] of Object.entries(POSES) as [string, { label: string; note: string }][]) {
    assert.doesNotMatch(`${p.label} ${p.note}`, indonesian, `${id}: "${p.label} — ${p.note}" is not English`);
  }
  for (const [id, a] of Object.entries(ANIMS) as [string, { caption: { text: string } }][]) {
    assert.match(a.caption.text, /^[A-Z][A-Z !.]*$/, `${id}: a caption is upper-case English, and "${a.caption.text}" is not`);
    assert.ok(a.caption.text.length <= 12, `${id}: "${a.caption.text}" is too long to read at sticker size`);
  }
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
    // the stricter reading of "256 KB": a file between 256,000 and 262,144 bytes is refused by whoever counts in thousands
    assert.ok(f.bytes <= 256_000, `${p.animated} is ${f.bytes} bytes — Telegram refuses a video sticker over 256 KB`);
    assert.ok(f.seconds > 0.5 && f.seconds <= 3, `${p.animated} runs ${f.seconds}s — Telegram refuses a video sticker over 3 seconds`);
    assert.ok(f.frames / f.seconds <= 30.5, `${p.animated} is ${(f.frames / f.seconds).toFixed(1)} fps — the limit is 30`);
    // the file is this table's loop, at the manifest's frame rate — not an older render
    assert.equal(f.frames, Math.round(p.seconds * MANIFEST.animated.fps), `${p.animated} has ${f.frames} frames`);
  }
});

const flat = (o: unknown) => JSON.stringify(o, (_k, v) => (typeof v === "number" ? Math.round(v * 1e9) / 1e9 + 0 : v));
const frames = (id: string) => { const N = Math.round(loopSeconds(id) * 30); return Array.from({ length: N }, (_, i) => frameAt(id, i / N)); };
const captionOf = (P: { marks: unknown[][] }) => P.marks.find((m) => m[0] === "caption") as [string, number, number, number, string, number, number[][], string[], Record<string, number>];

// A sticker loops for ever, so its last frame is followed by its first. Motion
// that does not come back to where it started is a jump every loop.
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
// the motion bends anywhere else. (The marks are left out: an effect may be
// born at the seam on purpose.)
test("the seam of every loop is as smooth as the rest of it", () => {
  const KEYS = ["arms", "palm", "head", "bodyYaw", "lean", "spread", "gaze", "glow", "beam", "prop", "offset", "eyeScale", "blink", "squash", "ant", "handS"];
  const vec = (P: Record<string, unknown>): number[] => [...KEYS.flatMap((k) => [P[k]].flat(3) as number[]), (P.cam as { fov: number }).fov];
  // a prop a scene holds all the way round moves across the seam too (a coin, a
  // trophy, a hat), measured in the body's frame so a hat on the head and in a
  // hand is one path
  const props = (P: Record<string, unknown>): number[] => (P.kit as { frame?: string; pos: number[] }[]).flatMap((k) => (k.frame === "head" ? offHead(P.head, k) : k).pos);
  let compared = 0;
  for (const id of stickerPoses()) {
    const F0 = frames(id);
    const steady = F0.every((P) => P.kit.length === F0[0].kit.length);
    const f = F0.map((P) => (steady ? [...vec(P), ...props(P)] : vec(P)));
    const N = f.length;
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

// The first animated set was a hover and a gesture on a sine, and was sent
// back: "cuman gitu-gitu doang". A performance has a beat, and a beat is not
// a sine: somewhere in the loop the robot does much more than it does on
// average. This cannot prove a sticker is well acted (that is judged by
// looking), but it fails on the thing that was rejected.
test("every sticker is acted, not swayed: it has a beat, and it uses more than its arms", () => {
  for (const id of stickerPoses()) {
    const F = frames(id);
    const N = F.length;
    const body = (P: Record<string, unknown>): number[] => ["arms", "head", "bodyYaw", "lean", "offset", "squash"].flatMap((k) => [P[k]].flat(3) as number[]);
    const speed = F.map((P, i) => { const a = body(P), b = body(F[(i + 1) % N]); return Math.hypot(...a.map((v, c) => { const d = Math.abs(v - b[c]); return d > 3 ? 0 : d; })); });
    const mean = speed.reduce((x, y) => x + y, 0) / N;
    const peak = Math.max(...speed);
    assert.ok(peak > 2.5 * mean, `${id}: its fastest moment is only ${(peak / mean).toFixed(1)}× its average — that is a sway, not a beat`);
    const kinds = new Set(F.flatMap((P) => (P.marks as unknown[][]).filter((m) => (m[3] as number) > 0).map((m) => m[0])));
    assert.ok(kinds.size >= 3, `${id}: only ${[...kinds]} in the air — the caption and at least two effects`);
    assert.ok(new Set(F.map((P) => `${P.eye}/${P.mouth}/${Math.round(P.blink * 4)}/${Math.round(P.eyeScale * 5)}`)).size >= 2, `${id}: the face never changes`);
  }
});

// What a sticker SAYS is either the caption under the robot or part of the
// scene: a hologram it projects, a comic burst, a banner, a neon sign, a
// thought. Every one of those carries the same words, and is found by them.
const SCENE_WORDS = { holo: (m: unknown[]) => ((m[6] || {}) as { text?: string }).text, pow: (m: unknown[]) => m[4], banner: (m: unknown[]) => m[4], neon: (m: unknown[]) => m[4], thought: (m: unknown[]) => m[4] } as Record<string, (m: unknown[]) => unknown>;
const wordsOf = (id: string, P: { marks: unknown[][] }) => {
  const kind = ANIMS[id].caption.mark || "caption";
  return P.marks.find((m) => m[0] === kind && (kind === "caption" ? m[4] : SCENE_WORDS[kind](m)) === ANIMS[id].caption.text);
};

// The second animated set was ACTED and was sent back anyway, with two screen
// recordings of the packs it was compared with: "stikernya terlalu basic
// animasinya". Frame by frame, what those packs have and it did not is a
// SCENE: the character doing something with a thing (a rocket, money, a mug,
// a sign), and its words written into that scene. This cannot prove a sticker
// is good — that is judged by looking — but it fails on the set that was
// rejected, where the robot was alone and every sticker said its word the
// same way, under it.
test("every sticker is a scene: props in its hands or on its head, and most say their words in the scene", () => {
  const used = new Set<string>();
  let withProp = 0, inScene = 0;
  for (const id of stickerPoses()) {
    const F = frames(id);
    const ids = new Set(F.flatMap((P) => P.kit.map((k: { id: string }) => k.id)));
    ids.forEach((k) => used.add(k as string));
    const gem = F.some((P) => P.prop[3] > 0);
    const money = F.some((P) => (P.marks as unknown[][]).some((m) => (m[0] === "bill" || m[0] === "coin") && (m[3] as number) > 0));
    // a hologram it projects from its own hand is a thing in its hands too
    const projects = F.some((P) => (P.marks as unknown[][]).some((m) => m[0] === "holo" && (m[3] as number) > 0 && (m[6] as { from?: number[] }).from));
    assert.ok(ids.size > 0 || gem || money || projects, `${id}: the robot is alone in the frame — no prop, nothing in its hands`);
    if (ids.size > 0 || gem) withProp++;
    if (ANIMS[id].caption.mark) inScene++;
  }
  // "buatkan versi lebih banyak lagi dan premium": the second ten are scenes too
  assert.ok(withProp >= Math.ceil(0.8 * stickerPoses().length), `only ${withProp} of ${stickerPoses().length} stickers hold a modelled prop`);
  // a prop the shader models and no sticker uses is geometry nobody sees
  assert.deepEqual([...used].sort(), Object.keys(KIT).sort(), "a modelled prop is used by no sticker");
  assert.ok(inScene >= stickerPoses().length / 2, `only ${inScene} stickers say their words in the scene; the rest are the same caption under the robot`);
});

// A prop reaches the shader as four slots of uniforms. The frame a prop lives
// in decides whether it turns with the head (shades, a cap, a siren) or stays
// with the body, and a siren or a cap takes the antenna's place — or the
// antenna stands up through the cap.
test("a prop reaches the shader in its slot, in its frame, and a hat takes the antenna's place", () => {
  const u = kitUniforms([{ id: "mug", pos: [1, 2, 3], size: 1.5, rot: [0.1, 0.2, 0.3], x: [7] }, { id: "shades", frame: "head", pos: [0, 0.03, 0.9] }]);
  assert.deepEqual(u.id, [KIT.mug, KIT.shades, 0, 0]);
  assert.deepEqual(u.frame, [0, 1, 0, 0], "the shades must turn with the head");
  assert.deepEqual(u.pos.slice(0, 8), [1, 2, 3, 1.5, 0, 0.03, 0.9, 1]);
  assert.deepEqual(u.rot.slice(0, 3), [0.1, 0.2, 0.3]);
  assert.deepEqual(u.x.slice(0, 4), [7, 0, 0, 0]);
  assert.equal(u.antOn, 1, "a mug does not take the antenna away");
  for (const hat of ["siren", "cap", "tophat"]) assert.equal(kitUniforms([{ id: hat, frame: "head", pos: [0, 0.8, 0] }]).antOn, 0, `the antenna stands up through the ${hat}`);
  // a top hat in a HAND leaves the antenna where it is: only a hat on the head takes its place
  assert.equal(kitUniforms([{ id: "tophat", frame: "body", pos: [1, 0, 0.8] }]).antOn, 1, "the antenna vanished while the hat was in a hand");
  // a rug lies in the world, and stays there while the robot moves
  assert.deepEqual(kitUniforms([{ id: "rug", frame: "world", pos: [0, -1.3, 0] }]).frame, [2, 0, 0, 0]);
  assert.throws(() => kitUniforms([{ id: "mug", frame: "hand", pos: [0, 0, 0] }]), /no such frame/);
  assert.throws(() => kitUniforms([{ id: "sword", pos: [0, 0, 0] }]), /no such prop/);
  assert.throws(() => kitUniforms(Array(5).fill({ id: "mug", pos: [0, 0, 0] })), /at most four/);
});

// A prop in a hand is placed from the wrist the arm REACHED, through a
// two-bone arm: an arm whose bones change length between frames reads as
// rubber, and a wrist placed past the arm's reach leaves the mug in the air.
test("an arm posed by its wrist keeps its bones, and never reaches past them", () => {
  const S = [0.64, 0, 0.02];
  const d = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  for (const W of [[0.8, -0.4, 0.64], [0.42, 0.84, 1.0], [1.3, 0.78, 0.4], [3, 3, 3], [0.7, 0.05, 0.1]]) {
    const [s, e, w, v] = ik(S, W, [1, -1, 0], [0, 1, 0]);
    assert.deepEqual(s, S);
    assert.ok(Math.abs(d(s, e) - 0.58) < 1e-6 && Math.abs(d(e, w) - 0.62) < 1e-6, `the bones changed length reaching for ${W}`);
    if (d(S, W) < 1.19) assert.ok(d(w, W) < 1e-6, `the wrist missed ${W}, which is within reach`);
    else assert.ok(d(S, w) <= 1.2, "the wrist went past the arm's reach");
    assert.ok(Math.abs(Math.hypot(...v) - 1) < 1e-9);
  }
});

// The scenes were sent back too: "animasi robotnya kurang dan membosankan".
// Measured, the robot STOOD between its one big action: the sleeping one was
// still for 55 frames of 84, the sad one for 30, and the rocket rider moved at
// a twelfth of the speed of the busiest sticker. A sticker plays for ever in a
// chat; a body that waits for its moment reads as a picture. So the body is
// never still — every sticker moves to a groove all the way round — and none
// is slow on average.
test("the robot is never still: no sticker stands for more than a moment, and none is slow", () => {
  for (const id of stickerPoses()) {
    const F = frames(id);
    const N = F.length;
    const body = (P: Record<string, unknown>): number[] => ["arms", "head", "bodyYaw", "lean", "offset", "squash"].flatMap((k) => [P[k]].flat(3) as number[]);
    const speed = F.map((P, i) => { const a = body(P), b = body(F[(i + 1) % N]); return Math.hypot(...a.map((v, c) => { const d = Math.abs(v - b[c]); return d > 3 ? 0 : d; })); });
    const still = speed.filter((s) => s < 0.004).length;
    const mean = speed.reduce((x, y) => x + y, 0) / N;
    assert.ok(still <= 3, `${id}: the robot stands still for ${still} frames of ${N}`);
    assert.ok(mean >= 0.025, `${id}: the robot moves at ${mean.toFixed(4)} a frame on average — it is posing, not moving`);
  }
});

// The groove moves every arm a little behind the body — except an arm that
// holds something, or the mug would leave the fist on every beat.
test("a prop in a hand stays in the hand through the groove", () => {
  let looked = 0;
  for (const P of frames("hello")) {
    const mug = P.kit.find((k: { id: string }) => k.id === "mug");
    if (!mug) continue;
    looked++;
    const a = kitPoint(mug, MUG_HANDLE), h = handOf(P.arms[1], 0.17);
    const d = Math.hypot(a[0] - h[0], a[1] - h[1], a[2] - h[2]);
    assert.ok(d < 1e-6, `the mug's handle is ${d.toFixed(3)} from the fist that holds it`);
  }
  assert.ok(looked > 50, "the mug is never held — this test is looking at nothing");
});

// The second ten hold a trophy and a phone by a grip, as GM holds its mug by
// the handle: the groove moves the body under them every beat, and the prop
// must stay in the fist that holds it. NEW LISTING's token is in the hand only
// part of the loop (it falls into a portal and flies out of it), so it is
// checked where the fist is closed.
test("a trophy, a phone and a token stay in the hands that hold them, through the groove", () => {
  const held = [["gg", "trophy", 1, TROPHY_GRIP, 0.12, false], ["lol", "phone", 0, PHONE_GRIP, 0.15, false], ["newlisting", "token", 1, COIN_GRIP, 0.2, true]] as const;
  for (const [id, prop, arm, grip, k, fistOnly] of held) {
    let looked = 0;
    for (const P of frames(id)) {
      const kit = P.kit.find((x: { id: string }) => x.id === prop);
      if (!kit || (fistOnly && P.hand[arm] !== 1)) continue;
      looked++;
      const a = kitPoint(kit, grip), h = handOf(P.arms[arm], k);
      const d = Math.hypot(a[0] - h[0], a[1] - h[1], a[2] - h[2]);
      assert.ok(d < 1e-6, `${id}: the ${prop}'s grip is ${d.toFixed(3)} from the hand that holds it`);
    }
    assert.ok(looked > 30, `${id}: no ${prop} to look at`);
  }
});

// BIG NEWS! holds a megaphone to its mouth. The megaphone is placed from the
// head the act posed, so a groove that nodded the head afterwards would leave
// the mouth behind the mouthpiece on every beat (headK 0 is what stops it).
// The mouthpiece is held level with the mouth: whatever else moves, the gap
// between them never opens vertically.
test("the megaphone stays at the mouth through the groove", () => {
  let looked = 0;
  for (const P of frames("bignews")) {
    const mega = P.kit.find((k: { id: string }) => k.id === "megaphone");
    const a = kitPoint(mega, MEGA_MOUTHPIECE), m = headToBody(P.head, MOUTH);
    looked++;
    assert.ok(Math.abs(a[1] - m[1]) < 1e-6, `the mouthpiece is ${(a[1] - m[1]).toFixed(3)} off the mouth`);
  }
  assert.ok(looked > 30);
});

// SER's top hat lives on the head, leaves it, is caught, and is tossed back:
// a prop that changes the frame it lives in. At the moment it changes, the hat
// in the old frame and the hat in the new one must be the same hat in the same
// place, or it jumps — and a converted hat that forgot the head's turn is a
// jump exactly the size of the turn. Found from the frames: wherever a prop's
// frame differs between two frames, the change is narrowed down to a moment
// and the hat is compared on either side of it.
test("a prop that moves from the head to a hand and back never jumps", () => {
  // where the prop is ON THE FRAME, through the projector (which has its own
  // idea of the head's turn): the conversion the scene uses is the thing under
  // test, so it may not be the thing the test measures with. Three points of
  // the prop pin its place and its turn.
  const PTS = [[0, 0, 0], [0, 0.8, 0], [0.7, 0, 0.3]];
  const onFrame = (P: Record<string, unknown>, k: { frame?: string }) => { const at = projector(P); return PTS.map((lp) => at(kitPoint(k, lp), k.frame === "head" ? "head" : "body")); };
  let switches = 0;
  for (const id of stickerPoses()) {
    const N = Math.round(loopSeconds(id) * 30);
    const F = frames(id);
    for (let i = 0; i < N; i++) {
      const a = F[i], b = F[(i + 1) % N];
      for (const ka of a.kit as { id: string; frame?: string }[]) {
        const kb = (b.kit as { id: string; frame?: string }[]).find((k) => k.id === ka.id);
        if (!kb || (ka.frame || "body") === (kb.frame || "body")) continue;
        // narrow the change down to a moment, then look either side of it
        let lo = i / N, hi = (i + 1) / N;
        for (let s = 0; s < 40; s++) { const mid = (lo + hi) / 2; const km = frameAt(id, mid).kit.find((k: { id: string }) => k.id === ka.id); if ((km.frame || "body") === (ka.frame || "body")) lo = mid; else hi = mid; }
        const P0 = frameAt(id, lo), P1 = frameAt(id, hi);
        const s0 = onFrame(P0, P0.kit.find((k: { id: string }) => k.id === ka.id)), s1 = onFrame(P1, P1.kit.find((k: { id: string }) => k.id === ka.id));
        const d = Math.max(...s0.map((q, j) => Math.hypot(q[0] - s1[j][0], q[1] - s1[j][1])));
        assert.ok(d < 1e-4, `${id}: the ${ka.id} jumps ${(d * 512).toFixed(1)} px going from the ${ka.frame || "body"} to the ${kb.frame || "body"}`);
        switches++;
      }
    }
  }
  assert.ok(switches >= 2, "no prop ever changes frame — this test is looking at nothing");
});

// The words go in ONE place: on the thing in the scene (a hologram, a burst, a
// banner, a sign, a thought) or under the robot, never both. A scene
// that draws its words and forgets to say so gets the caption as well, and
// says NEW LISTING twice.
// (A scene may put its words away for a moment — GM's hologram closes, NICE!'s
// burst ducks — so it is "once at frame 0, and never twice".)
test("a sticker says its words once", () => {
  for (const id of stickerPoses()) {
    const text = ANIMS[id].caption.text;
    frames(id).forEach((P, i) => {
      const saying = (P.marks as unknown[][]).filter((m) => (m[3] as number) > 0 && (m[0] === "caption" ? m[4] : SCENE_WORDS[m[0] as string]?.(m)) === text);
      if (i === 0) assert.equal(saying.length, 1, `${id} says "${text}" ${saying.length} times at frame 0: ${saying.map((m) => m[0])}`);
      else assert.ok(saying.length <= 1, `${id} says "${text}" ${saying.length} times at frame ${i}: ${saying.map((m) => m[0])}`);
    });
  }
});

// "buat lebih premium … tokennya pakai logo dexvra … pakai font aja, ga usah ada
// gambar kuningnya": NEW LISTING is in the brand's colours. The token is the
// Dexvra token (not the gold coin), the words are the font with no gold behind
// them, and no mark, ink or eye in the scene is yellow or gold.
const yellow = (h: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  if (mx - mn < 0.25) return false; // greys and whites are no colour at all
  const hue = mx === r ? ((g - b) / (mx - mn)) * 60 : mx === g ? (2 + (b - r) / (mx - mn)) * 60 : (4 + (r - g) / (mx - mn)) * 60;
  const H = (hue + 360) % 360;
  return H >= 30 && H <= 70;
};
const hexes = (v: unknown): string[] => (typeof v === "string" ? (/^#[0-9a-f]{6}$/i.test(v) ? [v] : []) : Array.isArray(v) ? v.flatMap(hexes) : v && typeof v === "object" ? Object.values(v).flatMap(hexes) : []);
test("NEW LISTING is in the brand's colours: the Dexvra token, and nothing gold", () => {
  let sawToken = 0;
  for (const P of frames("newlisting")) {
    for (const m of P.marks as unknown[][]) if ((m[3] as number) > 0) for (const h of hexes(m)) assert.ok(!yellow(h), `NEW LISTING draws a ${m[0]} in ${h}, which is gold`);
    assert.notEqual(P.eye, 4, "NEW LISTING's eyes are gold stars");
    for (const k of P.kit as { id: string }[]) assert.ok(!["coin", "trophy"].includes(k.id), `NEW LISTING holds a gold ${k.id}`);
    if ((P.kit as { id: string }[]).some((k) => k.id === "token")) sawToken++;
  }
  assert.ok(sawToken > 40, "NEW LISTING never shows the Dexvra token");
  assert.ok(!ANIMS.newlisting.caption.mark && !hexes(ANIMS.newlisting.caption.ink).some(yellow), "NEW LISTING's words are not the plain font in the brand's colours");
  assert.ok(!hexes(ANIMS.newlisting.caption.ink).includes("#FFB020"));
  assert.notEqual(POSES.newlisting.eye, 4, "the still has gold star eyes");
});

// The third set ("pump it ape in and bullish buat animasi visual premium") is
// held to the rule NEW LISTING was sent back over: the brand's colours, and
// nothing gold — no gold mark, no gold star or money eyes, no gold coin or
// trophy, and every token thrown about is drawn as the Dexvra token (a coin
// mark is drawn gold unless it says otherwise, and that colour is in the
// renderer, not in the mark, so no colour scan would see it).
test("PUMP IT!, APE IN and BULLISH are in the brand's colours too: nothing gold", () => {
  for (const id of ["pumpit", "apein", "bullish"]) {
    let tokens = 0;
    for (const P of frames(id)) {
      for (const m of P.marks as unknown[][]) {
        if (!((m[3] as number) > 0)) continue;
        for (const h of hexes(m)) assert.ok(!yellow(h), `${id} draws a ${m[0]} in ${h}, which is gold`);
        if (m[0] === "coin") { assert.equal(m[6], "token", `${id} throws a gold coin, not the Dexvra token`); tokens++; }
      }
      assert.ok(![4, 10].includes(P.eye), `${id}'s eyes are gold (${P.eye})`);
      for (const k of P.kit as { id: string }[]) assert.ok(!["coin", "trophy"].includes(k.id), `${id} holds a gold ${k.id}`);
    }
    if (id === "apein") assert.ok(tokens > 100, "APE IN throws no tokens about — this test is looking at nothing");
    const c = ANIMS[id].caption;
    assert.ok(!hexes(c.ink || []).some(yellow), `${id}'s words are gold`);
    assert.ok(![4, 10].includes(POSES[id].eye), `${id}'s still has gold eyes`);
  }
});

// PUMP IT!'s pump stands in the WORLD, and so do APE IN's pool and BULLISH's
// chart: they stay planted while the robot leans into them, dives and charges
// (a pump in the body's frame hops with the robot). So the hand on the pump is
// posed every frame from where the handle is AND how the body stands — posed
// in the body's frame, it would let go of a planted handle whenever the body
// moved. Measured on the frame, through the projector, which has its own idea
// of how a body stands: the conversion the scene uses is the thing under test.
test("the pump, the pool and the chart stay planted, and the hand on the pump never lets go", () => {
  for (const [id, prop] of [["pumpit", "pump"], ["apein", "pool"], ["bullish", "candles"]]) {
    const at0 = frames(id).map((P) => P.kit.find((k: { id: string }) => k.id === prop));
    assert.ok(at0.every((k) => k && k.frame === "world"), `${id}'s ${prop} is not in the world`);
    assert.ok(at0.every((k) => JSON.stringify(k.pos) === JSON.stringify(at0[0].pos) && JSON.stringify(k.rot) === JSON.stringify(at0[0].rot)), `${id}'s ${prop} moves`);
  }
  // the handle's height is one fact in two places: the scene's grip and the shader's model
  const frag = readFileSync(join(ROOT, "scripts", "mascot", "dexbot.frag"), "utf8");
  assert.match(frag, /float hy = 0\.30 \+ 0\.34 \* x\.x;/, "the shader's pump handle is not where the scene grips it");
  let held = 0;
  for (const P of frames("pumpit")) {
    if (P.hand[1] !== 1) continue; // let go for the cheer
    held++;
    const pump = P.kit[0];
    const grip = kitPoint(pump, [0, 0.30 + 0.34 * pump.x[0], 0]).map((v: number, i: number) => v + PUMP_GRIP_UP[i]);
    const world = projector({ ...P, offset: [0, 0, 0], lean: [0, 0], bodyYaw: 0, squash: [1, 1, 1] })(grip);
    const wrist = projector(P)(P.arms[1][2]);
    const d = Math.hypot(world[0] - wrist[0], world[1] - wrist[1]);
    assert.ok(d < 1e-6, `PUMP IT!: the wrist is ${(d * 512).toFixed(1)} px off the handle it holds`);
  }
  assert.ok(held > 60, "the handle is never held — this test is looking at nothing");
  // bull horns sit on the helmet's corners: the antenna stays
  assert.equal(kitUniforms([{ id: "horns", frame: "head", pos: [0, 0, 0] }]).antOn, 1, "the horns took the antenna away");
});

// A sticker panel shows the FIRST frame before it plays anything, and a chat
// on a slow phone shows it for a while. So the first frame is the sticker:
// the hero pose, with ALL of its words, standing still.
test("frame 0 is the sticker: every word is there, at its size, and no effect is half-way through", () => {
  for (const id of stickerPoses()) {
    const P = frameAt(id, 0);
    const w = wordsOf(id, P) as unknown[];
    assert.ok(w, `${id} does not say "${ANIMS[id].caption.text}" at frame 0`);
    assert.ok((w[3] as number) > 0, `${id}: its words have no size at frame 0`);
    if (w[0] === "caption") {
      [...(w[4] as string)].forEach((ch, i) => {
        if (!/[A-Z!]/.test(ch)) return; // the dots of an ellipsis may arrive one at a time
        const [dx = 0, dy = 0, sc = 1, rot = 0] = (w[6] as number[][])[i];
        assert.ok(Math.abs(dx) < 0.006 && Math.abs(dy) < 0.012 && Math.abs(sc - 1) < 0.01 && Math.abs(rot) < 0.01, `${id}: the "${ch}" of its caption is not in place at frame 0`);
      });
    }
    // a hologram is open and typed to the end, a sign is lit, a thought is written out
    if (w[0] === "holo") { assert.equal(w[5], 1, `${id}: its hologram is not open at frame 0`); const o = w[6] as { typed?: number; flicker?: number }; assert.ok((o.typed ?? 1) === 1 && !o.flicker, `${id}: its hologram is not fully written at frame 0`); }
    if (w[0] === "neon") assert.equal(w[5], 1, `${id}: its sign is not lit at frame 0`);
    if (w[0] === "thought") assert.equal(w[8], 1, `${id}: its thought is not written out at frame 0`);
    for (const m of P.marks as unknown[][]) if (m[0] === "confetti" || m[0] === "ring") assert.equal(m[3], 0, `${id}: a ${m[0]} is in the air at frame 0`);
  }
});

// A letter hops, falls and swells, and the caption is at the foot of the
// frame: the first render cut the dropped letters of one caption off at the
// edge. The reach is what is drawn: the letter, its ink, and the outline.
test("no caption is ever cut by the frame, and none covers the robot's face", () => {
  let looked = 0;
  for (const id of stickerPoses()) {
    if (ANIMS[id].caption.mark) continue;
    for (const P of frames(id)) {
      const c = captionOf(P);
      looked++;
      [...c[4]].forEach((_, i) => {
        const [, dy = 0, sc = 1] = c[6][i];
        const reach = c[2] + dy + 0.5 * c[3] * sc * 1.2 + 0.017;
        assert.ok(reach <= 1, `${id}: a letter reaches ${reach.toFixed(3)} of the frame's height`);
        assert.ok(c[2] + dy - 0.5 * c[3] * sc > 0.72, `${id}: the caption has climbed into the robot`);
      });
    }
  }
  assert.ok(looked > 100, "no sticker has a caption — this test is looking at nothing");
});

// The words a scene carries are drawn where the scene puts them, and the
// first draft of the rocket's banner ran off the left of the frame: "T OT"
// was all that could be read of TO THE MOON. Each kind's reach is what its
// renderer draws (dexbot.js drawMarks).
test("the words a scene says are never off the frame", () => {
  let looked = 0;
  const inside = (id: string, what: string, x0: number, x1: number, y0: number, y1: number) => {
    assert.ok(x0 >= -0.005 && x1 <= 1.005 && y0 >= -0.005 && y1 <= 1.005, `${id}: its ${what} reaches ${[x0, x1, y0, y1].map((v) => v.toFixed(3))}`);
  };
  for (const id of stickerPoses()) {
    if (!ANIMS[id].caption.mark) continue;
    for (const P of frames(id)) {
      const m = wordsOf(id, P) as unknown[] | undefined;
      if (!m || !((m[3] as number) > 0)) continue;
      looked++;
      const [kind, x, y, s] = m as [string, number, number, number];
      if (kind === "holo") { const h = (m[4] as number) * (m[5] as number); inside(id, "hologram", x - s / 2, x + s / 2, y - h / 2, y + h / 2); }
      if (kind === "pow") inside(id, "burst", x - 1.18 * s, x + 1.18 * s, y - 0.86 * s, y + 0.86 * s);
      if (kind === "thought") inside(id, "thought", x - 1.5 * s, x + 1.5 * s, y - 1.05 * s, y + 1.05 * s);
      if (kind === "neon") { const half = (s * (0.62 * (m[4] as string).length + (m[7] ? 1.5 : 0.8))) / 2; inside(id, "sign", x - half, x + half, y - 0.7 * s, y + 0.7 * s); }
      if (kind === "banner") {
        const d = m[7] as number;
        const ex = x + Math.cos(d) * s * 1.12, ey = y + Math.sin(d) * s * 1.12;
        inside(id, "banner", Math.min(x, ex), Math.max(x, ex), Math.min(y, ey) - 0.11 * s, Math.max(y, ey) + 0.11 * s);
      }
    }
  }
  assert.ok(looked > 100, "no scene says its words — this test is looking at nothing");
});

// An effect is pinned to the robot through `projector`, which must be the
// shader's own camera (dexbot.frag `main`): the centre of the view is the
// centre of the frame, right is right, and up is up. If it drifts, every glint
// is drawn beside the thing it belongs to.
test("the projector is the shader's camera: what the lens points at is the middle of the frame", () => {
  const rest = { ...BASE, cam: { ...ANIM_CAM }, offset: [0, 0, 0], squash: [1, 1, 1], bodyYaw: 0, lean: [0, 0], head: [0, 0, 0] };
  const at = projector(rest);
  const cam = { ...CAMS.body, ...ANIM_CAM };
  const mid = at([cam.tgtx || 0, cam.tgty, 0]);
  assert.ok(Math.abs(mid[0] - 0.5) < 1e-9 && Math.abs(mid[1] - 0.5) < 1e-9, `the target lands at ${mid}`);
  assert.ok(at([1, cam.tgty, 0])[0] > 0.5, "right of the robot is right in the frame");
  assert.ok(at([0, cam.tgty + 1, 0])[1] < 0.5, "up is up");
  // one robot unit is the same share of the frame the camera says it is
  assert.ok(Math.abs(at([0, cam.tgty + 1, 0])[1] - (0.5 - 1 / (2 * cam.fov))) < 0.01);
  // a moved robot takes its points with it; a turned head takes the face
  assert.ok(projector({ ...rest, offset: [0, 0.5, 0] })([0, 0, 0])[1] < at([0, 0, 0])[1]);
  assert.ok(projector({ ...rest, head: [0.5, 0, 0] })([0, 0, 0.86], "head")[0] > at([0, 0, 0.86], "head")[0]);
});

// The same silent failures as a still (a mode the shader lacks renders WRONG,
// not an error), plus three a still cannot have: a number that is not one (a
// NaN uniform draws garbage), a scale the shader DIVIDES by going to nothing,
// and a mark kind the renderer has no branch for (it draws nothing).
test("every frame of every animation asks only for what the shader and the renderer can draw", () => {
  const frag = readFileSync(join(ROOT, "scripts", "mascot", "dexbot.frag"), "utf8");
  const js = readFileSync(join(ROOT, "scripts", "mascot", "dexbot.js"), "utf8");
  const highest = (name: string) => Math.max(...[...frag.matchAll(new RegExp(`\\b${name} == (\\d+)`, "g"))].map((m) => Number(m[1])));
  const limits: Record<string, number> = { eye: highest("m") + 1, mouth: highest("uMouth") + 1, screen: highest("uScreen") + 1 };
  const kinds = new Set([...js.matchAll(/kind === "(\w+)"/g)].map((m) => m[1]).filter((k) => !["hero", "sticker", "cutout", "avatar"].includes(k)));
  assert.ok(["spark", "heart", "text", "streak", "caption", "confetti", "ring"].every((k) => kinds.has(k)), `could not read the mark kinds: ${[...kinds]}`);
  const finite = (v: unknown, where: string): void => {
    if (Array.isArray(v)) v.forEach((x, i) => finite(x, `${where}[${i}]`));
    else if (v && typeof v === "object") Object.entries(v).forEach(([k, x]) => finite(x, `${where}.${k}`));
    else if (typeof v === "number") assert.ok(Number.isFinite(v), `${where} is ${v}`);
  };
  for (const id of stickerPoses()) {
    frames(id).forEach((P, i) => {
      for (const k of ["eye", "mouth", "screen"]) assert.ok(Number.isInteger(P[k]) && P[k] >= 0 && P[k] <= limits[k], `${id} frame ${i}: ${k} = ${P[k]}`);
      for (const h of P.hand) assert.ok([0, 1, 2].includes(h), `${id} frame ${i}: hand = ${h}`);
      for (const k of [...Object.keys(BASE), "cam"]) finite(P[k], `${id} frame ${i}: ${k}`);
      for (const m of P.marks) assert.ok(kinds.has(m[0]), `${id} frame ${i}: no renderer for a "${m[0]}" mark`);
      assert.ok(P.eyeScale > 0.2, `${id} frame ${i}: the eyes are divided by eyeScale (${P.eyeScale})`);
      // a prop the shader has no model for is not drawn; one of no size is divided by
      assert.ok(P.kit.length <= 4, `${id} frame ${i}: ${P.kit.length} props, and the shader holds four`);
      for (const k of P.kit) {
        assert.ok(KIT[k.id], `${id} frame ${i}: no model for a "${k.id}"`);
        assert.ok(["body", "head", "world", undefined].includes(k.frame), `${id} frame ${i}: a ${k.id} in no frame the shader knows ("${k.frame}")`);
        assert.ok(k.pos.length === 3 && (k.size ?? 1) > 0.02, `${id} frame ${i}: a ${k.id} at ${k.pos} of size ${k.size}`);
      }
      assert.doesNotThrow(() => kitUniforms(P.kit));
      for (const h of P.handS) assert.ok(h > 0.3, `${id} frame ${i}: a hand is divided by its size (${h})`);
      for (const q of P.squash) assert.ok(q > 0.6 && q < 1.5, `${id} frame ${i}: the robot is divided by squash (${q})`);
      assert.ok(P.blink >= 0 && P.blink <= 1);
    });
  }
});

// An effect is the SAME marks in every frame: one that is not there yet, or is
// over, is its kind with no size and nothing else. That is what lets the end
// of a loop be compared with its start mark for mark — and it is what an
// effect still in the air when the loop restarts fails.
test("an effect is the same marks all the way round, and one that is not there is nothing at all", () => {
  let gone = 0;
  for (const id of stickerPoses()) {
    const F = frames(id);
    F.forEach((P, i) => {
      assert.equal(P.marks.length, F[0].marks.length, `${id} frame ${i}: a mark appeared or vanished outright`);
      (P.marks as unknown[][]).forEach((m, j) => {
        assert.equal(m[0], F[0].marks[j][0], `${id} frame ${i}: mark ${j} changed kind`);
        if (!((m[3] as number) > 0)) { gone++; assert.deepEqual(m, [m[0], 0, 0, 0], `${id} frame ${i}: a ${m[0]} with no size still carries a place`); }
      });
    });
  }
  assert.ok(gone > 500, "no effect ever starts or ends — this test is looking at nothing");
});

// The motion uniforms were added to a shader whose stills are committed. At
// rest they are exact no-ops (0, or 1 for a scale), which is what keeps a
// re-rendered still byte-identical — and a float uniform nobody sets is 0, so
// a scale that the renderer forgot would divide the eyes, or the whole robot,
// by zero.
test("a still is still a still: the motion is at rest in every pose, and the renderer sets every uniform the shader declares", () => {
  assert.deepEqual([BASE.offset, BASE.blink, BASE.eyeScale, BASE.spin, BASE.wave, BASE.tear, BASE.squash, BASE.ant, BASE.screenT, BASE.kit, BASE.handS, BASE.flame, BASE.eyeT], [[0, 0, 0], 0, 1, 0, 0, [0, 1], [1, 1, 1], [0, 0], 0, [], [1, 1], [0, 0, 0], 0]);
  for (const [id, p] of Object.entries(POSES) as [string, Record<string, unknown>][]) {
    for (const k of ["offset", "blink", "eyeScale", "spin", "wave", "tear", "squash", "ant", "screenT", "kit", "handS", "flame", "eyeT"]) assert.ok(!(k in p), `${id} sets ${k}: motion and props belong to the animation, not to the still`);
  }
  // with no prop the antenna is there, every slot is empty, and a still is what it was
  assert.deepEqual(kitUniforms([]), { id: [0, 0, 0, 0], frame: [0, 0, 0, 0], pos: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1], rot: Array(12).fill(0), x: Array(16).fill(0), antOn: 1 });
  const frag = readFileSync(join(ROOT, "scripts", "mascot", "dexbot.frag"), "utf8");
  const js = readFileSync(join(ROOT, "scripts", "mascot", "dexbot.js"), "utf8");
  const uniforms = [...frag.matchAll(/^uniform\s+\w+\s+(u\w+)/gm)].map((m) => m[1]);
  assert.ok(uniforms.length >= 23 && uniforms.includes("uEyeScale") && uniforms.includes("uSquash"), `could not read the shader's uniforms: ${uniforms}`);
  for (const u of uniforms) assert.ok(js.includes(`U("${u}")`), `the shader declares ${u} and the renderer never sets it`);
  // the antenna, straight, must be the head's own point and not a rotation by nothing
  assert.match(frag, /if \(uAnt != vec2\(0\.0\)\) qa =/, "a still's antenna would move by a rounding");
  // a hand at its drawn size is the drawn hand, not a scaling by one
  assert.match(frag, /vec3 ph = hs == 1\.0 \? p :/, "a still's hand would move by a rounding");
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
