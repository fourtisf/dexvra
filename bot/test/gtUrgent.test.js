// "$FID — Market cap: TBA · Liquidity: — · Price: TBA", to 11,088 subscribers,
// over a token GeckoTerminal was pricing at $0.000382 on a $3.8K cap in the
// same minute (and which GMGN showed with its price, its cap and its LP).
//
// Nothing was down. The token's pool is a PancakeSwap Infinity CLMM, which
// DexScreener does not index — `latest/dex/tokens/<address>` answers
// `{"pairs":null}` — so GeckoTerminal was the paid post's ONLY source. And that
// one read:
//
//   • queued at BACKGROUND priority, behind every timer job on the box, in a
//     queue released once every twelve seconds on the keyless budget;
//   • had a 4.4s slice to be answered in;
//   • was ABANDONED when the slice ran out, and the next attempt queued a
//     second request behind the first instead of reading it.
//
// Three attempts, three requests, not one of them ever looked at.
const path = require("node:path");
const os = require("node:os");
const fss = require("node:fs");
process.env.BOT_DATA_DIR = fss.mkdtempSync(path.join(os.tmpdir(), "dexvra-gturgent-"));
// A real pacing gap, so "who goes first" is an observable order rather than a
// race — but a short one, because one test fills the whole queue.
process.env.GT_MAX_RPM = "3000";
// Short enough to drive an attempt that gives up, long enough to be real.
process.env.MARKET_BUDGET_MS = "2000";

const test = require("node:test");
const assert = require("node:assert");
const gt = require("../src/group/gtPairs");
const market = require("../src/marketdata");

const FID = "0x60fabB10244037718b907De9ec7E17A622A8B482";
const POOL = "0x8bfd410a022ab4f758e217f55b33899b7d06fba2d76c6232e55bcd80bf733263";
// GeckoTerminal's own answer for the token, captured from the API.
const GT_FID = {
  data: {
    id: `bsc_${FID.toLowerCase()}`,
    type: "token",
    attributes: {
      address: FID.toLowerCase(), name: "FIDURIS", symbol: "FID", decimals: 18,
      image_url: "https://assets.geckoterminal.com/5jk53mirt7bcoq3mvq0wze6zg81l",
      price_usd: "0.0003815985085", fdv_usd: "3815.9850853227", market_cap_usd: null,
      total_reserve_in_usd: "536.92516116945", volume_usd: { h24: "39.8085460059" },
    },
    relationships: { top_pools: { data: [{ id: `bsc_${POOL}`, type: "pool" }] } },
  },
  included: [{
    id: `bsc_${POOL}`,
    type: "pool",
    attributes: {
      address: POOL, name: "FID / BNB 0.168%", base_token_price_usd: "0.000381598508532268",
      reserve_in_usd: "1128.6781", fdv_usd: "3815.985085", market_cap_usd: null,
      price_change_percentage: { h1: "0", h6: "0", h24: "3.505" },
      volume_usd: { h24: "39.8085460059" },
      transactions: { h24: { buys: 6, sells: 0 } },
    },
    relationships: {
      base_token: { data: { id: `bsc_${FID.toLowerCase()}`, type: "token" } },
      quote_token: { data: { id: "bsc_0x0000000000000000000000000000000000000000", type: "token" } },
    },
  }],
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** The pacing gap in force, read back from the queue rather than retyped. */
const GAP_MS = Math.ceil(60000 / gt.gtPressure().rpm);
const json = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body, text: async () => JSON.stringify(body) });

/**
 * DexScreener has no pair (what it really answers for this token); GeckoTerminal
 * answers `gtAnswer()` after `gtDelayMs`. Everything else — the launchpad
 * registry's hosts — is a fast 404.
 */
function stubWorld({ gtDelayMs = 0, gtAnswer = () => json(GT_FID) } = {}) {
  const orig = global.fetch;
  const calls = { gt: 0, ds: 0, other: 0 };
  global.fetch = async (url) => {
    const u = String(url);
    if (u.includes("geckoterminal") || u.includes("coingecko.com/api/v3/onchain")) {
      calls.gt++;
      if (gtDelayMs) await sleep(gtDelayMs);
      return gtAnswer(calls.gt);
    }
    if (u.includes("dexscreener")) {
      calls.ds++;
      return json(u.includes("/latest/dex/tokens/") ? { pairs: null } : []);
    }
    calls.other++;
    return json({}, 404);
  };
  return { calls, restore: () => (global.fetch = orig) };
}

/** Which tiers `gtSlot` was asked for, in order — the real queue still runs. */
function spySlots() {
  const orig = gt.gtSlot;
  const seen = [];
  gt.gtSlot = (p) => {
    seen.push(p);
    return orig(p);
  };
  return { seen, restore: () => (gt.gtSlot = orig) };
}

const memoOn = () => (process.env.GT_ANSWER_TTL_MS = "");
const memoOff = () => (process.env.GT_ANSWER_TTL_MS = "0");
test.beforeEach(() => {
  market._resetGtAnswers();
  memoOff(); // what the runner pins; each test that wants the memory says so
});

// ── the queue ────────────────────────────────────────────────────────────────

test("⚠️ an URGENT request goes ahead of the trades feed AND of every timer job", async () => {
  const order = [];
  const held = [];
  for (let i = 0; i < 4; i++) held.push(gt.gtSlot(gt.PRIO_BACKGROUND).then(() => order.push("bg")));
  for (let i = 0; i < 2; i++) held.push(gt.gtSlot(gt.PRIO_REALTIME).then(() => order.push("rt")));
  // Queued LAST, behind six requests.
  held.push(gt.gtSlot(gt.PRIO_URGENT).then(() => order.push("urgent")));
  await Promise.all(held);
  assert.ok(order.indexOf("urgent") <= 1, `the paid read stood in line: ${order.join(",")}`);
  assert.ok(order.indexOf("urgent") < order.indexOf("rt"), "it went behind the trades feed");
  assert.ok(order.lastIndexOf("rt") < order.indexOf("bg", 1) || order.indexOf("bg") === 0, `realtime no longer precedes background: ${order.join(",")}`);
});

test("it is a PLACE in the queue, never a way around the pacing", async () => {
  // The budget is counted per IP and shared with the website; an urgent
  // request that skipped the gap would be the 429 that pauses buy alerts.
  await gt.gtSlot(gt.PRIO_BACKGROUND); // takes the free slot
  const t0 = Date.now();
  await gt.gtSlot(gt.PRIO_URGENT);
  const waited = Date.now() - t0;
  assert.ok(waited >= GAP_MS * 0.7, `an urgent request fired inside the pacing gap (${waited}ms of ${GAP_MS}ms)`);
});

test("an unknown tier is BACKGROUND — never read as a faster one", async () => {
  const order = [];
  const held = [
    gt.gtSlot(gt.PRIO_BACKGROUND).then(() => order.push("first")),
    gt.gtSlot(-99).then(() => order.push("bogus")),
    gt.gtSlot(gt.PRIO_REALTIME).then(() => order.push("rt")),
  ];
  await Promise.all(held);
  assert.ok(order.indexOf("rt") < order.indexOf("bogus"), `a made-up tier jumped the queue: ${order.join(",")}`);
});

test("⚠️ a saturated queue refuses TIMER work and still takes the paid read", async () => {
  // 200 queued background requests are exactly when the one paid read most
  // needs the front. The ceiling stops a rate limit becoming a memory leak; an
  // urgent request is one per order and is not what fills it.
  const held = [];
  for (let i = 0; i < 230; i++) held.push(gt.gtSlot(gt.PRIO_BACKGROUND).catch(() => "refused"));
  const urgent = gt.gtSlot(gt.PRIO_URGENT).then(() => "served", () => "refused");
  assert.strictEqual(await urgent, "served", "the paid read was refused because timer jobs filled the queue");
  const results = await Promise.all(held);
  assert.ok(results.includes("refused"), "the ceiling no longer binds background work");
});

test("…but 'never refused by timer work' is not 'unbounded'", async () => {
  await gt.gtSlot(gt.PRIO_BACKGROUND);
  const held = [];
  for (let i = 0; i < 40; i++) held.push(gt.gtSlot(gt.PRIO_URGENT).then(() => "served", () => "refused"));
  const results = await Promise.all(held);
  assert.ok(results.includes("refused"), "a caller marking everything urgent would BE the queue");
  assert.ok(results.filter((r) => r === "served").length >= 20);
});

// ── the reader ───────────────────────────────────────────────────────────────

test("a read marked urgent queues at the FRONT; an ordinary one does not", async () => {
  const world = stubWorld();
  const slots = spySlots();
  try {
    await market.fetchMarket("bsc", FID, { cheap: true, need: ["priceUsd", "mcap", "liq"], urgent: true });
    assert.deepStrictEqual(slots.seen, [gt.PRIO_URGENT]);
    slots.seen.length = 0;
    await market.fetchMarket("bsc", "0x1111111111111111111111111111111111111111", { cheap: true });
    assert.deepStrictEqual(slots.seen, [gt.PRIO_BACKGROUND], "a timer job was handed the front of the queue");
  } finally {
    slots.restore();
    world.restore();
  }
});

test("GeckoTerminal alone prices the token DexScreener does not carry — the figures the post prints", async () => {
  const world = stubWorld();
  try {
    const m = await market.fetchMarket("bsc", FID, { cheap: true, need: ["priceUsd", "mcap", "liq"], urgent: true });
    assert.ok(world.calls.ds >= 1, "DexScreener is still asked first");
    assert.strictEqual(m.priceUsd, 0.0003815985085);
    assert.strictEqual(m.mcap, 3815.9850853227, "an unverified cap is null on GT — the FDV stands in");
    assert.strictEqual(m.liq, 1128.6781, "both sides of the pool, the figure GMGN prints");
  } finally {
    world.restore();
  }
});

test("⚠️ a retry JOINS the request in flight — three attempts are not three requests", async () => {
  const world = stubWorld({ gtDelayMs: 400 });
  try {
    const a = market._fetchGT("bsc", FID, { urgent: true });
    const b = market._fetchGT("bsc", FID, { urgent: true });
    const c = market._fetchGT("bsc", FID, { urgent: true });
    const [x, y, z] = await Promise.all([a, b, c]);
    assert.strictEqual(world.calls.gt, 1, "each attempt queued its own request and abandoned the last");
    assert.strictEqual(x.priceUsd, 0.0003815985085);
    assert.strictEqual(y, x);
    assert.strictEqual(z, x);
  } finally {
    world.restore();
  }
});

test("⚠️ an urgent caller never joins a BACKGROUND request — that one may be minutes from the front", async () => {
  const world = stubWorld({ gtDelayMs: 200 });
  const slots = spySlots();
  try {
    const bg = market._fetchGT("bsc", FID); // a timer job got there first
    const paid = market._fetchGT("bsc", FID, { urgent: true });
    await Promise.all([bg, paid]);
    assert.deepStrictEqual(slots.seen, [gt.PRIO_BACKGROUND, gt.PRIO_URGENT], "the paid read was parked behind a timer job's request");
    assert.strictEqual(world.calls.gt, 2);
    // …while a timer job may ride a request a person already paid the wait for.
    market._resetGtAnswers();
    slots.seen.length = 0;
    world.calls.gt = 0;
    await Promise.all([market._fetchGT("bsc", FID, { urgent: true }), market._fetchGT("bsc", FID)]);
    assert.strictEqual(world.calls.gt, 1, "a background read re-asked what was already in flight");
    assert.deepStrictEqual(slots.seen, [gt.PRIO_URGENT]);
  } finally {
    slots.restore();
    world.restore();
  }
});

test("an ANSWER is kept for the attempt that follows; blank means ON", async () => {
  memoOn();
  assert.strictEqual(market._gtAnswerTtlMs(), market.GT_ANSWER_TTL_DEFAULT_MS, "a bare GT_ANSWER_TTL_MS= switched the memory off — Number('') is 0");
  const world = stubWorld();
  try {
    const first = await market._fetchGT("bsc", FID, { urgent: true });
    const again = await market._fetchGT("bsc", FID, { urgent: true });
    assert.strictEqual(world.calls.gt, 1, "an answer that had just landed was thrown away and re-asked");
    assert.strictEqual(again, first);
    memoOff();
    await market._fetchGT("bsc", FID, { urgent: true });
    assert.strictEqual(world.calls.gt, 2, "an explicit 0 must still switch it off");
  } finally {
    world.restore();
  }
});

test("⚠️ only an ANSWER is remembered — 'could not ask' is never the verdict for the retry behind it", async () => {
  memoOn();
  // First request: GeckoTerminal answers 500. The retry must ASK AGAIN.
  const world = stubWorld({ gtAnswer: (n) => (n === 1 ? json({}, 500) : json(GT_FID)) });
  try {
    assert.strictEqual(await market._fetchGT("bsc", FID, { urgent: true }), null);
    const second = await market._fetchGT("bsc", FID, { urgent: true });
    assert.strictEqual(world.calls.gt, 2, "a refused request was remembered as 'GeckoTerminal has nothing'");
    assert.strictEqual(second.priceUsd, 0.0003815985085);
  } finally {
    world.restore();
  }
});

// ── the paid post, end to end ────────────────────────────────────────────────

test("⚠️ THE REPORTED POST: GeckoTerminal answers AFTER the first attempt gave up — and the post still carries its figures", async () => {
  // The first attempt's GeckoTerminal slice is 1.1s here (55% of the budget);
  // the answer takes 1.5s. On the old code that answer was abandoned, the
  // second attempt queued a new request, abandoned that one too, and the post
  // went out as TBA having paid for GeckoTerminal's answer three times.
  memoOn();
  const world = stubWorld({ gtDelayMs: 1500 });
  const fulfillment = require("../src/fulfillment");
  try {
    const r = await fulfillment._readPostMarket("bsc", FID, "listing");
    assert.ok(r.live, `the post would publish TBA (${r.why})`);
    assert.strictEqual(r.live.priceUsd, 0.0003815985085);
    assert.strictEqual(r.live.mcap, 3815.9850853227);
    assert.strictEqual(r.live.liq, 1128.6781);
    assert.strictEqual(r.why, null, "a read that ended priced carries no stale reason");
    assert.strictEqual(world.calls.gt, 1, `GeckoTerminal was asked ${world.calls.gt} times for one answer`);
    assert.ok(r.attempts >= 2, "this fixture no longer makes the first attempt give up — it proves nothing");
  } finally {
    world.restore();
  }
});

test("the post's read and the listing form's read are the ONLY urgent ones", () => {
  // The front is only the front while almost nothing stands in it: a pipeline
  // on a timer that marked itself urgent would put the paid read back in line.
  const code = (f) => fss.readFileSync(path.join(__dirname, "..", "src", f), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const post = code("fulfillment.js");
  const i = post.indexOf("const POST_MARKET = {");
  assert.ok(i > 0, "POST_MARKET moved — this test is asserting nothing");
  assert.match(post.slice(i, post.indexOf("};", i)), /urgent: true/, "the paid post is a timer job again");
  const form = code(path.join("handlers", "listing.js"));
  assert.match(form, /const FORM_MARKET = \{ urgent: true \};/);
  assert.match(form, /_lookups\.fetchMarket\(f\.chain, input, FORM_MARKET\)/, "the form's lookup went back to the background queue");

  const walk = (dir) => fss.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(path.join(dir, e.name)) : e.name.endsWith(".js") ? [path.join(dir, e.name)] : []);
  const root = path.join(__dirname, "..", "src");
  const using = (re) => walk(root)
    .filter((f) => re.test(code(path.relative(root, f))))
    .map((f) => path.relative(root, f).split(path.sep).join("/"))
    .sort();
  // WHO ASKS for the front: exactly the two reads a person is waiting on.
  // ⚠️ Counted apart from who IMPLEMENTS it. The first cut matched either
  // spelling in one list, so `marketdata.js` was on it for naming the tier —
  // and a `fetchPrice` marked urgent (every pump-checker poll, every three
  // minutes, for every listing) would have left the list unchanged.
  assert.deepStrictEqual(
    using(/urgent:\s*true/),
    ["fulfillment.js", "handlers/listing.js"],
    "something new is jumping the GeckoTerminal queue — a person must be waiting on it, or it does not belong there",
  );
  assert.deepStrictEqual(using(/PRIO_URGENT/), ["group/gtPairs.js", "marketdata.js"], "a second module is reaching for the urgent tier directly");
});
