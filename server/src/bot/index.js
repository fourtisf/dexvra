"use strict";
/**
 * @dexvrabot — the DexVote Telegram bot.
 *
 * Public:
 *   /start                 intro (DM) · "Add to group" · open the leaderboard
 *   /dexvote [CA] [chain]  group admin: start voting for a token in this group
 *   /dexstop               group admin: stop a token's voting in this group
 *   /dexrank  /dextrending leaderboards, anywhere
 *   /help
 * Operator (ADMIN_IDS), in DM:
 *   /dvstats · /dvban <userId> [reason] · /dvunban <userId>
 *   /dvpause <CA|tokenKey> · /dvresume <CA|tokenKey>
 *   /dvset <cooldown|period|milestone|maxpm|top|brand> <value>
 *   /dvnewround  (force-end the current round)
 */
const crypto = require("crypto");
const { Telegraf } = require("telegraf");
const config = require("../config");
const { Token, Voter, Vote, Config } = require("../models");
const { rankRows, trending24h } = require("../services/leaderboard");
const { castVote, VoteError } = require("../services/voteService");
const { activate, deactivate, activeInGroup, ActivationError } = require("../services/tokenService");
const { rolloverIfExpired, roundEndsAt } = require("../services/rounds");
const { findAddress, addressFamily } = require("../lib/chain");
const { createCardManager } = require("./cards");
const { createAnnouncer } = require("./announcer");
const render = require("./render");

const PENDING_TTL_MS = 10 * 60 * 1000;
const ANON_ADMIN_ID = 1087968824; // @GroupAnonymousBot

const COMMANDS = [
  { command: "dexvote", description: "Start voting for a token in this group (admins)" },
  { command: "dexrank", description: "DexVote leaderboard" },
  { command: "dextrending", description: "Most voted in the last 24h" },
  { command: "dexstop", description: "Stop voting in this group (admins)" },
  { command: "help", description: "How DexVote works" },
];

function createBot(token = config.botToken, { log = console, telegramOptions } = {}) {
  if (!token) throw new Error("BOT_TOKEN is not set");
  const bot = new Telegraf(token, telegramOptions ? { telegram: telegramOptions } : undefined);
  const cards = createCardManager(bot.telegram, { log });
  const announcer = createAnnouncer(bot.telegram, cards, { log });

  // ── small state: "waiting for a CA" + "confirm this pasted CA" ─────────
  const awaitingCa = new Map(); // `${chatId}:${userId}` → expiresAt
  const pending = new Map(); // id → { chatId, userId, address, chain, expiresAt }
  const adminCache = new Map(); // `${chatId}:${userId}` → { ok, at }
  function gc() {
    const now = Date.now();
    for (const [k, v] of awaitingCa) if (v < now) awaitingCa.delete(k);
    for (const [k, v] of pending) if (v.expiresAt < now) pending.delete(k);
    for (const [k, v] of adminCache) if (now - v.at > 60000) adminCache.delete(k);
  }
  const gcTimer = setInterval(gc, 60000);
  if (gcTimer.unref) gcTimer.unref();

  const isOperator = (ctx) => ctx.from && config.adminIds.includes(String(ctx.from.id));
  const isGroup = (ctx) => ctx.chat && (ctx.chat.type === "group" || ctx.chat.type === "supergroup");
  const html = (ctx, text, extra = {}) =>
    ctx.reply(text, { parse_mode: "HTML", link_preview_options: { is_disabled: true }, ...extra });

  async function isGroupAdmin(ctx) {
    if (!isGroup(ctx) || !ctx.from) return false;
    if (isOperator(ctx)) return true;
    // An anonymous admin posts as the group itself.
    if (ctx.from.id === ANON_ADMIN_ID && ctx.message && ctx.message.sender_chat && ctx.message.sender_chat.id === ctx.chat.id) return true;
    const k = `${ctx.chat.id}:${ctx.from.id}`;
    const hit = adminCache.get(k);
    if (hit && Date.now() - hit.at < 60000) return hit.ok;
    let ok = false;
    try {
      const m = await ctx.telegram.getChatMember(ctx.chat.id, ctx.from.id);
      ok = m.status === "creator" || m.status === "administrator";
    } catch (_) {
      ok = false;
    }
    adminCache.set(k, { ok, at: Date.now() });
    return ok;
  }

  async function doActivate(ctx, address, chain) {
    const chat = ctx.chat;
    const wait = await html(ctx, "🔎 Looking up the token on DexScreener…");
    try {
      const { token } = await activate({
        address,
        chain,
        groupId: String(chat.id),
        groupTitle: chat.title || "",
        groupUsername: chat.username || "",
        activatedBy: String(ctx.from.id),
      });
      await ctx.telegram.deleteMessage(chat.id, wait.message_id).catch(() => {});
      await cards.postCard(token);
      log.log(`[bot] activated ${token.tokenKey} in ${chat.id} by ${ctx.from.id}`);
    } catch (e) {
      const msg = e instanceof ActivationError ? e.message : "Something went wrong, please try again.";
      if (!(e instanceof ActivationError)) log.error("[bot] activate:", e);
      await ctx.telegram
        .editMessageText(chat.id, wait.message_id, undefined, `❌ ${render.esc(msg)}`, { parse_mode: "HTML" })
        .catch(() => html(ctx, `❌ ${render.esc(msg)}`));
    }
  }

  // ── /start /help ──────────────────────────────────────────────────────
  const helpText = (cfg) =>
    [
      `🗳 <b>${render.esc(cfg.brandName)}</b> — community voting for tokens.`,
      "",
      "<b>For projects</b>",
      "1. Add me to your group as an <b>admin</b> (I pin the live vote card).",
      "2. In the group, send <code>/dexvote &lt;contract address&gt;</code>.",
      "",
      "<b>For voters</b>",
      `Tap <b>🗳 Vote</b> on the pinned card. One vote per token every ${cfg.cooldownSeconds}s.`,
      cfg.periodDays > 0 ? `Rounds last ${cfg.periodDays} day(s); the Top 10 of each round is announced.` : "",
      "",
      "/dexrank · /dextrending",
    ]
      .filter((l) => l !== "")
      .join("\n");

  bot.start(async (ctx) => {
    const cfg = await Config.get();
    if (isGroup(ctx)) return html(ctx, helpText(cfg));
    const kb = [
      [{ text: "➕ Add DexVote to your group", url: `https://t.me/${config.botUsername}?startgroup=dexvote&admin=pin_messages+delete_messages` }],
      [{ text: "🏆 Open leaderboard", web_app: { url: `${config.publicUrl}/?view=rank` } }],
    ];
    return html(ctx, helpText(cfg), { reply_markup: { inline_keyboard: kb } });
  });
  bot.help(async (ctx) => html(ctx, helpText(await Config.get())));

  // ── /dexvote ──────────────────────────────────────────────────────────
  bot.command(["dexvote", "dv"], async (ctx) => {
    if (!isGroup(ctx)) {
      return html(ctx, "Add me to your project group as an admin, then send <code>/dexvote &lt;contract address&gt;</code> there.", {
        reply_markup: { inline_keyboard: [[{ text: "➕ Add to group", url: `https://t.me/${config.botUsername}?startgroup=dexvote` }]] },
      });
    }
    if (!(await isGroupAdmin(ctx))) return html(ctx, "❌ Only group admins can start DexVote here.");
    const args = String(ctx.message.text || "").split(/\s+/).slice(1);
    const address = findAddress(args.join(" "));
    const chain = args.find((a) => /^[a-z][a-z0-9-]{1,20}$/.test(a) && !addressFamily(a)) || null;
    if (address) return doActivate(ctx, address, chain);

    const live = await activeInGroup(ctx.chat.id);
    awaitingCa.set(`${ctx.chat.id}:${ctx.from.id}`, Date.now() + PENDING_TTL_MS);
    const listed = live.length ? `\n\nAlready live here: ${live.map((t) => `$${render.esc(t.symbol)}`).join(", ")}` : "";
    return html(ctx, `🗳 Send the token's <b>contract address</b> to start DexVote in this group.${listed}`, {
      reply_markup: { force_reply: true, selective: true },
    });
  });

  // ── /dexstop ──────────────────────────────────────────────────────────
  bot.command("dexstop", async (ctx) => {
    if (!isGroup(ctx)) return html(ctx, "Use /dexstop inside the group.");
    if (!(await isGroupAdmin(ctx))) return html(ctx, "❌ Only group admins can do that.");
    const live = await activeInGroup(ctx.chat.id);
    if (!live.length) return html(ctx, "No DexVote is running in this group.");
    const kb = live.map((t) => [{ text: `🛑 Stop $${t.symbol}`, callback_data: `stop:${t._id}` }]);
    return html(ctx, "Which token should stop collecting votes here?", { reply_markup: { inline_keyboard: kb } });
  });

  bot.action(/^stop:([a-f0-9]{24})$/, async (ctx) => {
    if (!(await isGroupAdmin(ctx))) return ctx.answerCbQuery("Only group admins can do that.", { show_alert: true });
    const t = await Token.findOne({ _id: ctx.match[1], groupId: String(ctx.chat.id) }).lean();
    if (!t) return ctx.answerCbQuery("Not found.");
    await deactivate(t._id);
    if (t.cardMessageId) {
      await ctx.telegram.unpinChatMessage(t.groupId, { message_id: t.cardMessageId }).catch(() => {});
      await ctx.telegram.editMessageReplyMarkup(t.groupId, t.cardMessageId, undefined, { inline_keyboard: [] }).catch(() => {});
    }
    await ctx.answerCbQuery("Stopped.");
    return ctx.editMessageText(`🛑 DexVote stopped for $${render.esc(t.symbol)} in this group.`, { parse_mode: "HTML" }).catch(() => {});
  });

  // ── paste a CA (after /dexvote, or an admin pasting one bare) ──────────
  bot.on("message", async (ctx, next) => {
    const text = ctx.message && (ctx.message.text || "");
    if (!isGroup(ctx) || !text || text.startsWith("/")) return next();
    const address = findAddress(text);
    if (!address) return next();
    const k = `${ctx.chat.id}:${ctx.from.id}`;
    const awaiting = (awaitingCa.get(k) || 0) > Date.now();
    if (awaiting) {
      awaitingCa.delete(k);
      if (!(await isGroupAdmin(ctx))) return next();
      return doActivate(ctx, address, null);
    }
    // A bare CA from an admin: offer, never assume (people paste CAs to share them).
    if (text.trim() !== address) return next();
    if (!(await isGroupAdmin(ctx))) return next();
    const already = await Token.exists({ groupId: String(ctx.chat.id), active: true, tokenAddress: address });
    if (already) return next();
    const id = crypto.randomBytes(5).toString("hex");
    pending.set(id, { chatId: ctx.chat.id, userId: ctx.from.id, address, expiresAt: Date.now() + PENDING_TTL_MS });
    return html(ctx, "Start DexVote for this token in this group?", {
      reply_to_message_id: ctx.message.message_id,
      reply_markup: { inline_keyboard: [[{ text: "✅ Start DexVote", callback_data: `act:${id}` }, { text: "✖ No", callback_data: `actno:${id}` }]] },
    });
  });

  bot.action(/^act(no)?:([a-f0-9]{10})$/, async (ctx) => {
    const p = pending.get(ctx.match[2]);
    if (!p || p.expiresAt < Date.now()) {
      await ctx.answerCbQuery("This prompt expired.");
      return ctx.deleteMessage().catch(() => {});
    }
    if (p.userId !== ctx.from.id) return ctx.answerCbQuery("Only the admin who pasted it can answer.", { show_alert: true });
    pending.delete(ctx.match[2]);
    await ctx.answerCbQuery();
    await ctx.deleteMessage().catch(() => {});
    if (ctx.match[1]) return undefined;
    return doActivate(ctx, p.address, p.chain);
  });

  // ── the vote button ───────────────────────────────────────────────────
  bot.action(/^v:([a-f0-9]{24})$/, async (ctx) => {
    try {
      const r = await castVote({ tokenId: ctx.match[1], voter: ctx.from && { ...ctx.from, id: String(ctx.from.id) }, source: "button" });
      cards.schedule(r.token._id);
      if (r.milestone) announcer.milestone(r).catch(() => {});
      const st = r.standing;
      return ctx.answerCbQuery(`✅ Voted $${r.token.symbol}! Rank #${st.rank} · ${render.fmt(st.field === "periodVotes" ? st.periodVotes : st.totalVotes)} votes`);
    } catch (e) {
      if (e instanceof VoteError) {
        const map = {
          COOLDOWN: `⏱ Slow down! Vote again in ${e.secondsLeft}s.`,
          RATE_LIMIT: "⏱ Too many votes, take a breather.",
          BANNED: `🚫 ${e.message}`,
          PAUSED: "⏸ Voting is paused for this token.",
          NOT_FOUND: "❌ This vote is no longer active.",
        };
        return ctx.answerCbQuery(map[e.code] || e.message, { show_alert: e.code === "BANNED" });
      }
      log.error("[bot] vote:", e);
      return ctx.answerCbQuery("Something went wrong, try again.");
    }
  });

  // ── leaderboards ──────────────────────────────────────────────────────
  const boardKb = (view) => ({
    inline_keyboard: [[{ text: view === "trending" ? "🔥 Open trending" : "🏆 Open full leaderboard", url: render.leaderboardUrl(view) }]],
  });
  bot.command(["dexrank", "rank"], async (ctx) => {
    await rolloverIfExpired();
    const cfg = await Config.get();
    const { field, rows } = await rankRows({ limit: 20 });
    return html(ctx, render.leaderboardText({ rows, field, cfg, endsAt: roundEndsAt(cfg) }), { reply_markup: boardKb("rank") });
  });
  bot.command(["dextrending", "trending"], async (ctx) => {
    const cfg = await Config.get();
    const rows = await trending24h({ limit: 20 });
    return html(ctx, render.trendingText({ rows, cfg }), { reply_markup: boardKb("trending") });
  });

  // ── group housekeeping ────────────────────────────────────────────────
  bot.on("migrate_to_chat_id", async (ctx, next) => {
    // Group upgraded to a supergroup: same group, new id. Move its tokens.
    const to = String(ctx.message.migrate_to_chat_id);
    await Token.updateMany({ groupId: String(ctx.chat.id) }, { $set: { groupId: to, cardMessageId: 0 } }).catch(() => {});
    log.log(`[bot] group ${ctx.chat.id} migrated to ${to}`);
    return next();
  });
  bot.on("my_chat_member", async (ctx, next) => {
    const st = ctx.myChatMember.new_chat_member.status;
    if (st === "left" || st === "kicked") {
      await Token.updateMany({ groupId: String(ctx.chat.id) }, { $set: { cardMessageId: 0 } }).catch(() => {});
    }
    return next();
  });

  // ── operator commands (DM only) ───────────────────────────────────────
  const op = (fn) => async (ctx) => {
    if (!isOperator(ctx) || isGroup(ctx)) return undefined;
    return fn(ctx, String(ctx.message.text || "").split(/\s+/).slice(1));
  };
  async function findTokens(arg) {
    if (!arg) return [];
    if (arg.includes(":")) return Token.find({ tokenKey: arg }).lean();
    return Token.find({ tokenAddress: arg }).lean().then((r) => (r.length ? r : Token.find({ tokenAddress: arg.toLowerCase() }).lean()));
  }

  bot.command("dvstats", op(async (ctx) => {
    const cfg = await Config.get();
    const since = new Date(Date.now() - 86400000);
    const [tokens, groups, votes24, voters24, voters] = await Promise.all([
      Token.countDocuments({ active: true }),
      Token.distinct("groupId", { active: true }).then((g) => g.length),
      Vote.countDocuments({ createdAt: { $gte: since } }),
      Vote.distinct("userId", { createdAt: { $gte: since } }).then((v) => v.length),
      Voter.countDocuments(),
    ]);
    return html(ctx, [
      `📈 <b>${render.esc(cfg.brandName)} stats</b>`,
      `Active tokens: ${tokens} in ${groups} group(s)`,
      `Votes 24h: ${render.fmt(votes24)} from ${render.fmt(voters24)} voter(s)`,
      `Voters all-time: ${render.fmt(voters)}`,
      "",
      `Round ${cfg.roundNumber} · period ${cfg.periodDays}d · cooldown ${cfg.cooldownSeconds}s · milestone ${cfg.milestoneEvery} · max ${cfg.maxVotesPerMinute}/min · top ${cfg.topRankThreshold}`,
      roundEndsAt(cfg) ? `Ends: ${render.fmtDateUtc(roundEndsAt(cfg))}` : "",
    ].filter(Boolean).join("\n"));
  }));

  bot.command("dvban", op(async (ctx, [userId, ...reason]) => {
    if (!/^\d+$/.test(userId || "")) return html(ctx, "Usage: /dvban &lt;telegram user id&gt; [reason]");
    await Voter.updateOne({ userId }, { $set: { banned: true, bannedReason: reason.join(" ") } }, { upsert: true });
    return html(ctx, `🚫 Banned ${userId}.`);
  }));
  bot.command("dvunban", op(async (ctx, [userId]) => {
    if (!/^\d+$/.test(userId || "")) return html(ctx, "Usage: /dvunban &lt;telegram user id&gt;");
    await Voter.updateOne({ userId }, { $set: { banned: false, bannedReason: "" } });
    return html(ctx, `✅ Unbanned ${userId}.`);
  }));

  const setPaused = (paused) => op(async (ctx, [arg]) => {
    const docs = await findTokens(arg);
    if (!docs.length) return html(ctx, `Usage: /dv${paused ? "pause" : "resume"} &lt;contract address | chain:address&gt; — no token found.`);
    await Token.updateMany({ _id: { $in: docs.map((d) => d._id) } }, { $set: { paused } });
    return html(ctx, `${paused ? "⏸ Paused" : "▶️ Resumed"} $${render.esc(docs[0].symbol)} in ${docs.length} group(s).`);
  });
  bot.command("dvpause", setPaused(true));
  bot.command("dvresume", setPaused(false));

  const SETTABLE = {
    cooldown: ["cooldownSeconds", 5, 86400],
    period: ["periodDays", 0, 90],
    milestone: ["milestoneEvery", 0, 1e9],
    maxpm: ["maxVotesPerMinute", 1, 600],
    top: ["topRankThreshold", 1, 100],
  };
  bot.command("dvset", op(async (ctx, [key, ...rest]) => {
    const value = rest.join(" ").trim();
    if (key === "brand" && value) {
      await Config.updateOne({ _id: "dexvote" }, { $set: { brandName: value.slice(0, 40) } });
      return html(ctx, `✅ brand = ${render.esc(value.slice(0, 40))}`);
    }
    const spec = SETTABLE[key];
    const n = Number(value);
    if (!spec || !Number.isFinite(n) || n < spec[1] || n > spec[2]) {
      return html(ctx, `Usage: /dvset &lt;${Object.keys(SETTABLE).join("|")}|brand&gt; &lt;value&gt;`);
    }
    await Config.updateOne({ _id: "dexvote" }, { $set: { [spec[0]]: n } });
    if (key === "period") cards.refreshAll().catch(() => {});
    return html(ctx, `✅ ${key} = ${n}`);
  }));

  bot.command("dvnewround", op(async (ctx) => {
    const r = await rolloverIfExpired({ force: true });
    if (!r) return html(ctx, "Nothing rolled (another process just did it?).");
    await announcer.announceRounds();
    return html(ctx, `🏁 Round ${r.number} closed and announced. Round ${r.number + 1} started.`);
  }));

  bot.catch((err, ctx) => log.error(`[bot] update ${ctx && ctx.update && ctx.update.update_id}:`, err));

  async function launch() {
    await bot.telegram.setMyCommands(COMMANDS).catch((e) => log.warn("[bot] setMyCommands:", e.message));
    cards.start();
    announcer.start();
    // Long polling; the promise only settles when the bot stops.
    bot.launch({ allowedUpdates: ["message", "callback_query", "my_chat_member"] }).catch((e) => {
      log.error("[bot] launch failed:", e.message);
      process.exitCode = 1;
    });
    log.log(`[bot] @${config.botUsername} polling`);
  }
  function stop(reason) {
    cards.stop();
    announcer.stop();
    clearInterval(gcTimer);
    try {
      bot.stop(reason);
    } catch (_) {}
  }

  return { bot, cards, announcer, launch, stop };
}

module.exports = { createBot, COMMANDS };
