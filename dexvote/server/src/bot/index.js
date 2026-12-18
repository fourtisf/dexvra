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
 *   /dvauto                 auto vote: YOUR vote for one token, cast once every round (private chat)
 *   A bare contract address pasted by a group admin → "Activate DexVote?"
 *
 * Banner buttons: ⚡ Dexvote It! · ⚡ Buy Votes · 📊 DexRank (website) · ⚡ DexVote (@dexvravote)
 *
 * Operator (ADMIN_IDS), in DM:
 *   /dvstats · /dvban <userId> [reason] · /dvunban <userId>
 *   /dvpause <CA|chain:address> · /dvresume <CA|chain:address>
 *   /dvset <key> <value>  (see SETTABLE) · /dvprice <chain> <size> <amount>
 *   /dvbanner <kind> (as a photo caption) · /dvbanner reset <kind>
 *   /dvnewround · /dvinvoices
 */
const crypto = require("crypto");
const { Telegraf, Telegram } = require("telegraf");
const config = require("../config");
const { Token, Voter, Vote, Config, Invoice } = require("../models");
const { rankRows, trending24h, standing } = require("../services/leaderboard");
const { castVote, VoteError } = require("../services/voteService");
const { activate, deactivate, activeInGroup, ActivationError } = require("../services/tokenService");
const { rolloverIfExpired, roundEndsAt } = require("../services/rounds");
const { findAddress, addressFamily } = require("../lib/chain");
const { createPoster } = require("./poster");
const { installPremiumEmoji, importPack, ensurePackIds } = require("./premiumEmoji");
const { installChannelProxy } = require("./channelProxy");
const { createJobs } = require("./jobs");
const { registerBuyVotes } = require("./buyVotes");
const { registerAdminPanel } = require("./adminPanel");
const { saveBase, resetBase, KINDS } = require("./banner");
const render = require("./render");
const webLogin = require("../services/webLogin");
const autoVote = require("../services/autoVote");

const PENDING_TTL_MS = 10 * 60 * 1000;
const ANON_ADMIN_ID = 1087968824; // @GroupAnonymousBot

const COMMANDS = [
  { command: "dexvote", description: "Open DexVote" },
  { command: "dexrank", description: "DexRank — Top 50" },
  { command: "dextrending", description: "Most voted in the last 24h" },
  { command: "dvauto", description: "Auto vote: your vote, every round" },
  { command: "dvsetup", description: "Activate DexVote for a token (admins)" },
  { command: "delact", description: "Deactivate DexVote in this group (admins)" },
  { command: "help", description: "How DexVote works" },
];

function createBot(token = config.botToken, { log = console, telegramOptions, posterOptions = {}, wallets, pollMs, mode = config.botMode } = {}) {
  if (!token) throw new Error("BOT_TOKEN is not set");
  const bot = new Telegraf(token, telegramOptions ? { telegram: telegramOptions } : undefined);
  // Channel posts go through the main bot's premium account (relay mode), so a
  // channel keeps the custom emoji a bot's own post would lose. Installed first:
  // the premium wrapper below runs before it and hands it finished HTML.
  installChannelProxy(Telegram, {
    url:
      mode === "relay" && !/^(0|false|no|off)$/i.test(String(process.env.DEXVOTE_CHANNEL_PROXY || "").trim())
        ? process.env.DEXVOTE_CHANNEL_PROXY_URL || "http://127.0.0.1:8081/dexvote/channel"
        : "",
    secret: config.relaySecret,
    channels: () => [config.announceChannel, config.trendingChannel, config.autoVoteChannel].filter(Boolean),
    log,
  });
  // Dexvra premium emoji in every HTML text/caption this process sends.
  installPremiumEmoji(Telegram, () => Config.get(), {
    log,
    // Telegram allows no custom emoji on a channel's buttons.
    channels: () => [config.announceChannel, config.trendingChannel, config.reportsChannel, config.autoVoteChannel],
  });
  const poster = createPoster(bot.telegram, { log, ...posterOptions });
  const jobs = createJobs(bot.telegram, poster, { log });

  // Operator panel first: its awaited inputs must win over the generic handlers below.
  const panel = registerAdminPanel(bot, { poster, jobs, isOperator: (ctx) => !!ctx.from && config.adminIds.includes(String(ctx.from.id)), log });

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

  /**
   * FourVote's activateForAddress: one ack message edited through the steps
   * ("looking up…" → "found $X… building banner" → "✅ activated"), then the
   * activation banner posted and pinned, and an audit to the reports channel.
   */
  async function doActivate(ctx, address, chain, ackMessageId) {
    const chat = ctx.chat;
    const groupId = String(chat.id);
    const edit = async (text) => {
      if (ackMessageId) {
        const ok = await ctx.telegram
          .editMessageText(groupId, ackMessageId, undefined, text, { parse_mode: "HTML", link_preview_options: { is_disabled: true } })
          .then(() => true)
          .catch(() => false);
        if (ok) return;
      }
      const m = await html(ctx, text).catch(() => null);
      if (m) ackMessageId = m.message_id;
    };
    await edit(`🔎 <b>DexVote</b>: looking up <code>${render.esc(address)}</code>…`);
    let t;
    try {
      ({ token: t } = await activate({
        address,
        chain,
        groupId,
        groupTitle: chat.title || "",
        groupUsername: chat.username || "",
        activatedBy: String(ctx.from.id),
      }));
    } catch (e) {
      const msg = e instanceof ActivationError ? e.message : "could not resolve token.";
      if (!(e instanceof ActivationError)) log.error("[bot] activate:", e);
      return edit(`❌ <b>DexVote</b>: ${render.esc(msg)}`);
    }
    await edit(`🔎 <b>DexVote</b>: found <b>${render.sym(t)}</b> on <code>${render.esc(t.chain)}</code>. Building banner…`);
    let posted;
    try {
      posted = await poster.postActivation(t);
    } catch (e) {
      return edit(`❌ <b>DexVote</b>: could not post banner in this group.\n\n<code>${render.esc(e.description || e.message)}</code>`);
    }
    const cfg = await Config.get();
    await edit(
      `✅ <b>DexVote</b> activated for <b>${render.sym(t)}</b>! Members can tap <b>Dexvote It!</b> every ${cfg.cooldownSeconds}s.` +
        (posted.pinned
          ? ""
          : `\n\n⚠️ I couldn't pin the DexVote banner — make this bot an <b>admin with the "Pin Messages" right</b> so the live scoreboard stays at the top.` +
            (posted.pinError ? `\n<i>(${render.esc(posted.pinError)})</i>` : ""))
    );
    poster.reportActivation(t, ctx.from);
    jobs.triggerBoard();
    log.log(`[bot] activated ${t.tokenKey} in ${groupId} by ${ctx.from.id}`);
    return undefined;
  }

  /** FourVote's runDirectActivation: ask first — [✅ DexVote] [❌ Cancel]. */
  async function askActivation(ctx, address) {
    const cfg = await Config.get();
    const id = crypto.randomBytes(4).toString("hex");
    pending.set(id, { chatId: ctx.chat.id, userId: ctx.from.id, address, expiresAt: Date.now() + PENDING_TTL_MS });
    const askedBy = ctx.from.username ? `@${render.esc(ctx.from.username)}` : `<i>${render.esc(ctx.from.first_name || "Admin")}</i>`;
    return html(ctx, render.activateConfirmText(cfg, address, askedBy), {
      reply_to_message_id: ctx.message && ctx.message.message_id,
      disable_notification: true,
      reply_markup: {
        inline_keyboard: [
          [{ text: "✅ DexVote", callback_data: `dv_actcfm_${id}` }],
          [{ text: "❌ Cancel", callback_data: `dv_actcncl_${id}` }],
        ],
      },
    });
  }

  /** "👇 Paste your token address below" — armed for this admin in this group. */
  async function promptPasteCA(ctx) {
    awaitingCa.set(`${ctx.chat.id}:${ctx.from.id}`, Date.now() + PENDING_TTL_MS);
    return html(ctx, render.pasteCaText(await Config.get()));
  }

  async function sendWizard(ctx) {
    return html(ctx, render.wizardText(await Config.get()), {
      reply_markup: {
        inline_keyboard: [
          [{ text: "🗳 Setup New DexVote", callback_data: "dv_setup_new" }],
          [{ text: "📊 View DexRank", url: render.leaderboardUrl("rank") }],
          [{ text: "❌ Cancel", callback_data: "dv_cancel" }],
        ],
      },
    });
  }

  // ── /start /help ──────────────────────────────────────────────────────
  const helpText = (cfg) =>
    [
      `🗳 <b>${render.esc(cfg.brandName)}</b> — community voting for tokens.`,
      "",
      "<b>For projects</b>",
      "1. Add me to your group as an <b>admin</b> (I pin the DexVote banner).",
      // In relay mode a bare CA in a group is the main bot's (its buy bot asks about it).
      `2. In the group, send <code>/dvsetup &lt;contract address&gt;</code>${mode === "relay" ? "." : " — or just paste the CA."}`,
      "",
      "<b>For voters</b>",
      `Tap <b>⚡ Dexvote It!</b> on the banner. Each user gets to dexvote every ${cfg.cooldownSeconds} seconds.`,
      `DexRank resets every ${cfg.periodDays * 24}h. Every ${render.fmt(cfg.trendingThreshold)} votes puts a token on DexTrending for ${cfg.trendingDurationHours}h.`,
      "",
      "/dexvote · /dexrank · /dextrending",
    ].join("\n");

  const addToGroupUrl = () => `https://t.me/${config.botUsername}?startgroup=dexvote&admin=pin_messages+delete_messages`;

  // ── Website login: dexvra.io/dexvote → t.me/<bot>?start=dvlogin_<code> ──
  // The bot answers with a one-time code the person types on the website. Pressing
  // Start alone signs nobody in: a link somebody else sent is useless without the code.
  const LOGIN_RE = /^dvlogin_([A-Za-z0-9_-]{16,40})$/;
  async function loginCode(ctx, code) {
    if (isGroup(ctx)) return;
    const otp = webLogin.issue(code, {
      id: String(ctx.from.id),
      username: String(ctx.from.username || ""),
      first_name: String(ctx.from.first_name || ""),
      photo_url: "",
    });
    if (!otp) return html(ctx, "⌛ This sign-in link has expired. Go back to dexvra.io/dexvote and press Log in again.");
    return html(
      ctx,
      `🔐 <b>Your DexVote code</b>\n\n<code>${otp}</code>\n\nType it on dexvra.io/dexvote to sign in. It works once, for 10 minutes.\n\n⚠️ Never share this code. If you did not press Log in on the website, ignore this message.`
    );
  }

  bot.start(async (ctx) => {
    const login = String((ctx.message && ctx.message.text) || "").split(/\s+/)[1];
    if (login && LOGIN_RE.test(login)) return loginCode(ctx, login.match(LOGIN_RE)[1]);
    if (login === "dvauto" && !isGroup(ctx)) return autoPanel(ctx);
    const cfg = await Config.get();
    if (isGroup(ctx)) return html(ctx, helpText(cfg));
    const kb = [
      [{ text: "➕ Add DexVote to your group", url: addToGroupUrl() }],
      [{ text: "🗳 Open DexVote", web_app: { url: render.appUrl("rank") } }],
    ];
    return html(ctx, helpText(cfg), { reply_markup: { inline_keyboard: kb } });
  });
  bot.help(async (ctx) => html(ctx, helpText(await Config.get())));

  // ── /dexvote — launcher (FourVote's /fourvote) ───────────────────────
  // web_app buttons only work in private chats; in groups the t.me link opens the Mini App.
  const miniAppBtn = (ctx, text, view) =>
    isGroup(ctx) || process.env.MINIAPP_SHORT_NAME
      ? { text, url: render.leaderboardUrl(view) }
      : { text, web_app: { url: render.appUrl(view) } };

  async function launcher(ctx) {
    if (ctx.callbackQuery) await ctx.answerCbQuery().catch(() => {});
    await rolloverIfExpired();
    const cfg = await Config.get();
    const { rows } = await rankRows({ limit: 3 });
    const kb = [[miniAppBtn(ctx, "🗳 Open DexVote Mini App", "")]];
    if (isGroup(ctx)) {
      const mine = await Token.findOne({ groupId: String(ctx.chat.id), active: true, paused: { $ne: true } }).sort({ activatedAt: -1 }).lean();
      if (mine) kb.push([{ text: `⚡ Dexvote $${String(mine.symbol).slice(0, 20)}!`, callback_data: `dv_vote_${mine._id}` }]);
      // No DexVote running here yet: the way in (admins only; dv_addhere checks).
      else kb.push([{ text: "✅ Activate DexVote here", callback_data: "dv_addhere" }]);
    }
    if (!isGroup(ctx)) kb.push([{ text: "⚡ Auto vote", callback_data: "dv_auto" }]);
    kb.push([
      { text: "📊 Leaderboard", callback_data: "dv_rank" },
      { text: "🔥 Trending", url: render.channelUrl(cfg) }, // the DexVote channel (@dexvravote)
    ]);
    return html(ctx, render.launcherText({ cfg, top: rows }), { reply_markup: { inline_keyboard: kb } });
  }
  bot.command(["dexvote", "dv"], launcher);
  // "⚡ DexVote" on the main Dexvra bot's group /start card (bot/src/handlers/start.js),
  // relayed here like every dv_ callback.
  bot.action("dv_home", launcher);

  // ── /dvsetup — activation (FourVote's /fvsetup) ─────────────────────
  async function handleSetupCommand(ctx) {
    if (ctx.callbackQuery) await ctx.answerCbQuery().catch(() => {});
    if (isGroup(ctx) && !(await isGroupAdmin(ctx))) return html(ctx, "❌ Only group admins can activate DexVote here.");
    const text = String((ctx.message && ctx.message.text) || "");
    const inline = (text.match(/^\/[a-zA-Z0-9_]+(?:@\w+)?\s+(\S.*?)\s*$/s) || [])[1] || "";
    if (inline && isGroup(ctx)) {
      const address = findAddress(inline);
      if (!address) {
        return html(ctx, "❌ <b>DexVote</b>: that doesn't look like a token address.\n\n<i>Supported: EVM (0x…), Solana, Tron, TON, Sui.</i>");
      }
      return askActivation(ctx, address);
    }
    return sendWizard(ctx);
  }
  bot.command(["dvsetup", "dexsetup"], handleSetupCommand);
  bot.action("dv_addhere", handleSetupCommand);

  bot.action("dv_cancel", async (ctx) => {
    await ctx.answerCbQuery("Cancelled").catch(() => {});
    if (ctx.chat) awaitingCa.delete(`${ctx.chat.id}:${ctx.from.id}`);
    return ctx.deleteMessage().catch(() => {});
  });

  bot.action("dv_setup_new", async (ctx) => {
    await ctx.answerCbQuery().catch(() => {});
    if (!isGroup(ctx)) {
      // In DM: pick the group with Telegram's native chat picker.
      return html(ctx, "👇 <b>Select a group to setup DexVote</b>\n\n<i>I must already be a member (and ideally admin) of the group you pick.</i>", {
        reply_markup: {
          keyboard: [[{ text: "➕ Select group", request_chat: { request_id: 1001, chat_is_channel: false, bot_is_member: true } }]],
          resize_keyboard: true,
          one_time_keyboard: true,
        },
      });
    }
    if (!(await isGroupAdmin(ctx))) return ctx.answerCbQuery("Admins only", { show_alert: true }).catch(() => {});
    const actives = await Token.find({ groupId: String(ctx.chat.id), active: true }).sort({ totalVotes: -1 }).lean();
    if (actives.length) {
      const cfg = await Config.get();
      const kb = actives.map((t) => [{ text: `🗑 Delete $${String(t.symbol).slice(0, 20)}`, callback_data: `dv_delact_${t._id}` }]);
      kb.push([{ text: "➕ Paste new CA anyway", callback_data: "dv_paste_anyway" }]);
      kb.push([{ text: "❌ Cancel", callback_data: "dv_cancel" }]);
      return html(ctx, render.setupActiveListText(cfg, actives), { reply_markup: { inline_keyboard: kb } });
    }
    return promptPasteCA(ctx);
  });

  bot.action("dv_paste_anyway", async (ctx) => {
    await ctx.answerCbQuery().catch(() => {});
    if (!(await isGroupAdmin(ctx))) return undefined;
    return promptPasteCA(ctx);
  });

  // DM picker result: tell the chosen group how to continue.
  bot.on("message", async (ctx, next) => {
    const shared = ctx.message && ctx.message.chat_shared;
    if (!shared || shared.request_id !== 1001) return next();
    await html(ctx, "✅ <b>Group selected.</b> Continuing setup in your group…", { reply_markup: { remove_keyboard: true } });
    const userTag = ctx.from.username ? `@${render.esc(ctx.from.username)}` : render.esc(ctx.from.first_name || "Group admin");
    try {
      await ctx.telegram.sendMessage(shared.chat_id, `🗳 <b>DexVote setup</b>\n\n${userTag}, run /dvsetup here to paste your token address and activate.`, { parse_mode: "HTML" });
    } catch (_) {
      await html(ctx, "❌ Couldn't post in that group. Make sure I'm a member with permission to send messages there.");
    }
    return undefined;
  });

  // ── /delact — deactivation (votes are preserved) ──────────────────────
  const delConfirm = (t) => ({
    text:
      `⚠️ <b>Confirm: deactivate DexVote for ${render.sym(t)}?</b>\n\n` +
      `This will stop voting in this group. The <b>${render.fmt(t.totalVotes)}</b> accumulated vote(s) are <i>preserved</i> — re-activating with <code>/dvsetup</code> on the same contract restores them.\n\nCancel to go back.`,
    extra: {
      reply_markup: {
        inline_keyboard: [[{ text: `✅ Yes, deactivate $${String(t.symbol).slice(0, 20)}`, callback_data: `dv_delcfm_${t._id}` }, { text: "❌ Cancel", callback_data: "dv_delcncl" }]],
      },
    },
  });

  bot.command(["delact", "dexstop"], async (ctx) => {
    if (!isGroup(ctx)) return html(ctx, "ℹ️ <code>/delact</code> only works inside a project group.");
    if (!(await isGroupAdmin(ctx))) return html(ctx, "❌ Only group admins can deactivate DexVote.");
    const live = await Token.find({ groupId: String(ctx.chat.id), active: true }).sort({ activatedAt: -1 }).lean();
    if (!live.length) return html(ctx, "ℹ️ No active DexVote in this group. Use <code>/dvsetup</code> to activate one.");
    if (live.length === 1) {
      const c = delConfirm(live[0]);
      return html(ctx, c.text, c.extra);
    }
    const lines = live.map((t, i) => `${i + 1}. <b>${render.sym(t)}</b> — ${render.fmt(t.totalVotes)} vote(s)`).join("\n");
    const kb = live.map((t) => [{ text: `🗑 Delete $${String(t.symbol).slice(0, 20)}`, callback_data: `dv_delact_${t._id}` }]);
    kb.push([{ text: "❌ Cancel", callback_data: "dv_delcncl" }]);
    return html(ctx, `<b>Active DexVotes in this group:</b>\n\n${lines}\n\nPick which one to deactivate. Votes are preserved either way.`, {
      reply_markup: { inline_keyboard: kb },
    });
  });

  bot.action(/^dv_delact_([a-f0-9]{24})$/, async (ctx) => {
    if (!(await isGroupAdmin(ctx))) return ctx.answerCbQuery("Admins only", { show_alert: true });
    await ctx.answerCbQuery().catch(() => {});
    const t = await Token.findOne({ _id: ctx.match[1], groupId: String(ctx.chat.id), active: true }).lean();
    if (!t) return ctx.editMessageText("ℹ️ <i>No active DexVote found to delete.</i>", { parse_mode: "HTML" }).catch(() => {});
    const c = delConfirm(t);
    return ctx.editMessageText(c.text, { parse_mode: "HTML", ...c.extra });
  });
  bot.action("dv_delcncl", async (ctx) => {
    await ctx.answerCbQuery("Cancelled — DexVote stays active.").catch(() => {});
    return ctx.editMessageText("↩️ <i>Cancelled. No changes made.</i>", { parse_mode: "HTML" }).catch(() => {});
  });
  bot.action(/^dv_delcfm_([a-f0-9]{24})$/, async (ctx) => {
    if (!(await isGroupAdmin(ctx))) return ctx.answerCbQuery("Admins only", { show_alert: true });
    await ctx.answerCbQuery().catch(() => {});
    const t = await Token.findOneAndUpdate(
      { _id: ctx.match[1], groupId: String(ctx.chat.id), active: true },
      { $set: { active: false } },
      { new: true }
    ).lean();
    if (!t) return ctx.editMessageText("ℹ️ <i>No active DexVote found to delete.</i>", { parse_mode: "HTML" }).catch(() => {});
    if (t.cardMessageId) await ctx.telegram.unpinChatMessage(t.groupId, { message_id: t.cardMessageId }).catch(() => {});
    jobs.triggerBoard();
    return ctx
      .editMessageText(
        `🗑 <b>DexVote removed.</b>\n\n<b>${render.sym(t)}</b> has been deactivated for this group. <b>${render.fmt(t.totalVotes)}</b> vote(s) preserved — paste the same contract to <code>/dvsetup</code> later and the count is restored. Or paste a new contract address to set up a different token.`,
        { parse_mode: "HTML" }
      )
      .catch(() => {});
  });

  // ── paste a CA: after "Paste your token address", or a bare CA from an admin ──
  bot.on("message", async (ctx, next) => {
    const text = ctx.message && (ctx.message.text || "");
    if (!isGroup(ctx) || !text || text.startsWith("/")) return next();
    const k = `${ctx.chat.id}:${ctx.from.id}`;
    if ((awaitingCa.get(k) || 0) > Date.now()) {
      awaitingCa.delete(k);
      if (!(await isGroupAdmin(ctx))) return next();
      const address = findAddress(text);
      if (!address) return html(ctx, "❌ <b>DexVote</b>: that doesn't look like a token address.\n\n<i>Supported: EVM (0x…), Solana, Tron, TON, Sui.</i>");
      const ack = await html(ctx, "🔎 <b>DexVote</b>: looking up token…", { reply_to_message_id: ctx.message.message_id, disable_notification: true });
      return doActivate(ctx, address, null, ack.message_id);
    }
    // A bare CA (one word) from an admin. In relay mode the main bot owns bare
    // CAs in groups (its buy-bot asks about them), and it never forwards them.
    if (mode === "relay") return next();
    const raw = text.trim();
    if (/\s/.test(raw) || !addressFamily(raw)) return next();
    if (!(await isGroupAdmin(ctx))) return next();
    const existing = await Token.findOne({
      groupId: String(ctx.chat.id),
      active: true,
      tokenAddress: { $in: [raw, raw.toLowerCase()] },
    }).lean();
    if (existing) {
      return html(ctx, `ℹ️ <b>DexVote</b>: <code>${render.sym(existing)}</code> is already active in this group.`, {
        reply_to_message_id: ctx.message.message_id,
        disable_notification: true,
      });
    }
    return askActivation(ctx, raw);
  });

  // ⚡ Activate DexVote on the MAIN bot's pasted-CA card ("Activate the buy bot
  // for this token?", bot/src/group/setup.js). The main bot owns bare CAs in
  // groups, so this button is how a dropped CA reaches DexVote: the address is
  // in the callback data and the press is relayed here. The card is visible to
  // every member, so the ADMIN check happens at the tap. The ack is a NEW
  // message: the card stays, so the buy bot can still be activated from it.
  bot.action(/^dv_actca_(\S{20,55})$/, async (ctx) => {
    const address = ctx.match[1];
    if (!isGroup(ctx)) return ctx.answerCbQuery().catch(() => {});
    if (!addressFamily(address)) return ctx.answerCbQuery("That is not a token address.", { show_alert: true }).catch(() => {});
    if (!(await isGroupAdmin(ctx))) return ctx.answerCbQuery("Only group admins can activate DexVote.", { show_alert: true }).catch(() => {});
    const existing = await Token.findOne({
      groupId: String(ctx.chat.id),
      active: true,
      tokenAddress: { $in: [address, address.toLowerCase()] },
    }).lean();
    if (existing) return ctx.answerCbQuery(`DexVote is already active for ${existing.symbol ? "$" + existing.symbol : "this token"} here.`, { show_alert: true }).catch(() => {});
    await ctx.answerCbQuery("Activating DexVote…").catch(() => {});
    return doActivate(ctx, address, null, null);
  });

  bot.action(/^dv_act(cfm|cncl)_([a-f0-9]{8})$/, async (ctx) => {
    const p = pending.get(ctx.match[2]);
    if (!p || p.expiresAt < Date.now()) {
      await ctx.answerCbQuery().catch(() => {});
      return ctx.editMessageText("⌛ <i>This activation prompt expired. Paste the contract address again to retry.</i>", { parse_mode: "HTML" }).catch(() => {});
    }
    if (ctx.match[1] === "cncl") {
      pending.delete(ctx.match[2]);
      await ctx.answerCbQuery("Activation cancelled.").catch(() => {});
      return ctx.editMessageText("❌ <i>DexVote activation cancelled.</i>", { parse_mode: "HTML" }).catch(() => {});
    }
    if (p.userId !== ctx.from.id) return ctx.answerCbQuery("Only the admin who pasted the address can confirm.", { show_alert: true });
    pending.delete(ctx.match[2]);
    await ctx.answerCbQuery().catch(() => {});
    return doActivate(ctx, p.address, p.chain, ctx.callbackQuery.message && ctx.callbackQuery.message.message_id);
  });

  // ── ⚡ Dexvote It! ─────────────────────────────────────────────────────
  bot.action(/^dv_vote_([a-f0-9]{24})$/, async (ctx) => {
    const voter = ctx.from && { ...ctx.from, id: String(ctx.from.id) };
    let r;
    try {
      r = await castVote({ tokenId: ctx.match[1], voter, source: "button" });
    } catch (e) {
      if (e instanceof VoteError) {
        let cdText = `⏱ Slow down! Try again in ${e.secondsLeft}s.`;
        if (e.code === "COOLDOWN") {
          const t = await Token.findById(ctx.match[1]).lean().catch(() => null);
          cdText = render.cooldownToast(await Config.get(), t || {}, e.secondsLeft);
        }
        const map = {
          COOLDOWN: [cdText, false],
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

  // ── Auto vote (services/autoVote.js): the voter's OWN vote, once per round ──
  // Private chat only: it is a personal setting. Token buttons carry the doc id
  // (dv_autoset_<24 hex>), never the tokenKey, which can pass Telegram's 64 bytes.
  const AUTO_PICKS = 8;
  async function autoPanel(ctx, { edit = false } = {}) {
    if (isGroup(ctx)) {
      const url = config.botUsername ? `https://t.me/${config.botUsername}?start=dvauto` : null;
      return html(ctx, "⚡ <b>Auto vote</b> is set up in a private chat with me.", url ? { reply_markup: { inline_keyboard: [[{ text: "⚡ Set up auto vote", url }]] } } : {});
    }
    await rolloverIfExpired();
    const cfg = await Config.get();
    const userId = String(ctx.from.id);
    const auto = await autoVote.get(userId);
    const token = auto ? await Token.findOne({ tokenKey: auto.tokenKey, active: true }).sort({ totalVotes: -1 }).lean() : null;
    const { rows } = await rankRows({ limit: AUTO_PICKS });
    const kb = [];
    for (let i = 0; i < rows.length; i += 2) {
      kb.push(
        rows.slice(i, i + 2).map((r) => {
          const on = auto && auto.enabled && auto.tokenKey === r.tokenKey;
          return { text: `${on ? "✅" : "⚡"} $${String(r.symbol || "TOKEN").replace(/^\$+/, "").slice(0, 16)}`, callback_data: `dv_autoset_${r.id}` };
        })
      );
    }
    if (auto && auto.enabled) kb.push([{ text: "⏹ Turn auto vote off", callback_data: "dv_autooff" }]);
    kb.push([{ text: "📊 DexRank", callback_data: "dv_rank" }]);
    const text = render.autoVoteText({ cfg, auto, token });
    const extra = { parse_mode: "HTML", link_preview_options: { is_disabled: true }, reply_markup: { inline_keyboard: kb } };
    if (edit && ctx.callbackQuery && ctx.callbackQuery.message) {
      return ctx.editMessageText(text, extra).catch((e) => {
        if (!/not modified/i.test(String(e && e.message))) throw e;
      });
    }
    return ctx.reply(text, extra);
  }
  bot.command("dvauto", (ctx) => autoPanel(ctx));
  bot.action("dv_auto", async (ctx) => {
    await ctx.answerCbQuery().catch(() => {});
    return autoPanel(ctx);
  });
  bot.action(/^dv_autoset_([a-f0-9]{24})$/, async (ctx) => {
    if (isGroup(ctx)) return ctx.answerCbQuery("Set up auto vote in a private chat with me.", { show_alert: true });
    const doc = await Token.findById(ctx.match[1]).lean().catch(() => null);
    if (!doc || !doc.active) return ctx.answerCbQuery("❌ This token is not on DexRank any more.", { show_alert: true });
    const voter = ctx.from && { ...ctx.from, id: String(ctx.from.id) };
    try {
      await autoVote.set(voter, doc.tokenKey);
    } catch (e) {
      if (e instanceof autoVote.AutoVoteError) return ctx.answerCbQuery(`❌ ${e.message}`, { show_alert: true });
      throw e;
    }
    await ctx.answerCbQuery(`✅ Auto vote on for $${String(doc.symbol || "").replace(/^\$+/, "")}`);
    return autoPanel(ctx, { edit: true });
  });
  bot.action("dv_autooff", async (ctx) => {
    await autoVote.clear(String(ctx.from.id));
    await ctx.answerCbQuery("Auto vote is off.");
    return autoPanel(ctx, { edit: true });
  });

  // ── leaderboards (FourVote's /fourrank, /fourtrending) ───────────────
  async function showRank(ctx) {
    if (ctx.callbackQuery) await ctx.answerCbQuery().catch(() => {});
    await rolloverIfExpired();
    const cfg = await Config.get();
    const { rows } = await rankRows({ limit: 50 });
    return html(ctx, render.leaderboardText({ rows, cfg, limit: 50 }), {
      reply_markup: { inline_keyboard: [[miniAppBtn(ctx, "📊 Open DexRank Mini App", "rank")]] },
    });
  }
  async function showTrending(ctx) {
    if (ctx.callbackQuery) await ctx.answerCbQuery().catch(() => {});
    const cfg = await Config.get();
    const rows = await trending24h({ limit: 50 });
    return html(ctx, render.trendingText({ rows, cfg }), {
      reply_markup: { inline_keyboard: [[miniAppBtn(ctx, "🔥 Open DexTrending Mini App", "trending")]] },
    });
  }
  bot.command(["dexrank", "rank"], showRank);
  bot.command(["dextrending", "trending"], showTrending);
  bot.action("dv_rank", showRank);
  bot.action("dv_trending", showTrending);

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

  // ── relay (the main Dexvra bot forwards DexVote's updates) ─────────────
  // Registered LAST: an update that reaches it was handled by nobody above.
  const unhandled = new WeakSet();
  bot.use((ctx) => {
    unhandled.add(ctx.update);
  });

  /** Chats/users DexVote is waiting on: their next plain message belongs here. */
  function awaiting() {
    const now = Date.now();
    const out = [];
    for (const [k, until] of awaitingCa) {
      if (until <= now) continue;
      const [chat, user] = k.split(":");
      out.push({ chat, user, until });
    }
    for (const [user, st] of panel.steps) {
      if (st.expiresAt > now) out.push({ chat: String(st.chatId), user, until: st.expiresAt });
    }
    return out;
  }

  /** One update from the relay. Resolves when DexVote has finished with it. */
  async function handleRelayed(update) {
    if (!bot.botInfo) bot.botInfo = await bot.telegram.getMe();
    await bot.handleUpdate(update);
    return { handled: !unhandled.has(update), awaiting: awaiting() };
  }

  /** A vote cast on the website / Mini App: same group effects as a button vote. */
  function onExternalVote(r, voter, source) {
    poster.afterVote(r, voter, source, { dm: false });
  }

  /**
   * First start: put the Dexvra emoji pack into the slots. Only while no
   * pack was imported yet, so an operator's own choices are never overwritten.
   */
  async function syncEmojiPack() {
    if (!config.emojiPack) return null;
    const cfg = await Config.get();
    if (cfg.emojiPack) {
      // Imported before packIds existed: read the whole pack once more.
      const ids = await ensurePackIds(bot.telegram, Config).catch((e) => {
        log.warn(`[bot] emoji pack ${cfg.emojiPack}: could not read its emoji: ${e.description || e.message}`);
        return null;
      });
      if (ids) log.log(`[bot] emoji pack ${cfg.emojiPack}: ${Object.keys(ids).length} emoji available for text and buttons`);
      return null;
    }
    try {
      const r = await importPack(bot.telegram, config.emojiPack, Config);
      log.log(
        `[bot] emoji pack ${r.name}: ${Object.keys(r.emojis).length} slot(s) premium` +
          (r.missing.length ? `; no match for ${r.missing.join(", ")} (pack has ${r.packChars.join(" ")})` : "")
      );
      return r;
    } catch (e) {
      log.warn(`[bot] emoji pack ${config.emojiPack} not imported: ${e.description || e.message}`);
      return null;
    }
  }

  async function launch() {
    if (mode === "relay") {
      // The main bot owns getUpdates, the webhook and the "/" menu of @dexvrabot.
      bot.botInfo = await bot.telegram.getMe().catch((e) => {
        log.warn("[bot] getMe:", e.message);
        return undefined;
      });
      await syncEmojiPack();
      jobs.start();
      buyVotes.start();
      poster.probeVideo(); // in the background: alerts the operators if videos cannot render
      log.log(`[bot] @${config.botUsername} relay mode: updates arrive from the main Dexvra bot (POST /internal/telegram)`);
      if (!config.relaySecret) log.error("[bot] DEXVOTE_RELAY_SECRET is not set: the main bot's updates will be refused, nothing will answer");
      return;
    }
    await bot.telegram.setMyCommands(COMMANDS).catch((e) => log.warn("[bot] setMyCommands:", e.message));
    await syncEmojiPack();
    jobs.start();
    buyVotes.start();
    poster.probeVideo();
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
    if (mode !== "relay") {
      try {
        bot.stop(reason);
      } catch (_) {}
    }
  }

  return { bot, poster, jobs, buyVotes, panel, launch, stop, onExternalVote, standing, syncEmojiPack, handleRelayed, awaiting, mode };
}

module.exports = { createBot, COMMANDS };
