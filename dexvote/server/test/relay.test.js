// Relay mode: the main Dexvra bot (bot/) owns getUpdates for @dexvrabot and
// forwards DexVote's updates to POST /internal/telegram. Two pollers on one
// token get 409 Conflict, so in relay mode DexVote must never poll.
const request = require("supertest");
const { connectTestDb, closeTestDb } = require("./helpers");
const { Token, Config } = require("../src/models");

jest.mock("../src/lib/dexscreener", () => ({ lookupToken: async () => null, topBoostedTokens: async () => [] }));

const { Telegram } = require("telegraf");
const calls = [];
Telegram.prototype.callApi = async function (method, payload) {
  calls.push({ method, payload });
  if (method === "getMe") return { id: 999, is_bot: true, first_name: "Dexvra", username: "dexvrabot" };
  if (method === "getChatMember") return { status: "administrator", user: { id: payload.user_id } };
  if (method === "getStickerSet") return { name: payload.name, stickers: [] };
  if (method === "sendMessage") return { message_id: 7, chat: { id: payload.chat_id }, date: 0 };
  return true;
};

const { createBot } = require("../src/bot");
const { createApp } = require("../src/app");

const SECRET = "s".repeat(32);
const GROUP = { id: -1001, type: "supergroup", title: "One Army" };
const ADMIN = { id: 11, is_bot: false, first_name: "Dev" };
let upd = 1;
const msg = (text, chat = GROUP, from = ADMIN) => ({
  update_id: upd++,
  message: {
    message_id: upd,
    date: 0,
    chat,
    from,
    text,
    entities: text.startsWith("/") ? [{ type: "bot_command", offset: 0, length: text.split(" ")[0].length }] : undefined,
  },
});

let tg;
let app;
beforeAll(async () => {
  await connectTestDb("relay");
  tg = createBot("123:abc", { mode: "relay", log: { log() {}, warn() {}, error() {} }, posterOptions: { gapMs: 0, channelGapMs: 0, video: null } });
  app = createApp({ relaySecret: SECRET });
  app.set("tgRelay", (u) => tg.handleRelayed(u));
});
afterAll(async () => {
  tg.stop("test");
  await closeTestDb();
});
beforeEach(async () => {
  calls.length = 0;
  await Promise.all([Token, Config].map((m) => m.deleteMany({})));
});

const post = (body, secret = SECRET) => request(app).post("/internal/telegram").set("x-dexvote-relay-secret", secret).send(body);

test("refuses a missing or wrong secret, and a body that is not an update", async () => {
  expect((await request(app).post("/internal/telegram").send(msg("/dexvote"))).status).toBe(401);
  expect((await post(msg("/dexvote"), "x".repeat(32))).status).toBe(401);
  expect((await post({ hello: 1 })).status).toBe(400);
  expect(createApp({ relaySecret: "short" }) && (await request(createApp({ relaySecret: "short" })).post("/internal/telegram").set("x-dexvote-relay-secret", "short").send(msg("/dexvote"))).status).toBe(401);
});

test("a DexVote command is handled", async () => {
  const r = await post(msg("/dexvote"));
  expect(r.status).toBe(200);
  expect(r.body.handled).toBe(true);
  expect(calls.some((c) => c.method === "sendMessage" && c.payload.chat_id === GROUP.id)).toBe(true);
});

test("the paste-your-CA wait is reported back, and the pasted CA is claimed", async () => {
  const tap = {
    update_id: upd++,
    callback_query: { id: "9", from: ADMIN, chat_instance: "x", data: "dv_setup_new", message: { message_id: 1, date: 0, chat: GROUP, text: "wizard" } },
  };
  const r = await post(tap);
  expect(r.body.handled).toBe(true);
  expect(r.body.awaiting).toEqual([expect.objectContaining({ chat: String(GROUP.id), user: String(ADMIN.id) })]);
  const paste = await post(msg("0x" + "3".repeat(40)));
  expect(paste.body.handled).toBe(true);
  expect(paste.body.awaiting).toEqual([]);
});

test("⚡ DexVote on the main bot's group /start card opens the launcher, with Activate when none runs", async () => {
  const tap = {
    update_id: upd++,
    callback_query: { id: "10", from: ADMIN, chat_instance: "x", data: "dv_home", message: { message_id: 2, date: 0, chat: GROUP, text: "card" } },
  };
  const r = await post(tap);
  expect(r.body.handled).toBe(true);
  expect(calls.some((c) => c.method === "answerCallbackQuery")).toBe(true);
  const sent = calls.find((c) => c.method === "sendMessage" && c.payload.chat_id === GROUP.id);
  expect(sent).toBeTruthy();
  const data = sent.payload.reply_markup.inline_keyboard.flat().map((b) => b.callback_data).filter(Boolean);
  expect(data).toEqual(expect.arrayContaining(["dv_addhere", "dv_rank"]));
  // 🔥 Trending opens the DexVote channel.
  const trending = sent.payload.reply_markup.inline_keyboard.flat().find((b) => /Trending/.test(b.text));
  expect(trending.url).toBe("https://t.me/dexvravote");
});

test("an update DexVote has no handler for comes back unhandled", async () => {
  const r = await post(msg("gm everyone", GROUP, { id: 55, is_bot: false, first_name: "Fan" }));
  expect(r.status).toBe(200);
  expect(r.body.handled).toBe(false);
  expect(calls.filter((c) => c.method === "sendMessage")).toHaveLength(0);
});

test("relay mode leaves a bare CA in a group to the main bot", async () => {
  const r = await post(msg("0x" + "2".repeat(40)));
  expect(r.body.handled).toBe(false);
  expect(calls.filter((c) => c.method === "sendMessage")).toHaveLength(0);
});

test("launch in relay mode never polls and never touches the main bot's menu or webhook", async () => {
  await tg.launch();
  const methods = calls.map((c) => c.method);
  expect(methods).not.toContain("getUpdates");
  expect(methods).not.toContain("deleteWebhook");
  expect(methods).not.toContain("setWebhook");
  expect(methods).not.toContain("setMyCommands");
  tg.jobs.stop();
  tg.buyVotes.stop();
});
