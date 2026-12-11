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
const { ALIASES, TRADE_BOT, MAIN_BOT } = require(path.join(REPO, "scripts", "emoji", "emoji.js"));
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
const build = (stickers) => buildIds({ manifest: MANIFEST, stickers, setNames: ["dexvra", "dexvratrade"], aliases: ALIASES, tradeBot: TRADE_BOT, tradeChains: TRADE_CHAINS, mainBot: MAIN_BOT });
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

test("a character means its FIRST upload for the main bot (or what MAIN_BOT says), and what the trade bot means for the trade bot", () => {
  const { file } = build(stickersFor());
  assert.equal(file.byChar["🔥"], file.byKey.fire.id, "🔥 is the fire icon, not the HOT badge");
  // the main bot's templates print 🟢 🔴 as ON/OFF ("🟢 Buy bot on") and 🌀 as
  // "verifying…": the first upload under each is the BUY badge, the SELL badge
  // and Elysium's mark, which is not what any of those lines means
  assert.equal(file.byChar["🟢"], file.byKey["dot-on"].id, "🟢 is a status dot in the main bot, not the BUY badge");
  assert.equal(file.byChar["🔴"], file.byKey["dot-off"].id);
  assert.equal(file.byChar["🌀"], file.byKey.hourglass.id, "🌀 'Verifying your payment' is the hourglass, not Elysium");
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
  // a plain board emoji now animates as Dexvra's of that character — as the MAIN
  // bot means it: 🔴 a red status dot, ⚪ a hollow one, never a chain's logo
  assert.equal(pe.idOf(pe.promote("🔴")), fakeId(byId("dot-off").n));
  assert.equal(pe.idOf(pe.promote("⚪")), fakeId(byId("dot-none").n));
  assert.notEqual(pe.idOf(pe.promote("🔴")), fakeId(byId("chain-optimism").n));
  assert.equal(pe.idOf(pe.promote("🚀")), fakeId(byId("rocket").n), "any plain emoji Dexvra has");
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
  assert.equal(xMain, null, "…and in the main bot: its code means ✖ as 'Close' (MAIN_BOT), never the X logo");
  assert.equal(greenTrade, fakeId(byId("dot-on").n));
  assert.equal(greenMain, fakeId(byId("dot-on").n), "the main bot's 🟢 is a status dot too (MAIN_BOT)");
});

// ── the emoji-only slots, with the ids published ─────────────────────────────
const fmt = require("../src/channels/format");
const tb = require("../src/services/trendingBoard");
const { CHAIN_ORDER } = require("../src/config/chains");
const idIn = (frag) => (/\(emoji\/(\d+)\)/.exec(String(frag)) || [])[1] || null;
const idFor = (key) => fakeId(byId(key).n);

test("every slot default is the Dexvra emoji of that MEANING, by key, never by character", () => {
  const tiers = fmt.emojiMapTemplate("tier_emojis");
  for (const k of ["diamond", "gold", "platinum", "silver", "bronze", "xpress"]) assert.equal(idIn(tiers[k]), idFor(`tier-${k}`), `the ${k} badge`);
  // 💎 is the Diamond TIER badge here, not the Dexvra gem uploaded first under 💎
  assert.notEqual(idIn(tiers.diamond), idFor("dexvra"));
  const chains = fmt.emojiMapTemplate("chain_emojis");
  for (const c of CHAIN_ORDER) assert.equal(idIn(chains[c]), idFor(`chain-${c}`), `${c}'s mark`);
  // plasma's plain default is 🟢 — the chain's mark, not a status dot or the BUY badge
  assert.equal(idIn(chains.plasma), idFor("chain-plasma"));
  const social = fmt.emojiMapTemplate("social_emojis");
  assert.deepEqual([idIn(social.website), idIn(social.x), idIn(social.telegram)], [idFor("globe"), idFor("x"), idFor("telegram")]);
  assert.equal(idIn(fmt.liqEmoji()), idFor("drop"));
  const buy = String(tpl.DEFAULTS.group_buy_style).split("|");
  assert.deepEqual(buy.map(idIn), [idFor("dot-on"), idFor("whale")], "the buy row: a green dot and the whale, not the BUY badge");
  const raid = String(tpl.DEFAULTS.raid_style).split("|");
  assert.deepEqual(raid.map(idIn), ["heart", "chat", "repost", "crew", "bar-on", "bar-off"].map(idFor));
  // ▰ ▱ are not emoji: the bar shows the characters it was uploaded under to a reader without Premium
  assert.deepEqual(raid.slice(4).map((f) => pe.charOf(f)), ["🟩", "⬜"]);
  assert.deepEqual(require("../src/raid/card").STYLE_DEFAULT, raid, "the card's per-field fallback is the same row");
});

test("a chain the saved map does not list, and every surface reading a slot, get Dexvra's emoji", async () => {
  // an operator's map saved before Elysium existed must not leave it as 💠
  try {
    await tpl.setTemplate("chain_emojis", "solana = 🟣");
    assert.equal(idIn(fmt.chainEmoji("elysium")), idFor("chain-elysium"));
  } finally {
    await tpl.resetTemplate("chain_emojis");
  }
  // the editor lists the default as it is posted (😀 Swap emoji reads baseValue)
  assert.equal(idIn(tpl.baseValue("tier_emojis")), idFor("tier-diamond"), "the editor shows Dexvra's badge, not a plain 💎");
  assert.equal(idIn(fmt.tierBadge("gold")), idFor("tier-gold"));
  assert.equal(fmt.tierBadgeChar("gold"), "🥇", "the plain-text surfaces (X, buttons) still get the character");
  assert.equal(idIn(tb.DEFAULT_TITLE_EMOJI), idFor("fire"));
  assert.equal(idIn(tb.DEFAULT_NEW_EMOJI), idFor("newmark"));
});

test("a saved slot still holding the OLD plain default takes Dexvra's emoji; anything else the operator wrote is kept", async () => {
  try {
    await tpl.setTemplate("chain_emojis", "solana = 🟣\nplasma = 🟢\nbase = 🌞");
    const m = fmt.emojiMapTemplate("chain_emojis");
    assert.equal(idIn(m.solana), idFor("chain-solana"), "the old plain default is not a choice");
    assert.equal(idIn(m.plasma), idFor("chain-plasma"), "…and is resolved by the chain, never by its character");
    assert.equal(m.base, "🌞", "an emoji the operator chose stays exactly");
    await tpl.setTemplate("liq_emoji", "💧");
    assert.equal(idIn(fmt.liqEmoji()), idFor("drop"));
    await tpl.setTemplate("raid_style", "❤️|💬|🔁|🤝|▰|▱");
    // ▰ ▱ saved as the old default would never animate (not emoji): they take the current default
    const style = require("../src/raid/card").raidStyle();
    assert.deepEqual(style.map(idIn), ["heart", "chat", "repost", "crew", "bar-on", "bar-off"].map(idFor));
    await tpl.setTemplate("raid_style", "❤️|💬|🔁|🤝|🟥|⬛");
    const mine = require("../src/raid/card").raidStyle();
    assert.deepEqual(mine.slice(4), ["🟥", "⬛"], "a bar the operator chose stays theirs");
  } finally {
    await tpl.resetTemplate("chain_emojis");
    await tpl.resetTemplate("liq_emoji");
    await tpl.resetTemplate("raid_style");
  }
});

test("a saved board title or mark that is the old plain default is not operator intent", async () => {
  const { saveJSON } = require("../src/helpers/persist");
  try {
    // a store written before the sets existed, holding the plain defaults of the day
    await saveJSON("trendingBoard.json", { chainLogos: {}, rankEmojis: [], titleEmoji: "🔥", newEmoji: "🌩️" });
    assert.equal(idIn(tb.titleEmoji()), idFor("fire"), "a saved 🔥 does not shadow Dexvra's fire");
    assert.equal(idIn(tb.newEmoji()), idFor("newmark"));
    assert.equal(await tb.setTitleEmoji("🔥"), null, "setting the plain default stores nothing");
    await tb.setTitleEmoji("🚀");
    assert.equal(pe.charOf(tb.titleEmoji()), "🚀", "an emoji the operator chose stays theirs");
  } finally {
    await tb.reset();
  }
});

test("every PLAIN emoji in a template animates once published — as the main bot means it, a var's included", () => {
  const on = tpl.render("buybot_on", {});
  const ce = (r) => r.entities.filter((e) => e.type === "custom_emoji");
  assert.equal(ce(on)[0].custom_emoji_id, idFor("dot-on"), "🟢 'Buy bot on' is a green dot");
  assert.equal(ce(tpl.render("buybot_off", {}))[0].custom_emoji_id, idFor("dot-off"));
  assert.equal(ce(tpl.render("checking_payment", {}))[0].custom_emoji_id, idFor("hourglass"));
  // the RULE CHANGED ("saya ingin semua emoji pakai emoji dexvra"): a var's
  // emoji becomes Dexvra's too, in templates.render's final pass — the text
  // itself is still never rewritten, only an entity is laid over the emoji
  const r = tpl.renderValue("🚀 {name}", { name: "Moon 🚀 Coin" });
  assert.equal(r.text, "🚀 Moon 🚀 Coin", "the characters are the project's own");
  assert.deepEqual(ce(r).map((e) => e.offset), [0, r.text.indexOf("🚀", 1)], "the var's 🚀 is Dexvra's too");
  // a legacy HTML template keeps its HTML path
  assert.ok(tpl.renderValue("<b>🚀 hi</b>", {}).html != null);
  // PREMIUM_EMOJI_PROMOTE=0 keeps every template exactly as stored
  process.env.PREMIUM_EMOJI_PROMOTE = "0";
  try {
    assert.equal(ce(tpl.render("buybot_on", {})).length, 0);
  } finally {
    delete process.env.PREMIUM_EMOJI_PROMOTE;
  }
});

test("not published: every slot default and every template is exactly what it was", () => {
  const probe = `const t=require("./src/templates");const tb=require("./src/services/trendingBoard");` +
    `const r=t.render("buybot_on",{});` +
    `process.stdout.write(JSON.stringify([t.DEFAULTS.tier_emojis,t.DEFAULTS.chain_emojis,t.DEFAULTS.liq_emoji,t.DEFAULTS.social_emojis,t.DEFAULTS.group_buy_style,t.DEFAULTS.raid_style,tb.DEFAULT_TITLE_EMOJI,tb.DEFAULT_NEW_EMOJI,r.entities.filter(e=>e.type==="custom_emoji").length]))`;
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), "dexvra-ids-none-"));
  const out = JSON.parse(execFileSync(process.execPath, ["-e", probe], { cwd: path.join(__dirname, ".."), env: { ...process.env, DEXVRA_EMOJI_DIR: empty } }).toString());
  assert.deepEqual(out, [
    "diamond = 💎\ngold = 🥇\nplatinum = 🏆\nsilver = 🥈\nbronze = 🥉\nxpress = ⚡",
    "solana = 🟣\nethereum = 🔷\nbsc = 🟡\nbase = 🔵\nrobinhood = 🪶\ntron = 🔴\nton = 🔹\nsui = 💧\nplasma = 🟢",
    "💧", "website = 🌐\nx = 𝕏\ntelegram = 💬", "🟢|🐋", "❤️|💬|🔁|🤝|▰|▱", "🔥", "🌩", 0,
  ]);
});

// ── the old built-in ids (another project's pack) give way to Dexvra's ────────
test("every premium emoji from another pack takes Dexvra's: the old built-ins by meaning, anything else by character", () => {
  const E = tpl.EMOJI;
  const old = `[🚨](emoji/${E.sirenHead}) New [❌](emoji/${E.cross}) [X]({twitter}) · [❌](emoji/${E.cross}) nope [🐸](emoji/777) [1️⃣](emoji/${pe.LEGACY_RANK_IDS[1]})`;
  const up = tpl.upgradeLegacy(old);
  assert.ok(up.includes(mk("🚨", "siren")), "an old icon id → Dexvra's");
  assert.ok(up.includes(`${mk("❌", "x")} [X]`), "the old ❌ in front of an X link → the X logo");
  assert.ok(up.includes(`${mk("❌", "cross")} nope`), "…elsewhere → the red cross");
  assert.ok(up.includes("[🐸](emoji/777)"), "another pack's emoji Dexvra has nothing for is left as it was");
  const pasted = tpl.upgradeLegacy("[🔥](emoji/777) hot · [❌](emoji/778) [X]({twitter}) · " + mk("🚀", "rocket"));
  assert.ok(pasted.includes(mk("🔥", "fire")), "an emoji pasted from another pack → Dexvra's of its character");
  assert.ok(pasted.includes(`${mk("❌", "x")} [X]`), "…❌ before an X link → the X logo");
  assert.ok(pasted.includes(mk("🚀", "rocket")), "a Dexvra emoji the operator chose is kept");
  const html = tpl.upgradeLegacy('<b>hi</b> <tg-emoji emoji-id="777">🔥</tg-emoji>');
  assert.equal(html, `<b>hi</b> <tg-emoji emoji-id="${idFor("fire")}">🔥</tg-emoji>`, "the HTML shape too");
  assert.ok(up.includes(mk("1️⃣", "n1")), "an old rank id → Dexvra's rank");
  const ent = tpl.upgradeLegacy({ text: "🚨 hi", entities: [{ type: "custom_emoji", offset: 0, length: 2, custom_emoji_id: E.sirenHead }] });
  assert.equal(ent.entities[0].custom_emoji_id, idFor("siren"), "the same in an admin-pasted {text, entities} template");
});

test("…and it reaches the message: a saved copy of a post renders with Dexvra's ids, not the old pack's", async () => {
  try {
    await tpl.setTemplate("buybot_on", `[🚨](emoji/${tpl.EMOJI.sirenHead}) on`);
    const r = tpl.render("buybot_on", {});
    assert.equal(r.entities.find((e) => e.type === "custom_emoji").custom_emoji_id, idFor("siren"));
  } finally {
    await tpl.resetTemplate("buybot_on");
  }
});

test("a board store holding the OLD premium rank and chain defaults — or any other pack's emoji — gives way to Dexvra's", async () => {
  const { saveJSON } = require("../src/helpers/persist");
  try {
    // setRankEmoji once saved the whole resolved set — the old pack's badges included
    const oldRanks = [1, 2, 3].map((p) => `[${pe.RANK_CHARS[p - 1]}](emoji/${pe.LEGACY_RANK_IDS[p]})`);
    await saveJSON("trendingBoard.json", { rankEmojis: oldRanks, chainLogos: { solana: `[🧂](emoji/${pe.LEGACY_CHAIN_IDS.solana})`, base: "[🌞](emoji/777)" }, titleEmoji: null });
    assert.equal(idIn(tb.rankBadge(1)), idFor("n1"));
    assert.equal(idIn(tb.rankBadge(3)), idFor("n3"));
    assert.equal(idIn(tb.chainLogo("solana")), idFor("chain-solana"));
    assert.equal(idIn(tb.chainLogo("base")), idFor("chain-base"), "another pack's logo gives way to Dexvra's mark for that chain");
  } finally {
    await tb.reset();
  }
});
