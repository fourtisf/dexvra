// The GT+DS merge, driven with injected fetchers — every branch here decides
// whether a chain has a market at all.
import test from "node:test";
import assert from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  GT_ONLY_FRESH_MS,
  GT_ONLY_MISS_MS,
  GT_ONLY_TTL_MS,
  _resetGtOnly,
  fetchIndexedMarket,
  gtOnlyTokens,
  noteDsAnswer,
  planGtOnly,
  priceGtOnly,
} from "./indexedMarket.ts";
import { GT_MULTI_MAX } from "./geckoterminal.ts";
import { fillFromLastGood, resetLastGood } from "./lastGood.ts";
import type { LiveMarket } from "./geckoterminal.ts";

const mk = (chg24: number): LiveMarket => ({
  priceUsd: 1, mcap: 1, liq: 1,
  chg: { "5m": 0, "1h": 0, "6h": 0, "24h": chg24 } as LiveMarket["chg"],
  vol: { "5m": 0, "1h": 0, "6h": 0, "24h": 0 } as LiveMarket["vol"],
  txns: { "5m": { buys: 0, sells: 0 }, "1h": { buys: 0, sells: 0 }, "6h": { buys: 0, sells: 0 }, "24h": { buys: 0, sells: 0 } },
  ageMinutes: 1, logoUrl: null, poolAddress: null,
});
const A = "AddrOne", B = "AddrTwo", C = "AddrThree";

test("DS is asked about exactly the LEFTOVERS — a gap-filler, never a second opinion", async () => {
  let dsAsked: string[] = [];
  const out = await fetchIndexedMarket("solana", [A, B, C], {
    gt: async () => new Map([[A.toLowerCase(), mk(10)]]),
    ds: async (_c, addrs) => {
      dsAsked = addrs;
      return new Map([[B.toLowerCase(), mk(20)]]);
    },
  });
  assert.deepStrictEqual(dsAsked, [B, C], "the GT-priced token is never re-asked");
  assert.strictEqual(out.get(A.toLowerCase())?.chg["24h"], 10);
  assert.strictEqual(out.get(B.toLowerCase())?.chg["24h"], 20);
  assert.strictEqual(out.has(C.toLowerCase()), false, "unpriced stays unpriced — the renderer draws its dash");
});

test("GT pricing everything means DS is never called at all", async () => {
  let dsCalls = 0;
  await fetchIndexedMarket("solana", [A], {
    gt: async () => new Map([[A.toLowerCase(), mk(1)]]),
    ds: async () => { dsCalls++; return new Map(); },
  });
  assert.strictEqual(dsCalls, 0, "no leftover, no request");
});

test("DS failing never costs what GT already answered", async () => {
  const out = await fetchIndexedMarket("solana", [A, B], {
    gt: async () => new Map([[A.toLowerCase(), mk(5)]]),
    ds: async () => { throw new Error("DexScreener 429"); },
  });
  assert.strictEqual(out.size, 1, "GT's answer stands");
});

test("GT down → DS prices the whole chain; a fallback that needs the primary is decoration", async () => {
  let dsAsked: string[] = [];
  const out = await fetchIndexedMarket("solana", [A, B], {
    gt: async () => { throw new Error("GeckoTerminal 429"); },
    ds: async (_c, addrs) => { dsAsked = addrs; return new Map([[A.toLowerCase(), mk(3)]]); },
  });
  assert.deepStrictEqual(dsAsked, [A, B], "everything goes to the second source");
  assert.strictEqual(out.get(A.toLowerCase())?.chg["24h"], 3);
});

test("both down → the chain throws, so the caller's captured-figures fallback stands", async () => {
  await assert.rejects(
    () => fetchIndexedMarket("solana", [A], {
      gt: async () => { throw new Error("GeckoTerminal 429"); },
      ds: async () => { throw new Error("DexScreener 500"); },
    }),
    /GeckoTerminal 429/,
    "the PRIMARY's error is the one reported",
  );
});

test("GT down and DS answering EMPTY still throws — down and empty are different facts", async () => {
  await assert.rejects(
    () => fetchIndexedMarket("solana", [A], {
      gt: async () => { throw new Error("GeckoTerminal 429"); },
      ds: async () => new Map(),
    }),
    /GeckoTerminal 429/,
  );
});

// ── the pools.trade chain is not exempt from the second source ──────────────
//
// Robinhood went 62/66 priced → 0/66 on the commit that gave it a DexScreener
// slug. Giving it the slug took away its GT-ONLY PRIORITY (it "has a fallback"
// now) while `fetchChainMarket`'s pools.trade branch still called GT directly
// and never asked DexScreener — a registry saying a source exists over a code
// path that cannot reach it. A source scan, because driving the real branch
// needs the "@/"-aliased module this runner cannot resolve.

test("the pools.trade branch goes through the indexed PAIR, not GT alone", () => {
  const src = readFileSync(join(import.meta.dirname, "index.ts"), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const i = src.indexOf("if (chain !== POOLS_TRADE_CHAIN)");
  assert.ok(i > 0, "fetchChainMarket moved — this test is asserting nothing");
  const branch = src.slice(i, i + 900);
  assert.match(branch, /fetchIndexedMarket\(chain, addrs\)[\s\S]{0,80}fetchLaunchMarket\(chain, addrs\)/,
    "the launchpad chain lost its GT→DexScreener gap-fill again");
  assert.ok(!/fetchListedMarket\(chain, addrs\)/.test(branch),
    "the branch calls GT directly again — DexScreener can never fill its leftovers");
});

// ── the tokens only GeckoTerminal carries ───────────────────────────────────
//
// $FID (BSC, a PancakeSwap Infinity pool) read `PRICE $0 · MCAP $0 ·
// LIQUIDITY $0` on dexvra.io while GeckoTerminal priced it at $0.000382 and
// DexScreener answered `[]`. BSC is a "covered" chain, so its GT chunks never
// queue — they take a free slot or go to DexScreener — and for a token
// DexScreener does not carry that fallback is a dead end, every cycle.

const answer = (map: Map<string, LiveMarket>, answered: string[]) => ({ map, answered: new Set(answered.map((a) => a.toLowerCase())) });
const noAge = () => null;

test("what DexScreener ANSWERED nothing for is remembered as GT-only", async () => {
  _resetGtOnly();
  await fetchIndexedMarket("bsc", [A, B], {
    gt: async () => { throw new Error("over this process's GeckoTerminal budget"); },
    ds: async () => answer(new Map([[A.toLowerCase(), mk(1)]]), [A, B]),
  });
  assert.deepStrictEqual(gtOnlyTokens("bsc", [A, B]), [B], "B has no second source; A does");
});

test("⚠️ a DexScreener chunk that FAILED teaches nothing — a refusal is not an answer", async () => {
  // Learning "GT-only" from a refusal would move a whole chain to the front of
  // the GeckoTerminal queue over one bad DexScreener minute.
  _resetGtOnly();
  await fetchIndexedMarket("bsc", [A, B, C], {
    gt: async () => new Map([[A.toLowerCase(), mk(1)]]),
    // B's chunk answered (without it); C's chunk never did.
    ds: async () => answer(new Map(), [B]),
  });
  assert.deepStrictEqual(gtOnlyTokens("bsc", [A, B, C]), [B]);

  _resetGtOnly();
  await fetchIndexedMarket("bsc", [A, B], {
    gt: async () => new Map([[A.toLowerCase(), mk(1)]]),
    ds: async () => { throw new Error("DexScreener 429"); },
  });
  assert.deepStrictEqual(gtOnlyTokens("bsc", [A, B]), [], "a thrown DexScreener read marked a token GT-only");
});

test("a token DexScreener starts carrying is an ordinary token again", () => {
  _resetGtOnly();
  noteDsAnswer("bsc", [A.toLowerCase()], new Map());
  assert.deepStrictEqual(gtOnlyTokens("bsc", [A]), [A]);
  noteDsAnswer("bsc", [A.toLowerCase()], new Map([[A.toLowerCase(), mk(1)]]));
  assert.deepStrictEqual(gtOnlyTokens("bsc", [A]), []);
});

test("a chain DexScreener does not cover at all is not this pass's business", () => {
  // It already queues as a GT-only CHAIN; noting its tokens here would ask
  // about them twice a cycle.
  _resetGtOnly();
  noteDsAnswer("no-such-chain", [A.toLowerCase()], new Map());
  assert.deepStrictEqual(gtOnlyTokens("no-such-chain", [A]), []);
  assert.deepStrictEqual(planGtOnly({ "no-such-chain": [A] }, Date.now(), noAge), []);
});

test("the memory of a DexScreener miss expires — it is a reading, not a verdict", () => {
  _resetGtOnly();
  const t0 = 1_000_000;
  noteDsAnswer("bsc", [A.toLowerCase()], new Map(), t0);
  assert.deepStrictEqual(gtOnlyTokens("bsc", [A], t0 + GT_ONLY_TTL_MS), [A]);
  assert.deepStrictEqual(gtOnlyTokens("bsc", [A], t0 + GT_ONLY_TTL_MS + 1), []);
});

test("the pass asks GeckoTerminal with a QUEUE — that is the whole difference", async () => {
  _resetGtOnly();
  resetLastGood();
  noteDsAnswer("bsc", [A.toLowerCase()], new Map());
  const seen: { chain: string; addrs: string[]; wait?: boolean }[] = [];
  const r = await priceGtOnly({ bsc: [A, B] }, async (chain, addrs, opts) => {
    seen.push({ chain, addrs, wait: opts?.wait });
    return new Map([[A.toLowerCase(), mk(7)]]);
  });
  assert.deepStrictEqual(seen, [{ chain: "bsc", addrs: [A], wait: true }], "only the GT-only token, and it queues");
  assert.strictEqual(r.priced.get("bsc")?.get(A.toLowerCase())?.chg["24h"], 7);
  assert.strictEqual(r.known, 1);
  assert.strictEqual(r.asked, 1);
  assert.strictEqual(r.stopped, null);
});

test("a token with a FRESH reading is not re-asked — the lane is not handed to a handful of tokens", () => {
  _resetGtOnly();
  const now = 10_000_000;
  noteDsAnswer("bsc", [A.toLowerCase(), B.toLowerCase()], new Map(), now);
  const ageOf = (_c: string, a: string) => (a === A ? GT_ONLY_FRESH_MS - 1 : GT_ONLY_FRESH_MS);
  assert.deepStrictEqual(planGtOnly({ bsc: [A, B] }, now, ageOf), [{ chain: "bsc", addrs: [B] }]);
});

test("the freshness comes from the last-good memory the board fills from", () => {
  // Not a second clock: a reading the board is already serving is the reason
  // not to ask, and that is one memory.
  _resetGtOnly();
  resetLastGood();
  const now = Date.now();
  noteDsAnswer("bsc", [A.toLowerCase()], new Map(), now);
  fillFromLastGood("bsc", new Map([[A.toLowerCase(), mk(1)]]), [A], now);
  assert.deepStrictEqual(planGtOnly({ bsc: [A] }, now + 1000), [], "asked again over a one-second-old reading");
  assert.deepStrictEqual(planGtOnly({ bsc: [A] }, now + GT_ONLY_FRESH_MS + 1), [{ chain: "bsc", addrs: [A] }]);
  resetLastGood();
});

test("GeckoTerminal ANSWERING nothing takes the token out of the pass for a while", async () => {
  // No pool anywhere is a fact about the token; spending a slot every rotation
  // to hear it again is the budget this exists to protect.
  _resetGtOnly();
  resetLastGood();
  const now = 50_000_000;
  noteDsAnswer("bsc", [A.toLowerCase(), B.toLowerCase()], new Map(), now);
  await priceGtOnly({ bsc: [A, B] }, async () => new Map([[A.toLowerCase(), mk(1)]]), now);
  assert.deepStrictEqual(planGtOnly({ bsc: [A, B] }, now + 1, noAge), [{ chain: "bsc", addrs: [A] }], "B was answered with nothing and is still being asked");
  assert.deepStrictEqual(planGtOnly({ bsc: [A, B] }, now + GT_ONLY_MISS_MS, noAge).flatMap((c) => c.addrs).sort(), [A, B].sort(), "…but not for ever");
});

test("⚠️ a request that FAILED is not an answer — the token stays in the rotation", async () => {
  _resetGtOnly();
  const now = 60_000_000;
  noteDsAnswer("bsc", [A.toLowerCase()], new Map(), now);
  const r = await priceGtOnly({ bsc: [A] }, async () => { throw new Error("rate limited — cooling down for 90s"); }, now);
  assert.match(String(r.stopped), /cooling down/, "the reason is kept, never dropped");
  assert.strictEqual(r.priced.size, 0);
  assert.deepStrictEqual(planGtOnly({ bsc: [A] }, now + 60_000, noAge), [{ chain: "bsc", addrs: [A] }], "a refusal was recorded as 'GeckoTerminal has nothing'");
});

test("it STOPS at the first failure — the same refusal is waiting on every chunk behind it", async () => {
  _resetGtOnly();
  const now = 70_000_000;
  const many = Array.from({ length: GT_MULTI_MAX * 3 }, (_, i) => `0xToken${i}`);
  noteDsAnswer("bsc", many.map((a) => a.toLowerCase()), new Map(), now);
  let calls = 0;
  const r = await priceGtOnly({ bsc: many }, async () => {
    calls++;
    if (calls === 2) throw new Error("over this process's GeckoTerminal budget");
    return new Map();
  }, now);
  assert.strictEqual(calls, 2, "it went on asking after the budget refused");
  assert.strictEqual(r.asked, GT_MULTI_MAX * 2);
  assert.strictEqual(r.waiting, GT_MULTI_MAX, "the chunk never asked is counted as waiting");
});

test("⚠️ LEAST-RECENTLY-ASKED FIRST — one slot a cycle still reaches every token", async () => {
  // The defect this replaces was a fixed order: the same chunk won the budget
  // every cycle and the next one never did. With ONE request affordable per
  // cycle, three chunks must all have been asked within three cycles.
  _resetGtOnly();
  let now = 80_000_000;
  const bsc = Array.from({ length: GT_MULTI_MAX * 2 }, (_, i) => `0xBsc${i}`);
  const sol = Array.from({ length: GT_MULTI_MAX }, (_, i) => `Sol${i}`);
  noteDsAnswer("bsc", bsc.map((a) => a.toLowerCase()), new Map(), now);
  noteDsAnswer("solana", sol.map((a) => a.toLowerCase()), new Map(), now);
  const asked = new Set<string>();
  for (let cycle = 0; cycle < 3; cycle++) {
    let calls = 0;
    await priceGtOnly({ bsc, solana: sol }, async (_c, addrs) => {
      if (++calls > 1) throw new Error("over this process's GeckoTerminal budget");
      for (const a of addrs) asked.add(a);
      return new Map(addrs.map((a) => [a.toLowerCase(), mk(1)])); // priced, but never "fresh" (no last-good write here)
    }, now);
    now += 60_000;
  }
  assert.strictEqual(asked.size, bsc.length + sol.length, "a fixed order starved a chunk");
});

test("a chunk that keeps FAILING does not block the queue behind it", async () => {
  // Head-of-line blocking is the other way a priority pass prices nobody: the
  // failed chunk has had its turn, so the next cycle offers a different one.
  _resetGtOnly();
  let now = 90_000_000;
  const toks = Array.from({ length: GT_MULTI_MAX * 2 }, (_, i) => `0xT${i}`);
  noteDsAnswer("bsc", toks.map((a) => a.toLowerCase()), new Map(), now);
  const firsts: string[] = [];
  for (let cycle = 0; cycle < 2; cycle++) {
    await priceGtOnly({ bsc: toks }, async (_c, addrs) => {
      firsts.push(addrs[0]);
      throw new Error("GeckoTerminal 500");
    }, now);
    now += 60_000;
  }
  assert.notStrictEqual(firsts[0], firsts[1], "the same failing chunk was offered first twice running");
});

test("chunks never exceed what the endpoint answers", () => {
  _resetGtOnly();
  const now = 95_000_000;
  const toks = Array.from({ length: GT_MULTI_MAX + 5 }, (_, i) => `0xC${i}`);
  noteDsAnswer("bsc", toks.map((a) => a.toLowerCase()), new Map(), now);
  const plan = planGtOnly({ bsc: toks }, now, noAge);
  assert.deepStrictEqual(plan.map((c) => c.addrs.length), [GT_MULTI_MAX, 5]);
});

test("the board cycle hands the covered chains what the pass did NOT price, and keeps what it did", () => {
  // Source scan (index.ts reaches for the "@/" alias): the pre-priced tokens
  // are left out of the chain's ordinary pass, merged back in, and a chain
  // whose every other provider failed is still alive for them.
  const src = readFileSync(join(import.meta.dirname, "index.ts"), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const i = src.indexOf("const fetchCovered");
  assert.ok(i > 0, "fetchCovered moved — this test is asserting nothing");
  const body = src.slice(i, i + 700);
  assert.match(body, /addrs\.filter\(\(a\) => !mine\.has\(a\.toLowerCase\(\)\)\)/, "the pass's tokens are re-asked by the chain's ordinary pass");
  assert.match(body, /fetchOne\(\[chain, rest\]\)\.catch\(\(\) => null\)/, "a failed chain discards what the pass already priced");
  assert.match(body, /for \(const \[addr, m\] of mine\) map\.set\(addr, m\)/, "the pass's readings never reach the board");
});

test("a GT-only token served from memory between its turns is not reported as a provider MISS", () => {
  // The pass re-asks one only when its reading is a few minutes old, and the
  // last-good memory serves it in between by design. Counted as a miss, the
  // `[market] <chain>: serving the last-known reading…` line flips
  // started → recovered → started every few minutes, for ever.
  const src = readFileSync(join(import.meta.dirname, "index.ts"), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  assert.match(src, /const byDesign = new Set\(gtOnlyTokens\(chain, addrs\)\.map\(\(a\) => a\.toLowerCase\(\)\)\);/);
  assert.match(src, /const missed = filled\.filter\(\(a\) => !byDesign\.has\(a\)\);/);
  assert.match(src, /shouldReport\(chain, missed\.length\)/, "the transition is still decided on every filled token");
  assert.ok(!/shouldReport\(chain, filled\.length\)/.test(src));
});
