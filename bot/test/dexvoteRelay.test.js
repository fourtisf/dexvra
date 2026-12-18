// DexVote (dexvote/) shares @dexvrabot with this bot. Two getUpdates callers on
// one token get 409 Conflict and one of them goes deaf, so this bot is the only
// poller and hands DexVote its updates (src/dexvoteRelay.js). These tests pin
// which updates leave, that leaving never blocks this bot, and that the two
// bots cannot come to claim the same command or button.
const path = require("node:path");
const os = require("node:os");
const fs = require("node:fs");
process.env.BOT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "dexvra-dvrelay-"));

const test = require("node:test");
const assert = require("node:assert");
const { Telegraf } = require("telegraf");
const { createDexvoteRelay, isDexvoteCommand } = require("../src/dexvoteRelay");

const SECRET = "k".repeat(32);
const GROUP = { id: -100500, type: "supergroup", title: "G" };
const DM = { id: 42, type: "private", first_name: "U" };
const U = { id: 42, is_bot: false, first_name: "U" };
const quiet = { warn() {}, info() {} };
let n = 1;
const msg = (text, chat = GROUP, extra = {}) => ({
  update_id: n++,
  message: {
    message_id: n,
    date: 0,
    chat,
    from: U,
    text,
    entities: text.startsWith("/") ? [{ type: "bot_command", offset: 0, length: text.split(" ")[0].length }] : undefined,
    ...extra,
  },
});
const cb = (data) => ({ update_id: n++, callback_query: { id: "1", from: U, chat_instance: "x", data, message: { message_id: 1, date: 0, chat: GROUP } } });

function relayWith(answer = { ok: true, handled: true, awaiting: [] }) {
  const posted = [];
  const r = createDexvoteRelay({
    url: "http://127.0.0.1:8080/internal/telegram",
    secret: SECRET,
    enabled: true,
    logger: quiet,
    fetchImpl: async (url, init) => {
      posted.push({ url, init, body: JSON.parse(init.body) });
      return { ok: true, status: 200, json: async () => answer };
    },
  });
  return { r, posted };
}

test("DexVote's buttons, commands and deep links are routed to DexVote alone", () => {
  const { r } = relayWith();
  for (const u of [
    cb("dv_vote_0123456789abcdef01234567"),
    cb("dv_rank"),
    msg("/dexvote"),
    msg("/dvsetup 0x1111111111111111111111111111111111111111"),
    msg("/dexrank@dexvrabot"),
    msg("/dextrending"),
    msg("/delact"),
    msg("/dvsettings", DM),
    msg("/start vote", DM),
    msg("/start dexvote"),
    cb("dv_actca_0x1111111111111111111111111111111111111111"),
  ]) {
    assert.strictEqual(r.routeOf(u, "dexvrabot"), "dexvote", JSON.stringify(u.message ? u.message.text : u.callback_query.data));
  }
});

test("this bot's own updates never leave", () => {
  const { r } = relayWith();
  for (const u of [
    cb("bs_act:3"),
    cb("approve_listing"),
    msg("/start", DM),
    msg("/start listing", DM),
    msg("/start true"),
    msg("/settoken"),
    msg("/ca"),
    msg("/cancel", DM),
    msg("0x1111111111111111111111111111111111111111"), // a bare CA is the buy bot's
    msg("gm"),
    msg("/dexvote@someotherbot"),
  ]) {
    assert.strictEqual(r.routeOf(u, "dexvrabot"), null, JSON.stringify(u.message ? u.message.text : u.callback_query.data));
  }
});

test("joining a group and a group migration go to BOTH bots", () => {
  const { r } = relayWith();
  const join = { update_id: n++, my_chat_member: { chat: GROUP, from: U, date: 0, old_chat_member: { status: "left" }, new_chat_member: { status: "administrator" } } };
  assert.strictEqual(r.routeOf(join), "copy");
  assert.strictEqual(r.routeOf(msg("", GROUP, { text: undefined, migrate_to_chat_id: -100600 })), "copy");
  assert.strictEqual(r.routeOf(msg("", DM, { text: undefined, chat_shared: { request_id: 1001, chat_id: -1 } })), "dexvote");
});

test("a user DexVote is waiting on: their next message goes there, until the wait ends", () => {
  let t = 1000;
  const r = createDexvoteRelay({ secret: SECRET, enabled: true, logger: quiet, fetchImpl: async () => ({}), now: () => t });
  r.setWaits([{ chat: String(GROUP.id), user: String(U.id), until: 5000 }]);
  assert.strictEqual(r.routeOf(msg("0x2222222222222222222222222222222222222222")), "dexvote");
  assert.strictEqual(r.routeOf(msg("/cancel")), "dexvote");
  assert.strictEqual(r.routeOf(msg("/settoken")), null, "this bot's commands still reach this bot");
  assert.strictEqual(r.routeOf(msg("hello", { id: -999, type: "group" })), null, "only in the chat it asked in");
  t = 6000;
  assert.strictEqual(r.routeOf(msg("0x2222222222222222222222222222222222222222")), null);
});

test("the waits DexVote answers with replace the old ones", async () => {
  const { r } = relayWith({ ok: true, handled: true, awaiting: [{ chat: "-100500", user: "42", until: Date.now() + 60000 }] });
  await r.send(msg("/dexvote"));
  assert.ok(r.waiting(-100500, 42));
});

test("it posts the update with the secret, and never holds this bot's loop", async () => {
  let release;
  const posted = [];
  const r = createDexvoteRelay({
    secret: SECRET,
    enabled: true,
    logger: quiet,
    fetchImpl: (url, init) => {
      posted.push({ url, init });
      return new Promise((res) => (release = res)); // DexVote is busy
    },
  });
  const bot = new Telegraf("1:x");
  bot.botInfo = { id: 1, is_bot: true, first_name: "D", username: "dexvrabot" };
  const seen = [];
  bot.use(r.middleware);
  bot.use((ctx) => seen.push(ctx.update.update_id));
  const mine = msg("/settoken");
  const theirs = msg("/dexvote");
  const join = { update_id: n++, my_chat_member: { chat: GROUP, from: U, date: 0, old_chat_member: { status: "left" }, new_chat_member: { status: "member" } } };

  await bot.handleUpdate(theirs); // resolves although DexVote has not answered
  await bot.handleUpdate(mine);
  await bot.handleUpdate(join);
  assert.deepStrictEqual(seen, [mine.update_id, join.update_id], "DexVote's update is not handled here too; the copy is");
  await new Promise((res) => setImmediate(res));
  assert.strictEqual(posted.length, 2);
  assert.strictEqual(posted[0].url, "http://127.0.0.1:8080/internal/telegram");
  assert.strictEqual(posted[0].init.headers["x-dexvote-relay-secret"], SECRET);
  assert.strictEqual(JSON.parse(posted[0].init.body).update_id, theirs.update_id);
  release({ ok: true, status: 200, json: async () => ({ ok: true }) });
});

test("DexVote down costs one warning, not a crash", async () => {
  const warned = [];
  const r = createDexvoteRelay({
    secret: SECRET,
    enabled: true,
    logger: { warn: (s) => warned.push(s) },
    fetchImpl: async () => {
      const e = new TypeError("fetch failed");
      e.cause = { code: "ECONNREFUSED" };
      throw e;
    },
  });
  assert.strictEqual(await r.send(msg("/dexvote")), null);
  assert.strictEqual(await r.send(msg("/dexvote")), null);
  assert.strictEqual(warned.length, 1);
  assert.match(warned[0], /ECONNREFUSED/);
});

test("off with DEXVOTE_RELAY=0 or with no secret: everything stays here", async () => {
  for (const r of [
    createDexvoteRelay({ secret: SECRET, enabled: false, logger: quiet, fetchImpl: async () => assert.fail("posted") }),
    createDexvoteRelay({ secret: "", enabled: true, logger: quiet, fetchImpl: async () => assert.fail("posted") }),
  ]) {
    let nexted = false;
    await r.middleware({ update: msg("/dexvote"), botInfo: { username: "dexvrabot" } }, async () => (nexted = true));
    assert.ok(nexted);
    assert.strictEqual(r.enabled, false);
  }
});

// ── the two bots can never come to claim the same thing ────────────────────
function sources(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...sources(p));
    else if (e.name.endsWith(".js")) out.push(p);
  }
  return out;
}
const SRC = path.join(__dirname, "..", "src");

test("no command of this bot is one the relay sends to DexVote", () => {
  const names = new Set();
  for (const f of sources(SRC)) {
    const s = fs.readFileSync(f, "utf8");
    for (const m of s.matchAll(/\.command\(\s*(\[[^\]]*\]|"[^"]*"|'[^']*')/g)) {
      for (const q of m[1].matchAll(/["']([A-Za-z0-9_]+)["']/g)) names.add(q[1].toLowerCase());
    }
  }
  assert.ok(names.has("settoken") && names.has("ca"), "the scan finds this bot's commands (not vacuous)");
  const clash = [...names].filter(isDexvoteCommand);
  assert.deepStrictEqual(clash, [], `commands both bots would claim: ${clash.join(", ")}`);
});

test("no button of this bot uses DexVote's dv_ prefix", () => {
  const hits = [];
  for (const f of sources(SRC)) {
    if (f.endsWith("dexvoteRelay.js")) continue;
    const s = fs.readFileSync(f, "utf8");
    if (/callback_data:\s*[`'"]dv_|\.action\(\s*\/\^?dv_|\.action\(\s*[`'"]dv_/.test(s)) hits.push(path.relative(SRC, f));
  }
  assert.deepStrictEqual(hits, []);
});

test("the group /start card's ⚡ DexVote button reaches DexVote, which answers it", () => {
  const { HANDOFF } = require("../src/dexvoteRelay");
  assert.match(HANDOFF, /^dv_/, "a dv_ callback, so the relay forwards it");
  const kb = require("../src/handlers/start").groupStartKeyboard();
  const btn = kb.inline_keyboard.flat().find((b) => b.callback_data === HANDOFF);
  assert.ok(btn, "the card carries it");
  assert.match(btn.text, /DexVote/);
  // DexVote registers the handler (dexvote/server, another package: read, not required).
  const dv = fs.readFileSync(path.join(__dirname, "..", "..", "dexvote", "server", "src", "bot", "index.js"), "utf8");
  assert.ok(dv.includes(`bot.action("${HANDOFF}"`), `dexvote/server handles ${HANDOFF}`);
});

test("the relay runs first: before the session, the rate limit and every handler", () => {
  const s = fs.readFileSync(path.join(SRC, "bot.js"), "utf8");
  const body = s.slice(s.indexOf("function applyMiddleware"));
  const at = (needle) => body.indexOf(needle);
  assert.ok(at("bot.use(dexvoteRelay.middleware)") > 0);
  assert.ok(at("bot.use(dexvoteRelay.middleware)") < at("bot.use(session("));
  assert.ok(at("bot.use(dexvoteRelay.middleware)") < at("registerHandlers(bot)"));
});
