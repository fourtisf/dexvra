/**
 * Auto vote (services/autoVote.js): a voter's OWN vote, cast for them once a round.
 * The rules that keep it honest are the ones pinned here: one per account per
 * round, only that account's vote, through castVote() (ban, cooldown, pause),
 * and every auto vote visible as source "auto".
 */
const request = require("supertest");
const { connectTestDb, closeTestDb, makeInitData, fakeLookup } = require("./helpers");

process.env.BOT_TOKEN = "123456:TEST-token";
process.env.SESSION_SECRET = "s".repeat(40);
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
const alice = { id: "1", username: "alice", first_name: "Alice" };
const bob = { id: "2", username: "bob", first_name: "Bob" };
const quiet = { warn() {}, log() {} };
let one;
let two;
let app;

beforeAll(async () => {
  await connectTestDb("autovote");
  app = createApp();
});
afterAll(closeTestDb);
beforeEach(async () => {
  await Promise.all([Token, Config, Cooldown, Vote, Voter, AutoVote, Round].map((m) => m.deleteMany({})));
  one = (await activate({ address: CA, groupId: "-100", lookup })).token;
  two = (await activate({ address: CA2, groupId: "-200", lookup })).token;
});

const votesOf = async (t) => (await Token.findById(t._id).lean()).totalVotes;

test("on: the voter's own vote goes in once this round, logged as an auto vote", async () => {
  await autoVote.set(alice, one.tokenKey);
  const r = await autoVote.runDue({ log: quiet });
  expect(r).toEqual({ cast: 1, retry: 0, skipped: 0 });
  expect(await votesOf(one)).toBe(1);
  const v = await Vote.findOne().lean();
  expect(v).toMatchObject({ userId: "1", tokenKey: one.tokenKey, source: "auto" });
  expect((await autoVote.get("1")).votedThisRound).toBe(true);
});

test("never more than once a round, however often it runs", async () => {
  await autoVote.set(alice, one.tokenKey);
  await autoVote.runDue({ log: quiet });
  await Cooldown.deleteMany({}); // even with the voter's own cooldown over
  await autoVote.runDue({ log: quiet });
  await autoVote.runDue({ log: quiet });
  expect(await votesOf(one)).toBe(1);
});

test("two runs at once cast it once (the claim is atomic)", async () => {
  await autoVote.set(alice, one.tokenKey);
  await Promise.all([autoVote.runDue({ log: quiet }), autoVote.runDue({ log: quiet }), autoVote.runDue({ log: quiet })]);
  expect(await votesOf(one)).toBe(1);
});

test("one account holds ONE auto vote: moving it does not give a second vote this round", async () => {
  await autoVote.set(alice, one.tokenKey);
  await autoVote.runDue({ log: quiet });
  await autoVote.set(alice, two.tokenKey);
  await Cooldown.deleteMany({});
  await autoVote.runDue({ log: quiet });
  expect(await votesOf(one)).toBe(1);
  expect(await votesOf(two)).toBe(0);
  expect(await AutoVote.countDocuments()).toBe(1);
});

test("a new round: every auto vote goes in again, and the board counts it after the reset", async () => {
  await autoVote.set(alice, one.tokenKey);
  await autoVote.set(bob, one.tokenKey);
  await autoVote.runDue({ log: quiet });
  expect(await votesOf(one)).toBe(2);
  await Config.updateOne({ _id: "dexvote" }, { $set: { periodStartedAt: new Date(Date.now() - 3 * 86400000) } });
  await Cooldown.deleteMany({});
  // runDue rolls the round itself first, so the new votes are not wiped by the reset
  const r = await autoVote.runDue({ log: quiet });
  expect(r.cast).toBe(2);
  expect(await votesOf(one)).toBe(2);
  expect((await Config.get()).roundNumber).toBe(2);
  expect(await rolloverIfExpired()).toBeNull();
});

test("the voter's cooldown is respected: it waits, then goes in on a later run", async () => {
  await autoVote.set(alice, one.tokenKey);
  await Cooldown.create({ _id: `1|${one._id}`, expiresAt: new Date(Date.now() + 60000) });
  expect(await autoVote.runDue({ log: quiet })).toEqual({ cast: 0, retry: 1, skipped: 0 });
  expect(await votesOf(one)).toBe(0);
  await Cooldown.deleteMany({});
  expect((await autoVote.runDue({ log: quiet })).cast).toBe(1);
});

test("a banned voter's auto vote is turned off; a paused token is skipped this round and says why", async () => {
  await Voter.create({ userId: "1", banned: true, bannedReason: "abuse" });
  await autoVote.set(alice, one.tokenKey);
  await autoVote.set(bob, two.tokenKey);
  await Token.updateOne({ _id: two._id }, { $set: { paused: true } });
  const skipped = [];
  const r = await autoVote.runDue({ log: quiet, onSkip: (d, why) => skipped.push([d._id, why]) });
  expect(r).toEqual({ cast: 0, retry: 0, skipped: 2 });
  expect(await votesOf(one)).toBe(0);
  expect((await AutoVote.findById("1").lean()).enabled).toBe(false);
  expect(skipped).toEqual(expect.arrayContaining([["2", "Voting is paused for this token"]]));
  // paused: not retried every minute
  expect((await autoVote.runDue({ log: quiet })).skipped).toBe(0);
});

test("off: nothing goes in", async () => {
  await autoVote.set(alice, one.tokenKey);
  await autoVote.clear("1");
  expect((await autoVote.runDue({ log: quiet })).cast).toBe(0);
  expect(await votesOf(one)).toBe(0);
  expect((await autoVote.get("1")).enabled).toBe(false);
});

test("a token that is not on the board cannot be picked", async () => {
  await expect(autoVote.set(alice, "bsc:0xnope")).rejects.toMatchObject({ code: "NOT_FOUND" });
  await expect(autoVote.set(null, one.tokenKey)).rejects.toMatchObject({ code: "NO_AUTH" });
});

test("API: needs a login, sets / reads / clears the caller's OWN auto vote, and the board shows auto votes", async () => {
  await request(app).put("/api/me/autovote").send({ tokenKey: one.tokenKey }).expect(401);
  const asAlice = makeInitData({ id: 1, first_name: "Alice" }, process.env.BOT_TOKEN);
  const none = await request(app).get("/api/me/autovote").set("X-Telegram-Init-Data", asAlice).expect(200);
  expect(none.body.autoVote).toBeNull();

  const on = await request(app).put("/api/me/autovote").set("X-Telegram-Init-Data", asAlice).send({ tokenKey: one.tokenKey }).expect(200);
  expect(on.body.autoVote).toMatchObject({ tokenKey: one.tokenKey, symbol: "ONE", enabled: true, votedThisRound: false });
  await request(app).put("/api/me/autovote").set("X-Telegram-Init-Data", asAlice).send({ tokenKey: "bsc:0xnope" }).expect(404);

  await autoVote.runDue({ log: quiet });
  const lb = await request(app).get("/api/leaderboard").expect(200);
  expect(lb.body.rows.find((r) => r.tokenKey === one.tokenKey)).toMatchObject({ totalVotes: 1, autoVotes: 1 });
  expect(lb.body.rows.find((r) => r.tokenKey === two.tokenKey)).toMatchObject({ autoVotes: 0 });

  const off = await request(app).delete("/api/me/autovote").set("X-Telegram-Init-Data", asAlice).expect(200);
  expect(off.body.autoVote).toMatchObject({ enabled: false });
});
