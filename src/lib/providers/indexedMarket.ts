// GT first, DexScreener for what GT could not see — the merge, alone in its
// own module so node:test can drive it with injected fetchers. index.ts
// imports "@/"-aliased modules the test runner cannot resolve, and the merge
// is exactly where a silent bug costs a chain its market.
import { GT_MULTI_MAX, fetchListedMarket, type LiveMarket } from "./geckoterminal.ts";
import { dsCovers, fetchDsMarketX, type DsAnswer } from "./dexscreener.ts";
import { lastGoodOf, rememberGood } from "./lastGood.ts";

export interface MarketFetchers {
  gt: (chain: string, addrs: string[], opts?: { wait?: boolean }) => Promise<Map<string, LiveMarket>>;
  /** A plain Map is read as "answered about everything it was asked" — the
   *  real reader says which chunks answered (`DsAnswer`). */
  ds: (chain: string, addrs: string[]) => Promise<Map<string, LiveMarket> | DsAnswer>;
}

const DEFAULT_FETCHERS: MarketFetchers = { gt: fetchListedMarket, ds: fetchDsMarketX };

/** GT is the primary — it carries the pool address the chart embed needs —
 *  but it indexes POOLS, and a bot-listed launch an hour old has none: every
 *  fresh listing rendered a fabricated ▲0.0% until its first pool.
 *  DexScreener carries those day-one pairs, so it is asked about exactly the
 *  LEFTOVERS — a gap-filler, never a second opinion, so the two sources
 *  cannot disagree about one token.
 *
 *  When GT itself is down, DS prices the whole chain — a second source that
 *  only works while the first one does would be decoration. Both down → the
 *  chain throws, and the caller's captured-figures fallback stands. */
export async function fetchIndexedMarket(
  chain: string,
  addrs: string[],
  f: MarketFetchers = DEFAULT_FETCHERS,
): Promise<Map<string, LiveMarket>> {
  let gt: Map<string, LiveMarket> | null = null;
  let gtErr: unknown;
  try {
    gt = await f.gt(chain, addrs);
  } catch (err) {
    gtErr = err;
  }
  const leftover = gt ? addrs.filter((a) => !gt.has(a.toLowerCase())) : addrs;
  let ds = new Map<string, LiveMarket>();
  if (leftover.length > 0) {
    try {
      const r = await f.ds(chain, leftover);
      const ans: DsAnswer = r instanceof Map ? { map: r, answered: new Set(leftover.map((a) => a.toLowerCase())) } : r;
      ds = ans.map;
      // What DexScreener ANSWERED nothing for has no second source — that is
      // the fact the GT-only pass below schedules on.
      noteDsAnswer(chain, ans.answered, ans.map);
    } catch {
      // DS failing must never cost what GT already answered.
      if (!gt) throw gtErr instanceof Error ? gtErr : new Error(`no market source answered (${chain})`);
    }
  }
  if (!gt && ds.size === 0) throw gtErr instanceof Error ? gtErr : new Error(`no market source answered (${chain})`);
  const out = new Map(ds);
  for (const [k, v] of gt ?? []) out.set(k, v);
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// THE TOKENS ONLY GECKOTERMINAL CARRIES
//
// ⚠️ "HAS A SECOND SOURCE" IS A FACT ABOUT A TOKEN, AND THE SCHEDULER WAS
// ASKING IT OF THE CHAIN.
//
// $FID (BSC) sat on dexvra.io as `PRICE $0 · MCAP $0 · LIQUIDITY $0` while its
// own chart, one panel to the left, drew real candles at $0.000382 — and GMGN
// carried it at a $3.79K cap on $1.14K of liquidity. Nothing was down. Its pool
// is a PancakeSwap Infinity CLMM, which GeckoTerminal indexes and DexScreener
// does not (`tokens/v1/bsc/<address>` answers `[]`). So:
//
//   • BSC is a "covered" chain, so its GT chunks never queue for a budget slot
//     — they take a free one or go straight to DexScreener (geckoterminal.ts);
//   • the board's lane is 2 slots a minute against ~27 chunks, handed out in
//     the same order every cycle, so that chunk never had a free one;
//   • DexScreener then answered, correctly, that it has no such pair.
//
// Every step was individually right and the token could never price. That is
// the Robinhood 0/66 defect ("GT-only chains draw from the budget first") one
// level down: the chains that cannot recover were moved to the front, and the
// TOKENS that cannot recover were left in the race.
//
// So DexScreener's own answers are remembered, and whatever it answered
// nothing for is asked of GeckoTerminal FIRST — queuing for a slot like a
// GT-only chain does — before any chunk that has somewhere else to go.
// ─────────────────────────────────────────────────────────────────────────────

const envMs = (name: string, dflt: number, min: number): number => {
  const raw = String(process.env[name] ?? "").trim();
  if (raw === "") return dflt; // Number('') is 0 — blank is ABSENT
  const n = Number(raw);
  return Number.isFinite(n) && n >= min ? n : dflt;
};

/** How long "DexScreener has no pair for this" stands without being re-seen.
 *  The ordinary pass re-asks DexScreener on most cycles and refreshes it, so
 *  this only ever decides how long a token we stopped asking about lingers. */
export const GT_ONLY_TTL_MS = envMs("GT_ONLY_TTL_MS", 6 * 60 * 60_000, 60_000);
/** A GT-only token with a reading younger than this is not re-asked: the
 *  last-good memory is serving it, and re-asking every cycle would hand the
 *  whole background lane to a handful of tokens for ever. */
export const GT_ONLY_FRESH_MS = envMs("GT_ONLY_FRESH_MS", 3 * 60_000, 0);
/** GeckoTerminal ANSWERED and has nothing for the token either — a fact about
 *  the token (no pool anywhere), so it leaves the priority pass for a while
 *  instead of spending a slot every rotation to hear the same answer. */
export const GT_ONLY_MISS_MS = envMs("GT_ONLY_MISS_MS", 30 * 60_000, 0);

interface GtOnlyEntry {
  /** When DexScreener last answered without it. */
  seenAt: number;
  /** When the priority pass last put it in a request — the rotation key. */
  triedAt: number;
  /** GeckoTerminal answered nothing for it; not re-asked here before this. */
  missUntil: number;
}

// On `globalThis`: Next builds one bundle per route and a module-level Map is
// one copy PER BUNDLE (lastGood.ts states the same rule about its memory).
const g = globalThis as { __dexvraGtOnly?: Map<string, GtOnlyEntry> };
const memo = g.__dexvraGtOnly ?? (g.__dexvraGtOnly = new Map<string, GtOnlyEntry>());
const MEMO_MAX = 5000;

const keyOf = (chain: string, addr: string) => `${chain}:${addr.toLowerCase()}`;

/**
 * Record what DexScreener just said about `answered`.
 *
 * ⚠️ ONLY ADDRESSES IT ANSWERED ABOUT. A chunk that failed says nothing about
 * its tokens, and learning "GT-only" from a refusal would move a whole chain's
 * tokens to the front of the GeckoTerminal queue over one bad DexScreener
 * minute — the budget this exists to protect.
 */
export function noteDsAnswer(
  chain: string,
  answered: Iterable<string>,
  priced: Map<string, LiveMarket>,
  now = Date.now(),
): void {
  if (!dsCovers(chain)) return; // a GT-only CHAIN already queues; nothing to learn
  for (const a of answered) {
    const key = keyOf(chain, a);
    if (priced.has(a.toLowerCase())) {
      memo.delete(key); // DexScreener carries it now — an ordinary token again
      continue;
    }
    const cur = memo.get(key);
    if (cur) cur.seenAt = now;
    else memo.set(key, { seenAt: now, triedAt: 0, missUntil: 0 });
  }
  if (memo.size > MEMO_MAX) for (const [k, e] of memo) if (now - e.seenAt > GT_ONLY_TTL_MS) memo.delete(k);
}

/** The addresses in `addrs` DexScreener has no pair for, as last heard. */
export function gtOnlyTokens(chain: string, addrs: string[], now = Date.now()): string[] {
  return addrs.filter((a) => {
    const e = memo.get(keyOf(chain, a));
    return !!e && now - e.seenAt <= GT_ONLY_TTL_MS;
  });
}

export interface GtOnlyChunk {
  chain: string;
  addrs: string[];
}

/**
 * Which GT-only tokens to ask about this cycle, in the order to ask.
 *
 * LEAST-RECENTLY-ASKED FIRST (never asked = first of all). The background lane
 * affords about two requests a minute, so most cycles cannot ask everybody —
 * and a fixed order is how the same chunk wins every cycle while the next one
 * never does (auto-trend's fixed 25-row prefix, one module over). A rotation
 * gives the guarantee a prefix never could: every GT-only token is asked within
 * `ceil(chunks / slots)` cycles.
 *
 * Pure: `ageOf` is the last-good memory's answer, injected so a test can walk
 * days of cycles in milliseconds.
 */
export function planGtOnly(
  byChain: Record<string, string[]>,
  now = Date.now(),
  ageOf: (chain: string, addr: string) => number | null = (c, a) => {
    const hit = lastGoodOf(c, a, now);
    return hit ? now - hit.at : null;
  },
): GtOnlyChunk[] {
  const chunks: { chain: string; addrs: string[]; oldest: number }[] = [];
  for (const [chain, addrs] of Object.entries(byChain)) {
    if (!dsCovers(chain)) continue;
    const due = gtOnlyTokens(chain, addrs, now)
      .filter((a) => {
        const e = memo.get(keyOf(chain, a))!;
        if (now < e.missUntil) return false; // GT said it has nothing; ask later
        const age = ageOf(chain, a);
        return age == null || age >= GT_ONLY_FRESH_MS; // a fresh reading is being served
      })
      .sort((a, b) => memo.get(keyOf(chain, a))!.triedAt - memo.get(keyOf(chain, b))!.triedAt);
    for (let i = 0; i < due.length; i += GT_MULTI_MAX) {
      const part = due.slice(i, i + GT_MULTI_MAX);
      chunks.push({ chain, addrs: part, oldest: memo.get(keyOf(chain, part[0]))!.triedAt });
    }
  }
  return chunks.sort((a, b) => a.oldest - b.oldest).map(({ chain, addrs }) => ({ chain, addrs }));
}

export interface GtOnlyResult {
  /** chain → lowercased address → reading, for everything this pass priced. */
  priced: Map<string, Map<string, LiveMarket>>;
  /** GT-only tokens across the chains handed in, due or not. */
  known: number;
  /** Tokens put in a request this cycle. */
  asked: number;
  /** Tokens still waiting their turn when the pass stopped. */
  waiting: number;
  /** Why it stopped early — the first failure, in the reader's own words. */
  stopped: string | null;
}

/**
 * Ask GeckoTerminal about the GT-only tokens, queuing for a slot.
 *
 * ⚠️ IT STOPS AT THE FIRST FAILURE. A request that could not be made — the
 * budget is spent, the cooldown is armed — is waiting identically on every
 * chunk behind it, and asking them all is three seconds of the shared queue
 * each to hear the same refusal (the CoinGecko-sweep defect). The chunk that
 * failed has had its turn stamped, so the rotation moves on rather than
 * re-offering the same one for ever: head-of-line blocking is the other way a
 * priority pass prices nobody.
 */
export async function priceGtOnly(
  byChain: Record<string, string[]>,
  gt: MarketFetchers["gt"] = fetchListedMarket,
  now = Date.now(),
): Promise<GtOnlyResult> {
  const plan = planGtOnly(byChain, now);
  const out: GtOnlyResult = {
    priced: new Map(),
    known: Object.entries(byChain).reduce((n, [c, a]) => n + (dsCovers(c) ? gtOnlyTokens(c, a, now).length : 0), 0),
    asked: 0,
    waiting: plan.reduce((n, c) => n + c.addrs.length, 0),
    stopped: null,
  };
  for (const chunk of plan) {
    for (const a of chunk.addrs) memo.get(keyOf(chunk.chain, a))!.triedAt = now;
    out.asked += chunk.addrs.length;
    out.waiting -= chunk.addrs.length;
    let map: Map<string, LiveMarket>;
    try {
      map = await gt(chunk.chain, chunk.addrs, { wait: true });
    } catch (err) {
      out.stopped = err instanceof Error ? err.message : String(err);
      break;
    }
    const mine = out.priced.get(chunk.chain) ?? new Map<string, LiveMarket>();
    for (const a of chunk.addrs) {
      const e = memo.get(keyOf(chunk.chain, a));
      const m = map.get(a.toLowerCase());
      if (m) mine.set(a.toLowerCase(), m);
      // GT ANSWERED this chunk, so an absence is a fact about the token.
      if (e) e.missUntil = m ? 0 : now + GT_ONLY_MISS_MS;
    }
    if (mine.size) out.priced.set(chunk.chain, mine);
  }
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// …AND IT SURVIVES A RESTART
//
// ⚠️ EVERYTHING ABOVE LIVES IN ONE PROCESS'S MEMORY, AND THIS BOX IS REDEPLOYED
// CONSTANTLY. A fresh process knows no DexScreener misses and holds no
// readings, so after every `npm run deploy` each GT-only token went back to a
// dash: one cycle to re-learn that DexScreener has nothing, then its turn in a
// two-requests-a-minute rotation. For a token whose only source is the scarce
// one, "it prices again a few minutes after each deploy" is the defect being
// fixed, on a timer.
//
// So what this module knows is written down — the memo, and the last reading
// of each token in it — and read back at boot. It is a CACHE, not a ledger:
// losing the file costs exactly the old behaviour (re-learn within a cycle or
// two), so a file that cannot be read is said once and ignored, never fatal.
// ─────────────────────────────────────────────────────────────────────────────

export interface GtOnlySaved {
  v: 1;
  at: number;
  tokens: {
    chain: string;
    /** Lowercased, as the memo keys it. */
    addr: string;
    seenAt: number;
    triedAt: number;
    missUntil: number;
    /** The last reading the board held for it, with when it was taken. */
    reading?: { at: number; m: LiveMarket };
  }[];
}

/** Everything worth keeping across a restart, as plain JSON. */
export function exportGtOnly(now = Date.now()): GtOnlySaved {
  const tokens: GtOnlySaved["tokens"] = [];
  for (const [key, e] of memo) {
    if (now - e.seenAt > GT_ONLY_TTL_MS) continue; // already expired — not worth a line
    const i = key.indexOf(":");
    const chain = key.slice(0, i);
    const addr = key.slice(i + 1);
    const hit = lastGoodOf(chain, addr, now);
    tokens.push({ chain, addr, seenAt: e.seenAt, triedAt: e.triedAt, missUntil: e.missUntil, ...(hit ? { reading: { at: hit.at, m: hit.m } } : {}) });
  }
  return { v: 1, at: now, tokens };
}

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/**
 * Take back what `exportGtOnly` wrote. Returns how many tokens it restored.
 *
 * Every rule here is a way a file could put a wrong number on a public board:
 *
 *  • ⚠️ A STAMP FROM THE FUTURE IS NOT TRUSTED. Clock skew or a restored
 *    backup, and there is no way to learn how old the entry really is — an
 *    entry dated tomorrow would never expire, and a reading dated tomorrow
 *    would be served as fresh for three hours past the day it claims.
 *  • A READING PAST ITS TTL IS NOT A READING — and `lastGoodOf` is the ONE
 *    owner of that, on the way OUT. It is deliberately not re-checked here: a
 *    second copy of the bound was dead (a mutation run could not kill it), and
 *    two copies of one TTL is how they come to disagree. The memo entry still
 *    comes back, so the token is asked about first.
 *  • MEMORY BEATS THE FILE. A process that has already heard from DexScreener
 *    or already holds a newer reading knows more than a file written before it
 *    started.
 *  • Anything that is not the shape written above is skipped, entry by entry —
 *    one bad line must not cost the rest.
 */
export function importGtOnly(saved: unknown, now = Date.now()): number {
  const s = saved as Partial<GtOnlySaved> | null;
  if (!s || s.v !== 1 || !Array.isArray(s.tokens)) return 0;
  let restored = 0;
  for (const t of s.tokens) {
    if (!t || typeof t.chain !== "string" || typeof t.addr !== "string" || !t.chain || !t.addr) continue;
    if (!finite(t.seenAt) || t.seenAt > now || now - t.seenAt > GT_ONLY_TTL_MS) continue;
    if (!dsCovers(t.chain)) continue; // the registry moved under the file
    const key = keyOf(t.chain, t.addr);
    const cur = memo.get(key);
    if (!cur || cur.seenAt < t.seenAt)
      memo.set(key, {
        seenAt: t.seenAt,
        // A rotation stamp or a back-off from the future would park the token
        // at the back of the queue for ever; an untrusted one is "never asked".
        triedAt: finite(t.triedAt) && t.triedAt <= now ? t.triedAt : 0,
        missUntil: finite(t.missUntil) && t.missUntil - now <= GT_ONLY_MISS_MS ? t.missUntil : 0,
      });
    const r = t.reading;
    if (r && finite(r.at) && r.at <= now && r.m && finite(r.m.priceUsd) && r.m.priceUsd > 0)
      rememberGood(t.chain, t.addr, r.m, r.at);
    restored++;
  }
  return restored;
}

/** Test seam — the memo is process-wide state and must not leak between tests. */
export function _resetGtOnly(): void {
  memo.clear();
}
