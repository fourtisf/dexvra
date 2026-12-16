const { premiumize, premiumizePayload, packName, mapPack, installPremiumEmoji } = require("../src/bot/premiumEmoji");
const render = require("../src/bot/render");

const cfg = {
  emojis: { vote: { char: "⚡", id: "111" }, success: { char: "✅", id: "222" }, warning: { char: "⚠️", id: "333" }, rank: { char: "📊" } },
  rankEmojis: { 1: { char: "🥇", id: "444" } },
};
const tag = (id, ch) => `<tg-emoji emoji-id="${id}">${ch}</tg-emoji>`;

test("every slot emoji with a premium id becomes premium; others stay plain", () => {
  expect(premiumize("⚡ <b>Go</b> ✅ 📊 🥇", cfg)).toBe(`${tag(111, "⚡")} <b>Go</b> ${tag(222, "✅")} 📊 ${tag(444, "🥇")}`);
  // With or without the emoji variation selector.
  expect(premiumize("⚠️ and ⚠", cfg)).toBe(`${tag(333, "⚠️")} and ${tag(333, "⚠")}`);
});

test("leaves tags, attributes, <code>, <pre> and existing premium emoji alone", () => {
  const html = `<a href="https://x.io/?q=⚡">⚡ link</a> <code>⚡</code> <pre>✅</pre> ${tag(9, "⚡")} ⚡`;
  expect(premiumize(html, cfg)).toBe(
    `<a href="https://x.io/?q=⚡">${tag(111, "⚡")} link</a> <code>⚡</code> <pre>✅</pre> ${tag(9, "⚡")} ${tag(111, "⚡")}`
  );
});

test("no premium ids, nothing changes; only HTML payload fields are touched", () => {
  expect(premiumize("⚡ ✅", {})).toBe("⚡ ✅");
  expect(premiumizePayload({ text: "⚡", parse_mode: "HTML" }, cfg).text).toBe(tag(111, "⚡"));
  expect(premiumizePayload({ text: "⚡" }, cfg).text).toBe("⚡"); // plain text: Telegram would show the tag
  const media = premiumizePayload({ media: { type: "animation", caption: "✅", parse_mode: "HTML" } }, cfg).media;
  expect(media.caption).toBe(tag(222, "✅"));
});

test("installs once on the Telegram client and premiumizes sends", async () => {
  const seen = [];
  class FakeTelegram {}
  FakeTelegram.prototype.callApi = async function (m, p) {
    seen.push([m, p]);
    return true;
  };
  installPremiumEmoji(FakeTelegram, async () => cfg);
  installPremiumEmoji(FakeTelegram, async () => cfg); // idempotent
  await new FakeTelegram().callApi("sendMessage", { chat_id: 1, text: "✅ done", parse_mode: "HTML" });
  await new FakeTelegram().callApi("answerCallbackQuery", { text: "✅ toast" });
  expect(seen).toEqual([
    ["sendMessage", { chat_id: 1, text: `${tag(222, "✅")} done`, parse_mode: "HTML" }],
    ["answerCallbackQuery", { text: "✅ toast" }],
  ]);
});

test("pack link → name; pack → slots by character", () => {
  expect(packName("https://t.me/addemoji/DexvraEmoji")).toBe("DexvraEmoji");
  expect(packName("t.me/addemoji/Dexvra_Pack")).toBe("Dexvra_Pack");
  expect(packName("DexvraEmoji")).toBe("DexvraEmoji");
  expect(packName("not a pack!")).toBe("");
  const r = mapPack([
    { emoji: "⚡", custom_emoji_id: "1" },
    { emoji: "🔥", custom_emoji_id: "2" },
    { emoji: "✔️", custom_emoji_id: "3" }, // alias of success
    { emoji: "🥇", custom_emoji_id: "4" },
    { emoji: "🐸", custom_emoji_id: "5" }, // matches nothing
    { emoji: "⚡", custom_emoji_id: "6" }, // first one wins
  ]);
  expect(r.emojis).toMatchObject({ vote: { char: "⚡", id: "1" }, trending: { char: "🔥", id: "2" }, success: { char: "✔️", id: "3" } });
  expect(r.rankEmojis).toEqual({ 1: { char: "🥇", id: "4" } });
  expect(r.missing).toContain("gem");
  expect(r.missing).not.toContain("vote");
});

test("every emoji the bot writes in its messages has a slot", () => {
  // Spot-check the literal emoji used across the bot's message texts.
  for (const ch of ["⚡", "📊", "🚀", "⏱", "🔥", "💎", "⏳", "🗳", "✅", "❌", "⚠️", "🔎", "❓", "👉", "👇", "📜", "👤", "👥", "🏁", "✨", "🛡", "🗑", "🟢", "📈", "⏸", "▶️", "🏄", "⌛", "ℹ️"]) {
    expect(Object.values(render.DEFAULT_EMOJI)).toContain(ch);
  }
});
