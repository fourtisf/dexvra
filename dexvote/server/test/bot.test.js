// The auto channel (DEXVOTE_AUTOVOTE_CHANNEL) is on for the system auto test; config is frozen at require.
process.env.DEXVOTE_AUTOVOTE_CHANNEL = "-100555";
const path = require("path");
const fs = require("fs");
const { connectTestDb, closeTestDb } = require("./helpers");
const { Token, Config, Cooldown, Vote, Voter, Invoice } = require("../src/models");

jest.mock("../src/lib/dexscreener", () => ({
  lookupToken: async (address) =>
    address === "0x" + "1".repeat(40)
      ? { chain: "bsc", address, name: "One", symbol: "ONE", logoUrl: "https://img/x.png", pairUrl: "https://dexscreener.com/bsc/p", chains: ["bsc"] }
      : null,
  topBoostedTokens: async () => [],
}));
// A banner is a file on disk; the drawing itself is covered by its own test.
const mockBanner = path.join(require("os").tmpdir(), `dexvote-test-banner-${process.pid}.png`);
jest.mock("../src/bot/banner", () => ({
  buildBanner: async () => mockBanner,
  saveBase: async () => "",
  resetBase: () => {},
  KINDS: ["activation", "vote", "reminder", "trending"],
}));
const { createBot } = require("../src/bot");
const { createChatQueue } = require("../src/bot/poster");
const { Telegram } = require("telegraf");
// Telegraf builds a fresh Telegram client per update, so mock the prototype.
let api = (m, p) => fakeApi(m, p);
Telegram.prototype.callApi = async function (m, p) {
  return api(m, p);
};

const CA = "0x" + "1".repeat(40);
const GROUP = { id: -1001, type: "supergroup", title: "One Army", username: "onearmy" };
const ADMIN = { id: 11, is_bot: false, first_name: "Dev", username: "dev" };
const MEMBER = { id: 22, is_bot: false, first_name: "Fan", username: "fan" };

// The ACTIVATED video, faked: which file pick() gives, and what render() makes.
const vid = {};
const resetVid = () => Object.assign(vid, { file: null, own: null, vote: null, ownVote: null, voteRendered: [], renderEnabled: false, rendered: [], remembered: [] });
resetVid();
const fakeVideo = {
  pick: () => vid.own || vid.file,
  pickVote: () => vid.ownVote || vid.vote || vid.own || vid.file,
  voteReady: () => vid.ownVote,
  renderVote: async (token) => {
    vid.voteRendered.push(token.tokenKey);
    return null;
  },
  ready: () => vid.own,
  render: async (token) => {
    vid.rendered.push(token.tokenKey);
    vid.own = `own-${token.symbol}.mp4`;
    return vid.own;
  },
  media: (p) => ({ source: Buffer.from(p) }),
  remember: (p, m) => vid.remembered.push([p, m && m.animation && m.animation.file_id]),
  get renderEnabled() {
    return vid.renderEnabled;
  },
  setStatusListener: (fn) => {
    vid.statusListener = fn;
  },
};

let tg;
let calls;
let msgId = 100;
let memberStatus = {};
const balances = new Map();
const wallets = {
  unavailableReason: () => "",
  nativeLabel: () => "BNB",
  toBase: require("../src/lib/wallets").toBase,
  fromBase: require("../src/lib/wallets").fromBase,
  createWallet: () => ({ address: `0xpay${++msgId}`, encKey: "enc" }),
  getBalance: async (c, a) => balances.get(a) || 0n,
  sweep: async () => "0xsweep",
};

function fakeApi(method, payload) {
  calls.push({ method, payload });
  switch (method) {
    case "getChatMember":
      return { status: memberStatus[payload.user_id] || "member", user: { id: payload.user_id } };
    case "sendMessage":
    case "sendPhoto":
      return { message_id: ++msgId, chat: { id: payload.chat_id }, date: 0 };
    case "getStickerSet":
      return { name: payload.name, stickers: [{ emoji: "⚡", custom_emoji_id: "8801" }, { emoji: "💎", custom_emoji_id: "8802" }] };
    case "sendAnimation":
      return { message_id: ++msgId, chat: { id: payload.chat_id }, date: 0, animation: { file_id: `anim-${msgId}` } };
    default:
      return true;
  }
}

let upd = 1;
const msg = (from, text, chat = GROUP) => ({
  update_id: upd++,
  message: { message_id: upd, date: 0, chat, from, text, entities: text.startsWith("/") ? [{ type: "bot_command", offset: 0, length: text.split(" ")[0].length }] : undefined },
});
const cb = (from, data, chat = GROUP) => ({
  update_id: upd++,
  callback_query: { id: String(upd), from, chat_instance: "x", data, message: { message_id: 1, date: 0, chat, text: "card" } },
});
const dm = (u) => ({ id: u.id, type: "private", first_name: u.first_name });
const sent = (method) => calls.filter((c) => c.method === method);
const toasts = () => sent("answerCallbackQuery").map((c) => c.payload.text);

async function flush() {
  for (let i = 0; i < 100; i++) {
    await new Promise((r) => setTimeout(r, 10));
    if (tg.poster.groupQ.idle() && tg.poster.channelQ.idle()) return;
  }
}
/** /dvsetup <CA> asks first (FourVote's "❓ activation" prompt); tap ✅ DexVote. */
async function confirmButton() {
  const ask = sent("sendMessage").filter((c) => /DexVote activation/.test(c.payload.text)).pop();
  return ask.payload.reply_markup.inline_keyboard[0][0];
}
async function activated() {
  await tg.bot.handleUpdate(msg(ADMIN, `/dvsetup ${CA}`));
  await tg.bot.handleUpdate(cb(ADMIN, (await confirmButton()).callback_data));
  await flush();
  return Token.findOne().lean();
}

beforeAll(async () => {
  fs.writeFileSync(mockBanner, Buffer.from("png"));
  await connectTestDb("bot");
  tg = createBot("123:abc", {
    log: { log() {}, warn: (...a) => process.env.DEBUG_BOT && console.error(...a), error: (...a) => process.env.DEBUG_BOT && console.error(...a) },
    posterOptions: { gapMs: 0, channelGapMs: 0, video: fakeVideo, alertTo: ["-100777"] },
    wallets,
    pollMs: 5,
  });
  tg.bot.botInfo = { id: 999, is_bot: true, first_name: "DexVote", username: "dexvrabot" };
});
afterAll(async () => {
  tg.stop("test");
  fs.rmSync(mockBanner, { force: true });
  await closeTestDb();
});
beforeEach(async () => {
  calls = [];
  api = (m, p) => fakeApi(m, p);
  memberStatus = { [ADMIN.id]: "administrator" };
  resetVid();
  tg.jobs.muted.clear();
  await Promise.all([Token, Config, Cooldown, Vote, Voter, Invoice].map((m) => m.deleteMany({})));
});

test("a non-admin cannot activate DexVote", async () => {
  await tg.bot.handleUpdate(msg(MEMBER, `/dvsetup ${CA}`));
  expect(sent("sendMessage")[0].payload.text).toMatch(/Only group admins can activate DexVote here/);
  expect(await Token.countDocuments()).toBe(0);
});

test("/dvsetup <CA> asks, then posts the activation banner with FourVote's buttons and pins it", async () => {
  await tg.bot.handleUpdate(msg(ADMIN, `/dvsetup ${CA}`));
  const btn = await confirmButton();
  expect(btn.text).toBe("✅ DexVote");
  expect(await Token.countDocuments()).toBe(0); // nothing until confirmed
  // Only the admin who asked may confirm.
  await tg.bot.handleUpdate(cb(MEMBER, btn.callback_data));
  expect(toasts().pop()).toBe("Only the admin who pasted the address can confirm.");
  await tg.bot.handleUpdate(cb(ADMIN, btn.callback_data));
  await flush();
  const t = await Token.findOne().lean();
  expect(t).toMatchObject({ symbol: "ONE", groupId: String(GROUP.id), groupUsername: "onearmy", activatedBy: "11" });
  const banner = sent("sendPhoto").find((c) => /DexVote is now ACTIVATED for/.test(c.payload.caption));
  expect(banner.payload.photo.source).toBeInstanceOf(Buffer);
  const kb = banner.payload.reply_markup.inline_keyboard;
  expect(kb[0][0]).toEqual({ text: "⚡ Dexvote It!", callback_data: `dv_vote_${t._id}` });
  expect(kb[1][0]).toEqual({ text: "⚡ Buy Votes", callback_data: `dv_buy_${t._id}` });
  expect(sent("pinChatMessage")[0].payload).toMatchObject({ chat_id: String(GROUP.id), disable_notification: true });
  expect(t.cardMessageId).toBeGreaterThan(0);
  // The prompt became the ack, edited step by step.
  const steps = sent("editMessageText").map((c) => c.payload.text);
  expect(steps[0]).toMatch(/looking up/);
  expect(steps[1]).toMatch(/found <b>\$ONE<\/b> on <code>bsc<\/code>\. Building banner/);
  expect(steps.pop()).toMatch(/✅ <b>DexVote<\/b> activated for <b>\$ONE<\/b>! Members can tap <b>Dexvote It!<\/b> every 60s\.$/);
});

test("⚡ Activate DexVote on the main bot's pasted-CA card: admins only, activates once, keeps the card", async () => {
  const data = `dv_actca_${CA}`;
  await tg.bot.handleUpdate(cb(MEMBER, data));
  expect(toasts().pop()).toBe("Only group admins can activate DexVote.");
  expect(await Token.countDocuments()).toBe(0);

  await tg.bot.handleUpdate(cb(ADMIN, data));
  await flush();
  const t = await Token.findOne().lean();
  expect(t).toMatchObject({ symbol: "ONE", groupId: String(GROUP.id), activatedBy: "11" });
  expect(sent("pinChatMessage").length).toBe(1);
  // The buy bot's card (message 1) is never edited: the ack is a new message.
  expect(sent("editMessageText").every((c) => c.payload.message_id !== 1)).toBe(true);

  // A second tap says it is already active and changes nothing.
  await tg.bot.handleUpdate(cb(ADMIN, data));
  expect(toasts().pop()).toMatch(/already active for \$ONE/);
  expect(await Token.countDocuments()).toBe(1);

  await tg.bot.handleUpdate(cb(ADMIN, "dv_actca_notanaddressatall_xxxxxxxx"));
  expect(toasts().pop()).toBe("That is not a token address.");
});

test("a renderer that goes down (and comes back) is a message to the operators, not only a log line", async () => {
  vid.statusListener({ ok: false, reason: "renderer unavailable: Playwright requires Node.js 20", fix: "npm --prefix /opt/dexvra/dexvote/video run check" });
  await flush();
  const down = sent("sendMessage").filter((c) => c.payload.chat_id === "-100777");
  expect(down).toHaveLength(1);
  expect(down[0].payload.text).toMatch(/DexVote videos are paused/);
  expect(down[0].payload.text).toMatch(/requires Node\.js 20/);
  expect(down[0].payload.text).toMatch(/run check/);
  vid.statusListener({ ok: true });
  await flush();
  expect(sent("sendMessage").filter((c) => c.payload.chat_id === "-100777").pop().payload.text).toMatch(/rendering again/);
});

test("activation posts the ACTIVATED video, pins it, then swaps in the token's own render", async () => {
  Object.assign(vid, { file: "generic.mp4", renderEnabled: true });
  const t = await activated();
  const anim = sent("sendAnimation").find((c) => /DexVote is now ACTIVATED for/.test(c.payload.caption));
  expect(anim.payload.animation.source.toString()).toBe("generic.mp4");
  expect(anim.payload.reply_markup.inline_keyboard[0][0]).toEqual({ text: "⚡ Dexvote It!", callback_data: `dv_vote_${t._id}` });
  expect(sent("sendPhoto")).toHaveLength(0);
  expect(sent("pinChatMessage")[0].payload.message_id).toBe(t.cardMessageId);
  expect(vid.remembered[0]).toEqual(["generic.mp4", `anim-${t.cardMessageId}`]); // reused by file_id next time

  await new Promise((r) => setTimeout(r, 50));
  await flush();
  expect(vid.rendered).toEqual([t.tokenKey]);
  const swap = sent("editMessageMedia").pop();
  expect(swap.payload).toMatchObject({ chat_id: String(GROUP.id), message_id: t.cardMessageId });
  expect(swap.payload.media).toMatchObject({ type: "animation", parse_mode: "HTML" });
  expect(swap.payload.media.caption).toMatch(/DexVote is now ACTIVATED for/);
  expect(swap.payload.reply_markup.inline_keyboard[0][0].callback_data).toBe(`dv_vote_${t._id}`);

  // A re-activation later posts the token's own video straight away, no second swap.
  calls = [];
  await tg.poster.postActivation(await Token.findById(t._id).lean());
  expect(sent("sendAnimation")[0].payload.animation.source.toString()).toBe("own-ONE.mp4");
  expect(sent("editMessageMedia")).toHaveLength(0);
});

test("the swap is skipped when the pinned post was replaced meanwhile", async () => {
  Object.assign(vid, { file: "generic.mp4", renderEnabled: true });
  let release;
  const gate = new Promise((r) => (release = r));
  const realRender = fakeVideo.render;
  fakeVideo.render = async (token) => {
    await gate;
    return realRender(token);
  };
  try {
    const t = await activated();
    await Token.updateOne({ _id: t._id }, { $set: { cardMessageId: 9999 } });
    release();
    await new Promise((r) => setTimeout(r, 50));
    await flush();
    expect(sent("editMessageMedia")).toHaveLength(0);
  } finally {
    fakeVideo.render = realRender;
  }
});

test("a group that refuses animations gets the banner photo instead", async () => {
  vid.file = "generic.mp4";
  api = (m, p) => {
    if (m === "sendAnimation") throw Object.assign(new Error("400"), { description: "Bad Request: not enough rights to send animations to the chat" });
    return fakeApi(m, p);
  };
  const t = await activated();
  const photo = sent("sendPhoto").find((c) => /DexVote is now ACTIVATED for/.test(c.payload.caption));
  expect(photo).toBeTruthy();
  expect(t.cardMessageId).toBeGreaterThan(0);
});

test("Activation Video OFF (/dvsettings) posts the banner photo", async () => {
  vid.file = "generic.mp4";
  await Config.get();
  await Config.updateOne({ _id: "dexvote" }, { $set: { activationVideoEnabled: false } });
  await activated();
  expect(sent("sendAnimation")).toHaveLength(0);
  expect(sent("sendPhoto").some((c) => /DexVote is now ACTIVATED for/.test(c.payload.caption))).toBe(true);
});

test("Dexvra premium emoji reach every HTML message: caption, ack, DM", async () => {
  await Config.get();
  await Config.updateOne(
    { _id: "dexvote" },
    { $set: { "emojis.vote": { char: "⚡", id: "7001" }, "emojis.success": { char: "✅", id: "7002" }, "emojis.search": { char: "🔎", id: "7003" } } }
  );
  const t = await activated();
  const P = (id, ch) => `<tg-emoji emoji-id="${id}">${ch}</tg-emoji>`;
  const banner = sent("sendPhoto").find((c) => /ACTIVATED for/.test(c.payload.caption));
  expect(banner.payload.caption.startsWith(`${P(7001, "⚡")} <b>DexVote is now ACTIVATED`)).toBe(true);
  const steps = sent("editMessageText").map((c) => c.payload.text);
  expect(steps[0].startsWith(`${P(7003, "🔎")} <b>DexVote</b>: looking up`)).toBe(true);
  expect(steps.pop().startsWith(`${P(7002, "✅")} <b>DexVote</b> activated`)).toBe(true);
  // Group buttons carry the premium emoji as their icon (Bot API 9.4); toasts stay plain.
  expect(banner.payload.reply_markup.inline_keyboard[0][0]).toMatchObject({ text: "Dexvote It!", icon_custom_emoji_id: "7001" });
  calls = [];
  await tg.bot.handleUpdate(cb(MEMBER, `dv_vote_${t._id}`));
  await flush();
  expect(toasts()[0]).toBe("✅ You Dexvoted!");
});

test("first start imports the Dexvra emoji pack once; an operator's later choices are never overwritten", async () => {
  const r = await tg.syncEmojiPack();
  expect(r.name).toBe("dexvra_by_dexvrabot");
  expect(sent("getStickerSet")[0].payload.name).toBe("dexvra_by_dexvrabot");
  const cfg = await Config.get();
  expect(cfg.emojiPack).toBe("dexvra_by_dexvrabot");
  expect(cfg.emojis.vote).toEqual({ char: "⚡", id: "8801" });
  expect(cfg.emojis.gem).toEqual({ char: "💎", id: "8802" });
  await Config.updateOne({ _id: "dexvote" }, { $set: { "emojis.vote": { char: "⚡", id: "1234" } } });
  calls = [];
  expect(await tg.syncEmojiPack()).toBeNull();
  expect(sent("getStickerSet")).toHaveLength(0);
  expect((await Config.get()).emojis.vote.id).toBe("1234");
});

test("a pin that fails says so in the ack", async () => {
  api = (m, p) => {
    if (m === "pinChatMessage") throw Object.assign(new Error("400"), { description: "Bad Request: not enough rights to pin a message" });
    return fakeApi(m, p);
  };
  await activated();
  expect(sent("editMessageText").pop().payload.text).toMatch(/couldn't pin the DexVote banner[\s\S]*not enough rights/);
});

test("/dvsetup alone shows the wizard; Setup New → paste prompt → the admin's CA activates, a member's does not", async () => {
  await tg.bot.handleUpdate(msg(ADMIN, "/dvsetup"));
  const wiz = sent("sendMessage").pop();
  expect(wiz.payload.text).toMatch(/Welcome to DexVote Setup/);
  expect(wiz.payload.reply_markup.inline_keyboard.map((r) => r[0].text)).toEqual(["🗳 Setup New DexVote", "📊 View DexRank", "❌ Cancel"]);
  await tg.bot.handleUpdate(cb(ADMIN, "dv_setup_new"));
  expect(sent("sendMessage").pop().payload.text).toMatch(/Paste your token address below/);
  await tg.bot.handleUpdate(msg(MEMBER, CA));
  expect(await Token.countDocuments()).toBe(0);
  await tg.bot.handleUpdate(msg(ADMIN, CA));
  await flush();
  expect(await Token.countDocuments()).toBe(1);
});

test("Setup New in a group that already runs DexVote lists it with Delete buttons", async () => {
  const t = await activated();
  await tg.bot.handleUpdate(cb(ADMIN, "dv_setup_new"));
  const m = sent("sendMessage").pop();
  expect(m.payload.text).toMatch(/DexVote is active in this group for 1 token:/);
  expect(m.payload.reply_markup.inline_keyboard.map((r) => r[0].callback_data)).toEqual([`dv_delact_${t._id}`, "dv_paste_anyway", "dv_cancel"]);
});

test("an admin pasting a bare CA is asked first; an active one is reported", async () => {
  await tg.bot.handleUpdate(msg(MEMBER, CA));
  expect(sent("sendMessage")).toHaveLength(0);
  await tg.bot.handleUpdate(msg(ADMIN, CA));
  const ask = sent("sendMessage").pop();
  expect(ask.payload.text).toMatch(/❓ <b>DexVote activation<\/b>/);
  const [[yes], [no]] = ask.payload.reply_markup.inline_keyboard;
  expect(no.callback_data).toMatch(/^dv_actcncl_/);
  await tg.bot.handleUpdate(cb(ADMIN, yes.callback_data));
  await flush();
  expect(await Token.countDocuments()).toBe(1);
  await tg.bot.handleUpdate(msg(ADMIN, CA));
  expect(sent("sendMessage").pop().payload.text).toMatch(/\$ONE<\/code> is already active in this group/);
});

test("unknown token: clear error, nothing stored", async () => {
  await tg.bot.handleUpdate(msg(ADMIN, `/dvsetup 0x${"9".repeat(40)}`));
  await tg.bot.handleUpdate(cb(ADMIN, (await confirmButton()).callback_data));
  expect(sent("editMessageText").map((c) => c.payload.text).join()).toMatch(/❌ <b>DexVote<\/b>: No DexScreener pair/);
  expect(await Token.countDocuments()).toBe(0);
});

test("⚡ Dexvote It!: toast, a NEW vote banner in the group, a DM to the voter, the pin re-captioned", async () => {
  const t = await activated();
  calls = [];
  await tg.bot.handleUpdate(cb(MEMBER, `dv_vote_${t._id}`));
  await tg.bot.handleUpdate(cb(MEMBER, `dv_vote_${t._id}`));
  await flush();
  expect(toasts()[0]).toBe("✅ You Dexvoted!");
  expect(toasts()[1]).toMatch(/^⏱ Slow down! Try again in \d+s\.$/);
  expect((await Token.findById(t._id)).totalVotes).toBe(1);

  const banners = sent("sendPhoto").filter((c) => c.payload.chat_id === String(GROUP.id));
  expect(banners).toHaveLength(1);
  expect(banners[0].payload.caption).toMatch(/has received a new Dexvote!/);
  expect(banners[0].payload.caption).toContain("Total Dexvotes:</b></u> 1 💎");
  expect(banners[0].payload.reply_markup.inline_keyboard[0][0].callback_data).toBe(`dv_vote_${t._id}`);

  const toVoter = sent("sendMessage").find((c) => c.payload.chat_id === "22");
  expect(toVoter.payload.text).toMatch(/You Have Successfully Dexvoted/);
  expect(toVoter.payload.reply_markup.inline_keyboard.map((r) => r[0].text)).toEqual(["↗ Return to Group", "⚡ Dexvote Again", "📊 DexRank"]);
  expect(toVoter.payload.reply_markup.inline_keyboard[0][0].url).toBe("https://t.me/onearmy");

  await tg.poster.refreshActivation(t._id);
  const edit = sent("editMessageCaption").pop();
  expect(edit.payload).toMatchObject({ chat_id: String(GROUP.id), message_id: t.cardMessageId });
  expect(edit.payload.caption).toContain("Total Dexvotes:</b></u> 1 💎");
});

test("with the ACTIVATED video on, the vote post uses it, not the drawn banner; DexRank → website, DexVote → channel", async () => {
  vid.file = "generic.mp4";
  const t = await activated();
  calls = [];
  await tg.bot.handleUpdate(cb(MEMBER, `dv_vote_${t._id}`));
  await flush();
  const inGroup = (m) => sent(m).filter((c) => c.payload.chat_id === String(GROUP.id));
  expect(inGroup("sendPhoto")).toHaveLength(0);
  const vote = inGroup("sendAnimation").find((c) => /has received a new Dexvote!/.test(c.payload.caption));
  expect(vote).toBeTruthy();
  // 📊 DexRank opens the DexVote website; ⚡ DexVote opens the DexVote channel.
  const row = vote.payload.reply_markup.inline_keyboard[2];
  expect(row.map((b) => b.url)).toEqual(["https://dexvra.io/dexvote?view=rank", "https://t.me/dexvravote"]);
  expect(row.map((b) => b.text)).toEqual(["📊 DexRank", "⚡ DexVote"]); // no pack ids in this fixture: plain labels
  const dm = sent("sendMessage").find((c) => c.payload.chat_id === "22");
  expect(dm.payload.reply_markup.inline_keyboard[2].map((b) => b.url)).toEqual(["https://dexvra.io/dexvote?view=rank", "https://t.me/dexvravote"]);
  // The channel copy (no buttons) is covered by test/channelVote.test.js, which turns the channel on.
});

test("votes use the vote clip, the activation keeps ACTIVATED; a channel gets the clip by path", async () => {
  vid.file = "generic.mp4";
  vid.vote = "/srv/assets/vote.mp4";
  const t = await activated();
  const act = sent("sendAnimation").find((c) => /DexVote is now ACTIVATED for/.test(c.payload.caption));
  expect(act.payload.animation.source.toString()).toBe("generic.mp4");
  vid.renderEnabled = true; // the token's own vote video starts rendering at the first vote
  calls = [];
  await tg.bot.handleUpdate(cb(MEMBER, `dv_vote_${t._id}`));
  await flush();
  const vote = sent("sendAnimation").find((c) => c.payload.chat_id === String(GROUP.id));
  expect(vote.payload.animation.source.toString()).toBe("/srv/assets/vote.mp4"); // a group: cached media
  expect(vid.voteRendered).toContain(t.tokenKey);
  // Once the token's own vote video is rendered, votes post it.
  vid.ownVote = "/data/videos/vote-ONE.mp4";
  calls = [];
  await tg.bot.handleUpdate(cb({ ...MEMBER, id: 23, username: "fan2" }, `dv_vote_${t._id}`));
  await flush();
  const own = sent("sendAnimation").find((c) => c.payload.chat_id === String(GROUP.id));
  expect(own.payload.animation.source.toString()).toBe("/data/videos/vote-ONE.mp4");
  // A channel: a path the main bot's premium account can upload, never bytes or a file_id.
  const { createPoster } = require("../src/bot/poster");
  const p = createPoster(tg.bot.telegram, { gapMs: 0, channelGapMs: 0, video: fakeVideo, channels: ["@dexvravote"], log: { log() {}, warn() {} } });
  calls = [];
  await p.sendBanner("@dexvravote", t, "vote", "<b>vote</b>", null, {});
  expect(sent("sendAnimation")[0].payload.animation).toEqual({ source: "/data/videos/vote-ONE.mp4" });
  calls = [];
  await p.sendBanner("@dexvravote", t, "activation", "<b>act</b>", null, { activationVideoEnabled: false });
  expect(sent("sendPhoto")[0].payload.photo.source).toMatch(/^\//); // the drawn banner, by path too
});

test("cooldown / paused / gone toasts follow FourVote", async () => {
  const t = await activated();
  calls = [];
  await Token.updateOne({ _id: t._id }, { $set: { paused: true } });
  await tg.bot.handleUpdate(cb(MEMBER, `dv_vote_${t._id}`));
  await Token.updateOne({ _id: t._id }, { $set: { paused: false, active: false } });
  await tg.bot.handleUpdate(cb(MEMBER, `dv_vote_${t._id}`));
  const a = sent("answerCallbackQuery").map((c) => [c.payload.text, !!c.payload.show_alert]);
  expect(a).toEqual([
    ["⏸ DexVote is paused for this token.", true],
    ["❌ This DexVote is no longer active.", true],
  ]);
});

test("a vote from the website posts the group banner too, but no DM", async () => {
  const t = await activated();
  const { castVote } = require("../src/services/voteService");
  calls = [];
  const r = await castVote({ tokenKey: t.tokenKey, voter: { id: "77" }, source: "web" });
  tg.onExternalVote(r, { id: "77" }, "web");
  await flush();
  expect(sent("sendPhoto").filter((c) => /new Dexvote/.test(c.payload.caption))).toHaveLength(1);
  expect(sent("sendMessage").filter((c) => c.payload.chat_id === "77")).toHaveLength(0);
});

test("the chat queue coalesces a burst into the latest state and retries a 429", async () => {
  const q = createChatQueue({ gapMs: 0, log: { warn() {} } });
  const ran = [];
  let release;
  const first = q.enqueue("c", "k", () => new Promise((r) => (release = r)).then(() => ran.push("first")));
  const later = ["a", "b", "c"].map((x) => q.enqueue("c", "k", async () => ran.push(x) && x));
  release();
  await Promise.all([first, ...later]);
  expect(ran).toEqual(["first", "c"]); // a and b were replaced while queued
  let n = 0;
  const err = Object.assign(new Error("429"), { parameters: { retry_after: 0.01 } });
  const ok = await q.enqueue("c", null, async () => {
    if (n++ === 0) throw err;
    return "sent";
  });
  expect(ok).toBe("sent");
});

test("trending: crossing the threshold posts and pins the group alert", async () => {
  const t = await activated();
  await Config.updateOne({ _id: "dexvote" }, { $set: { trendingThreshold: 2 } });
  await Token.updateOne({ _id: t._id }, { $set: { totalVotes: 1 } });
  calls = [];
  await tg.bot.handleUpdate(cb(MEMBER, `dv_vote_${t._id}`));
  await flush();
  const alert = sent("sendPhoto").find((c) => /is TRENDING!/.test(c.payload.caption || ""));
  expect(alert).toBeTruthy();
  expect(alert.payload.caption).toContain("Boosted past <b>2</b> votes by the community");
  expect(sent("pinChatMessage").length).toBeGreaterThan(0);
});

test("the ACTIVATED post goes out ONCE and is pinned; an idle group gets the reminder, never a repost", async () => {
  const t = await activated();
  const acts = () => sent("sendPhoto").concat(sent("sendAnimation")).filter((c) => /DexVote is now ACTIVATED/.test(c.payload.caption));
  expect(acts()).toHaveLength(1);
  expect(sent("pinChatMessage").map((c) => c.payload.message_id)).toContain(t.cardMessageId);
  const old = new Date(Date.now() - 2 * 3600e3);
  await Token.updateOne({ _id: t._id }, { $set: { lastVoteAt: old, lastHeartbeatAt: old, lastReminderAt: old } });
  calls = [];
  expect(await tg.jobs.postIdle("heartbeat")).toBe(0); // gone: no repost of the activation
  expect(await tg.jobs.postIdle("reminder")).toBe(1);
  expect(acts()).toHaveLength(0);
  expect(sent("sendPhoto")[0].payload.caption).toMatch(/is waiting for your dexvote!/);
  expect(await tg.jobs.postIdle("reminder")).toBe(0); // once per idle period
});

test("a group that removed the bot is muted, not retried every minute", async () => {
  const t = await activated();
  await Token.updateOne({ _id: t._id }, { $set: { lastVoteAt: null, lastReminderAt: null } });
  api = (m, p) => {
    if (m === "sendPhoto") throw Object.assign(new Error("403"), { description: "Forbidden: bot was kicked from the supergroup chat" });
    return fakeApi(m, p);
  };
  expect(await tg.jobs.postIdle("reminder")).toBe(0);
  expect(tg.jobs.muted.has(String(GROUP.id))).toBe(true);
});

test("round end: votes reset, the group keeps its DexVote (no /dvsetup), gets the final DexRank", async () => {
  const t = await activated();
  await Token.updateOne({ _id: t._id }, { $set: { totalVotes: 3 } });
  await Config.updateOne({ _id: "dexvote" }, { $set: { periodStartedAt: new Date(Date.now() - 3 * 86400e3), seedLimit: 0 } });
  calls = [];
  await tg.jobs.announceRounds();
  await flush();
  expect(await Token.findById(t._id).lean()).toMatchObject({ active: true, totalVotes: 0 });
  const post = sent("sendMessage").find((c) => c.payload.chat_id === String(GROUP.id));
  expect(post.payload.text).toMatch(/final DexRank[\s\S]*\$ONE/);
  expect(post.payload.text).not.toMatch(/dvsetup/);
  // The same pinned button keeps working in the new round.
  await new Promise((r) => setTimeout(r, 3200)); // the pinned caption refresh is debounced 3s
  expect(sent("editMessageCaption").some((c) => c.payload.message_id === t.cardMessageId)).toBe(true);
  calls = [];
  await tg.bot.handleUpdate(cb(MEMBER, `dv_vote_${t._id}`));
  expect(toasts()[0]).toBe("✅ You Dexvoted!");
});

test("/delact: one token → confirm right away; votes are preserved and restored on re-activation", async () => {
  const t = await activated();
  await Token.updateOne({ _id: t._id }, { $set: { totalVotes: 42 } });
  await tg.bot.handleUpdate(cb(MEMBER, `dv_delcfm_${t._id}`));
  expect((await Token.findById(t._id)).active).toBe(true);
  await tg.bot.handleUpdate(msg(ADMIN, "/delact"));
  const ask = sent("sendMessage").pop();
  expect(ask.payload.text).toMatch(/Confirm: deactivate DexVote for \$ONE\?[\s\S]*<b>42<\/b> accumulated vote/);
  expect(ask.payload.reply_markup.inline_keyboard[0][0].callback_data).toBe(`dv_delcfm_${t._id}`);
  await tg.bot.handleUpdate(cb(ADMIN, `dv_delcfm_${t._id}`));
  expect((await Token.findById(t._id)).active).toBe(false);
  expect(sent("unpinChatMessage").length).toBeGreaterThan(0);
  expect(sent("editMessageText").pop().payload.text).toMatch(/DexVote removed/);
  await activated();
  expect(await Token.findById(t._id).lean()).toMatchObject({ active: true, totalVotes: 42 });
});

test("Buy Votes: admins only, picker in DM, invoice, payment → +N votes landed in the group", async () => {
  const t = await activated();
  calls = [];
  await tg.bot.handleUpdate(cb(MEMBER, `dv_buy_${t._id}`));
  expect(toasts()[0]).toBe("Group admins only.");

  await tg.bot.handleUpdate(cb(ADMIN, `dv_buy_${t._id}`));
  const picker = sent("sendMessage").find((c) => c.payload.chat_id === 11);
  expect(picker.payload.text).toMatch(/Buy Votes for \$ONE/);
  const pkgs = picker.payload.reply_markup.inline_keyboard.map((r) => r[0].text);
  expect(pkgs).toEqual(["⚡ 100 votes — 0.075 BNB", "⚡ 300 votes — 0.225 BNB", "⚡ 500 votes — 0.375 BNB", "⚡ 1000 votes — 0.75 BNB", "✖ Cancel"]);
  expect(sent("sendMessage").some((c) => /please open your private chat/.test(c.payload.text))).toBe(true);

  calls = [];
  await tg.bot.handleUpdate(cb(ADMIN, `dv_buypkg_${t._id}_100`, dm(ADMIN)));
  const inv = await Invoice.findOne().lean();
  expect(inv).toMatchObject({ packageSize: 100, amount: 0.075, status: "pending", buyerId: "11" });
  expect(sent("editMessageText").pop().payload.text).toContain(`<code>${inv.address}</code>`);

  balances.set(inv.address, BigInt(inv.amountBase));
  calls = [];
  await tg.bot.handleUpdate(cb(ADMIN, `dv_buypay_${inv._id}`, dm(ADMIN)));
  for (let i = 0; i < 50 && !(await Invoice.findOne({ status: "credited", sweptAt: { $ne: null } })); i++) await flush();
  await flush();
  expect((await Token.findById(t._id)).totalVotes).toBe(100);
  expect(sent("sendMessage").some((c) => c.payload.chat_id === String(GROUP.id) && /\+100 votes<\/b> just landed/.test(c.payload.text))).toBe(true);
  expect(sent("sendMessage").some((c) => c.payload.chat_id === "11" && /Payment received!/.test(c.payload.text))).toBe(true);
  expect(await Invoice.findById(inv._id).lean()).toMatchObject({ status: "credited", sweepTx: "0xsweep" });
});

test("operators get packages free", async () => {
  const t = await activated();
  const config = require("../src/config");
  config.adminIds.push("11");
  try {
    await tg.bot.handleUpdate(cb(ADMIN, `dv_buypkg_${t._id}_500`, dm(ADMIN)));
    expect((await Token.findById(t._id)).totalVotes).toBe(500);
    expect(await Invoice.findOne({ free: true })).toBeTruthy();
  } finally {
    config.adminIds.pop();
  }
});

test("no auto in @dexvrabot: /dvauto gets no answer, old buttons do nothing; the system switch (from the admin bot) adds system points, never a vote", async () => {
  const { AutoVote, SystemAuto, SystemPoint } = require("../src/models");
  const systemAuto = require("../src/services/systemAuto");
  await Promise.all([AutoVote, SystemAuto, SystemPoint].map((m) => m.deleteMany({})));
  const t = await activated();
  calls = [];
  await tg.bot.handleUpdate(msg(MEMBER, "/dvauto", dm(MEMBER)));
  expect(sent("sendMessage")).toHaveLength(0);
  await tg.bot.handleUpdate(msg(MEMBER, "/start dvauto", dm(MEMBER)));
  expect(JSON.stringify(sent("sendMessage"))).not.toMatch(/[Aa]uto vote|[Ss]ystem auto/);
  // a button from an old panel still in a chat is answered silently and turns nothing on
  await tg.bot.handleUpdate(cb(MEMBER, `dv_autoset_${t._id}`, dm(MEMBER)));
  expect(toasts().pop() || "").toBe("");
  expect(await AutoVote.countDocuments()).toBe(0);
  expect((await systemAuto.state()).enabled).toBe(false);
  // the launcher has no auto button
  calls = [];
  await tg.bot.handleUpdate(msg(MEMBER, "/dexvote", dm(MEMBER)));
  const kb = JSON.stringify(sent("sendMessage").concat(sent("sendPhoto"), sent("sendAnimation")).map((c) => c.payload.reply_markup));
  expect(kb).not.toMatch(/dv_auto/);

  // what @dexvraadminbot does through POST /internal/autovote: ONE switch
  calls = [];
  tg.jobs.listenSystemAuto();
  try {
    expect((await tg.jobs.runSystemAuto()).added).toBe(0); // off: nothing
    await systemAuto.setEnabled(true, { id: "22", username: "member", first_name: "Member" });
    const t0 = Date.now();
    const r = await tg.jobs.runSystemAuto({ now: new Date(t0 + 60000) });
    expect(r).toMatchObject({ added: 1, count: 1, token: { tokenKey: t.tokenKey } });
    expect((await tg.jobs.runSystemAuto({ now: new Date(t0 + 70000) })).added).toBe(0); // once a minute
    expect((await tg.jobs.runSystemAuto({ now: new Date(t0 + 120000) })).count).toBe(2);
    await flush();
    const reports = () => sent("sendMessage").filter((c) => String(c.payload.chat_id) === "-100555");
    expect(reports()).toHaveLength(1); // the switch; not a post a minute
    expect(reports()[0].payload.text).toMatch(/System auto ON<\/b> · by @member/);
    // a system point is not a vote: no count, no log entry, no DM, no trending
    expect(await Token.findById(t._id).lean()).toMatchObject({ totalVotes: 0, periodVotes: 0 });
    expect(await Vote.countDocuments()).toBe(0);
    expect(sent("sendMessage").filter((c) => String(c.payload.chat_id) === "22")).toHaveLength(0);
    // each point IS announced in the token's group, as a system point: its own post, never a vote banner
    const posts = ["sendAnimation", "sendPhoto", "sendMessage"]
      .flatMap((m) => sent(m))
      .filter((c) => String(c.payload.chat_id) === String(GROUP.id))
      .map((c) => c.payload.caption || c.payload.text || "");
    expect(posts.length).toBeGreaterThanOrEqual(1);
    for (const text of posts) {
      expect(text).toMatch(/System point for <a [^>]*>\$ONE<\/a>/);
      expect(text).toMatch(/System:<\/b><\/u> \+[12] this round \(not votes\)/);
      expect(text).toMatch(/Total Dexvotes:<\/b><\/u> 0 /);
      expect(text).toMatch(/They are not votes/);
      expect(text).not.toMatch(/new Dexvote/);
    }
    expect(posts.some((text) => /System:<\/b><\/u> \+2 this round/.test(text))).toBe(true);
    // this harness has no DexVote clip: the post is text, never the drawn "NEW DEXVOTE" banner photo
    expect(sent("sendPhoto").filter((c) => String(c.payload.chat_id) === String(GROUP.id))).toHaveLength(0);

    // /dexrank shows the number beside the votes, labelled, with what it is
    calls = [];
    await tg.bot.handleUpdate(msg(MEMBER, "/dexrank", GROUP));
    const rank = sent("sendMessage").concat(sent("sendPhoto"), sent("sendAnimation")).map((c) => c.payload.text || c.payload.caption || "").join("\n");
    expect(rank).toMatch(/— 0 · system \+2$/m);
    expect(rank).toMatch(/They are not votes/);

    // the hourly summary: votes and system points apart
    calls = [];
    const hour = await tg.jobs.runSystemAuto({ now: new Date(t0 + 61 * 60000) });
    expect(hour.added).toBe(1);
    await flush();
    expect(reports()).toHaveLength(1);
    expect(reports()[0].payload.text).toMatch(/System auto<\/b> · round \d+ · system \+3 this round[\s\S]*\$ONE<\/a> — 0 votes · system \+3\n[\s\S]*They are not votes/);

    calls = [];
    await systemAuto.setEnabled(false, { id: "11", username: "dev" });
    await flush();
    expect(reports().pop().payload.text).toMatch(/System auto OFF<\/b> · by @dev/);
    expect((await tg.jobs.runSystemAuto({ now: new Date(t0 + 200 * 60000) })).added).toBe(0);
  } finally {
    await systemAuto.setEnabled(false);
    tg.jobs.stop();
    await Promise.all([SystemAuto, SystemPoint].map((m) => m.deleteMany({})));
  }
});
