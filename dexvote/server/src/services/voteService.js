"use strict";
/**
 * The ONE vote path — the group button, the Mini App and the website all
 * call castVote(), so the rules cannot drift between surfaces.
 *
 *   ban → per-minute cap → token live → cooldown claim → $inc → log
 *
 * Errors are thrown as VoteError with a stable `code` the callers map to
 * a toast / HTTP status: BANNED, NOT_FOUND, PAUSED, COOLDOWN, RATE_LIMIT.
 */
const { Token, Vote, Cooldown, Voter, Config } = require("../models");
const { standing } = require("./leaderboard");
const { claimTrending } = require("./trending");

class VoteError extends Error {
  constructor(code, message, extra = {}) {
    super(message);
    this.code = code;
    Object.assign(this, extra);
  }
}

const STATUS = { BANNED: 403, NOT_FOUND: 404, PAUSED: 409, COOLDOWN: 429, RATE_LIMIT: 429 };

/**
 * Claim the (voter, token) cooldown atomically. Returns 0 when claimed,
 * otherwise the seconds left. The filter only matches an EXPIRED doc; a
 * live one makes the upsert collide on _id (E11000) → still cooling down.
 */
async function claimCooldown(key, seconds, now = new Date()) {
  try {
    await Cooldown.findOneAndUpdate(
      { _id: key, expiresAt: { $lte: now } },
      { $set: { expiresAt: new Date(now.getTime() + seconds * 1000) } },
      { upsert: true }
    );
    return 0;
  } catch (e) {
    if (e && e.code === 11000) {
      const cur = await Cooldown.findById(key).lean();
      const left = cur ? Math.ceil((new Date(cur.expiresAt) - now) / 1000) : 1;
      return Math.max(1, left);
    }
    throw e;
  }
}

/** Seconds left before `userId` may vote on the doc a website vote for `tokenKey` would hit. */
async function cooldownLeft(userId, tokenKey) {
  const doc = await Token.findOne({ tokenKey, active: true }).sort({ totalVotes: -1 }).select("_id").lean();
  if (!doc) return 0;
  const cur = await Cooldown.findById(`${userId}|${doc._id}`).lean();
  if (!cur) return 0;
  return Math.max(0, Math.ceil((new Date(cur.expiresAt) - Date.now()) / 1000));
}

/**
 * @param {object} p
 * @param {string} p.tokenId   Token _id (one group's doc) — or pass tokenKey
 * @param {string} [p.tokenKey] vote on the highest-vote live doc of this key
 * @param {{id:string,username?:string,first_name?:string}} p.voter
 * @param {"button"|"miniapp"|"web"} p.source
 */
async function castVote({ tokenId, tokenKey, voter, source }) {
  if (!voter || !voter.id) throw new VoteError("BANNED", "Unknown voter");
  const userId = String(voter.id);
  const cfg = await Config.get();

  const voterDoc = await Voter.findOne({ userId }).lean();
  if (voterDoc && voterDoc.banned) {
    throw new VoteError("BANNED", voterDoc.bannedReason || "You are banned from DexVote");
  }

  const recent = await Vote.countDocuments({ userId, createdAt: { $gte: new Date(Date.now() - 60000) } });
  if (recent >= cfg.maxVotesPerMinute) {
    throw new VoteError("RATE_LIMIT", "Too many votes, slow down", { secondsLeft: 60 });
  }

  let token = null;
  if (tokenId && /^[a-f0-9]{24}$/i.test(String(tokenId))) token = await Token.findById(tokenId).lean();
  else if (tokenKey) token = await Token.findOne({ tokenKey, active: true }).sort({ totalVotes: -1 }).lean();
  if (!token || !token.active) throw new VoteError("NOT_FOUND", "This vote is no longer active");
  if (token.paused) throw new VoteError("PAUSED", "Voting is paused for this token");

  // Per (voter, group token doc), like FourVote: the same token in another
  // group is a separate DexVote with its own window.
  const cdKey = `${userId}|${token._id}`;
  const left = await claimCooldown(cdKey, cfg.cooldownSeconds);
  if (left > 0) throw new VoteError("COOLDOWN", `Try again in ${left}s`, { secondsLeft: left });

  const now = new Date();
  const updated = await Token.findOneAndUpdate(
    { _id: token._id, active: true, paused: { $ne: true } },
    { $inc: { totalVotes: 1, periodVotes: 1 }, $set: { lastVoteAt: now } },
    { new: true }
  ).lean();
  if (!updated) {
    // Deactivated between the read and the write: give the window back.
    await Cooldown.deleteOne({ _id: cdKey }).catch(() => {});
    throw new VoteError("NOT_FOUND", "This vote is no longer active");
  }

  await Promise.all([
    Vote.create({
      tokenId: updated._id,
      tokenKey: updated.tokenKey,
      symbol: updated.symbol,
      groupId: updated.groupId,
      userId,
      username: voter.username || "",
      firstName: voter.first_name || "",
      source,
    }),
    Voter.updateOne(
      { userId },
      {
        $set: { username: voter.username || "", firstName: voter.first_name || "", lastVoteAt: now },
        $inc: { totalVotesGiven: 1 },
      },
      { upsert: true }
    ),
  ]);

  // Trending: crossing a multiple of the threshold, claimed exactly once.
  const trending = await claimTrending(updated._id, cfg);

  const st = await standing(updated.tokenKey, cfg);
  return { token: trending ? trending.token : updated, standing: st, cooldownSeconds: cfg.cooldownSeconds, trending, cfg };
}

module.exports = { castVote, cooldownLeft, claimCooldown, VoteError, STATUS };
