"use strict";
/**
 * @dexvrabot — the DexVote Telegram bot, following FourVote's system.
 *
 * Public:
 *   /start /help
 *   /dexvote                launcher: Top 3, open DexVote, vote for this group's token
 *   /dvsetup [CA] [chain]   group admin: activate DexVote for a token (FourVote's /fvsetup)
 *   /delact                 group admin: deactivate (confirm first)
 *   /dexrank                DexRank — Top 50
 *   /dextrending            most voted in the last 24h
 *   A bare contract address pasted by a group admin → "Activate DexVote?"
 *
 * Banner buttons: ⚡ Dexvote It! · ⚡ Buy Votes · 📊 DexRank · 🔥 DexTrending
 *
 * Operator (ADMIN_IDS), in DM:
 *   /dvstats · /dvban <userId> [reason] · /dvunban <userId>
 *   /dvpause <CA|chain:address> · /dvresume <CA|chain:address>
 *   /dvset <key> <value>  (see SETTABLE) · /dvprice <chain> <size> <amount>
 *   /dvbanner <kind> (as a photo caption) · /dvbanner reset <kind>
 *   /dvnewround · /dvinvoices
 */
const crypto = require("crypto");
const { Telegraf } = require("telegraf");
const config = require("../config");
const { Token, Voter, Vote, Config, Invoice } = require("../models");
const { rankRows, trending24h, standing } = require("../services/leaderboard");
const { castVote, VoteError } = require("../services/voteService");
const { activate, deactivate, activeInGroup, ActivationError } = require("../services/tokenService");
const { rolloverIfExpired, roundEndsAt } = require("../services/rounds");
const { findAddress, addressFamily } = require("../lib/chain");
const { createPoster } = require("./poster");
const { createJobs } = require("./jobs");
const { registerBuyVotes } = require("./buyVotes");
const { saveBase, resetBase, KINDS } = require("./banner");
const render = require("./render");

const PENDING_TTL_MS = 10 * 60 * 1000;
const ANON_ADMIN_ID = 1087968824; // @GroupAnonymousBot

const COMMANDS = [
  { command: "dexvote", description: "Open DexVote" },
  { command: "dexrank", description: "DexRank — Top 50" },
  { command: "dextrending", description: "Most voted in the last 24h" },
  { command: "dvsetup", description: "Activate DexVote for a token (admins)" },
  { command: "delact", description: "Deactivate DexVote in this group (admins)" },
  { command: "help", description: "How DexVote works" },
];

function createBot(token = config.botToken, { log = console, telegramOptions, posterOptions = {}, wallets, pollMs } = {}) {
  if (!token) throw new Error("BOT_TOKEN is not set");
  const bot = new Telegraf(token, telegramOptions ? { telegram: telegramOptions } : undefined);
  const poster = createPoster(bot.telegram, { log, ...posterOptions });
  const jobs = createJobs(bot.telegram, poster, { log });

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

  const isOperator = (ctx) => !!ctx.from && config.adminIds.includes(String(ctx.from.id));
  const isGroup = (ctx) => !!ctx.chat && (ctx.chat.type === "group" || ctx.chat.type === "supergroup");
  const html = (ctx, text, extra = {}) =>
    ctx.reply(text, { parse_mode: "HTML", link_preview_options: { is_disabled: true }, ...extra });

  /** Is ctx.from an admin of `chatId`? (works from a DM too) */
  async function isAdminOf(ctx, chatId) {
    if (!ctx.from) return false;
    if (isOperator(ctx)) return true;
    if (ctx.from.id === ANON_ADMIN_ID && ctx.message && ctx.message.sender_chat && String(ctx.message.sender_chat.id) === String(chatId)) return true;
    const k = `${chatId}:${ctx.from.id}`;
    const hit = adminCache.get(k);
    if (hit && Date.now() - hit.at < 60000) return hit.ok;
    let ok = false;
    try {
      const m = await ctx.telegram.getChatMember(chatId, ctx.from.id);
      ok = m.status === "creator" || m.status === "administrator";
    } catch (_) {
      ok = false;
    }
    adminCache.set(k, { ok, at: Date.now() });
    return ok;
  }
  const isGroupAdmin = (ctx) => isGroup(ctx) && isAdminOf(ctx, ctx.chat.id);

  async function doActivate(ctx, address, chain) {
    const chat = ctx.chat;
    const wait = await html(ctx, "🔎 Looking up the token on DexScreener…");
    try {
      const { token: t } = await activate({
        address,
        chain,
        groupId: String(chat.id),
        groupTitle: chat.title || "",
        groupUsername: chat.username || "",
        activatedBy: String(ctx.from.id),
      });
      await ctx.telegram.deleteMessage(chat.id, wait.message_id).catch(() => {});
      await poster.postActivation(t);
      jobs.triggerBoard();
      log.log(`[bot] activated ${t.tokenKey} in ${chat.id} by ${ctx.from.id}`);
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
      "1. Add me to your group as an <b>admin</b> (I pin the DexVote banner).",
      "2. In the group, send <code>/dvsetup &lt;contract address&gt;</code> — or just paste the CA.",
      "",
      "<b>For voters</b>",
      `Tap <b>⚡ Dexvote It!</b> on the banner. Each user gets to dexvote every ${cfg.cooldownSeconds} seconds.`,
      `DexRank resets every ${cfg.periodDays * 24}h. Every ${render.fmt(cfg.trendingThreshold)} votes puts a token on DexTrending for ${cfg.trendingDurationHours}h.`,
      "",
      "/dexvote · /dexrank · /dextrending",
    ].join("\n");

  const addToGroupUrl = () => `https://t.me/${config.botUsername}?startgroup=dexvote&admin=pin_messages+delete_messages`;

  bot.start(async (ctx) => {
    const cfg = await Config.get();
    if (isGroup(ctx)) return html(ctx, helpText(cfg));
    const kb = [
      [{ text: "➕ Add DexVote to your group", url: addToGroupUrl() }],
      [{ text: "🗳 Open DexVote", web_app: { url: `${config.publicUrl}/?view=rank` } }],
    ];
    return html(ctx, helpText(cfg), { reply_markup: { inline_keyboard: kb } });
  });
  bot.help(async (ctx) => html(ctx, helpText(await Config.get())));

  // ── /dexvote — launcher ───────────────────────────────────────────────
  bot.command(["dexvote", "dv"], async (ctx) => {
    await rolloverIfExpired();
    const cfg = await Config.get();
    const { rows } = await rankRows({ limit: 3 });
    const mine = isGroup(ctx) ? (await activeInGroup(ctx.chat.id))[0] : null;
    const kb = [];
    // web_app buttons only work in private chats; groups get the URL form.
    kb.push([isGroup(ctx) ? { text: "🗳 Open DexVote", url: render.leaderboardUrl("rank") } : { text: "🗳 Open DexVote", web_app: { url: `${config.publicUrl}/?view=rank` } }]);
    if (mine) kb.push([{ text: `⚡ Dexvote $${mine.symbol}`, callback_data: `dv_vote_${mine._id}` }]);
    kb.push([
      { text: "📊 DexRank", url: render.leaderboardUrl("rank") },
      { text: "🔥 DexTrending", url: render.trendingUrl() },
    ]);
    return html(ctx, render.launcherText({ cfg, top: rows, token: mine, endsAt: roundEndsAt(cfg) }), { reply_markup: { inline_keyboard: kb } });
  });

  // ── /dvsetup — activation ─────────────────────────────────────────────
  bot.command(["dvsetup", "dexsetup"], async (ctx) => {
    if (!isGroup(ctx)) {
      return html(ctx, "Add me to your project group as an admin, then send <code>/dvsetup &lt;contract address&gt;</code> there.", {
        reply_markup: { inline_keyboard: [[{ text: "➕ Add to group", url: addToGroupUrl() }]] },
      });
    }
    if (!(await isGroupAdmin(ctx))) return html(ctx, "❌ Only group admins can activate DexVote here.");
    const args = String(ctx.message.text || "").split(/\s+/).slice(1);
    const address = findAddress(args.join(" "));
    const chain = args.find((a) => /^[a-z][a-z0-9-]{1,20}$/.test(a) && !addressFamily(a)) || null;
    if (address) return doActivate(ctx, address, chain);

    const live = await activeInGroup(ctx.chat.id);
    awaitingCa.set(`${ctx.chat.id}:${ctx.from.id}`, Date.now() + PENDING_TTL_MS);
    const listed = live.length ? `\n\nAlready live here: ${live.map((t) => `$${render.esc(t.symbol)}`).join(", ")}` : "";
    return html(ctx, `🗳 Send the token's <b>contract address</b> to activate DexVote in this group.${listed}`, {
      reply_markup: { force_reply: true, selective: true },
    });
  });

  // ── /delact — deactivation ────────────────────────────────────────────
  bot.command(["delact", "dexstop"], async (ctx) => {
    if (!isGroup(ctx)) return html(ctx, "Use /delact inside the group.");
    if (!(await isGroupAdmin(ctx))) return html(ctx, "❌ Only group admins can do that.");
    const live = await activeInGroup(ctx.chat.id);
    if (!live.length) return html(ctx, "DexVote isn't active in this group.");
    const kb = live.map((t) => [{ text: `🛑 Deactivate $${t.symbol}`, callback_data: `dv_delact_${t._id}` }]);
    kb.push([{ text: "✖ Cancel", callback_data: "dv_delno" }]);
    return html(ctx, "Which token should stop DexVote in this group?", { reply_markup: { inline_keyboard: kb } });
  });

  bot.action(/^dv_delact_([a-f0-9]{24})$/, async (ctx) => {
    if (!(await isGroupAdmin(ctx))) return ctx.answerCbQuery("Only group admins can do that.", { show_alert: true });
    const t = await Token.findOne({ _id: ctx.match[1], groupId: String(ctx.chat.id) }).lean();
    if (!t) return ctx.answerCbQuery("Not found.");
    await ctx.answerCbQuery();
    return ctx.editMessageText(`Deactivate DexVote for <b>$${render.esc(t.symbol)}</b>? Votes stop and the banner is unpinned.`, {
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: [[{ text: "✅ Yes, deactivate", callback_data: `dv_delcfm_${t._id}` }, { text: "✖ No", callback_data: "dv_delno" }]] },
    });
  });
  bot.action("dv_delno", async (ctx) => {
    await ctx.answerCbQuery("Cancelled.");
    return ctx.deleteMessage().catch(() => {});
  });
  bot.action(/^dv_delcfm_([a-f0-9]{24})$/, async (ctx) => {
    if (!(await isGroupAdmin(ctx))) return ctx.answerCbQuery("Only group admins can do that.", { show_alert: true });
    const t = await Token.findOne({ _id: ctx.match[1], groupId: String(ctx.chat.id) }).lean();
    if (!t) return ctx.answerCbQuery("Not found.");
    await deactivate(t._id);
    if (t.cardMessageId) await ctx.telegram.unpinChatMessage(t.groupId, { message_id: t.cardMessageId }).catch(() => {});
    await ctx.answerCbQuery("Deactivated.");
    jobs.triggerBoard();
    return ctx.editMessageText(`🛑 DexVote deactivated for $${render.esc(t.symbol)} in this group.`, { parse_mode: "HTML" }).catch(() => {});
  });

  // ── paste a CA (after /dvsetup, or an admin pasting one bare) ─────────
  bot.on("message", async (ctx, next) => {
    const text = ctx.message && (ctx.message.text || "");
    if (!isGroup(ctx) || !text || text.startsWith("/")) return next();
    const address = findAddress(text);
    if (!address) return next();
    const k = `${ctx.chat.id}:${ctx.from.id}`;
    if ((awaitingCa.get(k) || 0) > Date.now()) {
      awaitingCa.delete(k);
      if (!(await isGroupAdmin(ctx))) return next();
      return doActivate(ctx, address, null);
    }
    // A bare CA from an admin: offer, never assume (people paste CAs to share them).
    if (text.trim() !== address) return next();
    if (!(await isGroupAdmin(ctx))) return next();
    const already = await Token.exists({ groupId: String(ctx.chat.id), active: true, tokenAddress: address });
    if (already) return next();
    const id = crypto.randomBytes(4).toString("hex");
    pending.set(id, { chatId: ctx.chat.id, userId: ctx.from.id, address, expiresAt: Date.now() + PENDING_TTL_MS });
    return html(ctx, "Activate DexVote for this token in this group?", {
      reply_to_message_id: ctx.message.message_id,
      reply_markup: { inline_keyboard: [[{ text: "✅ Activate DexVote", callback_data: `dv_actcfm_${id}` }, { text: "✖ No", callback_data: `dv_actno_${id}` }]] },
    });
  });

  bot.action(/^dv_act(cfm|no)_([a-f0-9]{8})$/, async (ctx) => {
    const p = pending.get(ctx.match[2]);
    if (!p || p.expiresAt < Date.now()) {
      await ctx.answerCbQuery("This prompt expired.");
      return ctx.deleteMessage().catch(() => {});
    }
    if (p.userId !== ctx.from.id) return ctx.answerCbQuery("Only the admin who pasted it can answer.", { show_alert: true });
    pending.delete(ctx.match[2]);
    await ctx.answerCbQuery();
    await ctx.deleteMessage().catch(() => {});
    if (ctx.match[1] === "no") return undefined;
    return doActivate(ctx, p.address, p.chain);
  });

  // ── ⚡ Dexvote It! ─────────────────────────────────────────────────────
  bot.action(/^dv_vote_([a-f0-9]{24})$/, async (ctx) => {
    const voter = ctx.from && { ...ctx.from, id: String(ctx.from.id) };
    let r;
    try {
      r = await castVote({ tokenId: ctx.match[1], voter, source: "button" });
    } catch (e) {
      if (e instanceof VoteError) {
        const map = {
          COOLDOWN: [`⏱ Slow down! Try again in ${e.secondsLeft}s.`, false],
          RATE_LIMIT: ["⏱ Too many votes, take a breather.", false],
          BANNED: [`🚫 ${e.message}`, true],
          PAUSED: ["⏸ DexVote is paused for this token.", true],
          NOT_FOUND: ["❌ This DexVote is no longer active.", true],
        };
        const [msg, alert] = map[e.code] || [e.message, false];
        return ctx.answerCbQuery(msg, { show_alert: alert });
      }
      log.error("[bot] vote:", e);
      return ctx.answerCbQuery("Something went wrong, try again.");
    }
    await ctx.answerCbQuery("✅ You Dexvoted!");
    poster.afterVote(r, voter, "button", { dm: true });
    return undefined;
  });

  // ── leaderboards ──────────────────────────────────────────────────────
  bot.command(["dexrank", "rank"], async (ctx) => {
    await rolloverIfExpired();
    const cfg = await Config.get();
    const { rows } = await rankRows({ limit: 50 });
    return html(ctx, render.leaderboardText({ rows, cfg, endsAt: roundEndsAt(cfg) }), {
      reply_markup: { inline_keyboard: [[{ text: "📊 Open DexRank", url: render.leaderboardUrl("rank") }]] },
    });
  });
  bot.command(["dextrending", "trending"], async (ctx) => {
    const rows = await trending24h({ limit: 20 });
    return html(ctx, render.trendingText({ rows }), {
      reply_markup: { inline_keyboard: [[{ text: "🔥 Open DexTrending", url: render.leaderboardUrl("trending") }]] },
    });
  });

  // ── Buy Votes ─────────────────────────────────────────────────────────
  const buyVotes = registerBuyVotes(bot, { poster, isOperator, isAdminOf, log, wallets, pollMs });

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
    } else if (st === "member" || st === "administrator") {
      jobs.muted.delete(String(ctx.chat.id));
    }
    return next();
  });

  // ── operator commands (DM only) ───────────────────────────────────────
  const op = (fn) => async (ctx) => {
    if (!isOperator(ctx) || isGroup(ctx)) return undefined;
    const text = String((ctx.message && (ctx.message.text || ctx.message.caption)) || "");
    return fn(ctx, text.split(/\s+/).slice(1));
  };
  async function findTokens(arg) {
    if (!arg) return [];
    if (arg.includes(":")) return Token.find({ tokenKey: arg }).lean();
    return Token.find({ tokenAddress: arg }).lean().then((r) => (r.length ? r : Token.find({ tokenAddress: arg.toLowerCase() }).lean()));
  }

  bot.command("dvstats", op(async (ctx) => {
    const cfg = await Config.get();
    const since = new Date(Date.now() - 86400000);
    const [tokens, groups, votes24, voters24, voters, paid] = await Promise.all([
      Token.countDocuments({ active: true }),
      Token.distinct("groupId", { active: true }).then((g) => g.length),
      Vote.countDocuments({ createdAt: { $gte: since } }),
      Vote.distinct("userId", { createdAt: { $gte: since } }).then((v) => v.length),
      Voter.countDocuments(),
      Invoice.countDocuments({ status: "credited", free: false }),
    ]);
    return html(ctx, [
      `📈 <b>${render.esc(cfg.brandName)} stats</b>`,
      `Active tokens: ${tokens} in ${groups} group(s)`,
      `Votes 24h: ${render.fmt(votes24)} from ${render.fmt(voters24)} voter(s)`,
      `Voters all-time: ${render.fmt(voters)} · paid packages: ${render.fmt(paid)}`,
      "",
      `Round ${cfg.roundNumber} · ${cfg.periodDays}d · cooldown ${cfg.cooldownSeconds}s · trending every ${cfg.trendingThreshold} for ${cfg.trendingDurationHours}h`,
      `Heartbeat ${cfg.heartbeatMinutes}m · reminder ${cfg.reminderMinutes}m · seed ${cfg.seedLimit} · max ${cfg.maxVotesPerMinute}/min`,
      `Resets: ${render.fmtDateUtc(roundEndsAt(cfg))}`,
    ].join("\n"));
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
    period: ["periodDays", 1, 90],
    maxpm: ["maxVotesPerMinute", 1, 600],
    top: ["topRankThreshold", 1, 100],
    trending: ["trendingThreshold", 0, 1e9],
    trendhours: ["trendingDurationHours", 1, 168],
    heartbeat: ["heartbeatMinutes", 0, 1440],
    reminder: ["reminderMinutes", 0, 10080],
    seed: ["seedLimit", 0, 50],
  };
  bot.command("dvset", op(async (ctx, [key, ...rest]) => {
    const value = rest.join(" ").trim();
    if ((key === "brand" || key === "handle") && value) {
      const field = key === "brand" ? "brandName" : "brandHandle";
      const v = value === "-" ? "" : value.slice(0, 40);
      await Config.updateOne({ _id: "dexvote" }, { $set: { [field]: v } });
      return html(ctx, `✅ ${key} = ${render.esc(v || "(none)")}`);
    }
    const spec = SETTABLE[key];
    const n = Number(value);
    if (!spec || !Number.isFinite(n) || n < spec[1] || n > spec[2]) {
      return html(ctx, `Usage: /dvset &lt;${Object.keys(SETTABLE).join("|")}|brand|handle&gt; &lt;value&gt;`);
    }
    await Config.updateOne({ _id: "dexvote" }, { $set: { [spec[0]]: n } });
    return html(ctx, `✅ ${key} = ${n}`);
  }));

  bot.command("dvprice", op(async (ctx, [chain, size, amount]) => {
    const n = Number(amount);
    if (!chain || ![100, 300, 500, 1000].includes(Number(size)) || !Number.isFinite(n) || n < 0) {
      return html(ctx, "Usage: /dvprice &lt;chain&gt; &lt;100|300|500|1000&gt; &lt;amount in the native coin&gt;  (0 = not for sale)");
    }
    await Config.updateOne({ _id: "dexvote" }, { $set: { [`votePackagePricing.${chain.toLowerCase()}.${Number(size)}`]: n } });
    return html(ctx, `✅ ${render.esc(chain)} ${size} votes = ${n}`);
  }));

  // /dvbanner <kind> sent as the CAPTION of a photo; /dvbanner reset <kind>
  async function bannerCmd(ctx, args) {
    if (args[0] === "reset" && KINDS.includes(args[1])) {
      resetBase(args[1]);
      return html(ctx, `✅ ${args[1]} banner reset to the built-in design.`);
    }
    const kind = args[0];
    const photos = ctx.message && ctx.message.photo;
    if (!KINDS.includes(kind) || !photos) {
      return html(ctx, `Send a photo with the caption <code>/dvbanner &lt;${KINDS.join("|")}&gt;</code>, or <code>/dvbanner reset &lt;kind&gt;</code>.`);
    }
    const best = photos[photos.length - 1];
    const link = await ctx.telegram.getFileLink(best.file_id);
    const res = await fetch(String(link));
    if (!res.ok) return html(ctx, "❌ Could not download that photo.");
    await saveBase(kind, Buffer.from(await res.arrayBuffer()));
    return html(ctx, `✅ ${kind} banner saved. New posts use it (cached banners refresh within 6h).`);
  }
  bot.command("dvbanner", op(bannerCmd));
  bot.on("photo", async (ctx, next) => {
    const cap = String(ctx.message.caption || "");
    if (!/^\/dvbanner\b/.test(cap) || !isOperator(ctx) || isGroup(ctx)) return next();
    return bannerCmd(ctx, cap.split(/\s+/).slice(1)).catch((e) => html(ctx, `❌ ${render.esc(e.message)}`));
  });

  bot.command("dvnewround", op(async (ctx) => {
    const r = await rolloverIfExpired({ force: true, seedDeps: { log } });
    if (!r) return html(ctx, "Nothing rolled (another process just did it?).");
    await jobs.announceRounds();
    return html(ctx, `🏁 Round ${r.number} closed and announced (${r.seeded} token(s) seeded). Round ${r.number + 1} started.`);
  }));

  bot.command("dvinvoices", op(async (ctx) => {
    const list = await Invoice.find({ free: false, status: { $ne: "expired" } }).sort({ createdAt: -1 }).limit(15).lean();
    if (!list.length) return html(ctx, "No invoices yet.");
    const lines = list.map(
      (i) =>
        `${i.status === "credited" ? (i.sweptAt ? "✅" : "⚠️") : "⏳"} $${render.esc(i.symbol)} ${i.packageSize} · ${i.amount} on ${render.esc(i.chain)} · <code>${render.esc(i.address)}</code>` +
        (i.sweepError ? `\n   sweep: ${render.esc(i.sweepError)}` : "")
    );
    return html(ctx, `<b>Recent invoices</b> (⚠️ = paid, not yet swept)\n\n${lines.join("\n")}`);
  }));

  bot.catch((err, ctx) => log.error(`[bot] update ${ctx && ctx.update && ctx.update.update_id}:`, err));

  /** A vote cast on the website / Mini App: same group effects as a button vote. */
  function onExternalVote(r, voter, source) {
    poster.afterVote(r, voter, source, { dm: false });
  }

  async function launch() {
    await bot.telegram.setMyCommands(COMMANDS).catch((e) => log.warn("[bot] setMyCommands:", e.message));
    jobs.start();
    buyVotes.start();
    // Long polling; the promise only settles when the bot stops.
    bot.launch({ allowedUpdates: ["message", "callback_query", "my_chat_member"] }).catch((e) => {
      log.error("[bot] launch failed:", e.message);
      process.exitCode = 1;
    });
    log.log(`[bot] @${config.botUsername} polling`);
  }
  function stop(reason) {
    jobs.stop();
    buyVotes.stop();
    poster.stop();
    clearInterval(gcTimer);
    try {
      bot.stop(reason);
    } catch (_) {}
  }

  return { bot, poster, jobs, buyVotes, launch, stop, onExternalVote, standing };
}

module.exports = { createBot, COMMANDS };
