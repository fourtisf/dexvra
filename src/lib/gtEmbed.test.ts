// GeckoTerminal's own chart, for a token whose candles only GeckoTerminal has.
// "price mc ada skrg chart candle yg tidak ada" — $FID on BSC.
import test from "node:test";
import assert from "node:assert/strict";
import { gtEmbedUrl } from "./gtEmbed.ts";
import { CHAINS } from "../config/chains.ts";

// The pool GeckoTerminal names for $FID: a PancakeSwap Infinity pool id, 32
// bytes rather than a contract address.
const FID_POOL = "0x8bfd410a022ab4f758e217f55b33899b7d06fba2d76c6232e55bcd80bf733263";

test("the reported token: a 32-byte pool id gets GeckoTerminal's embed", () => {
  const url = String(gtEmbedUrl("bsc", FID_POOL));
  assert.ok(url.startsWith(`https://www.geckoterminal.com/bsc/pools/${FID_POOL}?`), url);
  // The five keys the page was measured to accept: a chart and nothing else.
  for (const kv of ["embed=1", "info=0", "swaps=0", "grayscale=0", "light_chart=0"]) {
    assert.ok(url.includes(kv), `${kv} is missing from ${url}`);
  }
});

test("an ordinary pair address and a base58 Solana pool are pool ids too", () => {
  assert.ok(gtEmbedUrl("ethereum", "0x88e6a0c2ddd26feeb64f039a2c41296fcb3f5640"));
  assert.ok(gtEmbedUrl("solana", "58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2"));
});

test("⚠️ NULL without a pool — never a URL for the token, the chain or nothing", () => {
  // GeckoTerminal's token page has no embed mode, so a missing pool must not
  // become some other page framed inside our panel.
  assert.equal(gtEmbedUrl("bsc", null), null);
  assert.equal(gtEmbedUrl("bsc", undefined), null);
  assert.equal(gtEmbedUrl("bsc", ""), null);
  assert.equal(gtEmbedUrl("bsc", "   "), null);
});

test("⚠️ NULL for a chain GeckoTerminal has no network id for", () => {
  assert.equal(gtEmbedUrl("no-such-chain", FID_POOL), null);
  const uncovered = Object.keys(CHAINS).find((c) => !CHAINS[c].geckoNetwork);
  if (uncovered) assert.equal(gtEmbedUrl(uncovered, FID_POOL), null, `${uncovered} has no GT network`);
});

test("the GT network id is used, not our own chain key", () => {
  for (const [key, c] of Object.entries(CHAINS)) {
    if (!c.geckoNetwork) continue;
    assert.ok(
      String(gtEmbedUrl(key, FID_POOL)).startsWith(`https://www.geckoterminal.com/${c.geckoNetwork}/pools/`),
      `${key} must embed as ${c.geckoNetwork}`,
    );
  }
});

test("⚠️ a value that is not a pool id is REFUSED, not encoded and framed", () => {
  // This lands in an iframe `src` on a public page.
  for (const bad of [
    "0xabc/../../evil",
    `${FID_POOL}?embed=0`,
    `${FID_POOL}#x`,
    "https://evil.example/pool",
    "a b",
    "0xabc", // too short to be any pool id
    "x".repeat(91),
  ]) {
    assert.equal(gtEmbedUrl("bsc", bad), null, `${bad} was accepted`);
  }
});

test("the reader's timeframe carries over, and only a resolution GT offers", () => {
  assert.match(String(gtEmbedUrl("bsc", FID_POOL, "15m")), /&chart_type=price&resolution=15m$/);
  assert.match(String(gtEmbedUrl("bsc", FID_POOL, "1d")), /&resolution=1d$/);
  // Anything else falls back to their default rather than sending a made-up one.
  assert.ok(!/resolution=/.test(String(gtEmbedUrl("bsc", FID_POOL, "7m"))));
  assert.ok(!/resolution=/.test(String(gtEmbedUrl("bsc", FID_POOL))));
});
