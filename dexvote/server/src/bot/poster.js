"use strict";
/**
 * Everything the bot posts as a consequence of votes — FourVote's
 * voteHandler + activationPin + globalBroadcast + reportsChannel +
 * trendingTrigger, in one place:
 *
 *   activate → the ACTIVATED video (generic at once, swapped for the
 *              token's own render when it is ready), pinned; the banner
 *              photo when video is off or refused
 *   vote     → a NEW vote banner in the group, mirror to DEXVOTE_CHANNEL,
 *              audit to DEXVOTE_REPORTS_CHANNEL, re-caption the pinned
 *              activation banner, trending post when a threshold is crossed
 *   system   → a SYSTEM POINT post (announceSystemPoint): the DexVote clip and
 *              its own labelled caption; never the token's vote video, the vote
 *              banner or the vote wording
 *
 * Telegram allows ~20 messages a minute in one group. Every send goes
 * through a per-chat queue that spaces messages, honours 429 retry_after,
 * and COALESCES: while a token's vote banner is still waiting, newer votes
 * replace it instead of queueing a second one — so a vote burst produces
 * fewer, up-to-date banners rather than a flood that Telegram would
 * reject anyway.
 */
const fs = require("fs");
const path = require("path");
const config = require("../config");
const { Token, Config } = require("../models");
const { isTelegramGroup } = require("../models/Token");
const { rankRows, standing } = require("../services/leaderboard");
const { buildBanner } = require("./banner");
const { createActivationVideo } = require("./activationVideo");
const render = require("./render");

const CAPTION_DEBOUNCE_MS = 3000;

const errText = (e) => String((e && (e.description || e.message)) || e || "");
const retryAfter = (e) => Number(e && e.parameters && e.parameters.retry_after) || 0;
const isNotModified = (e) => /message is not modified/i.test(errText(e));
const isGone = (e) =>
  /message to edit not found|MESSAGE_ID_INVALID|chat not found|bot was kicked|not enough rights|have no rights|CHAT_WRITE_FORBIDDEN|bot is not a member/i.test(
    errText(e)
  );
const isMediaRefused = (e) =>
  /PHOTO|IMAGE|ANIMATION|VIDEO|DOCUMENT|wrong file|failed to get HTTP URL|file is too big|wrong type|not enough rights to send (animations|videos|media)|CHAT_SEND_(GIFS|MEDIA|VIDEOS)_FORBIDDEN/i.test(
    errText(e)
  );
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Per-chat FIFO with spacing, 429 handling and keyed coalescing. */
function createChatQueue({ gapMs = 3000, log = console } = {}) {
  const chats = new Map();
  function enqueue(chatId, key, fn) {
    const id = String(chatId);
    let q = chats.get(id);
    if (!q) {
      q = { items: [], running: false };
      chats.set(id, q);
    }
    return new Promise((resolve) => {
      const existing = key ? q.items.find((i) => i.key === key) : null;
      if (existing) {
        // A newer state replaces the queued one; both callers get the result.
        existing.fn = fn;
        existing.waiters.push(resolve);
      } else {
        q.items.push({ key, fn, tries: 0, waiters: [resolve] });
      }
      if (!q.running) run(id, q);
    });
  }
  async function run(id, q) {
    q.running = true;
    while (q.items.length) {
      const item = q.items.shift();
      let result = null;
      try {
        result = await item.fn();
      } catch (e) {
        const wait = retryAfter(e);
        if (wait && item.tries < 3) {
          item.tries += 1;
          q.items.unshift(item);
          await sleep(Math.min(wait, 60) * 1000);
          continue;
        }
        log.warn(`[poster] ${id}: ${errText(e)}`);
      }
      item.waiters.forEach((w) => w(result));
      if (q.items.length && gapMs) await sleep(gapMs);
    }
    q.running = false;
    chats.delete(id);
  }
  const idle = () => chats.size === 0;
  return { enqueue, idle };
}

function createPoster(
  telegram,
  {
    log = console,
    gapMs,
    channelGapMs,
    video,
    channels = [config.announceChannel, config.trendingChannel],
    // Where an operator alert goes: the reports channel, else every operator's DM.
    alertTo = config.reportsChannel ? [config.reportsChannel] : config.adminIds,
    // Where a system point is announced: {channel, groups} (DEXVOTE_SYSTEM_POSTS).
    systemPosts = config.systemPosts,
  } = {}
) {
  // null turns the video off entirely (tests); undefined = the real one.
  if (video === undefined) video = createActivationVideo({ log });
  const groupQ = createChatQueue({ gapMs: gapMs == null ? 3000 : gapMs, log });
  const channelQ = createChatQueue({ gapMs: channelGapMs == null ? 3100 : channelGapMs, log });
  const captionTimers = new Map();
  const listeners = { board: () => {}, summary: () => {} };

  async function context(token) {
    const cfg = await Config.get();
    const [st, { rows }] = await Promise.all([standing(token.tokenKey, cfg), rankRows({ limit: 3 })]);
    return { cfg, standing: st, top: rows };
  }

  /**
   * The media of a DexVote post: the ACTIVATED video for the activation (and
   * nothing else), the vote clip for votes, reminders and trending. The drawn
   * banner photo is only the fallback when video is off or Telegram refuses it.
   */
  const VOTE_KINDS = new Set(["vote", "reminder", "trending"]);
  function clipFor(token, kind) {
    if (VOTE_KINDS.has(kind) && typeof video.pickVote === "function") {
      prepareVoteVideo(token);
      noteGeneric(token);
      return video.pickVote(token);
    }
    return video.pick(token);
  }
  /**
   * The token's own vote video (the DexVote intro: its card, "+1 vote",
   * Dexvoted) is rendered once in the background; until it is ready the
   * generic vote clip is posted.
   */
  function prepareVoteVideo(token) {
    if (!video || typeof video.renderVote !== "function" || !video.renderEnabled) return;
    if (video.voteReady && video.voteReady(token)) return;
    video.renderVote(token).catch((e) => log.warn(`[poster] vote video for ${token.tokenKey}: ${errText(e)}`));
  }
  // ── The SYMPTOM is watched, not only its causes (2026-12-18) ─────────────
  // Votes posting the generic clip was found by the operator from a screenshot,
  // twice. Each vote post that could not use the token's OWN video is noted; a
  // token still on the generic clip STUCK_MS after its first such post, while
  // the renderer is up, is told to the operators (once per STUCK_REPEAT_MS). A
  // renderer that is DOWN has its own alert (activationVideo.setDown).
  const genericSince = new Map(); // tokenKey -> {at, token}
  const stuckSaidAt = new Map();
  const STUCK_MS = Number(process.env.DEXVOTE_VIDEO_STUCK_MS) || 30 * 60000;
  const STUCK_REPEAT_MS = 12 * 60 * 60000;
  function noteGeneric(token) {
    if (!video || typeof video.voteReady !== "function") return;
    if (video.voteReady(token)) genericSince.delete(token.tokenKey);
    else if (!genericSince.has(token.tokenKey)) {
      const { tokenKey, symbol, name, logoUrl } = token;
      genericSince.set(tokenKey, { at: Date.now(), token: { tokenKey, symbol, name, logoUrl } });
    }
  }
  function watchStuck(now = Date.now()) {
    if (!video || typeof video.voteReady !== "function" || !video.renderEnabled || video.down) return [];
    const stuck = [];
    for (const [key, g] of genericSince) {
      if (video.voteReady(g.token)) {
        genericSince.delete(key);
        continue;
      }
      if (now - g.at < STUCK_MS || now - (stuckSaidAt.get(key) || 0) < STUCK_REPEAT_MS) continue;
      stuckSaidAt.set(key, now);
      stuck.push(String(g.token.symbol || key).replace(/^\$+/, ""));
    }
    if (stuck.length) {
      const mins = Math.round(STUCK_MS / 60000);
      log.warn(`[video] still on the generic vote clip after ${mins} min: ${stuck.join(", ")}`);
      opsAlert(
        `⚠️ <b>DexVote: ${stuck.length} token(s) still post the generic vote clip</b> after ${mins} min, ` +
          `although the renderer is up: ${stuck.map((x) => `$${render.esc(x)}`).join(", ")}.\n\n` +
          `Their own video did not render. On the server: <code>npm --prefix dexvote/server run video:status</code>`
      );
    }
    return stuck;
  }

  /**
   * Renders the vote video of every active token that has none yet, a few at a
   * time, so a vote finds its own video ready instead of the generic clip
   * (seeded tokens are never activated, so nothing else rendered theirs first).
   */
  async function prerenderVotes({ max = 3 } = {}) {
    watchStuck();
    if (!video || typeof video.renderVote !== "function" || !video.renderEnabled) return 0;
    const free = Math.max(0, max - (typeof video.busy === "function" ? video.busy() : 0));
    if (!free) return 0;
    const cfg = await Config.get();
    if (cfg.activationVideoEnabled === false) return 0;
    const tokens = await Token.find({ active: true }, { tokenKey: 1, symbol: 1, name: 1, chain: 1, logoUrl: 1 })
      .sort({ periodVotes: -1, totalVotes: -1 })
      .limit(200)
      .lean();
    const seen = new Set();
    let started = 0;
    for (const t of tokens) {
      if (started >= free) break;
      if (seen.has(t.tokenKey)) continue;
      seen.add(t.tokenKey);
      if (video.voteReady && video.voteReady(t)) continue;
      started += 1;
      video.renderVote(t).catch((e) => log.warn(`[poster] vote video for ${t.tokenKey}: ${errText(e)}`));
    }
    return started;
  }
  /**
   * A channel post goes out through the main bot's premium account
   * (channelProxy.js), which uploads a local PATH; a Bot API file_id or a
   * buffer means nothing to it.
   */
  const isChannel = (chatId) => channels.some((c) => c && String(c) === String(chatId));

  async function sendBanner(chatId, token, kind, caption, replyMarkup, cfg) {
    const file = video && cfg.activationVideoEnabled !== false ? clipFor(token, kind) : null;
    if (file) {
      try {
        const extra = { caption, parse_mode: "HTML" };
        if (replyMarkup) extra.reply_markup = replyMarkup;
        const media = isChannel(chatId) ? { source: path.resolve(file) } : video.media(file);
        const msg = await telegram.sendAnimation(chatId, media, extra);
        video.remember(file, msg);
        if (msg && typeof msg === "object") msg.videoFile = file;
        return msg;
      } catch (e) {
        if (!isMediaRefused(e)) throw e;
        log.warn(`[poster] animation refused in ${chatId}, sending the banner: ${errText(e)}`);
      }
    }
    return sendPhotoBanner(chatId, token, kind, caption, replyMarkup, cfg);
  }

  /**
   * Send the banner photo with a caption + keyboard; text when no banner can
   * be drawn or Telegram refuses the image. Throws Telegram errors (the
   * queue handles 429).
   */
  async function sendPhotoBanner(chatId, token, kind, caption, replyMarkup, cfg) {
    const extra = { caption, parse_mode: "HTML" };
    if (replyMarkup) extra.reply_markup = replyMarkup;
    const file = await buildBanner(token, kind, { brand: cfg.brandName, layout: cfg.bannerLayout, log });
    if (file) {
      try {
        const photo = isChannel(chatId) ? { source: path.resolve(file) } : { source: fs.readFileSync(file) };
        return await telegram.sendPhoto(chatId, photo, extra);
      } catch (e) {
        if (!isMediaRefused(e)) throw e;
        log.warn(`[poster] photo refused in ${chatId}, sending text: ${errText(e)}`);
      }
    }
    return telegram.sendMessage(chatId, caption, {
      parse_mode: "HTML",
      link_preview_options: { is_disabled: true },
      ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
    });
  }

  /** The activation post: the ACTIVATED video, else the banner photo (else text). */
  function sendActivationMedia(chatId, token, caption, replyMarkup, cfg) {
    return sendBanner(chatId, token, "activation", caption, replyMarkup, cfg);
  }

  /**
   * Swap the pinned activation post's generic video for the token's own
   * render once it exists. Only while that post is still the pinned card.
   */
  function upgradeActivationVideo(token, messageId) {
    if (!video || !video.renderEnabled) return Promise.resolve(false);
    return video.render(token).then((file) => {
      if (!file) return false;
      return groupQ.enqueue(token.groupId, `media:${token._id}`, async () => {
        const fresh = await Token.findById(token._id).lean();
        if (!fresh || !fresh.active || fresh.cardMessageId !== messageId) return false;
        const { cfg, standing: st, top } = await context(fresh);
        if (cfg.activationVideoEnabled === false) return false;
        const caption = render.activationCaption({ token: fresh, standing: st, cfg, top });
        try {
          const edited = await telegram.editMessageMedia(
            fresh.groupId,
            messageId,
            undefined,
            { type: "animation", media: video.media(file), caption, parse_mode: "HTML" },
            { reply_markup: render.voteKeyboard(fresh, cfg) }
          );
          video.remember(file, edited);
          return true;
        } catch (e) {
          if (isGone(e) || isNotModified(e) || isMediaRefused(e) || /can't be edited|there is no media/i.test(errText(e))) {
            log.warn(`[poster] could not swap in the ${fresh.symbol} video in ${fresh.groupId}: ${errText(e)}`);
            return false;
          }
          throw e;
        }
      });
    });
  }

  /** Post the activation banner, pin it quietly, remember it. */
  async function postActivation(token, { pin = true } = {}) {
    const { cfg, standing: st, top } = await context(token);
    const caption = render.activationCaption({ token, standing: st, cfg, top });
    const msg = await sendActivationMedia(token.groupId, token, caption, render.voteKeyboard(token, cfg), cfg);
    if (cfg.activationVideoEnabled !== false) prepareVoteVideo(token); // ready before the first vote
    if (pin) {
      try {
        await telegram.pinChatMessage(token.groupId, msg.message_id, { disable_notification: true });
        msg.pinned = true;
      } catch (e) {
        msg.pinned = false;
        msg.pinError = errText(e);
        log.warn(`[poster] could not pin in ${token.groupId}: ${errText(e)}`);
      }
      if (token.cardMessageId && token.cardMessageId !== msg.message_id) {
        telegram.unpinChatMessage(token.groupId, { message_id: token.cardMessageId }).catch(() => {});
      }
      await Token.updateOne(
        { _id: token._id },
        { $set: { cardMessageId: msg.message_id, cardRefreshedAt: new Date(), lastHeartbeatAt: new Date() } }
      );
      // Posted the generic video: put the token's own one in when it is rendered.
      if (msg.videoFile && video && msg.videoFile !== video.ready(token)) {
        msg.videoUpgrade = upgradeActivationVideo(token, msg.message_id).catch((e) => {
          log.warn(`[poster] video swap for ${token.tokenKey}: ${errText(e)}`);
          return false;
        });
      }
    }
    return msg;
  }

  /** Re-caption the pinned activation banner with the current numbers. */
  async function refreshActivation(tokenId) {
    const token = await Token.findById(tokenId).lean();
    if (!token || !token.active || !token.cardMessageId || !isTelegramGroup(token.groupId)) return;
    const startedAt = new Date();
    const { cfg, standing: st, top } = await context(token);
    const text = render.activationCaption({ token, standing: st, cfg, top });
    const markup = render.voteKeyboard(token, cfg);
    try {
      await telegram.editMessageCaption(token.groupId, token.cardMessageId, undefined, text, {
        parse_mode: "HTML",
        reply_markup: markup,
      });
    } catch (e) {
      if (/no caption|there is no media|message can't be edited/i.test(errText(e))) {
        // The activation went out as text (no banner): edit the text instead.
        await telegram
          .editMessageText(token.groupId, token.cardMessageId, undefined, text, {
            parse_mode: "HTML",
            reply_markup: markup,
            link_preview_options: { is_disabled: true },
          })
          .catch((e2) => {
            if (!isNotModified(e2)) throw e2;
          });
      } else if (isGone(e)) {
        log.warn(`[poster] pinned banner gone in ${token.groupId}: ${errText(e)}`);
        await Token.updateOne({ _id: token._id }, { $set: { cardMessageId: 0 } });
        return;
      } else if (!isNotModified(e)) {
        throw e;
      }
    }
    await Token.updateOne({ _id: token._id }, { $set: { cardRefreshedAt: startedAt } });
  }

  function scheduleActivationRefresh(tokenId) {
    const k = String(tokenId);
    if (captionTimers.has(k)) return;
    const t = setTimeout(() => {
      captionTimers.delete(k);
      refreshActivation(k).catch((e) => log.warn(`[poster] refresh ${k}: ${errText(e)}`));
    }, CAPTION_DEBOUNCE_MS);
    if (t.unref) t.unref();
    captionTimers.set(k, t);
  }

  /** A NEW vote banner in the group (coalesced per token while queued). */
  function postVoteBanner(tokenRef, { mirror = true } = {}) {
    const tokenId = tokenRef._id;
    return groupQ.enqueue(tokenRef.groupId, `vote:${tokenId}`, async () => {
      // Read at SEND time, so a coalesced banner shows the latest total.
      const token = await Token.findById(tokenId).lean();
      if (!token || !token.active || !isTelegramGroup(token.groupId)) return null;
      const { cfg, standing: st, top } = await context(token);
      const caption = render.voteCaption({ token, standing: st, cfg, top });
      // The channel copy is queued FIRST: it used to wait for the group post
      // (and its upload) to finish, which made @dexvravote lag behind the group.
      if (mirror && config.announceChannel) mirrorToChannel(token, caption, cfg);
      return sendBanner(token.groupId, token, "vote", caption, render.voteKeyboard(token, cfg), cfg);
    });
  }

  /**
   * A vote on a token that runs in NO group (a seeded "DexScreener Top Boosted"
   * token, voted from the website or the Mini App). It had no group banner, so
   * it never reached the channel either: those votes were invisible there.
   * The caption is built at send time, so coalesced votes show the latest total.
   */
  function postChannelVote(tokenRef) {
    if (!config.announceChannel) return;
    const tokenId = tokenRef._id;
    const queuedAt = Date.now();
    const secs = (ms) => (ms / 1000).toFixed(1);
    channelQ.enqueue(config.announceChannel, `mirror:${tokenRef.tokenKey}`, async () => {
      const token = await Token.findById(tokenId).lean();
      if (!token || !token.active) return null;
      const { cfg, standing: st, top } = await context(token);
      const caption = render.voteCaption({ token, standing: st, cfg, top });
      const started = Date.now();
      const msg = await sendBanner(config.announceChannel, token, "vote", caption, null, cfg);
      const via = msg && msg.via ? `, via ${msg.via}` : "";
      log.log(
        `[poster] channel vote ${token.symbol}: ${secs(Date.now() - queuedAt)}s after the vote ` +
          `(queue ${secs(started - queuedAt)}s, send ${secs(Date.now() - started)}s${via})`
      );
      return msg;
    });
  }

  /** Global channel mirror (FourVote's @fourvoted): no buttons (the 📊 DexRank button was removed on request). */
  function mirrorToChannel(token, caption, cfg) {
    const queuedAt = Date.now();
    const secs = (ms) => (ms / 1000).toFixed(1);
    channelQ.enqueue(config.announceChannel, `mirror:${token.tokenKey}`, async () => {
      const started = Date.now();
      const msg = await sendBanner(config.announceChannel, token, "vote", caption, null, cfg);
      // How long the channel lagged the vote, and where the time went (queue vs the send itself).
      const via = msg && msg.via ? `, via ${msg.via}` : "";
      log.log(
        `[poster] channel vote ${token.symbol}: ${secs(Date.now() - queuedAt)}s after the vote ` +
          `(queue ${secs(started - queuedAt)}s, send ${secs(Date.now() - started)}s${via})`
      );
      return msg;
    });
  }

  function report(token, voter, source, st) {
    if (!config.reportsChannel) return;
    channelQ.enqueue(config.reportsChannel, null, () =>
      telegram.sendMessage(config.reportsChannel, render.reportVoteText({ token, voter, source, standing: st }), {
        parse_mode: "HTML",
        link_preview_options: { is_disabled: true },
      })
    );
    listeners.summary();
  }

  /** A message for the operators (reports channel, else their DMs). Never throws. */
  function opsAlert(html) {
    for (const chat of alertTo || []) {
      if (!chat) continue;
      channelQ.enqueue(chat, null, () =>
        telegram
          .sendMessage(chat, html, { parse_mode: "HTML", link_preview_options: { is_disabled: true } })
          .catch((e) => log.warn(`[poster] ops alert to ${chat}: ${errText(e)}`))
      );
    }
  }
  if (video && typeof video.setStatusListener === "function") {
    video.setStatusListener((s) =>
      opsAlert(
        s.ok
          ? "✅ <b>DexVote videos are rendering again.</b>\nVotes get the token's own video from now on."
          : "⚠️ <b>DexVote videos are paused.</b>\nVotes post the generic clip instead of the token's own video.\n\n" +
              `Reason: <code>${render.esc(s.reason)}</code>\nFix on the server: <code>${render.esc(s.fix)}</code>`
      )
    );
  }
  /** At boot: tell the operators now if this server cannot render videos. */
  const probeVideo = () =>
    video && typeof video.probe === "function"
      ? video.probe().catch((e) => log.warn(`[poster] video check: ${errText(e)}`))
      : Promise.resolve(null);

  function reportActivation(token, activator) {
    if (!config.reportsChannel) return;
    channelQ.enqueue(config.reportsChannel, null, () =>
      telegram.sendMessage(config.reportsChannel, render.reportActivationText({ token, activator }), {
        parse_mode: "HTML",
        link_preview_options: { is_disabled: true },
      })
    );
    listeners.summary();
  }

  async function dmVoter(token, voter, st, cfg) {
    if (!/^\d+$/.test(String(voter.id))) return; // an email account has no Telegram chat
    let returnUrl = null;
    if (token.groupUsername) returnUrl = `https://t.me/${token.groupUsername}`;
    await telegram
      .sendMessage(voter.id, render.voteSuccessCaption({ token, standing: st, cfg }), {
        parse_mode: "HTML",
        link_preview_options: { is_disabled: true },
        reply_markup: render.voteSuccessKeyboard(token, returnUrl, cfg),
      })
      .catch(() => {}); // the voter never started the bot: nothing to do
  }

  /** "$X is now TRENDING" — channel post + pinned group alert. */
  async function announceTrending(token, by = null) {
    const cfg = await Config.get();
    if (config.trendingChannel) {
      channelQ.enqueue(config.trendingChannel, null, () =>
        sendBanner(config.trendingChannel, token, "trending", render.trendingChannelCaption({ token, cfg, by }), null, cfg)
      );
    }
    if (!isTelegramGroup(token.groupId)) return;
    groupQ.enqueue(token.groupId, null, async () => {
      const msg = await sendBanner(token.groupId, token, "trending", render.trendingGroupCaption({ token, cfg, by }), render.voteKeyboard(token, cfg), cfg);
      await telegram.pinChatMessage(token.groupId, msg.message_id, { disable_notification: true }).catch(() => {});
      return msg;
    });
    log.log(`[poster] ${token.tokenKey} trending at ${token.lastTrendingThreshold} votes`);
  }

  /**
   * Everything that follows a counted vote, from any surface.
   * @param {object} r     castVote() result
   * @param {object} voter {id, username, first_name}
   * @param {string} source button | miniapp | web
   */
  function afterVote(r, voter, source, { dm = false } = {}) {
    const token = r.token;
    announceVote(token).catch((e) => log.warn(`[poster] vote ${token.tokenKey}: ${errText(e)}`));
    report(token, voter, source, r.standing);
    listeners.board();
    if (dm && voter && voter.id) dmVoter(token, voter, r.standing, r.cfg || {}).catch(() => {});
    if (r.trending) announceTrending(r.trending.token).catch((e) => log.warn(`[poster] trending: ${errText(e)}`));
  }

  /**
   * A vote is announced in EVERY group that runs the token, and once in the
   * channel. castVote() counts it on one Token document (one group, or the
   * seed); a token can run in several groups, and the website votes by
   * tokenKey, so the vote's own document was the only group that heard of it
   * (and a seed document meant no group at all).
   */
  async function announceVote(token) {
    const docs = await Token.find({ tokenKey: token.tokenKey, active: true }, { _id: 1, groupId: 1, tokenKey: 1 }).lean();
    const groups = docs.filter((d) => isTelegramGroup(d.groupId));
    if (!groups.some((d) => String(d._id) === String(token._id)) && isTelegramGroup(token.groupId)) groups.push(token);
    if (!groups.length) return postChannelVote(token); // no group: the channel copy alone
    groups.forEach((d, i) => {
      postVoteBanner(d, { mirror: i === 0 }); // each group's banner; the first one also queues the channel copy
      scheduleActivationRefresh(d._id);
    });
  }

  // ── System points, announced (operator, 2026-12-18) ──────────────────────
  // "setiap vote auto system diumumkan ke channel vote realtime, dan ke grup
  // yang memasang tokennya", then "gifnya ga usah pake system point, pake gif
  // yang sudah di set aja". A system point is announced as what it IS:
  //   - media: the DexVote clip that is already set (video.brandClip: diamond →
  //     the DexVote logo). It names no token and says nothing about a vote.
  //     NEVER the token's own vote video: that one says "+1 vote" and "Dexvoted",
  //     which is false for a point nobody cast. Never the vote banner photo
  //     ("NEW DEXVOTE") either: with video off or refused the post is text;
  //   - render.systemPointCaption: the vote post's LAYOUT ("seperti ini":
  //     Total Dexvotes, DexRank, the cooldown line, the Top 3 block) under its
  //     own headline, with the system number on its own line and the legend
  //     ("They are not votes…") in every post. Not the vote caption itself, and
  //     no operator's vote template;
  //   - nothing else a vote does: no count, no DM, no reports entry, no
  //     re-captioned pin, no trending.
  // Channel: DexVote's channel, no buttons (channel rule). Groups: every group
  // where the token is active and not paused, with the vote keyboard so a real
  // person can vote from the post. Coalesced per token while a chat's queue is
  // busy, so a slow chat gets the latest number once, not a backlog.
  const systemMuted = new Set(); // groups that cannot be posted in (until restart)
  function sendSystemPost(chatId, token, count, replyMarkup) {
    return async () => {
      const { cfg, standing: st, top } = await context(token);
      const caption = render.systemPointCaption({ token, standing: st, cfg, count, top });
      const kb = replyMarkup ? replyMarkup(cfg) : null;
      const file = video && cfg.activationVideoEnabled !== false && typeof video.brandClip === "function" ? video.brandClip() : null;
      if (file) {
        try {
          const extra = { caption, parse_mode: "HTML" };
          if (kb) extra.reply_markup = kb;
          // The channel gets the file by PATH (the main bot's premium account uploads it, once).
          const media = isChannel(chatId) ? { source: path.resolve(file) } : video.media(file);
          const msg = await telegram.sendAnimation(chatId, media, extra);
          video.remember(file, msg);
          return msg;
        } catch (e) {
          if (!isMediaRefused(e)) throw e;
          log.warn(`[poster] animation refused in ${chatId}, sending the system point as text: ${errText(e)}`);
        }
      }
      return telegram.sendMessage(chatId, caption, {
        parse_mode: "HTML",
        link_preview_options: { is_disabled: true },
        ...(kb ? { reply_markup: kb } : {}),
      });
    };
  }
  /**
   * @param {{tokenKey:string, count:number}} point  what systemAuto.tick() added
   * @returns {Promise<number>} posts queued (channel + groups)
   */
  async function announceSystemPoint(point) {
    const where = systemPosts || {};
    const tokenKey = point && point.tokenKey;
    if (!tokenKey || !(point.count > 0) || (!where.channel && !where.groups)) return 0;
    const docs = await Token.find({ tokenKey, active: true }).lean();
    if (!docs.length) return 0;
    let queued = 0;
    if (where.channel && config.announceChannel) {
      queued += 1;
      channelQ.enqueue(config.announceChannel, `system:${tokenKey}`, sendSystemPost(config.announceChannel, docs[0], point.count, null));
    }
    if (where.groups) {
      for (const d of docs) {
        if (!isTelegramGroup(d.groupId) || d.paused || systemMuted.has(String(d.groupId))) continue;
        queued += 1;
        const send = sendSystemPost(d.groupId, d, point.count, (cfg) => render.voteKeyboard(d, cfg));
        groupQ.enqueue(d.groupId, `system:${d._id}`, async () => {
          try {
            return await send();
          } catch (e) {
            if (!isGone(e)) throw e;
            // The bot is gone from that group: say it once, not every minute.
            systemMuted.add(String(d.groupId));
            log.warn(`[poster] system posts stopped for ${d.groupId} ($${d.symbol}): ${errText(e)}`);
            return null;
          }
        });
      }
    }
    return queued;
  }

  function stop() {
    captionTimers.forEach((t) => clearTimeout(t));
    captionTimers.clear();
  }

  return {
    prerenderVotes,
    watchStuck,
    context,
    sendBanner,
    postActivation,
    refreshActivation,
    upgradeActivationVideo,
    video,
    scheduleActivationRefresh,
    postVoteBanner,
    postChannelVote,
    announceTrending,
    afterVote,
    announceSystemPoint,
    dmVoter,
    reportActivation,
    opsAlert,
    probeVideo,
    groupQ,
    channelQ,
    listeners,
    stop,
  };
}

module.exports = { createPoster, createChatQueue, isGone, isNotModified, errText };
