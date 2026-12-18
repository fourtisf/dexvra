"use strict";
/**
 * System auto — DexVote's BOOST, with the mechanics of Fourtis' FourVote auto
 * voter (adminbot/fourvote/autoVoter.js in -fourtistech-telegram-bot).
 *
 * Operator, 2026-12-18: the public number is the SCORE (one number per token),
 * and the system's boost is part of it ("bost d hitung = score", "yang system
 * ini anda convert langsung"). So a boost is written INTO the token's count
 * (Token.totalVotes / periodVotes, which every surface shows as the Score), and
 * DexRank, the pinned board, trending and the round results all read it.
 *
 *   switch    ONE switch for the whole product, flipped by a Dexvra admin in
 *             @dexvraadminbot (POST /internal/autovote). Once ON it runs by
 *             itself until somebody turns it OFF
 *   cadence   a random 100–300 s between two boosts (never a clock tick)
 *   pick      every active, unpaused token, grouped by tokenKey, each on its
 *             own rung of a staircase (rung = a stable hash of the key); the
 *             rung's weight decays so the bottom rung keeps ~15% of the top's
 *   amount    +1..5, scaled by the rung: the top rung adds up to 5, the bottom 1
 *   record    SystemPoint keeps what the system added per token and round, for
 *             the operators' own reports. The public never sees the split
 *
 * What a boost never does: write a Vote document (the vote log is people), DM
 * anybody, or name a person. Its post (poster.announceSystemPoint) says the
 * token's score went up, never that someone voted.
 */
const { EventEmitter } = require("events");
const { SystemAuto, SystemPoint, Token, Config } = require("../models");
const { rankRows } = require("./leaderboard");
const { rolloverIfExpired, roundEndsAt } = require("./rounds");
const { claimTrending } = require("./trending");
const live = require("./live");

const ID = "system";
const TOP_N = 10; // rows shown in the admin panel and the hourly summary
// The job asks this often; tick() boosts only when the random gap has passed.
const TICK_MS = 20000;
const MIN_INTERVAL_MS = 100 * 1000;
const MAX_INTERVAL_MS = 300 * 1000;
const MIN_POINTS = 1;
const MAX_POINTS = 5;
const BOTTOM_RATIO = 0.15;
const REPORT_MS = 60 * 60000;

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
    nextAt: on ? d.nextAt || null : null,
    last: on && d.focusKey ? { tokenKey: d.focusKey, symbol: d.focusSymbol } : null,
    lastTickAt: d.lastTickAt || null,
    switchedBy: d.switchedBy || "",
    switchedAt: d.switchedAt || null,
  };
}

/** The switch and the last boost. */
async function state() {
  return view(await SystemAuto.findById(ID).lean());
}

/**
 * Flip the switch. Atomic: two admins tapping ON at once make one change and
 * one report. Turning it ON schedules the first boost within the next tick.
 */
async function setEnabled(on, by) {
  const want = Boolean(on);
  await SystemAuto.updateOne({ _id: ID }, { $setOnInsert: { enabled: false } }, { upsert: true });
  const now = new Date();
  const $set = { enabled: want, switchedBy: byLabel(by), switchedAt: now, nextAt: want ? now : null };
  if (want) $set.lastReportAt = now; // the first hourly summary comes an hour after the switch
  const flipped = await SystemAuto.findOneAndUpdate({ _id: ID, enabled: { $ne: want } }, { $set }, { new: true }).lean();
  if (flipped) emit(want ? "on" : "off", { by: flipped.switchedBy });
  return state();
}

/** What the system added in `round`, per tokenKey (operators' reports only). */
async function countsOf(round) {
  const docs = await SystemPoint.find({ round }).select("tokenKey count").lean();
  return Object.fromEntries(docs.map((d) => [d.tokenKey, d.count || 0]));
}

const randInt = (rng, min, max) => min + Math.min(max - min, Math.floor(rng() * (max - min + 1)));

/** Stable FNV-1a hash: the rung a token sits on is the same every time. */
function hashStr(s) {
  let h = 2166136261;
  const str = String(s || "");
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** decay^(N-1) === BOTTOM_RATIO */
const tierDecay = (n) => (n > 1 ? Math.pow(BOTTOM_RATIO, 1 / (n - 1)) : 1);

/**
 * Fourtis' staircase draw over every active, unpaused token. A token in
 * several groups is ONE entry (its documents are summed by tokenKey, like
 * DexRank). Returns the drawn document and its strength (1 top rung … 0 bottom).
 */
function drawToken(docs, rng = Math.random) {
  const byKey = new Map();
  for (const d of docs || []) {
    let e = byKey.get(d.tokenKey);
    if (!e) byKey.set(d.tokenKey, (e = { key: d.tokenKey, docs: [] }));
    e.docs.push(d);
  }
  const entries = [...byKey.values()].sort((a, b) => hashStr(b.key) - hashStr(a.key) || (a.key < b.key ? -1 : 1));
  const n = entries.length;
  if (!n) return null;
  const decay = tierDecay(n);
  const weights = entries.map((_, slot) => Math.pow(decay, slot));
  let r = rng() * weights.reduce((a, b) => a + b, 0);
  let slot = n - 1;
  for (let i = 0; i < n; i++) {
    r -= weights[i];
    if (r <= 0) {
      slot = i;
      break;
    }
  }
  const e = entries[slot];
  const doc = e.docs[Math.min(e.docs.length - 1, Math.floor(rng() * e.docs.length))];
  return { doc, slot, strength: n > 1 ? 1 - slot / (n - 1) : 1 };
}

/** +1..5, the top rung up to 5, the bottom rung 1 (Fourtis' rule). */
function pointsFor(strength, rng = Math.random) {
  const upper = Math.max(MIN_POINTS, Math.round(MIN_POINTS + strength * (MAX_POINTS - MIN_POINTS)));
  return randInt(rng, MIN_POINTS, upper);
}

/**
 * One boost, if the switch is ON and the random gap has passed. `now` and
 * `rng` are for tests.
 *
 * @returns {Promise<{ran:boolean, added:number, why?:string, round?:number,
 *   token?:object, count?:number, trending?:object|null}>}
 *   `token` is the boosted Token document after the write; `count` what was added.
 */
async function tick({ now = new Date(), rng = Math.random, seedDeps } = {}) {
  const st = await SystemAuto.findById(ID).lean();
  if (!st || !st.enabled) return { ran: false, added: 0, why: "off" };
  if (st.nextAt && new Date(st.nextAt) > now) return { ran: false, added: 0, why: "not due yet" };
  // A round that has run out is rolled first: a boost belongs to the round it is shown in.
  await rolloverIfExpired({ seedDeps });
  const cfg = await Config.get();
  const round = cfg.roundNumber;

  // The claim: whoever moves nextAt forward does this boost. Two timers or two processes boost once.
  const next = new Date(now.getTime() + randInt(rng, MIN_INTERVAL_MS, MAX_INTERVAL_MS));
  const claimed = await SystemAuto.findOneAndUpdate(
    { _id: ID, enabled: true, $or: [{ nextAt: null }, { nextAt: { $lte: now } }] },
    { $set: { nextAt: next, lastTickAt: now } },
    { new: false }
  ).lean();
  if (!claimed) return { ran: false, added: 0, why: "this boost is already taken" };

  if (claimed.round !== round) await SystemPoint.deleteMany({ round: { $lt: round - 1 } }); // keep the last round, drop older

  const docs = await Token.find({ active: true, paused: { $ne: true } }).lean();
  const picked = drawToken(docs, rng);
  if (!picked) return { ran: true, added: 0, round, why: "no active token" };

  const add = pointsFor(picked.strength, rng);
  const updated = await Token.findOneAndUpdate(
    { _id: picked.doc._id, active: true, paused: { $ne: true } },
    { $inc: { totalVotes: add, periodVotes: add }, $set: { lastVoteAt: now } },
    { new: true }
  ).lean();
  if (!updated) return { ran: true, added: 0, round, why: "the token stopped between the draw and the write" };

  const symbol = cleanSymbol(updated.symbol);
  await SystemPoint.updateOne(
    { _id: `${round}|${updated.tokenKey}` },
    { $inc: { count: add, merged: add }, $set: { round, tokenKey: updated.tokenKey, symbol } },
    { upsert: true }
  );
  await SystemAuto.updateOne({ _id: ID }, { $set: { focusKey: updated.tokenKey, focusSymbol: symbol, round } });
  const trending = await claimTrending(updated._id, cfg);
  live.bump();
  return { ran: true, added: add, round, token: trending ? trending.token : updated, count: add, trending, next };
}

/**
 * System points of the current round from before the boost was part of the
 * score (2026-12-18) were kept APART. Each is added into its token once
 * (`merged` records how much already is), on the token's busiest document.
 * Safe to run at every start: it adds only what is not merged yet.
 * @returns {Promise<number>} points merged now
 */
async function mergeLegacy() {
  const cfg = await Config.get();
  const rows = await SystemPoint.find({ round: cfg.roundNumber }).lean();
  let total = 0;
  for (const p of rows) {
    const left = (p.count || 0) - (p.merged || 0);
    if (left <= 0) continue;
    const claimed = await SystemPoint.findOneAndUpdate({ _id: p._id, merged: p.merged || 0 }, { $inc: { merged: left } }).lean();
    if (!claimed) continue; // another process merged it
    const doc = await Token.findOne({ tokenKey: p.tokenKey, active: true }).sort({ totalVotes: -1 }).select("_id").lean();
    if (!doc) continue;
    await Token.updateOne({ _id: doc._id }, { $inc: { totalVotes: left, periodVotes: left } });
    await claimTrending(doc._id, cfg);
    total += left;
  }
  if (total) live.bump();
  return total;
}

/**
 * The switch, the round and the top 10 with each token's score and how much of
 * it the system added: for the admin bot's panel and the hourly summary (both
 * operator-only).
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
      score: r.totalVotes,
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

module.exports = {
  events,
  state,
  setEnabled,
  tick,
  mergeLegacy,
  drawToken,
  pointsFor,
  hashStr,
  countsOf,
  summary,
  claimReport,
  byLabel,
  TOP_N,
  TICK_MS,
  MIN_INTERVAL_MS,
  MAX_INTERVAL_MS,
  MIN_POINTS,
  MAX_POINTS,
  REPORT_MS,
};
