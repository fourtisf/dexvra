// The shared GeckoTerminal client. The live failure it was written for: the
// server answered `(GeckoTerminal 429)` and a bare curl from the same box did
// too — the IP was over its quota, and the web app had SIX modules taking turns
// discovering that independently.
import test from "node:test";
import assert from "node:assert/strict";

process.env.GT_MIN_GAP_MS = "0"; // the pacing gap is not what these pin
// Short enough to assert on, long enough that "it waited" is measurable. Read
// at module load, which is why it is set before the import.
process.env.GT_BUDGET_WAIT_MS = "150";
const { _gtReset, gtArmCooldown, gtBackgroundCap, gtBaseFor, gtBudgetRpm, gtFeedCap, gtGet, gtHeadersFor, gtInCooldown, gtSpentThisMinute } = await import("./gt.ts");
const { readFileSync } = await import("node:fs");
/** Read the module's SOURCE. The env knobs are read at load, so the shape of
 *  the knob is what a test can pin without a second module instance. */
const readGt = () => readFileSync("src/lib/providers/gt.ts", "utf8");

const withFetch = async (impl: typeof fetch, fn: () => Promise<void>) => {
  const real = globalThis.fetch;
  globalThis.fetch = impl;
  try {
    await fn();
  } finally {
    globalThis.fetch = real;
  }
};
const reply = (status: number, body: unknown = {}, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

test.beforeEach(_gtReset);

test("an API key switches the base AND sends the header — the only real way past the ceiling", () => {
  // Same variable the bot reads, so one line in the server's env serves both
  // processes on that IP.
  assert.equal(gtBaseFor(""), "https://api.geckoterminal.com/api/v2");
  // ⚠️ A COINGECKO KEY COMES IN TWO TIERS, ON TWO DIFFERENT HOSTS, and this
  // used to know only the paid one. The key an operator will actually obtain
  // first is the FREE Demo key — so "set GECKOTERMINAL_API_KEY" was advice that
  // would have been refused, and the fix for a rate-limited chart would have
  // looked like it changed nothing.
  assert.equal(gtBaseFor("k3y", "", "demo"), "https://api.coingecko.com/api/v3/onchain");
  assert.equal(gtBaseFor("k3y", "", "pro"), "https://pro-api.coingecko.com/api/v3/onchain");
  assert.equal(gtHeadersFor("k3y", "demo")["x-cg-demo-api-key"], "k3y");
  assert.equal(gtHeadersFor("k3y", "pro")["x-cg-pro-api-key"], "k3y");
  // …and never the wrong header for the tier, which is how a good key reads as
  // a bad one.
  assert.ok(!("x-cg-pro-api-key" in gtHeadersFor("k3y", "demo")));
  assert.ok(!("x-cg-demo-api-key" in gtHeadersFor("k3y", "pro")));
  assert.ok(!("x-cg-pro-api-key" in gtHeadersFor("")), "no empty header when there is no key");
  assert.ok(!("x-cg-demo-api-key" in gtHeadersFor("")), "…on either tier");
});

test("an explicit base pins the host and skips the choice", () => {
  assert.equal(gtBaseFor("k3y", "https://gt.internal/v2/"), "https://gt.internal/v2", "trailing slash trimmed");
});

test("a success carries the body and no reason", async () => {
  await withFetch(async () => reply(200, { data: [1] }), async () => {
    const r = await gtGet<{ data: number[] }>("/networks/solana/tokens/x");
    assert.equal(r.ok, true);
    assert.deepEqual(r.body?.data, [1]);
    assert.equal(r.reason, null);
  });
});

test("⚠️ a 429 silences EVERY caller, and the next one makes no request at all", async () => {
  // "Two modules with their own fetch and their own backoff means one of them
  // keeps hammering through a 429 that the other has already noticed" — the
  // bot's client, about two. The web app had six.
  let calls = 0;
  await withFetch(
    async () => {
      calls++;
      return reply(429, {});
    },
    async () => {
      const first = await gtGet("/networks/solana/tokens/a");
      assert.equal(first.status, 429);
      assert.match(first.reason ?? "", /429/);
      assert.equal(gtInCooldown(), true);

      const second = await gtGet("/networks/solana/pools/b/trades");
      assert.equal(second.status, 0, "no request was made");
      assert.match(second.reason ?? "", /cooling down/);
    },
  );
  assert.equal(calls, 1, "one request, not one per caller");
});

test("the cooldown honours Retry-After when GeckoTerminal sends one", async () => {
  await withFetch(async () => reply(429, {}, { "retry-after": "300" }), async () => {
    await gtGet("/x");
  });
  // 300s is far past the 120s default — the upstream's own number wins.
  assert.ok(gtInCooldown(Date.now() + 200_000), "still cooling at +200s");
});

test("a 5xx does NOT arm it — one bad pool must not take the whole site down", async () => {
  // The cooldown is process-wide; a per-request failure says nothing about our
  // quota. 429 is the only status that means "all of you, stop".
  await withFetch(async () => reply(503, {}), async () => {
    const r = await gtGet("/x");
    assert.equal(r.status, 503);
    assert.equal(gtInCooldown(), false);
  });
});

test("a dead socket does not arm it either, and still names the syscall", async () => {
  await withFetch(
    async () => {
      throw Object.assign(new Error("fetch failed"), { cause: { code: "ECONNRESET" } });
    },
    async () => {
      const r = await gtGet("/x");
      assert.equal(r.status, 0);
      assert.match(r.reason ?? "", /fetch failed: ECONNRESET/);
      assert.equal(gtInCooldown(), false, "a timeout is not a rate limit");
    },
  );
});

test("a 404 is an answer, not a silence", async () => {
  await withFetch(async () => reply(404, {}), async () => {
    const r = await gtGet("/x");
    assert.equal(r.status, 404, "callers key their 'not indexed' branch off this");
    assert.equal(gtInCooldown(), false);
  });
});

test("the cooldown only ever extends, never shortens", async () => {
  gtArmCooldown(300_000);
  gtArmCooldown(1000);
  assert.ok(gtInCooldown(Date.now() + 200_000), "a short arm must not cancel a long one");
});

// ── the site's half of one IP's allowance ───────────────────────────────────
//
// The bot's client was cut to 15/min so the two processes on this box would ADD
// UP to the ~30/min ceiling. The site never got its half — a 120ms floor is
// ~500/min, i.e. no budget at all — so the bot held politely to fifteen while
// the site took whatever it liked, and both of them ate the 429. A split one
// side observes is not a split.

test("under budget, nothing is held back", async () => {
  let hits = 0;
  await withFetch(async () => { hits++; return reply(200, { ok: 1 }); }, async () => {
    assert.equal((await gtGet("/x")).ok, true);
    assert.equal((await gtGet("/y")).ok, true);
  });
  assert.equal(hits, 2);
  assert.equal(gtSpentThisMinute(), 2, "a request that went out takes exactly one slot");
});

test("⚠️ the budget PACES — a request past it waits for the slot that is coming, and is served", async () => {
  // A refusal would blank a chart the moment a board rebuild used the minute's
  // allowance. Waiting is the point: a chart that draws a second late beats one
  // that does not draw.
  //
  // ⚠️ THE BUDGET IS READ, NOT WRITTEN DOWN HERE. This used to hardcode 15 —
  // half of a ~30/min ceiling nobody had checked — and GeckoTerminal's own API
  // page says the free tier is 10. A test that repeats a wrong constant fails
  // for the right change, which is what it just did.
  const budget = gtBudgetRpm();
  let hits = 0;
  let over: Awaited<ReturnType<typeof gtGet>> | null = null;
  let paced: Awaited<ReturnType<typeof gtGet>> | null = null;
  let waited = 0;
  await withFetch(async () => { hits++; return reply(200, { ok: 1 }); }, async () => {
    for (let i = 0; i < budget; i++) assert.equal((await gtGet(`/p${i}`)).ok, true);
    // No slot frees for a minute: this one cannot be served inside any wait.
    over = await gtGet(`/p${budget}`);
    assert.equal(hits, budget, "the request past the budget must not have been made");
    // …and now the window is about to roll: a slot frees ~90ms from now, inside
    // the 150ms this suite allows. THAT request waits, and is served.
    const w = (globalThis as unknown as { __dexvraGt: { sent: number[] } }).__dexvraGt.sent;
    for (let i = 0; i < w.length; i++) w[i] = Date.now() - 60_000 + 90;
    const t0 = Date.now();
    paced = await gtGet(`/p${budget + 1}`);
    waited = Date.now() - t0;
  });
  assert.equal(paced!.ok, true, "a request whose slot frees inside its wait must be served, not refused");
  assert.ok(waited >= 60, `it must actually wait for the slot, waited ${waited}ms`);
  assert.equal(over!.ok, false);
  // ⚠️ status 0 is "we did not ask" — the same answer the cooldown gives, which
  // every caller already reads as "could not ask" rather than "nothing there".
  assert.equal(over!.status, 0);
  assert.match(over!.reason ?? "", /budget/i);
  // Our own pacing must never be reported as the upstream's refusal: that sends
  // an operator to check a service that is perfectly healthy, and reads as a
  // fact about the quota rather than about us.
  assert.doesNotMatch(over!.reason ?? "", /429/);
  assert.match(over!.reason ?? "", /GT_MAX_RPM|GECKOTERMINAL_API_KEY/, "the refusal names the knob that lifts it");
});

test("⚠️ a caller with a second source takes a free slot and NEVER queues for one", async () => {
  // `slot()` is serialised process-wide, so a wait is charged to everything
  // behind it, not to the waiter. One board refresh is ~19 chunks against a
  // 5/min budget: ~14 of them queued the full wait for a slot that was never
  // coming, and a token page's chart request sat behind all of it. A caller
  // that has DexScreener behind it loses nothing by leaving at once — that is
  // where those tokens were going three seconds later anyway.
  const budget = gtBudgetRpm();
  let hits = 0;
  await withFetch(async () => { hits++; return reply(200, { ok: 1 }); }, async () => {
    // a free slot is still TAKEN — this is not "skip GeckoTerminal"
    const first = await gtGet("/free", undefined, { waitMs: 0 });
    assert.equal(first.ok, true, "a free slot must still be used");
    for (let i = 1; i < budget; i++) assert.equal((await gtGet(`/q${i}`)).ok, true);

    const t0 = Date.now();
    const over = await gtGet("/over", undefined, { waitMs: 0 });
    const waited = Date.now() - t0;
    assert.equal(over.ok, false);
    assert.equal(over.status, 0, "the same 'we did not ask' every caller already reads");
    assert.match(over.reason ?? "", /budget/i);
    assert.ok(waited < 100, `it queued for ${waited}ms — the whole point is that it does not`);
  });
  assert.equal(hits, budget, "and nothing extra was sent");
});

test("waitMs defaults to the shared budget wait — an omitted option may not silently mean 0", () => {
  // The GT-ONLY chains depend on the wait: for them it is the difference
  // between a priced row and a dash, and they are the reason the scheduler
  // orders the cycle at all.
  const src = readGt();
  assert.match(src, /Number\.isFinite\(opts\?\.waitMs\) \? Math\.max\(0, opts!\.waitMs!\) : BUDGET_WAIT_MS/);
});

test("the board asks for the no-queue slot on covered chains ONLY, off the same map the scheduler reads", () => {
  const src = readFileSync("src/lib/providers/geckoterminal.ts", "utf8").replace(/^\s*(?:\/\/|\*|\/\*).*$/gm, "");
  // A covered chain does not queue — UNLESS the caller says this chunk has no
  // second source (`opts.wait`, the GT-only TOKEN pass). geckoterminal.test.ts
  // drives both halves against a spent budget; this pins that the decision is
  // read off `dsCovers`, the scheduler's own map.
  assert.match(src, /const waitMs = opts\.wait \|\| !dsCovers\(chainId\) \? undefined : 0;/,
    "the board either queues for everything or for nothing");
  assert.match(src, /waitMs === undefined \? \{ lane: "background" \} : \{ waitMs, lane: "background" \}/, "…and it reaches the request, in the background lane");
  // A second list of "which chains DexScreener covers" is how two of them end
  // up disagreeing; dsCovers is the one owner and partitionByFallback reads it.
  assert.doesNotMatch(src, /dexscreener:\s*(?:null|")/, "geckoterminal.ts is keeping its own coverage list");
});

test("the budget is a ROLLING window, not a per-minute bucket", async () => {
  // A bucket lets 15 requests go at :59 and 15 more at :00 — the burst the
  // ceiling actually punishes.
  const src = readGt();
  assert.match(src, /gtSpentThisMinute/, "the window is measured, not counted per calendar minute");
  assert.match(src, /at - 60_000/);
  assert.doesNotMatch(src, /getMinutes\(\)/);
});

test("GT_MAX_RPM is READ from the env and 0 turns it off — the escape hatch a Pro key needs", () => {
  const src = readGt();
  assert.match(src, /num\(process\.env\.GT_MAX_RPM, Math\.max\(1, Math\.floor\(FREE_CEILING_RPM \/ 2\)\), 0\)/,
    "the default is DERIVED from the ceiling, never a second copy of the number");
  // 0 means no budget check at all: a full window may only refuse while MAX_RPM > 0
  assert.match(src, /if \(MAX_RPM > 0 && gtSpentThisMinute\(at\) >= cap\) return false;/);
});

test("⚠️ this process takes HALF the IP's allowance, because the bot suite takes the other", () => {
  // The two budgets have to ADD UP TO the ceiling. They used to add up to three
  // times it — 15 here and 15 in the bot, against a documented 10 — so the
  // "GeckoTerminal is rate limited" the token page kept showing was ours.
  const src = readGt();
  assert.match(src, /num\(process\.env\.GT_FREE_CEILING_RPM, 10, 1\)/,
    "the free ceiling is 10/min per geckoterminal.com/dex-api, and overridable");
  assert.ok(gtBudgetRpm() * 2 <= 10, `two halves must fit the ceiling, got ${gtBudgetRpm()} each`);
});

test("the boot line PRINTS the budget — a split nobody can read is how this one stayed missing", () => {
  const src = readGt();
  const banner = src.slice(src.indexOf("export function gtBanner"));
  assert.match(banner, /budget \$\{MAX_RPM/, "the banner must state the budget in force");
});

test("⚠️ the board cannot spend the slots a token page is waiting on", async () => {
  // "mengapa buy and sale not works": the trade list has ONE free source, and
  // the board's background refresh took every slot of the minute first, so the
  // visitor's request queued behind it and gave up.
  const budget = gtBudgetRpm(), bg = gtBackgroundCap();
  assert.ok(bg >= 1 && bg < budget, `the background lane has a smaller cap (${bg} of ${budget})`);
  let hits = 0;
  await withFetch(async () => { hits++; return reply(200, { ok: 1 }); }, async () => {
    for (let i = 0; i < bg; i++) assert.equal((await gtGet(`/bg${i}`, undefined, { waitMs: 0, lane: "background" })).ok, true);
    const starved = await gtGet("/bg-over", undefined, { waitMs: 0, lane: "background" });
    assert.equal(starved.ok, false, "background stops at its cap");
    assert.equal(starved.status, 0);
    for (let i = bg; i < budget; i++) assert.equal((await gtGet(`/page${i}`)).ok, true, "a page request still finds a reserved slot");
  });
  assert.equal(hits, budget, "the whole budget is used, and no more");
});

/** The rolling window the budget is counted in — module state on globalThis. */
const windowOf = () => (globalThis as unknown as { __dexvraGt: { sent: number[] } }).__dexvraGt.sent;
/** Age every request in the window so it falls out `ms` from now. */
const expireIn = (ms: number, from = 0, to = windowOf().length) => {
  const w = windowOf();
  for (let i = from; i < to; i++) w[i] = Date.now() - 60_000 + ms;
};

test("⚠️ a background caller WAITING for its cap does not hold up a page request", async () => {
  // The wait used to happen inside the one serialised queue, so a caller
  // waiting for a slot held every caller behind it for the whole wait.
  const bg = gtBackgroundCap();
  await withFetch(async () => reply(200, { ok: 1 }), async () => {
    for (let i = 0; i < bg; i++) await gtGet(`/bg${i}`, undefined, { waitMs: 0, lane: "background" });
    // Its slot frees in 150ms, inside its 1s wait — so it really is waiting.
    expireIn(150);
    const waiting = gtGet("/bg-wait", undefined, { waitMs: 1000, lane: "background" });
    await new Promise((r) => setTimeout(r, 5));
    const t0 = Date.now();
    const page = await gtGet("/page");
    assert.equal(page.ok, true);
    assert.ok(Date.now() - t0 < 60, `the page request waited ${Date.now() - t0}ms behind a background waiter`);
    assert.equal((await waiting).ok, true, "the background waiter gets the slot it waited for");
  });
});

test("⚠️ a wait that cannot succeed is not waited", async () => {
  // The window only empties by AGE. With every slot taken a moment ago, none
  // frees for a minute — and sleeping to the deadline bought the same refusal
  // three seconds later, on every over-budget request and on the cold board.
  const budget = gtBudgetRpm();
  await withFetch(async () => reply(200, { ok: 1 }), async () => {
    for (let i = 0; i < budget; i++) await gtGet(`/fill${i}`);
    const t0 = Date.now();
    const r = await gtGet("/late", undefined, { waitMs: 2000 });
    const took = Date.now() - t0;
    assert.equal(r.ok, false);
    assert.equal(r.status, 0, "still 'could not ask', never an answer");
    assert.ok(took < 500, `it slept ${took}ms for a slot that could not come inside its 2s wait`);
  });
});

test("…but a slot that DOES free inside the wait is still waited for", async () => {
  const budget = gtBudgetRpm();
  await withFetch(async () => reply(200, { ok: 1 }), async () => {
    for (let i = 0; i < budget; i++) await gtGet(`/fill${i}`);
    expireIn(150); // the whole window falls out 150ms from now
    const t0 = Date.now();
    const r = await gtGet("/soon", undefined, { waitMs: 2000 });
    const took = Date.now() - t0;
    assert.equal(r.ok, true, "the request gave up on a slot that was about to free");
    assert.ok(took >= 100 && took < 1500, `it took ${took}ms — the slot frees at ~150ms`);
  });
});

test("⚠️ a smaller lane needs MORE than the oldest request to go", async () => {
  // Three requests in the window and a background cap of two: the first expiry
  // leaves two, which is still no slot for the background lane. Waiting on the
  // OLDEST one sleeps for nothing; it is the second-oldest that decides.
  const bg = gtBackgroundCap();
  assert.ok(gtBudgetRpm() > bg, "precondition: the page lane is wider than the background one");
  await withFetch(async () => reply(200, { ok: 1 }), async () => {
    for (let i = 0; i < bg + 1; i++) await gtGet(`/page${i}`); // bg + 1 requests, all fresh
    expireIn(300, 0, 1); // only the OLDEST falls out soon
    const t0 = Date.now();
    const r = await gtGet("/bg", undefined, { waitMs: 2000, lane: "background" });
    const took = Date.now() - t0;
    assert.equal(r.ok, false);
    assert.ok(took < 200, `it waited ${took}ms on an expiry that could not give it a slot`);

    // …and when ENOUGH of them are about to go, it waits and gets one.
    expireIn(150, 0, 2);
    const t1 = Date.now();
    const got = await gtGet("/bg2", undefined, { waitMs: 2000, lane: "background" });
    assert.equal(got.ok, true);
    assert.ok(Date.now() - t1 >= 100, "it did not wait for the second expiry");
  });
});

test("⚠️ the trades feed cannot take the slot a chart is waiting for", async () => {
  // "price mc ada skrg chart candle yg tidak ada": the trade list is POLLED for
  // as long as a token page is open, so it kept the rolling window full and the
  // page's own candle request waited its three seconds and gave up.
  const budget = gtBudgetRpm(), feed = gtFeedCap(), bg = gtBackgroundCap();
  assert.ok(feed < budget, `the feed lane stops short of the budget (${feed} of ${budget})`);
  assert.ok(feed >= bg, "a visitor's feed never ranks under the board's background work");
  let hits = 0;
  await withFetch(async () => { hits++; return reply(200, { ok: 1 }); }, async () => {
    for (let i = 0; i < feed; i++) assert.equal((await gtGet(`/trades${i}`, undefined, { waitMs: 0, lane: "feed" })).ok, true);
    const held = await gtGet("/trades-over", undefined, { waitMs: 0, lane: "feed" });
    assert.equal(held.ok, false, "the feed stops at its cap");
    assert.equal(held.status, 0, "…as 'could not ask', never as an answer about the pool");
    for (let i = feed; i < budget; i++) assert.equal((await gtGet(`/ohlcv${i}`)).ok, true, "a chart still finds its slot");
  });
  assert.equal(hits, budget, "the whole budget is used, and no more");
});

test("the feed lane is the trade list's alone — a chart and a pool lookup use the whole budget", () => {
  const strip = (p: string) => readFileSync(p, "utf8").replace(/^\s*(?:\/\/|\*|\/\*).*$/gm, "");
  assert.match(strip("src/app/api/trades/route.ts"), /\{ lane: "feed" \}/, "the polled trade list is not in the feed lane");
  for (const p of ["src/app/api/ohlcv/route.ts", "src/lib/providers/gtPool.ts", "src/app/api/token-preview/route.ts"])
    assert.doesNotMatch(strip(p), /lane: "feed"/, `${p} must not be held back behind a chart's reserve`);
  // The reserve is a knob with a default of ONE: the trade list has no second
  // source either, so this keeps the last slot back and no more.
  assert.match(readGt(), /num\(process\.env\.GT_CHART_RESERVE, 1, 0\)/);
});

test("⚠️ a chart reserve set too high never ranks a visitor's feed under the board", async () => {
  // The knobs are read at load, so a second module instance is the only way to
  // drive one. A reserve larger than the whole budget must leave the feed lane
  // at the background cap — never below it, and never at zero.
  process.env.GT_CHART_RESERVE = "99";
  try {
    const hi = await import("./gt.ts?chart-reserve-high");
    assert.equal(hi.gtFeedCap(), hi.gtBackgroundCap());
    assert.ok(hi.gtFeedCap() >= 1);
  } finally {
    delete process.env.GT_CHART_RESERVE;
  }
});

test("only callers nobody is waiting on are in the background lane", () => {
  const strip = (p: string) => readFileSync(p, "utf8").replace(/^\s*(?:\/\/|\*|\/\*).*$/gm, "");
  for (const p of ["src/lib/providers/geckoterminal.ts", "src/lib/providers/tokenLogo.ts", "src/lib/providers/holders.ts"])
    assert.match(strip(p), /lane: "background"/, `${p} is background work`);
  for (const p of ["src/app/api/trades/route.ts", "src/app/api/ohlcv/route.ts", "src/lib/providers/gtPool.ts", "src/app/api/token-preview/route.ts"])
    assert.doesNotMatch(strip(p), /lane: "background"/, `${p} serves a visitor who is waiting`);
});
