// DexVote's @dexvravote posts go through this process (src/dexvoteChannel.js),
// because only this process holds the GramJS premium account and a bot's own
// custom emoji are stripped in a channel. These tests pin the HTML → entities
// conversion, that each call reaches channels/post.js with premium entities,
// and the endpoint's guards (secret, method, media).
const path = require("node:path");
const os = require("node:os");
const fs = require("node:fs");
process.env.BOT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "dexvra-dvchan-"));

const test = require("node:test");
const assert = require("node:assert");
const { createDexvoteChannel, htmlToPayload, mediaOf } = require("../src/dexvoteChannel");

function fakePost() {
  const calls = [];
  return {
    calls,
    sendText: async (channel, body, opts) => (calls.push(["sendText", channel, body, opts]), { message_id: 11, via: "gramjs" }),
    sendMedia: async (channel, media, body, opts) => (calls.push(["sendMedia", channel, media, body, opts]), { message_id: 12, via: "gramjs" }),
    replaceCaption: async (channel, msg, body, opts) => (calls.push(["replaceCaption", channel, msg, body, opts]), { ok: true, via: "gramjs" }),
  };
}

test("DexVote's HTML becomes text + Bot API entities, premium emoji included", () => {
  const { text, entities } = htmlToPayload('<tg-emoji emoji-id="5368324170671202286">🔥</tg-emoji> <b>$PTY</b> <a href="https://dexvra.io/token/solana/X">go</a>\n<blockquote>Top 3</blockquote>');
  assert.equal(text, "🔥 $PTY go\nTop 3");
  assert.deepEqual(entities.find((e) => e.type === "custom_emoji"), { type: "custom_emoji", offset: 0, length: 2, custom_emoji_id: "5368324170671202286" });
  assert.ok(entities.some((e) => e.type === "bold" && e.offset === 3));
  assert.ok(entities.some((e) => e.type === "text_link" && e.url === "https://dexvra.io/token/solana/X"));
  assert.ok(entities.some((e) => e.type === "blockquote"));
});

test("a vote mirror (sendAnimation by path) goes to post.sendMedia with entities and its button", async () => {
  const post = fakePost();
  const ch = createDexvoteChannel({ post, secret: "s" });
  const markup = { inline_keyboard: [[{ text: "📊 DexRank", url: "https://dexvra.io/dexvote?view=rank" }]] };
  const r = await ch.handle("sendAnimation", {
    chat_id: "@dexvravote",
    animation: { source: "/opt/dexvra/dexvote/server/assets/vote.mp4" },
    caption: '<tg-emoji emoji-id="1">🔥</tg-emoji> <b>$X</b> has received a new Dexvote!',
    parse_mode: "HTML",
    reply_markup: markup,
  });
  assert.deepEqual(r, { ok: true, result: { message_id: 12, chat: { id: "@dexvravote" }, via: "gramjs" } });
  const [, channel, media, body, opts] = post.calls[0];
  assert.equal(channel, "@dexvravote");
  assert.deepEqual(media, { type: "animation", source: "/opt/dexvra/dexvote/server/assets/vote.mp4" });
  assert.equal(body.entities[0].type, "custom_emoji");
  assert.equal(opts.buttons, markup);
});

test("the pinned board: sendMessage, then editMessageText goes GramJS-first", async () => {
  const post = fakePost();
  const ch = createDexvoteChannel({ post, secret: "s" });
  await ch.handle("sendMessage", { chat_id: "@dexvravote", text: "<b>DexRank — Top 50</b>", parse_mode: "HTML" });
  assert.equal(post.calls[0][0], "sendText");
  const r = await ch.handle("editMessageText", { chat_id: "@dexvravote", message_id: 7, text: "<b>DexRank — Top 50</b>\n1", parse_mode: "HTML" });
  assert.equal(r.ok, true);
  const [, , msg] = post.calls[1];
  assert.deepEqual(msg, { message_id: 7, via: "gramjs", media: false });
});

test("refused: a file_id or buffer (GramJS cannot send it), a non-HTML caption, an unknown method", async () => {
  const ch = createDexvoteChannel({ post: fakePost(), secret: "s" });
  assert.equal(mediaOf("sendAnimation", { animation: "CgACAgQAAx0" }), null);
  assert.equal(mediaOf("sendAnimation", { animation: { source: "relative/path.mp4" } }), null);
  assert.equal((await ch.handle("sendAnimation", { chat_id: "@c", animation: "CgACAgQAAx0", caption: "x", parse_mode: "HTML" })).ok, false);
  assert.equal((await ch.handle("sendMessage", { chat_id: "@c", text: "<b>x</b>" })).ok, false);
  assert.equal((await ch.handle("deleteMessage", { chat_id: "@c", message_id: 1 })).ok, false);
});

test("the endpoint checks the relay secret and answers like the Bot API", async () => {
  const ch = createDexvoteChannel({ post: fakePost(), secret: "topsecret" });
  const http = require("node:http");
  const server = http.createServer(ch.listener);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${server.address().port}/dexvote/channel`;
  const call = (secret) =>
    fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", "x-dexvote-relay-secret": secret },
      body: JSON.stringify({ method: "sendMessage", payload: { chat_id: "@dexvravote", text: "<b>hi</b>", parse_mode: "HTML" } }),
    }).then(async (r) => [r.status, await r.json()]);
  try {
    assert.equal((await call("wrong"))[0], 401);
    const [status, body] = await call("topsecret");
    assert.equal(status, 200);
    assert.equal(body.result.message_id, 11);
  } finally {
    server.close();
  }
});
