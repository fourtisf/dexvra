// Dexbot's stickers in a buyer's DM (helpers/dexbotSticker.js): uploaded once,
// then sent by file_id; decoration that can never fail or hold up a handler.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const dexbot = require("../src/helpers/dexbotSticker");
const fresh = () => { try { fs.rmSync(dexbot._cachePath); } catch { /* none */ } };
const tg = (impl) => { const calls = []; return { calls, sendSticker: async (chat, sticker) => { calls.push({ chat, sticker }); return impl(chat, sticker, calls.length); } }; };
const ok = (id) => async () => ({ message_id: 1, sticker: { file_id: id } });

test("the first send uploads the file; every later one sends the file_id Telegram gave back", async () => {
  fresh();
  const t = tg(ok("FILE-A"));
  assert.equal(await dexbot.send(t, 7, "listing"), true);
  assert.ok(t.calls[0].sticker.source.endsWith(path.join("animated", "dexbot-newlisting.webm")), "uploads NEW LISTING");
  assert.equal(await dexbot.send(t, 8, "listing"), true);
  assert.equal(t.calls[1].sticker, "FILE-A", "the second send is the file_id, not another upload");
  assert.equal(t.calls[1].chat, 8);
});

test("each moment is its own sticker", () => {
  assert.deepEqual(dexbot.MOMENTS, { welcome: "hello", listing: "newlisting", trending: "lfg" });
  for (const pose of Object.values(dexbot.MOMENTS)) {
    assert.ok(fs.existsSync(path.join(__dirname, "..", "..", "public", "brand", "mascot", "animated", `dexbot-${pose}.webm`)), `${pose} has no sticker file`);
  }
});

test("a file_id Telegram no longer knows is uploaded again; a re-rendered sticker too", async () => {
  fresh();
  const first = tg(ok("OLD"));
  await dexbot.send(first, 7, "trending");
  const t = tg(async (chat, sticker) => { if (typeof sticker === "string") throw new Error("Bad Request: wrong file identifier"); return { sticker: { file_id: "NEW" } }; });
  assert.equal(await dexbot.send(t, 7, "trending"), true);
  assert.deepEqual(t.calls.map((c) => typeof c.sticker), ["string", "object"]);
  const again = tg(ok("NEW"));
  await dexbot.send(again, 7, "trending");
  assert.equal(again.calls[0].sticker, "NEW", "the new file_id was kept");
  // a cached entry for a file of another size is a different sticker: upload
  const c = JSON.parse(fs.readFileSync(dexbot._cachePath, "utf8"));
  c.lfg.size += 1;
  fs.writeFileSync(dexbot._cachePath, JSON.stringify(c));
  const re = tg(ok("NEWER"));
  await dexbot.send(re, 7, "trending");
  assert.equal(typeof re.calls[0].sticker, "object");
});

test("it never throws, and says false: Telegram refusing, an unknown moment, no telegram, switched off", async () => {
  fresh();
  assert.equal(await dexbot.send(tg(async () => { throw new Error("Forbidden: bot was blocked by the user"); }), 7, "welcome"), false);
  assert.equal(await dexbot.send(tg(ok("X")), 7, "birthday"), false);
  assert.equal(await dexbot.send(null, 7, "welcome"), false);
  process.env.DEXBOT_STICKERS = "0";
  try {
    const t = tg(ok("X"));
    assert.equal(await dexbot.send(t, 7, "welcome"), false);
    assert.equal(t.calls.length, 0);
  } finally { delete process.env.DEXBOT_STICKERS; }
});

// ── the moments ──────────────────────────────────────────────────────────────
test("a user's FIRST /start gets GM after the home screen; the second does not; a handler never waits on it", async () => {
  const calls = [];
  const orig = dexbot.later;
  dexbot.later = (telegram, chat, moment) => calls.push({ chat, moment });
  try {
    const start = require("../src/handlers/start");
    const sent = [];
    const ctx = (id) => ({
      chat: { type: "private", id }, from: { id, username: "u" }, startPayload: "", session: {}, telegram: {},
      reply: async (t) => { sent.push(["text", t]); return { message_id: 1 }; },
      replyWithPhoto: async () => { sent.push(["photo"]); return { message_id: 1 }; },
    });
    const id = 900000000 + Math.floor(Math.random() * 1e6);
    await start.startHandler(ctx(id));
    assert.deepEqual(calls, [{ chat: id, moment: "welcome" }]);
    assert.ok(sent.length > 0, "the home screen went first");
    await start.startHandler(ctx(id));
    assert.equal(calls.length, 1, "a returning user is not greeted again");
  } finally { dexbot.later = orig; }
});

test("a live listing and a live trending slot each get their sticker, after the success card", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "src", "fulfillment.js"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1");
  assert.match(src, /await dm\(ctx, successListing\([^\n]*\n\s*dexbotSticker\.later\(ctx\.telegram, buyerChat\(ctx\), "listing"\)/);
  assert.match(src, /await dm\(ctx, successTrending\([^\n]*\n\s*dexbotSticker\.later\(ctx\.telegram, buyerChat\(ctx\), "trending"\)/);
  assert.doesNotMatch(src, /await dexbotSticker/, "a sticker is never awaited");
});
