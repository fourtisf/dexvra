const render = require("../src/bot/render");
const { mapPack } = require("../src/bot/premiumEmoji");

// A pack uploaded in manifest order: the chain logos and the digits come first for their character.
const pack = mapPack([
  { emoji: "1️⃣", custom_emoji_id: "901" },
  { emoji: "2️⃣", custom_emoji_id: "902" },
  { emoji: "🔟", custom_emoji_id: "910" },
  { emoji: "🟣", custom_emoji_id: "974" },
  { emoji: "🪶", custom_emoji_id: "978" },
  { emoji: "🔵", custom_emoji_id: "977" },
  { emoji: "🔵", custom_emoji_id: "983" }, // arbitrum, same character: base keeps the first
]);
const cfg = { packIds: pack.packIds };
const P = (id, ch) => `<tg-emoji emoji-id="${id}">${ch}</tg-emoji>`;

test("$SYM links to the token's page on dexvra.io, not DexScreener", () => {
  const t = { symbol: "PTY", chain: "solana", tokenAddress: "PtyMint111", pairUrl: "https://dexscreener.com/solana/abc" };
  expect(render.tokenPageUrl(t)).toBe("https://dexvra.io/token/solana/PtyMint111");
  expect(render.symbolLink(t)).toBe('<a href="https://dexvra.io/token/solana/PtyMint111">$PTY</a>');
  // leaderboard rows carry `address`
  expect(render.tokenPageUrl({ chain: "robinhood", address: "0xabc" })).toBe("https://dexvra.io/token/robinhood/0xabc");
  // nothing to build a page from: DexScreener, then plain
  expect(render.symbolLink({ symbol: "X", pairUrl: "https://dexscreener.com/x" })).toBe('<a href="https://dexscreener.com/x">$X</a>');
});

test("the chain is the Dexvra pack's premium chain logo", () => {
  expect(render.chainLabel(cfg, "solana")).toBe(P(974, "🟣"));
  expect(render.chainLabel(cfg, "robinhood")).toBe(P(978, "🪶"));
  expect(render.chainLabel(cfg, "base")).toBe(P(977, "🔵"));
  expect(render.chainLabel(cfg, "sol")).toBe(P(974, "🟣"));
  // not in the pack (or no pack stored): the old [chain] tag
  expect(render.chainLabel(cfg, "bsc")).toBe("<code>[bsc]</code>");
  expect(render.chainLabel({}, "solana")).toBe("<code>[solana]</code>");
  // an operator's own chain emoji still wins
  expect(render.chainLabel({ ...cfg, chainEmojis: { solana: { char: "◎", id: "55" } } }, "solana")).toBe(P(55, "◎"));
});

test("vote counts use the pack's premium digits; a 0 (the pack has none) stays a number", () => {
  expect(render.countEmoji(cfg, 1)).toBe(P(901, "1️⃣"));
  expect(render.countEmoji(cfg, 12)).toBe(P(901, "1️⃣") + P(902, "2️⃣"));
  expect(render.countEmoji(cfg, 10)).toBe(P(910, "🔟"));
  expect(render.countEmoji(cfg, 0)).toBe("0");
  expect(render.countEmoji(cfg, 105)).toBe("105");
  expect(render.countEmoji(cfg, 13)).toBe("13"); // 3️⃣ not in this pack: plain, never half premium
  expect(render.countEmoji({}, 1)).toBe("1");
});

test("the Top 3 row: medal, linked $SYM, chain logo, premium count", () => {
  const html = render.top3Block(cfg, [{ symbol: "PTY", chain: "solana", address: "PtyMint111", totalVotes: 1 }]);
  expect(html).toContain('<a href="https://dexvra.io/token/solana/PtyMint111">$PTY</a> ' + P(974, "🟣") + " — " + P(901, "1️⃣"));
});

test("the /dexvote launcher's Top 3 uses the premium count too, with no ⚡ after it", () => {
  const html = render.launcherText({ cfg, top: [{ symbol: "PTY", chain: "solana", address: "PtyMint111", totalVotes: 1 }] });
  expect(html).toContain(P(974, "🟣") + " — " + P(901, "1️⃣"));
  expect(html).not.toMatch(/1️⃣<\/tg-emoji> \S/);
});
