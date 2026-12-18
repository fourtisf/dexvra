/**
 * GECKOTERMINAL'S OWN CHART, for a token whose candles only GeckoTerminal has.
 *
 * "price mc ada skrg chart candle yg tidak ada" — $FID (BSC), a PancakeSwap
 * Infinity pool. DexScreener does not index that DEX, so GeckoTerminal is the
 * token's ONLY source of candles, and our own read of it is metered: this
 * process gets a handful of requests a minute, shared with the board, the pools
 * and the trades feed, and one 429 silences every chart for two minutes. So the
 * panel read "Chart unavailable right now" over a token whose chart exists.
 *
 * The DexScreener widget is already the fallback for that state ("gpp ada
 * watermark" — see dsEmbed.ts). It cannot help here: for a token DexScreener
 * has no pair for, its widget sits on "Loading pair…" for ever, which is why
 * the route answers `embed: false`. That left an apology as the only thing to
 * show on exactly the tokens with no second source.
 *
 * GeckoTerminal publishes an embed of its own (the "Embed" button on every pool
 * page). It is loaded by the VISITOR's browser, so it costs this server's quota
 * nothing — which is the whole point: the one state it is shown in is the state
 * where our quota is what ran out.
 *
 * ⚠️ THE BAN ON AN EMBED AS THE DEFAULT STANDS (dsEmbed.ts states it). This is
 * reached only where the panel would otherwise apologise, and only where
 * DexScreener's widget cannot be shown. The native chart is still what a reader
 * gets whenever we can read candles, and it takes the panel back by itself the
 * moment a retry lands.
 *
 * MEASURED, not assumed: `…/bsc/pools/<the FID pool id>?embed=1&info=0&swaps=0
 * &grayscale=0&light_chart=0` answers 200 with no X-Frame-Options and no
 * frame-ancestors policy, and the page echoes those five keys back as its own
 * query. `chart_type` and `resolution` are the names its embed dialog offers
 * ("Chart Type", "Default Resolution"); an unknown query key is ignored by the
 * page, so a wrong guess there costs the default resolution and nothing else.
 */
// Relative import — node:test resolves this file too (the dsEmbed.ts note).
import { CHAINS } from "../config/chains.ts";

/** The resolutions our own timeframe row offers; all five are GeckoTerminal's. */
const RESOLUTIONS = new Set(["5m", "15m", "1h", "4h", "1d"]);

/**
 * What a pool id may look like: an EVM pair (0x + 40 hex), a v4-style pool id
 * (0x + 64 hex — the FID pool is one), a base58 Solana pool, a Tron or TON
 * address. Letters, digits, and the three separators those use.
 *
 * It lands in the `src` of an iframe on a public page, so anything else is
 * refused rather than encoded and sent: a value with a slash or a query in it
 * is not a pool id, and framing whatever page it happens to name is worse than
 * the apology this replaces.
 */
const POOL_ID = /^[A-Za-z0-9:_-]{20,90}$/;

/**
 * The embeddable URL for a pool's GeckoTerminal chart, or null.
 *
 * ⚠️ A POOL, never a token address. GeckoTerminal's token page has no embed
 * mode, and a token address in the pool slot is a 404 page framed inside our
 * panel. The caller hands over the pool GeckoTerminal itself named.
 *
 * ⚠️ NULL for a chain GeckoTerminal has no network id for — the registry is
 * the one owner of that, exactly as it is for DexScreener's slug.
 */
export function gtEmbedUrl(chain: string, pool: string | null | undefined, tf?: string): string | null {
  const network = CHAINS[chain]?.geckoNetwork;
  const id = String(pool ?? "").trim();
  if (!network || !POOL_ID.test(id)) return null;
  // `embed=1` drops their nav; `info=0&swaps=0` leaves the chart and nothing
  // else, the same shape as the DexScreener fallback. Dark, in colour.
  const base = `https://www.geckoterminal.com/${network}/pools/${encodeURIComponent(id)}?embed=1&info=0&swaps=0&grayscale=0&light_chart=0`;
  // Open on the timeframe the reader had selected — our own row is hidden
  // while their chart is on screen, so this is the only place it can carry over.
  return tf && RESOLUTIONS.has(tf) ? `${base}&chart_type=price&resolution=${tf}` : base;
}
