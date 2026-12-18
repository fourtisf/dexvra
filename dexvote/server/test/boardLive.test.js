// The pinned channel board and the website move on ONE signal (services/live.js):
// any Token write re-edits the board within seconds, not only on the 15 s tick.
process.env.DEXVOTE_CHANNEL = "@dexvravote";
const { connectTestDb, closeTestDb } = require("./helpers");
const { Token, Config } = require("../src/models");
const { createJobs } = require("../src/bot/jobs");

let sent;
const telegram = {
  sendMessage: async (chat, text) => {
    sent.push(text);
    return { message_id: 10 + sent.length };
  },
  editMessageText: async (chat, id, _i, text) => {
    sent.push(text);
    return true;
  },
  pinChatMessage: async () => true,
};
const poster = { listeners: {}, groupQ: { enqueue: () => {} }, scheduleActivationRefresh: () => {} };
const quiet = { log: () => {}, warn: () => {} };

beforeAll(() => connectTestDb("boardlive"));
afterAll(closeTestDb);
beforeEach(async () => {
  sent = [];
  await Promise.all([Token, Config].map((m) => m.deleteMany({})));
  await Config.get();
});

test("a token write re-edits the pinned board at once", async () => {
  const jobs = createJobs(telegram, poster, { log: quiet });
  jobs.start();
  try {
    await Token.create({ tokenKey: "solana:HODL1", chain: "solana", tokenAddress: "HODL1", symbol: "HODL", name: "Hodl", groupId: "-1001", active: true, totalVotes: 7 });
    const t0 = Date.now();
    while (!sent.some((t) => t.includes("HODL")) && Date.now() - t0 < 5000) await new Promise((r) => setTimeout(r, 100));
    expect(sent.some((t) => t.includes("HODL"))).toBe(true);
    expect(Date.now() - t0).toBeLessThan(5000); // the 15 s tick's first run is at 10 s: this was the push
  } finally {
    jobs.stop();
  }
});
