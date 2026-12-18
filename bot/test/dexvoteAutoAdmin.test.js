// "AUTO VOTE IS A SYSTEM NOT ABOUT THE ADMIN" (operator, 2026-12-18).
//
// DexVote's system auto is ONE switch, flipped from @dexvraadminbot and nowhere
// else. These drive the REAL admin bot (build()) through Telegraf updates
// against a stub of DexVote's POST /internal/autovote, so the menu button, the
// guard, the secret header and the body that reaches DexVote are the real ones.
//
// What the panel must keep saying: system points are NOT votes, and the two
// numbers are shown apart. And what it must no longer have: anything per admin.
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

let server;
const seen = [];
// The stub's switch, and a DexVote that is still on the build before this one.
let sys = { enabled: false, focus: null, switchedBy: "", switchedAt: null };
let oldBuild = false;

const panel = () => ({
  ok: true,
  round: 7,
  roundEndsAt: "2026-12-20T15:00:00.000Z",
  system: { ...sys, total: sys.enabled ? 460 : 0, top: 10, stint: [1, 5] },
  tokens: [
    { rank: 1, tokenKey: "bsc:0x1", symbol: "ONE", chain: "bsc", paused: false, votes: 1234, system: sys.enabled ? 340 : 0 },
    { rank: 2, tokenKey: "base:0x2", symbol: "TWO", chain: "base", paused: false, votes: 1, system: sys.enabled ? 120 : 0 },
    { rank: 3, tokenKey: "bsc:0x3", symbol: "<b>X", chain: "bsc", paused: true, votes: 0, system: 0 },
  ],
});

test.before(async () => {
  server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const b = JSON.parse(body || "{}");
      seen.push({ url: req.url, secret: req.headers["x-dexvote-relay-secret"], body: b });
      const out = (o) => res.end(JSON.stringify(o));
      if (req.headers["x-dexvote-relay-secret"] !== process.env.DEXVOTE_RELAY_SECRET) return (res.statusCode = 401), out({ ok: false });
      // the build before this one: a per-admin auto vote, no `system` in its answer
      if (oldBuild) {
        if (b.action === "on" && !b.voter) return (res.statusCode = 400), out({ ok: false, error: "bad voter" });
        return out({ ok: true, round: 7, autoVote: null, tokens: [], on: [] });
      }
      const by = b.by && b.by.username ? `@${b.by.username}` : "";
      if (b.action === "on") sys = { enabled: true, focus: { tokenKey: "base:0x2", symbol: "TWO", minutesLeft: 3 }, switchedBy: by, switchedAt: "2026-12-18T10:05:00.000Z" };
      if (b.action === "off") sys = { enabled: false, focus: null, switchedBy: by, switchedAt: "2026-12-18T11:00:00.000Z" };
      out(panel());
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

test("the admin menu has the DexVote System Auto button, and it is not called a vote", () => {
  const btns = require("../src/admin/adminBot")._menu.mainKb().reply_markup.inline_keyboard.flat();
  const b = btns.find((x) => x.callback_data === "dva");
  assert.ok(b, btns.map((x) => x.callback_data).join(","));
  assert.match(b.text, /DexVote System Auto/);
  assert.doesNotMatch(b.text, /auto vote/i);
});

test("ONE switch: an admin turns the SYSTEM on with one tap, it reports what it is on, and anyone turns it off", async () => {
  const h = harness();
  await h.tap("dva");
  const off = h.last("editMessageText").payload;
  assert.match(off.text, /DexVote System Auto/);
  assert.match(off.text, /System auto: OFF\.<\/b> Nothing is added/);
  assert.match(off.text, /How it works/);
  // where each point is announced, and as what
  assert.match(off.text, /announced as a "Dexvra Boost", written like a vote post \(with the DexVote GIF, never the token's "\+1 vote" video\), in the DexVote channel and in every group/);
  assert.deepStrictEqual(off.reply_markup.inline_keyboard.flat().map((b) => b.callback_data), ["dva:on", "dva:r", "home"]);
  // reading the panel asks for nothing about the admin who opened it
  assert.deepStrictEqual(seen.filter((x) => x.body.action === "panel").pop().body, { action: "panel" });

  await h.tap("dva:on");
  const on = seen.filter((x) => x.body.action === "on").pop();
  assert.strictEqual(on.secret, process.env.DEXVOTE_RELAY_SECRET);
  assert.strictEqual(on.url, "/internal/autovote");
  // `by` is a label for the ops channel. Never `voter`: nobody's vote is involved
  assert.deepStrictEqual(on.body, { action: "on", by: { id: String(ADMIN.id), username: "owner", first_name: "Owner" } });
  assert.match(String(h.last("answerCallbackQuery").payload.text), /System auto is ON\. It runs by itself/);
  const after = h.last("editMessageText").payload;
  assert.match(after.text, /System auto: ON<\/b> · it runs by itself/);
  assert.match(after.text, /Now on \$TWO for 3 more min, then it moves to another token/);
  assert.match(after.text, /Turned ON by @owner · 2026-12-18 10:05 UTC/);
  assert.match(after.text, /<b>Round 7<\/b> · resets 2026-12-20 15:00 UTC/);
  assert.deepStrictEqual(after.reply_markup.inline_keyboard.flat().map((b) => b.callback_data), ["dva:off", "dva:r", "home"]);

  await h.tap("dva:off");
  assert.deepStrictEqual(seen.filter((x) => x.body.action === "off").pop().body, { action: "off", by: { id: String(ADMIN.id), username: "owner", first_name: "Owner" } });
  assert.match(h.last("editMessageText").payload.text, /System auto: OFF/);
  assert.match(h.last("editMessageText").payload.text, /Turned OFF by @owner/);
});

test("votes and system points are shown APART, never as one number, and the panel says they are not votes", () => {
  sys = { enabled: true, focus: { tokenKey: "base:0x2", symbol: "TWO", minutesLeft: 0 }, switchedBy: "", switchedAt: null };
  const t = dexvoteAuto.panelText(panel());
  assert.match(t, /System points this round: <b>\+460<\/b> \(not votes\)/);
  assert.match(t, /DexRank top 3<\/b> · votes and system points, apart/);
  assert.match(t, /^1\. \$ONE — 1,234 votes · system \+340$/m);
  assert.match(t, /^2\. \$TWO — 1 vote · system \+120 ← now$/m); // the token the system is on
  assert.match(t, /^3\. \$&lt;b&gt;X — 0 votes · system \+0 · paused$/m); // a symbol is text, never markup
  assert.doesNotMatch(t, /1,574|\b121\b/); // 1,234 + 340 and 1 + 120 are printed nowhere
  assert.match(t, /Now on \$TWO, then it moves/); // its last minute: no "0 more min"
  assert.match(t, /System points are NOT votes\./);
  assert.match(t, /never change a vote count, the DexRank order, trending or the round results/);
  assert.match(t, /random 1–5 minutes/);
  // nothing per admin is left: no "your auto vote", no list of admins
  assert.doesNotMatch(t, /Your auto vote|Admins with auto vote|admins only/i);
  sys = { enabled: false, focus: null, switchedBy: "", switchedAt: null };
  assert.match(dexvoteAuto.panelText({ ...panel(), tokens: [] }), /No token is on DexRank yet/);
});

test("a non-admin is refused and DexVote is never asked", async () => {
  const h = harness();
  const before = seen.length;
  await h.tap("dva", STRANGER);
  await h.tap("dva:on", STRANGER);
  await h.tap("dva:off", STRANGER);
  assert.strictEqual(seen.length, before);
  assert.match(String(h.last("answerCallbackQuery").payload.text), /Admins only/);
});

test("a DexVote still on the old build: the panel says to deploy, and ON cannot cast anybody's vote", async () => {
  oldBuild = true;
  try {
    const h = harness();
    await h.tap("dva");
    assert.match(h.last("editMessageText").payload.text, /still on the old auto vote build: deploy main \(npm run deploy\)/);
    await h.tap("dva:on");
    // the old build turned ON an admin's own vote from `voter`: this bot never sends one
    const sent = seen.filter((x) => x.body.action === "on").pop().body;
    assert.strictEqual(sent.voter, undefined);
    assert.strictEqual(sent.userId, undefined);
    assert.match(String(h.last("answerCallbackQuery").payload.text), /^❌/);
    assert.doesNotMatch(h.last("editMessageText").payload.text, /System auto: ON/);
  } finally {
    oldBuild = false;
  }
  assert.throws(() => dexvoteAuto.panelText({ ok: true, round: 7, autoVote: { enabled: true }, tokens: [], on: [] }), /old auto vote build/);
});

test("the client says why when DexVote is unreachable or refuses the secret", async () => {
  const down = dexvoteAuto.createClient({ url: "http://127.0.0.1:1/internal/autovote", secret: "x".repeat(32) });
  await assert.rejects(down({ action: "panel" }), /DexVote did not answer/);
  const wrong = dexvoteAuto.createClient({ url: process.env.DEXVOTE_AUTOVOTE_URL, secret: "w".repeat(32) });
  await assert.rejects(wrong({ action: "panel" }), /same in bot\/\.env and dexvote\/server\/\.env/);
  const none = dexvoteAuto.createClient({ url: process.env.DEXVOTE_AUTOVOTE_URL, secret: "" });
  await assert.rejects(none({ action: "panel" }), /not set/);
});

test("the URL follows DEXVOTE_RELAY_URL's host when only that is set", () => {
  assert.strictEqual(dexvoteAuto.urlFrom({}), "http://127.0.0.1:8080/internal/autovote");
  assert.strictEqual(dexvoteAuto.urlFrom({ DEXVOTE_RELAY_URL: "http://10.0.0.5:9000/internal/telegram" }), "http://10.0.0.5:9000/internal/autovote");
  assert.strictEqual(dexvoteAuto.urlFrom({ DEXVOTE_AUTOVOTE_URL: "http://x/y", DEXVOTE_RELAY_URL: "http://a/internal/telegram" }), "http://x/y");
});
