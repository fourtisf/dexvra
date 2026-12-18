// A listed token blank on dexvra.io while a source prices it — WATCHED.
//
// "$FID" sat on the site as PRICE $0 · MCAP $0 · LIQUIDITY $0 for ten hours
// while GeckoTerminal priced it, and the detector was the operator opening the
// page. It was the third different cause of that one symptom (a chain losing
// the budget race, a registry entry over a code path that could not reach it, a
// token with no second source), and a fourth will turn up. So the symptom is
// watched, with the bot's own readers, on a timer.
const path = require("node:path");
const os = require("node:os");
const fss = require("node:fs");
process.env.BOT_DATA_DIR = fss.mkdtempSync(path.join(os.tmpdir(), "dexvra-siteprices-"));

const test = require("node:test");
const assert = require("node:assert");
const w = require("../src/services/sitePriceWatch");

const FID = "0x60fabB10244037718b907De9ec7E17A622A8B482";
const MIN = 60_000;
const T0 = 1_800_000_000_000;

const row = (over = {}) => ({ chain: "bsc", address: FID, symbol: "$FID", source: "seed", listedMinutesAgo: 600, priceUsd: 0, ...over });
const board = (tokens, live = true) => ({ live, tokens });
// The watch's own key rule: a 0x address folds, a base58 mint does not.
const key = (t) => `${t.chain}:${/^0x/i.test(t.address) ? t.address.toLowerCase() : t.address}`;
const priced = (t, price = 0.0003816) => new Map([[key(t), { price }]]);
const nothing = (t) => new Map([[key(t), { price: null }]]);
const none = new Map();

/** Walk the pure core through a list of [minutesFromStart, board, looked]. */
function walk(steps, state = w.emptyState()) {
  const said = [];
  for (const [min, b, looked] of steps) {
    const r = w.evaluate(state, b, looked, T0 + min * MIN);
    state = r.state;
    for (const a of r.alerts) said.push({ at: min, kind: a.kind, html: a.html });
  }
  return { state, said };
}

// ── what counts as blank ─────────────────────────────────────────────────────

test("a row the site has NO reading for is blank; a live row, and one just listed, are not", () => {
  assert.strictEqual(w.isBlank(row()), true);
  assert.strictEqual(w.isBlank(row({ source: "live" })), false, "a priced row was put under suspicion");
  // The site prices a new listing within a cycle or two — give it the grace.
  assert.strictEqual(w.isBlank(row({ listedMinutesAgo: 5 })), false, "a listing five minutes old paged as a fault");
  assert.strictEqual(w.isBlank(row({ listedMinutesAgo: w.GRACE_MS / MIN })), true);
  // A row with no clock must not be exempt for ever.
  assert.strictEqual(w.isBlank(row({ listedMinutesAgo: undefined })), true);
  assert.strictEqual(w.isBlank(null), false);
  assert.strictEqual(w.isBlank({ source: "seed" }), false, "a row with no address cannot be looked up");
});

// ── the alert ────────────────────────────────────────────────────────────────

test("⚠️ THE REPORTED STATE PAGES: blank on the site, priced by a source — after a second look and the grace", () => {
  const t = row();
  const { said } = walk([
    [0, board([t]), priced(t)],
    [10, board([t]), priced(t)],
    [20, board([t]), priced(t)],
  ]);
  assert.strictEqual(said.length, 1, `expected one page, got ${said.map((s) => `${s.at}:${s.kind}`).join(", ") || "none"}`);
  assert.strictEqual(said[0].at, 20, "it paged before the row had been blank for the grace period");
  assert.strictEqual(said[0].kind, "blank");
  assert.match(said[0].html, /\$FID/);
  assert.match(said[0].html, /\(bsc\)/);
  assert.match(said[0].html, /\$0\.0003816/, "the price the source has is the proof — and it is not in the alert");
  assert.doesNotMatch(said[0].html, /\$\$FID/, "the ticker carries two dollar signs");
});

test("the check it names carries the REAL chain — never a blank to fill in", () => {
  const a = row();
  const b = row({ chain: "solana", address: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", symbol: "BONK" });
  const looked = new Map([[key(a), { price: 1 }], [key(b), { price: 2 }]]);
  const { said } = walk([[0, board([a, b]), looked], [30, board([a, b]), looked]]);
  assert.strictEqual(said.length, 1, "two tokens in one sweep are one alert");
  assert.match(said[0].html, /npm run market:check -- bsc</);
  assert.match(said[0].html, /npm run market:check -- solana</);
  assert.doesNotMatch(said[0].html, /&lt;[a-z]+&gt;|<chain>|CHAIN_HERE/i, "a placeholder reached an operator");
});

test("ONE look is a race, not a fault — it takes a second look to page", () => {
  const t = row();
  const { said } = walk([[0, board([t]), priced(t)], [30, board([t]), none], [60, board([t]), none]]);
  assert.deepStrictEqual(said, [], "one reading against one blank cycle paged");
});

test("a token NO source prices is the site being honest — it never pages", () => {
  const t = row();
  const { said } = walk([[0, board([t]), nothing(t)], [30, board([t]), nothing(t)], [600, board([t]), nothing(t)]]);
  assert.deepStrictEqual(said, []);
});

test("⚠️ 'could not ASK' is never a verdict — it neither pages nor clears a suspicion", () => {
  const t = row();
  // Looked up once (priced), then our sources cannot be asked for an hour,
  // then priced again: that is the second look, and it pages.
  const { said } = walk([[0, board([t]), priced(t)], [30, board([t]), none], [60, board([t]), priced(t)]]);
  assert.strictEqual(said.length, 1, "an unanswered lookup reset the suspicion");
  assert.strictEqual(said[0].at, 60);
});

test("sources that ANSWER with nothing close a suspicion an earlier reading opened", () => {
  const t = row();
  const { said, state } = walk([[0, board([t]), priced(t)], [30, board([t]), nothing(t)], [60, board([t]), priced(t)]]);
  assert.deepStrictEqual(said, [], "a token its pool has since left still paged on stale evidence");
  assert.strictEqual(state.tokens[key(t)].hits, 1);
});

test("it pages ONCE — a row that stays blank is not an alert per sweep", () => {
  const t = row();
  const steps = [];
  for (let m = 0; m <= 300; m += 10) steps.push([m, board([t]), priced(t)]);
  const { said } = walk(steps);
  assert.strictEqual(said.length, 1, `a channel nobody reads by the second hour: ${said.length} alerts`);
});

test("…but it REPEATS while the row stays blank, so a long outage does not scroll away", () => {
  const t = row();
  const repeatMin = w.REPEAT_MS / MIN;
  const { said } = walk([
    [0, board([t]), priced(t)],
    [30, board([t]), priced(t)],
    [30 + repeatMin - 1, board([t]), priced(t)],
    [30 + repeatMin, board([t]), priced(t)],
  ]);
  assert.deepStrictEqual(said.map((s) => [s.at, s.kind]), [[30, "blank"], [30 + repeatMin, "still"]]);
});

test("a RECOVERY is said, once — and only for a row somebody was told about", () => {
  const t = row();
  const fixed = row({ source: "live", priceUsd: 0.0003816 });
  const { said, state } = walk([
    [0, board([t]), priced(t)],
    [30, board([t]), priced(t)],
    [40, board([fixed]), none],
    [50, board([fixed]), none],
  ]);
  assert.deepStrictEqual(said.map((s) => s.kind), ["blank", "recovered"]);
  assert.match(said[1].html, /\$FID/);
  assert.deepStrictEqual(state.tokens, {}, "a recovered row is still being watched");

  // A row that recovered BEFORE anyone was told says nothing at all.
  const quiet = walk([[0, board([t]), priced(t)], [10, board([fixed]), none]]);
  assert.deepStrictEqual(quiet.said, []);
});

test("a row that leaves the site leaves the watch", () => {
  const t = row();
  const { state } = walk([[0, board([t]), priced(t)], [10, board([]), none]]);
  assert.deepStrictEqual(state.tokens, {});
});

test("many tokens are ONE alert, capped — a wall of names is not a diagnosis", () => {
  const rows = Array.from({ length: 14 }, (_, i) => row({ address: `0x${String(i).padStart(40, "0")}`, symbol: `T${i}` }));
  const looked = new Map(rows.map((t) => [key(t), { price: 1 }]));
  const { said } = walk([[0, board(rows), looked], [30, board(rows), looked]]);
  assert.strictEqual(said.length, 1);
  assert.match(said[0].html, /14 listed token\(s\)/);
  assert.match(said[0].html, /and 6 more/);
  // Counted, not matched: "…and 6 more" printed under all fourteen names is a
  // sentence that is true and a cap that is not there.
  assert.strictEqual((said[0].html.match(/^• <b>/gm) || []).length, 8, "the names were not capped");
});

test("the alert is safe HTML — a ticker with a bare < cannot make Telegram drop the page", () => {
  // The site hands us whatever a buyer typed. One unescaped < is a 400, and a
  // 400 is never retried: the alert about a blank row would itself vanish.
  const t = row({ symbol: "<FID>&co" });
  const { said } = walk([[0, board([t]), priced(t)], [30, board([t]), priced(t)]]);
  assert.strictEqual(said.length, 1);
  const stripped = said[0].html.replace(/<\/?(b|code)>/g, "");
  assert.doesNotMatch(stripped, /</, "a raw < reached the ops channel's HTML");
  assert.match(said[0].html, /&lt;FID&gt;&amp;co/);
  // …and the recovery line for the same row.
  const r = w.evaluate(walk([[0, board([t]), priced(t)], [30, board([t]), priced(t)]]).state, board([{ ...t, source: "live" }]), new Map(), 40 * 60_000);
  assert.doesNotMatch(r.alerts.map((a) => a.html).join("\n").replace(/<\/?(b|code)>/g, ""), /</);
});

// ── the whole board ──────────────────────────────────────────────────────────

test("the WHOLE board on captured figures is its own incident — one alert, not one per row", () => {
  const rows = Array.from({ length: 30 }, (_, i) => row({ address: `0x${String(i).padStart(40, "0")}` }));
  const graceMin = w.BOARD_GRACE_MS / MIN;
  const { said, state } = walk([
    [0, board(rows, false), none],
    [graceMin - 1, board(rows, false), none],
    [graceMin, board(rows, false), none],
    [graceMin + 10, board(rows, false), none],
    [graceMin + 20, board(rows.map((t) => ({ ...t, source: "live" })), true), none],
  ]);
  assert.deepStrictEqual(said.map((s) => [s.at, s.kind]), [[graceMin, "board"], [graceMin + 20, "board-ok"]]);
  assert.deepStrictEqual(state.tokens, {}, "800 blank rows each opened a suspicion about one outage");
});

test("a board that came back before anyone was told says nothing", () => {
  const t = row({ source: "live" });
  const { said } = walk([[0, board([t], false), none], [5, board([t], true), none]]);
  assert.deepStrictEqual(said, []);
});

// ── which rows are looked up ─────────────────────────────────────────────────

test("⚠️ a suspicion is CONFIRMED before a new one is opened, and every blank row is reached", () => {
  const rows = Array.from({ length: 5 }, (_, i) => row({ address: `0x${String(i).padStart(40, "0")}`, symbol: `T${i}` }));
  const state = w.emptyState();
  state.tokens[key(rows[0])] = { checkedAt: 900, hits: 0 };
  state.tokens[key(rows[1])] = { checkedAt: 100, hits: 0 };
  state.tokens[key(rows[3])] = { checkedAt: 500, hits: 1, alertedAt: 0 }; // priced last time — confirm it NOW
  assert.deepStrictEqual(w.pick(rows, state, 5).map((t) => t.symbol), ["T3", "T2", "T4", "T1", "T0"]);
  // …and an alerted row no longer jumps the queue: it has been said.
  state.tokens[key(rows[3])].alertedAt = 1;
  assert.strictEqual(w.pick(rows, state, 1)[0].symbol, "T2");
  // Rotation: with ONE lookup a sweep, five rows are all reached in five sweeps.
  const s2 = w.emptyState();
  const seen = new Set();
  for (let i = 0; i < 5; i++) {
    const [t] = w.pick(rows, s2, 1);
    seen.add(t.symbol);
    s2.tokens[key(t)] = { checkedAt: 1000 + i, hits: 0 };
  }
  assert.strictEqual(seen.size, 5, "a fixed order kept looking at the same row");
});

// ── the sweep, driven ────────────────────────────────────────────────────────

/** Drive the real runOnce with stubbed collaborators and an in-memory state. */
function harness({ boards, prices }) {
  let state = w.emptyState();
  const alerts = [];
  const asked = [];
  let i = 0;
  const deps = {
    readBoard: async () => {
      const b = boards[Math.min(i, boards.length - 1)];
      i++;
      if (b instanceof Error) throw b;
      return b;
    },
    price: async (chain, address) => {
      asked.push(`${chain}:${address}`);
      return prices(chain, address);
    },
    alert: (html) => alerts.push(html),
    save: async (s) => {
      state = JSON.parse(JSON.stringify(s)); // through JSON, as the file is
    },
    load: () => state,
  };
  return { deps, alerts, asked, state: () => state };
}

test("DRIVEN: two sweeps over the reported state reach the ops channel once", async () => {
  const t = row();
  const h = harness({ boards: [board([t])], prices: async () => ({ price: 0.0003816 }) });
  await w.runOnce({ now: T0, deps: h.deps });
  assert.deepStrictEqual(h.alerts, [], "the first look paged");
  const r = await w.runOnce({ now: T0 + 30 * MIN, deps: h.deps });
  assert.strictEqual(h.alerts.length, 1);
  assert.strictEqual(r.priced, 1);
  await w.runOnce({ now: T0 + 40 * MIN, deps: h.deps });
  assert.strictEqual(h.alerts.length, 1, "the third sweep paged again");
});

test("DRIVEN: a LIVE row costs no lookup at all", async () => {
  const h = harness({ boards: [board([row({ source: "live" })])], prices: async () => ({ price: 1 }) });
  const r = await w.runOnce({ now: T0, deps: h.deps });
  assert.deepStrictEqual(h.asked, [], "a healthy board spent a request");
  assert.strictEqual(r.blank, 0);
});

test("DRIVEN: the lookups per sweep are BOUNDED — this is the budget the charts share", async () => {
  const rows = Array.from({ length: 40 }, (_, i) => row({ address: `0x${String(i).padStart(40, "0")}` }));
  const h = harness({ boards: [board(rows)], prices: async () => null });
  await w.runOnce({ now: T0, deps: h.deps });
  assert.strictEqual(h.asked.length, w.BATCH, `asked ${h.asked.length} — the whole board in one sweep`);
  await w.runOnce({ now: T0 + 10 * MIN, deps: h.deps });
  assert.strictEqual(new Set(h.asked).size, w.BATCH * 2, "the second sweep re-asked the first sweep's rows");
});

test("DRIVEN: a null lookup is 'no evidence' — the bot's reader cannot tell nothing-there from could-not-ask", async () => {
  // fetchPrice answers null for both, so only a PRICE may count. A row priced
  // once, then unanswerable, then priced: the suspicion survives the gap.
  const t = row();
  let n = 0;
  const h = harness({ boards: [board([t])], prices: async () => (++n === 2 ? null : { price: 0.0003816 }) });
  await w.runOnce({ now: T0, deps: h.deps });
  await w.runOnce({ now: T0 + 30 * MIN, deps: h.deps });
  assert.deepStrictEqual(h.alerts, []);
  await w.runOnce({ now: T0 + 60 * MIN, deps: h.deps });
  assert.strictEqual(h.alerts.length, 1, "an unanswered lookup cleared the suspicion");
});

test("DRIVEN: a site that cannot be read changes NOTHING — no alert, no recovery, the clock keeps running", async () => {
  const t = row();
  const h = harness({ boards: [board([t]), new Error("ECONNREFUSED"), board([t])], prices: async () => ({ price: 0.0003816 }) });
  await w.runOnce({ now: T0, deps: h.deps });
  const before = JSON.stringify(h.state());
  const r = await w.runOnce({ now: T0 + 10 * MIN, deps: h.deps });
  assert.match(String(r.why), /could not read the site/);
  assert.strictEqual(JSON.stringify(h.state()), before, "an unreachable site rewrote the watch's state");
  assert.deepStrictEqual(h.alerts, []);
  await w.runOnce({ now: T0 + 30 * MIN, deps: h.deps });
  assert.strictEqual(h.alerts.length, 1, "the outage reset the row's clock");
});

test("DRIVEN: a lookup that THROWS does not take the sweep down", async () => {
  const rows = [row(), row({ address: "0x2222222222222222222222222222222222222222", symbol: "OK" })];
  const h = harness({
    boards: [board(rows)],
    prices: async (_c, a) => {
      if (a === FID) throw new Error("boom");
      return { price: 2 };
    },
  });
  const r = await w.runOnce({ now: T0, deps: h.deps });
  assert.strictEqual(r.looked, 2);
  assert.strictEqual(r.priced, 1);
  assert.strictEqual(r.why, null);
});

test("DRIVEN: a board in a shape we do not know is SAID, never read as an empty board", async () => {
  const t = row();
  const h = harness({ boards: [board([t]), { nope: true }], prices: async () => ({ price: 1 }) });
  await w.runOnce({ now: T0, deps: h.deps });
  const before = JSON.stringify(h.state());
  const r = await w.runOnce({ now: T0 + 30 * MIN, deps: h.deps });
  assert.match(String(r.why), /shape/);
  assert.strictEqual(JSON.stringify(h.state()), before, "an unreadable payload was taken as 'every row left the site'");
});

// ── wiring ───────────────────────────────────────────────────────────────────

test("it ships ON, blank means ON, and it is attached as a service", () => {
  assert.strictEqual(w.ENABLED, true);
  // Number('') is 0 — a bare `SITE_PRICE_GRACE_MS=` must not mean "no grace".
  process.env.__SPW_T = "";
  assert.strictEqual(w._envMs("__SPW_T", 1234, 60_000), 1234);
  process.env.__SPW_T = "5";
  assert.strictEqual(w._envMs("__SPW_T", 1234, 60_000), 1234, "a value under the floor was obeyed");
  process.env.__SPW_T = "120000";
  assert.strictEqual(w._envMs("__SPW_T", 1234, 60_000), 120000);
  // The floor happens to catch a blank wherever it is above zero. Where a
  // caller's floor IS zero, only the blank rule stands between a bare `X=` and
  // a real 0 — and an explicit 0 there is still honoured.
  process.env.__SPW_T = "";
  assert.strictEqual(w._envMs("__SPW_T", 1234, 0), 1234, "Number('') is 0 — a blank was read as an explicit zero");
  process.env.__SPW_T = "  ";
  assert.strictEqual(w._envMs("__SPW_T", 1234, 0), 1234);
  process.env.__SPW_T = "0";
  assert.strictEqual(w._envMs("__SPW_T", 1234, 0), 0);
  delete process.env.__SPW_T;
  const attach = fss.readFileSync(path.join(__dirname, "..", "src", "services", "attach.js"), "utf8");
  assert.match(attach, /add\("sitePriceWatch", \(\) => require\("\.\/sitePriceWatch"\)\.start\(\)\)/, "the watch exists and nothing starts it");
});

test("the real lookup is the CHEAP read — DexScreener first, never a GeckoTerminal-first poll", () => {
  // A watch that spent the charts' budget to check on the charts' budget would
  // be the monitor causing the outage it monitors.
  const src = fss.readFileSync(path.join(__dirname, "..", "src", "services", "sitePriceWatch.js"), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  assert.match(src, /market\.fetchPrice\(chain, address\)/);
  assert.doesNotMatch(src, /fetchMarket\(/, "the watch reads the market GT-first");
  assert.doesNotMatch(src, /urgent/, "a timer job is jumping the GeckoTerminal queue");
});

test("⚠️ only a price an INDEXER publishes for a pool of the token's own is evidence — the site reads those same two", () => {
  // The bot can price what the site deliberately does not. Paging on those
  // would be permanently red over a dash that is the site being honest.
  assert.deepStrictEqual(w._evidenceOf({ priceUsd: 0.0003816, mcap: 3816, poolAddress: "0xpool" }), { price: 0.0003816 });
  assert.strictEqual(w._evidenceOf({ priceUsd: 0.5, mcap: null, poolAddress: null }), null, "a token that is only the QUOTE of other pools: its price is derived, and the site refuses a stranger's pool");
  assert.strictEqual(w._evidenceOf({ priceUsd: 0.000004, mcap: 4255 }), null, "a curve priced off a launchpad the site has no reader for");
  assert.strictEqual(w._evidenceOf({ priceUsd: 0, poolAddress: "0xpool" }), null, "a pool with no price is not a price");
  assert.strictEqual(w._evidenceOf(null), null);
});

test("DRIVEN: the real lookup goes through that rule — the cheap read's answer is not evidence by itself", async () => {
  const market = require("../src/marketdata");
  const real = market.fetchPrice;
  const asked = [];
  try {
    market.fetchPrice = async (chain, address) => {
      asked.push(`${chain}:${address}`);
      return address === FID ? { priceUsd: 0.0003816, mcap: 3816, poolAddress: "0xpool" } : { priceUsd: 0.5, mcap: null, poolAddress: null };
    };
    const d = w._realDeps();
    assert.deepStrictEqual(await d.price("bsc", FID), { price: 0.0003816 });
    assert.strictEqual(await d.price("bsc", "0x00000000000000000000000000000000000000aa"), null);
    assert.deepStrictEqual(asked, [`bsc:${FID}`, "bsc:0x00000000000000000000000000000000000000aa"]);
  } finally {
    market.fetchPrice = real;
  }
});

test("⚠️ a base58 mint is CASE-SENSITIVE — two mints differing only in case are two rows; a 0x address folds", () => {
  const m = "FMqh25isHFLt6bFACBKwSZ66xkUpbpCi4Gdiik1Gpump";
  const a = row({ chain: "solana", address: m, symbol: "$A" });
  const b = row({ chain: "solana", address: m.toLowerCase(), symbol: "$B" });
  const looked = new Map([[`solana:${m}`, { price: 0.01 }]]);
  let r = w.evaluate(w.emptyState(), board([a, b]), looked, 0);
  r = w.evaluate(r.state, board([a, b]), looked, w.GRACE_MS);
  const paged = r.alerts.filter((x) => x.kind === "blank");
  assert.strictEqual(paged.length, 1);
  assert.match(paged[0].html, /\$A/);
  assert.doesNotMatch(paged[0].html, /\$B/, "a lowercased mint is a different account — its sibling's price is not its price");
  // …and a checksummed 0x address is the same contract as its lowercase form.
  const x = row();
  let s = w.evaluate(w.emptyState(), board([x]), new Map([[`bsc:${FID.toLowerCase()}`, { price: 0.0003816 }]]), 0);
  s = w.evaluate(s.state, board([x]), new Map([[`bsc:${FID.toLowerCase()}`, { price: 0.0003816 }]]), w.GRACE_MS);
  assert.strictEqual(s.alerts.filter((q) => q.kind === "blank").length, 1);
});
