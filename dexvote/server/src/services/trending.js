"use strict";
/**
 * FourVote's trending milestone: every `trendingThreshold` votes (1000 by
 * default) a token trends for `trendingDurationHours` (24h).
 *
 *   tier(v) = floor(v / threshold)
 *
 * A crossing is claimed with a conditional update on lastTrendingThreshold,
 * so two votes (or a vote and a paid package) crossing the same line
 * announce it exactly once.
 */
const { Token, Config } = require("../models");

/** @returns {Promise<null|{threshold:number, token:object}>} when THIS call won the crossing */
async function claimTrending(tokenId, cfg) {
  cfg = cfg || (await Config.get());
  const threshold = cfg.trendingThreshold || 0;
  if (threshold <= 0) return null;
  const t = await Token.findById(tokenId).lean();
  if (!t || !t.active) return null;
  const last = t.lastTrendingThreshold || 0;
  const tier = Math.floor((t.totalVotes || 0) / threshold);
  if (tier < 1 || tier <= Math.floor(last / threshold)) return null;
  const reached = tier * threshold;
  const until = new Date(Date.now() + (cfg.trendingDurationHours || 24) * 3600 * 1000);
  const won = await Token.findOneAndUpdate(
    { _id: t._id, lastTrendingThreshold: last },
    { $set: { lastTrendingThreshold: reached, trendingUntil: until } },
    { new: true }
  ).lean();
  return won ? { threshold: reached, token: won } : null;
}

module.exports = { claimTrending };
