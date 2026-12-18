/**
 * Auto vote (services/autoVote.js) is RETIRED. It was an admin's own vote, cast
 * for them once a round from @dexvraadminbot. Since 2026-12-18 "auto" is ONE
 * system switch that boosts a token's SCORE (services/systemAuto.js,
 * test/systemAuto.test.js). A boost is no person's vote: it writes no Vote.
 *
 * What is pinned here: nothing casts a vote IN SOMEBODY'S NAME any more, an auto vote
 * that was still on is turned off, and the auto votes already inside this
 * round's totals stay labelled until the round resets.
 */
const request = require("supertest");
const { connectTestDb, closeTestDb, makeInitData, fakeLookup } = require("./helpers");

process.env.BOT_TOKEN = "123456:TEST-token";
process.env.SESSION_SECRET = "s".repeat(40);
jest.mock("../src/lib/dexscreener", () => ({ lookupToken: async () => null, topBoostedTokens: async () => [] }));

const { createApp } = require("../src/app");
const { Token, Config, Cooldown, Vote, Voter, AutoVote, Round, SystemAuto, SystemPoint } = require("../src/models");
const { activate } = require("../src/services/tokenService");
const autoVote = require("../src/services/autoVote");
const systemAuto = require("../src/services/systemAuto");
const { rolloverIfExpired } = require("../src/services/rounds");

const CA = "0x" + "1".repeat(40);
const CA2 = "0x" + "2".repeat(40);
const lookup = fakeLookup({
  [CA]: { chain: "bsc", address: CA, name: "One", symbol: "ONE", logoUrl: "", pairUrl: "" },
  [CA2]: { chain: "base", address: CA2, name: "Two", symbol: "TWO", logoUrl: "", pairUrl: "" },
});
let one;
let two;
let app;
const SECRET = "r".repeat(32);

beforeAll(async () => {
  await connectTestDb("autovote");
  app = createApp({ relaySecret: SECRET });
});
afterAll(closeTestDb);
beforeEach(async () => {
  await Promise.all([Token, Config, Cooldown, Vote, Voter, AutoVote, Round, SystemAuto, SystemPoint].map((m) => m.deleteMany({})));
  one = (await activate({ address: CA, groupId: "-100", lookup })).token;
  two = (await activate({ address: CA2, groupId: "-200", lookup })).token;
});

const votesOf = async (t) => (await Token.findById(t._id).lean()).totalVotes;
const call = (body) => request(app).post("/internal/autovote").set("x-dexvote-relay-secret", SECRET).send(body);

test("the service casts nothing: there is no way left to vote for somebody", () => {
  expect(Object.keys(autoVote).sort()).toEqual(["RETIRED", "castThisRound", "retireAll"]);
});

test("an auto vote that was still on is turned off, whoever set it, and says why", async () => {
  await AutoVote.create({ _id: "1", tokenKey: one.tokenKey, symbol: "ONE", enabled: true, byAdmin: true, mode: "rotate", lastRound: 0 });
  await AutoVote.create({ _id: "9", tokenKey: two.tokenKey, symbol: "TWO", enabled: true, lastRound: 0 });
  await AutoVote.create({ _id: "5", tokenKey: two.tokenKey, symbol: "TWO", enabled: false, lastError: "old" });
  expect(await autoVote.retireAll()).toBe(2);
  expect(await AutoVote.countDocuments({ enabled: true })).toBe(0);
  expect(await AutoVote.findById("1").lean()).toMatchObject({ enabled: false, lastError: autoVote.RETIRED });
  expect((await AutoVote.findById("5").lean()).lastError).toBe("old");
  expect(await autoVote.retireAll()).toBe(0);
});

test("turning the system ON casts no vote in anybody's name, for the admin who tapped it or for an old auto vote", async () => {
  await AutoVote.create({ _id: "1", tokenKey: one.tokenKey, symbol: "ONE", enabled: true, byAdmin: true, mode: "rotate", lastRound: 0 });
  const on = await call({ action: "on", by: { id: "1", username: "alice" } }).expect(200);
  expect(on.body.system.enabled).toBe(true);
  expect(on.body.autoVote).toBeUndefined();
  let t = Date.now();
  for (let i = 0; i < 12; i++) await systemAuto.tick({ now: new Date((t += 400000)) }); // past the longest gap: every tick is due
  // a round boundary used to be when every auto vote went in
  await Config.updateOne({ _id: "dexvote" }, { $set: { periodStartedAt: new Date(Date.now() - 3 * 86400000) } });
  await systemAuto.tick({ now: new Date((t += 400000)) });
  expect((await Config.get()).roundNumber).toBe(2);
  expect(await rolloverIfExpired()).toBeNull();
  // the boosts moved the score, and not one of them is a vote in anybody's name
  expect(await Vote.countDocuments()).toBe(0);
  expect(await Voter.countDocuments()).toBe(0);
  const boosted = (await SystemPoint.find({ round: 2 }).lean()).reduce((a, p) => a + p.count, 0);
  expect((await votesOf(one)) + (await votesOf(two))).toBe(boosted);
  expect((await AutoVote.findById("1").lean()).lastRound).toBe(0); // never claimed again
});

test("auto votes already counted this round stay labelled; next round there are none", async () => {
  await Config.get();
  const since = Date.now() - 3600e3; // the round began an hour ago
  await Config.updateOne({ _id: "dexvote" }, { $set: { periodStartedAt: new Date(since) } });
  await Token.updateOne({ _id: one._id }, { $set: { totalVotes: 3, periodVotes: 3 } });
  await Vote.insertMany([
    { tokenKey: one.tokenKey, tokenId: one._id, userId: "1", groupId: "-100", source: "auto", createdAt: new Date(since + 1000) },
    { tokenKey: one.tokenKey, tokenId: one._id, userId: "2", groupId: "-100", source: "auto", createdAt: new Date(since + 2000) },
    { tokenKey: one.tokenKey, tokenId: one._id, userId: "3", groupId: "-100", source: "web", createdAt: new Date(since + 3000) },
    { tokenKey: two.tokenKey, tokenId: two._id, userId: "1", groupId: "-200", source: "auto", createdAt: new Date(since - 1000) }, // the round before
  ]);
  expect(await autoVote.castThisRound(new Date(since))).toEqual({ [one.tokenKey]: 2 });
  const lb = await request(app).get("/api/leaderboard").expect(200);
  expect(lb.body.rows.find((r) => r.tokenKey === one.tokenKey)).toMatchObject({ totalVotes: 3, autoVotes: 2 });
  expect(lb.body.rows.find((r) => r.tokenKey === two.tokenKey)).toMatchObject({ totalVotes: 0, autoVotes: 0 });

  await rolloverIfExpired({ force: true });
  const next = await request(app).get("/api/leaderboard").expect(200);
  expect(next.body.rows.map((r) => [r.totalVotes, r.autoVotes])).toEqual([[0, 0], [0, 0]]);
});

test("no public route: the website API cannot turn anything on or off", async () => {
  const asAlice = makeInitData({ id: 1, first_name: "Alice" }, process.env.BOT_TOKEN);
  await request(app).put("/api/me/autovote").set("X-Telegram-Init-Data", asAlice).send({ tokenKey: one.tokenKey }).expect(404);
  await request(app).delete("/api/me/autovote").set("X-Telegram-Init-Data", asAlice).expect(404);
  expect(await AutoVote.countDocuments()).toBe(0);
  expect((await systemAuto.state()).enabled).toBe(false);
});

test("internal route: the old 'pick a token' call is refused, and the panel lists no admins", async () => {
  const panel = await call({ action: "panel", userId: "1" }).expect(200);
  expect(panel.body.autoVote).toBeUndefined();
  expect(panel.body.on).toBeUndefined(); // no "admins with auto vote on": it is one system switch
  expect(panel.body.tokens.map((t) => t.symbol).sort()).toEqual(["ONE", "TWO"]);
  expect(panel.body.tokens[0].id).toBeUndefined(); // nothing to pick
  await call({ action: "set", voter: { id: "1", username: "alice" }, tokenId: String(one._id) }).expect(400);
  expect(await AutoVote.countDocuments()).toBe(0);
  expect(await Vote.countDocuments()).toBe(0);
});
