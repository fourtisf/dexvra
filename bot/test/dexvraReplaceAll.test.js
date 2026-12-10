// "semua emoji non premium atau premium lama d ganti dega emoji dexvra animated
// yang baru": every premium emoji from ANOTHER pack, and every plain emoji Dexvra
// has, goes out as the Dexvra emoji — in templates and swaps, slots, the board,
// the liquidity icon and the admin's broadcast — while a token's own logo emoji
// and a buyer's text are left exactly as they are.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const REPO = path.join(__dirname, "..", "..");
const MANIFEST = JSON.parse(fs.readFileSync(path.join(REPO, "public", "brand", "emoji", "manifest.json"), "utf8"));
const { ALIASES, TRADE_BOT, MAIN_BOT } = require(path.join(REPO, "scripts", "emoji", "emoji.js"));
const { buildIds, tradeChainsFrom } = require("../scripts/emoji-ids");

// a box of its own: a published pack, and one token whose logo emoji this bot made
const data = fs.mkdtempSync(path.join(os.tmpdir(), "dx-all-data-"));
process.env.BOT_DATA_DIR = data;
const TOKEN_EMOJI_ID = "6100000000000000123";
fs.writeFileSync(path.join(data, "tokenemoji.json"), JSON.stringify({ "solana:pepe": { emojiId: TOKEN_EMOJI_ID, pack: "pepe_by_x" } }));
const fakeId = (n) => String(5000000000000000000n + BigInt(n));
const stickers = {};
for (const e of MANIFEST.emoji) (stickers[e.set] = stickers[e.set] || []).push({ emoji: e.emoji, custom_emoji_id: fakeId(e.n) });
const { file } = buildIds({
  manifest: MANIFEST, stickers, setNames: ["dexvra", "dexvratrade"], aliases: ALIASES, tradeBot: TRADE_BOT,
  tradeChains: tradeChainsFrom(fs.readFileSync(path.join(REPO, "tradebot", "chains.js"), "utf8")), mainBot: MAIN_BOT,
});
const ids = fs.mkdtempSync(path.join(os.tmpdir(), "dx-all-ids-"));
fs.writeFileSync(path.join(ids, "ids.local.json"), JSON.stringify(file));
process.env.DEXVRA_EMOJI_DIR = ids;

const dexvra = require("../../shared/emoji/dexvraIds");
const pe = require("../src/config/premiumEmoji");
const tpl = require("../src/templates");
const fmt = require("../src/channels/format");
const tb = require("../src/services/trendingBoard");
const po = require("../src/helpers/premiumOut");
const idOf = (key) => file.byKey[key].id;
const mk = (ch, key) => `[${ch}](emoji/${idOf(key)})`;
const FOREIGN = "5368324170671202286"; // another project's pack (premium.js's own example id)

test.beforeEach(() => { dexvra._reset(); po._reset(); delete process.env.DEXVRA_EMOJI; });

test("isForeign: another pack's id yes; a Dexvra id, a token's own logo emoji, or nothing published, no", () => {
  assert.equal(pe.isForeign(FOREIGN), true);
  assert.equal(pe.isForeign(idOf("fire")), false, "ours");
  assert.equal(pe.isForeign(TOKEN_EMOJI_ID), false, "a token's own logo emoji is never 'old premium'");
  process.env.DEXVRA_EMOJI = "0";
  assert.equal(pe.isForeign(FOREIGN), false, "nothing to replace it with");
});

test("a token's logo emoji in a stored value is never swapped, even when its character has a Dexvra twin", () => {
  const v = `[🔥](emoji/${TOKEN_EMOJI_ID}) $PEPE · [🔥](emoji/${FOREIGN})`;
  assert.equal(tpl.upgradeLegacy(v), `[🔥](emoji/${TOKEN_EMOJI_ID}) $PEPE · ${mk("🔥", "fire")}`);
  // a Dexvra emoji is never re-picked by its character: 💎 as the Diamond tier
  // badge must not become the gem uploaded first under 💎
  assert.equal(tpl.upgradeLegacy(mk("💎", "tier-diamond")), mk("💎", "tier-diamond"));
});

test("a slot holding another pack's emoji takes Dexvra's of the SLOT's meaning; a plain choice, of its character", async (t) => {
  t.after(() => tpl.resetTemplate("tier_emojis"));
  await tpl.setTemplate("tier_emojis", `diamond = [💎](emoji/${FOREIGN})\ngold = 🚀\nsilver = ${mk("🔥", "fire")}`);
  const map = fmt.emojiMapTemplate("tier_emojis");
  assert.equal(map.diamond, mk("💎", "tier-diamond"), "💎 as a tier is the Diamond badge, not the gem");
  assert.equal(map.gold, mk("🚀", "rocket"), "a plain emoji the operator wrote animates as Dexvra's");
  assert.equal(map.silver, mk("🔥", "fire"), "a Dexvra emoji the operator chose is kept");
});

test("the liquidity icon: another pack's emoji → Dexvra's drop; a plain one → Dexvra's of its character", async (t) => {
  t.after(() => tpl.resetTemplate("liq_emoji"));
  await tpl.setTemplate("liq_emoji", `[💦](emoji/${FOREIGN})`);
  assert.equal(fmt.liqEmoji(), mk("💦", "drop"));
  await tpl.setTemplate("liq_emoji", "🌊");
  assert.equal(fmt.liqEmoji(), mk("🌊", "wave"));
});

test("a saved template, and a 😀 swap, holding another pack's emoji render as Dexvra's of that character", async (t) => {
  t.after(() => tpl.resetTemplate("buybot_on"));
  await tpl.setTemplate("buybot_on", `[🔥](emoji/${FOREIGN}) Buy bot is on`);
  const ce = (r) => r.entities.filter((e) => e.type === "custom_emoji").map((e) => e.custom_emoji_id);
  assert.deepEqual(ce(tpl.render("buybot_on", {})), [idOf("fire")]);
  await tpl.resetTemplate("buybot_on");
  // a 😀 swap, through the admin bot's own path (templates.emoji.json overlay)
  await tpl.replaceEmojiAt("buybot_on", 0, `[🔥](emoji/${FOREIGN})`);
  assert.ok(require("fs").readFileSync(path.join(data, "templates.emoji.json"), "utf8").includes(FOREIGN), "the swap is stored as given");
  assert.ok(ce(tpl.render("buybot_on", {})).includes(idOf("fire")), "the swap's foreign 🔥 is Dexvra's fire");
  assert.ok(!ce(tpl.render("buybot_on", {})).includes(FOREIGN));
});

test("a legacy HTML template: another pack's <tg-emoji> becomes Dexvra's, its plain emoji stay plain", async (t) => {
  t.after(() => tpl.resetTemplate("buybot_on"));
  await tpl.setTemplate("buybot_on", `<b>On</b> <tg-emoji emoji-id="${FOREIGN}">🔥</tg-emoji> 🚀`);
  const r = tpl.render("buybot_on", {});
  assert.ok(r.html.includes(`<tg-emoji emoji-id="${idOf("fire")}">🔥</tg-emoji>`), r.html);
  assert.ok(r.html.endsWith(" 🚀"), "plain stays plain on the HTML path");
});

test("the board: another pack's emoji in any slot gives way to Dexvra's; a plain title animates", async (t) => {
  const { saveJSON } = require("../src/helpers/persist");
  t.after(() => tb.reset());
  await saveJSON("trendingBoard.json", { rankEmojis: [`[🏅](emoji/${FOREIGN})`], chainLogos: {}, titleEmoji: `[🔥](emoji/${FOREIGN})`, newEmoji: `[⚡](emoji/${FOREIGN})` });
  assert.equal(pe.idOf(tb.rankBadge(1)), idOf("n1"), "rank 1 is Dexvra's 1");
  assert.equal(pe.idOf(tb.titleEmoji()), idOf("fire"));
  assert.equal(pe.idOf(tb.newEmoji()), idOf("newmark"));
  await saveJSON("trendingBoard.json", { rankEmojis: [], chainLogos: {}, titleEmoji: "🚀" });
  assert.equal(pe.idOf(tb.titleEmoji()), idOf("rocket"));
});

test("the admin broadcast (operator content): another pack's emoji and plain emoji become Dexvra's around its own entities", () => {
  const text = "🔥 Big news 🚀";
  const extra = po.dexvraContent({ entities: [{ type: "custom_emoji", offset: 0, length: 2, custom_emoji_id: FOREIGN }, { type: "bold", offset: 3, length: 8 }] });
  const { body, decorated } = po.prepare("sendMessage", { chat_id: 42, text, ...extra });
  assert.ok(decorated);
  assert.ok(!(po.CONTENT in body), "the marker never reaches Telegram");
  const ce = body.entities.filter((e) => e.type === "custom_emoji").map((e) => [e.offset, e.custom_emoji_id]);
  assert.deepEqual(ce, [[0, idOf("fire")], [text.indexOf("🚀"), idOf("rocket")]]);
  assert.ok(body.entities.some((e) => e.type === "bold"), "the operator's formatting is kept");
  const html = po.prepare("sendMessage", { chat_id: 42, text: `<tg-emoji emoji-id="${FOREIGN}">🔥</tg-emoji> <b>hi</b>`, ...po.dexvraContent({ parse_mode: "HTML" }) });
  assert.equal(html.body.text, `<tg-emoji emoji-id="${idOf("fire")}">🔥</tg-emoji> <b>hi</b>`);
});

test("a paid Mass DM goes out with Dexvra's premium emoji too — its text, formatting and a token's logo emoji untouched", () => {
  const sender = require("../src/massdm/sender");
  const text = "🔥 buy $PEPE 🔥 now 🚀";
  const job = { text, entities: [
    { type: "custom_emoji", offset: 0, length: 2, custom_emoji_id: FOREIGN },
    { type: "custom_emoji", offset: text.indexOf("🔥 now"), length: 2, custom_emoji_id: TOKEN_EMOJI_ID },
    { type: "bold", offset: 3, length: 3 },
  ] };
  const { body, decorated } = po.prepare("sendMessage", { chat_id: 42, text, ...sender._jobExtra(job, false) });
  assert.ok(decorated);
  assert.equal(body.text, text);
  const ce = body.entities.filter((e) => e.type === "custom_emoji").map((e) => e.custom_emoji_id);
  assert.deepEqual(ce, [idOf("fire"), TOKEN_EMOJI_ID, idOf("rocket")], "another pack's 🔥 → Dexvra's, the token's own emoji kept, the plain 🚀 promoted");
  assert.ok(body.entities.some((e) => e.type === "bold"), "the buyer's formatting is kept");
  // a media caption, and a plain text with no entities at all
  const cap = po.prepare("sendPhoto", { chat_id: 42, photo: "f", ...sender._jobExtra({ text: "🚀 moon", entities: [] }, true) });
  assert.equal(cap.body.caption_entities[0].custom_emoji_id, idOf("rocket"));
});

test("emoji:audit names what is replaced, what has no Dexvra twin, and leaves a token's logo emoji alone", () => {
  const { classify, emojiIn } = require("../scripts/emoji-audit");
  const c = classify(`[🔥](emoji/${FOREIGN}) [🐸](emoji/${FOREIGN}) [🔥](emoji/${TOKEN_EMOJI_ID}) ${mk("🚀", "rocket")} 🌊 🦩`);
  assert.deepEqual(c.replaced, ["🔥"], "another pack's 🔥 → Dexvra's fire");
  assert.deepEqual(c.kept, ["🐸"], "Dexvra has no 🐸: it stays, and is named");
  assert.equal(c.token, 1, "a token's logo emoji is its own thing");
  assert.equal(c.ours, 1);
  assert.equal(c.promoted, 1, "🌊 animates as Dexvra's wave");
  assert.deepEqual(c.plain, ["🦩"], "a plain emoji Dexvra has no twin for (📐 was one, until set 8 drew the ruler)");
  const ent = classify({ text: "🔥 hi 🚀", entities: [{ type: "custom_emoji", offset: 0, length: 2, custom_emoji_id: FOREIGN }] });
  assert.deepEqual([ent.replaced, ent.promoted], [["🔥"], 1], "the {text, entities} shape, and its plain emoji around the entity");
  const html = classify(`<b>x</b> <tg-emoji emoji-id="${FOREIGN}">🔥</tg-emoji> 🚀`);
  assert.equal(html.html, true);
  assert.deepEqual([html.replaced, html.plain], [["🔥"], ["🚀"]], "a legacy HTML template's plain emoji never animate, and it says so");
  assert.equal(emojiIn("no emoji here").length, 0);
});

test("the raid row and the buy row: another pack's emoji take Dexvra's of their POSITION, even with no Dexvra twin for the character", async (t) => {
  t.after(async () => { await tpl.resetTemplate("raid_style"); await tpl.resetTemplate("group_buy_style"); });
  const card = require("../src/raid/card");
  const mon = require("../src/group/buyMonitor");
  await tpl.setTemplate("raid_style", `[❤️](emoji/${FOREIGN})|[💬](emoji/${FOREIGN})|[⏩](emoji/${FOREIGN})|🤝|▰|${mk("🔥", "fire")}`);
  assert.deepEqual(card.raidStyle().map(pe.idOf), [idOf("heart"), idOf("chat"), idOf("repost"), idOf("crew"), idOf("bar-on"), idOf("fire")],
    "⏩ in the reposts field is the repost icon; the old plain defaults take Dexvra's; a Dexvra emoji the operator chose is kept");
  await tpl.setTemplate("group_buy_style", `[🟢](emoji/${FOREIGN})|[🐳](emoji/${FOREIGN})`);
  assert.deepEqual(mon.buyBarStyle().map(pe.idOf), [idOf("dot-on"), idOf("whale")], "another pack's 🐳 in the whale field is Dexvra's whale");
  await tpl.setTemplate("group_buy_style", "🚀|🐋");
  assert.deepEqual(mon.buyBarStyle().map(pe.idOf), [idOf("rocket"), idOf("whale")], "a plain emoji the operator typed animates as Dexvra's");
  // an admin-pasted {text, entities} row keeps its premium emoji (markup() used to drop them)
  // (the HOT badge is uploaded under 🔥 but is not what 🔥 promotes to — the fire —
  // so only a reader that keeps the entity can answer with it)
  await tpl.setTemplate("group_buy_style", { text: "🔥|🐋", entities: [{ type: "custom_emoji", offset: 0, length: 2, custom_emoji_id: idOf("t-hot") }] });
  assert.equal(pe.idOf(mon.buyBarStyle()[0]), idOf("t-hot"));
});

test("the characters another pack's emoji used where Dexvra draws the same meaning are aliases", () => {
  for (const [ch, key] of [["🐳", "whale"], ["🔐", "lockkey"], ["🔏", "lock"], ["🤍", "heart"], ["💚", "heart"], ["😜", "face-wink"], ["🆗", "check"], ["⏩", "next"], ["📲", "mobile"], ["📞", "telephone"], ["🎤", "mic"]]) {
    assert.equal(tpl.upgradeLegacy(`[${ch}](emoji/${FOREIGN})`), mk(ch, key), `${ch} → ${key}`);
  }
  for (const [ch, key] of [["🏹", "bow"], ["🎙️", "mic"], ["☎️", "telephone"], ["📱", "mobile"]]) {
    assert.equal(tpl.upgradeLegacy(`[${ch}](emoji/${FOREIGN})`), mk(ch, key), `${ch} is drawn now (set 7) → ${key}`);
  }
  // the one the audit named after set 8: the operator's saved banner title prompt
  // carried another pack's 🖥 (U+1F5A5), written with or without its selector
  for (const ch of ["🖥", "🖥️"]) assert.equal(tpl.upgradeLegacy(`[${ch}](emoji/${FOREIGN})`), mk(ch, "desktop"), `${ch} is drawn now (set 9)`);
});

test("emoji:audit: the operator's saved banner title prompt with another pack's 🖥 is entirely Dexvra's now", async (t) => {
  t.after(() => tpl.resetTemplate("banner_title_prompt"));
  const { auditTemplate } = require("../scripts/emoji-audit");
  await tpl.setTemplate("banner_title_prompt", `[🖥](emoji/${FOREIGN}) **Campaign Title**\n\n🔹 Send a short title — or /skip:`);
  const a = auditTemplate("banner_title_prompt");
  assert.deepEqual(a.kept, [], "Dexvra has a 🖥 now, so nothing of the old pack is left");
  assert.deepEqual(a.replaced, ["🖥"]);
});

test("emoji:audit reads a slot the way the bot does: by the slot's meaning, not its character", async (t) => {
  t.after(() => tpl.resetTemplate("chain_emojis"));
  const { auditTemplate } = require("../scripts/emoji-audit");
  await tpl.setTemplate("chain_emojis", `solana = [🟠](emoji/${FOREIGN})\nbase = [🟦](emoji/${FOREIGN})`);
  const a = auditTemplate("chain_emojis");
  assert.deepEqual(a.kept, [], "another pack's 🟠 on Solana's line goes out as Solana's mark — nothing is left");
  assert.equal(a.replaced.length, 2);
});

// "logo x aturan logo x bukan silang": the welcome card's X links are labelled
// "Dexvra Listing" / "Dexvra Announce", not "X", and the cross in front of them
// went out as Dexvra's red cross. The meaning is decided by where the LINK goes.
test("a cross in front of an X link is the X logo, whatever the link's label says — every stored shape", async (t) => {
  t.after(() => tpl.resetTemplate("welcome"));
  const X = idOf("x"), CROSS = idOf("cross");
  // another pack's ❌, in a saved markup template (the reported card)
  const saved = `[🔗](emoji/${FOREIGN}) **Official Links**\n` +
    `[❌](emoji/${FOREIGN}) [Dexvra Listing](https://x.com/listingdexvra)\n` +
    `[❌](emoji/${FOREIGN}) **[Dexvra Announce](https://twitter.com/dexvra)**\n` +
    `[❌](emoji/${FOREIGN}) [Listing Alerts]({xlisting})\n` +
    `[❌](emoji/${FOREIGN}) That doesn't look like a contract address.`;
  const up = tpl.upgradeLegacy(saved);
  const ids = [...up.matchAll(/\[❌\]\(emoji\/(\d+)\)/g)].map((m) => m[1]);
  assert.deepEqual(ids, [X, X, X, CROSS], "x.com, twitter.com and {xlisting} links get the X logo; an error keeps the red cross");
  // PLAIN ❌ in a template — the shipped welcome card itself has one before {xlisting}
  await tpl.setTemplate("welcome", "❌ [Dexvra Listing]({xlisting})\n❌ [Website]({site})\n✖ [Dexvra Announce](https://x.com/dexvra)");
  // the welcome card's own render path (render → promote → substitute)
  const ceIds = (v) => (typeof v === "string"
    ? [...v.matchAll(/\[(?:❌|✖)\]\(emoji\/(\d+)\)/g)].map((m) => m[1])
    : v.entities.filter((x) => x.type === "custom_emoji").map((x) => x.custom_emoji_id));
  assert.deepEqual(ceIds(tpl.render("welcome")), [X, CROSS, X],
    "a plain cross before an X link is the X logo; before the website it is the red cross; ✖ (plain elsewhere) too");
  // an admin-pasted {text, entities} copy: the link is a text_link ENTITY, not in the text
  const text = "❌ Dexvra Listing\n❌ Website";
  const ents = [
    { type: "custom_emoji", offset: 0, length: 1, custom_emoji_id: FOREIGN },
    { type: "text_link", offset: 2, length: 14, url: "https://x.com/listingdexvra" },
    { type: "custom_emoji", offset: 17, length: 1, custom_emoji_id: FOREIGN },
    { type: "text_link", offset: 19, length: 7, url: "https://dexvra.io" },
  ];
  const e = tpl.upgradeLegacy({ text, entities: ents });
  assert.deepEqual(e.entities.filter((x) => x.type === "custom_emoji").map((x) => x.custom_emoji_id), [X, CROSS]);
  await tpl.setTemplate("welcome", { text, entities: ents.filter((x) => x.type === "text_link") });
  assert.deepEqual(ceIds(tpl.render("welcome")), [X, CROSS], "plain crosses in the entity shape");
  // the outgoing transport: an HTML text in code, and a plain one
  const html = po.prepare("sendMessage", { chat_id: 42, parse_mode: "HTML", text: `❌ <a href="https://x.com/dexvra">Dexvra</a>\n❌ Something failed` }).body.text;
  assert.deepEqual([...html.matchAll(/emoji-id="(\d+)"/g)].map((m) => m[1]), [X, CROSS]);
  const p2 = po.prepare("sendMessage", { chat_id: 42, text: "❌ https://x.com/dexvra\n❌ nope" }).body;
  assert.deepEqual(p2.entities.filter((x) => x.type === "custom_emoji").map((x) => x.custom_emoji_id), [X, CROSS]);
  // only a CROSS takes the link's meaning: another emoji in front of an X link keeps its own
  const g = po.prepare("sendMessage", { chat_id: 42, text: "🌐 [Dexvra on X](https://x.com/dexvra)" }).body;
  assert.deepEqual(g.entities.filter((x) => x.type === "custom_emoji").map((x) => x.custom_emoji_id), [idOf("globe")]);
});

// "itu kan logo x harusnya emoji logo x bukan emoji silang": the post's
// "[Announce On X ❌]({xUrl})" carries its cross INSIDE the X link's label (or
// right after the link), where "what follows the emoji" is "]({xUrl})" and no
// link stands in front of it. The link it is IN and the link it FOLLOWS count.
test("a cross inside an X link's label, or right after an X link, is the X logo — every stored shape", async (t) => {
  t.after(() => tpl.resetTemplate("welcome"));
  const X = idOf("x"), CROSS = idOf("cross");
  const ceIds = (v) => (typeof v === "string"
    ? [...v.matchAll(/\[(?:❌|✖)\]\(emoji\/(\d+)\)/g)].map((m) => m[1])
    : v.entities.filter((x) => x.type === "custom_emoji").map((x) => x.custom_emoji_id));
  // another pack's ❌ in a saved markup copy: inside the label, after the link (bold too), and an error
  const saved = `[Announce On X [❌](emoji/${FOREIGN})]({xUrl})\n` +
    `[Announce On X]({xUrl}) [❌](emoji/${FOREIGN})\n` +
    `**[Dexvra](https://x.com/dexvra)** [❌](emoji/${FOREIGN})\n` +
    `[Website]({site}) [❌](emoji/${FOREIGN})\n` +
    `[❌](emoji/${FOREIGN}) Payment not detected.`;
  assert.deepEqual(ceIds(tpl.upgradeLegacy(saved)), [X, X, X, CROSS, CROSS],
    "inside or after an X link (the {xUrl} placeholder, a bold x.com link) → X logo; after the website or an error → red cross");
  // a PLAIN ❌ in the same places, through the template's own render path
  await tpl.setTemplate("welcome", "[Announce On X ❌]({xUrl})\n[Announce On X]({xUrl}) ❌\n[Website]({site}) ❌");
  assert.deepEqual(ceIds(tpl.render("welcome", { xUrl: "https://x.com/i/status/1" })), [X, X, CROSS]);
  // an admin-pasted {text, entities} copy: the link is a text_link around, or before, the emoji
  const text = "Announce On X ❌\nAnnounce On X ❌\nWebsite ❌";
  const ents = [
    { type: "text_link", offset: 0, length: 15, url: "https://x.com/i/status/1" }, // covers the first ❌
    { type: "custom_emoji", offset: 14, length: 1, custom_emoji_id: FOREIGN },
    { type: "text_link", offset: 16, length: 13, url: "https://x.com/dexvra" }, // ends before the second ❌
    { type: "custom_emoji", offset: 30, length: 1, custom_emoji_id: FOREIGN },
    { type: "text_link", offset: 32, length: 7, url: "https://dexvra.io" },
    { type: "custom_emoji", offset: 40, length: 1, custom_emoji_id: FOREIGN },
  ];
  assert.deepEqual(ceIds(tpl.upgradeLegacy({ text, entities: ents })), [X, X, CROSS]);
  await tpl.setTemplate("welcome", { text, entities: ents.filter((x) => x.type === "text_link") });
  assert.deepEqual(ceIds(tpl.render("welcome")), [X, X, CROSS], "plain crosses in the entity shape");
  // the outgoing transport: right after an X link in HTML, and in plain text with a text_link
  const html = po.prepare("sendMessage", { chat_id: 42, parse_mode: "HTML", text: `<a href="https://x.com/dexvra">Dexvra</a> ❌\n<a href="https://dexvra.io">Site</a> ❌` }).body.text;
  assert.deepEqual([...html.matchAll(/emoji-id="(\d+)"/g)].map((m) => m[1]), [X, CROSS]);
  // a link on the next line or the line before never reaches across the newline
  assert.deepEqual(ceIds(tpl.upgradeLegacy(`[Dexvra](https://x.com/dexvra)\n[❌](emoji/${FOREIGN}) failed`)), [CROSS]);
  assert.deepEqual(ceIds(tpl.upgradeLegacy(`Payment failed [❌](emoji/${FOREIGN})\n[Follow us](https://x.com/dexvra)`)), [CROSS]);
  // the entity shape: the link it sits INSIDE, with a non-X link opening the next line
  const inside = { text: "Announce On X ❌\nWebsite", entities: [
    { type: "text_link", offset: 0, length: 15, url: "https://x.com/i/status/1" },
    { type: "custom_emoji", offset: 14, length: 1, custom_emoji_id: FOREIGN },
    { type: "text_link", offset: 16, length: 7, url: "https://dexvra.io" },
  ] };
  assert.deepEqual(ceIds(tpl.upgradeLegacy(inside)), [X], "covered by an X link → X logo");
  const failedThenX = { text: "Failed ❌\nFollow us", entities: [
    { type: "custom_emoji", offset: 7, length: 1, custom_emoji_id: FOREIGN },
    { type: "text_link", offset: 9, length: 9, url: "https://x.com/dexvra" },
  ] };
  assert.deepEqual(ceIds(tpl.upgradeLegacy(failedThenX)), [CROSS], "an X link opening the next line is not this cross's link");
});

// "announce on x harusnya logo x bukan logo silangg": an operator's PASTED post
// template carries "Announce On X ❌" with NO link at all — format.js
// autoSocialLinks links the label to the tweet AFTER render, so at promotion
// time no link stands near the cross. The label is the X link, so the cross
// beside it is the X logo; everywhere else a cross stays the red cross.
test("a cross beside the 'Announce On X' label is the X logo even when the link is attached after render", async (t) => {
  t.after(() => tpl.resetTemplate("post_listing_xpress"));
  const X = idOf("x"), CROSS = idOf("cross");
  const coin = { tier: "XPRESS", chain: "solana", address: "12hGLWRaBgUNCXwLH76Ky6TMieatjvLSayLduoAopump", symbol: "VCITY", name: "Vice City Estates", links: {}, xUrl: "https://x.com/listingdexvra/status/123", priceUsd: 0.000391, mcap: 391100, liq: 52500 };
  const crossAt = (v, word) => {
    const at = v.text.indexOf(word);
    const le = v.text.indexOf("\n", at) === -1 ? v.text.length : v.text.indexOf("\n", at);
    return v.entities.filter((x) => x.type === "custom_emoji" && x.offset > at && x.offset < le).map((x) => x.custom_emoji_id);
  };
  // the entity shape, as pasted: another pack's ❌ after the bare label, a red cross on an error line
  const text = "Xpress — {name}\n\nAnnounce On X ❌\n\nFailed ❌";
  await tpl.setTemplate("post_listing_xpress", { text, entities: [
    { type: "custom_emoji", offset: text.indexOf("❌"), length: 1, custom_emoji_id: FOREIGN },
    { type: "custom_emoji", offset: text.lastIndexOf("❌"), length: 1, custom_emoji_id: FOREIGN },
  ] });
  const p = fmt.listingPost(coin);
  const link = p.entities.find((x) => x.type === "text_link" && x.url === coin.xUrl);
  assert.ok(link, "the label is linked to the tweet after render");
  assert.deepEqual(crossAt(p, "Announce On X"), [X], "another pack's cross beside the label → the X logo");
  assert.deepEqual(crossAt(p, "Failed"), [CROSS], "a cross on an error line stays the red cross");
  // a PLAIN ❌ pasted the same way, and a saved markup copy with no link
  await tpl.setTemplate("post_listing_xpress", { text: "Announce On X ❌\n\nFailed ❌", entities: [] });
  const q = fmt.listingPost(coin);
  assert.deepEqual(crossAt(q, "Announce On X"), [X]);
  assert.deepEqual(crossAt(q, "Failed"), [CROSS]);
  assert.equal(tpl.upgradeLegacy(`**Announce On X** [❌](emoji/${FOREIGN})`), `**Announce On X** ${mk("❌", "x")}`, "bold label, saved markup");
  assert.equal(tpl.upgradeLegacy(`[❌](emoji/${FOREIGN}) Announce on X`), `${mk("❌", "x")} Announce on X`, "the cross in front of the label");
  // Dexvra's OWN red cross saved beside the label (an earlier swap) is the X logo too
  assert.equal(tpl.upgradeLegacy(`Announce On X ${mk("❌", "cross")}`), `Announce On X ${mk("❌", "x")}`);
  assert.equal(tpl.upgradeLegacy(`Payment failed ${mk("❌", "cross")}`), `Payment failed ${mk("❌", "cross")}`, "elsewhere Dexvra's cross is kept");
  // a label on the line before never reaches across the newline
  assert.equal(tpl.upgradeLegacy(`Announce On X\n[❌](emoji/${FOREIGN}) failed`), `Announce On X\n${mk("❌", "cross")} failed`);
});

// "chainnya kalo solana harus ada logo chain solananya": the emoji leading a
// "Chain: {chain}" / "Network: {chain}" line is the network's own mark.
test("the emoji leading a Chain or Network line is the token's chain logo — the default, a saved copy and the entity shape", async (t) => {
  t.after(() => { tpl.resetTemplate("review_card"); tpl.resetTemplate("welcome"); });
  const sol = idOf("chain-solana"), bsc = idOf("chain-bsc");
  const ceIds = (v) => (typeof v === "string"
    ? [...v.matchAll(/\]\(emoji\/(\d+)\)/g)].map((m) => m[1])
    : v.entities.filter((x) => x.type === "custom_emoji").map((x) => x.custom_emoji_id));
  const lineIds = (v, word) => {
    const text = typeof v === "string" ? v : v.text;
    const at = text.indexOf(word);
    const ls = text.lastIndexOf("\n", at) + 1;
    return v.entities.filter((x) => x.type === "custom_emoji" && x.offset >= ls && x.offset < at).map((x) => x.custom_emoji_id);
  };
  // the shipped review card leads its Chain line with the chain's mark
  const r = tpl.render("review_card", { chain: "Solana", chainEmoji: fmt.chainEmoji("solana") });
  assert.deepEqual(lineIds(r, "Chain:"), [sol], "Solana's own logo, not 📊");
  assert.deepEqual(lineIds(tpl.render("review_card", { chain: "BNB Chain", chainEmoji: fmt.chainEmoji("bsc") }), "Chain:"), [bsc]);
  // an operator's saved copy with another pack's emoji there (the reported parasol), and a plain one
  await tpl.setTemplate("review_card", `[🪂](emoji/${FOREIGN}) Chain: {chain}\n📊 **Network:** {chain}\n🔗 Network: {network}`);
  const saved = tpl.render("review_card", { chain: "Solana", network: "Solana", chainEmoji: fmt.chainEmoji("solana") });
  assert.deepEqual(lineIds(saved, "Chain:"), [sol]);
  assert.deepEqual(lineIds(saved, "Network:"), [sol], "a plain 📊 before a bold Network label too");
  const third = saved.text.split("\n")[2];
  assert.match(third, /^🔗 Network: Solana$/, "a line without {chain} (the pay card's {network}) is left alone");
  // the entity shape: a custom emoji leading the line, with a bold label after it
  await tpl.setTemplate("review_card", { text: "🪂 Chain: {chain}\nDone", entities: [
    { type: "custom_emoji", offset: 0, length: 2, custom_emoji_id: FOREIGN },
    { type: "bold", offset: 3, length: 6 },
  ] });
  const e = tpl.render("review_card", { chain: "Solana", chainEmoji: fmt.chainEmoji("solana") });
  assert.deepEqual(ceIds(e), [sol]);
  const bold = e.entities.find((x) => x.type === "bold");
  assert.equal(e.text.slice(bold.offset, bold.offset + bold.length), "Chain:", "the bold label stays on its word after the swap");
  // another pack's icon over a character that is not an emoji at all (the post's "≡ Network:")
  await tpl.setTemplate("review_card", { text: "≡ Network: {chain}", entities: [{ type: "custom_emoji", offset: 0, length: 1, custom_emoji_id: FOREIGN }] });
  const net = tpl.render("review_card", { chain: "Solana", chainEmoji: fmt.chainEmoji("solana") });
  assert.deepEqual(ceIds(net), [sol], "the custom emoji leading the line is replaced whatever its character");
  assert.match(net.text, /^🟣 Network: Solana$/);
  // no chainEmoji to give → the template exactly as it was
  assert.equal(tpl.leadChainEmoji("📊 **Chain:** {chain}"), "{chainEmoji} **Chain:** {chain}");
  await tpl.setTemplate("welcome", "📊 Chain: {chain}");
  assert.notDeepEqual(ceIds(tpl.render("welcome", { chain: "Solana" })), [sol], "a render with no chainEmoji is not touched");
});

test("the review card and the already-listed reply hand the chain's logo to the template", () => {
  const listing = fs.readFileSync(path.join(__dirname, "..", "src", "handlers", "listing.js"), "utf8");
  const review = listing.slice(listing.indexOf('tpl.render("review_card"'), listing.indexOf('tpl.render("review_card"') + 400);
  assert.match(review, /chainEmoji:\s*require\("\.\.\/channels\/format"\)\.chainEmoji\(f\.chain\)/);
  const src = fs.readFileSync(path.join(__dirname, "..", "src", "helpers", "listedGuard.js"), "utf8");
  assert.match(src, /chainEmoji:\s*require\("\.\.\/channels\/format"\)\.chainEmoji\(row\.chain\)/);
});
