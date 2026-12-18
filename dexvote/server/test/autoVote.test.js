/**
 * Auto vote (services/autoVote.js) is RETIRED. It was an admin's own vote, cast
 * for them once a round from @dexvraadminbot. Nothing replaced it: there is no
 * auto anything in DexVote any more (the system point switch was removed too).
 *
 * What is pinned here: nothing casts a vote for anybody any more, an auto vote
 * that was still on is turned off, and the auto votes already inside this
 * round's totals stay labelled until the round resets.
 */
const request = require("supertest");
const { connectTestDb, closeTestDb, makeInitData, fakeLookup } = require("./helpers");

process.env.BOT_TOKEN = "123456:TEST-token";
process.env.SESSION_SECRET = "s".repeat(40);
jest.mock("../src/lib/dexscreener", () => ({ lookupToken: async () => null, topBoostedTokens: async () => [] }));

const { createApp } = require("../src/app");
const { Token, Config, Cooldown, Vote, Voter, AutoVote, Round } = require("../src/models");
const { activate } = require("../src/services/tokenService");
const autoVote = require("../src/services/autoVote");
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
  await Promise.all([Token, Config, Cooldown, Vote, Voter, AutoVote, Round].map((m) => m.deleteMany({})));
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
});

test("the system point switch is gone: its internal route answers nothing", async () => {
  for (const action of ["panel", "on", "off"]) await call({ action, by: { id: "1" } }).expect(404);
  expect(await Vote.countDocuments()).toBe(0);
  expect((await request(app).get("/api/leaderboard").expect(200)).body.rows.every((r) => !("systemCount" in r))).toBe(true);
});
