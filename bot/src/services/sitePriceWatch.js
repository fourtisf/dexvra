'use strict';
/*
 * IS A LISTED TOKEN BLANK ON dexvra.io WHILE A SOURCE PRICES IT?
 *
 * WHY THIS EXISTS. "token listing with mc and price 0": $FID sat on the site as
 * `PRICE $0 · MCAP $0 · LIQUIDITY $0` for ten hours while GeckoTerminal priced
 * it, and the only thing that noticed was the operator opening the page. Its
 * pool is on a venue DexScreener does not index, so on a "DexScreener-covered"
 * chain it lost the GeckoTerminal budget race every cycle. That cause is fixed
 * (src/lib/providers/indexedMarket.ts) — and it was the third different cause
 * of one symptom:
 *
 *   1. a whole chain losing the budget race              (Robinhood, 0/66)
 *   2. a registry saying a source exists over a code
 *      path that could not reach it                      (62/66 → 0/66)
 *   3. a TOKEN with no second source on a covered chain  ($FID)
 *
 * Three fixes, and in all three the OPERATOR was the detector. `market:check`
 * answers the question precisely — "which blank rows does a source price right
 * now?" — but it is a script somebody has to remember to run, and this repo
 * has already written down what that is worth ("apt-get install is not a fix,
 * it is a request"). A fourth cause will turn up.
 *
 * So this watches the SYMPTOM, on a timer, with the bot's own readers:
 *
 *     the site shows NO reading for a listed token
 *     AND one of our sources prices that token right now.
 *
 * That is the one state that is always a fault of ours, whatever produced it.
 * A token NO source prices is the site being honest — a dash is the right
 * render — and it never pages.
 *
 * Rules, each one a way a watch stops being read:
 *   • TRANSITION ONLY, after a grace period and a SECOND look. One blank cycle
 *     on a row listed five minutes ago is not an incident; an alert every
 *     sweep is a channel nobody reads by the second hour (`upstreams.js`).
 *   • A RECOVERY IS AN ALERT TOO, or a fixed row and a forgotten one look the
 *     same. A row that recovered before anyone was told says nothing.
 *   • IT REPEATS while the row stays blank — one message on day one is
 *     scrolled past by day three.
 *   • "COULD NOT ASK" IS NEVER A VERDICT. The site unreachable, or our own
 *     sources refusing us, changes nothing here: no alert, no recovery, and
 *     the clock a row is already on keeps running.
 *   • IT SPENDS ALMOST NOTHING. A handful of lookups per sweep, least-recently
 *     checked first — DexScreener first (free), GeckoTerminal only for what
 *     DexScreener lacks, at background priority like every other timer job.
 *   • The alert names the TOKENS, the price a source has, and the check to run
 *     with the real chain in it — never a command with a blank to fill in.
 */
const { loadJSONSync, saveJSON } = require("../helpers/persist");
const { DEXVRA_API_BASE } = require("../config/constants");
const log = require("../helpers/logger");

const FILE = "sitePriceWatch.json";

/** Blank is ABSENT — `Number('')` is 0, and 0 here would mean "no grace" or
 *  "never repeat". An explicit value below the floor is refused, not obeyed. */
const envMs = (name, dflt, min) => {
  const raw = String(process.env[name] == null ? "" : process.env[name]).trim();
  if (raw === "") return dflt;
  const n = Number(raw);
  return Number.isFinite(n) && n >= min ? n : dflt;
};
const ENABLED = !/^(0|false|off|no)$/i.test(String(process.env.SITE_PRICE_WATCH == null ? "" : process.env.SITE_PRICE_WATCH).trim());
/** How often to look. */
const SWEEP_MS = envMs("SITE_PRICE_WATCH_MS", 10 * 60_000, 60_000);
/** How long a row may be blank before it is worth checking at all — the site
 *  prices a new listing within a cycle or two, and a token only GeckoTerminal
 *  carries within a few more. */
const GRACE_MS = envMs("SITE_PRICE_GRACE_MS", 20 * 60_000, 60_000);
/** …and how often to say it again while it stays blank. */
const REPEAT_MS = Math.max(GRACE_MS, envMs("SITE_PRICE_REPEAT_MS", 12 * 60 * 60_000, 60_000));
/** Lookups per sweep. Small on purpose: this is the budget the site's charts
 *  and the buy bot share. */
const BATCH = Math.max(1, Math.min(30, envMs("SITE_PRICE_BATCH", 6, 1)));
/** A source must price the token on this many separate looks before it pages —
 *  one reading against one blank cycle is a race, not a fault. */
const CONFIRM = 2;
/** The whole board on captured figures for this long is its own incident. */
const BOARD_GRACE_MS = envMs("SITE_BOARD_GRACE_MS", 15 * 60_000, 60_000);
const BOOT_DELAY_MS = 90_000;
const NAMES_MAX = 8;

const esc = (s) => String(s == null ? "" : s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
// Base58 and Tron addresses are case-SENSITIVE; only a 0x address folds.
const addrKey = (a) => (/^0x/i.test(String(a || "")) ? String(a).toLowerCase() : String(a || ""));
const keyOf = (t) => `${t.chain}:${addrKey(t.address)}`;
const tick = (sym) => `$${String(sym || "?").replace(/^\$+/, "")}`;
const mins = (ms) => {
  const m = Math.max(1, Math.round(ms / 60_000));
  return m < 120 ? `${m} min` : `${Math.round(m / 60)}h`;
};
/** A price in the shape a person compares against the site — not a formatter
 *  for publication, just enough digits to be recognisable in an ops line. */
const usd = (p) => "$" + (p >= 1 ? p.toFixed(2) : p.toFixed(Math.min(14, Math.max(4, 3 - Math.floor(Math.log10(p))))));

const emptyState = () => ({ tokens: {}, board: { since: 0, alertedAt: 0 } });

function loadState() {
  const v = loadJSONSync(FILE, null);
  if (!v || typeof v !== "object" || !v.tokens || typeof v.tokens !== "object") return emptyState();
  return { tokens: v.tokens, board: v.board && typeof v.board === "object" ? v.board : { since: 0, alertedAt: 0 } };
}

/** A row the site has NO reading for: not live, and old enough that it should
 *  have been priced by now. `listedMinutesAgo` is the site's own clock. */
function isBlank(t, graceMs = GRACE_MS) {
  if (!t || !t.chain || !t.address) return false;
  if (t.source === "live") return false;
  const listedMin = Number(t.listedMinutesAgo);
  // An unknown age is not "new": a row with no clock must not be exempt for ever.
  return !Number.isFinite(listedMin) || listedMin * 60_000 >= graceMs;
}

/**
 * Which blank rows to look up this sweep.
 *
 * A suspicion is CONFIRMED before a new one is opened: a row a source priced
 * last time is looked at again first, so it pages on the next sweep rather
 * than after a full rotation. Then rows never looked at, then the least
 * recently looked at — so every blank row is reached, and one that no source
 * prices drifts to the back instead of being asked for ever.
 */
function pick(blank, state, batch = BATCH) {
  const rank = (t) => {
    const s = state.tokens[keyOf(t)] || {};
    if (s.hits > 0 && !s.alertedAt) return 0;
    if (!s.checkedAt) return 1;
    return 2;
  };
  return blank
    .map((t, i) => ({ t, i }))
    .sort((a, b) => rank(a.t) - rank(b.t) || ((state.tokens[keyOf(a.t)] || {}).checkedAt || 0) - ((state.tokens[keyOf(b.t)] || {}).checkedAt || 0) || a.i - b.i)
    .slice(0, batch)
    .map(({ t }) => t);
}

/**
 * One sweep's worth of judgement. PURE: the caller hands in the previous
 * state, the board, and what the lookups said; this returns the next state and
 * the alerts to send — so a test walks a row through days in milliseconds.
 *
 * @param {object} prev            previous state (`emptyState()` shape)
 * @param {object} board           `{ live, tokens }` from /api/tokens
 * @param {Map<string,{price:number|null|undefined}>} looked  key → what a
 *        lookup found this sweep: a price (evidence), `null` (our sources
 *        ANSWERED and have nothing), or `undefined` (looked, and learnt nothing
 *        — it could not be asked). A key ABSENT from the map was not looked up
 *        at all and changes nothing for that row.
 */
function evaluate(prev, board, looked, now = Date.now(), opts = {}) {
  const graceMs = opts.graceMs == null ? GRACE_MS : opts.graceMs;
  const repeatMs = opts.repeatMs == null ? REPEAT_MS : opts.repeatMs;
  const boardGraceMs = opts.boardGraceMs == null ? BOARD_GRACE_MS : opts.boardGraceMs;
  const state = { tokens: { ...(prev && prev.tokens) }, board: { since: 0, alertedAt: 0, ...(prev && prev.board) } };
  const alerts = [];

  // ── the WHOLE board on captured figures ─────────────────────────────────
  // `live:false` is the site saying no provider answered for any listing. One
  // fault, one alert: the per-token watch below is skipped while it holds, or
  // 800 blank rows would each open a suspicion about one outage.
  if (board && board.live === false) {
    if (!state.board.since) state.board.since = now;
    const due = !state.board.alertedAt ? now - state.board.since >= boardGraceMs : now - state.board.alertedAt >= repeatMs;
    if (due) {
      alerts.push({
        kind: "board",
        html:
          `📉 <b>dexvra.io is showing NO live prices</b> — every listing is on its captured-at-listing figures.\n` +
          `It has been like this for ${mins(now - state.board.since)}${state.board.alertedAt ? " (still)" : ""}: no market provider answered the site for any chain.\n` +
          `On the box: <code>pm2 logs dexvra --lines 200 --nostream | grep -F '[market]'</code>`,
      });
      state.board.alertedAt = now;
    }
    return { state, alerts };
  }
  if (state.board.alertedAt) {
    alerts.push({ kind: "board-ok", html: `✅ <b>dexvra.io is showing live prices again</b> — it was on captured figures for ${mins(now - state.board.since)}.` });
  }
  state.board = { since: 0, alertedAt: 0 };

  // ── row by row ──────────────────────────────────────────────────────────
  const tokens = (board && board.tokens) || [];
  const blank = new Map();
  for (const t of tokens) if (isBlank(t, graceMs)) blank.set(keyOf(t), t);

  // A row that is no longer blank — priced now, or gone from the site — leaves
  // the watch. Recovered rows that somebody was TOLD about are said once.
  const recovered = [];
  for (const [key, s] of Object.entries(state.tokens)) {
    if (blank.has(key)) continue;
    if (s.alertedAt) recovered.push(s);
    delete state.tokens[key];
  }

  const fresh = [];
  const still = [];
  for (const [key, t] of blank) {
    const s = state.tokens[key] ? { ...state.tokens[key] } : { since: now, checkedAt: 0, hits: 0, price: null, alertedAt: 0 };
    s.sym = t.symbol || s.sym || "";
    s.chain = t.chain;
    s.address = t.address;
    const look = looked && looked.get(key);
    if (look) {
      s.checkedAt = now;
      if (look.price > 0) {
        s.hits = (s.hits || 0) + 1;
        s.price = look.price;
      } else if (look.price === null) {
        // Our sources ANSWERED and have nothing: the dash is the honest
        // render, and a suspicion opened by an earlier reading is closed.
        s.hits = 0;
        s.price = null;
      }
    }
    if (s.hits >= CONFIRM && s.price > 0 && now - s.since >= graceMs) {
      if (!s.alertedAt) {
        s.alertedAt = now;
        fresh.push(s);
      } else if (now - s.alertedAt >= repeatMs) {
        s.alertedAt = now;
        still.push(s);
      }
    }
    state.tokens[key] = s;
  }

  const list = (rows) =>
    rows
      .slice(0, NAMES_MAX)
      .map((s) => `• <b>${esc(tick(s.sym))}</b> (${esc(s.chain)}) — a source prices it at ${esc(usd(s.price))}, blank on the site for ${mins(now - s.since)}`)
      .join("\n") + (rows.length > NAMES_MAX ? `\n• …and ${rows.length - NAMES_MAX} more` : "");
  // The check to run, with the REAL chain in it — one line per chain involved.
  const checks = (rows) =>
    [...new Set(rows.map((s) => s.chain))]
      .slice(0, 3)
      .map((c) => `<code>cd /opt/dexvra && npm run market:check -- ${esc(c)}</code>`)
      .join("\n");
  for (const [rows, again] of [[fresh, false], [still, true]]) {
    if (!rows.length) continue;
    alerts.push({
      kind: again ? "still" : "blank",
      keys: rows.map((s) => keyOf(s)),
      html:
        `🟥 <b>${rows.length} listed token(s) show NO price on dexvra.io</b>${again ? " — still" : ""}, and a source prices them right now:\n` +
        `${list(rows)}\n` +
        `The token page and the boards print "—" for these. This is the site's side of the pipe, not the market. On the box:\n` +
        `${checks(rows)}\n` +
        `<code>pm2 logs dexvra --lines 300 --nostream | grep -F 'gt-only'</code>`,
    });
  }
  if (recovered.length) {
    alerts.push({
      kind: "recovered",
      html:
        `✅ <b>${recovered.length} token(s) are priced on dexvra.io again</b> (or no longer listed): ` +
        recovered.slice(0, NAMES_MAX).map((s) => `${esc(tick(s.sym))} (${esc(s.chain)})`).join(", ") +
        (recovered.length > NAMES_MAX ? ` …and ${recovered.length - NAMES_MAX} more` : ""),
    });
  }
  return { state, alerts, blank: [...blank.values()] };
}

/**
 * Is this reading EVIDENCE that the site is wrong?
 *
 * ⚠️ ONLY A PRICE AN INDEXER PUBLISHES FOR A POOL OF THE TOKEN'S OWN. The bot
 * can price things the site deliberately does not: a token that is only ever
 * the QUOTE of other tokens' pools (its USD price is derived, and the site
 * refuses a stranger's pool for a board row), and a curve token priced off a
 * launchpad the site has no reader for. Paging on those would be permanently
 * red over a dash that is the site being honest — the state `chart:preview`
 * sat in for weeks. `poolAddress` is set only where DexScreener or
 * GeckoTerminal names a pool of the token's own, which is exactly the class
 * the site reads the same two indexers for: blank there is always ours.
 */
function evidenceOf(m) {
  return m && Number(m.priceUsd) > 0 && m.poolAddress ? { price: Number(m.priceUsd) } : null;
}

/** The real collaborators. `price` is the bot's own cheap read — DexScreener
 *  first, GeckoTerminal for what it lacks — and it conflates "nothing there"
 *  with "could not ask" (both null), so a null is reported as "looked, and
 *  learnt nothing": only a PRICE is evidence here. */
function realDeps() {
  const market = require("../marketdata");
  return {
    readBoard: async () => {
      const res = await fetch(`${DEXVRA_API_BASE}/api/tokens`, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(15_000) });
      if (!res.ok) throw new Error(`/api/tokens → HTTP ${res.status}`);
      return res.json();
    },
    price: async (chain, address) => evidenceOf(await market.fetchPrice(chain, address)),
    alert: (html) => log.alert(html),
    save: (state) => saveJSON(FILE, state),
    load: loadState,
  };
}

let running = false;

/** One sweep. Never throws; `deps` is the test seam. */
async function runOnce({ now = Date.now(), deps } = {}) {
  if (running) return { skipped: true };
  running = true;
  const out = { blank: 0, looked: 0, priced: 0, alerts: 0, why: null };
  try {
    const d = { ...realDeps(), ...(deps || {}) };
    let board;
    try {
      board = await d.readBoard();
    } catch (e) {
      // The site not answering is the health monitor's incident, not this
      // one's — and it is not evidence about any row.
      out.why = `could not read the site's board (${e.message})`;
      log.debug(`[siteprices] ${out.why}`);
      return out;
    }
    if (!board || !Array.isArray(board.tokens)) {
      out.why = "the site's board answered in a shape this watch does not know";
      log.warn(`[siteprices] ${out.why}`);
      return out;
    }
    const prev = d.load();
    const looked = new Map();
    if (board.live !== false) {
      const blank = board.tokens.filter((t) => isBlank(t));
      out.blank = blank.length;
      for (const t of pick(blank, prev)) {
        let r = null;
        try {
          r = await d.price(t.chain, t.address);
        } catch (e) {
          log.debug(`[siteprices] ${t.chain}/${t.address}: ${e.message}`);
        }
        out.looked++;
        // ⚠️ THE TURN IS RECORDED EVEN WHEN IT TAUGHT NOTHING. A null is "no
        // evidence either way" and the row keeps whatever suspicion it had —
        // but it HAS been looked at, and leaving that unstamped put the same
        // rows first on every sweep: the ones nobody prices (which answer null
        // for ever) took every lookup and the rest of the board was never
        // reached. `price: undefined` stamps the turn and changes nothing else.
        looked.set(keyOf(t), r || { price: undefined });
        if (r && r.price > 0) out.priced++;
      }
    }
    const { state, alerts } = evaluate(prev, board, looked, now);
    await d.save(state);
    for (const a of alerts) d.alert(a.html);
    out.alerts = alerts.length;
    if (out.priced || alerts.length)
      log.info(`[siteprices] ${out.blank} blank row(s) on the site · looked up ${out.looked} · a source prices ${out.priced} · ${alerts.length} alert(s)`);
    return out;
  } catch (e) {
    out.why = e.message;
    log.warn(`[siteprices] sweep failed: ${e.message}`);
    return out;
  } finally {
    running = false;
  }
}

function start() {
  if (!ENABLED) {
    log.info("[siteprices] off (SITE_PRICE_WATCH=0) — a listed token blank on the site while a source prices it will not page");
    return null;
  }
  const tickNow = () => runOnce().catch((e) => log.warn(`[siteprices] ${e.message}`));
  const boot = setTimeout(tickNow, BOOT_DELAY_MS);
  const iv = setInterval(tickNow, SWEEP_MS);
  if (boot.unref) boot.unref();
  if (iv.unref) iv.unref();
  log.info(`[siteprices] started — every ${Math.round(SWEEP_MS / 60_000)} min, ${BATCH} lookup(s) a sweep; pages when a listed token is blank on the site for ${Math.round(GRACE_MS / 60_000)}+ min while a source prices it`);
  return {
    stop() {
      clearTimeout(boot);
      clearInterval(iv);
    },
    runOnce,
  };
}

module.exports = {
  start,
  runOnce,
  evaluate,
  pick,
  isBlank,
  emptyState,
  FILE,
  GRACE_MS,
  REPEAT_MS,
  BOARD_GRACE_MS,
  CONFIRM,
  BATCH,
  ENABLED,
  _envMs: envMs,
  _evidenceOf: evidenceOf,
  _realDeps: realDeps,
};
