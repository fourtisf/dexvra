// "masa channel listing trending announcement tidak ada linknya harusnya kan
// adaaa kaya biasanya": the trending receipt's footer row — "🌐 dexvra.io |
// 🚨 Listing | 🔥 Trending | 📢 Announcement" — went out with no link on it. The
// operator's saved receipt was pasted as plain text (a paste loses every
// [label](url)), and a receipt never went through the relink a channel post
// gets. Only "dexvra.io" was blue, because Telegram detects a bare domain.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

process.env.BOT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "dx-receipt-"));
// a published pack, so the {postLinks} label's 🔔 can be asked whether it animates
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
const idsDir = fs.mkdtempSync(path.join(os.tmpdir(), "dx-receipt-ids-"));
fs.writeFileSync(path.join(idsDir, "ids.local.json"), JSON.stringify(file));
process.env.DEXVRA_EMOJI_DIR = idsDir;
const tpl = require("../src/templates");
const fmt = require("../src/channels/format");
const fulfillment = require("../src/fulfillment");

const L = fmt.channelLinks();
const SAVED =
  "✅ Payment Confirmed\n\n" +
  "⚡ Congratulations! {symbol} is now Trending on Dexvra for the next {hours} hours, announced across our channels!\n\n" +
  "🌐 Dexvra listing: {siteUrl}\n" +
  "{postLinks}\n\n" +
  "🌐 dexvra.io | 🚨 Listing | 🔥 Trending | 📢 Announcement";
const LINKS = [{ kind: "trending", label: "🔔 Dexvra Trending", url: "https://t.me/dexvratrending/5233" }];
const COIN = { symbol: "BELG", siteUrl: "https://dexvra.io/token/bsc/0xEb07E5468B38fBa7f59eD714378D51c0f5077777" };

const linksOf = (p) =>
  (p.entities || []).filter((e) => e.type === "text_link").map((e) => [p.text.slice(e.offset, e.offset + e.length), e.url]);
const row = (p) => {
  const at = p.text.lastIndexOf("\n") + 1;
  return linksOf({ text: p.text, entities: (p.entities || []).filter((e) => e.offset >= at) });
};
const ROW = [["dexvra.io", L.site], ["Listing", L.listing], ["Trending", L.trending], ["Announcement", L.announce]];

test.afterEach(() => tpl.resetTemplate("success_trending"));

test("a receipt pasted as plain text: every label of its footer row links its channel", async () => {
  await tpl.setTemplate("success_trending", SAVED);
  const out = fulfillment._successTrending(COIN, 3, LINKS);
  assert.deepStrictEqual(row(out), ROW);
});

test("an admin-pasted {text, entities} receipt gets the same links, and a link already there is kept", async () => {
  const text = SAVED;
  const at = text.indexOf("Trending |");
  await tpl.setTemplate("success_trending", {
    text,
    entities: [{ type: "text_link", offset: at, length: "Trending".length, url: "https://t.me/mytrending" }],
  });
  const out = fulfillment._successTrending(COIN, 3, LINKS);
  assert.deepStrictEqual(row(out), [["Trending", "https://t.me/mytrending"], ["dexvra.io", L.site], ["Listing", L.listing], ["Announcement", L.announce]]);
});

test("a legacy HTML receipt: the row's labels become <a> links, never inside a tag or an existing link", () => {
  const html = 'Paid ✅\n\n🔔 Dexvra Trending: https://t.me/dexvratrending/5233\n\n🌐 dexvra.io | <b>🚨 Listing</b> | <a href="https://t.me/own">Trending</a> | 📢 Announcement';
  const out = fmt.relinkFooter({ html });
  const last = out.html.split("\n").pop();
  assert.equal(
    last,
    `🌐 <a href="${L.site}">dexvra.io</a> | <b>🚨 <a href="${L.listing}">Listing</a></b> | <a href="https://t.me/own">Trending</a> | 📢 <a href="${L.announce}">Announcement</a>`,
  );
  assert.ok(out.html.startsWith("Paid ✅\n\n🔔 Dexvra Trending: https://t.me/dexvratrending/5233"), "the link lines above are untouched");
});

test("only a ROW is linked: a receipt's own link lines, a lone label and a url are left alone", () => {
  const plain = { text: "🔔 Dexvra Trending: https://t.me/dexvratrending/5233\n🔔 Dexvra Announcement: https://t.me/dexvraio/9", entities: [] };
  assert.deepStrictEqual(linksOf(fmt.relinkFooter(plain)), [], "one label a line, no separator: not a row");
  const prose = { text: "Your Listing is live and Trending for 3h.", entities: [] };
  assert.deepStrictEqual(linksOf(fmt.relinkFooter(prose)), [], "two labels in a sentence, no separator: not a row");
  const one = { text: "Follow us | Trending", entities: [] };
  assert.deepStrictEqual(linksOf(fmt.relinkFooter(one)), [], "one label is not a row");
  const url = { text: "https://dexvra.io/token | Listing | Trending", entities: [] };
  assert.deepStrictEqual(linksOf(fmt.relinkFooter(url)), [["Listing", L.listing], ["Trending", L.trending]], "dexvra.io inside a url is never a label");
  const top = { text: "Listing | Trending\n\nthe end", entities: [] };
  assert.deepStrictEqual(linksOf(fmt.relinkFooter(top)), [], "only the LAST paragraph");
});

test("plural, any-case dexvra.io and Dexvra's own X are labels too; 'X' inside 'X Alerts' is one link", () => {
  const p = fmt.relinkFooter({ text: "Dexvra.io · Listings · Announcements · X Alerts", entities: [] });
  assert.deepStrictEqual(linksOf(p), [["Dexvra.io", L.site], ["Listings", L.listing], ["Announcements", L.announce], ["X Alerts", L.xlisting]]);
  const x = fmt.relinkFooter({ text: "dexvra.io | X", entities: [] });
  assert.deepStrictEqual(linksOf(x), [["dexvra.io", L.site], ["X", L.xlisting]]);
});

test("the shipped receipts and the banner's own markup links render as before", () => {
  const out = fulfillment._successBanner({ slot: "Top Banner", startsAt: 0, endsAt: 3600000 }, [], "", false);
  assert.deepStrictEqual(row(out), ROW, "the banner's markup links are kept, not doubled");
  const t = fulfillment._successTrending(COIN, 3, LINKS);
  assert.equal(linksOf(t).length, 0, "the shipped trending receipt has no footer row and gains no link");
});

test("a channel post's footer row in singular wording is linked by the same rule", async (t) => {
  t.after(() => tpl.resetTemplate("post_listing_xpress"));
  await tpl.setTemplate("post_listing_xpress", "⚡ New listing {name} ({symbol})\n\n🌐 dexvra.io | 🚨 Listing | 🔥 Trending | 📢 Announcement");
  const out = fmt.listingPost({ tier: "XPRESS", chain: "bsc", address: "0x" + "ab".repeat(20), name: "Belg", symbol: "BELG", links: {} });
  assert.deepStrictEqual(row(out), [["Trending", L.trending], ["dexvra.io", L.site], ["Listing", L.listing], ["Announcement", L.announce]]);
});

test("the {postLinks} label's emoji animates like the template's own: Dexvra's bell", async () => {
  await tpl.setTemplate("success_trending", SAVED);
  const out = fulfillment._successTrending(COIN, 3, LINKS);
  const at = out.text.indexOf("🔔 Dexvra Trending");
  assert.ok(at >= 0);
  const bell = (out.entities || []).find((e) => e.type === "custom_emoji" && e.offset === at);
  assert.ok(bell, "the bell carries a custom emoji");
  assert.equal(bell.custom_emoji_id, file.byKey.bell.id);
});
