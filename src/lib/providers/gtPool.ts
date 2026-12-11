// "Which pool do we chart?" — asked by /api/pool and /api/ohlcv, answered
// HERE, once.
//
// GeckoTerminal keys candles, trades and chart embeds by POOL address, never by
// token address, so every one of those routes needs this lookup. It used to
// live inline in /api/pool; the second caller is exactly the moment this repo's
// standing rule applies — two copies of "where does this token trade" drift,
// and the drift is invisible because both answers are plausible pool addresses.
import { CHAINS } from "../../config/chains.ts";
import { gtGet } from "./gt.ts";
import { gtSideOf } from "./gtSide.ts";
import { marketFromPool, type GtPool, type LiveMarket } from "./geckoterminal.ts";

type GtPoolRow = Partial<GtPool>;

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

// A pool id looks like "<network>_<poolAddress>"; `attributes.address` is the
// same value when GT sends it, and the id is the fallback when it does not.
const addrOf = (p: GtPoolRow): string | null =>
  p.attributes?.address ?? (p.id ? p.id.split("_").slice(1).join("_") || null : null);

/** The pool a token should be charted on — and what that pool says about it. */
export interface TopPool {
  address: string;
  /**
   * The pool's own reading of the token: price, cap, depth, period stats.
   *
   * ⚠️ THIS RESPONSE WAS ALREADY PAID FOR. Every token page resolves its pool
   * before it can ask for candles, and the row GeckoTerminal answers with
   * carries the price, the reserve and the day's activity — all of which used
   * to be thrown away for the sake of one address. That is how a token only
   * GeckoTerminal carries printed `PRICE $0 · LIQUIDITY $0` beside a chart of
   * its own live candles: the page had asked the one source that knew, and
   * kept nothing but the pool id. Null when the pool is not positively the
   * token's OWN (see `marketFromPool`).
   */
  market: LiveMarket | null;
}

/**
 * The pool a token should be charted on: its DEEPEST.
 *
 * Not "the first one GeckoTerminal returned". A token with several pools seen
 * through a thin one reads as a different asset — a four-figure candle range on
 * a $20k pool, then a flat week — which is the same reason `deepestPool` exists
 * in the market providers and in the bot. Liquidity is the honest tie-break;
 * array order is whatever the upstream happened to do that minute.
 *
 * THROWS on anything that is not an answer (transport failure, 429, 5xx) so the
 * caller's cache stores only facts about the token. A token GT does not index
 * is an answer, and it is `null`.
 */
export async function topPool(network: string, address: string): Promise<TopPool | null> {
  // Through the shared client: it owns the base, the API key and the 429
  // cooldown that every GT caller in this app honours.
  const res = await gtGet<{ data?: GtPoolRow[] }>(`/networks/${network}/tokens/${encodeURIComponent(address)}/pools`, { page: 1 });
  // 404 = GT has no such token on this network. That is a real answer and must
  // not be retried or thrown; every other outcome means it never looked.
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(res.reason ?? "GeckoTerminal failed");
  const all = (res.body?.data ?? []).filter((p) => addrOf(p));
  if (all.length === 0) return null;
  // The token's OWN pool first — never a stranger's pool with this token as its
  // QUOTE while one of its own exists (src/lib/providers/gtSide.ts). With none
  // of its own, the deepest is still a market FOR it, and the candles are asked
  // for this token by address, so the chart reads the right side.
  const own = all.filter((p) => gtSideOf(p, address) !== "quote");
  const rows = own.length ? own : all;
  const deepest = rows.reduce((best, p) =>
    num(p.attributes?.reserve_in_usd) > num(best.attributes?.reserve_in_usd) ? p : best,
  );
  const siblings = rows.filter((p) => p !== deepest && p.id && p.attributes) as GtPool[];
  return {
    address: addrOf(deepest)!,
    market: deepest.id && deepest.attributes ? marketFromPool(deepest as GtPool, address, siblings) : null,
  };
}

/** Just the address — for a caller with no use for the reading. */
export async function topPoolAddress(network: string, address: string): Promise<string | null> {
  return (await topPool(network, address))?.address ?? null;
}

/** GeckoTerminal network id for one of our chains, or null where we have no
 *  coverage — the single reason a chart can be missing for a whole chain. */
export const networkOf = (chain: string): string | null => CHAINS[chain]?.geckoNetwork ?? null;

/**
 * WHY a GeckoTerminal read failed, in words a chart panel can print.
 *
 * ⚠️ undici puts the syscall in `err.cause`, so an unwrapped transport failure
 * reads as the two words `fetch failed` — which names neither the host nor what
 * went wrong, and cost this repo a round of guessing on the Solana buy path
 * (`netErr()` in the trade bot exists for exactly this). An HTTP status carries
 * its own explanation and is already in the message.
 */
export function readWhy(err: unknown): string {
  const e = err as { message?: string; cause?: { code?: string; message?: string } } | null;
  const msg = String(e?.message || "failed");
  const code = e?.cause?.code || e?.cause?.message;
  return code && !msg.includes(String(code)) ? `${msg}: ${code}` : msg;
}

/** Addresses and pool addresses go into an upstream URL PATH, so they are
 *  bounded and character-restricted rather than trusted. Same guard /api/pool
 *  and /api/token-preview already apply, in one place now. */
export const safeAddress = (a: string): boolean => !!a && a.length <= 90 && !/[^A-Za-z0-9:_-]/.test(a);
