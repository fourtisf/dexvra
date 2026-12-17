// The website shows the board the channel pins, live: every Token write is
// pushed on GET /api/live, and no API answer may be cached on the way.
const http = require("http");
const request = require("supertest");
const { connectTestDb, closeTestDb, makeInitData, fakeLookup } = require("./helpers");

process.env.BOT_TOKEN = "123456:TEST-token";
process.env.SESSION_SECRET = "s".repeat(40);
const { createApp } = require("../src/app");
const { Token, Config, Cooldown, Vote, Voter } = require("../src/models");
const { activate } = require("../src/services/tokenService");
const { rankRows } = require("../src/services/leaderboard");

const CA = "So11111111111111111111111111111111111111112";
const lookup = fakeLookup({ [CA]: { chain: "solana", address: CA, name: "Wrapped SOL", symbol: "SOL", logoUrl: "", pairUrl: "" } });
let app;
let server;
let base;
let token;

beforeAll(async () => {
  await connectTestDb("live");
  app = createApp();
  server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
afterAll(async () => {
  server.closeAllConnections && server.closeAllConnections();
  await new Promise((r) => server.close(r));
  await closeTestDb();
});
beforeEach(async () => {
  await Promise.all([Token, Config, Cooldown, Vote, Voter].map((m) => m.deleteMany({})));
  token = (await activate({ address: CA, groupId: "-100", lookup })).token;
});

/** Open the stream and collect its events until `until` says stop. */
function stream(until, ms = 4000) {
  return new Promise((resolve, reject) => {
    const events = [];
    const req = http.get(`${base}/api/live`, (res) => {
      expect(res.headers["content-type"]).toMatch(/text\/event-stream/);
      expect(res.headers["cache-control"]).toMatch(/no-store/);
      res.setEncoding("utf8");
      let buf = "";
      res.on("data", (chunk) => {
        buf += chunk;
        let i;
        while ((i = buf.indexOf("\n\n")) >= 0) {
          const block = buf.slice(0, i);
          buf = buf.slice(i + 2);
          const ev = (block.match(/^event: (.*)$/m) || [])[1];
          if (ev) events.push(ev);
          if (until(events)) {
            req.destroy();
            resolve(events);
          }
        }
      });
    });
    req.on("error", (e) => (e.code === "ECONNRESET" ? null : reject(e)));
    setTimeout(() => {
      req.destroy();
      reject(new Error(`no board event within ${ms}ms, got ${JSON.stringify(events)}`));
    }, ms).unref();
  });
}

test("a vote is pushed to the website at once", async () => {
  const got = stream((ev) => ev.includes("board"));
  await new Promise((r) => setTimeout(r, 400)); // the hello, and the activation's own push, have gone by
  const init = makeInitData({ id: 7, username: "v" }, process.env.BOT_TOKEN);
  await request(app).post("/api/vote").set("X-Telegram-Init-Data", init).send({ tokenKey: token.tokenKey }).expect(200);
  const events = await got;
  expect(events[0]).toBe("hello");
  expect(events).toContain("board");
});

test("a write made outside the API (a group vote, a reset) is pushed too", async () => {
  const got = stream((ev) => ev.includes("board"));
  await new Promise((r) => setTimeout(r, 400));
  await Token.updateMany({}, { $set: { totalVotes: 0 } });
  await expect(got).resolves.toContain("board");
});

test("API answers are never cached, and /leaderboard is exactly the rows the channel board is built from", async () => {
  await Token.updateOne({ _id: token._id }, { $set: { totalVotes: 7 } });
  const lb = await request(app).get("/api/leaderboard?limit=100").expect(200);
  expect(lb.headers["cache-control"]).toMatch(/no-store/);
  const board = await rankRows({ limit: 50 });
  expect(lb.body.rows.map((r) => [r.tokenKey, r.totalVotes])).toEqual(board.rows.map((r) => [r.tokenKey, r.totalVotes]));
  const p = await request(app).get("/api/period").expect(200);
  expect(p.headers["cache-control"]).toMatch(/no-store/);
});
