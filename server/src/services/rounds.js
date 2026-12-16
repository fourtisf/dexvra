"use strict";
/**
 * Round rollover — NON-destructive. When now >= start + periodDays:
 *   1. claim the boundary atomically (one caller wins, the rest no-op),
 *   2. archive the Top 10 of the finished round,
 *   3. zero periodVotes; tokens and all-time totals stay.
 *
 * FourVote's default deleted EVERY token and reseeded from its own listing
 * table; DexVote has no listing table, and a project's activation (its pinned
 * card) must survive the round.
 */
const { Token, Config, Round } = require("../models");
const { rankRows } = require("./leaderboard");

function roundEndsAt(cfg) {
  if (!cfg || !(cfg.periodDays > 0)) return null;
  return new Date(new Date(cfg.periodStartedAt).getTime() + cfg.periodDays * 86400000);
}

/** @returns {Promise<null|{number:number, top:Array}>} the archived round when THIS call rolled */
async function rolloverIfExpired({ force = false } = {}) {
  const cfg = await Config.get();
  const endsAt = roundEndsAt(cfg);
  if (!force && (!endsAt || Date.now() < endsAt.getTime())) return null;

  const now = new Date();
  const claimed = await Config.findOneAndUpdate(
    { _id: "dexvote", periodStartedAt: cfg.periodStartedAt, roundNumber: cfg.roundNumber },
    { $set: { periodStartedAt: now }, $inc: { roundNumber: 1 } },
    { new: true }
  ).lean();
  if (!claimed) return null;

  const { rows } = await rankRows({ limit: 10, by: "period" });
  const top = rows
    .filter((r) => r.periodVotes > 0)
    .map((r) => ({
      tokenKey: r.tokenKey,
      chain: r.chain,
      tokenAddress: r.address,
      symbol: r.symbol,
      name: r.name,
      logoUrl: r.logoUrl,
      votes: r.periodVotes,
    }));
  await Round.create({ number: cfg.roundNumber, startedAt: cfg.periodStartedAt, endedAt: now, top }).catch((e) => {
    if (e.code !== 11000) throw e;
  });
  await Token.updateMany({ periodVotes: { $ne: 0 } }, { $set: { periodVotes: 0 } });
  return { number: cfg.roundNumber, top, nextEndsAt: roundEndsAt(claimed) };
}

module.exports = { rolloverIfExpired, roundEndsAt };
