"use strict";
/**
 * The pinned live card: ONE message per (group, token), edited in place.
 * FourVote posted a NEW banner for every single vote, which floods a busy
 * group; here a vote only marks the card dirty and the edit is debounced.
 *
 * Votes from the website / Mini App (or another API instance) reach the
 * card through the sweep: any token whose lastVoteAt is newer than its
 * cardRefreshedAt gets redrawn. No event bus, so nothing is lost when the
 * vote and the bot are in different processes.
 */
const { Token, Config } = require("../models");
const { rankRows, standing } = require("../services/leaderboard");
const { roundEndsAt } = require("../services/rounds");
const render = require("./render");

const DEBOUNCE_MS = 3000;
const SWEEP_MS = 15000;

function isNotModified(e) {
  return /message is not modified/i.test(String(e && e.description) || String(e && e.message));
}
function isGone(e) {
  return /message to edit not found|MESSAGE_ID_INVALID|chat not found|bot was kicked|not enough rights|have no rights/i.test(
    String((e && e.description) || (e && e.message) || "")
  );
}

function createCardManager(telegram, { log = console } = {}) {
  const timers = new Map();

  async function buildPayload(token) {
    const cfg = await Config.get();
    const st = await standing(token.tokenKey, cfg);
    const { field, rows } = await rankRows({ limit: 3 });
    return {
      text: render.cardText({ token, standing: st, cfg, endsAt: roundEndsAt(cfg), top: rows, field }),
      extra: {
        parse_mode: "HTML",
        reply_markup: render.cardKeyboard(token),
        link_preview_options: render.cardPreview(token),
      },
    };
  }

  /** Post a fresh card, pin it quietly, remember its id. */
  async function postCard(token) {
    const { text, extra } = await buildPayload(token);
    const msg = await telegram.sendMessage(token.groupId, text, extra);
    try {
      await telegram.pinChatMessage(token.groupId, msg.message_id, { disable_notification: true });
    } catch (e) {
      log.warn(`[cards] could not pin in ${token.groupId}: ${e.description || e.message}`);
    }
    if (token.cardMessageId && token.cardMessageId !== msg.message_id) {
      telegram.unpinChatMessage(token.groupId, { message_id: token.cardMessageId }).catch(() => {});
    }
    await Token.updateOne({ _id: token._id }, { $set: { cardMessageId: msg.message_id, cardRefreshedAt: new Date() } });
    return msg;
  }

  async function refresh(tokenId) {
    const token = await Token.findById(tokenId).lean();
    if (!token || !token.active) return;
    const startedAt = new Date();
    if (!token.cardMessageId) {
      // No card (deleted, or the bot lost it): only re-post on a real vote.
      if (token.lastVoteAt && (!token.cardRefreshedAt || token.lastVoteAt > token.cardRefreshedAt)) {
        await postCard(token).catch(async (e) => {
          log.warn(`[cards] repost failed ${token.groupId}: ${e.description || e.message}`);
          // Stop the sweep retrying a group we cannot post in until the
          // NEXT vote makes it dirty again.
          await Token.updateOne({ _id: token._id }, { $set: { cardRefreshedAt: startedAt } });
        });
      }
      return;
    }
    const { text, extra } = await buildPayload(token);
    try {
      await telegram.editMessageText(token.groupId, token.cardMessageId, undefined, text, extra);
    } catch (e) {
      if (isNotModified(e)) {
        // fine — nothing changed
      } else if (isGone(e)) {
        log.warn(`[cards] card gone in ${token.groupId} (${e.description || e.message}); will re-post on next vote`);
        await Token.updateOne({ _id: token._id }, { $set: { cardMessageId: 0 } });
        return;
      } else {
        throw e;
      }
    }
    // Stamp with the time we STARTED: a vote landing mid-edit stays dirty.
    await Token.updateOne({ _id: token._id }, { $set: { cardRefreshedAt: startedAt } });
  }

  function schedule(tokenId) {
    const k = String(tokenId);
    if (timers.has(k)) return;
    const t = setTimeout(() => {
      timers.delete(k);
      refresh(k).catch((e) => log.warn(`[cards] refresh ${k}: ${e.description || e.message}`));
    }, DEBOUNCE_MS);
    if (t.unref) t.unref();
    timers.set(k, t);
  }

  async function sweep() {
    const dirty = await Token.find({
      active: true,
      lastVoteAt: { $ne: null },
      $expr: { $or: [{ $eq: ["$cardRefreshedAt", null] }, { $gt: ["$lastVoteAt", "$cardRefreshedAt"] }] },
    })
      .select("_id")
      .limit(50)
      .lean();
    dirty.forEach((d) => schedule(d._id));
    return dirty.length;
  }

  /** Redraw every live card (e.g. a new round changed every number). */
  async function refreshAll() {
    const all = await Token.find({ active: true, cardMessageId: { $gt: 0 } }).select("_id").lean();
    for (const t of all) {
      await refresh(t._id).catch((e) => log.warn(`[cards] refreshAll ${t._id}: ${e.description || e.message}`));
      await new Promise((r) => setTimeout(r, 120)); // stay well under 30 msg/s
    }
  }

  let sweepTimer = null;
  function start() {
    sweepTimer = setInterval(() => sweep().catch((e) => log.warn("[cards] sweep:", e.message)), SWEEP_MS);
    if (sweepTimer.unref) sweepTimer.unref();
  }
  function stop() {
    clearInterval(sweepTimer);
    timers.forEach((t) => clearTimeout(t));
    timers.clear();
  }

  return { postCard, refresh, schedule, sweep, refreshAll, start, stop, buildPayload };
}

module.exports = { createCardManager, isGone, isNotModified };
