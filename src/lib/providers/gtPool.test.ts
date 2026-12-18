import test from "node:test";
import assert from "node:assert/strict";
import { readWhy, safeAddress } from "./gtPool.ts";

test("⚠️ an undici transport failure says WHICH syscall failed", () => {
  // `fetch failed` is two words: it names neither the host nor what went wrong.
  // undici hides the code in err.cause, and this repo has already paid a round
  // of guessing for unwrapping it too late (netErr() in the trade bot).
  const err = Object.assign(new Error("fetch failed"), { cause: { code: "ENOTFOUND" } });
  assert.equal(readWhy(err), "fetch failed: ENOTFOUND");
});

test("an HTTP status already explains itself and is not doubled up", () => {
  assert.equal(readWhy(new Error("GeckoTerminal 429")), "GeckoTerminal 429");
  const dup = Object.assign(new Error("GeckoTerminal 429"), { cause: { code: "429" } });
  assert.equal(readWhy(dup), "GeckoTerminal 429", "the same fact twice reads as two faults");
});

test("a timeout keeps its name", () => {
  assert.equal(readWhy(new Error("The operation was aborted due to timeout")), "The operation was aborted due to timeout");
});

test("nothing useful in, something honest out — never 'undefined'", () => {
  assert.equal(readWhy(null), "failed");
  assert.equal(readWhy(undefined), "failed");
  assert.equal(readWhy({}), "failed");
});

test("an address that goes into an upstream path is bounded and restricted", () => {
  assert.equal(safeAddress("DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263"), true);
  assert.equal(safeAddress("0x95ad61b0a150d79219dcf64e1e6cc01f0b64c4ce"), true);
  assert.equal(safeAddress("0x1::coin::TYPE"), true, "Sui/Aptos coin types are addresses too");
  assert.equal(safeAddress(""), false);
  assert.equal(safeAddress("../../etc/passwd"), false);
  assert.equal(safeAddress("a?b=c"), false);
  assert.equal(safeAddress("x".repeat(91)), false);
});

// ── the pool lookup KEEPS what it read ──────────────────────────────────────
//
// $FID (BSC) read `PRICE $0 · MCAP $0 · LIQUIDITY $0` on its token page while
// the chart one panel over drew live candles. The chart had asked GeckoTerminal
// for the token's pools to find one to chart — and the row that came back
// carries the price, the cap and the reserve. All of it was discarded for one
// address. These fixtures are that token's own answer, captured from the API.
{
  const { topPool, topPoolAddress } = await import("./gtPool.ts");
  const { _gtReset } = await import("./gt.ts");
  const FID = "0x60fabB10244037718b907De9ec7E17A622A8B482";
  const POOL = "0x8bfd410a022ab4f758e217f55b33899b7d06fba2d76c6232e55bcd80bf733263";
  const fidPool = (over: Record<string, unknown> = {}, rel: Record<string, unknown> | null = {
    base_token: { data: { id: `bsc_${FID.toLowerCase()}`, type: "token" } },
    quote_token: { data: { id: "bsc_0x0000000000000000000000000000000000000000", type: "token" } },
  }) => ({
    id: `bsc_${POOL}`,
    type: "pool",
    attributes: {
      address: POOL,
      name: "FID / BNB 0.168%",
      base_token_price_usd: "0.0003815985085",
      quote_token_price_usd: "451.04",
      reserve_in_usd: "1128.6781",
      fdv_usd: "3815.985085",
      market_cap_usd: null,
      pool_created_at: "2026-08-19T18:41:46Z",
      price_change_percentage: { m5: "0", h1: "0", h6: "0", h24: "3.5" },
      volume_usd: { m5: "0.0", h1: "0.0", h6: "0.0", h24: "39.8085460059" },
      transactions: { m5: { buys: 0, sells: 0 }, h1: { buys: 0, sells: 0 }, h6: { buys: 0, sells: 0 }, h24: { buys: 6, sells: 0 } },
      ...over,
    },
    ...(rel ? { relationships: rel } : {}),
  });
  const realFetch = globalThis.fetch;
  const serve = (data: unknown[], status = 200) => {
    globalThis.fetch = (async () => (status === 200 ? Response.json({ data }) : new Response("no", { status }))) as typeof fetch;
  };

  test("⚠️ the pool lookup returns the READING, not only the address", async () => {
    _gtReset();
    serve([fidPool()]);
    try {
      const top = await topPool("bsc", FID);
      assert.equal(top?.address, POOL);
      const m = top?.market;
      assert.ok(m, "the lookup threw the pool's reading away again");
      assert.equal(m!.priceUsd, 0.0003815985085);
      assert.equal(m!.mcap, 3815.985085, "an unverified cap is null on GT; the FDV stands in, as on the board");
      assert.equal(m!.liq, 1128.6781, "both sides of the pool — the figure GMGN and DexScreener print");
      assert.equal(m!.chg["24h"], 3.5);
      assert.equal(m!.vol["24h"], 39.8085460059);
      assert.deepEqual(m!.txns["24h"], { buys: 6, sells: 0 });
      assert.equal(m!.poolAddress, POOL);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  test("a PUBLISHED 6h count is a reading — the volume ratio is only the estimate for when there is none", async () => {
    // ⚠️ The first cut asserted this on the fixture above, where the published
    // count and the estimate are both 0/0 — so ignoring the published count
    // changed nothing and the mutant survived. Here they DISAGREE: no 6h
    // volume means the ratio estimates 0/0, and the pool says 2 buys, 1 sell.
    _gtReset();
    serve([fidPool({ transactions: { h6: { buys: 2, sells: 1 }, h24: { buys: 6, sells: 0 } } })]);
    try {
      assert.deepEqual((await topPool("bsc", FID))?.market?.txns["6h"], { buys: 2, sells: 1 });
      // …and with no 6h count published, the estimate still stands in.
      serve([fidPool({ volume_usd: { h6: "19.9", h24: "39.8" }, transactions: { h24: { buys: 6, sells: 0 } } })]);
      _gtReset();
      assert.deepEqual((await topPool("bsc", FID))?.market?.txns["6h"], { buys: 3, sells: 0 });
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  test("⚠️ a pool where the token is the QUOTE prices nothing — those are a stranger's figures", async () => {
    // $BTC was published as $LTC this way. `base_token_price_usd` on such a
    // pool is the OTHER token's price.
    _gtReset();
    serve([fidPool({}, {
      base_token: { data: { id: "bsc_0xSomebodyElse", type: "token" } },
      quote_token: { data: { id: `bsc_${FID.toLowerCase()}`, type: "token" } },
    })]);
    try {
      const top = await topPool("bsc", FID);
      assert.equal(top?.address, POOL, "it is still a market FOR the token, and still the pool to chart");
      assert.equal(top?.market, null);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  test("a pool GeckoTerminal sent no relationships for prices nothing either", async () => {
    // No way to know which side we are: a missing reading is a dash, a
    // stranger's reading is a wrong number.
    _gtReset();
    serve([fidPool({}, null)]);
    try {
      assert.equal((await topPool("bsc", FID))?.market, null);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  test("a pool with no price reads as no reading, never as $0", async () => {
    _gtReset();
    serve([fidPool({ base_token_price_usd: null })]);
    try {
      assert.equal((await topPool("bsc", FID))?.market, null);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  test("the reading comes from the DEEPEST own pool, and a 404 is still an answer", async () => {
    _gtReset();
    const thin = { ...fidPool({ address: "0xthin", reserve_in_usd: "10", base_token_price_usd: "9.99" }), id: "bsc_0xthin" };
    serve([thin, fidPool()]);
    try {
      const top = await topPool("bsc", FID);
      assert.equal(top?.address, POOL);
      assert.equal(top?.market?.priceUsd, 0.0003815985085, "the thin pool's price reached the page");
      serve([], 404);
      assert.equal(await topPool("bsc", FID), null);
      assert.equal(await topPoolAddress("bsc", FID), null);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  test("⚠️ a failed lookup THROWS — 'could not ask' is never cached as 'no pool'", async () => {
    _gtReset();
    serve([], 500);
    try {
      await assert.rejects(() => topPool("bsc", FID), /GeckoTerminal 500/);
    } finally {
      globalThis.fetch = realFetch;
      _gtReset();
    }
  });
}
