const { addressFamily, tokenKey, findAddress } = require("../src/lib/chain");
const render = require("../src/bot/render");

test("address families", () => {
  expect(addressFamily("0x" + "a".repeat(40))).toBe("evm");
  expect(addressFamily("So11111111111111111111111111111111111111112")).toBe("solana");
  expect(addressFamily("TCFLL5dx5ZJdKnWuesXxi1VPwjLVmWZZy9")).toBe("tron");
  expect(addressFamily("hello")).toBeNull();
});

test("EVM keys are lower-cased, base58 keys are NOT", () => {
  expect(tokenKey("bsc", "0xABCDEF" + "0".repeat(34))).toBe("bsc:0xabcdef" + "0".repeat(34));
  expect(tokenKey("solana", "AbCdEf1111111111111111111111111111")).toBe("solana:AbCdEf1111111111111111111111111111");
});

test("findAddress pulls the CA out of a sentence", () => {
  expect(findAddress("CA: 0x" + "b".repeat(40) + " lfg")).toBe("0x" + "b".repeat(40));
  expect(findAddress("gm everyone")).toBeNull();
});

test("captions follow FourVote's format and escape attacker-controlled fields", () => {
  const token = { _id: "a".repeat(24), symbol: "<b>X", name: "<script>", chain: "bsc", pairUrl: "javascript:alert(1)" };
  const st = { totalVotes: 1234, rank: 7, toTop: 56, topN: 10 };
  const cfg = { brandName: "DexVote", cooldownSeconds: 60, brandHandle: "@dexvote" };
  const top = [{ symbol: "AAA", chain: "solana", totalVotes: 5210, pairUrl: "https://dexscreener.com/solana/a" }];
  const vote = render.voteCaption({ token, standing: st, cfg, top });
  expect(vote).not.toMatch(/<script>|<b>X|javascript:/);
  expect(vote).toContain("$&lt;b&gt;X has received a new Dexvote!");
  expect(vote).toContain("🚀 <u><b>Total Dexvotes:</b></u> 1,234 💎");
  expect(vote).toContain("📊 <u><b>DexRank:</b></u> #7");
  expect(vote).toContain("<i>(56 more votes to break into DexRank!)</i>");
  expect(vote).toContain("⏱ <i>Each user gets to dexvote every 60 seconds</i>");
  expect(vote).toContain("<blockquote>📊 <b>Top 3 on DexRank</b>");
  expect(vote).toContain('🥇 <a href="https://dexscreener.com/solana/a">$AAA</a> <code>[solana]</code> — 5,210');
  expect(vote).not.toMatch(/5,210 ⚡/); // no ⚡ after the count
  expect(vote).not.toContain("@dexvote"); // the brand footer is for activation/reminder only
  expect(render.activationCaption({ token, standing: st, cfg, top })).toMatch(/DexVote is now ACTIVATED for[\s\S]*<i>@dexvote<\/i>$/);
  expect(render.reminderCaption({ token, standing: st, cfg, top })).toContain("is waiting for your dexvote!");
  const kb = render.voteKeyboard(token).inline_keyboard;
  expect(kb[0][0]).toEqual({ text: "⚡ Dexvote It!", callback_data: `dv_vote_${"a".repeat(24)}` });
  expect(kb[1][0]).toEqual({ text: "⚡ Buy Votes", callback_data: `dv_buy_${"a".repeat(24)}` });
  expect(kb[2].map((b) => b.text)).toEqual(["📊 DexRank", "⚡ DexVote"]);
  const dm = render.voteSuccessKeyboard(token, "https://t.me/grp").inline_keyboard;
  expect(dm.map((r) => r[0].text)).toEqual(["↗ Return to Group", "⚡ Dexvote Again", "📊 DexRank"]);
});

test("DexRank list and countdown", () => {
  const rows = [
    { symbol: "A", chain: "solana", totalVotes: 30 },
    { symbol: "B", chain: "bsc", totalVotes: 20 },
    { symbol: "C", chain: "base", totalVotes: 10 },
    { symbol: "D", chain: "base", totalVotes: 1 },
  ];
  const t = render.leaderboardText({ rows, cfg: {}, endsAt: new Date(Date.now() + 3 * 3600e3 + 60e3) });
  expect(t.split("\n")[0]).toBe("📊 <b>DexRank — Top</b> 4"); // the tokens on the board, not a fixed 50
  expect(t).toContain("#4 $D <code>[base]</code> — 1\n");
  expect(t).toMatch(/⏳ Resets in 3h [01]m$/);
});

// "1 sampai 13 juga harus pake emoji premium bukan angka": the pack has number
// badges 1–20; 11–20 were uploaded under the same 🔢 character, in order.
const { numberIdsOf } = require("../src/bot/premiumEmoji");
const PACK = [
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => ({ emoji: `${d}\uFE0F\u20E3`, custom_emoji_id: `90${d}` })),
  { emoji: "🔟", custom_emoji_id: "910" },
  ...Array.from({ length: 10 }, (_, i) => ({ emoji: "🔢", custom_emoji_id: `9${11 + i}` })),
  { emoji: "💎", custom_emoji_id: "999" },
  { emoji: "🔢", custom_emoji_id: "777" }, // a later 🔢 is not a number badge
];
const id = (html) => (html.match(/emoji-id="(\d+)"/g) || []).map((m) => m.slice(10, -1));

test("number badges 1–20 are read from the pack in order", () => {
  const ids = numberIdsOf(PACK);
  expect(ids["1"]).toBe("901");
  expect(ids["10"]).toBe("910");
  expect(ids["11"]).toBe("911");
  expect(ids["13"]).toBe("913");
  expect(ids["20"]).toBe("920");
  expect(Object.keys(ids)).toHaveLength(20);
});

test("counts and ranks are premium badges: 1–20 one badge, above digit by digit", () => {
  const cfg = { numberIds: numberIdsOf(PACK) };
  expect(id(render.countEmoji(cfg, 7))).toEqual(["907"]);
  expect(id(render.countEmoji(cfg, 13))).toEqual(["913"]);
  expect(id(render.countEmoji(cfg, 20))).toEqual(["920"]);
  expect(id(render.countEmoji(cfg, 25))).toEqual(["902", "905"]);
  expect(render.countEmoji(cfg, 30)).toBe("30"); // no 0 in the pack
  expect(id(render.rankLabel(cfg, 2))).toEqual(["902"]);
  expect(render.rankLabel(cfg, 0)).toBe("#—");
  // The vote caption: "Total Dexvotes: 7" and "DexRank: #1" carry no plain number any more.
  const caption = render.voteCaption({
    token: { symbol: "HODL", chain: "solana", tokenAddress: "So11111111111111111111111111111111111111112" },
    standing: { totalVotes: 7, rank: 1, toTop: 0 },
    cfg: { ...cfg, cooldownSeconds: 60 },
    top: [],
  });
  expect(caption).toMatch(/Total Dexvotes:<\/b><\/u> <tg-emoji emoji-id="907">/);
  expect(caption).toMatch(/DexRank:<\/b><\/u> <tg-emoji emoji-id="901">/);
});

test("11–20 are the 1st…10th 🔢 of the set even when something sits between them (same rule as the main bot)", () => {
  const mixed = [PACK[9], PACK[10], { emoji: "💎", custom_emoji_id: "998" }, ...PACK.slice(11, 20)];
  const ids = numberIdsOf(mixed);
  expect(ids["11"]).toBe("911");
  expect(ids["12"]).toBe("912");
  expect(ids["20"]).toBe("920");
});

test("the board title counts the tokens on it, in the premium badge (13 tokens → Top 1️⃣3️⃣ badge), max 50", () => {
  const cfg = { numberIds: numberIdsOf(PACK) };
  const rows = Array.from({ length: 13 }, (_, i) => ({ symbol: `T${i}`, chain: "solana", totalVotes: 0 }));
  expect(render.leaderboardText({ rows, cfg }).split("\n")[0]).toBe('📊 <b>DexRank — Top</b> <tg-emoji emoji-id="913">🔢</tg-emoji>');
  const many = Array.from({ length: 80 }, (_, i) => ({ symbol: `T${i}`, chain: "solana", totalVotes: 0 }));
  expect(render.leaderboardText({ rows: many, cfg }).split("\n")[0]).toMatch(/Top<\/b> 50$/); // 50: has a 0, plain
  expect(render.leaderboardText({ rows: [], cfg }).split("\n")[0]).toBe("📊 <b>DexRank</b>");
});
