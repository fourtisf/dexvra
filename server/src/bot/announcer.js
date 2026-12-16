"use strict";
/**
 * Everything the bot publishes on its own: milestone posts, round results,
 * and the pinned Top-20 board in the announce channel (DEXVOTE_CHANNEL).
 */
const crypto = require("crypto");
const config = require("../config");
const { Config, Round, Token } = require("../models");
const { rankRows } = require("../services/leaderboard");
const { rolloverIfExpired, roundEndsAt } = require("../services/rounds");
const render = require("./render");

const BOARD_EVERY_MS = 60000;
const ROUND_EVERY_MS = 30000;

function createAnnouncer(telegram, cards, { log = console } = {}) {
  const channel = config.announceChannel;
  let lastBoardHash = "";

  async function milestone({ token, milestone: m, standing }) {
    const text = render.milestoneText({ token, milestone: m, standing });
    const extra = { parse_mode: "HTML", link_preview_options: { is_disabled: true } };
    await telegram.sendMessage(token.groupId, text, extra).catch((e) => log.warn("[announce] milestone group:", e.description || e.message));
    if (channel) await telegram.sendMessage(channel, text, extra).catch((e) => log.warn("[announce] milestone channel:", e.description || e.message));
  }

  /** Post the results of every finished round nobody has announced yet. */
  async function announceRounds() {
    await rolloverIfExpired();
    const pending = await Round.find({ announcedAt: null }).sort({ number: 1 }).limit(3).lean();
    if (!pending.length) return 0;
    const cfg = await Config.get();
    for (const r of pending) {
      const claimed = await Round.findOneAndUpdate({ _id: r._id, announcedAt: null }, { $set: { announcedAt: new Date() } });
      if (!claimed) continue;
      const text = render.roundResultText({ round: r, cfg });
      const extra = { parse_mode: "HTML", link_preview_options: { is_disabled: true } };
      if (channel) await telegram.sendMessage(channel, text, extra).catch((e) => log.warn("[announce] round channel:", e.description || e.message));
      // Every group whose token placed hears the result.
      const keys = r.top.map((t) => t.tokenKey);
      const groups = await Token.distinct("groupId", { active: true, tokenKey: { $in: keys } });
      for (const g of groups) {
        await telegram.sendMessage(g, text, extra).catch(() => {});
        await new Promise((res) => setTimeout(res, 100));
      }
      log.log(`[announce] round ${r.number} results posted (${groups.length} group(s))`);
    }
    // Every card shows round numbers → redraw them all once.
    await cards.refreshAll();
    return pending.length;
  }

  /** Keep ONE pinned Top-20 message in the channel, edited only on change. */
  async function updateBoard() {
    if (!channel) return;
    const cfg = await Config.get();
    const { field, rows } = await rankRows({ limit: 20 });
    const text = render.leaderboardText({ rows, field, cfg, endsAt: null });
    const endsAt = roundEndsAt(cfg);
    const full = endsAt ? `${text}\n\n⏳ Round ${cfg.roundNumber} ends: ${render.fmtDateUtc(endsAt)}` : text;
    const hash = crypto.createHash("sha1").update(full).digest("hex");
    if (hash === lastBoardHash) return;
    const extra = {
      parse_mode: "HTML",
      link_preview_options: { is_disabled: true },
      reply_markup: { inline_keyboard: [[{ text: "🗳 Open DexVote", url: render.leaderboardUrl("rank") }]] },
    };
    if (cfg.channelBoardMessageId) {
      try {
        await telegram.editMessageText(channel, cfg.channelBoardMessageId, undefined, full, extra);
        lastBoardHash = hash;
        return;
      } catch (e) {
        const d = String(e.description || e.message);
        if (/not modified/i.test(d)) {
          lastBoardHash = hash;
          return;
        }
        if (!/not found|MESSAGE_ID_INVALID/i.test(d)) throw e;
      }
    }
    const msg = await telegram.sendMessage(channel, full, extra);
    await telegram.pinChatMessage(channel, msg.message_id, { disable_notification: true }).catch(() => {});
    await Config.updateOne({ _id: "dexvote" }, { $set: { channelBoardMessageId: msg.message_id } });
    lastBoardHash = hash;
  }

  const timers = [];
  function start() {
    const every = (fn, ms, name) => {
      const t = setInterval(() => fn().catch((e) => log.warn(`[announce] ${name}:`, e.description || e.message)), ms);
      if (t.unref) t.unref();
      timers.push(t);
    };
    every(announceRounds, ROUND_EVERY_MS, "rounds");
    if (channel) every(updateBoard, BOARD_EVERY_MS, "board");
  }
  function stop() {
    timers.forEach(clearInterval);
  }

  return { milestone, announceRounds, updateBoard, start, stop };
}

module.exports = { createAnnouncer };
