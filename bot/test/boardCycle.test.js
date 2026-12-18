// "saya ingin semuanya d rubah dengan emoji premium yang bru d buat": every post
// carried the new Dexvra emoji and the pinned trending board still showed the
// old pack — because the board had not been EDITED for hours (its last
// `[trendposter] board edited` line was 06:45, across two restarts). Each booked
// row was priced GT-first through a queue with no deadline, so one cycle never
// finished, the next one piled in behind it, and nothing said so.
const path = require("node:path");
const os = require("node:os");
const fss = require("node:fs");
process.env.BOT_DATA_DIR = fss.mkdtempSync(path.join(os.tmpdir(), "dexvra-bc-"));
process.env.TRENDING_ROW_MS = "1000";

const test = require("node:test");
const assert = require("node:assert");

const md = require("../src/marketdata");
const api = require("../src/api/dexvra");
const log = require("../src/helpers/logger");
const gramjs = require("../src/gramjs");
const poster = require("../src/services/trendingPoster");
const tb = require("../src/services/trendingBoard");

const row = (address, sym, tier = "DIAMOND") => ({ status: "approved", trendingRank: 1, trendExp: 0, chain: "solana", address, sym, tier });
api.getListings = async () => [row("GoodMint111", "GOOD"), row("HungMint222", "HUNG", "GOLD")];
api.boardRank = async () => ({ live: false });

const calls = [];
md.fetchMarket = (chain, address, opts) => {
  calls.push({ address, opts });
  if (address === "HungMint222") return new Promise(() => {}); // a read that never answers
  return Promise.resolve({ priceUsd: 1, mcap: 2_000_000, change24h: 12.5 });
};
const lineOf = (text, sym) => text.split("\n").find((l) => l.includes(`$${sym}`)) || "";

test.beforeEach(async () => {
  poster._resetState();
  calls.length = 0;
  await tb.reset();
});

test("a booked row whose market read never answers costs that row, never the whole board", async () => {
  assert.equal(poster._ROW_MS, 1000, "the env bound is read");
  const t0 = Date.now();
  const text = await poster.buildText();
  const ms = Date.now() - t0;
  assert.ok(text, "the board still renders");
  assert.ok(ms < 4000, `the board finished in ${ms}ms, bounded by TRENDING_ROW_MS`);
  assert.match(lineOf(text, "GOOD"), /\+12\.50%/, "the row that answered carries its reading");
  assert.match(lineOf(text, "HUNG"), /—/, "the row that never answered shows the dash, not a fabricated figure");
  const rec = poster.lastRender();
  assert.match(rec.blank.find((b) => b.sym === "HUNG").why, /did not answer within 1000ms/, "and says why, for trending:check --rows");
});

test("the rows are asked DexScreener-first for exactly what the board prints", async () => {
  await poster.buildText();
  assert.ok(calls.length >= 2, "both booked rows were read");
  for (const c of calls) {
    assert.equal(c.opts && c.opts.cheap, true, "cheap = DexScreener first, off the GeckoTerminal queue");
    assert.ok(c.opts.need.includes("change24h") && c.opts.need.includes("mcap"), "names the fields the board prints");
    assert.equal(c.opts.budgetMs, 1000, "and tells the read how long it has");
  }
});

test("a row that ran out shows the last reading this process took for it", async () => {
  poster._rowGood.set("solana:HungMint222", { at: Date.now(), change: 7.25, mcap: 345_678 });
  const text = await poster.buildText();
  assert.match(lineOf(text, "HUNG"), /\+7\.25%/, "the last good reading, not a dash");
  // …but not one older than two hours
  poster._rowGood.set("solana:HungMint222", { at: Date.now() - 3 * 60 * 60 * 1000, change: 7.25, mcap: 345_678 });
  assert.match(lineOf(await poster.buildText(), "HUNG"), /—/, "a stale reading is not served");
});

test("one cycle at a time: a cycle still running is not joined, and a stuck one is reported", async () => {
  const sent = [];
  Object.assign(gramjs, {
    available: () => true,
    sendToChannel: async (c, p) => (sent.push(p), { message_id: 7 }),
    editChannelMessage: async (c, id, p) => (sent.push(p), { message_id: id }),
  });
  const warns = [];
  const realWarn = log.warn;
  log.warn = (...a) => warns.push(a.join(" "));
  const realNow = Date.now;
  try {
    const first = poster.runOnce({}); // takes ≥1s: the hung row runs out its bound
    const second = await poster.runOnce({});
    assert.equal(second.how, "busy", "a second cycle while one runs is refused, not stacked");
    assert.equal(warns.filter((w) => /has been running/.test(w)).length, 0, "not reported as stuck after a moment");
    const t = realNow();
    Date.now = () => t + 16 * 60 * 1000;
    const third = await poster.runOnce({});
    Date.now = realNow;
    assert.equal(third.how, "busy");
    assert.ok(warns.some((w) => /has been running for 16 min/.test(w)), `a cycle past 15 min is reported: ${warns.join(" | ")}`);
    const r = await first;
    assert.equal(r.how, "posted");
    assert.equal(sent.length, 1, "one board went out, not one per tick");
    const again = await poster.runOnce({});
    assert.notEqual(again.how, "busy", "and the next tick runs once the cycle is done");
  } finally {
    Date.now = realNow;
    log.warn = realWarn;
  }
});

test("a quiet board says it is alive, once an hour, so a stuck one can be told apart", async () => {
  Object.assign(gramjs, {
    available: () => true,
    sendToChannel: async () => ({ message_id: 7 }),
    editChannelMessage: async (c, id) => ({ message_id: id }),
  });
  const infos = [];
  const realInfo = log.info;
  log.info = (...a) => infos.push(a.join(" "));
  try {
    await poster.runOnce({});
    assert.equal((await poster.runOnce({})).how, "unchanged");
    await poster.runOnce({});
    const alive = infos.filter((l) => /board unchanged — the cycle runs/.test(l));
    assert.equal(alive.length, 1, `exactly one heartbeat for two unchanged cycles: ${alive.join(" | ")}`);
    assert.match(alive[0], /last edit \d+ min ago/, "it says when the board last changed");
  } finally {
    log.info = realInfo;
  }
});

test("@dexvraadminbot answers a tap during a running cycle as busy, never as a plain board", () => {
  const src = fss.readFileSync(path.join(__dirname, "..", "src", "admin", "adminBot.js"), "utf8");
  const fn = src.slice(src.indexOf("function tbRefreshText"), src.indexOf("function tbChainsText"));
  const busy = fn.indexOf('r.how === "busy"');
  assert.ok(busy > 0, "the refresh reply knows the busy answer");
  assert.ok(busy < fn.indexOf("Published, but PLAIN"), "and gives it before the PLAIN branch");
});
