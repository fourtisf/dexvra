"use strict";
/**
 * Auto vote — RETIRED (2026-12-18).
 *
 * It was an admin's OWN vote, cast for them once per round from
 * @dexvraadminbot. The operator replaced it with ONE system switch ("auto vote
 * is a system not about the admin", "hapus kategori admin on"):
 * services/systemAuto.js, which adds SYSTEM POINTS shown beside the votes and
 * never counted as votes. Nothing casts a vote for anybody any more.
 *
 * What is left here is what honesty about the past needs:
 *   castThisRound  the auto votes already inside this round's totals stay
 *                  labelled ("N auto" on the website) until the round resets
 *   retireAll      every auto vote still switched on is turned off at start,
 *                  so nothing keeps voting from a panel that no longer exists
 */
const { AutoVote, Vote } = require("../models");

const RETIRED = "Auto vote was replaced by system auto (ON / OFF in the admin bot)";

/** Auto votes counted this round, per tokenKey (from the vote log). */
async function castThisRound(since) {
  const rows = await Vote.aggregate([
    { $match: { source: "auto", createdAt: { $gte: new Date(since) } } },
    { $group: { _id: "$tokenKey", n: { $sum: 1 } } },
  ]);
  return Object.fromEntries(rows.map((r) => [r._id, r.n]));
}

/** Turn off every auto vote that is still on. Returns how many were turned off. */
async function retireAll() {
  const r = await AutoVote.updateMany({ enabled: true }, { $set: { enabled: false, lastError: RETIRED } });
  return r.modifiedCount || 0;
}

module.exports = { castThisRound, retireAll, RETIRED };
