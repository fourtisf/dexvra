/**
 * System auto (services/systemAuto.js): DexVote's BOOST, with the mechanics of
 * Fourtis' FourVote auto voter.
 *
 * Operator, 2026-12-18: the public number is the SCORE and the boost is part of
 * it ("bost d hitung = score"). Pinned here:
 *   - the rhythm: one switch, one boost every 100–300 s, +1..5 per boost;
 *   - the draw: every active, unpaused token, each on its own rung of a
 *     staircase, the top rung up to 5 points, the bottom 1;
 *   - the boost IS the score: Token.totalVotes / periodVotes move, DexRank and
 *     trending read it, and a new round starts every token at zero;
 *   - what a boost never is: a vote in somebody's name (no Vote, no Voter, no DM);
 *   - the system points of the round from before this change are added into
 *     the score once, at start.
 */
const request = require("supertest");
const { connectTestDb, closeTestDb } = require("./helpers");

process.env.BOT_TOKEN = "123456:TEST-token";
process.env.SESSION_SECRET = "s".repeat(40);

// A round boundary reseeds the board from DexScreener: no network in a test.
jest.mock("../src/lib/dexscreener", () => ({ lookupToken: async () => null, topBoostedTokens: async () => [] }));

const { createApp } = require("../src/app");
const { Token, Config, Cooldown, Vote, Voter, Round, SystemAuto, SystemPoint } = require("../src/models");
const systemAuto = require("../src/services/systemAuto");
const { rankRows } = require("../src/services/leaderboard");
const { rolloverIfExpired } = require("../src/services/rounds");
const render = require("../src/bot/render");

const SECRET = "r".repeat(32);
const OWNER = { id: "1", username: "owner", first_name: "Owner" };
let app;

const addr = (i) => `0x${String(i).padStart(40, "0")}`;
const key = (i) => `bsc:${addr(i)}`;
/** `n` tokens on the board; token i has scoreOf(i) (default 0). */
async function board(n, scoreOf = () => 0, extra = () => ({})) {
  await Token.insertMany(
    Array.from({ length: n }, (_, i) => ({
      tokenKey: key(i),
      chain: "bsc",
      tokenAddress: addr(i),
      name: `Token ${i}`,
      symbol: `T${i}`,
      groupId: `-${100 + i}`,
      totalVotes: scoreOf(i),
      periodVotes: scoreOf(i),
      ...extra(i),
    }))
  );
}
/** A clock past the longest gap, so every tick is due. */
function clock(start = Date.now(), step = systemAuto.MAX_INTERVAL_MS + 1000) {
  let t = start;
  return () => new Date((t += step));
}
function seeded(seed = 7) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}
const scoreOf = async (i) => (await Token.find({ tokenKey: key(i) }).lean()).reduce((a, t) => a + t.totalVotes, 0);
const sumScores = async () => (await Token.find().lean()).reduce((a, t) => a + t.totalVotes, 0);

beforeAll(async () => {
  await connectTestDb("systemauto");
  app = createApp({ relaySecret: SECRET });
});
afterAll(closeTestDb);
beforeEach(async () => {
  await Promise.all([Token, Config, Cooldown, Vote, Voter, Round, SystemAuto, SystemPoint].map((m) => m.deleteMany({})));
  systemAuto.events.removeAllListeners();
});

// ── the rhythm ───────────────────────────────────────────────────────────
test("off is the default: nothing is added until the switch is turned on", async () => {
  await board(3);
  expect(await systemAuto.tick({ now: new Date() })).toMatchObject({ ran: false, added: 0, why: "off" });
  expect(await sumScores()).toBe(0);
});

test("on: the first boost comes at once, the next one 100–300 s later, never sooner", async () => {
  await board(3);
  await systemAuto.setEnabled(true, OWNER);
  const t0 = Date.now();
  const first = await systemAuto.tick({ now: new Date(t0), rng: () => 0 });
  expect(first).toMatchObject({ ran: true, added: 1 });
  expect(first.next - t0).toBe(systemAuto.MIN_INTERVAL_MS);
  expect((await systemAuto.tick({ now: new Date(t0 + systemAuto.MIN_INTERVAL_MS - 1) })).why).toBe("not due yet");
  expect((await systemAuto.tick({ now: new Date(t0 + systemAuto.MIN_INTERVAL_MS) })).added).toBeGreaterThan(0);

  // every gap falls inside 100–300 s
  const rng = seeded(3);
  let now = t0 + systemAuto.MIN_INTERVAL_MS;
  for (let i = 0; i < 40; i++) {
    const st = await SystemAuto.findById("system").lean();
    now = new Date(st.nextAt).getTime();
    const r = await systemAuto.tick({ now: new Date(now), rng });
    const gap = r.next - now;
    expect(gap).toBeGreaterThanOrEqual(systemAuto.MIN_INTERVAL_MS);
    expect(gap).toBeLessThanOrEqual(systemAuto.MAX_INTERVAL_MS);
  }
});

test("two timers or two processes boost ONCE per gap", async () => {
  await board(2);
  await systemAuto.setEnabled(true, OWNER);
  const now = new Date();
  const runs = await Promise.all([1, 2, 3, 4].map(() => systemAuto.tick({ now })));
  expect(runs.filter((r) => r.added > 0)).toHaveLength(1);
  const added = runs.reduce((a, r) => a + r.added, 0);
  expect(await sumScores()).toBe(added);
});

test("+1..5 per boost; the top rung reaches 5, the bottom rung only ever adds 1", async () => {
  const docs = Array.from({ length: 10 }, (_, i) => ({ tokenKey: key(i), _id: i }));
  // rng: first value picks the rung, second the doc, third the amount
  const top = systemAuto.drawToken(docs, (() => { const v = [0, 0]; return () => (v.length ? v.shift() : 0); })());
  expect(top.slot).toBe(0);
  expect(top.strength).toBe(1);
  const bottom = systemAuto.drawToken(docs, (() => { const v = [0.9999999, 0]; return () => (v.length ? v.shift() : 0); })());
  expect(bottom.slot).toBe(9);
  expect(bottom.strength).toBe(0);
  for (let i = 0; i < 200; i++) {
    expect(systemAuto.pointsFor(0, Math.random)).toBe(1);
    const p = systemAuto.pointsFor(1, Math.random);
    expect(p).toBeGreaterThanOrEqual(1);
    expect(p).toBeLessThanOrEqual(5);
  }
  expect(systemAuto.pointsFor(1, () => 0.999)).toBe(5);
  expect(systemAuto.pointsFor(1, () => 0)).toBe(1);
});

test("the staircase: every token gets boosts, the rungs earn at different rates, the bottom keeps ~15% of the top", async () => {
  const docs = Array.from({ length: 10 }, (_, i) => ({ tokenKey: key(i) }));
  const rng = seeded(11);
  const hits = new Map();
  for (let i = 0; i < 20000; i++) {
    const { doc } = systemAuto.drawToken(docs, rng);
    hits.set(doc.tokenKey, (hits.get(doc.tokenKey) || 0) + 1);
  }
  const counts = [...hits.values()].sort((a, b) => b - a);
  expect(counts).toHaveLength(10); // nobody starves
  const ratio = counts[9] / counts[0];
  expect(ratio).toBeGreaterThan(0.1);
  expect(ratio).toBeLessThan(0.22);
  // a token keeps its rung between draws: its rank comes from a stable hash of its key
  const order = () => systemAuto.drawToken(docs, () => 0).doc.tokenKey;
  expect(order()).toBe(order());
});

test("a token in several groups is ONE entry; a boost lands on one of its groups", async () => {
  await Token.insertMany([
    { tokenKey: key(0), chain: "bsc", tokenAddress: addr(0), symbol: "T0", groupId: "-100" },
    { tokenKey: key(0), chain: "bsc", tokenAddress: addr(0), symbol: "T0", groupId: "-101" },
  ]);
  const docs = await Token.find().lean();
  const r = systemAuto.drawToken(docs, () => 0);
  expect(r.strength).toBe(1); // one entry: the top and only rung
  expect(["-100", "-101"]).toContain(r.doc.groupId);
});

test("paused and inactive tokens get nothing", async () => {
  await board(3, () => 0, (i) => (i === 0 ? { paused: true } : i === 1 ? { active: false } : {}));
  await systemAuto.setEnabled(true, OWNER);
  const next = clock();
  for (let i = 0; i < 20; i++) await systemAuto.tick({ now: next(), rng: seeded(i + 1) });
  expect(await scoreOf(0)).toBe(0);
  expect(await scoreOf(1)).toBe(0);
  expect(await scoreOf(2)).toBeGreaterThanOrEqual(20);
});

// ── the boost IS the score ───────────────────────────────────────────────
test("the boost goes into the token's score, DexRank orders by it, and the record keeps what the system added", async () => {
  await board(4);
  await systemAuto.setEnabled(true, OWNER);
  const next = clock();
  const rng = seeded(5);
  let added = 0;
  for (let i = 0; i < 60; i++) added += (await systemAuto.tick({ now: next(), rng })).added;
  expect(await sumScores()).toBe(added);
  const recorded = Object.values(await systemAuto.countsOf(1)).reduce((a, b) => a + b, 0);
  expect(recorded).toBe(added);
  const { rows } = await rankRows({ limit: 10 });
  for (let i = 1; i < rows.length; i++) expect(rows[i - 1].totalVotes).toBeGreaterThanOrEqual(rows[i].totalVotes);
  // different tokens, different numbers
  expect(new Set(rows.map((r) => r.totalVotes)).size).toBeGreaterThan(1);
});

test("a boost is nobody's vote: no Vote, no Voter, nobody's cooldown", async () => {
  await board(2);
  await systemAuto.setEnabled(true, OWNER);
  const next = clock();
  for (let i = 0; i < 10; i++) await systemAuto.tick({ now: next() });
  expect(await sumScores()).toBeGreaterThan(0);
  expect(await Vote.countDocuments()).toBe(0);
  expect(await Voter.countDocuments()).toBe(0);
  expect(await Cooldown.countDocuments()).toBe(0);
});

test("a boost that crosses the trending threshold trends the token, once", async () => {
  await Config.get();
  await Config.updateOne({ _id: "dexvote" }, { $set: { trendingThreshold: 5 } });
  await board(1, () => 4);
  await systemAuto.setEnabled(true, OWNER);
  const r = await systemAuto.tick({ now: new Date(), rng: () => 0 });
  expect(r.trending).toMatchObject({ threshold: 5 });
  expect(await Token.findOne({ tokenKey: key(0) }).lean()).toMatchObject({ totalVotes: 5, lastTrendingThreshold: 5 });
  expect(r.token.trendingUntil).toBeTruthy();
});

test("a new round starts every score at zero, and the round results are the scores", async () => {
  await board(2);
  await systemAuto.setEnabled(true, OWNER);
  const next = clock();
  for (let i = 0; i < 6; i++) await systemAuto.tick({ now: next() });
  const before = await sumScores();
  expect(before).toBeGreaterThan(0);
  await rolloverIfExpired({ force: true });
  const round = await Round.findOne({ number: 1 }).lean();
  expect(round.top.reduce((a, t) => a + t.votes, 0)).toBe(before);
  expect(await sumScores()).toBe(0);
  expect((await Config.get()).roundNumber).toBe(2);
  await systemAuto.tick({ now: next() });
  expect(Object.keys(await systemAuto.countsOf(2))).toHaveLength(1);
});

test("a round that has run out is rolled BEFORE the boost is added", async () => {
  await board(1);
  await systemAuto.setEnabled(true, OWNER);
  await Config.get();
  await Config.updateOne({ _id: "dexvote" }, { $set: { periodStartedAt: new Date(Date.now() - 3 * 86400000) } });
  const r = await systemAuto.tick({ now: new Date() });
  expect(r.round).toBe(2);
  expect((await Config.get()).roundNumber).toBe(2);
  expect(await scoreOf(0)).toBe(r.added);
});

test("system points from before the boost was part of the score are added into it ONCE", async () => {
  await board(2, (i) => [3, 0][i]);
  await Config.get();
  await SystemPoint.create([
    { _id: `1|${key(0)}`, round: 1, tokenKey: key(0), symbol: "T0", count: 8 },
    { _id: `1|${key(1)}`, round: 1, tokenKey: key(1), symbol: "T1", count: 2, merged: 2 }, // already in
    { _id: `0|${key(1)}`, round: 0, tokenKey: key(1), symbol: "T1", count: 50 }, // an old round: never
  ]);
  expect(await systemAuto.mergeLegacy()).toBe(8);
  expect(await scoreOf(0)).toBe(11);
  expect(await scoreOf(1)).toBe(0);
  // run again (every start): nothing more
  expect(await systemAuto.mergeLegacy()).toBe(0);
  expect(await scoreOf(0)).toBe(11);
  // two starts at once still add it once
  await SystemPoint.updateOne({ _id: `1|${key(1)}` }, { $set: { count: 6 } });
  const both = await Promise.all([systemAuto.mergeLegacy(), systemAuto.mergeLegacy()]);
  expect(both[0] + both[1]).toBe(4);
  expect(await scoreOf(1)).toBe(4);
});

// ── the switch and its texts ─────────────────────────────────────────────
test("the switch: flipped atomically, reported once, OFF stops it, and it belongs to nobody", async () => {
  await board(1);
  const seen = [];
  systemAuto.events.on("on", (e) => seen.push(["on", e.by]));
  systemAuto.events.on("off", (e) => seen.push(["off", e.by]));
  await Promise.all([systemAuto.setEnabled(true, OWNER), systemAuto.setEnabled(true, { id: "2", username: "b" })]);
  expect(seen.filter((s) => s[0] === "on")).toHaveLength(1);
  await systemAuto.setEnabled(false, { id: "2", username: "b" });
  expect(seen).toContainEqual(["off", "@b"]);
  expect((await systemAuto.tick({ now: new Date() })).why).toBe("off");
  expect(await sumScores()).toBe(0);
});

test("the auto channel texts (operators only): the switch, and the hourly summary with the score and the boost", () => {
  const cfg = {};
  expect(render.systemSwitchText({ cfg, on: true, by: "@owner" })).toMatch(/System auto ON<\/b> · by @owner[\s\S]*100–300 seconds/);
  expect(render.systemSwitchText({ cfg, on: false })).toMatch(/System auto OFF/);
  const text = render.systemReportText({
    cfg,
    round: 3,
    total: 9,
    tokens: [
      { rank: 1, symbol: "AAA", chain: "bsc", address: addr(1), score: 12, system: 9 },
      { rank: 2, symbol: "BBB", chain: "bsc", address: addr(2), score: 4, system: 0 },
    ],
  });
  expect(text).toMatch(/round 3 · boost \+9 this round/);
  expect(text).toMatch(/\$AAA<\/a> — score 12 \(boost \+9\)/);
  expect(text).toMatch(/\$BBB<\/a> — score 4$/m);
});

test("the public surfaces print ONE number and no system tag", () => {
  const rows = [{ rank: 1, tokenKey: key(0), chain: "bsc", address: addr(0), symbol: "T0", totalVotes: 7 }];
  const board = render.leaderboardText({ rows, cfg: {} });
  expect(board).toMatch(/— 7$/m);
  expect(board).not.toMatch(/system|not votes/i);
  const post = render.systemPointCaption({ token: rows[0], standing: { totalVotes: 7, rank: 1 }, cfg: {}, count: 3, top: rows });
  expect(post).toMatch(/\$T0<\/a> score \+3!/);
  expect(post).toMatch(/Score:<\/b><\/u> 7 /);
  expect(post).not.toMatch(/new Dexvote|not votes|system/i);
  expect(render.SYSTEM_LEGEND).toBeUndefined();
  expect(render.systemTag).toBeUndefined();
});

// ── who may flip it ──────────────────────────────────────────────────────
test("internal route: relay secret only, root only; panel, ON and OFF; no token to pick", async () => {
  await board(3, (i) => [4, 2, 0][i]);
  const call = (body, secret = SECRET) => request(app).post("/internal/autovote").set("x-dexvote-relay-secret", secret).send(body);
  await call({ action: "panel" }, "w".repeat(32)).expect(401);
  await call({ action: "on", by: OWNER }, "").expect(401);
  await request(app).post("/dexvote/internal/autovote").set("x-dexvote-relay-secret", SECRET).send({ action: "on", by: OWNER }).expect(404);
  expect((await systemAuto.state()).enabled).toBe(false);

  const off = await call({ action: "panel" }).expect(200);
  expect(off.body).toMatchObject({ ok: true, round: 1, system: { enabled: false, last: null, total: 0, top: 10, interval: [100, 300], points: [1, 5] } });
  expect(off.body.roundEndsAt).toBeTruthy();
  expect(off.body.tokens.map((t) => [t.rank, t.symbol, t.score, t.system])).toEqual([[1, "T0", 4, 0], [2, "T1", 2, 0], [3, "T2", 0, 0]]);

  const on = await call({ action: "on", by: OWNER }).expect(200);
  expect(on.body.system).toMatchObject({ enabled: true, switchedBy: "@owner" });
  const r = await systemAuto.tick({ now: new Date(), rng: () => 0 });
  const panel = await call({ action: "panel" }).expect(200);
  expect(panel.body.system).toMatchObject({ enabled: true, total: 1, last: { tokenKey: r.token.tokenKey } });
  expect(panel.body.system.nextAt).toBeTruthy();

  // an admin bot that was not restarted yet still sends the old shapes: the switch answers them
  expect((await call({ action: "off", userId: "1" }).expect(200)).body.system.enabled).toBe(false);
  expect((await call({ action: "on", voter: { id: "1", username: "owner" } }).expect(200)).body.system.enabled).toBe(true);
  expect((await call({ action: "set", voter: { id: "1" }, tokenId: "f".repeat(24) }).expect(400)).body.error).toMatch(/no token to pick/);
  await call({ action: "nope" }).expect(400);
});

test("no public route: the website API cannot flip the switch or add a point", async () => {
  await board(1);
  for (const path of ["/api/system", "/api/systemauto", "/api/me/autovote", "/api/autovote", "/dexvote/api/system"]) {
    await request(app).post(path).send({ action: "on" }).expect(404);
    await request(app).put(path).send({ enabled: true }).expect(404);
  }
  expect((await systemAuto.state()).enabled).toBe(false);
  expect(await SystemPoint.countDocuments()).toBe(0);
});
