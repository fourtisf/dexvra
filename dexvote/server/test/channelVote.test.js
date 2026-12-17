// Every vote reaches @dexvravote, and fast:
//  - a GROUP token: the channel copy is queued before the group post (it used to wait for it);
//  - a token in NO group (a seeded "DexScreener Top Boosted" token voted from the
//    website / Mini App): it used to reach no chat at all, so the channel never saw those votes.
process.env.DEXVOTE_CHANNEL = "@dexvravote";
const os = require("os");
const path = require("path");
const fs = require("fs");
const { connectTestDb, closeTestDb } = require("./helpers");
const { Token, Config } = require("../src/models");
const { SEED_GROUP_ID } = require("../src/models/Token");
const { createPoster } = require("../src/bot/poster");

const clip = path.join(os.tmpdir(), `dexvote-chvote-${process.pid}.mp4`);
const video = {
  pick: () => clip,
  pickVote: () => clip,
  voteReady: () => clip,
  renderVote: async () => clip,
  media: (p) => ({ source: Buffer.from(p) }),
  remember: () => {},
  renderEnabled: false,
};

let calls;
let order;
const telegram = {
  sendAnimation: async (chat, media, extra) => {
    calls.push({ chat: String(chat), media, extra });
    order.push(String(chat));
    return { message_id: calls.length };
  },
  sendPhoto: async () => ({ message_id: 0 }),
  sendMessage: async () => ({ message_id: 0 }),
  editMessageCaption: async () => true,
};

let poster;
beforeAll(async () => {
  fs.writeFileSync(clip, "mp4");
  await connectTestDb("chvote");
  poster = createPoster(telegram, { gapMs: 0, channelGapMs: 0, video, channels: ["@dexvravote"], alertTo: [], log: { log() {}, warn() {} } });
});
afterAll(async () => {
  poster.stop();
  fs.rmSync(clip, { force: true });
  await closeTestDb();
});
beforeEach(async () => {
  calls = [];
  order = [];
  await Promise.all([Token, Config].map((m) => m.deleteMany({})));
});
async function settle() {
  for (let i = 0; i < 100; i++) {
    await new Promise((r) => setTimeout(r, 10));
    if (poster.groupQ.idle() && poster.channelQ.idle()) return;
  }
}

test("a vote on a token in NO group still reaches the channel (it reached no chat before)", async () => {
  const t = await Token.create({ tokenKey: "solana:Seed1", chain: "solana", tokenAddress: "Seed1", symbol: "SEED", groupId: SEED_GROUP_ID, totalVotes: 1 });
  poster.afterVote({ token: t.toObject(), standing: { totalVotes: 1, rank: 1 } }, { id: "5" }, "web");
  await settle();
  expect(calls.map((c) => c.chat)).toEqual(["@dexvravote"]);
  expect(calls[0].extra.caption).toMatch(/SEED<\/a><\/b> has received a new Dexvote|SEED.*has received a new Dexvote/);
  expect(calls[0].extra.reply_markup).toBeUndefined(); // no DexRank button in the channel
  expect(calls[0].media).toEqual({ source: path.resolve(clip) }); // by path: the main bot uploads it (once)
});

test("a vote on a GROUP token posts in the group and in the channel; the channel copy is not queued behind the group post", async () => {
  const t = await Token.create({ tokenKey: "bsc:0xone", chain: "bsc", tokenAddress: "0xone", symbol: "ONE", groupId: "-1001", totalVotes: 1 });
  poster.afterVote({ token: t.toObject(), standing: { totalVotes: 1, rank: 1 } }, { id: "5" }, "button");
  await settle();
  expect(calls.map((c) => c.chat).sort()).toEqual(["-1001", "@dexvravote"]);
  expect(order[0]).toBe("@dexvravote");
});
