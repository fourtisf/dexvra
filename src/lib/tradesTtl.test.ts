// How long one pool's trade list stays fresh — it follows the POOL.
//
// "price mc ada skrg chart candle yg tidak ada": $FID, one trade in 24 hours,
// had its trade list re-read every 25 seconds while its page was open, out of
// the same handful of GeckoTerminal slots its chart was waiting for.
import test from "node:test";
import assert from "node:assert/strict";
import { TRADES_POLL_MS, TRADES_QUIET_AFTER_S, TRADES_QUIET_TTL_MS, TRADES_TTL_MS, tradesTtlFor } from "./trades.ts";

const NOW = 1_800_000_000_000; // ms
const ago = (s: number) => ({ ts: Math.floor(NOW / 1000) - s });

test("a pool that is trading keeps the ordinary TTL", () => {
  assert.equal(tradesTtlFor([ago(5), ago(40), ago(3600)], NOW), TRADES_TTL_MS);
  // Right up to the line: the newest trade decides, not the oldest or the count.
  assert.equal(tradesTtlFor([ago(TRADES_QUIET_AFTER_S - 1)], NOW), TRADES_TTL_MS);
  assert.equal(tradesTtlFor([ago(86_000), ago(30)], NOW), TRADES_TTL_MS, "the NEWEST trade decides, wherever it sits in the list");
});

test("⚠️ the reported pool: its newest trade is hours old, so it is not re-read twice a minute", () => {
  assert.equal(tradesTtlFor([ago(6 * 3600)], NOW), TRADES_QUIET_TTL_MS);
  assert.equal(tradesTtlFor([ago(TRADES_QUIET_AFTER_S + 1)], NOW), TRADES_QUIET_TTL_MS);
  assert.ok(TRADES_QUIET_TTL_MS >= 4 * TRADES_TTL_MS, "a quiet pool must cost several times fewer requests, or this buys nothing");
});

test("a pool with NO trades in the window is the quietest of all", () => {
  assert.equal(tradesTtlFor([], NOW), TRADES_QUIET_TTL_MS);
});

test("⚠️ a stamp in the FUTURE is clock skew, not a quiet pool", () => {
  // Reading it as quiet would park a busy pool's list for three minutes
  // because two clocks disagree by a second.
  assert.equal(tradesTtlFor([ago(-30)], NOW), TRADES_TTL_MS);
  // …however far ahead it is. An hour in the future is still not "an hour
  // since the last trade", which is what measuring the distance would call it.
  assert.equal(tradesTtlFor([ago(-3600)], NOW), TRADES_TTL_MS);
});

test("an unreadable stamp never counts as a trade", () => {
  const junk = [{ ts: Number.NaN }, { ts: 0 }, {} as { ts: number }];
  assert.equal(tradesTtlFor(junk, NOW), TRADES_QUIET_TTL_MS);
  assert.equal(tradesTtlFor([...junk, ago(10)], NOW), TRADES_TTL_MS);
});

test("the quiet TTL stays well inside what a reader would call live", () => {
  // The cost is real — the first trade after a quiet spell arrives late — so
  // it is bounded here rather than left to drift upward one tweak at a time.
  assert.ok(TRADES_QUIET_TTL_MS <= 5 * 60_000);
  assert.ok(TRADES_POLL_MS < TRADES_QUIET_TTL_MS, "the panel still polls inside it; it is just served the copy in hand");
});
