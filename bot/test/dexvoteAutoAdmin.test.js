// "auto vote itu khusus admin di adminbot bukn untk publik" (2026-12-18).
//
// DexVote auto vote is set from @dexvraadminbot and nowhere else. These drive
// the REAL admin bot (build()) through Telegraf updates against a stub of
// DexVote's POST /internal/autovote, so the menu button, the guard, the secret
// header and the voter id that reaches DexVote are all the real ones.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), "dexvra-dva-"));
process.env.BOT_DATA_DIR = DIR;
process.env.ADMIN_BOT_TOKEN = process.env.ADMIN_BOT_TOKEN || "123456:TEST_ADMIN_DVA";
process.env.DEXVOTE_RELAY_SECRET = "z".repeat(32);

const { Telegram } = require("telegraf");
const { ADMIN_IDS } = require("../src/config/constants");
const dexvoteAuto = require("../src/admin/dexvoteAuto");

const ADMIN = { id: Number(ADMIN_IDS[0]), is_bot: false, first_name: "Owner", username: "owner" };
const STRANGER = { id: 999000111, is_bot: false, first_name: "Stranger", username: "stranger" };
const CHAT = { id: 4242, type: "private" };
const TOKEN_ID = "a".repeat(24);

let server;
const seen = [];
let state = null;

test.before(async () => {
  server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const b = JSON.parse(body || "{}");
      seen.push({ url: req.url, secret: req.headers["x-dexvote-relay-secret"], body: b });
      const out = (o) => res.end(JSON.stringify(o));
      if (req.headers["x-dexvote-relay-secret"] !== process.env.DEXVOTE_RELAY_SECRET) return (res.statusCode = 401), out({ ok: false });
      if (b.action === "on") state = { mode: "rotate", tokenKey: "", symbol: "", enabled: true, votedThisRound: false };
      if (b.action === "off" && state) state = { ...state, enabled: false };
      out({
        ok: true,
        round: 7,
        roundEndsAt: "2026-12-20T15:00:00.000Z",
        autoVote: state,
        tokens: [{ id: TOKEN_ID, tokenKey: "bsc:0x1", symbol: "ONE", chain: "bsc", rank: 1, votes: 3 }],
        on: state && state.enabled ? [{ userId: String(ADMIN.id), username: "owner", mode: "rotate", symbol: "" }] : [],
      });
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  process.env.DEXVOTE_AUTOVOTE_URL = `http://127.0.0.1:${server.address().port}/internal/autovote`;
});
test.after(() => server.close());

function harness() {
  const bot = require("../src/admin/adminBot").build();
  bot.botInfo = { id: 777, is_bot: true, first_name: "Dexvra Admin", username: "dexvraadminbot" };
  bot.catch((e) => {
    throw e;
  });
  const calls = [];
  let mid = 100;
  Telegram.prototype.callApi = async function stub(method, payload) {
    calls.push({ method, payload });
    if (method === "sendMessage") return { message_id: ++mid, date: 0, chat: CHAT, text: payload && payload.text };
    return true;
  };
  let uid = 0;
  const tap = (data, from = ADMIN) =>
    bot.handleUpdate({
      update_id: ++uid,
      callback_query: { id: String(++uid), from, chat_instance: "1", data, message: { message_id: ++mid, date: 0, chat: { ...CHAT, id: from.id }, from, text: "panel" } },
    });
  const last = (m) => calls.filter((c) => c.method === m).pop();
  return { calls, tap, last };
}

test("the admin menu has the DexVote Auto Vote button", () => {
  const cbs = require("../src/admin/adminBot")._menu.mainKb().reply_markup.inline_keyboard.flat().map((b) => b.callback_data);
  assert.ok(cbs.includes("dva"), cbs.join(","));
});

test("an admin turns THEIR OWN auto vote ON with one tap (no token to pick), and OFF", async () => {
  const h = harness();
  await h.tap("dva");
  const panel = h.last("editMessageText").payload;
  assert.match(panel.text, /DexVote Auto Vote/);
  assert.match(panel.text, /OFF/);
  assert.match(panel.text, /How it works/);
  const btns = panel.reply_markup.inline_keyboard.flat().map((b) => b.callback_data);
  assert.deepStrictEqual(btns, ["dva:on", "dva:r", "home"]);

  await h.tap("dva:on");
  const on = seen.filter((x) => x.body.action === "on").pop();
  assert.strictEqual(on.secret, process.env.DEXVOTE_RELAY_SECRET);
  assert.strictEqual(on.url, "/internal/autovote");
  assert.deepStrictEqual(on.body, { action: "on", voter: { id: String(ADMIN.id), username: "owner", first_name: "Owner" } });
  assert.match(String(h.last("answerCallbackQuery").payload.text), /Auto vote is ON/);
  const after = h.last("editMessageText").payload;
  assert.match(after.text, /Your auto vote: ON<\/b> · every DexRank token in turn/);
  assert.match(after.text, /@owner → rotating/);
  assert.deepStrictEqual(after.reply_markup.inline_keyboard.flat().map((b) => b.callback_data), ["dva:off", "dva:r", "home"]);

  await h.tap("dva:off");
  assert.deepStrictEqual(seen.filter((x) => x.body.action === "off").pop().body, { action: "off", userId: String(ADMIN.id) });
  assert.match(h.last("editMessageText").payload.text, /Your auto vote: OFF/);
});

test("the panel says when the next vote goes in", () => {
  const t = dexvoteAuto.panelText({ round: 7, roundEndsAt: "2026-12-20T15:00:00.000Z", autoVote: { mode: "rotate", enabled: true, votedThisRound: true, symbol: "HODL" }, tokens: [{}], on: [] });
  assert.match(t, /Round 7: your vote went to \$HODL/);
  assert.match(t, /Next vote: when round 8 starts \(2026-12-20 15:00 UTC\)/);
});

test("a non-admin is refused and DexVote is never asked", async () => {
  const h = harness();
  const before = seen.length;
  await h.tap("dva", STRANGER);
  await h.tap("dva:on", STRANGER);
  assert.strictEqual(seen.length, before);
  assert.match(String(h.last("answerCallbackQuery").payload.text), /Admins only/);
});

test("the client says why when DexVote is unreachable or refuses the secret", async () => {
  const down = dexvoteAuto.createClient({ url: "http://127.0.0.1:1/internal/autovote", secret: "x".repeat(32) });
  await assert.rejects(down({ action: "panel", userId: "1" }), /DexVote did not answer/);
  const wrong = dexvoteAuto.createClient({ url: process.env.DEXVOTE_AUTOVOTE_URL, secret: "w".repeat(32) });
  await assert.rejects(wrong({ action: "panel", userId: "1" }), /same in bot\/\.env and dexvote\/server\/\.env/);
  const none = dexvoteAuto.createClient({ url: process.env.DEXVOTE_AUTOVOTE_URL, secret: "" });
  await assert.rejects(none({ action: "panel", userId: "1" }), /not set/);
});

test("the URL follows DEXVOTE_RELAY_URL's host when only that is set", () => {
  assert.strictEqual(dexvoteAuto.urlFrom({}), "http://127.0.0.1:8080/internal/autovote");
  assert.strictEqual(dexvoteAuto.urlFrom({ DEXVOTE_RELAY_URL: "http://10.0.0.5:9000/internal/telegram" }), "http://10.0.0.5:9000/internal/autovote");
  assert.strictEqual(dexvoteAuto.urlFrom({ DEXVOTE_AUTOVOTE_URL: "http://x/y", DEXVOTE_RELAY_URL: "http://a/internal/telegram" }), "http://x/y");
});
