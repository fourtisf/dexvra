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

test("card escapes attacker-controlled token fields and never links a non-https url", () => {
  const token = { _id: "a".repeat(24), symbol: "<b>X", name: "<script>", chain: "bsc", pairUrl: "javascript:alert(1)", logoUrl: "http://x/y.png" };
  const text = render.cardText({
    token,
    standing: { totalVotes: 5, periodVotes: 3, rank: 2, toTop: 0, topN: 10 },
    cfg: { brandName: "DexVote", cooldownSeconds: 60, roundNumber: 1 },
    endsAt: null,
    top: [],
    field: "periodVotes",
  });
  expect(text).not.toMatch(/<script>|<b>X|javascript:/);
  expect(text).toContain("&lt;b&gt;X");
  expect(render.cardPreview(token)).toEqual({ is_disabled: true });
  expect(render.cardKeyboard(token).inline_keyboard[1]).toHaveLength(1); // no Chart button for a bad url
  expect(render.cardKeyboard(token).inline_keyboard[0][0].callback_data).toBe(`v:${"a".repeat(24)}`);
});
