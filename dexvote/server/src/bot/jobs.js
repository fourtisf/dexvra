"use strict";
/**
 * Timers (FourVote's reminder, fourRankPinner, reportsSummary
 * and the round watchdog):
 *
 *   reminder   every 60s: idle for `reminderMinutes` → "$X is waiting for
 *              your dexvote!" — max 20/tick
 *
 *   The ACTIVATED post is sent ONCE, at activation, and pinned. There is no
 *   heartbeat repost: an operator asked for exactly one per activation, and a
 *   repost every few idle minutes buried the pinned card under copies of it.
 *   board      ONE pinned "DexRank — Top N" (N = tokens on the board, max 50) in DEXVOTE_CHANNEL, edited in
 *              place (2s debounce after a vote + a 15s poll)
 *   summary    ONE pinned dashboard in DEXVOTE_REPORTS_CHANNEL
 *   rounds     roll a finished round, post the final DexRank everywhere
 *   system     while system auto is ON: one boost every 100–300 s (+1..5 to the
 *              token's score, Fourtis' rhythm and weighting)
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
const live = require("../services/live");
const { rolloverIfExpired, roundEndsAt, topUpSeeds } = require("../services/rounds");
const autoVote = require("../services/autoVote");
const systemAuto = require("../services/systemAuto");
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
    // The activation is posted once (postActivation); nothing reposts it.
    if (kind !== "reminder") return 0;
    const cfg = await Config.get();
    const minutes = cfg.reminderMinutes;
    if (cfg.reminderEnabled === false || !(minutes > 0)) return 0;
    const field = "lastReminderAt";
    const q = idleQuery(field, minutes);
    const stale = await Token.find(q).sort({ [field]: 1 }).limit(PER_TICK).lean();
    let sent = 0;
    for (const token of stale) {
      if (muted.has(token.groupId)) continue;
      // Stamp first: a slow send must not be picked up again next tick.
      await Token.updateOne({ _id: token._id }, { $set: { [field]: new Date() } });
      const res = await poster.groupQ.enqueue(token.groupId, `${kind}:${token._id}`, async () => {
        try {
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
    const sources = { button: 0, miniapp: 0, web: 0, auto: 0 };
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
      const groups = (r.groups || []).filter(isTelegramGroup);
      for (const g of groups) {
        if (!muted.has(g)) poster.groupQ.enqueue(g, null, () => telegram.sendMessage(g, text, extra));
      }
      log.log(`[jobs] round ${r.number} results queued for ${groups.length} group(s)`);
    }
    // Every pinned banner still shows last round's numbers: re-caption them.
    const pinned = await Token.find({ active: true, cardMessageId: { $gt: 0 } }).select("_id").lean();
    pinned.forEach((t) => poster.scheduleActivationRefresh(t._id));
    triggerBoard();
    return pending.length;
  }

  /**
   * System auto (services/systemAuto.js): while the switch is ON, a boost of
   * +1..5 to one token's score every 100–300 s. The board is re-edited, the
   * boost is announced in DexVote's channel and in the token's groups
   * (poster.announceSystemPoint), and a boost that crosses a trending
   * threshold is announced like any other crossing. Nobody is DMed and no
   * person is named. Once an hour the auto channel gets a summary.
   */
  async function runSystemAuto(opts = {}) {
    const res = await systemAuto.tick({ seedDeps: { log }, ...opts });
    if (res.added) {
      triggerBoard();
      const wait = res.next ? Math.round((res.next - (opts.now || new Date())) / 1000) : "?";
      log.log(`[system] +${res.count} $${res.token.symbol} (score ${res.token.totalVotes}); next in ${wait}s`);
      if (typeof poster.announceSystemPoint === "function") {
        poster
          .announceSystemPoint({ tokenKey: res.token.tokenKey, count: res.count })
          .catch((e) => log.warn(`[jobs] system post ${res.token.tokenKey}: ${errText(e)}`));
      }
      if (res.trending && typeof poster.announceTrending === "function") {
        poster.announceTrending(res.trending.token).catch((e) => log.warn(`[jobs] system trending: ${errText(e)}`));
      }
    }
    if (res.ran && (await systemAuto.claimReport(opts.now))) {
      const [cfg, sum] = await Promise.all([Config.get(), systemAuto.summary()]);
      autoReport(render.systemReportText({ cfg, ...sum }));
    }
    return res;
  }

  /** One message to the auto channel (DEXVOTE_AUTOVOTE_CHANNEL). Never throws. */
  function autoReport(html) {
    const ch = config.autoVoteChannel;
    if (!ch) return;
    poster.channelQ.enqueue(ch, null, () =>
      telegram
        .sendMessage(ch, html, { parse_mode: "HTML", link_preview_options: { is_disabled: true } })
        .catch((e) => log.warn(`[jobs] auto report to ${ch}: ${errText(e)}`))
    );
  }
  const onSystemSwitch = (on) => async ({ by }) => {
    const cfg = await Config.get();
    autoReport(render.systemSwitchText({ cfg, on, by }));
    triggerBoard();
  };
  const onSystemOn = onSystemSwitch(true);
  const onSystemOff = onSystemSwitch(false);

  let systemListening = false;
  /** Report the system switch going on or off to the auto channel. */
  function listenSystemAuto() {
    if (systemListening) return;
    systemListening = true;
    systemAuto.events.on("on", onSystemOn);
    systemAuto.events.on("off", onSystemOff);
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
  let offLive = () => {};
  function every(fn, ms, name, firstDelay = ms) {
    const run = () => fn().catch((e) => log.warn(`[jobs] ${name}: ${errText(e)}`));
    const first = setTimeout(run, firstDelay);
    if (first.unref) first.unref();
    const t = setInterval(run, ms);
    if (t.unref) t.unref();
    timers.push(t, first);
  }
  function start() {
    every(() => postIdle("reminder"), TICK_MS, "reminder", 30000);
    every(announceRounds, 30000, "rounds", 5000);
    every(runSystemAuto, systemAuto.TICK_MS, "system-auto", 20000);
    listenSystemAuto();
    // System points from before the boost was part of the score are added into it, once.
    systemAuto
      .mergeLegacy()
      .then((n) => {
        if (!n) return;
        log.log(`[system] added ${n} earlier system point(s) of this round into the scores`);
        triggerBoard();
      })
      .catch((e) => log.warn(`[jobs] system merge: ${errText(e)}`));
    // The admins' own auto vote is retired (services/autoVote.js): nothing may keep voting for them.
    autoVote
      .retireAll()
      .then((n) => n && log.log(`[autovote] turned off ${n} auto vote(s): auto vote is the system switch now (services/systemAuto.js)`))
      .catch(() => {});
    // The board is filled with real top boosted tokens (0 votes) at any time,
    // not only at a round boundary.
    every(async () => {
      const n = await topUpSeeds({ log });
      if (n > 0) {
        log.log(`[jobs] board topped up with ${n} seeded token(s)`);
        triggerBoard();
      }
    }, 30 * 60000, "seed", 15000);
    // Every token's own vote video, rendered ahead of its votes (a few at a time).
    if (typeof poster.prerenderVotes === "function") every(() => poster.prerenderVotes(), 5 * 60000, "vote-video", 60000);
    if (config.announceChannel) every(updateBoard, 15000, "board", 10000);
    // The SAME signal that reloads the website re-edits the pinned board, so the
    // two always move together (a vote, a reset, a seed, an admin edit).
    offLive = live.onBoard(() => triggerBoard());
    if (config.reportsChannel) every(updateSummary, 5 * 60000, "summary", 20000);
  }
  function stop() {
    systemAuto.events.off("on", onSystemOn);
    systemAuto.events.off("off", onSystemOff);
    systemListening = false;
    offLive();
    offLive = () => {};
    timers.forEach((t) => clearInterval(t) || clearTimeout(t));
    clearTimeout(boardTimer);
    clearTimeout(summaryTimer);
  }

  return { autoReport, listenSystemAuto, postIdle, updateBoard, updateSummary, summaryData, announceRounds, runSystemAuto, triggerBoard, start, stop, muted };
}

module.exports = { createJobs };
