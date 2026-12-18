// Every token's own vote video is rendered ahead of its votes, a few at a time.
const { connectTestDb, closeTestDb } = require("./helpers");
const { Token, Config } = require("../src/models");
const { createPoster } = require("../src/bot/poster");

let asked;
let ready;
let busy;
const video = {
  renderEnabled: true,
  renderVote: async (t) => (asked.push(t.tokenKey), null),
  voteReady: (t) => (ready.has(t.tokenKey) ? `/v/${t.tokenKey}` : null),
  busy: () => busy,
  pick: () => null,
  pickVote: () => null,
};
let poster;
beforeAll(async () => {
  await connectTestDb("prerender");
  poster = createPoster({}, { video, channels: [], alertTo: [], log: { log() {}, warn() {} } });
});
afterAll(async () => {
  poster.stop();
  await closeTestDb();
});
beforeEach(async () => {
  asked = [];
  ready = new Set();
  busy = 0;
  await Promise.all([Token, Config].map((m) => m.deleteMany({})));
});

test("renders the tokens with no vote video yet, busiest first, once per token, never more than the free slots", async () => {
  const mk = (k, votes, extra = {}) => Token.create({ tokenKey: k, chain: "bsc", tokenAddress: k, symbol: k.toUpperCase(), groupId: "-1", periodVotes: votes, ...extra });
  await mk("a", 9);
  await Token.create({ tokenKey: "a", chain: "bsc", tokenAddress: "a", symbol: "A", groupId: "-2", periodVotes: 8 }); // same token, 2nd group
  await mk("b", 5);
  await mk("c", 3);
  await mk("d", 1);
  await mk("off", 99, { active: false });
  ready.add("b");
  expect(await poster.prerenderVotes()).toBe(3);
  expect(asked).toEqual(["a", "c", "d"]);
  asked = [];
  busy = 2; // two still rendering: one free slot
  expect(await poster.prerenderVotes()).toBe(1);
  expect(asked).toEqual(["a"]);
});

test("nothing when video is off in settings", async () => {
  await Token.create({ tokenKey: "z", chain: "bsc", tokenAddress: "z", symbol: "Z", groupId: "-1" });
  await Config.updateOne({}, { $set: { activationVideoEnabled: false } }, { upsert: true });
  expect(await poster.prerenderVotes()).toBe(0);
  expect(asked).toEqual([]);
});
