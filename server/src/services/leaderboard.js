"use strict";
/**
 * Rankings. A token running in several groups is ONE row: grouped by
 * tokenKey, counts summed, metadata taken from its highest-vote doc.
 *
 * Which counter ranks? With rounds on (periodDays > 0) the race is the
 * ROUND (periodVotes) — that is what the countdown is counting down to.
 * FourVote showed a countdown and then sorted by all-time totals, so a new
 * round changed nothing until a destructive wipe ran.
 */
const { Token, Vote, Config } = require("../models");

function rankField(cfg) {
  return cfg && cfg.periodDays > 0 ? "periodVotes" : "totalVotes";
}

const GROUP_BY_KEY = {
  $group: {
    _id: "$tokenKey",
    doc: { $first: "$$ROOT" },
    totalVotes: { $sum: "$totalVotes" },
    periodVotes: { $sum: "$periodVotes" },
    groups: { $sum: 1 },
  },
};

function project(r) {
  const d = r.doc;
  return {
    tokenKey: r._id,
    id: String(d._id),
    chain: d.chain,
    address: d.tokenAddress,
    name: d.name,
    symbol: d.symbol,
    logoUrl: d.logoUrl,
    pairUrl: d.pairUrl,
    totalVotes: r.totalVotes,
    periodVotes: r.periodVotes,
    groups: r.groups,
    paused: !!d.paused,
  };
}

async function rankRows({ limit = 50, by } = {}) {
  const cfg = await Config.get();
  const field = by === "total" ? "totalVotes" : by === "period" ? "periodVotes" : rankField(cfg);
  const rows = await Token.aggregate([
    { $match: { active: true } },
    { $sort: { totalVotes: -1, _id: 1 } },
    GROUP_BY_KEY,
    // Ties break on all-time then key so the order is stable between polls.
    { $sort: { [field]: -1, totalVotes: -1, _id: 1 } },
    { $limit: Math.min(Math.max(1, limit | 0), 200) },
  ]);
  return { field, rows: rows.map((r, i) => ({ rank: i + 1, ...project(r) })) };
}

/** Combined counts + rank of one token, and how far it is from the Top N. */
async function standing(tokenKey, cfg) {
  cfg = cfg || (await Config.get());
  const field = rankField(cfg);
  const sums = await Token.aggregate([
    { $match: { active: true } },
    { $group: { _id: "$tokenKey", totalVotes: { $sum: "$totalVotes" }, periodVotes: { $sum: "$periodVotes" } } },
  ]);
  const mine = sums.find((s) => s._id === tokenKey) || { totalVotes: 0, periodVotes: 0 };
  const score = mine[field];
  const rank = sums.filter((s) => s[field] > score).length + 1;
  const sorted = sums.map((s) => s[field]).sort((a, b) => b - a);
  const n = cfg.topRankThreshold || 10;
  let toTop = 0;
  if (rank > n && sorted.length >= n) toTop = Math.max(1, sorted[n - 1] - score + 1);
  return { field, totalVotes: mine.totalVotes, periodVotes: mine.periodVotes, score, rank, toTop, topN: n };
}

async function trending24h({ limit = 50 } = {}) {
  const since = new Date(Date.now() - 86400000);
  const agg = await Vote.aggregate([
    { $match: { createdAt: { $gte: since } } },
    { $group: { _id: "$tokenKey", votes24h: { $sum: 1 }, voters: { $addToSet: "$userId" } } },
    { $sort: { votes24h: -1, _id: 1 } },
    { $limit: Math.min(Math.max(1, limit | 0), 200) },
  ]);
  if (!agg.length) return [];
  const docs = await Token.aggregate([
    { $match: { active: true, tokenKey: { $in: agg.map((a) => a._id) } } },
    { $sort: { totalVotes: -1 } },
    GROUP_BY_KEY,
  ]);
  const byKey = new Map(docs.map((d) => [d._id, project(d)]));
  return agg
    .filter((a) => byKey.has(a._id))
    .map((a, i) => ({ rank: i + 1, ...byKey.get(a._id), votes24h: a.votes24h, voters24h: a.voters.length }));
}

module.exports = { rankRows, standing, trending24h, rankField };
