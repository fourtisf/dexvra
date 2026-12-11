// "emoji logo x harusnya dari emoji dexvra fixkan saya ingin semuanya pakai
// emoji premium dexvra" — the gainers caption went out with every icon Dexvra's
// but one: "𝕏 X Alerts". 𝕏 (U+1D54F) is a LETTER to Unicode, so everything that
// looks for emoji walked past it. A stand-in (shared/emoji/dexvraIds.js
// STAND_INS) is swapped for the character its pack emoji was uploaded under,
// and that character carries the custom emoji — in every shape a message has.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

process.env.BOT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "dx-standin-"));
const REPO = path.join(__dirname, "..", "..");
const MANIFEST = JSON.parse(fs.readFileSync(path.join(REPO, "public", "brand", "emoji", "manifest.json"), "utf8"));
const { ALIASES, TRADE_BOT, MAIN_BOT } = require(path.join(REPO, "scripts", "emoji", "emoji.js"));
const { buildIds, tradeChainsFrom } = require("../scripts/emoji-ids");
const fakeId = (n) => String(5000000000000000000n + BigInt(n));
const stickers = {};
for (const e of MANIFEST.emoji) (stickers[e.set] = stickers[e.set] || []).push({ emoji: e.emoji, custom_emoji_id: fakeId(e.n) });
const { file } = buildIds({
  manifest: MANIFEST, stickers, setNames: ["dexvra", "dexvratrade"], aliases: ALIASES, tradeBot: TRADE_BOT,
  tradeChains: tradeChainsFrom(fs.readFileSync(path.join(REPO, "tradebot", "chains.js"), "utf8")), mainBot: MAIN_BOT,
});
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dx-standin-ids-"));
fs.writeFileSync(path.join(dir, "ids.local.json"), JSON.stringify(file));
process.env.DEXVRA_EMOJI_DIR = dir;

const dexvra = require("../../shared/emoji/dexvraIds");
const premium = require("../src/premium");
const tpl = require("../src/templates");
const po = require("../src/helpers/premiumOut");
const bi = require("../../shared/emoji/buttonIcons");
const { premiumize } = require("../../shared/emoji/premiumize");
const idOf = (key) => file.byKey[key].id;
const X = idOf("x");
const XCHAR = file.byKey.x.char;

/** The custom emoji over `ch` in a {text, entities} payload, by id, in order. */
const customOver = (p, ch) => (p.entities || []).filter((e) => e.type === "custom_emoji" && p.text.slice(e.offset, e.offset + e.length) === ch).map((e) => e.custom_emoji_id);

test("every stand-in names a pack emoji whose upload character IS an emoji", () => {
  assert.ok(Object.keys(dexvra.STAND_INS).length >= 5);
  for (const [ch, key] of Object.entries(dexvra.STAND_INS)) {
    assert.ok(MANIFEST.emoji.some((e) => e.id === key), `${ch} → ${key}: no such pack emoji`);
    const s = dexvra.standIn(ch);
    assert.ok(s && s.id === idOf(key), `${ch} has no id`);
    assert.match(s.char, /\p{Extended_Pictographic}/u, `${ch} would be swapped for a non-emoji`);
    assert.doesNotMatch(ch, /\p{Extended_Pictographic}/u, `${ch} is an emoji — the ordinary path already has it`);
  }
  assert.equal(dexvra.STAND_INS["𝕏"], "x", "𝕏 is the X logo");
  assert.equal(dexvra.standIn("A"), null);
  assert.equal(dexvra.standIn("─"), null, "a rule is not an icon");
});

test("the reported caption: post_gainers' 𝕏 X Alerts goes out as Dexvra's X logo", () => {
  const out = tpl.render("post_gainers", { site: "https://dexvra.io", listing: "https://t.me/a", trending: "https://t.me/b", announce: "https://t.me/c", xlisting: "https://x.com/listingdexvra" });
  assert.ok(!out.text.includes("𝕏"), "no 𝕏 left in the text");
  const at = out.text.indexOf("X Alerts");
  const before = out.text.lastIndexOf(XCHAR, at);
  assert.ok(before >= 0 && at - before <= 3, "the X logo's character stands where 𝕏 was");
  assert.ok(out.entities.some((e) => e.type === "custom_emoji" && e.offset === before && e.custom_emoji_id === X), "and it carries Dexvra's X logo");
  const link = out.entities.find((e) => e.type === "text_link" && out.text.slice(e.offset, e.offset + e.length) === "X Alerts");
  assert.ok(link, "the link still covers exactly its label");
});

test("markup: [Announce On X 𝕏](url) nests the logo in the label; a `code` span keeps 𝕏", () => {
  const m = premium.promoteEmoji("[Announce On X 𝕏](https://x.com/i/1) and `𝕏 raw`", dexvra.idForChar);
  assert.ok(m.includes(`[Announce On X [${XCHAR}](emoji/${X})](https://x.com/i/1)`), m);
  assert.ok(m.endsWith("`𝕏 raw`"), "inside code the text is literal");
  const p = tpl.renderValue("[Announce On X 𝕏]({u})", { u: "https://x.com/i/1" });
  assert.deepEqual(customOver(p, XCHAR), [X]);
  assert.ok(p.entities.some((e) => e.type === "text_link" && p.text.slice(e.offset, e.offset + e.length) === `Announce On X ${XCHAR}`));
});

test("an admin-pasted {text, entities}: the swap moves every entity after it by the length difference", () => {
  // ◎ and ⧫ are ONE UTF-16 unit, their pack emoji TWO: everything after shifts
  const text = "◎ 2 SOL · ⧫ 0.1 ETH · bold";
  const bold = { type: "bold", offset: text.indexOf("bold"), length: 4 };
  const around = { type: "italic", offset: 0, length: text.indexOf(" ·") }; // contains ◎
  const out = premium.promoteEmoji({ text, entities: [bold, around] }, dexvra.idForChar);
  const sol = file.byKey["chain-solana"].char, eth = file.byKey["chain-ethereum"].char;
  assert.ok(out.text.startsWith(`${sol} 2 SOL · ${eth} 0.1 ETH`), out.text);
  assert.deepEqual(customOver(out, sol), [idOf("chain-solana")]);
  assert.deepEqual(customOver(out, eth), [idOf("chain-ethereum")]);
  const b = out.entities.find((e) => e.type === "bold");
  assert.equal(out.text.slice(b.offset, b.offset + b.length), "bold", "an entity after the swaps still covers its text");
  const i = out.entities.find((e) => e.type === "italic");
  assert.equal(out.text.slice(i.offset, i.offset + i.length), `${sol} 2 SOL`, "an entity that contains a swap grows with it");
});

test("the transport: plain text and a template render with 𝕏 appended both send the swapped TEXT", () => {
  po._reset();
  const r = po.prepare("sendMessage", { chat_id: 42, text: "Follow 𝕏 @dexvra · done ✓" });
  assert.ok(r.decorated);
  assert.equal(r.body.text, `Follow ${XCHAR} @dexvra · done ${file.byKey.check.char}`, "the text was swapped with the entities");
  assert.deepEqual(customOver(r.body, XCHAR), [X]);
  assert.deepEqual(customOver(r.body, file.byKey.check.char), [idOf("check")]);

  const rendered = tpl.render("settoken_ok", {});
  const appended = { text: `${rendered.text}\n𝕏 appended`, entities: rendered.entities };
  const m = po.prepare("sendMessage", po.keepPlain({ chat_id: 42, ...appended }));
  assert.ok(!m.body.text.includes("𝕏"), "the marked render's appended 𝕏 was swapped");
  assert.deepEqual(customOver(m.body, XCHAR).slice(-1), [X]);
});

test("the channel: a post the premium account sends carries the swapped text", async () => {
  const gramjs = require("../src/gramjs");
  const posted = [];
  gramjs._setClient({ connected: true, getEntity: async () => ({ id: 1 }), sendMessage: async (target, opts) => { posted.push(opts); return { id: 9 }; } });
  try { await gramjs.sendToChannel("@dexvralisting", { text: "Live 🔥 · 𝕏 X Alerts", entities: [] }); } finally { gramjs._setClient(null); }
  assert.equal(posted.length, 1);
  assert.equal(posted[0].message, `Live 🔥 · ${XCHAR} X Alerts`);
  const at = posted[0].message.indexOf(XCHAR);
  assert.ok(posted[0].formattingEntities.some((e) => e.className === "MessageEntityCustomEmoji" && e.offset === at && String(e.documentId) === X));
});

test("HTML: a stand-in inside a link is swapped too; ⟠ is Ethereum; code is left alone", () => {
  const out = premiumize('<a href="https://x.com/t">𝕏 Twitter</a> · ⟠ Ethereum · <code>𝕏</code>', () => null);
  assert.equal(out, `<a href="https://x.com/t"><tg-emoji emoji-id="${X}">${XCHAR}</tg-emoji> Twitter</a> · <tg-emoji emoji-id="${idOf("chain-ethereum")}">${file.byKey["chain-ethereum"].char}</tg-emoji> Ethereum · <code>𝕏</code>`);
});

test("a button: '𝕏 Open the post' gets the X logo as its icon; '✓ Ethereum' the check", () => {
  const { markup, n } = bi.decorateMarkup({ inline_keyboard: [[{ text: "𝕏 Open the post", url: "https://x.com/i/1" }, { text: "✓ Ethereum", callback_data: "c" }]] }, po.idFor);
  assert.equal(n, 2);
  assert.deepEqual(markup.inline_keyboard[0][0], { text: "Open the post", url: "https://x.com/i/1", icon_custom_emoji_id: X });
  assert.equal(markup.inline_keyboard[0][1].icon_custom_emoji_id, idOf("check"));
});

test("nothing published, or DEXVRA_EMOJI=0 → 𝕏 stays 𝕏", () => {
  process.env.DEXVRA_EMOJI = "0";
  try {
    assert.equal(dexvra.standIn("𝕏"), null);
    assert.equal(premium.promoteEmoji("𝕏 X", dexvra.idForChar), "𝕏 X");
    assert.equal(premiumize("𝕏 X", () => null), "𝕏 X");
  } finally { delete process.env.DEXVRA_EMOJI; }
});

test("emoji:audit sees a stand-in: a plain 𝕏 is reported as promoted, not skipped", () => {
  const { classify, emojiIn } = require("../scripts/emoji-audit");
  assert.ok(emojiIn("Follow 𝕏 now").some((e) => e.ch === "𝕏"), "the audit found the 𝕏");
  assert.equal(classify("Follow 𝕏 now").promoted, 1);
});

test("a pack emoji whose upload character is NOT an emoji is never a swap target (the whole message would be refused)", () => {
  const f = path.join(dir, "ids.local.json");
  const saved = fs.readFileSync(f, "utf8");
  const bad = JSON.parse(saved);
  bad.byKey.x = { ...bad.byKey.x, char: "X" };
  fs.writeFileSync(f, JSON.stringify(bad));
  dexvra._reset();
  try {
    assert.equal(dexvra.standIn("𝕏"), null);
    assert.equal(premium.promoteEmoji("𝕏 X", dexvra.idForChar), "𝕏 X");
  } finally {
    fs.writeFileSync(f, saved);
    dexvra._reset();
  }
  assert.ok(dexvra.standIn("𝕏"), "restored");
});
