// Website login through the bot: the site starts a login, the person confirms it
// in Telegram (relayed /start dvlogin_<code> + a button), the site claims the session.
const request = require("supertest");
const { connectTestDb, closeTestDb } = require("./helpers");

process.env.BOT_TOKEN = "123456:TEST-token";
process.env.SESSION_SECRET = "s".repeat(40);

jest.mock("../src/lib/dexscreener", () => ({ lookupToken: async () => null, topBoostedTokens: async () => [] }));

const { Telegram } = require("telegraf");
const calls = [];
Telegram.prototype.callApi = async function (method, payload) {
  calls.push({ method, payload });
  if (method === "getMe") return { id: 999, is_bot: true, first_name: "Dexvra", username: "dexvrabot" };
  if (method === "getStickerSet") return { name: payload.name, stickers: [] };
  if (method === "sendMessage") return { message_id: 7, chat: { id: payload.chat_id }, date: 0 };
  return true;
};

const { createBot } = require("../src/bot");
const { createApp } = require("../src/app");
const tgAuth = require("../src/lib/telegramAuth");
const webLogin = require("../src/services/webLogin");
const { START_PAYLOAD } = require("../../../bot/src/dexvoteRelay");

const USER = { id: 42, is_bot: false, first_name: "Ana", username: "ana" };
const DM = { id: 42, type: "private" };
let upd = 1;
const startMsg = (payload, chat = DM, from = USER) => ({
  update_id: upd++,
  message: { message_id: upd, date: 0, chat, from, text: `/start ${payload}`, entities: [{ type: "bot_command", offset: 0, length: 6 }] },
});
const tap = (data, from = USER) => ({
  update_id: upd++,
  callback_query: { id: String(upd), from, chat_instance: "1", data, message: { message_id: 7, date: 0, chat: DM, text: "x" } },
});

let tg;
let app;
beforeAll(async () => {
  await connectTestDb("weblogin");
  tg = createBot("123:abc", { mode: "relay", log: { log() {}, warn() {}, error() {} }, posterOptions: { gapMs: 0, channelGapMs: 0, video: null } });
  app = createApp();
});
afterAll(async () => {
  tg.stop("test");
  await closeTestDb();
});
beforeEach(() => {
  calls.length = 0;
  webLogin._reset();
});

const begin = async () => (await request(app).post("/api/auth/link").expect(200)).body;
const claim = async (code, secret) => (await request(app).post("/api/auth/link/claim").send({ code, secret }).expect(200)).body;

test("log in: start on the site, confirm in Telegram, claim a session once", async () => {
  const l = await begin();
  expect(l.url).toBe(`https://t.me/dexvrabot?start=dvlogin_${l.code}`);
  // The main bot must forward this /start to DexVote.
  expect(START_PAYLOAD.test(`dvlogin_${l.code}`)).toBe(true);
  expect(await claim(l.code, l.secret)).toMatchObject({ status: "pending" });

  // Pressing Start only ASKS: nothing is signed in yet.
  await tg.handleRelayed(startMsg(`dvlogin_${l.code}`));
  const ask = calls.find((c) => c.method === "sendMessage");
  expect(ask.payload.text).toMatch(/Sign in to DexVote/);
  expect(JSON.stringify(ask.payload.reply_markup)).toContain(`dv_login_ok_${l.code}`);
  expect(await claim(l.code, l.secret)).toMatchObject({ status: "pending" });

  await tg.handleRelayed(tap(`dv_login_ok_${l.code}`));
  // Without the browser's secret the session cannot be collected.
  expect(await claim(l.code, "wrong")).toMatchObject({ status: "expired" });
  const done = await claim(l.code, l.secret);
  expect(done).toMatchObject({ status: "ok", user: { id: "42", username: "ana", first_name: "Ana" } });
  expect(tgAuth.verifySession(done.token, { secret: process.env.SESSION_SECRET })).toMatchObject({ id: "42" });
  // The session works for a signed-in call, and the login is single-use.
  const me = await request(app).get("/api/me/cooldowns?keys=").set("Authorization", `Bearer ${done.token}`).expect(200);
  expect(me.body.user).toMatchObject({ id: "42" });
  expect(await claim(l.code, l.secret)).toMatchObject({ status: "expired" });
});

test("Cancel, an expired link and a group never sign anybody in", async () => {
  const l = await begin();
  await tg.handleRelayed(tap(`dv_login_no_${l.code}`));
  await tg.handleRelayed(tap(`dv_login_ok_${l.code}`));
  expect(await claim(l.code, l.secret)).toMatchObject({ status: "expired" });

  const old = webLogin.start(Date.now() - webLogin.TTL_MS - 1000);
  await tg.handleRelayed(startMsg(`dvlogin_${old.code}`));
  expect(calls.filter((c) => c.method === "sendMessage").pop().payload.text).toMatch(/expired/);
  expect(webLogin.approve(old.code, { id: "1" })).toBe(false);

  const g = await begin();
  calls.length = 0;
  await tg.handleRelayed(startMsg(`dvlogin_${g.code}`, { id: -1001, type: "supergroup", title: "G" }));
  expect(calls.some((c) => c.method === "sendMessage" && /Sign in to DexVote/.test(c.payload.text))).toBe(false);
});
