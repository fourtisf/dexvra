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

test("a token still on the generic clip 30 min after its first vote post is told to the operators, once", async () => {
  const sent = [];
  const tg = { sendMessage: async (chat, html) => sent.push({ chat, html }) };
  const v = { ...video, down: null };
  const p = createPoster(tg, { video: v, channels: [], alertTo: ["-100ops"], channelGapMs: 0, log: { log() {}, warn() {} } });
  const t = { tokenKey: "bsc:0xslow", symbol: "$SLOW", name: "", logoUrl: "" };
  await p.sendBanner("-1", t, "vote", "c", null, {}).catch(() => {}); // a vote post that had no own video
  const t0 = Date.now();
  expect(p.watchStuck(t0 + 10 * 60000)).toEqual([]); // too early
  expect(p.watchStuck(t0 + 31 * 60000)).toEqual(["SLOW"]);
  expect(p.watchStuck(t0 + 40 * 60000)).toEqual([]); // said once
  await new Promise((r) => setTimeout(r, 50));
  const ops = sent.filter((m) => m.chat === "-100ops");
  expect(ops).toHaveLength(1);
  expect(ops[0].html).toMatch(/\$SLOW/);
  expect(ops[0].html).toMatch(/video:status/);
  v.down = "renderer missing"; // a renderer that is down has its own alert
  ready.add("bsc:0xslow");
  expect(p.watchStuck(t0 + 13 * 3600000)).toEqual([]);
  p.stop();
});

test("the generic vote clip is the wide DexVote intro opening, not the old square clip", () => {
  // tkhd: the track's width and height (16.16 fixed point) are its last 8 bytes.
  const buf = require("fs").readFileSync(require("../src/bot/activationVideo").VOTE);
  const i = buf.indexOf("tkhd");
  expect(i).toBeGreaterThan(0);
  const size = buf.readUInt32BE(i - 4);
  const w = buf.readUInt32BE(i - 4 + size - 8) / 65536;
  const h = buf.readUInt32BE(i - 4 + size - 4) / 65536;
  expect(w / h).toBeGreaterThan(2); // 960x418; the old clip was 1080x1080
});
