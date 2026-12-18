// The Dexvra premium emoji pack — public/brand/emoji.
//
// Every file is RENDERED from one table (scripts/emoji/emoji.js) on one tile
// (scripts/emoji/kit.js). What can go wrong is the pack drifting from its
// source, or a file Telegram refuses — and a .webm on disk says neither. So the
// container is read, the table is compared with the manifest, and (where the
// canvas the renderer uses is installed) frames are drawn and compared.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";

const ROOT = process.cwd();
const DIR = join(ROOT, "public", "brand", "emoji");
const require = createRequire(import.meta.url);
// The table and the kit load with no canvas: this suite runs where none is installed.
const { ALL, RANKS, ICONS, CHAINS, CHAIN_IDS, MORE, BADGES, SET3, SET5, SET6, SET7, SET8, SET9, FACES, PACKS } = require(join(ROOT, "scripts", "emoji", "emoji.js"));
const K = require(join(ROOT, "scripts", "emoji", "kit.js"));
const MANIFEST = JSON.parse(readFileSync(join(DIR, "manifest.json"), "utf8"));

type Entry = { id: string; group: string; label: string; emoji: string; use: string; chain?: string; pack: number };

test("the manifest lists exactly the table's emoji, in upload order: ranks, icons, chains", () => {
  assert.deepEqual(MANIFEST.emoji.map((e: { id: string }) => e.id), ALL.map((e: Entry) => e.id), "an emoji was added or removed without re-rendering the pack");
  for (const [i, m] of MANIFEST.emoji.entries()) {
    const e = ALL[i];
    assert.equal(m.n, i + 1);
    assert.equal(m.file, `${e.id}.webm`);
    assert.equal(m.emoji, e.emoji, `${e.id}: the manifest's emoji is not the table's`);
    assert.equal(m.label, e.label);
    assert.equal(m.group, e.group);
    assert.equal(m.set, e.pack, `${e.id}: the manifest puts it in another Telegram set than the table`);
  }
  const groups = ALL.map((e: Entry) => e.group);
  assert.deepEqual([...new Set(groups)], ["rank", "icon", "chain", "badge", "tier", "face"], "the groups are out of order");
});

// The pack is uploaded one file at a time, in manifest order, and a set already
// published (or half uploaded) in @Stickers keeps the order it was started
// with. So new emoji are only ever APPENDED: the first set's 96 never move.
const FIRST_SET = [
    "n1", "n2", "n3", "n4", "n5", "n6", "n7", "n8", "n9", "n10", "n11", "n12", "n13", "n14", "n15", "n16",
    "n17", "n18", "n19", "n20", "dexvra", "diamond", "fire", "bolt", "rocket", "new", "buy", "sell", "up",
    "down", "trend", "trenddown", "candles", "candlesdn", "drop", "mcap", "volume", "dollar", "coin",
    "wallet", "contract", "copy", "link", "search", "warning", "clock", "shield", "verified", "check",
    "cross", "holders", "user", "bot", "telegram", "x", "globe", "thumbsup", "x2", "x5", "x10", "x100",
    "megaphone", "lock", "crown", "trophy", "target", "swap", "star", "bell", "moon", "siren", "hourglass",
    "sparkle", "chain-solana", "chain-ethereum", "chain-bsc", "chain-base", "chain-robinhood", "chain-tron",
    "chain-sui", "chain-ton", "chain-polygon", "chain-arbitrum", "chain-optimism", "chain-avalanche",
    "chain-blast", "chain-sonic", "chain-unichain", "chain-abstract", "chain-apechain", "chain-aptos",
    "chain-berachain", "chain-hyperevm", "chain-plasma", "chain-sei", "chain-elysium",
];
// the second set (more.js), released after the first: frozen the same way
const SECOND_SET = [
  "whale", "moneybag", "bullet", "pin", "clip", "chat", "medal1", "medal2", "medal3", "gift", "key", "gear",
  "home", "next", "eyes", "heart", "party", "idea", "calendar", "blocked", "deposit", "withdraw", "receipt",
  "tag", "briefcase", "info", "question", "bull", "bear", "skull", "airdrop", "gas", "t-ca", "t-mc", "t-lp",
  "t-vol", "t-ath", "t-hot", "t-live", "t-soon", "t-gm", "t-gn", "t-top",
];
// the third set (set3.js and face.js)
const THIRD_SET = [
  "tier-diamond", "tier-gold", "tier-platinum", "tier-silver", "tier-bronze", "tier-xpress", "repost",
  "crew", "bar-on", "bar-off", "usd", "card", "pointdown", "pointright", "stopwatch", "reddown", "face-hi",
  "face-wink", "face-love", "face-lfg", "face-cool", "face-sad", "face-wow", "face-think", "face-sleep",
  "face-rekt",
];
// the fourth set (set4.js)
const FOURTH_SET = [
  "picture", "timesup", "broadcast", "trash", "memo", "folder", "test", "plus", "stop", "pause", "pointup",
  "play", "newmark",
];
// the fifth set (set5.js): the trade bot's, the "Dexvra Trade" Telegram set
const FIFTH_SET = [
  "location", "wave", "edit", "dev", "panel", "moneywings", "keyboard", "unlock", "lockkey", "sq-off", "sq-on",
  "checkbox", "external", "inbox", "leftright", "finish", "noentry", "scales", "turtle", "health", "backpack",
  "redflag", "id", "save", "back", "shuffle", "tools", "cabinet", "dot-on", "dot-off", "dot-none",
];
// the sixth and seventh sets (set6.js, set7.js), both back in "Dexvra"
const SIXTH_SET = ["mailbox", "mailbox-empty", "page"];
const SEVENTH_SET = ["bow", "mic", "telephone", "mobile"];
// the eighth set (set8.js), "Dexvra Extra"
const EIGHTH_SET = [
  "palette", "magnet", "film", "abc", "minus", "free", "box", "dish", "broom", "ruler", "dice", "lights",
  "mouse", "fishing", "swords", "cards", "puzzle", "ticket", "capsule", "planet", "mute", "news",
];
const RELEASED = [...FIRST_SET, ...SECOND_SET, ...THIRD_SET, ...FOURTH_SET, ...FIFTH_SET, ...SIXTH_SET, ...SEVENTH_SET, ...EIGHTH_SET];
test("released emoji keep their numbers: new emoji are appended, never slotted in", () => {
  assert.deepEqual(ALL.slice(0, RELEASED.length).map((e: Entry) => e.id), RELEASED, "an emoji was inserted or moved inside a released set — every number after it shifts");
  assert.ok(ALL.length > RELEASED.length, "the ninth set is missing");
});

// ⚠️ Telegram takes at most 200 emoji in one set. The pack is uploaded as more
// than one (emoji.js PACKS). A set need not be one run of numbers (the sixth set
// went back into "Dexvra", which had room); what matters is that every emoji is
// in a set, that no set is over 200, and that a released emoji never moves.
test("every Telegram set holds at most 200 emoji, and a released emoji never changes set", () => {
  for (const p of PACKS) {
    const n = ALL.filter((e: Entry) => e.pack === p.n).length;
    assert.ok(n > 0 && n <= 200, `set ${p.n} (${p.name}) holds ${n} emoji — Telegram takes at most 200`);
  }
  for (const e of ALL) assert.ok(PACKS.some((p: { n: number }) => p.n === e.pack), `${e.id} is in no Telegram set`);
  const first = [...FIRST_SET, ...SECOND_SET, ...THIRD_SET, ...FOURTH_SET];
  for (const id of first) assert.equal(ALL.find((e: Entry) => e.id === id).pack, 1, `${id} moved out of the "Dexvra" set`);
  for (const e of SET5) assert.equal(e.pack, 2, `${e.id} (the trade bot set) is not in "Dexvra Trade"`);
  for (const e of SET6) assert.equal(e.pack, 1, `${e.id} (the main bot's) is not in "Dexvra"`);
  for (const e of SET7) assert.equal(e.pack, 1, `${e.id} (set 7) is not in "Dexvra"`);
  // "Dexvra" was full (185 + 22 is past 200), so set 8 is its own Telegram set
  for (const e of SET8) assert.equal(e.pack, 3, `${e.id} (set 8) is not in "Dexvra Extra"`);
  for (const e of SET9) assert.equal(e.pack, 3, `${e.id} (set 9) is not in "Dexvra Extra"`);
  assert.deepEqual(MANIFEST.sets.map((x: { n: number; count: number }) => [x.n, x.count]), PACKS.map((p: { n: number }) => [p.n, ALL.filter((e: Entry) => e.pack === p.n).length]));
});

test("every emoji has a unique id and an emoji to be uploaded under", () => {
  const ids = ALL.map((e: Entry) => e.id);
  assert.equal(new Set(ids).size, ids.length, "two emoji share an id, so one file overwrites the other");
  for (const e of ALL as Entry[]) {
    assert.ok(e.emoji && /\p{Extended_Pictographic}|\p{Emoji_Presentation}|⃣/u.test(e.emoji), `${e.id} has no emoji for @Stickers`);
    assert.ok(e.label && e.use, `${e.id} has no label or use`);
  }
});

test("the ranks run 1 to 20, and 1–10 carry their keycap", () => {
  assert.deepEqual(RANKS.map((e: Entry) => e.label), Array.from({ length: 20 }, (_, i) => String(i + 1)));
  const keycaps = ["1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣", "6️⃣", "7️⃣", "8️⃣", "9️⃣", "🔟"];
  RANKS.slice(0, 10).forEach((e: Entry, i: number) => assert.equal(e.emoji, keycaps[i]));
});

test("every chain the site draws is in the pack, and every chain in the pack has its mark", () => {
  const marks = readdirSync(join(ROOT, "public", "chains")).filter((f) => f.endsWith(".svg")).map((f) => f.replace(/\.svg$/, "")).sort();
  assert.deepEqual([...CHAIN_IDS].sort(), marks, "a chain's mark is missing from the pack, or the pack names a chain with no mark");
  for (const c of CHAINS as Entry[]) assert.ok(existsSync(join(ROOT, "public", "chains", `${c.chain}.svg`)));
  assert.ok(ICONS.length >= 40, "the icon set is too small to be the set");
});

// "tambahkan emoji2 penting lainyaa": the second set is what the bots say most
// that the first set did not have, and a crypto chat's usual few.
test("the second set carries the emoji the bots use most", () => {
  const have = new Set((ALL as Entry[]).map((e) => e.emoji));
  for (const ch of ["🐋", "💰", "🔹", "📌", "💬", "🥇", "🥈", "🥉", "⚙️", "🏠", "📥", "📤", "⛽", "🐂", "🐻", "💀", "🪂", "❤️", "👀", "🎁"]) {
    assert.ok(have.has(ch), `no emoji in the pack is uploaded under ${ch}`);
  }
  assert.deepEqual(BADGES.map((e: Entry) => e.label), ["CA", "MC", "LP", "VOL", "ATH", "HOT", "LIVE", "SOON", "GM", "GN", "TOP"]);
  assert.ok(MORE.every((e: Entry) => e.group === "icon"));
});

// "ok tambahkan semuanya": the third set is what the posts and the raid card
// show and the pack still lacked, and Dexbot himself.
// "nomor 1 sampai 5 emojinyaa untuk tier paket listing trending": a ranked tier
// badge carries the TIER number a buyer paid for — packages.js's own rank —
// never the medal number of the character it is uploaded under (🥈 is Tier #4).
test("each ranked tier badge carries its tier number from packages.js", () => {
  const { LISTING_TIERS } = require(join(ROOT, "bot", "src", "config", "packages.js"));
  const tiers = ALL.filter((e: Entry) => e.group === "tier");
  assert.equal(tiers.length, LISTING_TIERS.length, "a listing tier has no badge, or a badge has no tier");
  for (const e of tiers) {
    const t = LISTING_TIERS.find((x: { key: string }) => `tier-${x.key.toLowerCase()}` === e.id);
    assert.ok(t, `${e.id} is not a listing tier`);
    assert.equal((e as Entry & { rank: number }).rank, t.rank, `${e.id} carries ${(e as Entry & { rank: number }).rank}, but ${t.label} is Tier #${t.rank}`);
    if (t.rank) assert.match(e.use, new RegExp(`Tier #${t.rank}\\b`), `${e.id}'s use does not say Tier #${t.rank}`);
  }
});

// The slot tables in bot/src/templates.js are the one source of each slot's
// default (TIER_SLOTS → tier_emojis, RAID_STYLE_SLOTS → raid_style and the raid
// card's per-field fallback): [pack key, the plain character it shipped as].
const slotTable = (name: string): [string, string][] => {
  const src = readFileSync(join(ROOT, "bot", "src", "templates.js"), "utf8");
  const m = new RegExp(`const ${name} = \\[((?:\\["[^"]+", "[^"]+"\\],?\\s*)+)\\];`).exec(src);
  assert.ok(m, `${name} was not found in bot/src/templates.js`);
  return [...m[1].matchAll(/\["([^"]+)", "([^"]+)"\]/g)].map((x) => [x[1], x[2]]);
};

test("each tier badge is uploaded under the character the admin bot's tier_emojis ships", () => {
  const shipped = Object.fromEntries(slotTable("TIER_SLOTS"));
  assert.deepEqual(Object.keys(shipped), ["diamond", "gold", "platinum", "silver", "bronze", "xpress"]);
  for (const [tier, ch] of Object.entries(shipped)) {
    const e = (ALL as Entry[]).find((x) => x.id === `tier-${tier}`);
    assert.ok(e, `no badge for the ${tier} tier`);
    assert.equal(e.emoji, ch, `the ${tier} badge is uploaded under ${e.emoji}, and the template ships ${ch}`);
  }
});

test("every icon the raid card draws is in the pack, as the slot it fills", () => {
  const slots = slotTable("RAID_STYLE_SLOTS");
  assert.deepEqual(slots.map(([k]) => k), ["heart", "chat", "repost", "crew", "bar-on", "bar-off"]);
  for (const [key, ch] of slots) {
    const e = (ALL as Entry[]).find((x) => x.id === key);
    assert.ok(e, `the raid card's ${ch} names "${key}", which is not in the pack`);
    // ▰ ▱ are not emoji, and @Stickers takes only an emoji with a file: the bar's
    // segments are uploaded under 🟩 ⬜ and say which character they stand for
    if (ch === "▰" || ch === "▱") assert.ok(e.use.includes(ch), `${e.id} does not say it stands for ${ch}`);
    else assert.equal(e.emoji, ch, `${key} is uploaded under ${e.emoji}, and the raid card ships ${ch}`);
  }
  // the bar's segments sit side by side, so they have no tile
  for (const id of ["bar-on", "bar-off"]) assert.equal((ALL as (Entry & { tile?: boolean })[]).find((e) => e.id === id)!.tile, false, `${id} must be drawn bare to read as one bar`);
});

test("ten Dexbot faces, each rendered from the mascot's own model", () => {
  assert.equal(FACES.length, 10);
  const src = readFileSync(join(ROOT, "scripts", "emoji", "face.js"), "utf8");
  assert.match(src, /require\(path\.join\(ROOT, "scripts", "mascot", "dexbot\.js"\)\)/, "the faces are not rendered by the mascot's renderer — a redrawn robot is a second robot");
  const { FACES: F } = require(join(ROOT, "scripts", "emoji", "face.js"));
  for (const f of F) {
    // every pose is periodic: the loop's end is its start
    const a = JSON.stringify(f.pose(0), (_k, v) => (typeof v === "number" ? Math.round(v * 1e6) / 1e6 + 0 : v));
    const b = JSON.stringify(f.pose(1), (_k, v) => (typeof v === "number" ? Math.round(v * 1e6) / 1e6 + 0 : v));
    assert.equal(b, a, `${f.id}: the pose at the end of the loop is not the pose at its start`);
  }
});

// ── the files ───────────────────────────────────────────────────────────────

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
  assert.equal(b.readUInt32BE(0), 0x1a45dfa3, `${file} is not a WebM`);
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
      else if (e.id === 0xa3 || e.id === 0xa1) out.frames++;
      else if (e.id === 0x75a1) out.alphaFrames++;
      if (MASTERS.has(e.id)) walk(e.start, e.end);
    }
  };
  walk(0, b.length);
  return { ...out, seconds: (out.duration * out.scale) / 1e9 };
}

test("every emoji is a video emoji Telegram accepts: VP9 with alpha, no audio, 100×100, ≤ 3 s, ≤ 30 fps, ≤ 64 KB", () => {
  const v = MANIFEST.video;
  assert.equal(v.px, 100);
  assert.ok(v.fps <= 30 && v.seconds <= 3);
  assert.ok(v.maxBytes <= 64_000, "the budget is past Telegram's 64 KB for a custom emoji");
  // and the renderer's own budget, so the next render cannot quietly exceed it
  const budget = /const BUDGET = ([\d_]+)/.exec(readFileSync(join(ROOT, "scripts", "emoji", "render.js"), "utf8"));
  assert.ok(budget && Number(budget[1].replace(/_/g, "")) <= 64_000, "render.js's BUDGET is past 64 KB");
  for (const m of MANIFEST.emoji) {
    const f = webm(m.file);
    assert.deepEqual(f.codecs, ["V_VP9"], `${m.file}: one VP9 track and nothing else`);
    assert.deepEqual(f.trackTypes, [1], `${m.file} carries a track that is not video`);
    assert.equal(f.width, 100, `${m.file} width — a custom emoji is exactly 100 px`);
    assert.equal(f.height, 100, `${m.file} height`);
    assert.equal(f.alphaMode, 1, `${m.file} declares no alpha: a tile on a black square`);
    assert.ok(f.frames > 0 && f.alphaFrames === f.frames, `${m.file}: ${f.alphaFrames} of ${f.frames} frames carry an alpha plane`);
    // the stricter reading of "64 KB": 64,000 bytes
    assert.ok(f.bytes <= 64_000, `${m.file} is ${f.bytes} bytes — Telegram refuses a custom emoji over 64 KB`);
    assert.ok(f.seconds > 0.5 && f.seconds <= 3, `${m.file} runs ${f.seconds}s`);
    assert.ok(f.frames / f.seconds <= 30.5, `${m.file} is ${(f.frames / f.seconds).toFixed(1)} fps`);
    assert.equal(f.frames, Math.round(v.seconds * v.fps), `${m.file} has ${f.frames} frames — an older render`);
  }
});

test("nothing in the folder that the manifest does not list", () => {
  const listed = new Set(["manifest.json", ...MANIFEST.emoji.map((m: { file: string }) => m.file)]);
  for (const f of readdirSync(DIR)) assert.ok(listed.has(f), `public/brand/emoji/${f} is not in the manifest — left over from a removed emoji`);
});

// ── the look ────────────────────────────────────────────────────────────────

// "ga usah ada gambar kuningnya": no gold or yellow anywhere in the pack's own
// drawing. (A chain's mark is that chain's — BNB Chain's is yellow — and lives
// in public/chains, not here.)
const yellow = (h: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  if (mx - mn < 0.25) return false;
  const hue = mx === r ? ((g - b) / (mx - mn)) * 60 : mx === g ? (2 + (b - r) / (mx - mn)) * 60 : (4 + (r - g) / (mx - mn)) * 60;
  const H = (hue + 360) % 360;
  return H >= 30 && H <= 70;
};
test("the pack is in the brand's colours: nothing gold, nothing yellow", () => {
  for (const file of ["kit.js", "emoji.js", "more.js", "set3.js", "face.js", "set4.js", "set5.js", "set6.js", "set7.js", "set8.js", "set9.js"]) {
    const src = readFileSync(join(ROOT, "scripts", "emoji", file), "utf8");
    for (const h of src.match(/#[0-9a-fA-F]{6}\b/g) || []) assert.ok(!yellow(h), `scripts/emoji/${file} draws in ${h}, which is gold`);
  }
  for (const p of Object.values(K.PAL) as Record<string, unknown>[]) for (const v of Object.values(p).flat()) if (typeof v === "string" && v.startsWith("#")) assert.ok(!yellow(v));
});

test("the loop helpers are periodic, and frame 0 has no shine on it", () => {
  for (const [c, w] of [[0.3, 0.05], [0.9, 0.1], [0.02, 0.05]]) assert.ok(Math.abs(K.bump(0, c, w) - K.bump(1, c, w)) < 1e-12);
  assert.ok(Math.abs(K.wave(0, 3, 0.2) - K.wave(1, 3, 0.2)) < 1e-9);
  // every window a glyph waits on has not begun at t = 0
  assert.equal(K.win(0, 0.18, 0.48), 0);
  // a bump the table centres mid-loop is nothing at the start
  assert.ok(K.bump(0, 0.3, 0.07) < 1e-6);
});

// ── frames, where the renderer's canvas is installed ────────────────────────

let draw: { frame: (e: unknown, t: number, A: unknown, o?: { shine?: boolean }) => { getContext: (k: string) => { getImageData: (x: number, y: number, w: number, h: number) => { data: Uint8ClampedArray } } }; loadChains: () => Promise<unknown>; loadFaces: () => Promise<Record<string, unknown>> } | null = null;
try { draw = require(join(ROOT, "scripts", "emoji", "draw.js")); } catch { draw = null; }
const pixels = (c: ReturnType<NonNullable<typeof draw>["frame"]>) => c.getContext("2d").getImageData(0, 0, 100, 100).data;

// A Dexbot face needs its 3D frames (rendered once by the renderer, with a
// Chromium); where they have not been rendered, that face is left out here.
const drawable = (A: { faces: Record<string, unknown> }) => (ALL as (Entry & { face?: boolean })[]).filter((e) => !e.face || A.faces[e.id]);
test("every loop ends where it began, and every emoji is a tile with transparent corners", { skip: draw ? false : "no canvas (bot/node_modules) here" }, async () => {
  const A = { chains: await draw!.loadChains(), faces: await draw!.loadFaces() };
  for (const e of drawable(A)) {
    const a = pixels(draw!.frame(e, 0, A));
    const b = pixels(draw!.frame(e, 1, A));
    let worst = 0, off = 0;
    for (let i = 0; i < a.length; i++) { const d = Math.abs(a[i] - b[i]); worst = Math.max(worst, d); if (d > 8) off++; }
    assert.ok(off <= 4, `${e.id}: the last frame does not lead into the first (${off} channels off, worst ${worst})`);
    // the corner is outside the rounded tile; the middle is the tile
    assert.ok(a[3] < 10, `${e.id}: the corner is not transparent`);
    // a bare emoji (the bar's segments) has no tile behind it: above the segment is empty
    if ((e as { tile?: boolean }).tile === false) assert.ok(a[(12 * 100 + 50) * 4 + 3] < 10, `${e.id} is drawn on a tile, and a row of them would read as boxes, not a bar`);
    assert.equal(a[(50 * 100 + 50) * 4 + 3], 255, `${e.id}: the middle of the tile is not opaque`);
  }
});

test("a ranked tier badge draws its own number, and each number differently", { skip: draw ? false : "no canvas (bot/node_modules) here" }, async () => {
  const A = { chains: await draw!.loadChains(), faces: {} };
  const ranked = ALL.filter((e: Entry & { rank?: number }) => e.group === "tier" && e.rank);
  assert.equal(ranked.length, 5);
  for (const e of ranked as (Entry & { rank: number })[]) {
    const own = pixels(draw!.frame(e, 0, A, { shine: false }));
    for (let r = 1; r <= 5; r++) {
      const other = pixels(draw!.frame({ ...e, rank: r }, 0, A, { shine: false }));
      let n = 0;
      for (let i = 0; i < own.length; i += 4) if (Math.abs(own[i] - other[i]) + Math.abs(own[i + 1] - other[i + 1]) + Math.abs(own[i + 2] - other[i + 2]) > 60) n++;
      if (r === e.rank) assert.equal(n, 0, `${e.id} drawn with its own rank is not the badge`);
      else assert.ok(n > 25, `${e.id} drawn as ${r} looks like ${e.rank} (${n} pixels differ) — the number is not drawn from the rank`);
    }
  }
});

test("every emoji moves", { skip: draw ? false : "no canvas (bot/node_modules) here" }, async () => {
  const A = { chains: await draw!.loadChains(), faces: await draw!.loadFaces() };
  for (const e of drawable(A)) {
    // the shine is left out: it crosses every emoji, so it would answer for all of them
    const a = pixels(draw!.frame(e, 0, A, { shine: false }));
    let most = 0;
    for (const t of [0.15, 0.3, 0.34, 0.45, 0.6, 0.75]) {
      const b = pixels(draw!.frame(e, t, A, { shine: false }));
      let n = 0;
      // the middle of the tile only: the rim's light runs round every emoji
      for (let y = 20; y < 80; y++) for (let x = 20; x < 80; x++) { const i = (y * 100 + x) * 4; if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 60) n++; }
      most = Math.max(most, n);
    }
    assert.ok(most > 60, `${e.id}: nothing in the middle of the tile moves (${most} pixels at most)`);
  }
});
