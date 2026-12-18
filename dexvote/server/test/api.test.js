const request = require("supertest");
const { connectTestDb, closeTestDb, makeInitData, makeWidget, fakeLookup } = require("./helpers");

process.env.BOT_TOKEN = "123456:TEST-token";
process.env.SESSION_SECRET = "s".repeat(40);
const { createApp } = require("../src/app");
const { Token, Config, Cooldown, Vote, Voter } = require("../src/models");
const { activate } = require("../src/services/tokenService");

const CA = "So11111111111111111111111111111111111111112";
const lookup = fakeLookup({ [CA]: { chain: "solana", address: CA, name: "Wrapped SOL", symbol: "SOL", logoUrl: "", pairUrl: "" } });
const BOT = process.env.BOT_TOKEN;
let app;
let token;

beforeAll(async () => {
  await connectTestDb("api");
  app = createApp();
});
afterAll(closeTestDb);
beforeEach(async () => {
  await Promise.all([Token, Config, Cooldown, Vote, Voter].map((m) => m.deleteMany({})));
  token = (await activate({ address: CA, groupId: "-100", lookup })).token;
});

test("public reads", async () => {
  const m = await request(app).get("/api/meta").expect(200);
  // No SMTP in tests: email accounts are off, Telegram login is on (the site offers that instead).
  expect(m.body).toMatchObject({ emailAccounts: false, telegramLogin: true });
  const p = await request(app).get("/api/period").expect(200);
  expect(p.body).toMatchObject({ ok: true, round: 1, cooldownSeconds: 60 });
  const lb = await request(app).get("/api/leaderboard").expect(200);
  expect(lb.body.rows[0]).toMatchObject({ tokenKey: `solana:${CA}`, symbol: "SOL" });
  await request(app).get(`/api/token/${encodeURIComponent("solana:" + CA)}`).expect(200);
  await request(app).get("/api/token/nope").expect(404);
});

test("voting needs a Telegram identity", async () => {
  const r = await request(app).post("/api/vote").send({ tokenKey: token.tokenKey }).expect(401);
  expect(r.body.code).toBe("NO_AUTH");
  await request(app).post("/api/vote").set("X-Telegram-Init-Data", makeInitData({ id: 1 }, "999:other")).send({ tokenKey: token.tokenKey }).expect(401);
});

test("Mini App vote, then 429 COOLDOWN with secondsLeft (base58 address works)", async () => {
  const init = makeInitData({ id: 7, username: "v" }, BOT);
  const ok = await request(app).post("/api/vote").set("X-Telegram-Init-Data", init).send({ tokenKey: token.tokenKey }).expect(200);
  expect(ok.body.token).toMatchObject({ totalVotes: 1, rank: 1 });
  const cd = await request(app).post("/api/vote").set("X-Telegram-Init-Data", init).send({ tokenKey: token.tokenKey }).expect(429);
  expect(cd.body).toMatchObject({ code: "COOLDOWN" });
  expect(cd.body.secondsLeft).toBeGreaterThan(50);
  expect((await Vote.findOne().lean()).source).toBe("miniapp");
});

test("website: Login Widget → session → vote shares the SAME cooldown as the Mini App", async () => {
  const login = await request(app).post("/api/auth/telegram").send(makeWidget({ id: 7, first_name: "V" }, BOT)).expect(200);
  await request(app).post("/api/vote").set("X-Telegram-Init-Data", makeInitData({ id: 7 }, BOT)).send({ tokenKey: token.tokenKey }).expect(200);
  const web = await request(app).post("/api/vote").set("Authorization", `Bearer ${login.body.token}`).send({ tokenKey: token.tokenKey }).expect(429);
  expect(web.body.code).toBe("COOLDOWN");
  const me = await request(app).get(`/api/me/cooldowns?keys=${encodeURIComponent(token.tokenKey)}`).set("Authorization", `Bearer ${login.body.token}`).expect(200);
  expect(me.body.cooldowns[token.tokenKey]).toBeGreaterThan(0);
  await request(app).post("/api/auth/telegram").send({ ...makeWidget({ id: 7 }, BOT), id: "8" }).expect(401);
});

test("unknown token → 404, mongo-operator body → 400 (no injection)", async () => {
  const init = makeInitData({ id: 9 }, BOT);
  await request(app).post("/api/vote").set("X-Telegram-Init-Data", init).send({ tokenKey: "bsc:0xdead" }).expect(404);
  const r = await request(app).post("/api/vote").set("X-Telegram-Init-Data", init).send({ tokenKey: { $ne: null } });
  expect(r.status).toBe(404); // coerced to the string "[object Object]", never a query operator
  expect((await Token.findById(token._id)).totalVotes).toBe(0);
});
