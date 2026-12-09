// The Dexvra emoji ids: read back from the published sets (scripts/emoji-ids.js),
// loaded by every bot (shared/emoji/dexvraIds.js), and used by the board's
// built-ins and the post icons — or not at all, while nothing is published.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const REPO = path.join(__dirname, "..", "..");
const MANIFEST = JSON.parse(fs.readFileSync(path.join(REPO, "public", "brand", "emoji", "manifest.json"), "utf8"));
const { ALIASES, TRADE_BOT } = require(path.join(REPO, "scripts", "emoji", "emoji.js"));
const { buildIds, tradeChainsFrom } = require("../scripts/emoji-ids");
const TRADE_CHAINS = tradeChainsFrom(fs.readFileSync(path.join(REPO, "tradebot", "chains.js"), "utf8"));

// a fake Telegram: every pack emoji uploaded under its character, in order, id 5…<n>
const fakeId = (n) => String(5000000000000000000n + BigInt(n));
const stickersFor = (drop = []) => {
  const out = {};
  for (const e of MANIFEST.emoji) {
    if (drop.includes(e.id)) continue;
    (out[e.set] = out[e.set] || []).push({ emoji: e.emoji, custom_emoji_id: fakeId(e.n), type: "custom_emoji" });
  }
  return out;
};
const build = (stickers) => buildIds({ manifest: MANIFEST, stickers, setNames: ["dexvra", "dexvratrade"], aliases: ALIASES, tradeBot: TRADE_BOT, tradeChains: TRADE_CHAINS });
const byId = (id) => MANIFEST.emoji.find((e) => e.id === id);

test("every pack emoji is matched to ITS sticker, a character used twice to its uploads in turn", () => {
  const { file, report } = build(stickersFor());
  assert.equal(Object.keys(file.byKey).length, MANIFEST.emoji.length);
  for (const e of MANIFEST.emoji) assert.equal(file.byKey[e.id].id, fakeId(e.n), `${e.id} got another emoji's id`);
  // 🔥 is the fire icon and the HOT badge; 💎 the Dexvra gem, TON's mark and the Diamond tier
  assert.notEqual(file.byKey.fire.id, file.byKey["t-hot"].id);
  assert.notEqual(file.byKey["tier-diamond"].id, file.byKey["chain-ton"].id);
  for (const r of report) assert.equal(r.matched, r.want);
});

test("a pack emoji with no sticker is reported and left out — never given a neighbour's id", () => {
  const { file, report } = build(stickersFor(["mailbox", "dot-on"]));
  assert.equal(file.byKey.mailbox, undefined);
  assert.equal(file.byKey["dot-on"], undefined);
  assert.deepEqual(report.flatMap((r) => r.missing.map((e) => e.id)).sort(), ["dot-on", "mailbox"]);
  // and the emoji after it still gets its own
  assert.equal(file.byKey["mailbox-empty"].id, fakeId(byId("mailbox-empty").n));
});

test("an id that is not Telegram's (not digits) is never believed", () => {
  const st = stickersFor();
  st[1][0].custom_emoji_id = "not-an-id";
  const { file } = build(st);
  assert.equal(file.byKey.n1, undefined);
});

test("a character means its FIRST upload for the main bot, and what the trade bot means for the trade bot", () => {
  const { file } = build(stickersFor());
  assert.equal(file.byChar["🔥"], file.byKey.fire.id, "🔥 is the fire icon, not the HOT badge");
  assert.equal(file.byChar["🟢"], file.byKey.buy.id);
  assert.equal(file.byChar["🔎"], file.byKey.search.id, "an alias resolves");
  // the trade bot: status dots, and chains by KEY (it writes 🔷 for Arbitrum)
  assert.equal(file.tradeByChar["🟢"], file.byKey["dot-on"].id);
  assert.equal(file.tradeByChar["⚪"], file.byKey["dot-none"].id);
  assert.equal(file.tradeByChar["🔷"], file.byKey["chain-arbitrum"].id);
  assert.equal(file.tradeByChar["⟠"], file.byKey["chain-ethereum"].id);
});

// ── the bots, with the ids published ─────────────────────────────────────────
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dexvra-ids-"));
fs.writeFileSync(path.join(dir, "ids.local.json"), JSON.stringify(build(stickersFor()).file));
process.env.DEXVRA_EMOJI_DIR = dir;
const pe = require("../src/config/premiumEmoji");
const tpl = require("../src/templates");
const mk = (char, key) => `[${char}](emoji/${fakeId(byId(key).n)})`;
const textOf = (v) => (typeof v === "string" ? v : (v && v.text) || "");

test("the board's ranks are Dexvra's, 🔟 included", () => {
  for (let i = 1; i <= 10; i++) assert.equal(pe.idOf(pe.rankDefault(i)), fakeId(byId(`n${i}`).n), `rank ${i}`);
});

test("the board's chains are Dexvra's — every chain the pack draws — with the old fallback characters", () => {
  assert.equal(pe.chainDefault("solana"), mk("🧂", "chain-solana"), "the fallback character stays what a viewer saw");
  assert.equal(pe.idOf(pe.chainDefault("sonic")), fakeId(byId("chain-sonic").n), "a chain the old pack had no logo for");
  assert.equal(pe.idOf(pe.chainDefault("arbitrum")), fakeId(byId("chain-arbitrum").n));
});

test("a chain the pack added promotes only in its own chain: a 🔴 badge is not Optimism's logo", () => {
  assert.equal(pe.promote("🔴"), "🔴");
  assert.equal(pe.promote("⚪"), "⚪");
  assert.equal(pe.idOf(pe.promoteChain("optimism", "🔴")), fakeId(byId("chain-optimism").n));
});

test("the post icons are Dexvra's, by what each one means there", () => {
  const listing = textOf(tpl.baseValue("post_listing_tiered"));
  assert.ok(listing.includes(mk("🚨", "siren")), "🚨 is the siren");
  assert.ok(listing.includes(mk("❌", "x") + " [X]"), "❌ in front of an X link is the X logo");
  assert.ok(!listing.includes(mk("❌", "cross") + " [X]"), "…never the red cross");
  const groups = tpl.keys().map((k) => textOf(tpl.baseValue(k))).join("\n");
  assert.ok(groups.includes(mk("🟢", "dot-on") + " **Group tools"), "🟢 there is a status dot, not the BUY badge");
  assert.ok(groups.includes(mk("❌", "cross") + " That doesn't look like a contract address"), "an error's ❌ is the red cross");
});

// ── and with nothing published ───────────────────────────────────────────────
test("not published, or DEXVRA_EMOJI=0: every built-in is exactly what it was", () => {
  const probe = `const pe=require("./src/config/premiumEmoji");const t=require("./src/templates");` +
    `const v=t.baseValue("post_listing_tiered");const l=typeof v==="string"?v:v.text;` +
    `process.stdout.write(JSON.stringify([pe.rankDefault(1),pe.rankDefault(10),pe.chainDefault("solana"),pe.chainDefault("sonic"),l.includes("emoji/5395695537687123235")]))`;
  const run = (env) => JSON.parse(execFileSync(process.execPath, ["-e", probe], { cwd: path.join(__dirname, ".."), env: { ...process.env, ...env } }).toString());
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), "dexvra-ids-none-"));
  const expect = ["[1️⃣](emoji/5458739215141455499)", "🔟", "[🧂](emoji/5382023248034677414)", null, true];
  assert.deepEqual(run({ DEXVRA_EMOJI_DIR: empty }), expect, "with no ids file");
  assert.deepEqual(run({ DEXVRA_EMOJI_DIR: dir, DEXVRA_EMOJI: "0" }), expect, "with the switch off");
});

test("an ids file that cannot be read is ignored, and a bad id in it is dropped", () => {
  const bad = fs.mkdtempSync(path.join(os.tmpdir(), "dexvra-ids-bad-"));
  fs.writeFileSync(path.join(bad, "ids.json"), "{ not json");
  fs.writeFileSync(path.join(bad, "ids.local.json"), JSON.stringify({ byKey: { n1: { id: "12abc", char: "1️⃣" }, n2: { id: "5000000000000000002", char: "2️⃣" } } }));
  const out = execFileSync(process.execPath, ["-e", `const d=require("../shared/emoji/dexvraIds");process.stdout.write(JSON.stringify([d.idOf("n1"),d.idOf("n2")]))`],
    { cwd: path.join(__dirname, ".."), env: { ...process.env, DEXVRA_EMOJI_DIR: bad }, stdio: ["ignore", "pipe", "pipe"] }).toString();
  assert.deepEqual(JSON.parse(out), [null, "5000000000000000002"]);
});

test("the trade bot's lookups: ⬜ its unselected box, ✖ never premium (the pack's ✖ is the X logo)", () => {
  const out = execFileSync(process.execPath, ["-e",
    `const d=require("../shared/emoji/dexvraIds");process.stdout.write(JSON.stringify([d.tradeIdForChar("⬜"),d.tradeIdForChar("✖️"),d.idForChar("✖"),d.tradeIdForChar("🟢"),d.idForChar("🟢")]))`],
    { cwd: path.join(__dirname, ".."), env: { ...process.env, DEXVRA_EMOJI_DIR: dir } }).toString();
  const [box, cancelTrade, xMain, greenTrade, greenMain] = JSON.parse(out);
  assert.equal(box, fakeId(byId("sq-off").n));
  assert.equal(cancelTrade, null, "✖ stays plain in the trade bot");
  assert.equal(xMain, fakeId(byId("x").n), "…while the main bot's ✖ is the X logo");
  assert.equal(greenTrade, fakeId(byId("dot-on").n));
  assert.equal(greenMain, fakeId(byId("buy").n));
});
