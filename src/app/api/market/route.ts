import { NextRequest, NextResponse } from "next/server";
import { CHAINS } from "@/config/chains";
import { cache } from "@/lib/cache";
import { networkOf, readWhy, safeAddress } from "@/lib/providers/gtPool";
import { publicNote } from "@/lib/publicNote";
import { poolReadKey, poolReading } from "@/lib/providers/poolCache";
import { lastGoodOf } from "@/lib/providers/lastGood";
import type { LiveMarket } from "@/lib/providers/geckoterminal";

export const dynamic = "force-dynamic";

const BUILD = process.env.NEXT_PUBLIC_BUILD ?? "unknown";

/**
 * ONE token's market reading, for the token page — asked only when the board
 * has none for it.
 *
 * ⚠️ WHY THE PAGE NEEDS ITS OWN QUESTION. The board prices ~800 listings from a
 * background budget of two GeckoTerminal requests a minute, so a token can be
 * unpriced there for reasons that have nothing to do with the token: the
 * process restarted a minute ago, its turn in the rotation has not come, the
 * lane is spent. $FID read `PRICE $0 · MCAP $0 · LIQUIDITY $0` on this page
 * while the chart beside those cells drew its live candles — one panel had
 * asked GeckoTerminal and the other was waiting on a queue.
 *
 * It costs NO extra upstream request on a page that also draws a chart: the
 * reading comes out of the pool lookup the chart already makes
 * (`poolReading`, deduped), in the INTERACTIVE lane, because a visitor is
 * waiting on it. And what it learns is remembered for the board.
 *
 * Three answers, never collapsed:
 *   market      — a reading, with `at` (when it was taken)
 *   why         — we could not ask, or the token has no pool of its own
 *   stale: true — the reading is the last one we had, because we could not ask
 */
export interface MarketFeed {
  build: string;
  market: LiveMarket | null;
  /** When the reading was taken (ms). */
  at: number | null;
  stale: boolean;
  why: string | null;
}

const answer = (body: Omit<MarketFeed, "build">) =>
  NextResponse.json({ build: BUILD, ...body } satisfies MarketFeed, {
    headers: { "cache-control": "no-store" },
  });

export async function GET(req: NextRequest) {
  const chain = (req.nextUrl.searchParams.get("chain") ?? "").trim();
  const address = (req.nextUrl.searchParams.get("address") ?? "").trim();
  // The chain is checked BEFORE anything is keyed on it — an unvalidated chain
  // in a cache key is a memory leak anybody can drive from a query string.
  if (!CHAINS[chain] || !safeAddress(address))
    return answer({ market: null, at: null, stale: false, why: "Unknown chain or address." });
  const network = networkOf(chain);
  if (!network) return answer({ market: null, at: null, stale: false, why: "No market source covers this chain yet." });

  try {
    const top = await poolReading(chain, network, address);
    if (top?.market)
      return answer({ market: top.market, at: cache.storedAt(poolReadKey(network, address)) ?? Date.now(), stale: false, why: null });
    // An ANSWER without a reading: no pool at all, or none that is positively
    // this token's own. The last reading we had (if any) still stands in.
    const last = lastGoodOf(chain, address);
    return answer({
      market: last?.m ?? null,
      at: last?.at ?? null,
      stale: !!last,
      why: top ? "GeckoTerminal lists no pool of this token's own." : "No pool is indexed for this token yet.",
    });
  } catch (err) {
    // "We could not ask" is never rendered as "nothing there": the last real
    // reading is served with its age, and the reason travels.
    // The DETAIL goes to the operator, the visitor gets the translated note —
    // `publicNote` is the one owner of what an upstream failure reads as on a
    // public page (our budget and our env var names are not a visitor's).
    console.warn(`[market] ${chain}/${address}: token-page read failed — ${readWhy(err)}`);
    const last = lastGoodOf(chain, address);
    return answer({
      market: last?.m ?? null,
      at: last?.at ?? null,
      stale: !!last,
      why: publicNote("this token's market", err),
    });
  }
}
