const { connectTestDb, closeTestDb, fakeLookup } = require("./helpers");
const { Token, Config, Cooldown, Voter, Round, Vote } = require("../src/models");
const { activate, ActivationError } = require("../src/services/tokenService");
const { castVote, VoteError } = require("../src/services/voteService");
const { rankRows, standing, trending24h } = require("../src/services/leaderboard");
const { rolloverIfExpired, topUpSeeds } = require("../src/services/rounds");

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

test("cooldown per group DexVote, like FourVote: another group's DexVote of the same token is its own window", async () => {
  const { a, b } = await setup();
  const r = await castVote({ tokenId: a._id, voter: alice, source: "button" });
  expect(r.token.totalVotes).toBe(1);
  await expect(castVote({ tokenId: a._id, voter: alice, source: "button" })).rejects.toMatchObject({ code: "COOLDOWN" });
  // the website votes on the highest-vote group doc (a): same window as a's button
  await expect(castVote({ tokenKey: a.tokenKey, voter: alice, source: "web" })).rejects.toMatchObject({ code: "COOLDOWN" });
  // the same token in ANOTHER group: a separate DexVote
  await castVote({ tokenId: b._id, voter: alice, source: "button" });
  await castVote({ tokenId: b._id, voter: bob, source: "miniapp" });
});

test("a new group's activation starts from the token's votes elsewhere (FourVote's seed); re-activation keeps its own", async () => {
  const a = (await activate({ address: CA, groupId: "-100", lookup })).token;
  await Token.updateOne({ _id: a._id }, { $set: { totalVotes: 50, periodVotes: 50 } });
  const b = (await activate({ address: CA, groupId: "-200", lookup })).token;
  expect(b.totalVotes).toBe(50);
  await Token.updateOne({ _id: b._id }, { $set: { totalVotes: 7, active: false } });
  const again = (await activate({ address: CA, groupId: "-200", lookup })).token;
  expect(again).toMatchObject({ totalVotes: 7, active: true });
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

test("DexRank: one row per token, ranked by totalVotes summed over groups; 24h trending", async () => {
  const { a, b, c } = await setup();
  await castVote({ tokenId: a._id, voter: alice, source: "button" });
  await castVote({ tokenId: b._id, voter: bob, source: "button" });
  await castVote({ tokenId: c._id, voter: alice, source: "button" });
  const { rows, field } = await rankRows();
  expect(field).toBe("totalVotes");
  expect(rows.map((r) => [r.symbol, r.totalVotes, r.groups])).toEqual([["ONE", 2, 2], ["TWO", 1, 1]]);
  expect((await standing(c.tokenKey)).rank).toBe(2);
  const tr = await trending24h();
  expect(tr[0]).toMatchObject({ symbol: "ONE", votes24h: 2, voters24h: 2 });
});

test("trending: crossing each threshold is claimed exactly once and opens a window", async () => {
  const { a } = await setup();
  await Config.get();
  await Config.updateOne({ _id: "dexvote" }, { $set: { trendingThreshold: 2, trendingDurationHours: 24 } });
  const r1 = await castVote({ tokenId: a._id, voter: alice, source: "button" });
  const r2 = await castVote({ tokenId: a._id, voter: bob, source: "button" });
  expect(r1.trending).toBeNull();
  expect(r2.trending).toMatchObject({ threshold: 2 });
  expect(new Date(r2.token.trendingUntil) - Date.now()).toBeGreaterThan(23 * 3600 * 1000);
  // Two claims racing on the same crossing: one winner.
  await Token.updateOne({ _id: a._id }, { $set: { totalVotes: 4 } });
  const { claimTrending } = require("../src/services/trending");
  const both = await Promise.all([claimTrending(a._id), claimTrending(a._id)]);
  expect(both.filter(Boolean).map((x) => x.threshold)).toEqual([4]);
  // Same tier again: nothing.
  const r3 = await castVote({ tokenId: a._id, voter: { id: "3" }, source: "button" });
  expect(r3.trending).toBeNull();
});

test("rollover: archives the Top, resets every count to 0, KEEPS the activations, reseeds, runs once", async () => {
  const { a } = await setup();
  await castVote({ tokenId: a._id, voter: alice, source: "button" });
  await Token.updateOne({ _id: a._id }, { $set: { lastTrendingThreshold: 1000, trendingUntil: new Date(Date.now() + 1e7) } });
  await Config.updateOne({ _id: "dexvote" }, { $set: { periodStartedAt: new Date(Date.now() - 3 * 86400000), periodDays: 2, seedLimit: 1 } });
  const SEED = "So11111111111111111111111111111111111111112";
  const seedDeps = {
    boosted: async () => [{ chain: "solana", address: SEED }],
    lookup: async () => ({ chain: "solana", address: SEED, name: "Seed", symbol: "$SEED", logoUrl: "", pairUrl: "" }),
    log: { warn() {} },
  };
  const results = await Promise.all([rolloverIfExpired({ seedDeps }), rolloverIfExpired({ seedDeps }), rolloverIfExpired({ seedDeps })]);
  expect(results.filter(Boolean)).toHaveLength(1);
  expect(results.find(Boolean).seeded).toBe(1);
  const round = await Round.findOne({ number: 1 }).lean();
  expect(round.top[0]).toMatchObject({ symbol: "ONE", votes: 1 });
  expect(round.groups.sort()).toEqual(["-100", "-200", "-300"]);
  const tok = await Token.findById(a._id).lean();
  expect(tok).toMatchObject({ active: true, totalVotes: 0, periodVotes: 0, lastTrendingThreshold: 0, trendingUntil: null });
  const seeded = await Token.findOne({ groupId: "dexvote-global" }).lean();
  expect(seeded).toMatchObject({ symbol: "SEED", tokenAddress: SEED, totalVotes: 0 });
  // A seeded token is votable from the website.
  const r = await castVote({ tokenKey: seeded.tokenKey, voter: bob, source: "web" });
  expect(r.token.totalVotes).toBe(1);
  expect((await Config.get()).roundNumber).toBe(2);
  expect(await rolloverIfExpired({ seedDeps })).toBeNull(); // new round not due yet
});

test("seeds: a seed people VOTED for survives the reset (votes back to 0); unvoted seeds are replaced", async () => {
  await setup();
  const A = "So11111111111111111111111111111111111111112";
  const B = "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB";
  const C = "EPjFWFd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
  const meta = { [A]: "AAA", [B]: "BBB", [C]: "CCC" };
  let list = [A, B];
  const seedDeps = {
    boosted: async () => list.map((address) => ({ chain: "solana", address })),
    lookup: async (address) => ({ chain: "solana", address, name: meta[address], symbol: meta[address], logoUrl: "", pairUrl: "" }),
    log: { warn() {} },
  };
  await Config.get(); // creates the doc, so the update below lands
  await Config.updateOne({ _id: "dexvote" }, { $set: { seedLimit: 2 } });
  // Between rounds the board is topped up (it used to wait for the 48 h boundary).
  expect(await topUpSeeds(seedDeps)).toBe(2);
  expect(await topUpSeeds(seedDeps)).toBe(0); // already full
  const a = await Token.findOne({ symbol: "AAA" }).lean();
  await castVote({ tokenKey: a.tokenKey, voter: alice, source: "web" }); // organic vote on a seed
  list = [C, B, A];
  await Config.updateOne({ _id: "dexvote" }, { $set: { periodStartedAt: new Date(Date.now() - 3 * 86400000), periodDays: 2 } });
  await rolloverIfExpired({ seedDeps });
  const seeds = await Token.find({ groupId: "dexvote-global" }).lean();
  expect(seeds.map((t) => t.symbol).sort()).toEqual(["AAA", "CCC"]);
  expect(seeds.every((t) => t.totalVotes === 0)).toBe(true);
});
