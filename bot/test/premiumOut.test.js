// Dexvra's premium emoji in every message the main and admin bots write in
// CODE (helpers/premiumOut.js) — and never in a template's {vars}, a buyer's
// broadcast, a channel, or a message the decoration would cost.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const REPO = path.join(__dirname, "..", "..");
const MANIFEST = JSON.parse(fs.readFileSync(path.join(REPO, "public", "brand", "emoji", "manifest.json"), "utf8"));
const { ALIASES, TRADE_BOT, MAIN_BOT } = require(path.join(REPO, "scripts", "emoji", "emoji.js"));
const { buildIds, tradeChainsFrom } = require("../scripts/emoji-ids");

// a published pack, as `npm run emoji:ids` would write it
const fakeId = (n) => String(5000000000000000000n + BigInt(n));
const stickers = {};
for (const e of MANIFEST.emoji) (stickers[e.set] = stickers[e.set] || []).push({ emoji: e.emoji, custom_emoji_id: fakeId(e.n) });
const { file } = buildIds({
  manifest: MANIFEST, stickers, setNames: ["dexvra", "dexvratrade"], aliases: ALIASES, tradeBot: TRADE_BOT,
  tradeChains: tradeChainsFrom(fs.readFileSync(path.join(REPO, "tradebot", "chains.js"), "utf8")), mainBot: MAIN_BOT,
});
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "premiumout-"));
fs.writeFileSync(path.join(dir, "ids.local.json"), JSON.stringify(file));
process.env.DEXVRA_EMOJI_DIR = dir;

const dexvra = require("../../shared/emoji/dexvraIds");
const po = require("../src/helpers/premiumOut");
const { Telegraf, Telegram } = require("telegraf");
const idOf = (key) => file.byKey[key].id;

test.beforeEach(() => { dexvra._reset(); po._reset(); delete process.env.BOT_PREMIUM_EMOJI; delete process.env.DEXVRA_EMOJI; });

test("code-written HTML to a private chat carries Dexvra's emoji, in the MAIN bot's meaning", () => {
  const { body, decorated } = po.prepare("sendMessage", { chat_id: 42, text: "🟢 Buy bot on · ✅ <b>Saved</b> <code>⚠️ 0xabc</code>", parse_mode: "HTML" });
  assert.ok(decorated);
  // 🟢 is a status dot here, not the BUY badge uploaded first under it
  assert.ok(body.text.includes(`<tg-emoji emoji-id="${idOf("dot-on")}">🟢</tg-emoji>`), body.text);
  assert.ok(!body.text.includes(idOf("buy")), "🟢 must not be the BUY badge");
  assert.ok(body.text.includes(`<tg-emoji emoji-id="${idOf("verified")}">✅</tg-emoji>`));
  assert.ok(body.text.includes("<code>⚠️ 0xabc</code>"), "an address in <code> is never touched");
  // 🔷 is Ethereum to the main bot and Arbitrum to the trade bot: this is the main bot
  const eth = po.prepare("sendMessage", { chat_id: 42, text: "🔷 Ethereum", parse_mode: "HTML" }).body.text;
  assert.ok(eth.includes(`emoji-id="${idOf("chain-ethereum")}"`), eth);
  assert.ok(!eth.includes(idOf("chain-arbitrum")), "the trade bot's meaning leaked into the main bot");
});

test("✖ and 🔢 stay plain: this code means close and a number, the pack draws the X logo and 11", () => {
  const { body, decorated } = po.prepare("sendMessage", { chat_id: 42, text: "✖️ Close · 🔢 Max 5/day", parse_mode: "HTML" });
  assert.equal(decorated, false);
  assert.equal(body.text, "✖️ Close · 🔢 Max 5/day");
});

test("plain text (no parse mode, no entities) gets custom_emoji entities at the right UTF-16 offsets", () => {
  const text = "⛔ Admins only. 🔥";
  const { body, decorated } = po.prepare("sendMessage", { chat_id: 7, text });
  assert.ok(decorated);
  assert.equal(body.text, text, "the text itself is untouched");
  assert.deepEqual(body.entities.map((e) => [e.type, e.offset, e.length, e.custom_emoji_id]), [
    ["custom_emoji", 0, 1, idOf("noentry")],
    ["custom_emoji", text.indexOf("🔥"), 2, idOf("fire")],
  ]);
});

test("a template or a project's text keeps its own emoji: entities, Markdown and the marker are left alone", () => {
  const ents = [{ type: "bold", offset: 0, length: 2 }];
  for (const p of [
    { chat_id: 1, text: "🔥 Hot", entities: ents },
    { chat_id: 1, text: "🔥 *Hot*", parse_mode: "Markdown" },
    { chat_id: 1, text: "🔥 *Hot*", parse_mode: "MarkdownV2" },
  ]) {
    const r = po.prepare("sendMessage", p);
    assert.equal(r.decorated, false, JSON.stringify(p));
    assert.strictEqual(r.body, p);
  }
  const marked = { chat_id: 1, text: "🔥 Hot", parse_mode: "HTML", [po.MARK]: true };
  const r = po.prepare("sendMessage", marked);
  assert.equal(r.decorated, false);
  assert.equal(r.body.text, "🔥 Hot");
  assert.ok(!(po.MARK in r.body), "the marker never reaches Telegram");
});

test("a channel is never decorated; a group only once an update said it is one", () => {
  const p = (chat_id) => po.prepare("sendMessage", { chat_id, text: "🔥 go", parse_mode: "HTML" }).decorated;
  assert.equal(p(-1001234), false, "a -100 id is a channel OR a supergroup: unknown means no");
  po.noteChat({ id: -1009999, type: "channel" });
  assert.equal(p(-1009999), false, "a channel is never noted");
  po.noteChat({ id: -1001234, type: "supergroup" });
  assert.equal(p(-1001234), true);
  po.noteChat({ id: -555, type: "group" });
  assert.equal(p(-555), true);
  assert.equal(p("@dexvraio"), false, "a channel username");
  assert.equal(po.prepare("editMessageText", { inline_message_id: "x", text: "🔥", parse_mode: "HTML" }).decorated, false);
});

test("captions are decorated like text, in both shapes", () => {
  const html = po.prepare("sendPhoto", { chat_id: 3, photo: "f", caption: "🚀 <b>Live</b>", parse_mode: "HTML" });
  assert.ok(html.body.caption.startsWith(`<tg-emoji emoji-id="${idOf("rocket")}">🚀</tg-emoji>`));
  const plain = po.prepare("editMessageCaption", { chat_id: 3, message_id: 9, caption: "🚀 Live" });
  assert.equal(plain.body.caption_entities[0].custom_emoji_id, idOf("rocket"));
  assert.equal(po.prepare("sendPhoto", { chat_id: 3, photo: "f", caption: "🚀", caption_entities: [{ type: "bold", offset: 0, length: 2 }] }).decorated, false);
  assert.equal(po.prepare("copyMessage", { chat_id: 3, from_chat_id: 4, message_id: 5, caption: "🚀" }).decorated, false, "a copy is content");
});

test("nothing published, DEXVRA_EMOJI=0 or BOT_PREMIUM_EMOJI=0 → exactly as given (less the marker)", () => {
  const p = { chat_id: 42, text: "🔥 go", parse_mode: "HTML" };
  process.env.BOT_PREMIUM_EMOJI = "0";
  assert.strictEqual(po.prepare("sendMessage", p).body, p);
  delete process.env.BOT_PREMIUM_EMOJI;
  process.env.DEXVRA_EMOJI = "0";
  assert.strictEqual(po.prepare("sendMessage", p).body, p);
  const m = po.prepare("sendMessage", { ...p, [po.MARK]: true });
  assert.ok(!(po.MARK in m.body), "the marker is stripped even when switched off");
});

// a Telegram client whose network is a recorder
function fakeClient(answer) {
  const tg = new Telegram("1:x");
  tg.calls = [];
  tg.callApi = async (method, payload) => { tg.calls.push([method, payload]); return answer(method, payload, tg.calls.length); };
  return po.install(tg);
}
const refusal = (description) => Object.assign(new Error(description), { response: { ok: false, error_code: 400, description } });

test("install routes Telegraf's own methods through the decorator, once", async () => {
  const tg = fakeClient(() => ({ message_id: 1 }));
  const wrapped = tg.callApi;
  assert.strictEqual(po.install(tg), tg, "idempotent");
  assert.strictEqual(tg.callApi, wrapped, "a second install must not wrap the wrapper");
  await tg.sendMessage(42, "✅ Saved", { parse_mode: "HTML" });
  assert.equal(tg.calls.length, 1);
  assert.ok(tg.calls[0][1].text.includes("<tg-emoji"), tg.calls[0][1].text);
});

test("⚠️ a refusal of the custom emoji re-sends the caller's payload and pauses; the message is never lost", async () => {
  const tg = fakeClient((m, p, n) => { if (n === 1) throw refusal("Bad Request: EMOJI_INVALID"); return { message_id: n }; });
  const r = await tg.sendMessage(42, "🔥 go", { parse_mode: "HTML" });
  assert.equal(r.message_id, 2);
  assert.equal(tg.calls[1][1].text, "🔥 go", "the retry is the plain text");
  await tg.sendMessage(42, "🔥 again", { parse_mode: "HTML" });
  assert.equal(tg.calls[2][1].text, "🔥 again", "paused: the next send goes out plain without asking again");
});

test("a broken-HTML refusal is retried plain once but does NOT pause; any other error is thrown untouched", async () => {
  const tg = fakeClient((m, p, n) => { if (n === 1) throw refusal("Bad Request: can't parse entities: Unsupported start tag"); return { message_id: n }; });
  await tg.sendMessage(42, "🔥 go", { parse_mode: "HTML" });
  await tg.sendMessage(42, "🔥 next", { parse_mode: "HTML" });
  assert.ok(tg.calls[2][1].text.includes("<tg-emoji"), "not paused by a refusal about the message itself");

  const tg2 = fakeClient(() => { throw refusal("Bad Request: message to edit not found"); });
  await assert.rejects(() => tg2.sendMessage(42, "🔥 go", { parse_mode: "HTML" }), /not found/);
  assert.equal(tg2.calls.length, 1, "no retry for a refusal about the message");
});

test("driven through Telegraf: a reply in a DM and a group is decorated, a channel post is not", async (t) => {
  const sent = [];
  const orig = Telegram.prototype.callApi;
  Telegram.prototype.callApi = async function (method, payload) { sent.push([method, payload]); return { message_id: sent.length }; };
  t.after(() => { Telegram.prototype.callApi = orig; });
  const bot = new Telegraf("1:x");
  bot.botInfo = { id: 1, is_bot: true, first_name: "b", username: "b" };
  bot.use(po.middleware());
  bot.on("message", (ctx) => ctx.reply("✅ Saved", { parse_mode: "HTML" }));
  bot.on("channel_post", (ctx) => ctx.reply("✅ Saved", { parse_mode: "HTML" }));
  const from = { id: 42, is_bot: false, first_name: "a" };
  await bot.handleUpdate({ update_id: 1, message: { message_id: 1, date: 0, chat: { id: 42, type: "private" }, from, text: "hi" } });
  await bot.handleUpdate({ update_id: 2, message: { message_id: 2, date: 0, chat: { id: -1007, type: "supergroup", title: "g" }, from, text: "hi" } });
  await bot.handleUpdate({ update_id: 3, channel_post: { message_id: 3, date: 0, chat: { id: -1008, type: "channel", title: "c" }, text: "hi" } });
  const texts = sent.filter(([m]) => m === "sendMessage").map(([, p]) => [p.chat_id, p.text]);
  assert.equal(texts.length, 3);
  assert.ok(texts[0][1].includes("<tg-emoji"), "a DM reply is decorated");
  assert.ok(texts[1][1].includes("<tg-emoji"), "a group reply is decorated");
  assert.equal(texts[2][1], "✅ Saved", "a channel post is not");
});

test("a template render is marked plain, a paid Mass DM is composed content, a code string is neither", () => {
  const { payloadArgs } = require("../src/helpers/message");
  assert.equal(payloadArgs({ text: "🔥 {name}", entities: [] }).extra[po.MARK], true, "a template render");
  assert.equal(payloadArgs({ html: "🔥 <b>x</b>" }).extra[po.MARK], true, "a legacy HTML template");
  assert.ok(!(po.MARK in payloadArgs("✅ Saved").extra), "a code string is decorated");
  const sender = require("../src/massdm/sender");
  // "mas emoji dm juga premium dongg": a paid Mass DM goes out with Dexvra's emoji
  assert.equal(sender._jobExtra({ text: "🔥 buy", entities: [] }, false)[po.CONTENT], true, "a paid Mass DM is composed content");
  assert.equal(sender._jobExtra({ text: "🔥 buy", entities: [] }, true)[po.CONTENT], true);
  assert.ok(!(po.MARK in sender._jobExtra({ text: "🔥 buy", entities: [] }, false)), "…never kept plain");
});

test("the admin broadcast, the paid Mass DM and its preview are all composed content (Dexvra emoji)", () => {
  const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const bc = strip(fs.readFileSync(path.join(__dirname, "../src/broadcast/sender.js"), "utf8"));
  assert.match(bc, /const jobExtra = \(job, forCaption\) => dexvraContent\(jobExtraRaw\(job, forCaption\)\)/);
  assert.match(bc, /dexvraContent\(ents\.length \? \{ caption_entities: ents \}/, "the edit path too");
  assert.ok(!/keepPlain/.test(bc));
  const md = strip(fs.readFileSync(path.join(__dirname, "../src/handlers/massdm.js"), "utf8"));
  const prev = md.slice(md.indexOf("async function showPreview"), md.indexOf("async function showPreview") + 1500);
  assert.equal((prev.match(/dexvraContent\(/g) || []).length, 2, "both the text and the media preview show what is sent");
  assert.ok(!/keepPlain/.test(prev));
});

test("both bots decorate FIRST: before any middleware can reply, on bot.telegram and per update", () => {
  const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const main = strip(fs.readFileSync(path.join(__dirname, "../src/bot.js"), "utf8"));
  const at = (re) => main.search(re);
  assert.ok(at(/premiumOut\.install\(bot\.telegram\)/) > at(/const bot = new Telegraf\(BOT_TOKEN/));
  assert.ok(at(/bot\.use\(premiumOut\.middleware\(\)\)/) > 0);
  assert.ok(at(/bot\.use\(premiumOut\.middleware\(\)\)/) < at(/applyMiddleware\(bot\);/), "before every other middleware");
  assert.ok(at(/premiumOut\.install\(bot\.telegram\)/) < at(/log\.attach\(bot/));
  const admin = strip(fs.readFileSync(path.join(__dirname, "../src/admin/adminBot.js"), "utf8"));
  const a = (re) => admin.search(re);
  assert.ok(a(/bot\.use\(premiumOut\.middleware\(\)\)/) > 0 && a(/bot\.use\(premiumOut\.middleware\(\)\)/) < a(/bot\.use\(session\(/));
  assert.ok(a(/premiumOut\.install\(bot\.telegram\)/) > 0);
  assert.match(admin, /mainBotApi = require\("\.\.\/helpers\/premiumOut"\)\.install\(/, "the main-bot client the admin bot sends with");
});
