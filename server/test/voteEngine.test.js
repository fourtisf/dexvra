const { connectTestDb, closeTestDb, fakeLookup } = require("./helpers");
const { Token, Config, Cooldown, Voter, Round, Vote } = require("../src/models");
const { activate, ActivationError } = require("../src/services/tokenService");
const { castVote, VoteError } = require("../src/services/voteService");
const { rankRows, standing, trending24h } = require("../src/services/leaderboard");
const { rolloverIfExpired } = require("../src/services/rounds");

const CA = "0x" + "1".repeat(40);
const CA2 = "0x" + "2".repeat(40);
const lookup = fakeLookup({
  [CA]: { chain: "bsc", address: "0x" + "1".repeat(40), name: "One", symbol: "ONE", logoUrl: "", pairUrl: "https://dexscreener.com/bsc/x" },
  [CA2]: { chain: "base", address: CA2, name: "Two", symbol: "TWO", logoUrl: "", pairUrl: "" },
});
const alice = { id: "1", username: "alice", first_name: "Alice" };
const bob = { id: "2", username: "bob", first_name: "Bob" };

beforeAll(() => connectTestDb("engine"));
afterAll(closeTestDb);
beforeEach(async () => {
  await Promise.all([Token, Config, Cooldown, Voter, Round, Vote].map((m) => m.deleteMany({})));
});

async function setup() {
  const a = (await activate({ address: CA, groupId: "-100", lookup })).token;
  const b = (await activate({ address: CA, groupId: "-200", lookup })).token; // same token, 2nd group
  const c = (await activate({ address: CA2, groupId: "-300", lookup })).token;
  return { a, b, c };
}

test("activation refuses a token DexScreener does not know", async () => {
  await expect(activate({ address: "0x" + "9".repeat(40), groupId: "-1", lookup })).rejects.toMatchObject({ code: "NOT_TRADING" });
  await expect(activate({ address: "nope", groupId: "-1", lookup })).rejects.toBeInstanceOf(ActivationError);
});

test("re-activating the same token in the same group does not duplicate it", async () => {
  await activate({ address: CA, groupId: "-100", lookup });
  await activate({ address: CA, groupId: "-100", lookup });
  expect(await Token.countDocuments({ groupId: "-100" })).toBe(1);
});

test("a vote counts once, then the cooldown applies — across groups AND surfaces", async () => {
  const { a, b } = await setup();
  const r = await castVote({ tokenId: a._id, voter: alice, source: "button" });
  expect(r.token.totalVotes).toBe(1);
  // same token in ANOTHER group: same window (FourVote keyed per group doc)
  await expect(castVote({ tokenId: b._id, voter: alice, source: "button" })).rejects.toMatchObject({ code: "COOLDOWN" });
  // same token from the website
  await expect(castVote({ tokenKey: a.tokenKey, voter: alice, source: "web" })).rejects.toMatchObject({ code: "COOLDOWN" });
  // a different voter is fine
  await castVote({ tokenId: b._id, voter: bob, source: "miniapp" });
});

test("cooldown is atomic under concurrency: 10 parallel taps = 1 vote", async () => {
  const { a } = await setup();
  const results = await Promise.allSettled(Array.from({ length: 10 }, () => castVote({ tokenId: a._id, voter: alice, source: "button" })));
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect((await Token.findById(a._id)).totalVotes).toBe(1);
});

test("an expired cooldown lets the voter vote again", async () => {
  const { a } = await setup();
  await castVote({ tokenId: a._id, voter: alice, source: "button" });
  await Cooldown.updateMany({}, { $set: { expiresAt: new Date(Date.now() - 1000) } });
  await castVote({ tokenId: a._id, voter: alice, source: "button" });
  expect((await Token.findById(a._id)).totalVotes).toBe(2);
});

test("banned voters, paused and stopped tokens are refused", async () => {
  const { a, c } = await setup();
  await Voter.create({ userId: "1", banned: true, bannedReason: "bot farm" });
  await expect(castVote({ tokenId: a._id, voter: alice, source: "button" })).rejects.toMatchObject({ code: "BANNED", message: "bot farm" });
  await Token.updateOne({ _id: a._id }, { $set: { paused: true } });
  await expect(castVote({ tokenId: a._id, voter: bob, source: "button" })).rejects.toMatchObject({ code: "PAUSED" });
  await Token.updateOne({ _id: c._id }, { $set: { active: false } });
  await expect(castVote({ tokenId: c._id, voter: bob, source: "button" })).rejects.toMatchObject({ code: "NOT_FOUND" });
  expect(await Cooldown.countDocuments()).toBe(0); // a refusal never burns a window
});

test("per-minute cap across tokens", async () => {
  await setup();
  await Config.get();
  await Config.updateOne({ _id: "dexvote" }, { $set: { maxVotesPerMinute: 1 } });
  const t = await Token.find().lean();
  await castVote({ tokenId: t[0]._id, voter: alice, source: "button" });
  await expect(castVote({ tokenId: t[2]._id, voter: alice, source: "button" })).rejects.toMatchObject({ code: "RATE_LIMIT" });
});

test("leaderboard: one row per token, counts summed over groups; rank + trending", async () => {
  const { a, b, c } = await setup();
  await castVote({ tokenId: a._id, voter: alice, source: "button" });
  await castVote({ tokenId: b._id, voter: bob, source: "button" });
  await castVote({ tokenId: c._id, voter: alice, source: "button" });
  const { rows, field } = await rankRows();
  expect(field).toBe("periodVotes");
  expect(rows.map((r) => [r.symbol, r.periodVotes, r.groups])).toEqual([["ONE", 2, 2], ["TWO", 1, 1]]);
  expect((await standing(c.tokenKey)).rank).toBe(2);
  const tr = await trending24h();
  expect(tr[0]).toMatchObject({ symbol: "ONE", votes24h: 2, voters24h: 2 });
});

test("milestone is announced exactly once", async () => {
  const { a } = await setup();
  await Config.get();
  await Config.updateOne({ _id: "dexvote" }, { $set: { milestoneEvery: 2 } });
  const r1 = await castVote({ tokenId: a._id, voter: alice, source: "button" });
  const r2 = await castVote({ tokenId: a._id, voter: bob, source: "button" });
  expect([r1.milestone, r2.milestone]).toEqual([0, 2]);
  await Token.updateOne({ _id: a._id }, { $set: { totalVotes: 3 } }); // e.g. a re-run
  const r3 = await castVote({ tokenId: a._id, voter: { id: "3" }, source: "button" });
  expect(r3.milestone).toBe(4);
});

test("rollover: archives the round, zeroes the round counter, keeps tokens and totals, runs once", async () => {
  const { a } = await setup();
  await castVote({ tokenId: a._id, voter: alice, source: "button" });
  await Config.updateOne({ _id: "dexvote" }, { $set: { periodStartedAt: new Date(Date.now() - 3 * 86400000), periodDays: 2 } });
  const results = await Promise.all([rolloverIfExpired(), rolloverIfExpired(), rolloverIfExpired()]);
  expect(results.filter(Boolean)).toHaveLength(1);
  const round = await Round.findOne({ number: 1 }).lean();
  expect(round.top[0]).toMatchObject({ symbol: "ONE", votes: 1 });
  const tok = await Token.findById(a._id).lean();
  expect(tok).toMatchObject({ active: true, totalVotes: 1, periodVotes: 0 });
  expect((await Config.get()).roundNumber).toBe(2);
  expect(await rolloverIfExpired()).toBeNull(); // new round not due yet
});
