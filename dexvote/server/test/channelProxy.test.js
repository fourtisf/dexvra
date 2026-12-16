const { installChannelProxy, proxiable } = require("../src/bot/channelProxy");

const quiet = { log() {}, warn() {}, error() {} };

// A fresh Telegram-like class per test, so wrappers never stack across tests.
function makeTelegram() {
  const direct = [];
  class T {}
  T.prototype.callApi = async function (method, payload) {
    direct.push({ method, payload });
    return { message_id: 1, via: "bot" };
  };
  return { T, direct };
}
const html = { parse_mode: "HTML" };

test("only HTML posts and edits, with media given by an absolute path, can go through", () => {
  expect(proxiable("sendMessage", { ...html, text: "x" })).toBe(true);
  expect(proxiable("editMessageCaption", { ...html, caption: "x" })).toBe(true);
  expect(proxiable("sendAnimation", { ...html, animation: { source: "/a/vote.mp4" } })).toBe(true);
  expect(proxiable("sendAnimation", { ...html, animation: "AgADfileid" })).toBe(false);
  expect(proxiable("sendAnimation", { ...html, animation: { source: Buffer.from("x") } })).toBe(false);
  expect(proxiable("sendPhoto", { ...html, photo: { source: "rel/x.png" } })).toBe(false);
  expect(proxiable("sendMessage", { text: "plain" })).toBe(false);
  expect(proxiable("pinChatMessage", { ...html })).toBe(false);
});

test("a channel post goes to the main bot with the secret; a group post stays direct", async () => {
  const { T, direct } = makeTelegram();
  const posted = [];
  installChannelProxy(T, {
    url: "http://127.0.0.1:8081/dexvote/channel",
    secret: "s3",
    channels: () => ["@dexvravote"],
    log: quiet,
    fetchImpl: async (url, opts) => {
      posted.push({ url, headers: opts.headers, body: JSON.parse(opts.body) });
      return { status: 200, json: async () => ({ ok: true, result: { message_id: 77, chat: { id: -100 }, via: "gramjs" } }) };
    },
  });
  const t = new T();
  const r = await t.callApi("sendAnimation", { chat_id: "@dexvravote", animation: { source: "/a/vote.mp4" }, caption: "<tg-emoji emoji-id=\"1\">⚡</tg-emoji>", ...html });
  expect(r).toMatchObject({ message_id: 77, via: "gramjs" });
  expect(posted).toHaveLength(1);
  expect(posted[0].headers["x-dexvote-relay-secret"]).toBe("s3");
  expect(posted[0].body.method).toBe("sendAnimation");
  expect(direct).toHaveLength(0);

  await t.callApi("sendMessage", { chat_id: "-1001", text: "hi", ...html });
  await t.callApi("pinChatMessage", { chat_id: "@dexvravote", message_id: 77 });
  expect(direct.map((c) => c.method)).toEqual(["sendMessage", "pinChatMessage"]);
  expect(posted).toHaveLength(1);
});

test("an unreachable main bot costs nothing: the post goes out directly and the proxy rests", async () => {
  const { T, direct } = makeTelegram();
  let asked = 0;
  installChannelProxy(T, {
    url: "http://127.0.0.1:1/dexvote/channel",
    secret: "s3",
    channels: () => ["@dexvravote"],
    log: quiet,
    fetchImpl: async () => {
      asked += 1;
      throw new Error("connect ECONNREFUSED");
    },
  });
  const t = new T();
  await t.callApi("sendMessage", { chat_id: "@dexvravote", text: "a", ...html });
  await t.callApi("sendMessage", { chat_id: "@dexvravote", text: "b", ...html });
  expect(direct.map((c) => c.payload.text)).toEqual(["a", "b"]);
  expect(asked).toBe(1); // paused after the first failure
});

test("a refusal from the main bot falls back to the direct call", async () => {
  const { T, direct } = makeTelegram();
  installChannelProxy(T, {
    url: "http://x/dexvote/channel",
    secret: "s3",
    channels: () => ["@dexvravote"],
    log: quiet,
    fetchImpl: async () => ({ status: 200, json: async () => ({ ok: false, error: "CHAT_ADMIN_REQUIRED" }) }),
  });
  const r = await new T().callApi("sendMessage", { chat_id: "@dexvravote", text: "a", ...html });
  expect(r.via).toBe("bot");
  expect(direct).toHaveLength(1);
});

test("off without a url or a secret", async () => {
  for (const opts of [{ url: "", secret: "s" }, { url: "http://x", secret: "" }]) {
    const { T, direct } = makeTelegram();
    let asked = 0;
    installChannelProxy(T, { ...opts, channels: () => ["@dexvravote"], log: quiet, fetchImpl: async () => (asked++, {}) });
    await new T().callApi("sendMessage", { chat_id: "@dexvravote", text: "a", ...html });
    expect(asked).toBe(0);
    expect(direct).toHaveLength(1);
  }
});
