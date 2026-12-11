// A POST THAT WENT OUT READING "TBA" IS REPAIRED, NOT LEFT.
//
// "bagaimana agar masalah ini tidak terjadi lgi".
//
// `$FID` (FIDURIS, BSC) went out as an Xpress Listing to 11,088 subscribers
// reading "Market cap: TBA · Liquidity: — · Price: TBA" while GMGN printed its
// price, its cap and its pool. `$SFX` before it, `$WROTE` before that. Every
// fix since has made the post's ONE market read likelier to succeed — the
// DexScreener-first order, the retries, the listing form's snapshot, the front
// of the GeckoTerminal queue — and none of them can make it certain: whether an
// indexer answers THIS box inside one post's window is a fact about somebody
// else's quota. A paid post happens once, so "likelier" left every remaining
// miss permanent, and the only thing that ever noticed was a person opening the
// channel and screenshotting it.
//
// So the promise is kept AFTER the post as well as before it — the rule the
// artwork already has (services/logoRepair.js), applied to the other half of
// the same card. A post that published a hole the watch calls OURS
// (`postFigures.keyMissingOf`: no price, no market cap, or a pool whose depth
// we failed to read) is queued here with the messages it went out as. This
// re-reads the market on a widening schedule — the post's OWN read
// (`fulfillment.readPostMarket`), so it can never judge a different stack from
// the one that published the hole — and the moment a figure is readable it
// EDITS each channel post's caption in place (channels/post.replaceCaption).
//
// RULES, each one a way this could do harm:
//   · IT FILLS HOLES AND NEVER RESTATES A FIGURE. A figure the post published
//     was measured when it went out; replacing it with a later reading would
//     misstate what the announcement said. `marketFigures.mergeFigures` is the
//     one owner of "fill, never replace", and it is the rule the post's own
//     retries already follow.
//   · "WE COULD NOT ASK" IS NEVER "DONE". A read that came back with nothing
//     reschedules; only a read that ANSWERED may conclude that the remaining
//     hole is not ours (a curve that publishes no reserve) and stop.
//   · A job is CLAIMED (written out of the file) BEFORE any edit, so a crash
//     mid-repair loses one repair rather than re-editing the same posts on
//     every boot. Persisted (DATA_DIR/figuresRepair.json), bounded (MAX_JOBS),
//     and the schedule ENDS.
//   · THE ARTWORK REPAIR IS TOLD (`logoRepair.recaption`). It re-sends the
//     caption it stored at post time, so without that an artwork repair landing
//     after this one would put "TBA" straight back.
//   · Both outcomes are REPORTED — a recovery nobody hears about reads like a
//     forgotten outage, and "gave up" names what is still missing and why.
//
// What it CANNOT reach, stated so it is not mistaken for an oversight:
//   · the X post (a tweet cannot be edited) and the group mirror (a forward is
//     a frozen copy);
//   · the BANNER's own stat panel — only the caption is edited. Rebuilding the
//     artwork needs the logo bytes again, and a figures repair that lost the
//     logo on the way would trade one hole for another.
const { loadJSONSync, saveJSON } = require("../helpers/persist");
const { FIGURES_REPAIR_ENABLED } = require("../config/constants");
const figures = require("../marketFigures");
const { ticker } = require("../helpers/format");
const log = require("../helpers/logger");

const FILE = "figuresRepair.json";
// The same widening schedule the artwork repair keeps, for one mental model:
// a rate-limit cooldown is two minutes, a pool an indexer has not listed yet is
// usually there within the half hour, and the last look is for the stragglers.
const DELAYS_MS = [60_000, 3 * 60_000, 10 * 60_000, 30 * 60_000, 3 * 3600_000];
const TICK_MS = 30_000;
const BOOT_DELAY_MS = 25_000;
const MAX_JOBS = 50;

const LABEL = { priceUsd: "price", mcap: "market cap", liq: "liquidity" };
// A job's coin carries the caption's spelling; the market record carries the
// reader's. One map, so the two cannot drift.
const COIN_KEY = { priceUsd: "price", mcap: "mcap", liq: "liq" };
const pos = (v) => Number(v) > 0;
const esc = (s) => String(s == null ? "" : s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
// Base58 and Tron are case-SENSITIVE; only a 0x address folds.
const addrKey = (a) => (/^0x/i.test(String(a || "")) ? String(a).toLowerCase() : String(a || ""));
const keyOf = (j) => `${j.kind}:${j.chain}:${addrKey(j.address)}`;
const postKey = (p) => `${p.channel}/${p.message_id}`;

function load() {
  const v = loadJSONSync(FILE, []);
  return Array.isArray(v) ? v : [];
}

async function save(jobs) {
  await saveJSON(FILE, jobs);
}

/** The three figures a job's posts currently carry, in the reader's spelling. */
function publishedOf(coin) {
  const out = {};
  for (const k of figures.FIELDS) if (pos(coin && coin[COIN_KEY[k]])) out[k] = Number(coin[COIN_KEY[k]]);
  return out;
}

/**
 * Queue a repair. `job` = { kind, chain, address, sym, name, coin, why,
 * posts: [{ channel, message_id, via, media, tpl }] } — `coin` is the caption's
 * own input (fulfillment `coinFrom`, with its `xUrl`), `tpl` is which card the
 * post is ("listing" | "trending"). A second job for the same post kind and
 * token MERGES its posts into the first. Returns whether anything was queued.
 * Never throws — a paid order is already delivered by the time this is called.
 */
async function enqueue(job, now = Date.now()) {
  try {
    if (!FIGURES_REPAIR_ENABLED) return false;
    const posts = (job && job.posts ? job.posts : []).filter((p) => p && p.channel && p.message_id && p.tpl);
    if (!job || !job.chain || !job.address || !job.coin || !posts.length) return false;
    const jobs = load();
    const fresh = {
      kind: job.kind || "listing",
      chain: job.chain,
      address: job.address,
      sym: job.sym || "",
      name: job.name || "",
      coin: job.coin,
      posts,
      filled: [],
      failed: {},
      attempts: 0,
      createdAt: now,
      nextAt: now + DELAYS_MS[0],
      why: job.why || null,
    };
    const at = jobs.findIndex((j) => keyOf(j) === keyOf(fresh));
    if (at >= 0) {
      const seen = new Set(jobs[at].posts.map(postKey));
      for (const p of posts) if (!seen.has(postKey(p))) jobs[at].posts.push(p);
    } else {
      jobs.push(fresh);
    }
    while (jobs.length > MAX_JOBS) {
      const dropped = jobs.shift();
      log.warn(`[figuresRepair] queue full — dropped the oldest repair (${dropped.kind} ${dropped.chain}/${dropped.address})`);
    }
    await save(jobs);
    const missing = figures.holes(publishedOf(fresh.coin)).map((k) => LABEL[k]);
    log.info(
      `[figuresRepair] queued: ${fresh.kind} ${ticker(fresh.sym)} ${fresh.chain}/${fresh.address} — ` +
        `${posts.length} post(s) went out without ${missing.join(", ") || "a figure"}; first re-read in ${DELAYS_MS[0] / 1000}s`,
    );
    return true;
  } catch (e) {
    log.warn(`[figuresRepair] could not queue ${job && job.chain}/${job && job.address}: ${e.message}`);
    return false;
  }
}

/** The real collaborators, required lazily: fulfillment requires THIS module. */
function realDeps() {
  const f = require("../fulfillment");
  const fmt = require("../channels/format");
  return {
    // ⚠️ THE POST'S OWN READ, retries included. A single bounded attempt is
    // abandoned at the GeckoTerminal slice long before the queue releases it,
    // and the answer it left behind is forgotten minutes before the next
    // scheduled look — so one attempt per look would re-ask for ever and never
    // once read a token only GeckoTerminal carries, which is the token this
    // exists for. The retries JOIN the request already in flight.
    readMarket: (chain, address) => f.readPostMarket(chain, address, "figures-repair"),
    keyMissingOf: require("../postFigures").keyMissingOf,
    listingPost: fmt.listingPost,
    trendingPost: fmt.trendingPost,
    replaceCaption: require("../channels/post").replaceCaption,
    recaption: require("./logoRepair").recaption,
    alert: (html) => log.alert(html),
  };
}

/**
 * Try ONE job. Returns
 *   { done, gained, still, edited, failed, coin, why }
 * `done` false means a hole that is ours is still open (or the figures were
 * readable and no post would take the edit) and the job should be rescheduled.
 */
async function attempt(job, deps) {
  const published = publishedOf(job.coin);
  let read;
  try {
    read = await deps.readMarket(job.chain, job.address);
  } catch (e) {
    return { done: false, why: `the market read threw (${e.message})` };
  }
  const live = read && read.live;
  // No evidence either way. A liquidity hole judged against NOTHING would read
  // as "not ours" (no pool is named) and close a job nobody had answered.
  if (!live) return { done: false, why: (read && read.why) || "no source answered" };

  // Holes only — a published figure is never restated. TWO layers say so, and
  // a mutation run shows each alone is behaviour-neutral while the other
  // stands: the merge keeps what was published, and only a GAINED field is
  // ever copied onto the card below. The test dies only with both removed.
  const merged = figures.mergeFigures(published, live);
  const gained = figures.FIELDS.filter((k) => !pos(published[k]) && pos(merged[k]));
  const still = deps.keyMissingOf(merged);
  const why = (read && read.why) || (still.length ? `an indexer answered and publishes no ${still.join(" or ")} for it` : null);
  if (!gained.length) return { done: !still.length, gained, still, edited: 0, failed: [], coin: job.coin, why };

  const coin = { ...job.coin };
  for (const k of gained) coin[COIN_KEY[k]] = merged[k];
  let edited = 0;
  const failed = [];
  for (const p of job.posts) {
    let r;
    try {
      const payload = p.tpl === "trending" ? deps.trendingPost(coin) : deps.listingPost(coin);
      r = await deps.replaceCaption(p.channel, { message_id: p.message_id, via: p.via, media: p.media }, payload, {
        // An edit with no keyboard removes the post's buttons; they go back on.
        buttons: require("../channels/postButtons").forCoin(coin),
      });
      // What the post says NOW — cut exactly as it was sent — so an artwork
      // repair queued for the same post re-sends this and not the old "TBA".
      if (r && r.ok && deps.recaption) await deps.recaption(p.channel, p.message_id, r.payload || payload);
    } catch (e) {
      r = { ok: false, why: e.message };
    }
    if (r && r.ok) edited++;
    else failed.push({ key: postKey(p), why: (r && r.why) || "edit refused" });
  }
  // ⚠️ THE FIGURES ARE ONLY "PUBLISHED" IF A POST TOOK THEM. Recording them on
  // the job after every edit failed would leave nothing to gain on the next
  // look, and a transient refusal (a flood wait, a 5xx) would become permanent.
  if (!edited) {
    return { done: false, gained: [], still, edited: 0, failed, coin: job.coin, why: `the figures are readable, but no post took the edit — ${failed[0].why}` };
  }
  return { done: !still.length, gained, still, edited, failed, coin, why };
}

let running = false;

/**
 * One pass over the due jobs. Never throws. `deps` is the test seam; nothing
 * in production passes it.
 */
async function runOnce({ now = Date.now(), deps } = {}) {
  if (running) return { skipped: true };
  running = true;
  const out = { due: 0, repaired: 0, rescheduled: 0, gaveUp: 0 };
  try {
    const d = deps || realDeps();
    const due = load().filter((j) => Number(j.nextAt) <= now);
    for (const job of due) {
      out.due++;
      // CLAIM before acting — see the header.
      await save(load().filter((j) => keyOf(j) !== keyOf(job)));
      let r;
      try {
        r = await attempt(job, d);
      } catch (e) {
        r = { done: false, why: e.message };
      }
      const sym = esc(ticker(job.sym));
      const where = `<code>${esc(job.chain)}/${esc(job.address)}</code>`;
      const filled = [...new Set([...(job.filled || []), ...(r.gained || [])])];
      const failed = { ...(job.failed || {}) };
      for (const f of r.failed || []) failed[f.key] = f.why;
      // A post that took a later edit is not "not edited".
      if (r.edited) for (const p of job.posts) if (!(r.failed || []).some((f) => f.key === postKey(p))) delete failed[postKey(p)];
      const notEdited = Object.entries(failed).map(([k, w]) => `${k}: ${w}`);
      const names = (ks) => ks.map((k) => LABEL[k] || k).join(" · ");
      const tries = (job.attempts || 0) + 1;

      if (r.done) {
        if (filled.length) {
          out.repaired++;
          log.info(`[figuresRepair] ${sym} ${job.chain}/${job.address}: the post(s) now carry ${names(filled)}`);
          d.alert(
            `📊✅ <b>Figures repaired</b> — ${esc(job.kind)} ${sym}\n${where}\n` +
              `${job.posts.length - notEdited.length}/${job.posts.length} channel post(s) now carry <b>${esc(names(filled))}</b>` +
              ` (after ${tries} re-read${tries === 1 ? "" : "s"}).` +
              (notEdited.length ? `\nNot edited: ${esc(notEdited.join("; ")).slice(0, 600)}` : "") +
              `\nThe X post, the group forward and the banner's own stat panel keep the original — none can be edited.`,
          );
        } else {
          log.info(`[figuresRepair] ${sym} ${job.chain}/${job.address}: nothing left to repair — ${r.why || "the remaining hole is not ours"}`);
        }
        continue;
      }

      if (tries >= DELAYS_MS.length) {
        out.gaveUp++;
        const still = (r.still && r.still.length ? r.still : figures.holes(publishedOf(r.coin || job.coin)).map((k) => LABEL[k])).join(" · ");
        log.warn(`[figuresRepair] ${sym} ${job.chain}/${job.address}: gave up after ${tries} re-reads — ${r.why}`);
        d.alert(
          `📊❌ <b>Figures repair gave up</b> — ${esc(job.kind)} ${sym}\n${where}\n` +
            `${tries} re-reads over ~${Math.round(DELAYS_MS.reduce((a, b) => a + b, 0) / 60000)} min, and ` +
            `${job.posts.length} channel post(s) still read TBA / — for <b>${esc(still || "a figure")}</b>.\n` +
            (filled.length ? `Filled on the way: ${esc(names(filled))}.\n` : "") +
            `Last reason: ${esc(r.why || "unknown")}\n` +
            (notEdited.length ? `Not edited: ${esc(notEdited.join("; ")).slice(0, 600)}\n` : "") +
            `Run <code>npm run post:check -- ${esc(job.chain)} ${esc(job.address)}</code> in bot/ on the box.`,
        );
        continue;
      }

      out.rescheduled++;
      const next = { ...job, coin: r.coin || job.coin, filled, failed, attempts: tries, nextAt: now + DELAYS_MS[tries], why: r.why || job.why };
      await save([...load().filter((j) => keyOf(j) !== keyOf(next)), next]);
      log.info(
        `[figuresRepair] ${sym} ${job.chain}/${job.address}: ` +
          (r.gained && r.gained.length ? `filled ${names(r.gained)}, ` : "") +
          `still open (${r.why}) — re-read ${tries + 1} in ${Math.round(DELAYS_MS[tries] / 1000)}s`,
      );
    }
  } catch (e) {
    log.warn(`[figuresRepair] pass failed: ${e.message}`);
  } finally {
    running = false;
  }
  return out;
}

function start() {
  if (!FIGURES_REPAIR_ENABLED) {
    log.info("[figuresRepair] off (FIGURES_REPAIR=0) — a post that went out reading TBA stays that way");
    return null;
  }
  const tick = () => runOnce().catch((e) => log.warn(`[figuresRepair] ${e.message}`));
  const boot = setTimeout(tick, BOOT_DELAY_MS);
  const iv = setInterval(tick, TICK_MS);
  if (boot.unref) boot.unref();
  if (iv.unref) iv.unref();
  log.info(
    `[figuresRepair] started — ${load().length} repair(s) queued; re-reads at ` +
      DELAYS_MS.map((m) => (m >= 3600_000 ? m / 3600_000 + "h" : m / 60_000 + "m")).join(", "),
  );
  return {
    stop() {
      clearTimeout(boot);
      clearInterval(iv);
    },
    runOnce,
  };
}

module.exports = { enqueue, runOnce, start, DELAYS_MS, FILE, MAX_JOBS, _attempt: attempt, _load: load, _reset: () => save([]) };
