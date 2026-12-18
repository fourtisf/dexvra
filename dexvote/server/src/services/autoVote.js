"use strict";
/**
 * Auto vote — a person's OWN vote, cast for them once per round.
 *
 *   who     Dexvra ADMINS only (operator, 2026-12-18): turned on from
 *           @dexvraadminbot through POST /internal/autovote, never by the public
 *   on      the admin turns it ON (rotate: no token to pick) or picks one token; it is
 *           THAT admin's own vote either way
 *   rotate  each round the vote goes to a board token drawn at random, weighted by
 *           √(its REAL votes this round + 1): busier tokens are picked more often,
 *           small ones still get some. Still ONE vote per admin per round.
 *   round   at most ONE auto vote per voter per round, claimed atomically
 *           (`lastRound != n` → n), then cast through castVote() with
 *           source "auto": ban, rate limit, cooldown and pause all apply
 *   off     the voter turns it off or picks another token at any time
 *
 * What it is NOT: a vote nobody gave. One AutoVote document per voter id, so
 * an account can hold one auto vote and no more, it only ever spends that
 * account's own vote, and every auto vote is in the log as `source: "auto"`.
 * There is no way to make one for somebody else, and no setting that makes it
 * vote more than once a round.
 */
const { AutoVote, Token, Config, Vote } = require("../models");
const { castVote, VoteError } = require("./voteService");
const { rolloverIfExpired } = require("./rounds");
const { rankRows } = require("./leaderboard");

const PER_RUN = 50;

// "on" / "off" after a voter turns auto vote on or off (jobs.js reports them).
const events = new (require("events").EventEmitter)();
const emit = (name, data) => {
  try {
    events.emit(name, data);
  } catch (_) {}
};

class AutoVoteError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function view(doc, round) {
  if (!doc) return null;
  return {
    mode: doc.mode || "token",
    tokenKey: doc.tokenKey,
    symbol: doc.symbol,
    enabled: Boolean(doc.enabled),
    votedThisRound: Boolean(doc.enabled && round && doc.lastRound === round && doc.lastVotedAt),
    lastVotedAt: doc.lastVotedAt,
    lastError: doc.lastError || "",
  };
}

/** The voter's auto vote, as the API and the bot show it. */
async function get(userId) {
  const [doc, cfg] = await Promise.all([AutoVote.findById(String(userId)).lean(), Config.get()]);
  return view(doc, cfg.roundNumber);
}

/**
 * Turn auto vote on (or move it) for `voter` → `tokenKey`. The token must be on
 * the board. Moving it does not give a second vote this round: `lastRound` is kept.
 */
async function set(voter, tokenKey) {
  if (!voter || !voter.id) throw new AutoVoteError("NO_AUTH", "Log in first");
  const key = String(tokenKey || "");
  if (!key || key.length > 200) throw new AutoVoteError("BAD_REQUEST", "tokenKey required");
  const token = await Token.findOne({ tokenKey: key, active: true }).sort({ totalVotes: -1 }).lean();
  if (!token) throw new AutoVoteError("NOT_FOUND", "This token is not on DexRank");
  await AutoVote.updateOne(
    { _id: String(voter.id) },
    {
      $set: {
        tokenKey: key,
        symbol: String(token.symbol || "").replace(/^\$+/, ""),
        username: voter.username || "",
        firstName: voter.first_name || "",
        enabled: true,
        byAdmin: true,
        lastError: "",
      },
      $setOnInsert: { lastRound: 0, lastVotedAt: null },
    },
    { upsert: true }
  );
  const now = await get(voter.id);
  emit("on", { voter, symbol: String(token.symbol || "").replace(/^\$+/, ""), tokenKey: key });
  return now;
}

/**
 * Turn auto vote ON in rotate mode for `voter`: no token to pick. Each round
 * runDue gives this voter's ONE vote to the board token that waited longest.
 * Switching modes does not give a second vote that round: `lastRound` is kept.
 */
async function setRotate(voter) {
  if (!voter || !voter.id) throw new AutoVoteError("NO_AUTH", "Log in first");
  await AutoVote.updateOne(
    { _id: String(voter.id) },
    {
      $set: { mode: "rotate", username: voter.username || "", firstName: voter.first_name || "", enabled: true, byAdmin: true, lastError: "" },
      $setOnInsert: { tokenKey: "", symbol: "", lastRound: 0, lastVotedAt: null },
    },
    { upsert: true }
  );
  const now = await get(voter.id);
  emit("on", { voter, rotate: true, symbol: "", tokenKey: "" });
  return now;
}

/**
 * A token's weight for a rotating auto vote: √(real votes this round + 1)
 * (operator, 2026-12-18: "berbobot asli", the square root option). REAL votes
 * only: the auto votes are taken out, or auto votes would raise their own odds.
 * The +1 gives a token with no real vote yet a chance; the square root keeps
 * the order (more real votes → picked more often) without starving the small
 * ones. With real votes 55/47/33/21/14/9/6/4/2/1 the odds are about
 * 18.7/17.3/14.6/11.7/9.7/7.9/6.6/5.6/4.3/3.5 %. The draw is random every time,
 * so the auto votes a token ends up with are uneven numbers, never a fixed share.
 */
function weightOf(realVotes) {
  return Math.sqrt(Math.max(0, Number(realVotes) || 0) + 1);
}

/**
 * The board tokens for a rotating auto vote, in the order to try them: a
 * weighted draw without replacement (key = u^(1/w), highest first), so the
 * first entry is token i with probability w_i / Σw, and the rest are the
 * fallbacks when a pick cannot take the vote. Paused tokens are left out.
 * `rng` is for tests.
 */
async function rotateOrder({ limit = 50, rng = Math.random } = {}) {
  const [{ rows }, cfg] = await Promise.all([rankRows({ limit }), Config.get()]);
  const live = rows.filter((r) => !r.paused);
  if (!live.length) return [];
  const auto = await castThisRound(cfg.periodStartedAt);
  return live
    .map((r) => {
      const real = Math.max(0, (r.periodVotes || 0) - (auto[r.tokenKey] || 0));
      const w = weightOf(real);
      const u = Math.min(Math.max(rng(), 1e-12), 1);
      return { r, key: Math.pow(u, 1 / w) };
    })
    .sort((x, y) => y.key - x.key)
    .map((x) => x.r);
}

/** Turn it off. The setting is kept (off), so the voter sees what it was. */
async function clear(userId) {
  const before = await AutoVote.findOne({ _id: String(userId) }).lean();
  await AutoVote.updateOne({ _id: String(userId) }, { $set: { enabled: false } });
  if (before && before.enabled) emit("off", { doc: before });
  return get(userId);
}

/**
 * Cast every auto vote still due this round, at most `limit` per call.
 * Each is claimed first, so two runs (or two processes) never cast one twice.
 * A vote that cannot count YET (cooldown, rate limit) gives the claim back and
 * is tried on the next run; one that cannot count this round (token gone or
 * paused) keeps the claim and says why; a banned voter's auto vote is turned off.
 *
 * @param {object} [o]
 * @param {(r:object, doc:object)=>void} [o.onVote]   after each counted vote
 * @param {(doc:object, why:string)=>void} [o.onSkip] after a vote that cannot count this round
 * @returns {Promise<{cast:number, retry:number, skipped:number}>}
 */
async function runDue({ limit = PER_RUN, onVote, onSkip, log = console } = {}) {
  // A round that has run out is rolled first: a vote cast into it would be wiped by the reset.
  await rolloverIfExpired();
  const cfg = await Config.get();
  const round = cfg.roundNumber;
  const out = { cast: 0, retry: 0, skipped: 0 };
  const due = await AutoVote.find({ enabled: true, byAdmin: true, lastRound: { $ne: round } }).sort({ updatedAt: 1 }).limit(limit).lean();
  for (const d of due) {
    const claimed = await AutoVote.findOneAndUpdate(
      { _id: d._id, enabled: true, byAdmin: true, lastRound: d.lastRound },
      { $set: { lastRound: round } },
      { new: true }
    ).lean();
    if (!claimed) continue;
    const voter = { id: claimed._id, username: claimed.username, first_name: claimed.firstName };
    try {
      const r = claimed.mode === "rotate" ? await castRotate(claimed, voter) : await castVote({ tokenKey: claimed.tokenKey, voter, source: "auto" });
      await AutoVote.updateOne({ _id: claimed._id }, { $set: { lastVotedAt: new Date(), lastError: "" } });
      out.cast += 1;
      if (onVote) onVote(r, claimed);
    } catch (e) {
      if (!(e instanceof VoteError)) {
        await AutoVote.updateOne({ _id: claimed._id, lastRound: round }, { $set: { lastRound: d.lastRound } });
        log.warn(`[autovote] ${claimed._id} → ${claimed.tokenKey}: ${e.message}`);
        out.retry += 1;
        continue;
      }
      if (e.code === "COOLDOWN" || e.code === "RATE_LIMIT") {
        // Not yet: the voter's own window is still running. Next run.
        await AutoVote.updateOne({ _id: claimed._id, lastRound: round }, { $set: { lastRound: d.lastRound } });
        out.retry += 1;
        continue;
      }
      const why =
        e.code === "BANNED"
          ? "This account is banned from DexVote"
          : e.code === "PAUSED"
            ? "Voting is paused for this token"
            : "This token is not on DexRank any more";
      const $set = { lastError: why };
      if (e.code === "BANNED") $set.enabled = false;
      await AutoVote.updateOne({ _id: claimed._id }, { $set });
      out.skipped += 1;
      if (onSkip) onSkip(claimed, why);
    }
  }
  return out;
}

/**
 * One rotating auto vote: the weighted pick (rotateOrder), else the next one when
 * that token cannot take a vote (paused, removed, this voter's cooldown). The
 * pick is written on the document (tokenKey, symbol) for the reports and the DM.
 */
async function castRotate(doc, voter) {
  const order = await rotateOrder();
  if (!order.length) throw new VoteError("NOT_FOUND", "No token is on DexRank yet");
  let lastErr = null;
  for (const t of order.slice(0, 5)) {
    try {
      const r = await castVote({ tokenKey: t.tokenKey, voter, source: "auto" });
      const symbol = String(t.symbol || "").replace(/^\$+/, "");
      await AutoVote.updateOne({ _id: doc._id }, { $set: { tokenKey: t.tokenKey, symbol } });
      doc.tokenKey = t.tokenKey;
      doc.symbol = symbol;
      return r;
    } catch (e) {
      if (!(e instanceof VoteError) || e.code === "BANNED" || e.code === "RATE_LIMIT") throw e;
      lastErr = e; // PAUSED / NOT_FOUND / COOLDOWN on this token: the next one
    }
  }
  throw lastErr;
}

/** tokenKey → how many voters have auto vote on for it (the admin panel, the board). */
async function countsByToken() {
  const rows = await AutoVote.aggregate([{ $match: { enabled: true, byAdmin: true, mode: { $ne: "rotate" } } }, { $group: { _id: "$tokenKey", n: { $sum: 1 } } }]);
  return Object.fromEntries(rows.map((r) => [r._id, r.n]));
}

/**
 * Turn off every auto vote a member of the public turned on before it became
 * admins-only. They were never cast after that (runDue reads byAdmin only);
 * this makes the stored state say so too. Returns how many were turned off.
 */
async function retirePublic() {
  const r = await AutoVote.updateMany(
    { enabled: true, byAdmin: { $ne: true } },
    { $set: { enabled: false, lastError: "Auto vote is for Dexvra admins only" } }
  );
  return r.modifiedCount || 0;
}

/** The admins' auto votes that are on, for the admin bot's panel. */
async function listOn() {
  return AutoVote.find({ enabled: true, byAdmin: true }).sort({ updatedAt: -1 }).limit(50).lean();
}

/** Auto votes counted this round, per tokenKey (from the vote log). */
async function castThisRound(since) {
  const rows = await Vote.aggregate([
    { $match: { source: "auto", createdAt: { $gte: new Date(since) } } },
    { $group: { _id: "$tokenKey", n: { $sum: 1 } } },
  ]);
  return Object.fromEntries(rows.map((r) => [r._id, r.n]));
}

module.exports = { events, get, set, setRotate, rotateOrder, weightOf, clear, runDue, countsByToken, castThisRound, retirePublic, listOn, AutoVoteError, PER_RUN };
