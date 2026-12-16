const { connectTestDb, closeTestDb } = require("./helpers");
const { Token, Config, Cooldown, Vote, Voter } = require("../src/models");

jest.mock("../src/lib/dexscreener", () => ({
  lookupToken: async (address) =>
    address === "0x" + "1".repeat(40)
      ? { chain: "bsc", address, name: "One", symbol: "ONE", logoUrl: "https://img/x.png", pairUrl: "https://dexscreener.com/bsc/p", chains: ["bsc"] }
      : null,
}));
const { createBot } = require("../src/bot");
const { Telegram } = require("telegraf");
// Telegraf builds a fresh Telegram client per update, so mock the prototype.
let api = (m, p) => fakeApi(m, p);
Telegram.prototype.callApi = async function (m, p) {
  return api(m, p);
};

const CA = "0x" + "1".repeat(40);
const GROUP = { id: -1001, type: "supergroup", title: "One Army" };
const ADMIN = { id: 11, is_bot: false, first_name: "Dev" };
const MEMBER = { id: 22, is_bot: false, first_name: "Fan", username: "fan" };

let tg;
let calls;
let msgId = 100;
let memberStatus = {};

function fakeApi(method, payload) {
  calls.push({ method, payload });
  switch (method) {
    case "getChatMember":
      return { status: memberStatus[payload.user_id] || "member", user: { id: payload.user_id } };
    case "sendMessage":
      return { message_id: ++msgId, chat: { id: payload.chat_id }, date: 0, text: payload.text };
    case "editMessageText":
      return true;
    default:
      return true;
  }
}

let upd = 1;
const msg = (from, text) => ({
  update_id: upd++,
  message: { message_id: upd, date: 0, chat: GROUP, from, text, entities: text.startsWith("/") ? [{ type: "bot_command", offset: 0, length: text.split(" ")[0].length }] : undefined },
});
const cb = (from, data) => ({
  update_id: upd++,
  callback_query: { id: String(upd), from, chat_instance: "x", data, message: { message_id: 1, date: 0, chat: GROUP, text: "card" } },
});
const sent = (method) => calls.filter((c) => c.method === method);

beforeAll(async () => {
  await connectTestDb("bot");
  tg = createBot("123:abc", { log: { log() {}, warn() {}, error: (...a) => process.env.DEBUG_BOT && console.error(...a) } });
  tg.bot.botInfo = { id: 999, is_bot: true, first_name: "DexVote", username: "dexvrabot" };
});
afterAll(async () => {
  tg.stop("test");
  await closeTestDb();
});
beforeEach(async () => {
  calls = [];
  memberStatus = { [ADMIN.id]: "administrator" };
  await Promise.all([Token, Config, Cooldown, Vote, Voter].map((m) => m.deleteMany({})));
});

test("a non-admin cannot start DexVote", async () => {
  await tg.bot.handleUpdate(msg(MEMBER, `/dexvote ${CA}`));
  expect(sent("sendMessage")[0].payload.text).toMatch(/Only group admins/);
  expect(await Token.countDocuments()).toBe(0);
});

test("/dexvote <CA> by an admin posts the live card and pins it", async () => {
  await tg.bot.handleUpdate(msg(ADMIN, `/dexvote ${CA}`));
  const t = await Token.findOne().lean();
  expect(t).toMatchObject({ symbol: "ONE", groupId: String(GROUP.id), activatedBy: "11" });
  const card = sent("sendMessage").find((c) => /DexVote is LIVE/.test(c.payload.text));
  expect(card.payload.reply_markup.inline_keyboard[0][0].callback_data).toBe(`v:${t._id}`);
  expect(sent("pinChatMessage")[0].payload).toMatchObject({ chat_id: String(GROUP.id), disable_notification: true });
  expect(t.cardMessageId).toBeGreaterThan(0);
});

test("/dexvote then pasting the CA activates; a random member's paste does not", async () => {
  await tg.bot.handleUpdate(msg(ADMIN, "/dexvote"));
  await tg.bot.handleUpdate(msg(MEMBER, CA));
  expect(await Token.countDocuments()).toBe(0);
  await tg.bot.handleUpdate(msg(ADMIN, CA));
  expect(await Token.countDocuments()).toBe(1);
});

test("unknown token: clear error, nothing stored", async () => {
  await tg.bot.handleUpdate(msg(ADMIN, `/dexvote 0x${"9".repeat(40)}`));
  expect(sent("editMessageText").map((c) => c.payload.text).join()).toMatch(/No DexScreener pair/);
  expect(await Token.countDocuments()).toBe(0);
});

test("vote button: toast, then cooldown toast; card edit is scheduled", async () => {
  await tg.bot.handleUpdate(msg(ADMIN, `/dexvote ${CA}`));
  const t = await Token.findOne().lean();
  calls = [];
  await tg.bot.handleUpdate(cb(MEMBER, `v:${t._id}`));
  await tg.bot.handleUpdate(cb(MEMBER, `v:${t._id}`));
  const toasts = sent("answerCallbackQuery").map((c) => c.payload.text);
  expect(toasts[0]).toMatch(/Voted \$ONE! Rank #1/);
  expect(toasts[1]).toMatch(/Vote again in \d+s/);
  expect((await Token.findById(t._id)).totalVotes).toBe(1);
  // the debounced refresh edits the pinned card in place
  await tg.cards.refresh(t._id);
  const edit = sent("editMessageText").pop();
  expect(edit.payload).toMatchObject({ message_id: t.cardMessageId });
  expect(edit.payload.text).toMatch(/Votes this round:<\/b> 1/);
});

test("/dexstop by an admin deactivates and unpins", async () => {
  await tg.bot.handleUpdate(msg(ADMIN, `/dexvote ${CA}`));
  const t = await Token.findOne().lean();
  await tg.bot.handleUpdate(cb(MEMBER, `stop:${t._id}`));
  expect((await Token.findById(t._id)).active).toBe(true);
  await tg.bot.handleUpdate(cb(ADMIN, `stop:${t._id}`));
  expect((await Token.findById(t._id)).active).toBe(false);
  expect(sent("unpinChatMessage").length).toBeGreaterThan(0);
});

test("a card that vanished is re-posted on the next vote, not edited forever", async () => {
  await tg.bot.handleUpdate(msg(ADMIN, `/dexvote ${CA}`));
  const t = await Token.findOne().lean();
  api = (m, p) => {
    if (m === "editMessageText") {
      const e = new Error("400: Bad Request: message to edit not found");
      e.description = "Bad Request: message to edit not found";
      throw e;
    }
    return fakeApi(m, p);
  };
  await tg.cards.refresh(t._id);
  expect((await Token.findById(t._id)).cardMessageId).toBe(0);
  api = (m2, p2) => fakeApi(m2, p2);
  await tg.bot.handleUpdate(cb(MEMBER, `v:${t._id}`));
  calls = [];
  await tg.cards.refresh(t._id);
  expect(sent("sendMessage")).toHaveLength(1);
  expect((await Token.findById(t._id)).cardMessageId).toBeGreaterThan(0);
});
