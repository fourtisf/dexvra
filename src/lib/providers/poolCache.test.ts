// The pool we ALREADY know for a token — read without asking anybody.
//
// "price mc ada skrg chart candle yg tidak ada": the chart could not be read
// because our GeckoTerminal budget was spent, and the panel's way out is
// GeckoTerminal's own embed — which needs a pool id. Resolving one is a
// GeckoTerminal request, i.e. the very thing that had just failed.
import test from "node:test";
import assert from "node:assert/strict";
import { cache } from "../cache.ts";
import { forgetPool, knownPool, poolKey, rememberPool } from "./poolCache.ts";
import { rememberGood, resetLastGood } from "./lastGood.ts";
import type { LiveMarket } from "./geckoterminal.ts";

const TOKEN = "0x60fabB10244037718b907De9ec7E17A622A8B482";
const POOL = "0x8bfd410a022ab4f758e217f55b33899b7d06fba2d76c6232e55bcd80bf733263";

const reading = (poolAddress: string | null): LiveMarket =>
  ({ priceUsd: 0.000382, mcap: 3816, liq: 1128, vol24h: 31, poolAddress }) as unknown as LiveMarket;

/** Every test here must be answered from memory: a request is the defect. */
function noNetwork(t: { after: (fn: () => void) => void }): { calls: number } {
  const seen = { calls: 0 };
  const real = globalThis.fetch;
  globalThis.fetch = (async () => {
    seen.calls++;
    throw new Error("knownPool made a request");
  }) as typeof fetch;
  t.after(() => {
    globalThis.fetch = real;
  });
  return seen;
}

test("a pool the board or a token page already resolved is known", (t) => {
  const net = noNetwork(t);
  resetLastGood();
  rememberPool("bsc", TOKEN, POOL);
  assert.equal(knownPool("bsc", "bsc", TOKEN), POOL);
  assert.equal(net.calls, 0);
});

test("⚠️ an EXPIRED pool entry is still the token's pool", (t) => {
  // The TTL bounds how long we go without re-checking WHICH pool is deepest.
  // It does not make an hour-old id stop naming this token's market, and this
  // is read in exactly the minute nothing can be re-checked.
  const net = noNetwork(t);
  resetLastGood();
  cache.set(poolKey("bsc", TOKEN), POOL, -1);
  assert.equal(cache.get(poolKey("bsc", TOKEN)), undefined, "precondition: the entry is expired");
  assert.equal(knownPool("bsc", "bsc", TOKEN), POOL);
  assert.equal(net.calls, 0);
});

test("with no pool entry, the last READING names it — the copy that survives a restart", (t) => {
  const net = noNetwork(t);
  resetLastGood();
  forgetPool("bsc", TOKEN);
  rememberGood("bsc", TOKEN, reading(POOL));
  assert.equal(knownPool("bsc", "bsc", TOKEN), POOL);
  assert.equal(net.calls, 0);
});

test("a FORGOTTEN pool is not handed back from the cache", (t) => {
  // forgetPool exists because that pool answered with nothing.
  noNetwork(t);
  resetLastGood();
  rememberPool("bsc", TOKEN, POOL);
  forgetPool("bsc", TOKEN);
  assert.equal(knownPool("bsc", "bsc", TOKEN), null);
});

test("⚠️ NULL when nothing knows — never a request to find out", (t) => {
  const net = noNetwork(t);
  resetLastGood();
  forgetPool("bsc", TOKEN);
  assert.equal(knownPool("bsc", "bsc", TOKEN), null);
  // A reading that carries no pool (DexScreener priced the row) knows nothing either.
  rememberGood("bsc", TOKEN, reading(null));
  assert.equal(knownPool("bsc", "bsc", TOKEN), null);
  assert.equal(net.calls, 0);
});

test("one token's pool is never another's", (t) => {
  noNetwork(t);
  resetLastGood();
  rememberPool("bsc", TOKEN, POOL);
  assert.equal(knownPool("bsc", "bsc", "0x1111111111111111111111111111111111111111"), null);
  assert.equal(knownPool("ethereum", "eth", TOKEN), null);
});
