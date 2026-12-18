/**
 * System auto (services/systemAuto.js): numbers the SYSTEM adds on its own.
 *
 * Two halves are pinned here. What it DOES: one switch, one point a minute for a
 * top 10 token, a random 1–5 minutes on each token, so the numbers come out
 * different. And what it must NEVER do: count as a vote. A system point may sit
 * beside a vote count, labelled, and never inside it: not in the totals, not in
 * DexRank's order, not in trending, not in the round results.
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
const { rankRows, standing } = require("../src/services/leaderboard");
const { castVote } = require("../src/services/voteService");
const { rolloverIfExpired } = require("../src/services/rounds");
const render = require("../src/bot/render");

const SECRET = "r".repeat(32);
const OWNER = { id: "1", username: "owner", first_name: "Owner" };
let app;

const addr = (i) => `0x${String(i).padStart(40, "0")}`;
const key = (i) => `bsc:${addr(i)}`;
/** `n` tokens on the board; token i has votesOf(i) votes (default: 0 is first, then down). */
async function board(n, votesOf = (i) => n - i) {
  await Token.insertMany(
    Array.from({ length: n }, (_, i) => ({ tokenKey: key(i), chain: "bsc", tokenAddress: addr(i), name: `Token ${i}`, symbol: `T${i}`, groupId: `-${100 + i}`, totalVotes: votesOf(i), periodVotes: votesOf(i) }))
  );
}
/** A clock that moves one minute a call, and a repeatable random source. */
function clock(start = Date.now()) {
  let t = start;
  return () => new Date((t += 60000));
}
function seeded(seed = 7) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}
/** rng that gives these values in order, then 0.5. */
const scripted = (...vals) => () => (vals.length ? vals.shift() : 0.5);
const points = async (round = 1) => systemAuto.countsOf(round);
const total = async (round = 1) => Object.values(await points(round)).reduce((a, b) => a + b, 0);

beforeAll(async () => {
  await connectTestDb("systemauto");
  app = createApp({ relaySecret: SECRET });
});
afterAll(closeTestDb);
beforeEach(async () => {
  await Promise.all([Token, Config, Cooldown, Vote, Voter, Round, SystemAuto, SystemPoint].map((m) => m.deleteMany({})));
  systemAuto.events.removeAllListeners();
});

// ── what it does ─────────────────────────────────────────────────────────
test("off is the default: nothing is added until the switch is turned on", async () => {
  await board(3);
  expect(await systemAuto.state()).toMatchObject({ enabled: false, focus: null });
  expect(await systemAuto.tick()).toMatchObject({ ran: false, added: 0, why: "off" });
  expect(await SystemPoint.countDocuments()).toBe(0);
});

test("on: it runs by itself, ONE system point a minute, only for the DexRank top 10", async () => {
  await board(12); // T0 … T11, T0 first; T10 and T11 are outside the top 10
  await systemAuto.setEnabled(true, OWNER);
  const next = clock();
  const rng = seeded();
  for (let i = 0; i < 40; i++) expect(await systemAuto.tick({ now: next(), rng })).toMatchObject({ ran: true, added: 1 });
  const got = await points();
  expect(Object.values(got).reduce((a, b) => a + b, 0)).toBe(40);
  const top10 = new Set(Array.from({ length: 10 }, (_, i) => key(i)));
  for (const k of Object.keys(got)) expect(top10.has(k)).toBe(true);
  expect(got[key(10)]).toBeUndefined();
  expect(got[key(11)]).toBeUndefined();
});

test("it stays on one token for a random 1–5 minutes, then moves to ANOTHER one", async () => {
  await board(10);
  await systemAuto.setEnabled(true, OWNER);
  const next = clock();
  const rng = seeded(11);
  const seq = [];
  for (let i = 0; i < 240; i++) seq.push(await systemAuto.tick({ now: next(), rng }));
  // cut the minutes into stints: a tick that reports `stint` starts one
  const stints = [];
  for (const r of seq) {
    if (r.stint != null) stints.push({ key: r.token.tokenKey, announced: r.stint, minutes: 0 });
    stints[stints.length - 1].minutes += 1;
    expect(r.token.tokenKey).toBe(stints[stints.length - 1].key);
  }
  expect(stints.length).toBeGreaterThan(40);
  stints.slice(0, -1).forEach((s, i) => {
    expect(s.minutes).toBe(s.announced); // it stays exactly as long as it drew
    expect(s.minutes).toBeGreaterThanOrEqual(systemAuto.STINT_MIN);
    expect(s.minutes).toBeLessThanOrEqual(systemAuto.STINT_MAX);
    expect(stints[i + 1].key).not.toBe(s.key); // then another token
  });
  // every length from 1 to 5 turns up
  expect(new Set(stints.slice(0, -1).map((s) => s.minutes))).toEqual(new Set([1, 2, 3, 4, 5]));
});

test("so the tokens end up with DIFFERENT numbers, and the state says which one it is on", async () => {
  await board(10);
  await systemAuto.setEnabled(true, OWNER);
  const next = clock();
  const rng = seeded(3);
  for (let i = 0; i < 600; i++) await systemAuto.tick({ now: next(), rng });
  const got = Object.values(await points());
  expect(got).toHaveLength(10); // every top 10 token got some
  expect(got.reduce((a, b) => a + b, 0)).toBe(600);
  expect(new Set(got).size).toBeGreaterThanOrEqual(6); // uneven, never one share for all
  expect(Math.max(...got)).toBeGreaterThan(Math.min(...got));

  // mid-stint: the panel can say which token and for how long
  await SystemAuto.updateOne({ _id: "system" }, { $set: { focusLeft: 0 } });
  await systemAuto.tick({ now: next(), rng: scripted(0, 0.99) }); // first of the pool, the longest stint
  const st = await systemAuto.state();
  expect(st.focus).toMatchObject({ minutesLeft: systemAuto.STINT_MAX - 1 });
  expect(st.focus.symbol).toMatch(/^T\d$/);
});

test("never more than one a minute: runs at once, or again inside the minute, count once", async () => {
  await board(4);
  await systemAuto.setEnabled(true, OWNER);
  const now = new Date();
  const r = await Promise.all([systemAuto.tick({ now }), systemAuto.tick({ now }), systemAuto.tick({ now })]);
  expect(r.filter((x) => x.added).length).toBe(1);
  expect(await total()).toBe(1);
  expect((await systemAuto.tick({ now: new Date(now.getTime() + 10000) })).added).toBe(0);
  // OFF then ON inside the minute is not a second point either
  await systemAuto.setEnabled(false, OWNER);
  await systemAuto.setEnabled(true, OWNER);
  expect((await systemAuto.tick({ now: new Date(now.getTime() + 20000) })).added).toBe(0);
  expect(await total()).toBe(1);
  expect((await systemAuto.tick({ now: new Date(now.getTime() + 60000) })).added).toBe(1);
  expect(await total()).toBe(2);
});

test("a paused token gets none, and the system leaves a token that is paused or drops out of the top 10", async () => {
  await board(3);
  await Token.updateOne({ tokenKey: key(2) }, { $set: { paused: true } });
  await systemAuto.setEnabled(true, OWNER);
  const next = clock();
  // the first of the pool, for the longest stint
  const first = await systemAuto.tick({ now: next(), rng: scripted(0, 0.99) });
  expect(first).toMatchObject({ stint: 5, minutesLeft: 4, token: { tokenKey: key(0) } });
  await Token.updateOne({ tokenKey: key(0) }, { $set: { paused: true } });
  const moved = await systemAuto.tick({ now: next(), rng: scripted(0, 0) });
  expect(moved.token.tokenKey).toBe(key(1)); // the only token left that can take one
  expect(moved.stint).toBe(1);
  const rng = seeded(5);
  for (let i = 0; i < 30; i++) await systemAuto.tick({ now: next(), rng });
  const got = await points();
  expect(got[key(2)]).toBeUndefined();
  expect(got[key(0)]).toBe(1);

  // nothing on the board at all: it runs and adds nothing
  await Token.updateMany({}, { $set: { paused: true } });
  expect(await systemAuto.tick({ now: next() })).toMatchObject({ ran: true, added: 0 });
});

test("the switch: flipped atomically, reported once, OFF stops it, and it belongs to nobody", async () => {
  await board(2);
  const seen = [];
  systemAuto.events.on("on", (e) => seen.push(["on", e.by]));
  systemAuto.events.on("off", (e) => seen.push(["off", e.by]));
  await Promise.all([systemAuto.setEnabled(true, OWNER), systemAuto.setEnabled(true, { id: "2", first_name: "Second" })]);
  await systemAuto.setEnabled(true, OWNER);
  expect(seen.filter((s) => s[0] === "on")).toHaveLength(1);
  expect(await SystemAuto.countDocuments()).toBe(1); // ONE switch, not one per admin
  const next = clock();
  expect((await systemAuto.tick({ now: next() })).added).toBe(1);

  // anybody may turn off what somebody else turned on
  const off = await systemAuto.setEnabled(false, { id: "2", first_name: "Second" });
  expect(off).toMatchObject({ enabled: false, focus: null, switchedBy: "Second" });
  expect(seen.pop()).toEqual(["off", "Second"]);
  expect((await systemAuto.tick({ now: next() })).added).toBe(0);
  expect(await total()).toBe(1);
  expect(systemAuto.byLabel({ username: "@owner" })).toBe("@owner");
});

// ── what it must never do ────────────────────────────────────────────────
test("A SYSTEM POINT IS NOT A VOTE: no vote count, no vote log entry, no standing changes", async () => {
  await board(3, (i) => [5, 3, 0][i]);
  await castVote({ tokenKey: key(1), voter: { id: "42", username: "fan" }, source: "web" }); // one real vote: T1 = 4
  const before = {
    tokens: await Token.find().sort({ tokenKey: 1 }).select("tokenKey totalVotes periodVotes lastVoteAt lastTrendingThreshold trendingUntil").lean(),
    order: (await rankRows({ limit: 50 })).rows.map((r) => [r.tokenKey, r.rank, r.totalVotes]),
    standings: await Promise.all([0, 1, 2].map((i) => standing(key(i)))),
  };
  await systemAuto.setEnabled(true, OWNER);
  const next = clock();
  const rng = seeded(9);
  for (let i = 0; i < 120; i++) await systemAuto.tick({ now: next(), rng });
  expect(await total()).toBe(120);

  expect(await Token.find().sort({ tokenKey: 1 }).select("tokenKey totalVotes periodVotes lastVoteAt lastTrendingThreshold trendingUntil").lean()).toEqual(before.tokens);
  expect((await rankRows({ limit: 50 })).rows.map((r) => [r.tokenKey, r.rank, r.totalVotes])).toEqual(before.order);
  expect(await Promise.all([0, 1, 2].map((i) => standing(key(i))))).toEqual(before.standings);
  // the vote log holds the one real vote and nothing the system made
  expect(await Vote.countDocuments()).toBe(1);
  expect(await Vote.distinct("source")).toEqual(["web"]);
  expect(await Voter.countDocuments()).toBe(1);
});

test("it can never trend a token: the threshold counts votes only", async () => {
  await Config.get();
  await Config.updateOne({ _id: "dexvote" }, { $set: { trendingThreshold: 5 } });
  await board(1, () => 4); // one vote short of trending
  await systemAuto.setEnabled(true, OWNER);
  const next = clock();
  for (let i = 0; i < 30; i++) await systemAuto.tick({ now: next() });
  expect((await points())[key(0)]).toBe(30);
  expect(await Token.findOne({ tokenKey: key(0) }).lean()).toMatchObject({ totalVotes: 4, lastTrendingThreshold: 0, trendingUntil: null });
  // the real fifth vote is what trends it
  const r = await castVote({ tokenKey: key(0), voter: { id: "42" }, source: "web" });
  expect(r.trending).toBeTruthy();
  expect(r.standing.totalVotes).toBe(5);
});

test("DexRank is ranked by votes only: a token full of system points stays below ONE real vote", async () => {
  await board(2, (i) => [1, 0][i]);
  await SystemPoint.create({ _id: `1|${key(1)}`, round: 1, tokenKey: key(1), symbol: "T1", count: 5000 });
  const lb = await request(app).get("/api/leaderboard").expect(200);
  expect(lb.body.rows.map((r) => [r.tokenKey, r.rank, r.totalVotes, r.systemCount])).toEqual([
    [key(0), 1, 1, 0],
    [key(1), 2, 0, 5000],
  ]);
  expect(lb.body.sort).toBe("totalVotes");
  // attaching the points changes neither the votes nor the order of the rows
  const { rows } = await rankRows({ limit: 50 });
  const withPoints = await systemAuto.withSystem(rows);
  expect(withPoints.map((r) => r.tokenKey)).toEqual(rows.map((r) => r.tokenKey));
  expect(withPoints.map((r) => r.totalVotes)).toEqual(rows.map((r) => r.totalVotes));
});

test("the round results are votes only, and a new round starts the system at zero", async () => {
  await board(2, (i) => [3, 0][i]);
  await systemAuto.setEnabled(true, OWNER);
  const next = clock();
  const rng = seeded(2);
  for (let i = 0; i < 20; i++) await systemAuto.tick({ now: next(), rng });
  expect(await total(1)).toBe(20);

  const rolled = await rolloverIfExpired({ force: true });
  expect(rolled.top).toEqual([expect.objectContaining({ tokenKey: key(0), votes: 3 })]); // T1 had system points and no vote: not a winner
  expect((await Round.findOne({ number: 1 }).lean()).top.map((t) => t.votes)).toEqual([3]);
  expect(render.roundResultText({ round: { number: 1, top: rolled.top }, cfg: {} })).not.toMatch(/system/i);

  // round 2: the board shows no system number until the system adds one
  const { rows } = await rankRows({ limit: 50 });
  expect((await systemAuto.withSystem(rows)).map((r) => r.systemCount)).toEqual([0, 0]);
  const r = await systemAuto.tick({ now: next(), rng });
  expect(r).toMatchObject({ added: 1, round: 2, count: 1 });
  expect(r.stint).not.toBeNull(); // a new round is a new stint
  expect(await total(2)).toBe(1);
  expect(await total(1)).toBe(20); // the round just finished is kept…
  await rolloverIfExpired({ force: true });
  await systemAuto.tick({ now: next(), rng });
  expect(await total(1)).toBe(0); // …and older ones are dropped
});

test("a round that has run out is rolled BEFORE a point is added", async () => {
  await board(1, () => 2);
  await systemAuto.setEnabled(true, OWNER);
  await Config.get();
  await Config.updateOne({ _id: "dexvote" }, { $set: { periodStartedAt: new Date(Date.now() - 3 * 86400000) } });
  const r = await systemAuto.tick({ now: new Date() });
  expect(r).toMatchObject({ added: 1, round: 2 });
  expect(await total(1)).toBe(0);
  expect(await total(2)).toBe(1);
  expect((await Round.findOne({ number: 1 }).lean()).top.map((t) => t.votes)).toEqual([2]);
  expect((await Config.get()).roundNumber).toBe(2);
});

test("every surface that shows a system number says what it is, and never adds it to the votes", async () => {
  await board(2, (i) => [12, 3][i]);
  await SystemPoint.create({ _id: `1|${key(1)}`, round: 1, tokenKey: key(1), symbol: "T1", count: 7 });
  const rows = await systemAuto.withSystem((await rankRows({ limit: 50 })).rows);
  const text = render.leaderboardText({ rows, cfg: {} });
  const [, , first, second] = text.split("\n");
  expect(first).toMatch(/\$T0<\/a>.* — 12$/); // no system number: nothing added to the row
  expect(second).toMatch(/\$T1<\/a>.* — 3 · system \+7$/); // 3 votes, and 7 beside them: never "10"
  expect(text).not.toMatch(/— 10\b/);
  expect(text.match(/They are not votes/g)).toHaveLength(1);
  expect(text).toContain(render.SYSTEM_LEGEND);

  // an operator's own /dexrank template cannot lose the legend
  const custom = render.leaderboardText({ rows, cfg: { textTemplates: { leaderboard: { text: "{title}\n{rows}", entities: [] } } }, endsAt: new Date(Date.now() + 3600e3) });
  expect(custom).toContain(render.SYSTEM_LEGEND);
  expect(custom).toMatch(/system \+7/);
  expect(custom.indexOf(render.SYSTEM_LEGEND)).toBeLessThan(custom.indexOf("Resets in"));

  // no system number on the board: no legend, and the word does not appear
  const plain = render.leaderboardText({ rows: (await rankRows({ limit: 50 })).rows, cfg: {} });
  expect(plain).not.toMatch(/system/i);
  // the Top 3 block of a vote banner and the 24h list take plain rows: votes only
  expect(render.top3Block({}, (await rankRows({ limit: 3 })).rows)).not.toMatch(/system/i);
  expect(render.systemTag(0)).toBe("");
  expect(render.systemTag(1234)).toBe(" · system +1,234");

  // the post that announces ONE point: the system number and the votes apart, labelled, never the vote wording
  const post = render.systemPointCaption({ token: { symbol: "T1", chain: "bsc", tokenAddress: addr(1) }, standing: await standing(key(1)), cfg: {}, count: 7 });
  expect(post).toMatch(/^✨ <b>System point for <a [^>]*>\$T1<\/a><\/b>/);
  expect(post).toMatch(/System:<\/b><\/u> \+7 this round \(not votes\)/);
  expect(post).toMatch(/Total Dexvotes:<\/b><\/u> 3 /); // never 10
  expect(post).not.toMatch(/\b10\b/);
  expect(post).toContain(render.SYSTEM_LEGEND);
  expect(post).not.toMatch(/new Dexvote|has received|Dexvoted/i);
  // and no operator template can replace it (a saved "vote" template would lose the label)
  const tpl = { textTemplates: { vote: { text: "{symbol} has received a new Dexvote!", entities: [] } } };
  expect(render.systemPointCaption({ token: { symbol: "T1" }, standing: { totalVotes: 3, rank: 2 }, cfg: tpl, count: 7 })).toMatch(/System point for \$T1[\s\S]*They are not votes/);
});

test("the auto channel texts: the switch, and the hourly summary with votes and system points apart", async () => {
  await board(2, (i) => [9, 1][i]);
  await systemAuto.setEnabled(true, OWNER);
  await systemAuto.tick({ now: new Date(), rng: scripted(0.99, 0.5) }); // the last of the pool (T1), 3 minutes
  const sum = await systemAuto.summary();
  expect(sum).toMatchObject({ round: 1, total: 1, state: { enabled: true, focus: { symbol: "T1", minutesLeft: 2 } } });
  expect(sum.tokens.map((t) => [t.symbol, t.votes, t.system])).toEqual([["T0", 9, 0], ["T1", 1, 1]]);
  const text = render.systemReportText({ cfg: {}, ...sum });
  expect(text).toMatch(/System auto<\/b> · round 1 · system \+1 this round/);
  expect(text).toMatch(/#1 .*\$T0<\/a> — 9 votes\n/);
  expect(text).toMatch(/#2 .*\$T1<\/a> — 1 vote · system \+1$/m);
  expect(text).toMatch(/Now on \$T1 for 2 more min/);
  expect(text).toContain(render.SYSTEM_LEGEND);
  expect(render.systemSwitchText({ cfg: {}, on: true, by: "@owner" })).toMatch(/System auto ON<\/b> · by @owner[\s\S]*never counted as votes/);
  expect(render.systemSwitchText({ cfg: {}, on: false, by: "" })).toMatch(/System auto OFF<\/b>$/);

  // the summary is claimed once an hour, counted from the switch
  const t0 = Date.now();
  expect(await systemAuto.claimReport(new Date(t0 + 59 * 60000))).toBe(false);
  expect(await systemAuto.claimReport(new Date(t0 + 61 * 60000))).toBe(true);
  expect(await systemAuto.claimReport(new Date(t0 + 62 * 60000))).toBe(false);
  await systemAuto.setEnabled(false, OWNER);
  expect(await systemAuto.claimReport(new Date(t0 + 300 * 60000))).toBe(false); // off: no summary
});

test("the website shows VOTES only: it reads no system number at all, so it can never add one to a count", () => {
  const fs = require("fs");
  const path = require("path");
  const dir = path.join(__dirname, "..", "..", "web", "src");
  const files = fs.readdirSync(dir).filter((f) => /\.(jsx?|css)$/.test(f));
  expect(files).toEqual(expect.arrayContaining(["App.jsx", "styles.css"]));
  for (const f of files) {
    const src = fs.readFileSync(path.join(dir, f), "utf8");
    expect([f, /systemCount|system \+|dv-row-sys|dv-sys-note/.test(src)]).toEqual([f, false]);
  }
  // the number a row prints is the token's votes
  const app = fs.readFileSync(path.join(dir, "App.jsx"), "utf8");
  expect(app).toMatch(/const score = \(r\) => r\.totalVotes;/);
  expect(app).toMatch(/<b>\{fmt\(score\(r\)\)\}<\/b>/);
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
  expect(off.body).toMatchObject({ ok: true, round: 1, system: { enabled: false, focus: null, total: 0, top: 10, stint: [1, 5] } });
  expect(off.body.roundEndsAt).toBeTruthy();
  expect(off.body.tokens.map((t) => [t.rank, t.symbol, t.votes, t.system])).toEqual([[1, "T0", 4, 0], [2, "T1", 2, 0], [3, "T2", 0, 0]]);

  const on = await call({ action: "on", by: OWNER }).expect(200);
  expect(on.body.system).toMatchObject({ enabled: true, switchedBy: "@owner" });
  await systemAuto.tick({ now: new Date(), rng: scripted(0, 0.5) });
  const panel = await call({ action: "panel" }).expect(200);
  expect(panel.body.system).toMatchObject({ enabled: true, total: 1, focus: { symbol: "T0", minutesLeft: 2 } });
  expect(panel.body.tokens[0]).toMatchObject({ symbol: "T0", votes: 4, system: 1 });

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
