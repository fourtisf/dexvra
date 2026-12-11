// "dan liat ada 1 emoji tidak memakai emoji dexvra fixkan" — the buy-bot setup
// receipt went out with every icon Dexvra's but the 📃 in front of the token's
// name. That row is built in CODE and handed to the template as a {var}, and a
// var was never promoted. templates.render's FINAL PASS now promotes every emoji
// left in the rendered message, so no var can carry one past it — these tests
// drive the shapes a sweep of bot/src found: the /buybot ON/OFF state, the
// review card's "🚀 Still bonding" line, the receipt's 🔔 Dexvra (X) line and ⏳
// queue note, and the pay card's appended 🔗 Network line (appended AFTER the
// render, so it carries its own entity).
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

process.env.BOT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "dx-codevar-"));
const REPO = path.join(__dirname, "..", "..");
const MANIFEST = JSON.parse(fs.readFileSync(path.join(REPO, "public", "brand", "emoji", "manifest.json"), "utf8"));
const { ALIASES, TRADE_BOT, MAIN_BOT } = require(path.join(REPO, "scripts", "emoji", "emoji.js"));
const { buildIds, tradeChainsFrom } = require("../scripts/emoji-ids");
const stickers = {};
for (const e of MANIFEST.emoji) (stickers[e.set] = stickers[e.set] || []).push({ emoji: e.emoji, custom_emoji_id: String(5000000000000000000n + BigInt(e.n)) });
const { file } = buildIds({
  manifest: MANIFEST, stickers, setNames: ["dexvra", "dexvratrade"], aliases: ALIASES, tradeBot: TRADE_BOT,
  tradeChains: tradeChainsFrom(fs.readFileSync(path.join(REPO, "tradebot", "chains.js"), "utf8")), mainBot: MAIN_BOT,
});
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dx-codevar-ids-"));
fs.writeFileSync(path.join(dir, "ids.local.json"), JSON.stringify(file));
process.env.DEXVRA_EMOJI_DIR = dir;

const { payloadArgs } = require("../src/helpers/message");
const idOfChar = (ch) => file.byChar[ch.replace(/️/g, "")];
/** Is the first `ch` in a sent text covered by a custom_emoji entity with Dexvra's id? */
function premiumAt(text, entities, ch, id = idOfChar(ch)) {
  const at = text.indexOf(ch);
  assert.ok(at >= 0, `no ${ch} in: ${text}`);
  return (entities || []).some((e) => e.type === "custom_emoji" && e.offset === at && e.custom_emoji_id === id);
}

test("the buy-bot setup receipt's 📃 row is Dexvra's emoji, the token's name untouched", async (t) => {
  const SOL_PAIR = "HdngvFTYVLFETcmv5ND3G3upH4yNR5r6NLyFUJtYD5mo";
  const SOL_TOKEN = "7jHGjfwer6d7eMjvPuHJdxpRxsQk7TDZ7BxVyHEFpump";
  const realFetch = global.fetch;
  global.fetch = async (url) => {
    const u = String(url);
    const body = u.includes("/latest/dex/pairs/solana/")
      ? { pairs: [{ chainId: "solana", dexId: "pumpswap", pairAddress: SOL_PAIR, baseToken: { address: SOL_TOKEN, name: "TwoStrangers", symbol: "TWO" }, quoteToken: { address: "So11111111111111111111111111111111111111112", symbol: "SOL" }, priceUsd: "0.0025", liquidity: { usd: 127000 } }] }
      : { pairs: null };
    return new Response(JSON.stringify(body), { status: 200 });
  };
  t.after(() => { global.fetch = realFetch; });
  const { Telegraf, Telegram } = require("telegraf");
  const sent = [];
  const orig = Telegram.prototype.callApi;
  Telegram.prototype.callApi = async function (m, p) {
    sent.push([m, p]);
    if (m === "getChatMember") return { status: "creator", user: { id: 42 } };
    return { message_id: sent.length, chat: { id: p && p.chat_id } };
  };
  t.after(() => { Telegram.prototype.callApi = orig; });
  const setup = require("../src/group/setup");
  const bot = new Telegraf("1:x");
  bot.botInfo = { id: 1, is_bot: true, first_name: "b", username: "dexvrabot" };
  bot.command("settoken", setup.settoken);
  const text = "/settoken https://dexscreener.com/solana/hdngvftyvlfetcmv5nd3g3uph4ynr5r6nlyfujtyd5mo";
  await bot.handleUpdate({ update_id: 1, message: { message_id: 5, date: 0, chat: { id: -1009, type: "supergroup", title: "g" }, from: { id: 42, is_bot: false, first_name: "a" }, text, entities: [{ type: "bot_command", offset: 0, length: 9 }] } });
  const ok = sent.find(([m, p]) => m === "sendMessage" && /Live on Solana/.test(p.text));
  assert.ok(ok, sent.map(([, p]) => p && p.text).join("\n"));
  const [, p] = ok;
  assert.ok(premiumAt(p.text, p.entities, "📃"), "the 📃 in front of the token's name is Dexvra's");
  assert.ok(p.text.includes("TwoStrangers"), "the name is the token's own");
  // and /buybot's status card: the ON dot is Dexvra's status dot, never the BUY badge
  bot.command("buybot", setup.buybot);
  sent.length = 0;
  await bot.handleUpdate({ update_id: 2, message: { message_id: 6, date: 0, chat: { id: -1009, type: "supergroup", title: "g" }, from: { id: 42, is_bot: false, first_name: "a" }, text: "/buybot", entities: [{ type: "bot_command", offset: 0, length: 7 }] } });
  const st = sent.find(([m, q]) => m === "sendMessage" && q.text.includes("ON"));
  assert.ok(st, sent.map(([, q]) => q && q.text).join("\n"));
  assert.ok(premiumAt(st[1].text, st[1].entities, "🟢", file.byKey["dot-on"].id), "the 🟢 ON is Dexvra's status dot");
});

test("the bonding line, the X line and the queue note carry Dexvra's emoji", () => {
  // the vars, as the code builds them
  // the code writes a plain 🚀 into the var; templates.render's final pass makes it Dexvra's
  const bonding = require("../src/handlers/listing")._test.bondingLine({ bonding: { launchpad: "pump.fun", progressPct: 40 } });
  assert.ok(bonding.includes("🚀 **Still bonding**"), bonding);
  const card = payloadArgs(require("../src/templates").render("review_card", { bonding, symbol: "$TWO", name: "TwoStrangers" }), false);
  assert.ok(premiumAt(card.text, card.extra.entities, "🚀"), "the review card's bonding 🚀");
  const fulfillment = require("../src/fulfillment");
  const banner = fulfillment._successBanner({ slot: "A", startsAt: Date.now() + 3600e3, endsAt: Date.now() + 7200e3 }, [], "https://x.com/i/status/1", true);
  const b = payloadArgs(banner, false);
  assert.ok(premiumAt(b.text, b.extra.entities, "🔔"), "the 🔔 Dexvra (X) line");
  assert.ok(premiumAt(b.text, b.extra.entities, "⏳"), "the ⏳ queue note");
});

test("the pay card's appended 🔗 Network line is Dexvra's emoji in all three shapes", () => {
  const { ensureNetwork } = require("../src/handlers/pay");
  const id = idOfChar("🔗");
  const md = ensureNetwork({ text: "Pay 1 SOL", entities: [] }, "Solana");
  assert.ok(premiumAt(md.text, md.entities, "🔗", id), JSON.stringify(md));
  const bold = md.entities.find((e) => e.type === "bold");
  assert.equal(md.text.slice(bold.offset, bold.offset + bold.length), "Network: Solana", "the bold still lands on the words");
  const html = ensureNetwork({ html: "Pay 1 SOL" }, "Solana");
  assert.ok(html.html.includes(`<tg-emoji emoji-id="${id}">🔗</tg-emoji> <b>Network: Solana</b>`), html.html);
});
