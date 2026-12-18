// "saya ingin semua fitur bot kaya gni emojinya juga harus premium" — the
// buttons under every bot message carry Dexvra's premium emoji as their ICON
// (Bot API 9.4 `icon_custom_emoji_id`), the way the Fourtis bot's menu does:
// shared/emoji/buttonIcons.js, applied by helpers/premiumOut.js for the main bot
// and the admin bot. And the one guarantee that matters more than the icon: a
// button that lost its icon has lost its emoji too, so when Telegram's echo says
// the custom emoji were not kept, that message gets its plain labels back.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

process.env.BOT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "dx-btnicons-"));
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
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dx-btnicons-ids-"));
fs.writeFileSync(path.join(dir, "ids.local.json"), JSON.stringify(file));
process.env.DEXVRA_EMOJI_DIR = dir;

const dexvra = require("../../shared/emoji/dexvraIds");
const bi = require("../../shared/emoji/buttonIcons");
const po = require("../src/helpers/premiumOut");
const { Telegraf, Telegram } = require("telegraf");
const idOf = (key) => file.byKey[key].id;
const mainIdFor = po.idFor;

test.beforeEach(() => { dexvra._reset(); po._reset(); delete process.env.BOT_PREMIUM_EMOJI; delete process.env.BOT_BUTTON_ICONS; delete process.env.DEXVRA_EMOJI; });

// the raid panel in the screenshot
const PANEL = { inline_keyboard: [
  [{ text: "🤝 Crew +10", callback_data: "rd_c" }, { text: "❤️ Likes +15", callback_data: "rd_l" }],
  [{ text: "💬 Replies +5", callback_data: "rd_r" }, { text: "🔁 Reposts off", callback_data: "rd_p" }],
  [{ text: "🔗 Target post", callback_data: "rd_t" }],
  [{ text: "🟢 Lock chat: on", callback_data: "rd_k" }],
  [{ text: "🚀 Launch raid", callback_data: "rd_go" }],
  [{ text: "❓ How it works", url: "https://dexvra.io" }, { text: "✖️ Close", callback_data: "rd_x" }],
] };

test("a label that starts with an emoji becomes Dexvra's icon, and the emoji leaves the text", () => {
  const { markup, n } = bi.decorateMarkup(PANEL, mainIdFor);
  assert.equal(n, 9);
  const b = markup.inline_keyboard;
  assert.deepEqual(b[0][0], { text: "Crew +10", callback_data: "rd_c", icon_custom_emoji_id: idOf("crew") });
  assert.equal(b[0][1].text, "Likes +15");
  assert.equal(b[0][1].icon_custom_emoji_id, idOf("heart"));
  assert.equal(b[1][1].icon_custom_emoji_id, idOf("repost"));
  // the main bot's meaning: 🟢 is a status dot, not the BUY badge uploaded first under it
  assert.equal(b[3][0].icon_custom_emoji_id, idOf("dot-on"));
  assert.equal(b[5][0].url, "https://dexvra.io", "a url button keeps its url");
  // ✖ on a button is Close: the red cross — in a sentence the main bot keeps ✖ plain (the pack's ✖ is the X logo)
  assert.deepEqual(b[5][1], { text: "Close", callback_data: "rd_x", icon_custom_emoji_id: idOf("cross") });
  assert.notEqual(b[5][1].icon_custom_emoji_id, idOf("x"));
  assert.equal(PANEL.inline_keyboard[0][0].text, "🤝 Crew +10", "the caller's markup is not mutated");
});

test("an emoji-only label, a trailing emoji, an icon already set and a JSON markup", () => {
  const kb = { inline_keyboard: [[
    { text: "◀", callback_data: "a" }, { text: "Next ▶", callback_data: "b" },
    { text: "🔥 Hot", callback_data: "c", icon_custom_emoji_id: "123456789" }, { text: "Plain", callback_data: "d" },
  ]] };
  const { markup, n } = bi.decorateMarkup(kb, mainIdFor);
  assert.equal(n, 0);
  assert.strictEqual(markup, kb, "nothing to decorate → the caller's own markup back");
  const json = JSON.stringify({ inline_keyboard: [[{ text: "✅ Save", callback_data: "s" }]] });
  const r = bi.decorateMarkup(json, mainIdFor);
  assert.equal(r.n, 1);
  assert.equal(r.markup.inline_keyboard[0][0].text, "Save");
});

test("the buttons' own meanings: ◀ Prev, 🕘, 🙋, ↕️ — and every one is a pack emoji", () => {
  const ids = new Set(MANIFEST.emoji.map((e) => e.id));
  for (const key of Object.values(bi.BUTTON_KEYS)) assert.ok(ids.has(key), `BUTTON_KEYS points at ${key}, which is not in the pack`);
  const kb = { inline_keyboard: [[{ text: "◀ Prev", callback_data: "p" }, { text: "🕘 Post time", callback_data: "t" }, { text: "🙋 Count me in", callback_data: "j" }, { text: "↕️ H+", callback_data: "h" }]] };
  const got = bi.decorateMarkup(kb, mainIdFor).markup.inline_keyboard[0].map((b) => [b.text, b.icon_custom_emoji_id]);
  assert.deepEqual(got, [["Prev", idOf("back")], ["Post time", idOf("clock")], ["Count me in", idOf("crew")], ["H+", idOf("ruler")]]);
});

test("nothing published → the markup is the markup", () => {
  process.env.DEXVRA_EMOJI = "0";
  assert.strictEqual(bi.decorateMarkup(PANEL, mainIdFor).markup, PANEL);
});

test("verdict reads the echo: stripped custom emoji or missing icons mean 'dropped'", () => {
  const sent = { text: "x", entities: [{ type: "custom_emoji", offset: 0, length: 1, custom_emoji_id: "1" }], reply_markup: bi.decorateMarkup(PANEL, mainIdFor).markup };
  assert.equal(bi.verdict(sent, { message_id: 1, text: "x" }), "dropped", "the text's custom emoji came back stripped");
  assert.equal(bi.verdict({ reply_markup: sent.reply_markup }, { message_id: 1, reply_markup: PANEL }), "dropped", "the icons came back missing");
  assert.equal(bi.verdict(sent, { message_id: 1, entities: sent.entities, reply_markup: sent.reply_markup }), "kept");
  assert.equal(bi.verdict({ text: "<tg-emoji emoji-id=\"1\">🔥</tg-emoji>", parse_mode: "HTML" }, { message_id: 1, text: "🔥" }), "dropped", "HTML tg-emoji count too");
  assert.equal(bi.verdict({ reply_markup: sent.reply_markup }, true), "unknown", "an inline message's `true` tells nothing");
  assert.equal(bi.verdict({ reply_markup: sent.reply_markup }, { message_id: 1 }), "unknown", "no echoed keyboard tells nothing");
});

test("premiumOut: a template render's buttons get icons too; a channel's never; the switch and the gate", () => {
  po.noteChat({ id: -1007, type: "supergroup" });
  const tpl = po.prepare("sendMessage", po.keepPlain({ chat_id: 42, text: "hi", entities: [], reply_markup: PANEL }));
  assert.equal(tpl.icons, 9, "the marker is about the text's {vars}; a label is our own words");
  assert.ok(!(po.MARK in tpl.body));
  assert.strictEqual(tpl.plain.reply_markup, PANEL, "plain keeps the caller's own buttons");
  assert.equal(po.prepare("sendMessage", { chat_id: -1007, text: "hi", reply_markup: PANEL }).icons, 9, "a noted group");
  assert.equal(po.prepare("sendMessage", { chat_id: -1009, text: "hi", reply_markup: PANEL }).icons, 0, "a channel (never noted as a group)");
  assert.equal(po.prepare("editMessageReplyMarkup", { inline_message_id: "x", reply_markup: PANEL }).icons, 0, "an inline message has no chat to judge");
  process.env.BOT_BUTTON_ICONS = "0";
  assert.equal(po.prepare("sendMessage", { chat_id: 42, text: "hi", reply_markup: PANEL }).icons, 0);
  delete process.env.BOT_BUTTON_ICONS;
  po.buttons.close("7", "test");
  assert.equal(po.prepare("sendMessage", { chat_id: 42, text: "hi", reply_markup: PANEL }, "7").icons, 0, "a closed gate");
  assert.equal(po.prepare("sendMessage", { chat_id: 42, text: "hi", reply_markup: PANEL }, "8").icons, 9, "the gate is per bot");
});

// a Telegram client whose network is a recorder
function fakeClient(answer, token = "77:secret") {
  const tg = new Telegram(token);
  tg.calls = [];
  tg.callApi = async (method, payload) => { tg.calls.push([method, payload]); return answer(method, payload, tg.calls.length); };
  return po.install(tg);
}

test("⚠️ an echo without the icons puts the plain labels back on that message, BEFORE returning, and closes the gate", async () => {
  const order = [];
  const tg = fakeClient(async (m, p, n) => {
    order.push(m);
    // the revert takes its time: only an AWAITED revert finishes before we return
    if (m === "editMessageReplyMarkup") { await new Promise((r) => setTimeout(r, 15)); order.push("edit-done"); return true; }
    // Telegram kept the message and dropped the icons (and the text's custom emoji)
    return { message_id: 50 + n, chat: { id: p.chat_id }, text: "Raid", reply_markup: PANEL };
  });
  await tg.sendMessage(42, "🚀 Raid", { reply_markup: PANEL });
  order.push("returned");
  assert.deepEqual(order, ["sendMessage", "editMessageReplyMarkup", "edit-done", "returned"], "the revert is awaited: the caller may edit next");
  const [, sent] = tg.calls[0];
  assert.equal(sent.reply_markup.inline_keyboard[0][0].icon_custom_emoji_id, idOf("crew"), "the send carried the icons");
  const [, revert] = tg.calls[1];
  assert.deepEqual(revert, { chat_id: 42, message_id: 51, reply_markup: PANEL }, "the caller's own labels, emoji and all");
  await tg.sendMessage(42, "🚀 Again", { reply_markup: PANEL });
  assert.strictEqual(tg.calls[2][1].reply_markup, PANEL, "gate closed: the next message goes out plain without asking again");
  assert.equal(tg.calls.length, 3, "and needs no revert");
});

test("an echo that kept them changes nothing; a template whose own custom emoji came back stripped closes the gate", async () => {
  const tg = fakeClient((m, p) => ({ message_id: 1, chat: { id: p.chat_id }, text: "x", entities: p.entities, reply_markup: p.reply_markup }));
  await tg.sendMessage(42, "🚀 Raid", { reply_markup: PANEL });
  assert.equal(tg.calls.length, 1, "kept → no revert");
  await tg.sendMessage(42, "🚀 Raid", { reply_markup: PANEL });
  assert.ok(tg.calls[1][1].reply_markup.inline_keyboard[0][0].icon_custom_emoji_id, "still decorating");

  po._reset();
  // a template render: entities with a custom emoji, no buttons; the echo drops them
  const tg2 = fakeClient((m, p) => ({ message_id: 1, chat: { id: p.chat_id }, text: p.text }), "78:s");
  await tg2.sendMessage(42, "🔥 hi", po.keepPlain({ entities: [{ type: "custom_emoji", offset: 0, length: 2, custom_emoji_id: idOf("fire") }] }));
  await tg2.sendMessage(42, "pick", { reply_markup: PANEL });
  assert.strictEqual(tg2.calls[1][1].reply_markup, PANEL, "the owner has no Premium: buttons stay plain, nothing to revert");
});

test("⚠️ a CHANNEL that strips a bot's custom emoji does not close the gate: buttons in groups stay premium", async () => {
  // a DexVote channel post that fell back to the Bot API: custom emoji in, stripped echo out
  // the channel strips the custom emoji; the private chat keeps what it was sent
  const tg = fakeClient((m, p) =>
    Number(p.chat_id) > 0
      ? { message_id: 7, chat: { id: p.chat_id }, text: "x", entities: p.entities, reply_markup: p.reply_markup }
      : { message_id: 7, chat: { id: p.chat_id }, text: "vote" });
  await tg.sendMessage("@dexvravote", "⚡ vote", { entities: [{ type: "custom_emoji", offset: 0, length: 1, custom_emoji_id: idOf("bolt") }] });
  await tg.sendMessage(-1009, "⚡ vote", { entities: [{ type: "custom_emoji", offset: 0, length: 1, custom_emoji_id: idOf("bolt") }] }); // a -100 id never seen as a group
  await tg.sendMessage(42, "🚀 Raid", { reply_markup: PANEL });
  assert.ok(tg.calls[2][1].reply_markup.inline_keyboard[0][0].icon_custom_emoji_id, "the private chat still gets its icons");
  assert.equal(tg.calls.length, 3, "nothing reverted");
});

test("a refusal naming the icon re-sends plain and stops only the icons; any other refusal is thrown as before", async () => {
  const tg = fakeClient((m, p, n) => {
    if (n === 1) throw Object.assign(new Error("x"), { response: { ok: false, error_code: 400, description: "Bad Request: BUTTON_ICON_INVALID" } });
    return { message_id: n, chat: { id: p.chat_id }, text: p.text, entities: p.entities, reply_markup: p.reply_markup };
  });
  const r = await tg.sendMessage(42, "✅ Saved", { parse_mode: "HTML", reply_markup: PANEL });
  assert.equal(r.message_id, 2, "the message still went out");
  assert.strictEqual(tg.calls[1][1].reply_markup, PANEL, "the retry is the caller's payload");
  await tg.sendMessage(42, "✅ Again", { parse_mode: "HTML", reply_markup: PANEL });
  assert.strictEqual(tg.calls[2][1].reply_markup, PANEL, "the icons stopped");
  assert.ok(tg.calls[2][1].text.includes("<tg-emoji"), "the text's emoji did not");

  po._reset();
  const bad = () => Object.assign(new Error("Bad Request: BUTTON_DATA_INVALID"), { response: { ok: false, error_code: 400, description: "Bad Request: BUTTON_DATA_INVALID" } });
  const tg2 = fakeClient(() => { throw bad(); });
  await assert.rejects(() => tg2.sendMessage(42, "hi", { reply_markup: { inline_keyboard: [[{ text: "x", callback_data: "y" }]] } }), /BUTTON_DATA_INVALID/, "a keyboard with no icon: thrown as before");
  assert.equal(tg2.calls.length, 1, "not retried");
});

test("driven through Telegraf: the raid panel in a group carries icons; a channel post's buttons do not", async (t) => {
  const sent = [];
  const orig = Telegram.prototype.callApi;
  Telegram.prototype.callApi = async function (method, payload) { sent.push([method, payload]); return { message_id: sent.length, chat: { id: payload.chat_id }, reply_markup: payload.reply_markup }; };
  t.after(() => { Telegram.prototype.callApi = orig; });
  const bot = new Telegraf("1:x");
  bot.botInfo = { id: 1, is_bot: true, first_name: "b", username: "b" };
  bot.use(po.middleware());
  bot.on("message", (ctx) => ctx.reply("Raid settings", { reply_markup: PANEL }));
  bot.on("channel_post", (ctx) => ctx.reply("post", { reply_markup: PANEL }));
  const from = { id: 42, is_bot: false, first_name: "a" };
  await bot.handleUpdate({ update_id: 1, message: { message_id: 1, date: 0, chat: { id: -1007, type: "supergroup", title: "g" }, from, text: "/raid" } });
  await bot.handleUpdate({ update_id: 2, channel_post: { message_id: 2, date: 0, chat: { id: -1008, type: "channel", title: "c" }, text: "hi" } });
  const kbs = sent.filter(([m]) => m === "sendMessage").map(([, p]) => p.reply_markup);
  assert.equal(kbs[0].inline_keyboard[0][0].icon_custom_emoji_id, idOf("crew"), "the group's panel");
  assert.strictEqual(kbs[1], PANEL, "a channel: plain");
});

// Every button the main and admin bots build whose label STARTS with an emoji
// gets an icon — the pack has it (by character or alias), or BUTTON_KEYS says
// what it means on a button. A label that is only an emoji is skipped by design.
test("every button label in bot/src that starts with an emoji has a Dexvra icon", () => {
  const strip = (s) => String(s).replace(/️/g, "");
  const BY_CHAR = new Set(MANIFEST.emoji.map((e) => strip(e.emoji)));
  const ALIAS = new Set(Object.keys(ALIASES).map(strip));
  // a stand-in (𝕏 ✓ …) is in the pack by its key (dexvraIds.STAND_INS), and the
  // key must be a pack emoji, or the "has" below is a promise nothing keeps
  const STAND = new Set(Object.keys(dexvra.STAND_INS).filter((c) => MANIFEST.emoji.some((e) => e.id === dexvra.STAND_INS[c])));
  const has = (g) => BY_CHAR.has(strip(g)) || ALIAS.has(strip(g)) || strip(g) in bi.BUTTON_KEYS || STAND.has(strip(g));
  const BUTTON_LINE = /callback\(|cb\(|Markup\.button|callback_data|\burl:|button\(|btn\(|kb\(|keyboard|inline_keyboard|\{ text: |\[\s*["'`][^"'`]*["'`]\s*,\s*["'`][a-z_:]/i;
  const found = [];
  const walk = (d) => {
    for (const f of fs.readdirSync(d)) {
      const p = path.join(d, f);
      if (fs.statSync(p).isDirectory()) { if (f !== "node_modules") walk(p); continue; }
      if (!f.endsWith(".js")) continue;
      fs.readFileSync(p, "utf8").split("\n").forEach((line, i) => {
        if (!BUTTON_LINE.test(line)) return;
        for (const m of line.matchAll(/(["'`])((?:\\.|(?!\1).)*)\1/g)) {
          const l = bi.lead(m[2]);
          if (l) found.push({ g: l.g, at: `${path.relative(path.join(__dirname, ".."), p)}:${i + 1}` });
        }
      });
    }
  };
  walk(path.join(__dirname, "..", "src"));
  assert.ok(found.length > 300, `only ${found.length} button labels found — the scanner is blind`);
  // 𝕏 is not an emoji to Unicode: the scan must still see "𝕏 Open the post"
  for (const g of ["🤝", "🚀", "🔁", "𝕏"]) assert.ok(found.some((f) => strip(f.g) === strip(g)), `no ${g} button found — re-check the scan`);
  const missing = found.filter((f) => !has(f.g)).map((f) => `${f.g} ${f.at}`);
  assert.deepEqual(missing, [], "draw it (scripts/emoji/set9.js is the pattern), alias it in ALIASES, or give it a meaning in BUTTON_KEYS");
});
