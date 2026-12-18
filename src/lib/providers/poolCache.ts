// WHICH POOL DO WE CHART — asked once, remembered for everyone who asks next.
//
// ⚠️ FOUR FILES DECLARED THIS TTL SEPARATELY and all four wrote the SAME cache
// key: providers/index.ts, /api/pool, /api/ohlcv and /api/trades. Four copies
// of one number sharing one key means whichever writes last sets the expiry,
// and changing one of them looks like it works while three others disagree.
// `topPoolAddress` is already the one owner of "which pool"; this is the one
// owner of "how long we remember the answer".
//
// WHY IT MATTERS BEYOND TIDINESS: resolving a pool is a GeckoTerminal request,
// and GT is the only free source of candles for an arbitrary DEX token. Its
// free tier is ~30 requests a minute counted PER IP, shared here with the bot
// suite on the same box — and one 429 arms a process-wide cooldown that blanks
// EVERY chart on the site until it lifts. So every resolution we do not have to
// repeat is a chart that draws.
import { cached, cache } from "../cache.ts";
import { topPool, type TopPool } from "./gtPool.ts";
import { lastGoodOf, rememberGood } from "./lastGood.ts";

/**
 * A token's deepest pool is not a per-minute fact. It changes when liquidity
 * migrates, which is rare — and the caller re-resolves anyway when the pool it
 * was handed comes back with nothing, so a stale one self-corrects rather than
 * sticking. Ten minutes was paying for that stability six times an hour.
 */
export const POOL_TTL_MS = 60 * 60_000;

export const poolKey = (network: string, address: string) => `pool:${network}:${address}`;

/** Remember a pool an upstream already told us about — the board gets one with
 *  every market refresh, so planting it here costs nothing and saves a request
 *  the moment somebody opens that token's page. */
export function rememberPool(network: string, address: string, pool: string): void {
  cache.set(poolKey(network, address), pool, POOL_TTL_MS);
}

/** The pool for this token, resolving it only if nobody has already. */
export function cachedPool(
  network: string,
  address: string,
  resolve: () => Promise<string | null>,
): Promise<string | null> {
  return cached(poolKey(network, address), POOL_TTL_MS, resolve);
}

/** How long one pool lookup's READING stands before it is taken again. The
 *  pool's ADDRESS is good for an hour (POOL_TTL_MS); what the pool says about
 *  the token's price is not. */
export const POOL_READ_TTL_MS = 60_000;

export const poolReadKey = (network: string, address: string) => `poolread:${network}:${address}`;

/**
 * ONE GeckoTerminal pool lookup — the pool AND what it says about the token.
 *
 * ⚠️ THE READING USED TO BE THROWN AWAY. Every token page resolves its pool
 * before it can ask for candles, and the row GT answers with carries the price,
 * the reserve and the day's activity. Keeping only the address is how a token
 * that only GeckoTerminal carries rendered `PRICE $0 · MCAP $0 · LIQUIDITY $0`
 * beside a chart of its own live candles: the page had asked the one source
 * that knew.
 *
 * The reading goes two places. Into the last-good memory the board fills from,
 * so one visit prices the row for EVERY surface on the next cycle; and back to
 * the caller, which is how /api/market answers the token page directly.
 *
 * Deduped by `cached()`: the chart, the trades feed and the stat panel opening
 * together still cost one upstream request.
 */
export function poolReading(chain: string, network: string, address: string): Promise<TopPool | null> {
  return cached(poolReadKey(network, address), POOL_READ_TTL_MS, async () => {
    const top = await topPool(network, address);
    if (top?.market) rememberGood(chain, address, top.market);
    // The address is good for far longer than the reading — plant it where
    // /api/ohlcv and /api/trades look, so this lookup is the last one they pay.
    if (top?.address) rememberPool(network, address, top.address);
    return top;
  });
}

/**
 * The pool for one of OUR chains' tokens — the ONE resolver /api/pool,
 * /api/ohlcv and /api/trades call. They only want the address; it is resolved
 * through `poolReading`, so whatever the lookup also learned is kept.
 */
export function resolvePoolFor(chain: string, network: string, address: string): Promise<string | null> {
  return cachedPool(network, address, async () => (await poolReading(chain, network, address))?.address ?? null);
}

/**
 * The pool we ALREADY know for this token — WITHOUT asking anybody.
 *
 * For the one moment nothing may be asked: the chart could not be read because
 * our GeckoTerminal budget ran out or its cooldown is armed, and the panel
 * wants to show GeckoTerminal's own embed instead of an apology (lib/gtEmbed).
 * That embed needs a pool id, and resolving one is a GeckoTerminal request —
 * the very thing that just failed. So this reads what is already in hand:
 *
 *   1. the pool cache, EXPIRED OR NOT. A pool id is good for far longer than
 *      its TTL says (the TTL only bounds how long we go without re-checking
 *      which pool is deepest), and an hour-old id still names this token's
 *      market.
 *   2. the last reading the board or a token page took, which carries the pool
 *      it was read from — and which survives a restart (gtOnlyFile).
 *
 * Null when neither knows: then there is honestly nothing to embed.
 */
export function knownPool(chain: string, network: string, address: string): string | null {
  const held = cache.getStale<string | null>(poolKey(network, address));
  if (held) return held;
  return lastGoodOf(chain, address)?.m.poolAddress ?? null;
}

/** Forget it, because the pool we handed out answered with nothing. Without
 *  this a pool that dies mid-TTL keeps being handed back for the whole hour —
 *  the cost a longer TTL would otherwise buy. */
export function forgetPool(network: string, address: string): void {
  cache.set(poolKey(network, address), undefined as unknown as string, 0);
}
