/**
 * System points are ANNOUNCED (operator, 2026-12-18): each one in DexVote's
 * channel and in every group that runs the token.
 *
 * Two halves again. What it DOES: one post per point, in the channel and in the
 * token's groups, right after the minute's point, with the DexVote clip that is
 * already set ("gifnya ga usah pake system point, pake gif yang sudah di set").
 * And what it must NEVER do: say a vote was cast. Its own caption with the
 * system number and the votes apart and the legend in every post; never the
 * token's vote video ("+1 vote", "Dexvoted"), the vote banner photo, the vote
 * caption or anything else a vote does.
 */
process.env.DEXVOTE_CHANNEL = "@dexvravote";
const os = require("os");
const path = require("path");
const fs = require("fs");
const { connectTestDb, closeTestDb } = require("./helpers");

// A round boundary reseeds the board from DexScreener: no network in a test.
jest.mock("../src/lib/dexscreener", () => ({ lookupToken: async () => null, topBoostedTokens: async () => [] }));
// The drawn banner photos ("NEW DEXVOTE"…): a system post must never ask for one.
const mockDrawn = [];
jest.mock("../src/bot/banner", () => ({
  buildBanner: async (token, kind) => {
    mockDrawn.push(kind);
    return null;
  },
  KINDS: ["activation", "vote", "reminder", "trending"],
}));

const config = require("../src/config");
const { Token, Config, Vote, SystemAuto, SystemPoint } = require("../src/models");
const { SEED_GROUP_ID } = require("../src/models/Token");
const { createPoster } = require("../src/bot/poster");
const { createJobs } = require("../src/bot/jobs");
const { createActivationVideo, VOTE } = require("../src/bot/activationVideo");
const systemAuto = require("../src/services/systemAuto");
const render = require("../src/bot/render");

// Three different files, so a test can tell WHICH one a post used: the DexVote
// clip (brand), the token's own vote video (ready!) and the ACTIVATED video.
const tmp = (n) => path.join(os.tmpdir(), `dexvote-sysposts-${process.pid}-${n}.mp4`);
const brand = tmp("brand");
const voteVideo = tmp("vote");
const activated = tmp("activated");
const video = {
  pick: () => activated,
  pickVote: () => voteVideo,
  voteReady: () => voteVideo,
  brandClip: () => brand,
  renderVote: async () => voteVideo,
  media: (p) => ({ source: Buffer.from(p) }),
  remember: () => {},
  renderEnabled: false,
};
/** The file a recorded post carries (channel: a path; group: bytes of the path, see `media`). */
const fileOf = (c) => (c.media && c.media.source ? String(c.media.source) : "");

let calls;
let refuse = null; // chat id whose sends fail as "bot was kicked"
const rec = (method) => async (chat, a, b) => {
  const extra = method === "sendMessage" ? b || {} : b || {};
  if (refuse && String(chat) === refuse) throw Object.assign(new Error("Forbidden: bot was kicked from the supergroup chat"), { description: "Forbidden: bot was kicked from the supergroup chat" });
  calls.push({ method, chat: String(chat), media: method === "sendMessage" ? null : a, caption: method === "sendMessage" ? a : extra.caption, extra });
  return { message_id: calls.length };
};
const telegram = {
  sendAnimation: rec("sendAnimation"),
  sendPhoto: rec("sendPhoto"),
  sendMessage: rec("sendMessage"),
  editMessageCaption: async () => true,
  editMessageText: async () => true,
  pinChatMessage: async () => true,
};
const quiet = { log() {}, warn() {} };
const mk = (opts = {}) => createPoster(telegram, { gapMs: 0, channelGapMs: 0, video, channels: ["@dexvravote"], alertTo: [], log: quiet, ...opts });

let poster;
const posters = [];
beforeAll(async () => {
  [brand, voteVideo, activated].forEach((f) => fs.writeFileSync(f, "mp4"));
  await connectTestDb("sysposts");
  poster = mk();
  posters.push(poster);
});
afterAll(async () => {
  posters.forEach((p) => p.stop());
  [brand, voteVideo, activated].forEach((f) => fs.rmSync(f, { force: true }));
  await closeTestDb();
});
beforeEach(async () => {
  calls = [];
  refuse = null;
  mockDrawn.length = 0;
  await Promise.all([Token, Config, Vote, SystemAuto, SystemPoint].map((m) => m.deleteMany({})));
  systemAuto.events.removeAllListeners();
});
async function settle(p = poster) {
  await new Promise((r) => setTimeout(r, 60));
  for (let i = 0; i < 300; i++) {
    await new Promise((r) => setTimeout(r, 10));
    if (p.groupQ.idle() && p.channelQ.idle()) return;
  }
}
const chats = () => calls.map((c) => c.chat).sort();
const BASE = { tokenKey: "bsc:0xmulti", chain: "bsc", tokenAddress: "0xmulti", symbol: "MULTI", name: "Multi" };

test("a system point is announced in the channel and in EVERY group that runs the token", async () => {
  await Token.create({ ...BASE, groupId: SEED_GROUP_ID, totalVotes: 3, periodVotes: 3 }); // the seed document: no group to post in
  const a = await Token.create({ ...BASE, groupId: "-1002", totalVotes: 2, periodVotes: 2 });
  const b = await Token.create({ ...BASE, groupId: "-1003" });
  await Token.create({ ...BASE, groupId: "-1004", active: false }); // deactivated there
  await Token.create({ ...BASE, groupId: "-1006", paused: true }); // paused there
  await Token.create({ tokenKey: "bsc:0xother", chain: "bsc", tokenAddress: "0xother", symbol: "OTHER", groupId: "-1005" }); // another token's group

  expect(await poster.announceSystemPoint({ tokenKey: BASE.tokenKey, count: 7 })).toBe(3);
  await settle();
  expect(chats()).toEqual(["-1002", "-1003", "@dexvravote"]);

  const channel = calls.find((c) => c.chat === "@dexvravote");
  expect(channel.extra.reply_markup).toBeUndefined(); // channel posts carry no buttons
  expect(channel.extra.parse_mode).toBe("HTML");
  // a group post carries the vote keyboard of ITS OWN token document, so a real person can vote from it
  const kb = (chat) => calls.find((c) => c.chat === chat).extra.reply_markup.inline_keyboard;
  expect(kb("-1002")[0][0].callback_data).toBe(`dv_vote_${a._id}`);
  expect(kb("-1003")[0][0].callback_data).toBe(`dv_vote_${b._id}`);
});

test("it is announced AS A SYSTEM POINT: its own caption, the votes apart, the legend; never the vote wording", async () => {
  const doc = await Token.create({ ...BASE, groupId: "-1002", totalVotes: 5, periodVotes: 5 });
  await Token.create({ tokenKey: "bsc:0xtop", chain: "bsc", tokenAddress: "0xtop", symbol: "TOP", groupId: "-1009", totalVotes: 8, periodVotes: 8 });
  await poster.announceSystemPoint({ tokenKey: BASE.tokenKey, count: 37 });
  await settle();
  expect(calls).toHaveLength(2);

  // "seperti ini": the vote post's LAYOUT, line for line (Total Dexvotes, DexRank, the cooldown line, the Top 3
  // block). Take away the two lines a system post adds and only the HEADLINE differs from a vote post.
  const token = doc.toObject();
  const vote = render.voteCaption({ token, ...(await poster.context(token)) }).split("\n");
  const sys = calls[0].caption.split("\n");
  const added = sys.filter((l) => /<b>System:<\/b>|They are not votes/.test(l));
  expect(added).toHaveLength(2);
  const rest = sys.filter((l) => !added.includes(l));
  while (rest[rest.length - 1] === "") rest.pop();
  expect(rest.slice(1)).toEqual(vote.slice(1));
  expect(vote[0]).toMatch(/has received a new Dexvote!/);
  expect(rest[0]).toMatch(/System point for/);
  expect(calls[0].caption).toMatch(/Each user gets to dexvote every \d+ seconds/);
  // the Top 3 block is votes only: 8 and 5, no system number in it
  expect(calls[0].caption).toMatch(/Top 3 on DexRank<\/b>\n.*\$TOP<\/a>.* — 8\n.*\$MULTI<\/a>.* — 5<\/blockquote>/);

  for (const c of calls) {
    expect(c.caption).toMatch(/<b>System point for <a [^>]*>\$MULTI<\/a><\/b>/);
    expect(c.caption).toMatch(/System:<\/b><\/u> \+37 this round \(not votes\)/);
    expect(c.caption).toMatch(/Total Dexvotes:<\/b><\/u> 5 /); // the real votes, not 5 + 37
    expect(c.caption).not.toMatch(/42/);
    expect(c.caption).toContain(render.SYSTEM_LEGEND);
    expect(c.caption).toMatch(/They are not votes/);
    expect(c.caption).not.toMatch(/new Dexvote|Dexvoted|has received/i);
  }
});

test("the GIF is the DexVote clip that is already set; NEVER the token's vote video, the ACTIVATED video or a drawn vote banner", async () => {
  await Token.create({ ...BASE, groupId: "-1002" });
  await poster.announceSystemPoint({ tokenKey: BASE.tokenKey, count: 1 });
  await settle();
  expect(calls.map((c) => c.method)).toEqual(["sendAnimation", "sendAnimation"]);
  // the token's own vote video is READY (see `video`) and is still not used: it says "+1 vote" and "Dexvoted"
  for (const c of calls) {
    expect(fileOf(c)).toBe(path.resolve(brand));
    expect(fileOf(c)).not.toBe(voteVideo);
    expect(fileOf(c)).not.toBe(activated);
  }
  // the channel gets the file by PATH (the main bot's premium account uploads it, once); the group gets Telegram media
  expect(typeof calls.find((c) => c.chat === "@dexvravote").media.source).toBe("string");
  expect(calls.find((c) => c.chat === "-1002").media.source).toBeInstanceOf(Buffer);
  expect(mockDrawn).toEqual([]); // no "NEW DEXVOTE" photo was drawn for it

  // the real video module: brandClip() is the shipped DexVote clip, whatever the token has rendered
  const real = createActivationVideo({ renderEnabled: false, log: quiet });
  expect(real.brandClip()).toBe(VOTE);
  expect(fs.existsSync(VOTE)).toBe(true);
  expect(createActivationVideo({ renderEnabled: false, voteClip: "/nowhere/none.mp4", log: quiet }).brandClip()).toBeNull();
});

test("video off, no clip, or a group that refuses GIFs: the post is TEXT with the same label, never a vote banner photo", async () => {
  await Token.create({ ...BASE, groupId: "-1002", totalVotes: 2, periodVotes: 2 });
  const labelled = (c) => /System point for/.test(c.caption) && /They are not votes/.test(c.caption);

  // Activation Video OFF in /dvsettings
  await Config.updateOne({ _id: (await Config.get())._id }, { $set: { activationVideoEnabled: false } });
  await poster.announceSystemPoint({ tokenKey: BASE.tokenKey, count: 1 });
  await settle();
  expect(calls.map((c) => c.method)).toEqual(["sendMessage", "sendMessage"]);
  expect(calls.every(labelled)).toBe(true);
  expect(calls.find((c) => c.chat === "-1002").extra.reply_markup.inline_keyboard[0][0].callback_data).toMatch(/^dv_vote_/);
  await Config.updateOne({ _id: (await Config.get())._id }, { $set: { activationVideoEnabled: true } });

  // a server without the clip file
  calls = [];
  const none = mk({ video: { ...video, brandClip: () => null } });
  posters.push(none);
  await none.announceSystemPoint({ tokenKey: BASE.tokenKey, count: 2 });
  await settle(none);
  expect(calls.map((c) => c.method)).toEqual(["sendMessage", "sendMessage"]);

  // a group that does not allow GIFs
  calls = [];
  const send = telegram.sendAnimation;
  telegram.sendAnimation = async (chat, ...a) => {
    if (String(chat) === "-1002") throw Object.assign(new Error("Bad Request: not enough rights to send animations to the chat"), { description: "Bad Request: not enough rights to send animations to the chat" });
    return send(chat, ...a);
  };
  try {
    await poster.announceSystemPoint({ tokenKey: BASE.tokenKey, count: 3 });
    await settle();
  } finally {
    telegram.sendAnimation = send;
  }
  expect(calls.map((c) => `${c.chat}:${c.method}`).sort()).toEqual(["-1002:sendMessage", "@dexvravote:sendAnimation"]);
  expect(calls.every(labelled)).toBe(true);
  expect(mockDrawn).toEqual([]);
});

test("it does nothing else a vote does: no count, no vote log, no DM, no report, no trending, no re-captioned pin", async () => {
  const t = await Token.create({ ...BASE, groupId: "-1002", totalVotes: 999, periodVotes: 999, cardMessageId: 55 });
  const edits = [];
  const p = mk({ alertTo: ["-100900"] });
  posters.push(p);
  telegram.editMessageCaption = async (...a) => edits.push(a) && true;
  try {
    await p.announceSystemPoint({ tokenKey: BASE.tokenKey, count: 2 });
    await settle(p);
    await new Promise((r) => setTimeout(r, 3300)); // past the pin's re-caption debounce: nothing was scheduled
  } finally {
    telegram.editMessageCaption = async () => true;
  }
  expect(await Token.findById(t._id).lean()).toMatchObject({ totalVotes: 999, periodVotes: 999, lastTrendingThreshold: 0 });
  expect(await Vote.countDocuments()).toBe(0);
  expect(edits).toHaveLength(0);
  expect(chats()).toEqual(["-1002", "@dexvravote"]); // nothing to a voter, the reports channel or a trending channel
  expect(calls.some((c) => /TRENDING/.test(c.caption))).toBe(false); // the legend's lower-case "trending" is not a trending post
});

test("a token that runs in NO group is announced in the channel alone", async () => {
  await Token.create({ ...BASE, groupId: SEED_GROUP_ID });
  expect(await poster.announceSystemPoint({ tokenKey: BASE.tokenKey, count: 4 })).toBe(1);
  await settle();
  expect(chats()).toEqual(["@dexvravote"]);
});

test("nothing is posted for nothing: no point, an unknown token, a token that is not active", async () => {
  await Token.create({ ...BASE, groupId: "-1002", active: false });
  expect(await poster.announceSystemPoint(null)).toBe(0);
  expect(await poster.announceSystemPoint({ tokenKey: BASE.tokenKey, count: 0 })).toBe(0);
  expect(await poster.announceSystemPoint({ tokenKey: "bsc:0xnobody", count: 3 })).toBe(0);
  expect(await poster.announceSystemPoint({ tokenKey: BASE.tokenKey, count: 3 })).toBe(0);
  await settle();
  expect(calls).toHaveLength(0);
});

test("DEXVOTE_SYSTEM_POSTS: blank = channel and groups; channel / groups keeps one; 0 turns both off", async () => {
  const of = config.systemPostsOf;
  expect(config.systemPosts).toEqual({ channel: true, groups: true }); // shipped ON
  for (const v of [undefined, "", "  ", "1", "on", "both", "anything"]) expect(of(v)).toEqual({ channel: true, groups: true });
  expect(of("channel")).toEqual({ channel: true, groups: false });
  expect(of("Groups")).toEqual({ channel: false, groups: true });
  for (const v of ["0", "off", "false", "no", "none", " OFF "]) expect(of(v)).toEqual({ channel: false, groups: false });

  await Token.create({ ...BASE, groupId: "-1002" });
  const run = async (systemPosts) => {
    calls = [];
    const p = mk({ systemPosts });
    posters.push(p);
    const n = await p.announceSystemPoint({ tokenKey: BASE.tokenKey, count: 1 });
    await settle(p);
    return [n, chats()];
  };
  expect(await run(of("channel"))).toEqual([1, ["@dexvravote"]]);
  expect(await run(of("groups"))).toEqual([1, ["-1002"]]);
  expect(await run(of("0"))).toEqual([0, []]);
});

test("a group the bot was removed from is told ONCE in the log, not every minute, and the others still get theirs", async () => {
  await Token.create({ ...BASE, groupId: "-1002" });
  await Token.create({ ...BASE, groupId: "-1003" });
  const warns = [];
  const p = mk({ log: { log() {}, warn: (m) => warns.push(m) } });
  posters.push(p);
  refuse = "-1002";
  expect(await p.announceSystemPoint({ tokenKey: BASE.tokenKey, count: 1 })).toBe(3);
  await settle(p);
  expect(chats()).toEqual(["-1003", "@dexvravote"]);
  expect(warns.filter((w) => /system posts stopped for -1002/.test(w))).toHaveLength(1);
  calls = [];
  expect(await p.announceSystemPoint({ tokenKey: BASE.tokenKey, count: 2 })).toBe(2); // -1002 is left alone now
  await settle(p);
  expect(chats()).toEqual(["-1003", "@dexvravote"]);
  expect(warns.filter((w) => /system posts stopped/.test(w))).toHaveLength(1);
});

test("a chat that is busy gets the LATEST number once, not a backlog", async () => {
  await Token.create({ ...BASE, groupId: SEED_GROUP_ID });
  let release;
  const gate = new Promise((r) => (release = r));
  const send = telegram.sendAnimation;
  let first = true;
  telegram.sendAnimation = async (...a) => {
    if (first) {
      first = false;
      await gate; // the channel's first post is slow
    }
    return send(...a);
  };
  try {
    await poster.announceSystemPoint({ tokenKey: BASE.tokenKey, count: 1 });
    await new Promise((r) => setTimeout(r, 80)); // the first one is being sent
    await poster.announceSystemPoint({ tokenKey: BASE.tokenKey, count: 2 });
    await poster.announceSystemPoint({ tokenKey: BASE.tokenKey, count: 3 });
    release();
    await settle();
  } finally {
    telegram.sendAnimation = send;
  }
  expect(calls.map((c) => (c.caption.match(/System:<\/b><\/u> \+(\d+)/) || [])[1])).toEqual(["1", "3"]);
});

test("THE MINUTE JOB announces each point it adds, right away, and nothing while the switch is off", async () => {
  await Token.create({ ...BASE, groupId: "-1002", totalVotes: 4, periodVotes: 4 });
  const jobs = createJobs(telegram, poster, { log: quiet });
  try {
    expect((await jobs.runSystemAuto()).added).toBe(0);
    await settle();
    expect(calls).toHaveLength(0); // off: nothing is announced

    await systemAuto.setEnabled(true, { id: "1", username: "owner" });
    const t0 = Date.now();
    const r1 = await jobs.runSystemAuto({ now: new Date(t0 + 60000) });
    expect(r1).toMatchObject({ added: 1, count: 1 });
    await settle();
    const first = calls.filter((c) => /System point for/.test(c.caption));
    expect(first.map((c) => c.chat).sort()).toEqual(["-1002", "@dexvravote"]);
    expect(first[0].caption).toMatch(/System:<\/b><\/u> \+1 this round/);

    calls = [];
    expect((await jobs.runSystemAuto({ now: new Date(t0 + 70000) })).added).toBe(0); // inside the minute: no point, no post
    await settle();
    expect(calls.filter((c) => /System point for/.test(c.caption))).toHaveLength(0);

    await jobs.runSystemAuto({ now: new Date(t0 + 120000) });
    await settle();
    const second = calls.filter((c) => /System point for/.test(c.caption));
    expect(second.map((c) => c.chat).sort()).toEqual(["-1002", "@dexvravote"]);
    expect(second[0].caption).toMatch(/System:<\/b><\/u> \+2 this round/);
    // the votes did not move
    expect(await Token.findOne({ groupId: "-1002" }).lean()).toMatchObject({ totalVotes: 4, periodVotes: 4 });
    expect(await Vote.countDocuments()).toBe(0);
  } finally {
    await systemAuto.setEnabled(false);
    jobs.stop();
  }
});
