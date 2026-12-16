// Premium emoji as button ICONS (Bot API 9.4 icon_custom_emoji_id): every
// DexVote button that starts with an emoji the Dexvra pack has gets that pack
// emoji as its icon — in private chats and groups, never in a channel.
const { decorateMarkup, mapPack, premiumMap, installPremiumEmoji, ensurePackIds } = require("../src/bot/premiumEmoji");

const cfg = {
  emojis: { rank: { char: "📊", id: "101" }, brand: { char: "💎", id: "102" }, success: { char: "✅", id: "103" } },
  packIds: { "🔥": "201", "🏆": "202", "✖": "203", "📊": "299" },
};
const kb = (...labels) => ({ inline_keyboard: [labels.map((t, i) => ({ text: t, callback_data: `b${i}` }))] });
const first = (r) => r.markup.inline_keyboard[0];

test("a leading emoji becomes the icon and leaves the label", () => {
  const r = decorateMarkup(kb("📊 Leaderboard", "🔥 Trending", "🗳 Open DexVote Mini App", "✅ Activate DexVote here"), cfg);
  expect(r.n).toBe(4);
  const [a, b, c, d] = first(r);
  expect(a).toEqual({ text: "Leaderboard", callback_data: "b0", icon_custom_emoji_id: "101" }); // slot wins over the pack
  expect(b).toEqual({ text: "Trending", callback_data: "b1", icon_custom_emoji_id: "201" }); // any pack emoji, not only slots
  expect(c).toEqual({ text: "Open DexVote Mini App", callback_data: "b2", icon_custom_emoji_id: "102" }); // brand slot
  expect(d.icon_custom_emoji_id).toBe("103");
});

test("an emoji with no id anywhere stays a plain label", () => {
  const noBrand = { ...cfg, emojis: { rank: cfg.emojis.rank } };
  // the brand slot's default character is 🗳; with no brand id it has none
  expect(premiumMap(noBrand).get("🗳")).toBeUndefined();
  expect(first(decorateMarkup(kb("🗳 Open DexVote Mini App", "📊 Rank"), noBrand))[0]).toEqual({ text: "🗳 Open DexVote Mini App", callback_data: "b0" });
});

test("left alone: an emoji-only label, a trailing emoji, no emoji, an icon already set, ✖ from the pack", () => {
  const m = { inline_keyboard: [[{ text: "🔥", callback_data: "a" }, { text: "Next 🔥", callback_data: "b" }, { text: "Plain", callback_data: "c" }, { text: "🔥 Own", callback_data: "d", icon_custom_emoji_id: "9" }, { text: "✖ Close", callback_data: "e" }]] };
  const r = decorateMarkup(m, cfg);
  expect(r.n).toBe(0);
  expect(r.markup).toBe(m);
});

test("url and web_app buttons get icons too; JSON markup is read", () => {
  const r = decorateMarkup(JSON.stringify({ inline_keyboard: [[{ text: "🏆 Winners", url: "https://dexvra.io/dexvote" }]] }), cfg);
  expect(first(r)[0]).toEqual({ text: "Winners", url: "https://dexvra.io/dexvote", icon_custom_emoji_id: "202" });
});

test("mapPack keeps every emoji of the pack, minus the ones it draws as something else", () => {
  const r = mapPack([
    { emoji: "🏆", custom_emoji_id: "1" },
    { emoji: "✖", custom_emoji_id: "2" },
    { emoji: "🔢", custom_emoji_id: "3" },
  ]);
  expect(r.packIds).toEqual({ "🏆": "1" });
});

function fakeClient() {
  const calls = [];
  class T {}
  T.prototype.callApi = async function (method, payload) {
    calls.push({ method, payload });
    if (payload.__refuse && payload.reply_markup.inline_keyboard[0][0].icon_custom_emoji_id) {
      const e = new Error("Bad Request: EMOJI_ICON_INVALID");
      e.description = e.message;
      throw e;
    }
    return { message_id: 1 };
  };
  return { T, calls };
}
const markup = () => kb("📊 Leaderboard");

test("groups and private chats get icons; channels never do", async () => {
  const { T, calls } = fakeClient();
  installPremiumEmoji(T, async () => cfg, { log: { warn() {} }, channels: () => ["@dexvravote", "-1009"] });
  const c = new T();
  await c.callApi("sendMessage", { chat_id: -1001, text: "x", reply_markup: markup() });
  await c.callApi("sendMessage", { chat_id: 55, text: "x", reply_markup: markup() });
  await c.callApi("sendMessage", { chat_id: "@dexvravote", text: "x", reply_markup: markup() });
  await c.callApi("sendMessage", { chat_id: -1009, text: "x", reply_markup: markup() });
  await c.callApi("editMessageReplyMarkup", { chat_id: -1001, message_id: 3, reply_markup: markup() });
  const icon = (i) => calls[i].payload.reply_markup.inline_keyboard[0][0].icon_custom_emoji_id;
  expect([icon(0), icon(1), icon(2), icon(3), icon(4)]).toEqual(["101", "101", undefined, undefined, "101"]);
});

test("a refusal over the icons never costs the message: it goes out plain", async () => {
  const { T, calls } = fakeClient();
  const warns = [];
  installPremiumEmoji(T, async () => cfg, { log: { warn: (m) => warns.push(m) } });
  const r = await new T().callApi("sendMessage", { chat_id: -1001, text: "x", reply_markup: markup(), __refuse: true });
  expect(r).toEqual({ message_id: 1 });
  expect(calls).toHaveLength(2);
  expect(calls[1].payload.reply_markup.inline_keyboard[0][0]).toEqual({ text: "📊 Leaderboard", callback_data: "b0" });
  expect(warns.join(" ")).toMatch(/plain for an hour/);
  // …and the next message is not decorated either
  await new T().callApi("sendMessage", { chat_id: -1001, text: "y", reply_markup: markup() });
  expect(calls[2].payload.reply_markup.inline_keyboard[0][0].icon_custom_emoji_id).toBeUndefined();
});

test("an install that imported its pack before packIds existed reads the whole pack once, slots untouched", async () => {
  const store = { _id: "dexvote", emojiPack: "dexvra_by_dexvrabot", emojis: { rank: { char: "📊", id: "7" } }, packIds: {} };
  const Config = {
    get: async () => store,
    updateOne: async (q, u) => Object.assign(store, u.$set),
  };
  const telegram = { getStickerSet: async () => ({ stickers: [{ emoji: "🔥", custom_emoji_id: "8" }, { emoji: "📊", custom_emoji_id: "9" }] }) };
  expect(await ensurePackIds(telegram, Config)).toEqual({ "🔥": "8", "📊": "9" });
  expect(store.emojis.rank.id).toBe("7");
  expect(await ensurePackIds(telegram, Config)).toBeNull(); // already stored
});
