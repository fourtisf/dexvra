const { connectTestDb, closeTestDb } = require("./helpers");
const { Token, Config, Voter } = require("../src/models");

jest.mock("../src/lib/dexscreener", () => ({
  lookupToken: async (address) =>
    address === "0x" + "1".repeat(40)
      ? { chain: "bsc", address, name: "One", symbol: "ONE", logoUrl: "", pairUrl: "https://dexscreener.com/bsc/p", chains: ["bsc"] }
      : null,
  topBoostedTokens: async () => [],
}));
jest.mock("../src/bot/banner", () => ({
  buildBanner: async () => null,
  saveBase: async () => "",
  resetBase: () => {},
  clearCache: () => 0,
  hasBase: () => false,
  layoutOf: (l) => ({ logoSize: 340, logoX: 140, logoY: 150, tickerX: 556, tickerY: 0, tickerSize: 0, ...(l || {}) }),
  DEFAULT_LAYOUT: {},
  KINDS: ["activation", "vote", "reminder", "trending"],
}));
const config = require("../src/config");
const { createBot } = require("../src/bot");
const tpl = require("../src/bot/templates");
const render = require("../src/bot/render");
const { Telegram } = require("telegraf");

let api = (m, p) => fakeApi(m, p);
Telegram.prototype.callApi = async function (m, p) {
  return api(m, p);
};

const OP = { id: 501, is_bot: false, first_name: "Op", username: "op" };
const STRANGER = { id: 502, is_bot: false, first_name: "X" };
const dmOf = (u) => ({ id: u.id, type: "private", first_name: u.first_name });
const GROUP = { id: -1001, type: "supergroup", title: "G" };
let tg;
let calls;
let msgId = 1;
function fakeApi(method, payload) {
  calls.push({ method, payload });
  if (method === "sendMessage" || method === "sendPhoto") return { message_id: ++msgId, chat: { id: payload.chat_id }, date: 0, text: payload.text };
  if (method === "getChatMember") return { status: "member" };
  if (method === "getStickerSet")
    return payload.name === "DexvraEmoji"
      ? { name: "DexvraEmoji", stickers: [{ emoji: "⚡", custom_emoji_id: "901" }, { emoji: "✅", custom_emoji_id: "902" }, { emoji: "🥇", custom_emoji_id: "903" }] }
      : Promise.reject(Object.assign(new Error("400"), { description: "Bad Request: STICKERSET_INVALID" }));
  return true;
}
let upd = 1;
const msg = (from, text, extra = {}, chat = dmOf(from)) => ({
  update_id: upd++,
  message: {
    message_id: upd,
    date: 0,
    chat,
    from,
    text,
    entities: text.startsWith("/") ? [{ type: "bot_command", offset: 0, length: text.split(" ")[0].length }] : undefined,
    ...extra,
  },
});
const cb = (from, data, chat = dmOf(from)) => ({
  update_id: upd++,
  callback_query: { id: String(upd), from, chat_instance: "x", data, message: { message_id: 1, date: 0, chat, text: "menu" } },
});
const sent = (m) => calls.filter((c) => c.method === m);
const lastText = () => {
  const all = calls.filter((c) => ["sendMessage", "editMessageText"].includes(c.method));
  return all.length ? all[all.length - 1].payload.text : "";
};

beforeAll(async () => {
  config.adminIds.push(String(OP.id));
  await connectTestDb("panel");
  tg = createBot("123:abc", { log: { log() {}, warn() {}, error() {} }, posterOptions: { gapMs: 0, channelGapMs: 0 } });
  tg.bot.botInfo = { id: 999, is_bot: true, first_name: "DexVote", username: "dexvrabot" };
});
afterAll(async () => {
  config.adminIds.splice(config.adminIds.indexOf(String(OP.id)), 1);
  tg.stop("test");
  await closeTestDb();
});
beforeEach(async () => {
  calls = [];
  api = (m, p) => fakeApi(m, p);
  tg.panel.steps.clear();
  await Promise.all([Token, Config, Voter].map((m) => m.deleteMany({})));
});

test("entities → HTML handles emoji (UTF-16) offsets, nesting, premium emoji and unsafe links", () => {
  const text = "🔥 Hello {symbolLink} 💎";
  const entities = [
    { type: "custom_emoji", offset: 0, length: 2, custom_emoji_id: "111" },
    { type: "bold", offset: 3, length: 18 },
    { type: "italic", offset: 9, length: 12 },
    { type: "custom_emoji", offset: 22, length: 2, custom_emoji_id: "222" },
  ];
  expect(tpl.entitiesToHtml(text, entities)).toBe(
    '<tg-emoji emoji-id="111">🔥</tg-emoji> <b>Hello <i>{symbolLink}</i></b> <tg-emoji emoji-id="222">💎</tg-emoji>'
  );
  expect(tpl.entitiesToHtml("a<b>", [{ type: "text_link", offset: 0, length: 1, url: "javascript:x" }])).toBe("a&lt;b&gt;");
});

test("only operators, only in DM", async () => {
  await tg.bot.handleUpdate(msg(STRANGER, "/dvsettings"));
  expect(sent("sendMessage")).toHaveLength(0);
  await tg.bot.handleUpdate(cb(STRANGER, "dv_grp_tokens"));
  expect(sent("answerCallbackQuery")[0].payload.text).toBe("Operators only.");
  await tg.bot.handleUpdate(msg(OP, "/dvsettings", {}, GROUP));
  expect(sent("sendMessage")).toHaveLength(0);
});

test("/dvsettings shows FourVote's six sections", async () => {
  await tg.bot.handleUpdate(msg(OP, "/dvsettings"));
  const m = sent("sendMessage")[0].payload;
  expect(m.text).toMatch(/DexVote Settings/);
  expect(m.reply_markup.inline_keyboard.map((r) => r[0].text)).toEqual([
    "🪙 Tokens",
    "🎬 Banners & Media",
    "✨ Look & Wording",
    "⏱ Behaviour & Timing",
    "💰 Buy Votes Pricing",
    "🛡 Moderation & Stats",
  ]);
});

test("edit a template with premium emoji: saved with entities, previewed, used by the real caption", async () => {
  await tg.bot.handleUpdate(cb(OP, "dv_tmplset_vote"));
  const text = "🚀 {symbolLink} got a vote! Total {totalVotes} {rank}";
  await tg.bot.handleUpdate(
    msg(OP, text, {
      entities: [
        { type: "custom_emoji", offset: 0, length: 2, custom_emoji_id: "5368324170671202286" },
        { type: "bold", offset: 3, length: 24 },
      ],
    })
  );
  const cfg = await Config.get();
  expect(cfg.textTemplates.vote.text).toBe(text);
  const cap = render.voteCaption({ token: { symbol: "ONE", pairUrl: "" }, standing: { totalVotes: 9, rank: 2 }, cfg, top: [] });
  expect(cap).toBe('<tg-emoji emoji-id="5368324170671202286">🚀</tg-emoji> <b>$ONE got a vote!</b> Total 9 #2');
  // The preview went out, then the confirmation.
  const htmls = sent("sendMessage").map((c) => c.payload.text);
  expect(htmls.some((t) => /🚀<\/tg-emoji> <b><a href="[^"]+">\$DEX<\/a> got a vote!<\/b> Total 1,234 #7/.test(t))).toBe(true);
  expect(lastText()).toMatch(/✅ Saved/);
  // /clear goes back to the default.
  await tg.bot.handleUpdate(cb(OP, "dv_tmplset_vote"));
  await tg.bot.handleUpdate(msg(OP, "/clear"));
  expect(tpl.getSaved(await Config.get(), "vote")).toBeNull();
});

test("a template Telegram rejects is rolled back, not saved", async () => {
  await tg.bot.handleUpdate(cb(OP, "dv_tmplset_activation"));
  api = (m, p) => {
    if (m === "sendMessage" && /BROKEN/.test(p.text || "")) throw Object.assign(new Error("400"), { description: "Bad Request: can't parse entities" });
    return fakeApi(m, p);
  };
  await tg.bot.handleUpdate(msg(OP, "BROKEN {symbolLink}"));
  expect(tpl.getSaved(await Config.get(), "activation")).toBeNull();
  expect(lastText()).toMatch(/NOT saved/);
});

test("awaited input is scoped: a group message or another user's DM is never consumed; /cancel stops", async () => {
  await tg.bot.handleUpdate(cb(OP, "dv_tmplset_vote"));
  await tg.bot.handleUpdate(msg(OP, "https://t.me/x/1 pasted in a group", {}, GROUP));
  await tg.bot.handleUpdate(msg(STRANGER, "not the operator"));
  expect(tpl.getSaved(await Config.get(), "vote")).toBeNull();
  await tg.bot.handleUpdate(msg(OP, "https://t.me/fourtislisting/8222"));
  expect(lastText()).toMatch(/only a link — not saved/);
  await tg.bot.handleUpdate(cb(OP, "dv_tmplset_vote"));
  await tg.bot.handleUpdate(msg(OP, "/cancel"));
  await tg.bot.handleUpdate(msg(OP, "late text"));
  expect(tpl.getSaved(await Config.get(), "vote")).toBeNull();
});

test("behaviour: numbers are validated; reminder toggles; no heartbeat", async () => {
  await tg.bot.handleUpdate(cb(OP, "dv_num_cooldownSeconds"));
  await tg.bot.handleUpdate(msg(OP, "2"));
  expect(lastText()).toMatch(/between 5 and 86400/);
  expect((await Config.get()).cooldownSeconds).toBe(60);
  await tg.bot.handleUpdate(cb(OP, "dv_num_cooldownSeconds"));
  await tg.bot.handleUpdate(msg(OP, "30"));
  expect((await Config.get()).cooldownSeconds).toBe(30);
  await tg.bot.handleUpdate(cb(OP, "dv_toggle_reminder"));
  expect((await Config.get()).reminderEnabled).toBe(false);
  const labels = () => sent("editMessageText").pop().payload.reply_markup.inline_keyboard.map((r) => r[0].text);
  expect(labels()).toContain("🕐 Reminder 🔴 OFF");
  expect(labels().join(" ")).not.toMatch(/Heartbeat/); // the activation is posted once: nothing to set
  await tg.bot.handleUpdate(cb(OP, "dv_toggle_activationVideo"));
  expect((await Config.get()).activationVideoEnabled).toBe(false);
  expect(labels()).toContain("🎬 Activation Video 🔴 OFF");
});

test("pricing, premium emoji slot, rank emoji, chain emoji", async () => {
  await tg.bot.handleUpdate(cb(OP, "dv_price_set_solana_100"));
  await tg.bot.handleUpdate(msg(OP, "0,25"));
  const { packagePrice } = require("../src/services/buyService");
  expect(packagePrice(await Config.get(), "solana", 100)).toBe(0.25);

  await tg.bot.handleUpdate(cb(OP, "dv_emo_set_vote"));
  await tg.bot.handleUpdate(msg(OP, "⚡", { entities: [{ type: "custom_emoji", offset: 0, length: 1, custom_emoji_id: "777" }] }));
  await tg.bot.handleUpdate(cb(OP, "dv_remo_set_1"));
  await tg.bot.handleUpdate(msg(OP, "👑"));
  await tg.bot.handleUpdate(cb(OP, "dv_cemo_add"));
  await tg.bot.handleUpdate(msg(OP, "bsc 🟡", { entities: [{ type: "custom_emoji", offset: 4, length: 2, custom_emoji_id: "888" }] }));
  const cfg = await Config.get();
  expect(render.emoji(cfg, "vote")).toBe('<tg-emoji emoji-id="777">⚡</tg-emoji>');
  expect(render.medal(1, cfg)).toBe("👑");
  expect(render.chainLabel(cfg, "bsc")).toBe('<tg-emoji emoji-id="888">🟡</tg-emoji>');
  expect(render.top3Block(cfg, [{ symbol: "A", chain: "bsc", totalVotes: 3 }])).toContain(
    '👑 $A <tg-emoji emoji-id="888">🟡</tg-emoji> — 3'
  );
});

test("tokens: add manually, edit votes, pause, reset, delete", async () => {
  const CA = "0x" + "1".repeat(40);
  await tg.bot.handleUpdate(cb(OP, "dv_tok_add"));
  await tg.bot.handleUpdate(msg(OP, CA));
  const t = await Token.findOne().lean();
  expect(t).toMatchObject({ groupId: "dexvote-global", symbol: "ONE" });
  await tg.bot.handleUpdate(cb(OP, "dv_tok_edit"));
  await tg.bot.handleUpdate(msg(OP, `${CA} 777`));
  expect((await Token.findById(t._id)).totalVotes).toBe(777);
  await tg.bot.handleUpdate(cb(OP, "dv_tok_pause"));
  await tg.bot.handleUpdate(msg(OP, CA));
  expect((await Token.findById(t._id)).paused).toBe(true);
  await tg.bot.handleUpdate(cb(OP, "dv_tok_reset"));
  await tg.bot.handleUpdate(msg(OP, CA));
  expect((await Token.findById(t._id)).totalVotes).toBe(0);
  await tg.bot.handleUpdate(cb(OP, "dv_tok_delete"));
  await tg.bot.handleUpdate(msg(OP, CA));
  expect((await Token.findById(t._id)).active).toBe(false);
});

test("logo overlay buttons move the layout", async () => {
  await tg.bot.handleUpdate(cb(OP, "dv_logo_logoSize_inc"));
  await tg.bot.handleUpdate(cb(OP, "dv_logo_logoX_dec"));
  const l = (await Config.get()).bannerLayout;
  expect(l.logoSize).toBe(350);
  expect(l.logoX).toBe(120);
  await tg.bot.handleUpdate(cb(OP, "dv_logo_reset"));
  expect((await Config.get()).bannerLayout).toEqual({});
});

test("📦 import the Dexvra emoji pack: slots filled by character, then every message uses them", async () => {
  await tg.bot.handleUpdate(msg(OP, "/dvsettings"));
  await tg.bot.handleUpdate(cb(OP, "dv_emo_pack"));
  await tg.bot.handleUpdate(msg(OP, "https://t.me/addemoji/Nope"));
  expect(lastText()).toMatch(/could not open the pack <code>Nope<\/code>[\s\S]*STICKERSET_INVALID/);
  await tg.bot.handleUpdate(cb(OP, "dv_emo_pack"));
  await tg.bot.handleUpdate(msg(OP, "https://t.me/addemoji/DexvraEmoji"));
  const cfg = await Config.get();
  expect(cfg.emojiPack).toBe("DexvraEmoji");
  expect(cfg.emojis.vote).toEqual({ char: "⚡", id: "901" });
  expect(cfg.emojis.success).toEqual({ char: "✅", id: "902" });
  expect(cfg.rankEmojis["1"]).toEqual({ char: "🥇", id: "903" });
  // The report itself went out with the premium emoji.
  const report = sent("sendMessage").map((c) => c.payload.text).find((t) => /slots now use/.test(t));
  expect(report).toContain('<tg-emoji emoji-id="902">✅</tg-emoji> <b>2/');
  // Any later HTML message: plain ✅ / ⚡ become the pack's emoji.
  calls = [];
  await tg.bot.handleUpdate(cb(OP, "dv_grp_behaviour"));
  const menu = calls.filter((c) => c.method === "editMessageText" || c.method === "sendMessage").pop().payload.text;
  expect(menu).toContain("Behaviour");
  await tg.bot.handleUpdate(cb(OP, "dv_emo"));
  const emo = calls.filter((c) => c.method === "editMessageText" || c.method === "sendMessage").pop().payload.text;
  expect(emo).toMatch(/pack <code>DexvraEmoji<\/code>/);
  expect(emo).toContain('<tg-emoji emoji-id="901">⚡</tg-emoji> <code>vote</code> ⭐');
});
