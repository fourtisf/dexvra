// Website login with a one-time code: the site starts a login, the bot sends a 6-digit
// code to that person's Telegram (relayed /start dvlogin_<code>), the site trades it for a session.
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
const claim = async (code, secret, otp) => (await request(app).post("/api/auth/link/claim").send({ code, secret, otp }).expect(200)).body;
/** Press Start in the bot; → the 6-digit code it sent. */
async function codeFromBot(code, chat = DM, from = USER) {
  calls.length = 0;
  await tg.handleRelayed(startMsg(`dvlogin_${code}`, chat, from));
  const sent = calls.find((c) => c.method === "sendMessage");
  const m = sent && /<code>(\d{6})<\/code>/.exec(sent.payload.text);
  return { sent, otp: m && m[1] };
}
const other = (otp) => String((Number(otp) + 1) % 1000000).padStart(6, "0");

test("log in: start on the site, get the code in Telegram, type it, claim a session once", async () => {
  const l = await begin();
  expect(l.url).toBe(`https://t.me/dexvrabot?start=dvlogin_${l.code}`);
  // The main bot must forward this /start to DexVote.
  expect(START_PAYLOAD.test(`dvlogin_${l.code}`)).toBe(true);
  expect(await claim(l.code, l.secret)).toMatchObject({ status: "pending" });

  const { sent, otp } = await codeFromBot(l.code);
  expect(sent.payload.chat_id).toBe(USER.id); // to that person's own chat
  expect(otp).toMatch(/^\d{6}$/);
  // Pressing Start signs nobody in: the site only learns the code was sent.
  expect(await claim(l.code, l.secret)).toEqual({ ok: true, status: "sent" });
  // A wrong code is refused and counted; the code alone (no browser secret) is worth nothing.
  expect(await claim(l.code, l.secret, other(otp))).toMatchObject({ status: "wrong", left: webLogin.MAX_TRIES - 1 });
  expect(await claim(l.code, "wrong", otp)).toMatchObject({ status: "expired" });

  const done = await claim(l.code, l.secret, ` ${otp.slice(0, 3)} ${otp.slice(3)} `); // typed with spaces
  expect(done).toMatchObject({ status: "ok", user: { id: "42", username: "ana", first_name: "Ana" } });
  expect(tgAuth.verifySession(done.token, { secret: process.env.SESSION_SECRET })).toMatchObject({ id: "42" });
  // The session works for a signed-in call, and the login is single-use.
  const me = await request(app).get("/api/me/cooldowns?keys=").set("Authorization", `Bearer ${done.token}`).expect(200);
  expect(me.body.user).toMatchObject({ id: "42" });
  expect(await claim(l.code, l.secret, otp)).toMatchObject({ status: "expired" });
});

test("five wrong codes end the login, even for the right code after", async () => {
  const l = await begin();
  const { otp } = await codeFromBot(l.code);
  for (let i = 1; i < webLogin.MAX_TRIES; i++) expect(await claim(l.code, l.secret, other(otp))).toMatchObject({ status: "wrong" });
  expect(await claim(l.code, l.secret, other(otp))).toMatchObject({ status: "expired" });
  expect(await claim(l.code, l.secret, otp)).toMatchObject({ status: "expired" });
});

test("an expired link and a group never get a code", async () => {
  const old = webLogin.start(Date.now() - webLogin.TTL_MS - 1000);
  const gone = await codeFromBot(old.code);
  expect(gone.otp).toBeNull();
  expect(gone.sent.payload.text).toMatch(/expired/);

  const g = await begin();
  const inGroup = await codeFromBot(g.code, { id: -1001, type: "supergroup", title: "G" });
  expect(inGroup.sent).toBeUndefined();
  expect(await claim(g.code, g.secret)).toMatchObject({ status: "pending" });
});
