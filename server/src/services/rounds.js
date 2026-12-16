"use strict";
/**
 * Round rollover, as FourVote does it. When now >= start + periodDays:
 *   1. claim the boundary atomically (one caller wins, the rest no-op),
 *   2. archive the Top 10 of the finished round (Winners tab),
 *   3. clean slate: every vote count and trending window back to 0.
 *      Activations STAY — the groups keep voting on the same pinned
 *      banner, nobody runs /dvsetup again (operator's choice),
 *   4. reseed the board with DexScreener's top boosted tokens under
 *      SEED_GROUP_ID (FourVote reseeded its top gainers).
 * The groups that were running are kept on the Round, so the results
 * (and "activate again") reach them.
 */
const { Token, Config, Round } = require("../models");
const { SEED_GROUP_ID } = require("../models/Token");
const { rankRows } = require("./leaderboard");
const { lookupToken, topBoostedTokens } = require("../lib/dexscreener");
const { tokenKey } = require("../lib/chain");

function roundEndsAt(cfg) {
  if (!cfg || !(cfg.periodDays > 0)) return null;
  return new Date(new Date(cfg.periodStartedAt).getTime() + cfg.periodDays * 86400000);
}

/** Replace the seeded tokens with the current top boosted ones. Never throws. */
async function reseed(limit, { lookup = lookupToken, boosted = topBoostedTokens, log = console } = {}) {
  if (!(limit > 0)) return 0;
  let picks = [];
  try {
    picks = await boosted({ limit: limit * 2 });
  } catch (e) {
    log.warn(`[rounds] seed list unavailable: ${e.message}`);
    return 0;
  }
  await Token.deleteMany({ groupId: SEED_GROUP_ID });
  let n = 0;
  for (const p of picks) {
    if (n >= limit) break;
    let meta = null;
    try {
      meta = await lookup(p.address, { chain: p.chain });
    } catch (_) {
      meta = null;
    }
    if (!meta) continue;
    const key = tokenKey(meta.chain, meta.address);
    // Already running in a real group: that doc carries the votes.
    if (await Token.exists({ tokenKey: key, active: true })) continue;
    await Token.create({
      tokenKey: key,
      chain: meta.chain,
      tokenAddress: meta.address,
      name: meta.name,
      symbol: String(meta.symbol || "").replace(/^\$+/, ""),
      logoUrl: meta.logoUrl,
      pairUrl: meta.pairUrl,
      groupId: SEED_GROUP_ID,
      groupTitle: "DexScreener Top Boosted",
      activatedBy: "seed",
    }).catch((e) => {
      if (e.code !== 11000) throw e;
    });
    n += 1;
  }
  return n;
}

/** @returns {Promise<null|{number:number, top:Array}>} the archived round when THIS call rolled */
async function rolloverIfExpired({ force = false, seedDeps } = {}) {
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

  const { rows } = await rankRows({ limit: 10 });
  const top = rows
    .filter((r) => r.totalVotes > 0)
    .map((r) => ({
      tokenKey: r.tokenKey,
      chain: r.chain,
      tokenAddress: r.address,
      symbol: r.symbol,
      name: r.name,
      logoUrl: r.logoUrl,
      votes: r.totalVotes,
    }));
  const groups = (await Token.distinct("groupId", { active: true })).filter((g) => /^-?\d+$/.test(g));
  await Round.create({ number: cfg.roundNumber, startedAt: cfg.periodStartedAt, endedAt: now, top, groups }).catch((e) => {
    if (e.code !== 11000) throw e;
  });
  // Like FourVote: every token document is deleted. Groups activate again
  // with /dvsetup (their pinned banner then answers "no longer active").
  await Token.updateMany({}, { $set: { totalVotes: 0, periodVotes: 0, lastTrendingThreshold: 0, trendingUntil: null } });
  const seeded = await reseed(claimed.seedLimit, seedDeps);
  return { number: cfg.roundNumber, top, seeded, groups, nextEndsAt: roundEndsAt(claimed) };
}

module.exports = { rolloverIfExpired, roundEndsAt, reseed };
