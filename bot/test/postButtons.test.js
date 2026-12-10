// The buttons under a channel post (channels/postButtons.js): Trending (book
// trending for THIS token), View Token (its dexvra.io page), List your token
// (the bot's /start, sent for them) — added by the BOT after the post is out,
// because the premium userbot that posts cannot attach a keyboard at all.
const test = require("node:test");
const assert = require("node:assert");

const dexvra = require("../../shared/emoji/dexvraIds");
const gramjs = require("../src/gramjs");
const api = require("../src/api/dexvra");
const tpl = require("../src/templates");
const pb = require("../src/channels/postButtons");
const post = require("../src/channels/post");
const { BOT_USERNAME, SITE_URL } = require("../src/config/constants");

const IDS = { fire: "5000000000000000101", eyes: "5000000000000000102", rocket: "5000000000000000103" };
const MINT = "4r4ohWwRwi4hnb69BbKuE3yH7P63RtVCywA6CrARpump";
const EVM = "0x60fabB10244037718b907De9ec7E17A622A8B482";

// Dexvra ids published AND the icons switched on (POST_BUTTON_ICONS=1, a bot
// that owns a Fragment username).
function setIcons(v) {
  const prev = process.env.POST_BUTTON_ICONS;
  if (v == null) delete process.env.POST_BUTTON_ICONS;
  else process.env.POST_BUTTON_ICONS = v;
  return () => {
    if (prev === undefined) delete process.env.POST_BUTTON_ICONS;
    else process.env.POST_BUTTON_ICONS = prev;
  };
}
function withIds(fn, icons = "1") {
  const real = dexvra.idOf;
  const back = setIcons(icons);
  dexvra.idOf = (k) => IDS[k] || null;
  try {
    return fn();
  } finally {
    dexvra.idOf = real;
    back();
  }
}
async function withIdsAsync(fn, icons = "1") {
  const real = dexvra.idOf;
  const back = setIcons(icons);
  dexvra.idOf = (k) => IDS[k] || null;
  try {
    return await fn();
  } finally {
    dexvra.idOf = real;
    back();
  }
}

const flat = (kb) => kb.inline_keyboard.flat();

test("the keyboard with the icons on: Trending for THIS token, View Token, List your token — Dexvra icons, labels without emoji", () => {
  withIds(() => {
    const kb = pb.forCoin({ chain: "solana", address: MINT });
    assert.strictEqual(kb.inline_keyboard.length, 2, "Trending on its own row, then View Token | List your token");
    const [tr, site, list] = flat(kb);
    assert.strictEqual(tr.text, "Trending");
    // ⚠️ the mint's case is KEPT: a base58 address is case-sensitive
    assert.strictEqual(tr.url, `https://t.me/${BOT_USERNAME}?start=tr_solana_${MINT}`);
    assert.strictEqual(tr.icon_custom_emoji_id, IDS.fire);
    assert.strictEqual(site.text, "View Token");
    assert.strictEqual(site.url, `${SITE_URL}/token/solana/${MINT}`);
    assert.strictEqual(site.icon_custom_emoji_id, IDS.eyes);
    assert.strictEqual(list.text, "List your token");
    assert.strictEqual(list.url, `https://t.me/${BOT_USERNAME}?start=home`, "a ?start= link, so Telegram SENDS the /start");
    assert.strictEqual(list.icon_custom_emoji_id, IDS.rocket);
  });
});

test("by DEFAULT the labels carry the plain emoji even with the Dexvra ids published — the live post showed no emoji at all", () => {
  for (const off of [null, "", "0"]) {
    withIds(() => {
      const kb = pb.forCoin({ chain: "solana", address: MINT });
      assert.deepStrictEqual(flat(kb).map((b) => b.text), ["🔥 Trending", "👀 View Token", "🚀 List your token"], `POST_BUTTON_ICONS=${off}`);
      assert.ok(!pb.hasIcons(kb), "no icon a channel would silently drop");
    }, off);
  }
});

test("List your token is the bot's /start, sent for them — the home screen", async () => {
  withIds(() => {
    assert.strictEqual(flat(pb.forCoin({ chain: "bsc", address: EVM }))[2].url, `https://t.me/${BOT_USERNAME}?start=${pb.HOME_PAYLOAD}`);
  }, null);
  const start = require("../src/handlers/start");
  assert.strictEqual(typeof start.DEEP_LINKS[pb.HOME_PAYLOAD], "function", "the payload is a deep link, not an unknown one");
  const replies = [];
  const ctx = {
    chat: { id: 5, type: "private" },
    from: { id: 5 },
    session: {},
    async reply(text, extra) {
      replies.push({ text, extra });
      return { message_id: replies.length };
    },
    async replyWithPhoto(p, extra) {
      replies.push({ photo: true, extra });
      return { message_id: replies.length };
    },
    async answerCbQuery() {},
    telegram: { async deleteMessage() {} },
  };
  await start.DEEP_LINKS[pb.HOME_PAYLOAD](ctx);
  assert.ok(replies.length >= 1, "the home screen was shown");
});

test("a saved post_buttons still reading the OLD default gives way to View Token; anything else is kept", () => {
  const real = tpl.t;
  try {
    tpl.t = (k) => (k === "post_buttons" ? pb.OLD_DEFAULT : real(k));
    withIds(() => assert.strictEqual(flat(pb.forCoin({ chain: "bsc", address: EVM }))[1].text, "👀 View Token"), null);
    tpl.t = (k) => (k === "post_buttons" ? "Trending|Website ku|List your token" : real(k));
    withIds(() => assert.strictEqual(flat(pb.forCoin({ chain: "bsc", address: EVM }))[1].text, "👀 Website ku"), null);
  } finally {
    tpl.t = real;
  }
});

test("a coin's own siteUrl is the Website link", () => {
  withIds(() => {
    const kb = pb.forCoin({ chain: "bsc", address: EVM, siteUrl: "https://dexvra.io/token/bsc/abc" });
    assert.strictEqual(flat(kb)[1].url, "https://dexvra.io/token/bsc/abc");
  });
});

test("with no Dexvra ids published (icons on) the labels carry the plain emoji instead of an icon", () => {
  const real = dexvra.idOf;
  dexvra.idOf = () => null;
  const back = setIcons("1");
  try {
    const [tr, site, list] = flat(pb.forCoin({ chain: "bsc", address: EVM }));
    assert.strictEqual(tr.text, "🔥 Trending");
    assert.strictEqual(site.text, "👀 View Token");
    assert.strictEqual(list.text, "🚀 List your token");
    assert.ok(!tr.icon_custom_emoji_id && !site.icon_custom_emoji_id && !list.icon_custom_emoji_id);
  } finally {
    dexvra.idOf = real;
    back();
  }
});

test("an address a start payload cannot carry falls back to the plain trending screen", () => {
  withIds(() => {
    const sui = "0x2::sui::SUI";
    assert.strictEqual(pb.trendingPayload("sui", sui), null);
    assert.strictEqual(flat(pb.forCoin({ chain: "sui", address: sui }))[0].url, `https://t.me/${BOT_USERNAME}?start=trending`);
    const long = "A".repeat(70);
    assert.strictEqual(pb.trendingPayload("solana", long), null, "past Telegram's 64 characters");
    assert.ok(pb.trendingPayload("robinhood", EVM).length <= 64);
  });
});

test("the start payload reads back exactly, case kept; anything else is not a trending link", () => {
  const p = pb.trendingPayload("solana", MINT);
  assert.deepStrictEqual(pb.parseTrendingPayload(p), { chain: "solana", address: MINT });
  assert.deepStrictEqual(pb.parseTrendingPayload(pb.trendingPayload("robinhood", EVM)), { chain: "robinhood", address: EVM });
  for (const bad of ["", "listing", "trending", "tr_", "tr_solana", "tr__abc", "TR_solana_abc", "tr_Solana_abc", "tr_solana_a b"]) {
    assert.strictEqual(pb.parseTrendingPayload(bad), null, bad);
  }
});

test("POST_BUTTONS=0 turns them off; blank is ON", () => {
  const prev = process.env.POST_BUTTONS;
  try {
    process.env.POST_BUTTONS = "0";
    assert.strictEqual(pb.forCoin({ chain: "bsc", address: EVM }), null);
    process.env.POST_BUTTONS = "";
    assert.ok(pb.forCoin({ chain: "bsc", address: EVM }));
    delete process.env.POST_BUTTONS;
    assert.ok(pb.forCoin({ chain: "bsc", address: EVM }));
  } finally {
    if (prev === undefined) delete process.env.POST_BUTTONS;
    else process.env.POST_BUTTONS = prev;
  }
});

test("the labels are the post_buttons template, field by field", () => {
  const real = tpl.t;
  tpl.t = (k) => (k === "post_buttons" ? "Boost it||Gabung" : real(k));
  try {
    withIds(() => {
      const [tr, site, list] = flat(pb.forCoin({ chain: "bsc", address: EVM }));
      assert.strictEqual(tr.text, "Boost it");
      assert.strictEqual(site.text, "View Token", "a blank field keeps its default");
      assert.strictEqual(list.text, "Gabung");
    });
  } finally {
    tpl.t = real;
  }
  assert.ok(tpl.keys().includes("post_buttons"), "editable in @dexvraadminbot");
  // what the editor shows an operator: the old default gives way at render, so
  // only this can tell the shipped default moved to View Token
  assert.strictEqual(String(tpl.baseValue("post_buttons")), "Trending|View Token|List your token");
  assert.strictEqual(tpl.meta("post_buttons").group, "Channel Posts");
});

test("plainCopy moves each icon's plain emoji into its label", () => {
  withIds(() => {
    const plain = pb.plainCopy(pb.forCoin({ chain: "bsc", address: EVM }));
    assert.deepStrictEqual(flat(plain).map((b) => b.text), ["🔥 Trending", "👀 View Token", "🚀 List your token"]);
    assert.ok(flat(plain).every((b) => !b.icon_custom_emoji_id));
    assert.ok(!pb.hasIcons(plain));
  });
});

// ── post.js: the bot attaches them after the post is out ────────────────────

function fakeTg({ editFails = [], echo = null } = {}) {
  const calls = { edits: [], sends: [], pins: [], seq: [] };
  let n = 100;
  const tg = {
    calls,
    async sendPhoto(chat, photo, extra) {
      calls.sends.push({ m: "sendPhoto", extra });
      return { message_id: ++n, photo: [{}] };
    },
    async sendMessage(chat, text, extra) {
      calls.sends.push({ m: "sendMessage", extra });
      return { message_id: ++n, text };
    },
    async sendAnimation(chat, a, extra) {
      calls.sends.push({ m: "sendAnimation", extra });
      return { message_id: ++n, animation: {} };
    },
    async editMessageReplyMarkup(chat, id, inline, markup) {
      calls.edits.push({ chat, id, markup });
      calls.seq.push("buttons");
      const f = editFails.shift();
      if (f) throw new Error(f);
      return echo ? echo(markup, id) : true;
    },
    async pinChatMessage(chat, id) {
      calls.pins.push(id);
      calls.seq.push("pin");
      return true;
    },
    async editMessageMedia() {
      return true;
    },
    async editMessageCaption() {
      return true;
    },
  };
  return tg;
}

async function withGram(available, fn) {
  const a = gramjs.available;
  const s = gramjs.sendToChannel;
  gramjs.available = () => available;
  gramjs.sendToChannel = async () => ({ message_id: 7 });
  try {
    return await fn();
  } finally {
    gramjs.available = a;
    gramjs.sendToChannel = s;
  }
}

const PAYLOAD = { text: "New listing", entities: [{ type: "bold", offset: 0, length: 3 }] };

test("a post the premium userbot sent gets its buttons from the BOT, before the pin", async () => {
  await withIdsAsync(async () => {
    const tg = fakeTg();
    post.attach(tg);
    post._resetButtons();
    const kb = pb.forCoin({ chain: "solana", address: MINT });
    const msg = await withGram(true, () => post.sendMedia("@chan", { type: "photo", source: Buffer.from("x") }, PAYLOAD, { pin: true, buttons: kb }));
    assert.strictEqual(msg.message_id, 7);
    assert.strictEqual(tg.calls.sends.length, 0, "the userbot posted it");
    assert.strictEqual(tg.calls.edits.length, 1);
    assert.strictEqual(tg.calls.edits[0].id, 7);
    assert.deepStrictEqual(tg.calls.edits[0].markup, kb);
    assert.deepStrictEqual(tg.calls.seq, ["buttons", "pin"]);
  });
});

test("a Bot API post gets them by the same edit — never inside the send, so a refused keyboard cannot cost the post", async () => {
  await withIdsAsync(async () => {
    const tg = fakeTg();
    post.attach(tg);
    post._resetButtons();
    const kb = pb.forCoin({ chain: "bsc", address: EVM });
    const msg = await withGram(false, () => post.sendMedia("@chan", { type: "photo", source: Buffer.from("x") }, PAYLOAD, { buttons: kb }));
    assert.ok(msg && msg.message_id);
    assert.strictEqual(tg.calls.sends.length, 1);
    assert.ok(!tg.calls.sends[0].extra.reply_markup, "no keyboard in the send itself");
    assert.strictEqual(tg.calls.edits.length, 1);
    assert.strictEqual(tg.calls.edits[0].id, msg.message_id);
  });
});

test("a refused edit is reported and the post still stands", async () => {
  const tg = fakeTg({ editFails: ["Bad Request: message can't be edited"] });
  post.attach(tg);
  post._resetButtons();
  const msg = await withGram(true, () => post.sendText("@chan", PAYLOAD, { buttons: pb.forCoin({ chain: "bsc", address: EVM }) }));
  assert.strictEqual(msg.message_id, 7, "the post went out");
  assert.strictEqual(tg.calls.edits.length, 1);
});

test("refused ICONS are retried as plain labels, and plain is used straight away for the next hour", async () => {
  await withIdsAsync(async () => {
    const tg = fakeTg({ editFails: ["Bad Request: invalid custom emoji identifier"] });
    post.attach(tg);
    post._resetButtons();
    const kb = pb.forCoin({ chain: "bsc", address: EVM });
    await withGram(true, () => post.sendText("@chan", PAYLOAD, { buttons: kb }));
    assert.strictEqual(tg.calls.edits.length, 2);
    assert.ok(pb.hasIcons(tg.calls.edits[0].markup));
    assert.ok(!pb.hasIcons(tg.calls.edits[1].markup), "the retry carries no icons");
    assert.strictEqual(flat(tg.calls.edits[1].markup)[0].text, "🔥 Trending");
    await withGram(true, () => post.sendText("@chan", PAYLOAD, { buttons: kb }));
    assert.strictEqual(tg.calls.edits.length, 3, "one edit, not a refusal first");
    assert.ok(!pb.hasIcons(tg.calls.edits[2].markup));
  });
});

test("a refusal that is not about the icons is not retried", async () => {
  await withIdsAsync(async () => {
    const tg = fakeTg({ editFails: ["Bad Request: not enough rights to edit"] });
    post.attach(tg);
    post._resetButtons();
    await withGram(true, () => post.sendText("@chan", PAYLOAD, { buttons: pb.forCoin({ chain: "bsc", address: EVM }) }));
    assert.strictEqual(tg.calls.edits.length, 1);
  });
});

// Telegram ECHOES the keyboard it kept. Channels drop the icons silently for a
// bot with no Fragment username — which is exactly what the first live post
// looked like: the keyboard was accepted and showed no emoji at all.
const stripIcons = (markup, id) => ({
  message_id: id,
  reply_markup: { inline_keyboard: markup.inline_keyboard.map((r) => r.map(({ icon_custom_emoji_id, ...b }) => b)) },
});

test("icons ACCEPTED AND DROPPED are put back as plain emoji, and plain is used straight away after", async () => {
  await withIdsAsync(async () => {
    const tg = fakeTg({ echo: stripIcons });
    post.attach(tg);
    post._resetButtons();
    const kb = pb.forCoin({ chain: "bsc", address: EVM });
    assert.ok(pb.hasIcons(kb));
    await withGram(true, () => post.sendText("@chan", PAYLOAD, { buttons: kb }));
    assert.strictEqual(tg.calls.edits.length, 2, "the dropped icons are noticed and the labels re-sent");
    assert.deepStrictEqual(flat(tg.calls.edits[1].markup).map((b) => b.text), ["🔥 Trending", "👀 View Token", "🚀 List your token"]);
    await withGram(true, () => post.sendText("@chan", PAYLOAD, { buttons: kb }));
    assert.strictEqual(tg.calls.edits.length, 3, "the next post goes plain in one edit");
    assert.ok(!pb.hasIcons(tg.calls.edits[2].markup));
  });
});

test("icons Telegram KEPT are left as they are", async () => {
  await withIdsAsync(async () => {
    const tg = fakeTg({ echo: (markup, id) => ({ message_id: id, reply_markup: markup }) });
    post.attach(tg);
    post._resetButtons();
    await withGram(true, () => post.sendText("@chan", PAYLOAD, { buttons: pb.forCoin({ chain: "bsc", address: EVM }) }));
    assert.strictEqual(tg.calls.edits.length, 1);
    assert.ok(pb.hasIcons(tg.calls.edits[0].markup));
  });
});

test("no buttons, no edit", async () => {
  const tg = fakeTg();
  post.attach(tg);
  post._resetButtons();
  await withGram(true, () => post.sendText("@chan", PAYLOAD, {}));
  assert.strictEqual(tg.calls.edits.length, 0);
});

test("the text fallback of a failed photo still gets the buttons", async () => {
  const tg = fakeTg();
  tg.sendPhoto = async () => {
    throw new Error("Bad Request: wrong file");
  };
  post.attach(tg);
  post._resetButtons();
  const msg = await withGram(false, () => post.sendPhoto("@chan", { source: Buffer.from("x") }, PAYLOAD, { buttons: pb.forCoin({ chain: "bsc", address: EVM }) }));
  assert.ok(msg);
  assert.strictEqual(tg.calls.edits.length, 1);
  assert.strictEqual(tg.calls.edits[0].id, msg.message_id);
});

test("a repair edit puts the buttons back (an edit with no keyboard removes it)", async () => {
  const tg = fakeTg();
  post.attach(tg);
  post._resetButtons();
  const kb = pb.forCoin({ chain: "bsc", address: EVM });
  const r1 = await post.replaceMedia("@chan", { message_id: 9 }, { type: "photo", source: Buffer.from("x") }, PAYLOAD, { buttons: kb });
  assert.ok(r1.ok);
  const r2 = await post.replaceCaption("@chan", { message_id: 9, media: true }, PAYLOAD, { buttons: kb });
  assert.ok(r2.ok);
  assert.strictEqual(tg.calls.edits.length, 2);
  assert.ok(tg.calls.edits.every((e) => e.id === 9));
});

test("every single-token channel post passes the token's buttons", () => {
  const fs = require("fs");
  const path = require("path");
  const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
  const read = (f) => strip(fs.readFileSync(path.join(__dirname, "..", f), "utf8"));
  const want = {
    "src/fulfillment.js": 5,
    "src/services/autoLister.js": 3,
    "src/services/autoTrend.js": 1,
    "src/services/pumpChecker.js": 1,
    "src/services/rankUpChecker.js": 1,
  };
  for (const [f, n] of Object.entries(want)) {
    const got = (read(f).match(/buttons: postButtons\.forCoin\(coin\)/g) || []).length;
    assert.strictEqual(got, n, `${f}: ${got} post(s) carry the buttons, want ${n}`);
  }
  assert.match(read("src/admin/forcePost.js"), /buttons: coin \? postButtons\.forCoin\(coin\)/);
  assert.match(read("src/services/logoRepair.js"), /buttons: require\("\.\.\/channels\/postButtons"\)\.forCoin/);
  assert.match(read("src/services/figuresRepair.js"), /buttons: require\("\.\.\/channels\/postButtons"\)\.forCoin\(coin\)/);
});

// ── The Trending button lands on the durations for THAT token ───────────────

function fakeCtx() {
  const replies = [];
  return {
    replies,
    chat: { id: 1, type: "private" },
    session: {},
    async answerCbQuery() {},
    async reply(text, extra) {
      replies.push({ text, extra });
      return { message_id: replies.length };
    },
    telegram: { async deleteMessage() {} },
  };
}

async function withListings(rows, fn) {
  const real = api.getListings;
  api.getListings = async () => rows;
  try {
    return await fn();
  } finally {
    api.getListings = real;
  }
}

test("the trending link opens the durations for the listed token — base58 exact, EVM any spelling", async () => {
  const trending = require("../src/handlers/trending");
  const rows = [
    { chain: "solana", address: MINT, sym: "$SHRINCS", name: "Shrincs", status: "approved" },
    { chain: "bsc", address: EVM.toLowerCase(), sym: "$FID", name: "Fiduris", status: "approved" },
  ];
  await withListings(rows, async () => {
    const c1 = fakeCtx();
    await trending.entryTrendingFor(c1, "solana", MINT);
    assert.strictEqual(c1.session.coin && c1.session.coin.address, MINT);
    assert.match(c1.replies[0].text, /SHRINCS/);

    const c2 = fakeCtx();
    await trending.entryTrendingFor(c2, "bsc", EVM);
    assert.strictEqual(c2.session.coin && c2.session.coin.sym, "$FID", "a checksum spelling finds the lowercased row");

    const c3 = fakeCtx();
    await trending.entryTrendingFor(c3, "solana", MINT.toLowerCase());
    assert.ok(!c3.session.coin, "a mint with another case is another account");
    assert.ok(c3.replies.length === 1, "the not-listed card");

    const c4 = fakeCtx();
    await trending.entryTrendingFor(c4, "solana", "NotListed1111111111111111111111111");
    assert.ok(!c4.session.coin, "a token no listing carries gets the not-listed card");
  });
});

test("an unapproved row is not booked through the link", async () => {
  const trending = require("../src/handlers/trending");
  await withListings([{ chain: "bsc", address: EVM, sym: "$X", status: "pending" }], async () => {
    const c = fakeCtx();
    await trending.entryTrendingFor(c, "bsc", EVM);
    assert.ok(!c.session.coin);
  });
});

test("/start reads the trending payload RAW, before lowercasing", () => {
  const fs = require("fs");
  const src = fs.readFileSync(require.resolve("../src/handlers/start"), "utf8");
  assert.match(src, /parseTrendingPayload\(ctx\.startPayload\)/);
  assert.match(src, /entryTrendingFor\(c, trend\.chain, trend\.address\)/);
});

// ── Book Trending on the "already listed" card goes straight to the token ───
// ("masa book trending pas di klik disuruh paste CA-nya, harusnya langsung ke
// tokennya") — the card is shown BECAUSE the user gave us the contract.

test("the already-listed card's Book Trending carries the token, case kept", () => {
  const { listedKeyboard } = require("../src/helpers/listedGuard")._test;
  const cb = (row) => listedKeyboard(row).reply_markup.inline_keyboard[0][0].callback_data;
  assert.strictEqual(cb({ chain: "solana", address: MINT }), `tr_solana_${MINT}`);
  assert.strictEqual(cb({ chain: "robinhood", address: EVM }), `tr_robinhood_${EVM}`);
  assert.strictEqual(cb({ chain: "sui", address: "0x2::sui::SUI" }), "trend_coin", "an address that cannot ride falls back to the menu's flow");
  for (const r of [{ chain: "solana", address: MINT }, { chain: "robinhood", address: EVM }]) {
    assert.ok(Buffer.byteLength(cb(r)) <= 64, "Telegram's 64-byte callback limit");
  }
});

test("tapping it opens the durations for that token, not the paste-the-CA prompt", async () => {
  const trending = require("../src/handlers/trending");
  const rows = [{ chain: "solana", address: MINT, sym: "$HOLD", name: "HOLD Act", status: "approved" }];
  await withListings(rows, async () => {
    const c = fakeCtx();
    c.callbackQuery = { data: `tr_solana_${MINT}` };
    await trending.entryTrendingFromButton(c);
    assert.strictEqual(c.session.coin && c.session.coin.address, MINT);
    assert.notStrictEqual(c.session.awaitingField, "trend_ca", "nothing asks for the contract");
    assert.match(c.replies[0].text, /HOLD/);

    const bad = fakeCtx();
    bad.callbackQuery = { data: "tr_" };
    await trending.entryTrendingFromButton(bad);
    assert.strictEqual(bad.session.awaitingField, "trend_ca", "an unreadable button falls back to the menu's flow");
  });
});

test("the button's callback is registered", () => {
  const fs = require("fs");
  const src = fs.readFileSync(require.resolve("../src/handlers/registry"), "utf8");
  assert.match(src, /bot\.action\(\/\^tr_\/, trending\.entryTrendingFromButton\)/);
});
