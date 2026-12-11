// How often the trades feed may cost an upstream request — ONE owner, read by
// the route and by the panel.
//
// ⚠️ THEY USED TO DISAGREE, AND THE DISAGREEMENT WAS THE BUG. The route cached
// for 8s while the panel polled every 12s, so the entry expired ~4s before
// every single poll arrived: a lone viewer produced a guaranteed upstream miss
// on every tick, and the cache coalesced concurrent viewers and nothing else.
// On a box whose GeckoTerminal quota is counted per IP and shared with the bot
// suite, that was ~5 requests a minute per open token page.
//
// The chart already keeps its two numbers together (lib/ohlcv `pollMsFor`);
// this is the same rule for the tape.

/** How long one pool's trades stay fresh in the route's cache. */
export const TRADES_TTL_MS = 25_000;

/** What the panel polls at. Strictly ABOVE the TTL: polling inside it only ever
 *  re-reads the same bytes, and polling exactly at it races the expiry. */
export const TRADES_POLL_MS = TRADES_TTL_MS + 5_000;

/**
 * ⚠️ A POOL NOBODY IS TRADING IS NOT WORTH A SLOT TWICE A MINUTE.
 *
 * "price mc ada skrg chart candle yg tidak ada" — $FID, one trade in 24 hours.
 * Its trade list was re-read every 25 seconds for as long as its page stayed
 * open, and every one of those reads came out of the same handful of
 * GeckoTerminal slots its chart was waiting for. The list had not changed in
 * hours; the chart never drew.
 *
 * So the TTL follows the pool: when the newest trade is older than
 * `TRADES_QUIET_AFTER_S` — or the pool has none in GeckoTerminal's window at
 * all — the answer stands for `TRADES_QUIET_TTL_MS`. The panel keeps polling
 * at its own pace; it is simply served the copy in hand. A busy pool is
 * untouched.
 *
 * The cost is stated, because it is one: the first trade after a quiet spell
 * can reach the list up to three minutes late. On a pool that last traded a
 * quarter of an hour ago that is a fair price for a chart that draws.
 */
export const TRADES_QUIET_AFTER_S = 15 * 60;
export const TRADES_QUIET_TTL_MS = 3 * 60_000;

/** How long this trade list stays fresh. `ts` is in SECONDS (the route's own
 *  unit). A stamp in the future is clock skew, not a quiet pool — it reads as
 *  recent, which only ever costs the ordinary TTL. */
export function tradesTtlFor(trades: ReadonlyArray<{ ts: number }>, nowMs: number = Date.now()): number {
  let newest = 0;
  for (const t of trades) {
    const ts = Number(t?.ts);
    if (Number.isFinite(ts) && ts > newest) newest = ts;
  }
  if (!newest) return TRADES_QUIET_TTL_MS;
  return nowMs / 1000 - newest > TRADES_QUIET_AFTER_S ? TRADES_QUIET_TTL_MS : TRADES_TTL_MS;
}
