"use strict";
/**
 * System auto — numbers the DexVote SYSTEM adds on its own, kept apart from votes.
 *
 *   switch  ONE switch for the whole product, flipped by a Dexvra admin in
 *           @dexvraadminbot (POST /internal/autovote). It is a system, not
 *           anybody's account (operator, 2026-12-18): once ON it runs by itself
 *           until somebody turns it OFF
 *   minute  while it is ON, every minute ONE system point goes to ONE token of
 *           the DexRank top 10
 *   focus   the token is drawn at random and the system STAYS on it for a
 *           random 1–5 minutes, then moves to another one. So every token ends
 *           a round with a different number (about 2,880 points a round in all)
 *   round   the points belong to the round: a new round starts at zero
 *
 * WHAT A SYSTEM POINT IS NOT: A VOTE. Nobody cast it, so it is never counted as
 * one. tick() writes to SystemPoint and to nothing else:
 *   - no Token.totalVotes / periodVotes   → DexRank's order does not move
 *   - no Vote document                    → not in the vote log, the stats, trending 24h
 *   - no claimTrending()                  → it can never trend a token
 *   - nothing in Round.top                → the round results are votes only
 * Votes are sold (Buy Votes) and read by the public as what the community did,
 * so a number the system made up may sit BESIDE a vote count, labelled
 * "system", and never inside it. Every surface that shows one says so
 * (render.systemTag / SYSTEM_LEGEND: the pinned board, /dexrank, the hourly
 * summary, the admin panel, and the post that announces each point in the
 * channel and in the token's groups: poster.announceSystemPoint, the DexVote
 * clip and its own caption, never the token's vote video). The WEBSITE shows
 * votes only and no system number at all (operator, 2026-12-18). Do not sum the two, rank by the sum, or drop
 * the label: test/systemAuto.test.js pins each.
 */
const { EventEmitter } = require("events");
const { SystemAuto, SystemPoint, Config } = require("../models");
const { rankRows } = require("./leaderboard");
const { rolloverIfExpired, roundEndsAt } = require("./rounds");
const live = require("./live");

const ID = "system";
const TOP_N = 10;
const TICK_MS = 60000;
// A timer that fires a little early must still count once, and two runs inside
// the same minute must count once between them: the claim asks for most of a minute.
const MIN_GAP_MS = 50000;
const STINT_MIN = 1;
const STINT_MAX = 5;
const REPORT_MS = 60 * 60000;

// "on" / "off" after the switch really changed (jobs.js reports them).
const events = new EventEmitter();
const emit = (name, data) => {
  try {
    events.emit(name, data);
  } catch (_) {}
};

const cleanSymbol = (s) => String(s || "").replace(/^\$+/, "");

/** Who flipped the switch, as one short label for the ops channel. */
function byLabel(by) {
  const b = by || {};
  const name = String(b.username || "").replace(/^@+/, "").slice(0, 64);
  if (name) return `@${name}`;
  return String(b.first_name || b.firstName || b.id || "").slice(0, 64);
}

function view(doc) {
  const d = doc || {};
  const on = Boolean(d.enabled);
  return {
    enabled: on,
    focus: on && d.focusKey && d.focusLeft > 0 ? { tokenKey: d.focusKey, symbol: d.focusSymbol, minutesLeft: d.focusLeft } : null,
    lastTickAt: d.lastTickAt || null,
    switchedBy: d.switchedBy || "",
    switchedAt: d.switchedAt || null,
  };
}

/** The switch and what the system is on now. */
async function state() {
  return view(await SystemAuto.findById(ID).lean());
}

/**
 * Flip the switch. Atomic: two admins tapping ON at once make one change and
 * one report. Flipping it either way ends the current stint; `lastTickAt` is
 * kept, so OFF then ON inside a minute cannot add a second point for it.
 */
async function setEnabled(on, by) {
  const want = Boolean(on);
  await SystemAuto.updateOne({ _id: ID }, { $setOnInsert: { enabled: false } }, { upsert: true });
  const now = new Date();
  const $set = { enabled: want, focusKey: "", focusSymbol: "", focusLeft: 0, switchedBy: byLabel(by), switchedAt: now };
  // The first hourly summary comes an hour after the switch, not with the first point.
  if (want) $set.lastReportAt = now;
  const flipped = await SystemAuto.findOneAndUpdate({ _id: ID, enabled: { $ne: want } }, { $set }, { new: true }).lean();
  if (flipped) emit(want ? "on" : "off", { by: flipped.switchedBy });
  return state();
}

/** System points of `round`, per tokenKey. */
async function countsOf(round) {
  const docs = await SystemPoint.find({ round }).select("tokenKey count").lean();
  return Object.fromEntries(docs.map((d) => [d.tokenKey, d.count || 0]));
}

/**
 * Board rows with each token's system points of this round beside its votes
 * (`systemCount`). The votes and the order are left exactly as they came.
 */
async function withSystem(rows, round) {
  const n = round == null ? (await Config.get()).roundNumber : round;
  const counts = await countsOf(n);
  return (rows || []).map((r) => ({ ...r, systemCount: counts[r.tokenKey] || 0 }));
}

/** Pick an index from a random number in [0, 1). */
const pickIndex = (rng, n) => Math.min(n - 1, Math.max(0, Math.floor(rng() * n)));

/**
 * One minute of system auto: at most ONE system point, for the token the system
 * is on. Does nothing while the switch is off. `now` and `rng` are for tests.
 *
 * @returns {Promise<{ran:boolean, added:number, why?:string, round?:number,
 *   token?:{tokenKey:string,symbol:string,rank:number}, count?:number,
 *   stint?:number|null, minutesLeft?:number}>}
 *   `stint` is the length of a stint that started on this tick, else null.
 */
async function tick({ now = new Date(), rng = Math.random, seedDeps } = {}) {
  const st = await SystemAuto.findById(ID).lean();
  if (!st || !st.enabled) return { ran: false, added: 0, why: "off" };
  // A round that has run out is rolled first: a point belongs to the round it is shown in.
  await rolloverIfExpired({ seedDeps });
  const round = (await Config.get()).roundNumber;

  const claimed = await SystemAuto.findOneAndUpdate(
    { _id: ID, enabled: true, $or: [{ lastTickAt: null }, { lastTickAt: { $lte: new Date(now.getTime() - MIN_GAP_MS) } }] },
    { $set: { lastTickAt: now } },
    { new: false }
  ).lean();
  if (!claimed) return { ran: false, added: 0, why: "this minute is already counted" };

  const sameRound = claimed.round === round;
  if (!sameRound) await SystemPoint.deleteMany({ round: { $lt: round - 1 } }); // the last round is kept, older ones go

  const { rows } = await rankRows({ limit: TOP_N });
  const board = rows.filter((r) => !r.paused);
  if (!board.length) return { ran: true, added: 0, round, why: "no token is on DexRank" };

  // Stay on the current token while its stint lasts and it is still in the top 10.
  let left = sameRound ? claimed.focusLeft || 0 : 0;
  let cur = left > 0 ? board.find((r) => r.tokenKey === claimed.focusKey) : null;
  let stint = null;
  if (!cur) {
    // A new stint: another token than the one just left, for a random 1–5 minutes.
    const others = board.filter((r) => r.tokenKey !== claimed.focusKey);
    const pool = others.length ? others : board;
    cur = pool[pickIndex(rng, pool.length)];
    stint = STINT_MIN + pickIndex(rng, STINT_MAX - STINT_MIN + 1);
    left = stint;
  }

  const symbol = cleanSymbol(cur.symbol);
  const point = await SystemPoint.findOneAndUpdate(
    { _id: `${round}|${cur.tokenKey}` },
    { $inc: { count: 1 }, $set: { round, tokenKey: cur.tokenKey, symbol } },
    { upsert: true, new: true }
  ).lean();
  await SystemAuto.updateOne({ _id: ID }, { $set: { focusKey: cur.tokenKey, focusSymbol: symbol, focusLeft: left - 1, round } });
  // The pinned board shows the number, so it is re-edited: the same signal that follows a vote.
  live.bump();
  return { ran: true, added: 1, round, token: { tokenKey: cur.tokenKey, symbol, rank: cur.rank }, count: point.count, stint, minutesLeft: left - 1 };
}

/**
 * The switch, the round and the top 10 with votes and system points side by
 * side: for the admin bot's panel and the hourly summary. `total` is every
 * system point of the round, including a token that has left the top 10 since.
 */
async function summary() {
  const cfg = await Config.get();
  const [{ rows }, counts, st] = await Promise.all([rankRows({ limit: TOP_N }), countsOf(cfg.roundNumber), state()]);
  return {
    round: cfg.roundNumber,
    roundEndsAt: roundEndsAt(cfg),
    state: st,
    total: Object.values(counts).reduce((a, b) => a + b, 0),
    tokens: rows.map((r) => ({
      rank: r.rank,
      tokenKey: r.tokenKey,
      symbol: cleanSymbol(r.symbol),
      chain: r.chain,
      address: r.address,
      pairUrl: r.pairUrl,
      paused: r.paused,
      votes: r.totalVotes,
      system: counts[r.tokenKey] || 0,
    })),
  };
}

/** True once an hour while the switch is on: the caller posts the summary. Atomic. */
async function claimReport(now = new Date()) {
  const r = await SystemAuto.findOneAndUpdate(
    { _id: ID, enabled: true, $or: [{ lastReportAt: null }, { lastReportAt: { $lte: new Date(now.getTime() - REPORT_MS) } }] },
    { $set: { lastReportAt: now } },
    { new: false }
  ).lean();
  return Boolean(r);
}

module.exports = { events, state, setEnabled, tick, countsOf, withSystem, summary, claimReport, byLabel, TOP_N, TICK_MS, MIN_GAP_MS, STINT_MIN, STINT_MAX, REPORT_MS };
