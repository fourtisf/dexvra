"use strict";
/**
 * Timers (FourVote's heartbeat, reminder, fourRankPinner, reportsSummary
 * and the round watchdog):
 *
 *   heartbeat  every 60s: a group idle for `heartbeatMinutes` (no vote, no
 *              heartbeat) gets the activation banner again — max 20/tick
 *   reminder   every 60s: idle for `reminderMinutes` → "$X is waiting for
 *              your dexvote!" (skipped when a heartbeat just went out)
 *   board      ONE pinned "DexRank — Top 50" in DEXVOTE_CHANNEL, edited in
 *              place (2s debounce after a vote + a 15s poll)
 *   summary    ONE pinned dashboard in DEXVOTE_REPORTS_CHANNEL
 *   rounds     roll a finished round, post the final DexRank everywhere
 *
 * A group that refuses a post (bot removed, no rights) is muted for the
 * rest of the process so one dead group cannot fill the logs every minute.
 * The token itself stays votable on the website.
 */
const crypto = require("crypto");
const config = require("../config");
const { Token, Config, Round, Vote } = require("../models");
const { isTelegramGroup } = require("../models/Token");
const { rankRows } = require("../services/leaderboard");
const { rolloverIfExpired, roundEndsAt } = require("../services/rounds");
const { isGone, isNotModified, errText } = require("./poster");
const render = require("./render");

const TICK_MS = 60000;
const PER_TICK = 20;

function createJobs(telegram, poster, { log = console } = {}) {
  const muted = new Set();
  let lastBoardHash = "";
  let lastSummaryHash = "";
  let boardTimer = null;
  let summaryTimer = null;

  function idleQuery(field, minutes) {
    const cutoff = new Date(Date.now() - minutes * 60000);
    return {
      active: true,
      paused: { $ne: true },
      groupId: { $regex: /^-?\d+$/ },
      $and: [
        { $or: [{ lastVoteAt: null }, { lastVoteAt: { $lt: cutoff } }] },
        { $or: [{ [field]: null }, { [field]: { $lt: cutoff } }] },
      ],
    };
  }

  async function postIdle(kind) {
    const cfg = await Config.get();
    const enabled = kind === "heartbeat" ? cfg.heartbeatEnabled !== false : cfg.reminderEnabled !== false;
    const minutes = kind === "heartbeat" ? cfg.heartbeatMinutes : cfg.reminderMinutes;
    if (!enabled || !(minutes > 0)) return 0;
    const field = kind === "heartbeat" ? "lastHeartbeatAt" : "lastReminderAt";
    const q = idleQuery(field, minutes);
    if (kind === "reminder" && cfg.heartbeatEnabled !== false && cfg.heartbeatMinutes > 0) {
      // A heartbeat just went out: a reminder on top of it is noise.
      const recent = new Date(Date.now() - Math.min(minutes, 10) * 60000);
      q.$and.push({ $or: [{ lastHeartbeatAt: null }, { lastHeartbeatAt: { $lt: recent } }] });
    }
    const stale = await Token.find(q).sort({ lastHeartbeatAt: 1 }).limit(PER_TICK).lean();
    let sent = 0;
    for (const token of stale) {
      if (muted.has(token.groupId)) continue;
      // Stamp first: a slow send must not be picked up again next tick.
      await Token.updateOne({ _id: token._id }, { $set: { [field]: new Date() } });
      const res = await poster.groupQ.enqueue(token.groupId, `${kind}:${token._id}`, async () => {
        try {
          if (kind === "heartbeat") return await poster.postActivation(token, { pin: false });
          const ctx = await poster.context(token);
          return await poster.sendBanner(
            token.groupId,
            token,
            "reminder",
            render.reminderCaption({ token, ...ctx }),
            render.voteKeyboard(token, cfg),
            ctx.cfg
          );
        } catch (e) {
          if (isGone(e)) {
            muted.add(token.groupId);
            log.warn(`[jobs] ${kind} muted for ${token.groupId} ($${token.symbol}): ${errText(e)}`);
            return null;
          }
          throw e;
        }
      });
      if (res) sent += 1;
    }
    return sent;
  }

  /** ONE pinned Top-50 in the global channel, edited only on change. */
  async function updateBoard() {
    const channel = config.announceChannel;
    if (!channel) return;
    const cfg = await Config.get();
    const { rows } = await rankRows({ limit: 50 });
    const text = render.leaderboardText({ rows, cfg, endsAt: roundEndsAt(cfg) });
    // The countdown ticks every minute; hash without it so a quiet board is not re-edited.
    const hash = crypto.createHash("sha1").update(text.replace(/⏳ Resets in .*$/m, "")).digest("hex");
    if (hash === lastBoardHash && cfg.channelBoardMessageId) return;
    const extra = {
      parse_mode: "HTML",
      link_preview_options: { is_disabled: true },
      reply_markup: { inline_keyboard: [[{ text: "🗳 Open DexVote", url: render.leaderboardUrl("rank") }]] },
    };
    if (cfg.channelBoardMessageId) {
      try {
        await telegram.editMessageText(channel, cfg.channelBoardMessageId, undefined, text, extra);
        lastBoardHash = hash;
        return;
      } catch (e) {
        if (isNotModified(e)) {
          lastBoardHash = hash;
          return;
        }
        if (!/not found|MESSAGE_ID_INVALID/i.test(errText(e))) throw e;
      }
    }
    const msg = await telegram.sendMessage(channel, text, extra);
    await telegram.pinChatMessage(channel, msg.message_id, { disable_notification: true }).catch(() => {});
    await Config.updateOne({ _id: "dexvote" }, { $set: { channelBoardMessageId: msg.message_id } });
    lastBoardHash = hash;
  }

  async function summaryData(now = new Date()) {
    const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const win = async (since) => {
      const [votes, voters] = await Promise.all([
        Vote.countDocuments({ createdAt: { $gte: since } }),
        Vote.distinct("userId", { createdAt: { $gte: since } }).then((v) => v.length),
      ]);
      return { votes, voters };
    };
    const ago = (d) => new Date(now.getTime() - d * 86400000);
    const [today, d1, d7, d30, bySource] = await Promise.all([
      win(dayStart),
      win(ago(1)),
      win(ago(7)),
      win(ago(30)),
      Vote.aggregate([{ $match: { createdAt: { $gte: ago(1) } } }, { $group: { _id: "$source", n: { $sum: 1 } } }]),
    ]);
    const sources = { button: 0, miniapp: 0, web: 0 };
    bySource.forEach((s) => (sources[s._id] = s.n));
    return { windows: { today, d1, d7, d30 }, sources, generatedAt: now };
  }

  /** ONE pinned dashboard in the reports channel. */
  async function updateSummary() {
    const channel = config.reportsChannel;
    if (!channel) return;
    const data = await summaryData();
    const body = render.reportsSummaryText(data);
    const hash = crypto.createHash("sha1").update(body.replace(/<i>Updated .*<\/i>/, "")).digest("hex");
    if (hash === lastSummaryHash) return;
    const cfg = await Config.get();
    const extra = { parse_mode: "HTML", link_preview_options: { is_disabled: true } };
    if (cfg.reportsSummaryMessageId) {
      try {
        await telegram.editMessageText(channel, cfg.reportsSummaryMessageId, undefined, body, extra);
        lastSummaryHash = hash;
        return;
      } catch (e) {
        if (isNotModified(e)) {
          lastSummaryHash = hash;
          return;
        }
        if (!/not found|MESSAGE_ID_INVALID/i.test(errText(e))) throw e;
      }
    }
    const msg = await telegram.sendMessage(channel, body, extra);
    await telegram.pinChatMessage(channel, msg.message_id, { disable_notification: true }).catch(() => {});
    await Config.updateOne({ _id: "dexvote" }, { $set: { reportsSummaryMessageId: msg.message_id } });
    lastSummaryHash = hash;
  }

  /** Roll a finished round, then post its final DexRank exactly once. */
  async function announceRounds() {
    await rolloverIfExpired({ seedDeps: { log } });
    const pending = await Round.find({ announcedAt: null }).sort({ number: 1 }).limit(3).lean();
    if (!pending.length) return 0;
    const cfg = await Config.get();
    for (const r of pending) {
      const claimed = await Round.findOneAndUpdate({ _id: r._id, announcedAt: null }, { $set: { announcedAt: new Date() } });
      if (!claimed) continue;
      const text = render.roundResultText({ round: r, cfg });
      const extra = { parse_mode: "HTML", link_preview_options: { is_disabled: true } };
      for (const ch of [config.announceChannel, config.trendingChannel].filter(Boolean)) {
        poster.channelQ.enqueue(ch, null, () => telegram.sendMessage(ch, text, extra));
      }
      const groups = (await Token.distinct("groupId", { active: true })).filter(isTelegramGroup);
      for (const g of groups) {
        if (!muted.has(g)) poster.groupQ.enqueue(g, null, () => telegram.sendMessage(g, text, extra));
      }
      log.log(`[jobs] round ${r.number} results queued for ${groups.length} group(s)`);
    }
    // Every pinned caption shows the old numbers: redraw them.
    const pinned = await Token.find({ active: true, cardMessageId: { $gt: 0 } }).select("_id").lean();
    pinned.forEach((t) => poster.scheduleActivationRefresh(t._id));
    triggerBoard();
    return pending.length;
  }

  function triggerBoard() {
    if (!config.announceChannel || boardTimer) return;
    boardTimer = setTimeout(() => {
      boardTimer = null;
      updateBoard().catch((e) => log.warn(`[jobs] board: ${errText(e)}`));
    }, 2000);
    if (boardTimer.unref) boardTimer.unref();
  }
  function triggerSummary() {
    if (!config.reportsChannel || summaryTimer) return;
    summaryTimer = setTimeout(() => {
      summaryTimer = null;
      updateSummary().catch((e) => log.warn(`[jobs] summary: ${errText(e)}`));
    }, 5000);
    if (summaryTimer.unref) summaryTimer.unref();
  }
  poster.listeners.board = triggerBoard;
  poster.listeners.summary = triggerSummary;

  const timers = [];
  function every(fn, ms, name, firstDelay = ms) {
    const run = () => fn().catch((e) => log.warn(`[jobs] ${name}: ${errText(e)}`));
    const first = setTimeout(run, firstDelay);
    if (first.unref) first.unref();
    const t = setInterval(run, ms);
    if (t.unref) t.unref();
    timers.push(t, first);
  }
  function start() {
    every(() => postIdle("heartbeat"), TICK_MS, "heartbeat", 15000);
    every(() => postIdle("reminder"), TICK_MS, "reminder", 30000);
    every(announceRounds, 30000, "rounds", 5000);
    if (config.announceChannel) every(updateBoard, 15000, "board", 10000);
    if (config.reportsChannel) every(updateSummary, 5 * 60000, "summary", 20000);
  }
  function stop() {
    timers.forEach((t) => clearInterval(t) || clearTimeout(t));
    clearTimeout(boardTimer);
    clearTimeout(summaryTimer);
  }

  return { postIdle, updateBoard, updateSummary, summaryData, announceRounds, triggerBoard, start, stop, muted };
}

module.exports = { createJobs };
