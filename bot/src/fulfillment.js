// Central fulfilment — runs AFTER payment clears (from confirmPayHandler, and
// re-runnable by restart recovery). Everything here is best-effort past the
// store write: funds are already captured, so a failed post/tweet/DM must never
// throw the whole order back. The one hard step is the store write (create
// listing / book trending / book banner); if THAT throws, the order stays
// 'paid' for recovery.
const api = require("./api/dexvra");
const post = require("./channels/post");
const postButtons = require("./channels/postButtons");
const fmt = require("./channels/format");
const postids = require("./channels/postids");
const market = require("./marketdata");
const x = require("./twitter");
const menu = require("./handlers/menu");
const { SITE_URL, DEXVRA_API_BASE, CHANNELS, X_POST_TIMEOUT_MS,
  EMOJI_BUDGET_MS,
  CLIP_BUDGET_MS,
  MARKET_BUDGET_MS, X_TRENDING_ENABLED,
  POST_MARKET_TRIES, POST_MARKET_PAUSE_MS, POST_SNAPSHOT_MAX_AGE_MS,
  POST_LOGO_TRIES, POST_LOGO_PAUSE_MS, LOGO_REPAIR_ENABLED, FIGURES_REPAIR_ENABLED } = require("./config/constants");
const figures = require("./marketFigures");
const { tierAnnounces, tierLabel, listingBadge } = require("./config/packages");
const { fmtPrice, formatNumber } = require("./helpers/format");
const { isValidTicker, sanitizeTicker } = require("./helpers/ticker");
const { payloadArgs } = require("./helpers/message");
const premium = require("./premium");
const { chainOf } = require("./config/chains");
const assets = require("./assets");
const bannerRender = require("./bannerRender");
const bannerTemplate = require("./bannerTemplate");
const listingMotion = require("./listingMotion");
const trendingMotion = require("./trendingMotion"); // called as trendingMotion.render — a seam the tests can stub
const { bounded } = require("./helpers/bounded");
const { mediaPath } = require("./helpers/mediaUrl");
const dexbotSticker = require("./helpers/dexbotSticker");
// The MODULE, not a destructured fetchImage: tests replace it to keep the
// suite offline and to drive the refused-host path.
const safeImage = require("./helpers/safeImage");
const tokenEmoji = require("./tokenEmoji");
const tpl = require("./templates");
const postFigures = require("./postFigures");
const holes = require("./listingHoles");
const logoRepair = require("./services/logoRepair");
const figuresRepair = require("./services/figuresRepair");
const ponsChain = require("./ponsChain");
const log = require("./helpers/logger");

// Kinds whose animated clip is an EMPTY token template — the bot composites the token's
// logo + $ticker + name + price/MC onto it (same data as the still artwork). Ad/pump/
// rank-up clips are generic/advertiser media and are sent as-is.
const BANNER_FILL_KINDS = new Set(["listing", "trending"]);

/**
 * How a channel post reads the market — DEXSCREENER FIRST.
 *
 * ⚠️ "Market cap: TBA · Price: TBA" WENT OUT TO 12,528 SUBSCRIBERS over a token
 * the site was pricing at $0.001004 on a $950.2K cap in the same minute. Nothing
 * was down: `fetchMarket` is GT-FIRST, `fetchGT` waits on
 * `gtSlot(PRIO_BACKGROUND)` — the shared GeckoTerminal queue, which has NO
 * DEADLINE OF ITS OWN and sits behind every timer job on the box at 5 releases a
 * minute — and the MARKET_BUDGET_MS bound below then fired with DexScreener
 * NEVER ASKED. The listing form paid for this exact shape one module over
 * ("bot tidak merespon untuk paket listing setelah di minta drop ca"); a paid
 * announcement is the same defect on the surface a customer screenshots.
 *
 * The post renders exactly three market figures — price, market cap and
 * liquidity (`coinVars` in channels/format.js) — and DexScreener publishes all
 * three for free, off a per-IP budget nothing else here competes for. So this
 * is the CHEAP read: `need` names the fields, DexScreener answers only when it
 * has all of them, and anything short of that falls through to GeckoTerminal
 * exactly as before with its answer REUSED rather than re-asked.
 *
 * It is an ORDER, never a second reader — same two sources, same merge, one
 * different sequence. A third private idea of "is GeckoTerminal up" is what
 * this repo keeps paying for.
 */
const POST_MARKET = {
  cheap: true,
  need: ["priceUsd", "mcap", "liq"],
  // ⚠️ SAYING WE ARE ON A CLOCK is what keeps the launchpad reachable. Without
  // it the GeckoTerminal stage has no deadline of its own — it queues on
  // gtSlot(PRIO_BACKGROUND) behind every timer job — and it spent this whole
  // budget on `$GG`, so pump.fun (which HAS that token's price) was never
  // asked and the post published TBA. `fetchMarket` reserves the remainder for
  // the pad and the curve contract.
  budgetMs: MARKET_BUDGET_MS,
  // ⚠️ AND IT IS NOT A TIMER JOB. For a token DexScreener does not carry (a
  // PancakeSwap Infinity or other v4-style pool) GeckoTerminal is the post's
  // ONLY source, and at background priority that request stood behind every
  // pipeline on the box in a queue released once every twelve seconds — `$FID`
  // went out as "Market cap: TBA · Price: TBA" over a token GT was pricing.
  // Front of the queue, and the retries join the one request rather than
  // queueing three (marketdata.fetchGT).
  urgent: true,
};

/**
 * The post's market read, bounded — AND THE REASON IT COULD NOT ANSWER.
 *
 * Two call sites read this (a listing and a trending slot) and both had their
 * own copy, which is how the listing half of a rule ends up fixed and the
 * trending half does not. It exists mainly for the `why`: `fetchMarket`
 * collapses "the sources refused us" and "this token has no pool" into one
 * `null`, and the bound above it collapses "the queue was long" into the same
 * one again — so without capturing it here, the watch below could only ever
 * report that a figure was missing and never which of the three silences it
 * was. That distinction is the whole diagnosis.
 */
/**
 * Fill a BLANK `input.logoUrl` from the market record's own logo — which, for a
 * token still on its launchpad curve, is the contract's `logo()` rewritten to a
 * gateway url by ponsChain.httpsLogo. Returns whether it did. PURE, so the rule
 * is tested by being called:
 *   · never over a logo the buyer uploaded (p.logoFileId → an /api/media url)
 *     or typed — that is their decision, and this repo demotes rather than
 *     overrides on every surface that carries somebody's money;
 *   · https only — the site's LOGO_RE refuses anything else, and refusing the
 *     WHOLE listing over its picture is the failure this file already names.
 */
function adoptChainLogo(input, live) {
  if (!input || input.logoUrl) return false;
  const url = live && typeof live.logoUrl === "string" ? live.logoUrl.trim() : "";
  if (!/^https:\/\/[^\s"'<>]+$/i.test(url)) return false;
  input.logoUrl = url;
  return true;
}

/**
 * FULFILMENT'S FINAL LOOK at the token's own metadata — immediately before the
 * row is created, beside the market read.
 *
 * "bagaimana agar masalah ini tidak terjadi lgi", asked over $KVR: the review
 * card came back "Logo: not set · Website: not set · X: not set", and the same
 * lookup on the box minutes later prefilled every one of them from the mint's
 * own metadata. The miss was a minute (an RPC refusing this box, a CID no
 * gateway held yet), and the review card's second look only helps a buyer who
 * is still reading it. One who confirms inside four seconds, or whose second
 * look met the same refusing RPC, went on to PAY for a listing born blank — and
 * the paid post happens once.
 *
 *   · The SAME lookup the form makes (config/autofill INFO_OPTS — the
 *     listing form, `launchpads:check` and this ask one question), filling
 *     holes by the SAME rule (listingHoles.additions), honouring what the buyer
 *     REMOVED at `/skip` (`p.autofill`, recorded by the form).
 *   · Only where the source that misses for a minute is asked at all
 *     (`solanaMeta.covers`), and only when the row has a hole. A paid listing
 *     is a few events an hour, so this is one bounded read per order.
 *   · Bounded (AUTOFILL_MAX_MS) and started beside the market read, so on a
 *     healthy box it costs no wall clock at all.
 *   · `unread` says whether the CHAIN could be asked — the difference between
 *     "the creator published nothing" (not a fault) and "we could not read it"
 *     (ours), which the watch below turns into a page.
 *
 * Returns null when not applicable; never throws.
 */
const _finalLook = {
  fetchTokenInfo: (chain, address, opts) => require("./discovery").fetchTokenInfo(chain, address, opts),
  meta: () => require("./solanaMeta"),
};
async function finalLook(input, p) {
  try {
    const meta = _finalLook.meta();
    if (!input || !meta.covers(input.chain)) return null;
    // The form found the market data was about ANOTHER token; a final look
    // through the same lookup would refill that token's logo and links.
    if (p && p.identityConflict) return null;
    const auto = (p && p.autofill) || {};
    const form = { ...input, logoFileId: p && p.logoFileId };
    if (!holes.hasHoles(form, auto)) return null;
    const { AUTOFILL_MAX_MS, INFO_OPTS } = require("./config/autofill");
    const info = await bounded(
      Promise.resolve()
        .then(() => _finalLook.fetchTokenInfo(input.chain, input.address, INFO_OPTS))
        .catch(() => null),
      AUTOFILL_MAX_MS,
      () => null,
    );
    const settled = meta.settled(input.address);
    return {
      info,
      unread: settled ? null : meta.lastWhy(input.address) || `no answer within ${AUTOFILL_MAX_MS}ms`,
    };
  } catch (e) {
    log.warn(`[fulfil] final look for ${input && input.chain}/${input && input.address}: ${e.message}`);
    return null;
  }
}

/**
 * Apply a final look to the listing input, holes only. Returns the names of the
 * fields it filled. A logo the buyer UPLOADED (p.logoFileId) is never replaced
 * — by the time this runs it has become an /api/media url on `input.logoUrl`.
 */
function applyFinalLook(input, p, look) {
  if (!look || !look.info) return [];
  const auto = (p && p.autofill) || {};
  const add = holes.additions({ ...input, logoFileId: p && p.logoFileId }, look.info, auto);
  Object.assign(input, add);
  return Object.keys(add);
}

/**
 * The post's market read — ASKED AGAIN while a figure is a hole, then topped up
 * from the listing form's own reading.
 *
 * ⚠️ $SFX (Safix, Robinhood, Uniswap v4) WENT OUT AS "Market cap: TBA · Price:
 * TBA" to 12,445 subscribers while DexScreener carried it at a $1.0M cap on $85K
 * of liquidity and dexvra.io priced it in the same minute. Every source was up;
 * the post simply had ONE bounded attempt, and a single refused request (this
 * box's DexScreener budget is shared with the pump checker, the trending
 * promoter and the buy bot) or a GeckoTerminal queue that did not clear inside
 * MARKET_BUDGET_MS was the entire announcement. A paid post is not a timer job:
 * it happens once, and a hole in it is permanent.
 *
 *   1. Re-asked up to POST_MARKET_TRIES times, POST_MARKET_PAUSE_MS apart, ONLY
 *      while `marketFigures.needsAnotherRead` says a figure is still missing —
 *      a healthy token pays exactly one read, as before. Each attempt keeps its
 *      own MARKET_BUDGET_MS bound, and a later attempt only ever FILLS holes.
 *   2. Whatever is still missing is taken from `snapshot` — the figures the
 *      listing FORM read when the contract was pasted, minutes earlier — while
 *      it is younger than POST_SNAPSHOT_MAX_AGE_MS. It is a real reading of the
 *      same token, and it was being thrown away.
 *   3. Only then does a hole publish as TBA / —.
 *
 * The WHY is the FIRST reason, never the last — a later attempt answering "the
 * reader is parked" must not bury the 503 that parked it (the rule `solana.js`
 * states for its host list). And a read that ended PRICED carries none: a stale
 * sentence beside a real number is the two-cells-disagreeing defect.
 */
async function readPostMarket(chain, address, label, opts = {}) {
  const tries = Number.isFinite(opts.tries) ? Math.max(1, Math.round(opts.tries)) : POST_MARKET_TRIES;
  const pauseMs = Number.isFinite(opts.pauseMs) ? Math.max(0, opts.pauseMs) : POST_MARKET_PAUSE_MS;
  let live = null;
  let why = null;
  let attempts = 0;
  while (attempts < tries) {
    // ⚠️ NOT unref'd: the order is waiting on this pause, and an unref'd timer
    // does not hold the event loop open — the `bounded` rule, one line over.
    if (attempts) await new Promise((r) => setTimeout(r, pauseMs));
    attempts++;
    const r = await readMarketOnce(chain, address, label);
    live = figures.mergeFigures(live, r.live);
    if (!why && r.why) why = r.why;
    if (!figures.needsAnotherRead(live)) break;
  }
  if (attempts > 1) {
    const still = figures.holes(live);
    log.info(
      `[fulfil] ${label} ${chain}/${address}: market read took ${attempts} attempt(s)` +
        (still.length ? ` — still missing ${still.join(", ")}` : " — every figure in hand"),
    );
  }
  let from = null;
  const snap = figures.usableSnapshot(opts.snapshot, Date.now(), POST_SNAPSHOT_MAX_AGE_MS);
  if (snap) {
    const before = figures.holes(live);
    const filled = before.filter((k) => snap[k] > 0);
    if (filled.length) {
      live = figures.mergeFigures(live, snap);
      from = "form";
      // WARN, not info: every live attempt failed on these, and an operator
      // reading the post should be able to learn which figure is minutes old.
      log.warn(
        `[fulfil] ${label} ${chain}/${address}: live read missing ${filled.join(", ")} after ${attempts} attempt(s)` +
          ` — published the listing form's reading from ${Math.round((Date.now() - snap.at) / 60_000)} min ago` +
          (why ? ` (live: ${why})` : ""),
      );
    }
  }
  if (live && Number(live.priceUsd) > 0) why = null;
  return { live, why, attempts, from };
}

/** ONE bounded attempt — `readPostMarket` is the caller that retries it. */
async function readMarketOnce(chain, address, label) {
  let why = null;
  const live = await bounded(
    market.fetchMarket(chain, address, POST_MARKET).catch((e) => {
      why = `the market read threw (${e.message})`;
      return null;
    }),
    MARKET_BUDGET_MS,
    () => {
      why = `the market read passed ${MARKET_BUDGET_MS}ms — the shared GeckoTerminal queue`;
      log.warn(`[fulfil] market read passed ${MARKET_BUDGET_MS}ms (GT queue) — ${label} without live price/mcap`);
      return null;
    },
  );
  // A record that ANSWERED without a price says why — for a curve token the
  // chain read carries the ETH/USD ladder's refusals (marketdata.mergeCurve →
  // ponsChain.toInfo → /api/pons `marketWhy`). Without this the post watch
  // reported "an indexer answered and publishes no price" over a price the
  // chain had answered in ETH and nobody could turn into dollars.
  if (!why && live && live.priceUsd == null && live.marketWhy) why = String(live.marketWhy);
  // …and a chain read that could not be MADE says so too. Its `ok:false`
  // reasons — the site answered 503, the reader is parked, the socket refused
  // — stopped at log.debug in marketdata.fillFromChain, so a post publishing
  // TBA over a parked reader was reported as "neither indexer returned
  // anything": a failure of ours rendered as a fact about the token.
  if (!why && (!live || live.priceUsd == null)) {
    const chainWhy = ponsChain.lastWhy(chain, address);
    if (chainWhy) why = `the chain read failed — ${chainWhy}`;
  }
  return { live, why };
}

/** Public t.me link to a specific post in a @username channel. */
function tmeLink(channel, msgId) {
  return `https://t.me/${String(channel).replace(/^@/, "")}/${msgId}`;
}

async function downloadFile(telegram, fileId) {
  try {
    const link = await telegram.getFileLink(fileId);
    const res = await fetch(link.href || String(link), { signal: AbortSignal.timeout(15000) });
    if (!res.ok) return null;
    return Buffer.from(await res.arrayBuffer());
  } catch (e) {
    log.debug(`[fulfil] file download: ${e.message}`);
    return null;
  }
}

// the buyer's chat, as dm() reaches it: the chat the order was paid from, else the buyer
const buyerChat = (ctx) => (ctx && ctx.chat && ctx.chat.id) || (ctx && ctx.from && ctx.from.id) || null;

async function dm(ctx, payload, keyboard) {
  const { text, extra: base } = payloadArgs(payload, false);
  const extra = { ...base, ...(keyboard || {}) };
  try {
    if (typeof ctx.reply === "function") return await ctx.reply(text, extra);
    return await ctx.telegram.sendMessage(ctx.from.id, text, extra);
  } catch (e) {
    log.debug(`[fulfil] DM buyer: ${e.message}`);
    return null;
  }
}

/** Public photo source for a channel post: the Telegram file_id (best) else a
 *  publicly reachable logo URL (never the internal localhost media URL). */
function photoSource(logoFileId, logoUrl) {
  if (logoFileId) return logoFileId;
  if (!logoUrl) return null;
  // ⚠️ TELEGRAM FETCHES THIS URL ITSELF, so it gets the same gateway failover
  // and the same allowlist the site gives a browser — and the PUBLIC origin,
  // not DEXVRA_API_BASE, because localhost:3005 is not a place Telegram can
  // reach. Handing it a bare ipfs.io url is the defect above on the one path
  // where the fallback is no picture at all.
  // Our own upload, in either spelling, on the PUBLIC origin — Telegram fetches
  // this, and `127.0.0.1:3005` is not a place it can reach.
  const own = mediaPath(logoUrl);
  if (own) return `${SITE_URL}${own}`;
  if (logoUrl.startsWith("http")) return proxiedLogo(SITE_URL, logoUrl);
  return `${SITE_URL}${logoUrl}`; // /api/media/... → public dexvra.io URL
}

function coinFrom(row, live) {
  return {
    name: row.name,
    symbol: row.sym || row.symbol,
    chain: row.chain,
    address: row.address,
    tier: row.tier,
    overview: row.overview || null,
    price: live && live.priceUsd,
    mcap: live && live.mcap,
    liq: live && live.liq,
    links: { website: row.website, twitter: row.twitter, telegram: row.telegram },
    siteUrl: `${SITE_URL}/token/${row.chain}/${row.address}`,
  };
}

/**
 * A token logo as bytes, THROUGH THE SITE'S OWN IMAGE PROXY.
 *
 * ⚠️ THE BANNER DREW THE DEXVRA DIAMOND OVER A TOKEN WHOSE ARTWORK WE HAD.
 * This used to `fetch(logoUrl)` raw, and a Pons launch pins its picture on
 * IPFS: `ponsChain.httpsLogo` rewrites `ipfs://<cid>` to ONE hardcoded gateway
 * (`PONS_IPFS_GATEWAY`, ipfs.io), so a gateway that has not pinned that CID
 * answers 404, this returned null, and the fallback artwork shipped to 12,523
 * subscribers — silently, because the `catch` said nothing at all.
 *
 * That is this repo's oldest rule ("never one hardcoded host") and its most
 * expensive one ("a guard is only honest while it measures the stack the
 * caller actually uses") in the same three lines. `/api/logo` is the ONE owner
 * of "can this url be rendered": it extracts the CID and FAILS OVER across
 * `IPFS_GATEWAYS` (a CID is the hash of the bytes, so a 404 is a fact about the
 * gateway and not about the artwork), it re-checks every redirect hop, it
 * refuses a 200 carrying HTML, and it carries the hotlink allowlist. Going
 * around it meant the site could draw a logo the channel could not — and
 * fixing the gateway list for the website, which this repo has already done,
 * bought the banners nothing.
 *
 * It is asked over `DEXVRA_API_BASE` (localhost) because WE are the one
 * fetching: same box, no public round trip. `photoSource` needs the public
 * origin instead, because Telegram fetches that one.
 */
const hostOf = (u) => {
  try {
    return new URL(u).hostname;
  } catch {
    return "its host";
  }
};

function proxiedLogo(base, logoUrl) {
  return `${base}/api/logo?u=${encodeURIComponent(logoUrl)}`;
}

/**
 * How long the bot waits on its own image proxy — LONGER THAN THE PROXY'S OWN
 * BUDGET, and that ordering is the whole point.
 *
 * ⚠️ THIS WAS 12s AGAINST A ROUTE THAT COULD TAKE 15s OR MORE. `/api/logo`
 * fails over across three IPFS gateways at 5s each and follows redirects inside
 * each one, and its `deadline` only ever gated STARTING another gateway — so a
 * proxy doing exactly what it was written to do outlasted this timeout, the
 * fetch below recorded `reached: false`, and the "only an UNREACHABLE proxy
 * falls through" branch then went and fetched the raw single-gateway url. The
 * one thing routing through the proxy exists to replace, reinstated by a
 * mismatch between two numbers nobody had compared.
 *
 * It is the same shape as the curve read being fourth in an 8s queue: a budget
 * that is smaller than the work it is waiting on turns a fix into a no-op.
 * `logoProxy.test.js` asserts this stays the larger of the two.
 */
const LOGO_PROXY_MS = 15_000;

/**
 * The facts behind a logo fetch — `{bytes, reached, status, why, via, source}`.
 *
 * `fetchLogoUrl` below is this with everything but the bytes thrown away, and
 * fulfilment's behaviour is byte-identical through it. The X form exists
 * because the WATCH and the CHECK need the rest: `why` is the proxy's own
 * per-gateway reason (x-logo-why), `via` which gateway served it and how fast
 * (x-logo-via), `source` whether it was our own upload, the proxy, or a raw
 * fallback. "A value nobody can read is the same as no value" — and until now
 * the only reader of x-logo-why in the repo was logos:check.
 */
async function fetchLogoUrlX(logoUrl, opts = {}) {
  const none = { bytes: null, reached: false, status: 0, why: null, via: null, source: null };
  if (!logoUrl) return none;
  // An upload is our own file on our own disk — nothing to fail over to, no
  // third-party host to vouch for, and no public round trip: it is read over
  // DEXVRA_API_BASE (localhost), not SITE_URL. ⚠️ In EITHER spelling — the
  // absolute `http://127.0.0.1:3005/api/media/…` the old uploader stored is
  // ours too, and sending it to the proxy is how a banner lost artwork sitting
  // on this machine while the warn blamed "no gateway". See helpers/mediaUrl.
  const own = mediaPath(logoUrl);
  if (own) return { ...(await readImage(`${DEXVRA_API_BASE}${own}`)), source: "upload" };
  if (!logoUrl.startsWith("http")) return { ...(await readImage(`${SITE_URL}${logoUrl}`)), source: "upload" };

  const viaProxy = await readImage(proxiedLogo(DEXVRA_API_BASE, logoUrl), LOGO_PROXY_MS);
  if (viaProxy.bytes) return { ...viaProxy, source: "proxy" };
  // ⚠️ A REFUSAL BY OUR OWN ALLOWLIST IS FETCHED THROUGH THE GUARD — never raw.
  //
  // `$W` (Wormhole Token, Solana) was free-listed drawing the Dexvra mark over
  // `https://wormhole.com/token.png`, the project's OWN file: the proxy answers
  // 400 for a host missing from its allowlist, and this used to stop there on
  // the reasoning that drawing it would put a picture in the channel the
  // token's own page cannot show. That reasoning was about a url nobody would
  // ever COPY. Every caller that draws a post now pins the bytes it drew from
  // to /api/media (pinLogo, logoRepair, services/listingLogo), so the token's
  // page renders the very same copy — and the allowlist's real job, keeping the
  // PUBLIC route from being anyone's image proxy, is untouched: that route
  // still refuses. helpers/safeImage is what makes fetching a creator-typed url
  // safe (https only, public addresses only, every redirect re-checked, image
  // bytes only). A raw `fetch(logoUrl)` is still never made for a refusal.
  let guarded = null;
  if (viaProxy.reached && postFigures.artFailure(viaProxy).cls === "refused-by-us") {
    guarded = await safeImage.fetchImage(logoUrl).catch((e) => ({ bytes: null, why: e && e.message ? e.message : String(e), flaky: true }));
    if (guarded && guarded.bytes) {
      return {
        bytes: guarded.bytes, reached: true, status: 200, why: null, ext: guarded.ext, mime: guarded.mime,
        via: `${hostOf(logoUrl)} (direct, guarded)`, source: "guarded",
      };
    }
  }
  // Only the proxy being UNREACHABLE falls through to a plain read — a web app
  // mid-deploy must not cost every listing its artwork, and a direct read is
  // exactly what this function did before.
  //
  // `reached` travels back with the bytes rather than living in a module-level
  // flag: several logos are fetched concurrently here (a listing and its
  // trending slot), and a shared "was the proxy up" variable would be read by
  // whichever call happened to look after somebody else's write.
  const direct = viaProxy.reached ? { bytes: null } : await readImage(logoUrl);
  if (direct.bytes) return { ...direct, source: "direct" };
  if (!direct.bytes) {
    // Never silent again — and never one sentence for two facts. A proxy that
    // ANSWERED means no gateway had this CID as an image, which is about the
    // artwork; a proxy that could not be reached is about the web app, and
    // sending an operator to hunt a dead logo for a stopped site is the
    // wrong-layer diagnosis this file keeps paying for.
    // The proxy's own per-gateway verdict travels on the line, or a 400 from
    // our allowlist and a CID nobody has pinned read as the same event.
    const detail =
      (viaProxy.why ? ` — ${viaProxy.why}` : viaProxy.status ? ` — proxy answered HTTP ${viaProxy.status}` : "") +
      (guarded && guarded.why ? ` (its own host, fetched directly: ${guarded.why})` : "");
    // `quiet` is for a caller PROBING candidates (services/listingLogo): one
    // url failing there is not a banner falling back, and this line mirrors to
    // the ops channel.
    if (!opts.quiet) log.warn(
      viaProxy.reached
        ? `[fulfil] logo unusable${detail}; banner falls back to the Dexvra mark: ${logoUrl}`
        : `[fulfil] logo unreadable — /api/logo did not answer in ${LOGO_PROXY_MS}ms (is the web app up?), banner falls back to the Dexvra mark: ${logoUrl}`,
    );
  }
  // The proxy's facts travel back — reached/status/why are ITS answer; the raw
  // fallback that also failed adds nothing an operator can act on. The guarded
  // fetch's verdict rides beside them, because "its own host is down" and "its
  // own host is not serving an image" decide whether asking again can help.
  return {
    ...viaProxy, bytes: null, source: viaProxy.reached ? "proxy" : "direct",
    guardedWhy: guarded ? guarded.why || null : null, guardedFlaky: guarded ? !!guarded.flaky : false,
  };
}

/**
 * THE ARTWORK, FETCHED WHILE THE BUYER IS STILL ON THE REVIEW CARD.
 *
 * ⚠️ `$DLYN` (DUALYNE, Pons, Robinhood) went out as an Xpress Listing to 12,436
 * subscribers drawing the Dexvra mark, while ponsfamily.com rendered its logo
 * in the same minute. The url was known MINUTES before the post — the review
 * card shows it — and nothing asked for the bytes until the one moment that
 * could not wait: after payment, with the buyer's receipt queued behind it, on
 * a fresh IPFS CID that no public gateway had cached yet. Whether that first
 * cold fetch finished inside the proxy's budget decided the artwork of a paid
 * post, which is the `$GG` flip one feature over.
 *
 * `warmLogo` starts the fetch the moment the form holds an external logo url
 * and keeps the BYTES; the post asks `fetchLogoUrlWarm`, which answers from
 * that copy (or joins the fetch still in flight) and only fetches fresh when
 * there is nothing warm. A warm that FAILED is forgotten rather than cached:
 * it is not a verdict, and the post's own fetch then lands on gateways that
 * have already started resolving the CID.
 *
 * Bounded — a paste nobody pays for must not grow this without end — and
 * short-lived, because a logo url is not a permanent fact about its bytes
 * (only a CID is, and even then the pin is what makes it permanent).
 */
const WARM_TTL_MS = 30 * 60_000;
const WARM_MAX = 16;
const warmed = new Map(); // url → { at, p, res }

function warmLogo(logoUrl) {
  const url = typeof logoUrl === "string" ? logoUrl.trim() : "";
  // Our own upload needs no warming: it is a file on this disk.
  if (!/^https?:\/\//i.test(url) || mediaPath(url)) return false;
  const hit = warmed.get(url);
  if (hit && (hit.res === null || Date.now() - hit.at < WARM_TTL_MS)) return false; // in flight, or warm
  const entry = { at: Date.now(), p: null, res: null };
  entry.p = fetchLogoUrlX(url)
    .then((r) => {
      if (r && r.bytes) {
        entry.res = r;
        log.info(`[fulfil] logo warmed before payment (${r.bytes.length} bytes${r.via ? ` via ${r.via}` : ""}): ${url}`);
      } else if (warmed.get(url) === entry) {
        // Not a verdict — the post fetches again. Its reason is logged there.
        warmed.delete(url);
      }
      return r;
    })
    .catch(() => {
      if (warmed.get(url) === entry) warmed.delete(url);
      return null;
    });
  warmed.delete(url);
  warmed.set(url, entry);
  // Maps iterate in insertion order, so the first key is the oldest.
  while (warmed.size > WARM_MAX) warmed.delete(warmed.keys().next().value);
  return true;
}

/** fetchLogoUrlX, answered from a warm copy when there is one. */
async function fetchLogoUrlWarm(logoUrl) {
  const hit = logoUrl ? warmed.get(logoUrl) : null;
  if (hit && Date.now() - hit.at < WARM_TTL_MS) {
    // Joining a fetch still in flight is strictly better than starting a
    // second one against the same cold gateway.
    const r = hit.res || (await hit.p);
    if (r && r.bytes) return r;
  }
  return fetchLogoUrlX(logoUrl);
}

/** The bytes and nothing else — see fetchLogoUrlX. */
async function fetchLogoUrl(logoUrl) {
  return (await fetchLogoUrlX(logoUrl)).bytes;
}

/**
 * THE ARTWORK, ASKED AGAIN — across every url the token is known by, and more
 * than once.
 *
 * "saya ingin setiap listing token harus ada logonya jika punya logo". `$DLYN`
 * went out drawing the Dexvra mark because ONE fetch of ONE url was the whole
 * post: a cold CID that did not resolve inside the proxy's budget, with the
 * chain record's own logo sitting unasked beside it and nothing that would try
 * again three seconds later, when every gateway it had just asked was already
 * resolving the CID. The market read learnt this for the figures (`$SFX`,
 * `readPostMarket`); the artwork is the other half of the same promise.
 *
 *   · `candidates` in order of authority — the row's own logo first (the buyer
 *     uploaded or typed it, or it was adopted into the row), then the chain
 *     record's. De-duplicated; blanks dropped. The FIRST candidate's failure is
 *     what is reported, because that is the url the row actually carries.
 *   · Up to POST_LOGO_TRIES passes, POST_LOGO_PAUSE_MS apart, and ONLY while
 *     some failure was FLAKY (`postFigures.artFailure`): a directory CID or an
 *     allowlist refusal answers identically on the second pass, and waiting
 *     on it would cost every such post the pause for nothing.
 *   · The first pass reads through the warm copy, so the review card's early
 *     fetch still pays off.
 *
 * Returns fetchLogoUrlX's shape plus `url` (which candidate loaded) and
 * `passes` (how many were spent). Never throws.
 */
const FLAKY_ART = new Set(["no-gateway-had-it", "gateway-refusing", "web-app"]);
async function readArtwork(candidates, opts = {}) {
  const urls = [];
  for (const u of candidates || []) {
    const v = typeof u === "string" ? u.trim() : "";
    // A fetchable url only: an `ipfs://` here would be read as a path on our
    // own site. The chain record already carries the gateway-rewritten form.
    if (v && (/^https?:\/\//i.test(v) || v.startsWith("/")) && !urls.includes(v)) urls.push(v);
  }
  const none = { bytes: null, reached: false, status: 0, why: null, via: null, source: null, url: null, passes: 0 };
  if (!urls.length) return none;
  const tries = Number.isFinite(opts.tries) ? Math.max(1, Math.round(opts.tries)) : POST_LOGO_TRIES;
  const pauseMs = Number.isFinite(opts.pauseMs) ? Math.max(0, opts.pauseMs) : POST_LOGO_PAUSE_MS;
  const fetchOne = opts.fetch || ((url, pass) => (pass === 0 ? fetchLogoUrlWarm(url) : fetchLogoUrlX(url)));
  let first = null;
  for (let pass = 0; pass < tries; pass++) {
    if (pass > 0 && pauseMs) await new Promise((r) => setTimeout(r, pauseMs));
    let flaky = false;
    for (const url of urls) {
      let r;
      try {
        r = await fetchOne(url, pass);
      } catch (e) {
        r = { bytes: null, reached: false, status: 0, why: e && e.message ? e.message : String(e) };
      }
      if (r && r.bytes) {
        if (pass > 0 || url !== urls[0]) {
          log.info(`[fulfil] logo loaded on pass ${pass + 1}${url !== urls[0] ? " from the chain record's url" : ""}: ${url}`);
        }
        return { ...r, url, passes: pass + 1 };
      }
      if (!first || url === urls[0]) first = { ...(r || {}), url };
      if (FLAKY_ART.has(postFigures.artFailure(r || {}).cls)) flaky = true;
    }
    if (!flaky) return { ...none, ...first, bytes: null, url: null, passes: pass + 1 };
  }
  return { ...none, ...first, bytes: null, url: null, passes: tries };
}

/**
 * PIN THE ARTWORK: upload the bytes a post just verified to /api/media and
 * point the row at our own copy, so no later render asks a gateway for it.
 *
 * ⚠️ THIS IS WHAT ENDS "mengapa selalu seperti ini". $GG's picture was a link
 * to a public IPFS gateway; whether that gateway had the CID cached changed
 * hour by hour, and the same code loaded it on two deploys and failed on two.
 * A logo that has loaded ONCE is bytes in hand — the bot already owns both
 * primitives (api.uploadImage → data/uploads → /api/media; an authenticated
 * store write), and every consumer already understands the upload shape.
 *
 * Returns the url THIS post should render from: the pinned copy, or the
 * original when nothing was pinned. BEST-EFFORT and BOUNDED: a pin may never
 * cost a paid post, so a refused CAS, a failed upload, an SVG the upload route
 * declines, or a hang past PIN_LOGO_MS all return the original url — and a
 * late completion still lands in the store for the next post.
 *
 * The write on the site is a compare-and-swap (applyPinnedLogo): if an admin
 * changed the logo between this fetch and this pin, their decision wins and
 * `pinned:false` comes back, which is logged and not an error.
 */
const PIN_LOGO_MS = 4_000;
async function pinLogo(row, logoUrl, bytes) {
  if (!logoUrl || !bytes) return logoUrl;
  if (mediaPath(logoUrl)) return logoUrl; // already ours, in either spelling
  if (!/^https?:\/\//i.test(logoUrl)) return logoUrl;
  const work = (async () => {
    const toUrl = await api.uploadImage(bytes, "logo.png", "image/png");
    if (!toUrl) return logoUrl;
    const pinned = await api.pinLogo({ chain: row.chain, address: row.address, fromUrl: logoUrl, toUrl });
    if (pinned) {
      log.info(`[fulfil] logo pinned to our disk: ${row.chain}/${row.address} ${logoUrl} → ${toUrl}`);
      return toUrl;
    }
    log.info(`[fulfil] logo pin skipped — the row no longer holds that url: ${row.chain}/${row.address}`);
    return logoUrl;
  })().catch((e) => {
    // An SVG or an unsniffable file is declined by the upload route; a dead
    // site refuses the call. Neither may cost the post — the original url is
    // exactly what it would have rendered from before this existed.
    log.info(`[fulfil] logo pin declined — ${e && e.message ? e.message : e}; rendering from ${logoUrl}`);
    return logoUrl;
  });
  return bounded(work, PIN_LOGO_MS, () => {
    log.warn(`[fulfil] logo pin passed ${PIN_LOGO_MS}ms — rendering this post from ${logoUrl}; a late pin still lands for the next one`);
    return logoUrl;
  });
}

/** `{bytes, reached, status, why, via}` — `reached` is whether the HOST answered
 *  at all, which is a different fact from whether it gave us an image. */
async function readImage(url, timeoutMs = 12000) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    // ⚠️ NEVER DISCARD THE REASON. /api/logo goes to the trouble of naming the
    // per-gateway outcome on `x-logo-why` (HTTP 404 · served text/html · no
    // answer) precisely so this side can say WHICH refusal it was — and this
    // function threw it away, so an allowlist 400, a directory listing, a dead
    // gateway and a Next process on a replaced build all printed "no gateway
    // served it as an image". Three lenses found it independently.
    const hdr = (k) => (typeof r.headers?.get === "function" ? r.headers.get(k) : null) || null;
    if (!r.ok) return { bytes: null, reached: true, status: r.status, why: hdr("x-logo-why"), via: null };
    return { bytes: Buffer.from(await r.arrayBuffer()), reached: true, status: r.status, why: null, via: hdr("x-logo-via") };
  } catch {
    return { bytes: null, reached: false, status: 0, why: null, via: null };
  }
}

/** Values the dynamic banner renderer needs. */
function bannerCoinOf(row, live) {
  return {
    symbol: row.sym || row.symbol,
    name: row.name,
    chain: String(chainOf(row.chain) ? chainOf(row.chain).label : row.chain).toUpperCase(),
    ...bannerFigures(live),
    links: { website: row.website, twitter: row.twitter, telegram: row.telegram },
  };
}

/** The three figures the listing artwork prints, from a market record — the
 *  ONE spelling of them. The auto-lister's free listings went through a copy
 *  that used toPrecision(4), which prints "$4.751e-7" for a pump.fun curve
 *  price and "$1.235e+4" for a token over $10k, and full-digit caps
 *  ("$2,410,000,000") where a paid listing prints "$2.4B": the same token
 *  reading two ways on two posts. A missing depth is LEFT OUT (null), never
 *  drawn as $0; a missing price is "TBA", which the clip drops. */
function bannerFigures(live) {
  return {
    price: live && live.priceUsd > 0 ? fmtPrice(live.priceUsd) : "TBA",
    mcap: live && live.mcap > 0 ? "$" + formatNumber(live.mcap) : null,
    liq: live && live.liq > 0 ? "$" + formatNumber(live.liq) : null,
  };
}

/** Post media, best first: admin-uploaded template ARTWORK (fourtis-style,
 *  logo composited into the design) → dynamic per-token banner → static
 *  banner → token logo. */
async function postMedia(kind, bannerCoin, logoBuffer, logoFileId, logoUrl, badge, opts = {}) {
  // Self-fetch the logo from its URL when no buffer was passed, so background
  // callers (rank-up, pump) get the token logo composited into the artwork too.
  if (!logoBuffer && logoUrl) logoBuffer = await fetchLogoUrl(logoUrl).catch(() => null);
  // Admin-bot toggle (persisted) with POST_BANNERS env as the default.
  if (bannerTemplate.postingEnabled()) {
    // A LISTING gets the premium motion piece first ("gif listing lebih bagus
    // premium dari gif sebelumnya"): drawn in code, with the token's own logo
    // on a 3D coin, so the token is PART of the motion rather than a still
    // pasted over the admin's clip. ⚠️ Bounded like every clip here — it sits
    // between a buyer's payment and their post — and a render that fails or
    // runs out of time continues down the ladder exactly as before (the admin
    // clip, then the still). LISTING_MOTION=0 switches it off.
    //
    // A TRENDING post gets its own: the "Blue Flame" (trendingMotion), the
    // concept the operator picked ("A. Api"). Same budget, same ladder below
    // it, TRENDING_MOTION=0 switches it off. Every trending post goes through
    // here — a paid run, listing+trending, auto-trend, the auto-lister's
    // trending package, the admin force-post, the logo repair's rebuild.
    const motionMod = kind === "listing" ? listingMotion : kind === "trending" ? trendingMotion : null;
    if (motionMod && motionMod.enabled()) {
      const cancel = { cancelled: false };
      const motion = await bounded(
        motionMod.render(bannerCoin, logoBuffer, { badge, cancel }).catch(() => null),
        CLIP_BUDGET_MS,
        () => {
          cancel.cancelled = true;
          log.warn(`[fulfil] ${kind} media: premium motion passed ${CLIP_BUDGET_MS}ms — falling back to the admin clip / still`);
          return null;
        },
      );
      if (motion) {
        log.info(`[fulfil] ${kind} media: premium motion ✔`);
        return motion;
      }
      log.warn(`[fulfil] ${kind} media: premium motion unavailable — falling back to the admin clip / still`);
    }
    // Admin-uploaded GIF/video wins over the composited still.
    const media = bannerTemplate.mediaOverride(kind);
    if (media) {
      // For token banners (listing/trending) the clip is an EMPTY animated template —
      // composite the token's logo + $ticker + name + price/MC onto it, so it matches
      // the still artwork. Any failure falls back to the raw clip. Ad/pump/rank clips
      // (advertiser creative / generic hype) are sent as-is.
      if (BANNER_FILL_KINDS.has(kind)) {
        // ⚠️ BOUNDED. ffmpeg over the admin's GIF has no timeout of its own,
        // and this sits between a buyer's payment and their receipt. Past the
        // budget the ladder below continues exactly as it does for any other
        // failure — the clip as-is, then the still, then the dynamic banner.
        const filled = await bounded(
          bannerTemplate
          .composeOntoClip(kind, media, logoBuffer, {
            symbol: bannerCoin.symbol,
            name: bannerCoin.name,
            chain: bannerCoin.chain,
            price: bannerCoin.price,
            mcap: bannerCoin.mcap,
            badge,
          })
          .catch(() => null),
          CLIP_BUDGET_MS,
          () => {
            log.warn(`[fulfil] ${kind} media: overlay composite passed ${CLIP_BUDGET_MS}ms — sending the clip as-is`);
            return null;
          },
        );
        if (filled) {
          log.info(`[fulfil] ${kind} media: admin clip + token overlay ✔`);
          return filled;
        }
        log.warn(`[fulfil] ${kind} media: overlay composite failed — sending clip as-is`);
      }
      // A raw .gif would arrive as a file card over MTProto — convert it so it
      // plays inline, the same as the clips composeOntoClip already produces.
      log.info(`[fulfil] ${kind} media: admin ${media.type} clip ✔`);
      return await bounded(bannerTemplate.toInlineClip(media), CLIP_BUDGET_MS, () => {
        log.warn(`[fulfil] ${kind} media: clip→animation passed ${CLIP_BUDGET_MS}ms — sending the file as-is`);
        return media;
      });
    }
    // Rank-up has its OWN dynamic banner (rank medallion + big % gain). It can't
    // be a static composited artwork (the rank/% change every alert), so skip
    // compose() and render it procedurally. Admin GIF/video override still wins.
    if (kind === "rankup") {
      const buf = await bannerRender
        .renderRankUpBanner(bannerCoin, logoBuffer, { rank: opts.rank, change: opts.change })
        .catch(() => null);
      if (buf) {
        log.info(`[fulfil] rankup media: dynamic banner ✔ (#${opts.rank})`);
        return { source: buf };
      }
      log.warn(`[fulfil] rankup media: RAW TOKEN LOGO fallback — renderRankUpBanner returned null (check @napi-rs/canvas)`);
      return photoSource(logoFileId, logoUrl);
    }
    const composed = await bannerTemplate.compose(kind, logoBuffer, {
      symbol: bannerCoin.symbol,
      name: bannerCoin.name,
      chain: bannerCoin.chain,
      price: bannerCoin.price,
      mcap: bannerCoin.mcap,
      badge,
    });
    if (composed) {
      log.info(`[fulfil] ${kind} media: template artwork ✔`);
      return { source: composed };
    }
    const buf =
      kind === "trending"
        ? await bannerRender.renderTrendingBanner(bannerCoin, logoBuffer)
        : await bannerRender.renderListingBanner(bannerCoin, logoBuffer);
    if (buf) {
      log.info(`[fulfil] ${kind} media: dynamic banner (template compose returned null — see [bannerTpl] warnings)`);
      return { source: buf };
    }
    const staticP = kind === "trending" ? assets.trending() : assets.listing();
    if (staticP) {
      log.info(`[fulfil] ${kind} media: static asset (canvas unavailable — run 'npm ci' in bot/)`);
      return { source: staticP };
    }
    log.warn(`[fulfil] ${kind} media: RAW TOKEN LOGO fallback — banner pipeline fully unavailable (check @napi-rs/canvas install + assets/banner-artwork-*.png)`);
  }
  return photoSource(logoFileId, logoUrl);
}

/** One published post, as the repair service needs it to edit the media in
 *  place: where it is, which account sent it, how to rebuild its banner and
 *  the caption to re-send. Null for a post that never went out. */
function repairPost(channel, msg, media, badge, caption) {
  if (!msg || !msg.message_id) return null;
  return { channel, message_id: msg.message_id, via: msg.via || null, media, badge: badge || null, caption };
}

/** The same post, as the FIGURES repair needs it: which card it is (`tpl`), so
 *  the caption can be rendered again with the figures in it, and whether it
 *  carries media — a caption and a text post are edited through different
 *  calls with different limits (channels/post.replaceCaption). */
function figuresPost(channel, msg, tpl) {
  if (!msg || !msg.message_id) return null;
  return { channel, message_id: msg.message_id, via: msg.via || null, media: post.carriesMedia(msg), tpl };
}

/**
 * A post that published a hole the watch calls OURS is queued for repair.
 *
 * `postFigures.keyMissingOf` is the ONE question — the alert that just paged
 * and this queue cannot disagree about which hole is a fault. Never throws and
 * never awaited past the queue write: the order is already delivered.
 */
async function queueFiguresRepair(kind, row, coin, live, why, posts) {
  try {
    if (!postFigures.keyMissingOf(live).length) return false;
    return await figuresRepair.enqueue({
      kind, chain: row.chain, address: row.address, sym: row.sym || row.symbol, name: row.name, coin, why, posts,
    });
  } catch (e) {
    log.warn(`[fulfil] figures repair for ${row && row.chain}/${row && row.address}: ${e.message}`);
    return false;
  }
}

// ── Listing (Xpress + Listing & Trending) ────────────────────────────────────
async function fulfillListing(ctx, order) {
  // Where the time goes, phase by phase. "The listing is slow" was
  // unanswerable before this: a tiered listing runs an animated emoji build, a
  // market read, two ffmpeg clip composites and four media uploads, all serial,
  // and nothing said which of them was the minute. A phase that never ran is
  // omitted rather than printed as 0ms — a zero meaning "did not happen" reads
  // as a finding. Printed for EVERY listing, not past a threshold: a listing is
  // a paid event a few times an hour, not a hot loop.
  const _t0 = Date.now();
  const _t = { at: _t0, marks: [] };
  const step = (name) => {
    const now = Date.now();
    const ms = now - _t.at;
    _t.at = now;
    if (ms >= 1) _t.marks.push(`${name}=${ms >= 1000 ? (ms / 1000).toFixed(1) + "s" : ms + "ms"}`);
  };
  const p = order.payload; // { listingInput, logoFileId?, trendHours }
  const input = { ...p.listingInput };

  // 0. Last line of defence on the ticker. The buyer has PAID by the time we
  // get here, so a ticker the site would refuse must be REPAIRED, not raised:
  // createListing answering "400: Invalid ticker" leaves the order 'paid' with
  // nothing delivered (incident 2026-07-23). handlers/listing.js is what
  // normally stops this reaching here — a line in the log means one slipped
  // past input validation, so it is worth reading.
  if (!isValidTicker(input.sym)) {
    const fixed = sanitizeTicker(input.sym) || sanitizeTicker(input.name);
    log.warn(`[fulfil] ticker "${input.sym}" would be rejected by the site → using "${fixed || "(none)"}"`);
    if (fixed) input.sym = fixed;
  }

  // THE MARKET READ STARTS HERE, beside the Telegram download, and is awaited
  // BEFORE the row is created — not after the post's logo step, where it sat.
  //
  // "bagaimana kalo token listing di pons v2 dan … tidak ada logo": on a Pons
  // bonding curve the chain record is the only source of BOTH the price and the
  // artwork (no pool, so no index has either), and a row created without the
  // contract's logo stayed logoless for ever — nothing after creation ever
  // asked the chain for one, and the site's resolver sweep had no source that
  // could. The market record carries `logoUrl` from the same chain read that
  // carries the price (marketdata.mergeCurve), so the row is born with it and
  // the post's own logo step then fetches and PINS it like any other.
  // `snapshot` is what the listing FORM read at paste time — the fallback for
  // any figure every live attempt missed (see readPostMarket).
  const marketP = readPostMarket(input.chain, input.address, "listing", { snapshot: p.market });
  // The final look starts here too, for the same reason (see finalLook).
  const lookP = finalLook(input, p);

  // 1. Logo (best-effort): upload the Telegram photo to dexvra media.
  let logoBuffer = null;
  if (p.logoFileId) {
    logoBuffer = await downloadFile(ctx.telegram, p.logoFileId);
    if (logoBuffer) {
      try {
        const url = await api.uploadImage(logoBuffer, "logo.png", "image/png");
        if (url) input.logoUrl = url; // relative /api/media/... — and it IS relative now; it was an absolute localhost url for a month, see api.uploadImage
      } catch (e) {
        log.warn(`[fulfil] logo upload failed — listing without logo: ${e.message}`);
      }
    }
  }

  // 2. Bundled Trending feature (all listing purchases feature for tier hours).
  const hours = p.trendHours || 0;
  if (hours > 0) {
    const now = Date.now();
    input.trendingRank = 1;
    input.trendStart = now;
    input.trendExp = now + hours * 3_600_000;
  }

  // The read is bounded (MARKET_BUDGET_MS); a slow queue costs the figures and
  // never the order. A chain logo is adopted ONLY into a blank — a logo the
  // buyer uploaded or typed is their decision (`adoptChainLogo`).
  const { live, why: marketWhy } = await marketP;
  if (adoptChainLogo(input, live)) {
    log.info(`[fulfil] logo adopted from the chain record for ${input.chain}/${input.address}: ${input.logoUrl}`);
  }
  // Then the token's own metadata, holes only — after the chain record, so a
  // curve's logo keeps its precedence and this only fills what is still blank.
  const look = await lookP;
  const filled = applyFinalLook(input, p, look);
  if (filled.length) {
    log.info(`[fulfil] final look filled ${filled.join(", ")} for ${input.chain}/${input.address} — the review card had them blank`);
  }
  // Still blank because the chain could not be asked: OURS, and paged below.
  // A blank whose chain ANSWERED is the creator's choice and pages nobody.
  const blankLogo = !p.logoFileId && !input.logoUrl && !((p.autofill || {}).removed || {}).logo;
  const chainUnread = look && look.unread ? `the token's on-chain metadata could not be read: ${look.unread}` : null;

  // The row is born with the figures the post is about to publish. dexvra.io
  // renders a row's captured figures whenever no provider has priced it yet
  // (`figureReading`), so the site and the channel card cannot open on two
  // different answers — and a hole is left OUT, never written as 0, so a
  // re-list can never erase a figure it did not carry (lib/relist.ts).
  Object.assign(input, figures.rowFigures(live));

  // 3. Create the approved listing (hard step).
  step("logo");
  const listing = await api.createListing(input);
  log.info(`[fulfil] listing ${listing && listing.id} live: ${input.chain}/${input.address}`);

  // Remember it as listed, permanently. The auto-lister folds the site's rows
  // into its ledger on each scan, but a token bought and then deleted BEFORE
  // the next scan would slip through that window — and handing a contract
  // somebody just paid for back out as a free auto-listing is the worst version
  // of this bug. Best-effort: a ledger write must never fail a paid order.
  try {
    await require("./services/autoLister").rememberListed([{ chain: input.chain, address: input.address }]);
  } catch (e) {
    log.warn(`[fulfil] ledger note for ${input.chain}/${input.address}: ${e.message}`);
  }

  // 4. Channel posts (best-effort) — dynamic per-token banners.
  // The row's own logo first, the chain record's second, each asked more than
  // once while the failure is one a second ask can fix (`readArtwork`).
  let logoFetch = null;
  let artUrl = input.logoUrl || null; // the url THIS post renders from
  if (!logoBuffer && (input.logoUrl || (live && live.logoUrl))) {
    logoFetch = await readArtwork([input.logoUrl, live && live.logoUrl]);
    logoBuffer = logoFetch.bytes;
    if (logoFetch.url) artUrl = logoFetch.url;
  }
  // PIN IT, before reportFigures/postMedia/photoSource read the url, so THIS
  // post renders from our own copy and Telegram is handed /api/media on the
  // last-resort path. A Telegram-uploaded logo is already ours (p.logoFileId).
  // Only the ROW's own url is pinned: the CAS moves a row off the url it
  // holds, and a logo borrowed from the chain record is not that url.
  if (logoBuffer && input.logoUrl && !p.logoFileId && artUrl === input.logoUrl) {
    input.logoUrl = artUrl = await pinLogo(input, input.logoUrl, logoBuffer);
  }
  // Animated logo custom-emoji (per-token pack, shown inline in channel posts
  // via GramJS). Best-effort — ensureTokenEmoji never throws.
  step("create");
  // ⚠️ BOUNDED. 48 canvas frames, an ffmpeg bitrate ladder and several Telegram
  // sticker calls at up to 60s EACH — in front of the buyer's receipt, for an
  // animated logo. Its own header calls it best-effort; past the budget the
  // card renders the plain unicode fallback, which is what it does anyway on
  // any box without a pack.
  await bounded(
    tokenEmoji.ensureTokenEmoji({ chain: input.chain, address: input.address, symbol: input.sym }, logoBuffer),
    EMOJI_BUDGET_MS,
    () => log.warn(`[fulfil] token emoji passed ${EMOJI_BUDGET_MS}ms — posting with the plain fallback`),
  );
  step("emoji");
  // ⚠️ BOUNDED — this is the step that made listings "always" slow. fetchMarket
  // queues on gtSlot(PRIO_BACKGROUND) behind every timer job on the box, with no
  // deadline of its own. Past the budget the card renders from what the buyer
  // typed, which is the same value the .catch below has always produced.
  // ⚠️ REPORTED HERE, NOT AT EACH SURFACE. This one read is what the channel
  // card, the banner and the tweet all render from, so one order that
  // published a hole is one alert — the "one fault, one alert" rule. It is
  // after the read and before the posts because nothing downstream can add a
  // figure this does not have.
  // Why the row is BLANK when it is blank for OUR reason: the curve could not
  // be asked (live.logoWhy), or the token's own metadata could not be read.
  const listAbsentWhy = live && live.logoWhy ? String(live.logoWhy) : blankLogo && chainUnread ? chainUnread : null;
  postFigures.reportFigures({
    kind: "listing", chain: input.chain, address: input.address, sym: input.sym,
    name: input.name, tier: input.tier, live, why: marketWhy,
    siteUrl: `${SITE_URL}/token/${input.chain}/${input.address}`,
    // The other half of the same promise, read off the BUFFER the banner is
    // about to be handed rather than re-derived from the url — a second fetch
    // would be asking a different question from the one the artwork asked.
    art: {
      wanted: !!(p.logoFileId || input.logoUrl), got: !!logoBuffer, url: input.logoUrl,
      reached: logoFetch ? logoFetch.reached : true, status: logoFetch ? logoFetch.status : 0, why: logoFetch ? logoFetch.why : null,
      // Why the row is BLANK, when it is blank for OUR reason — the curve
      // sources could not be asked. Absent means they answered and this
      // project published no artwork, which is not a fault and never pages.
      absentWhy: listAbsentWhy,
      repair: LOGO_REPAIR_ENABLED,
    },
    // The third half of the promise the order bought: its project's own
    // links. Only the shape $KVR was reported with pages — no website, X or
    // Telegram at all — and only when the chain could not be asked.
    socials: { holes: holes.lacksSocials(input) ? holes.holeNames(input).filter((h) => h !== "logo") : [], unreadWhy: chainUnread },
    figuresRepair: FIGURES_REPAIR_ENABLED,
  });
  // Kept for the repair below: the same facts the watch just judged.
  const listArt = { wanted: !!(p.logoFileId || input.logoUrl), got: !!logoBuffer, absentWhy: listAbsentWhy };
  const coin = coinFrom(input, live);
  const bannerCoin = bannerCoinOf(input, live);
  const tierBadge = listingBadge(input.tier);
  step("market");
  const listMedia = await postMedia("listing", bannerCoin, logoBuffer, p.logoFileId, artUrl, tierBadge);

  // 5 → moved BEFORE the channel posts: tweet first, so the channel post can
  // carry the fourtis-style "Announce On X" link (the line auto-drops when X
  // is off or the tweet failed). The race keeps a hung X API from stalling
  // fulfillment; the tweet id is persisted whenever it eventually lands so a
  // later pump alert can still QUOTE the listing tweet.
  // The tweet carries the SAME artwork as the channel post (listMedia — the
  // admin's GIF/MP4 clip or the composited banner), with the raw logo only as a
  // fallback for the one shape X cannot use, a bare Telegram file_id.
  step("media");
  const tweetP = x.postListing(coin, listMedia, logoBuffer).catch(() => null);
  tweetP
    .then((id) => (id ? postids.set(input.chain, input.address, { listingTweetId: id }) : null))
    .catch(() => {});
  const tweetId = await Promise.race([tweetP, new Promise((r) => setTimeout(r, X_POST_TIMEOUT_MS, null))]);
  if (tweetId) coin.xUrl = `https://x.com/i/status/${tweetId}`;
  step("x");

  const links = [];
  try {
    // Every listing PINS itself in the channel it lands in (operator rule,
    // 2026-07-25) — the newest listing is what a visitor should see first.
    // Pinning is silent (disable_notification), and the trending channel is
    // deliberately NOT pinned here: its pin belongs to the Trending board.
    const listingMsg = await post.sendMedia(CHANNELS.listing, listMedia, fmt.listingPost(coin), { pin: true, buttons: postButtons.forCoin(coin) });
    if (listingMsg) links.push({ kind: "listing", label: "🔔 Dexvra Listing", url: tmeLink(CHANNELS.listing, listingMsg.message_id) });
    // …and into the community group. Best-effort: never let the mirror fail a
    // listing the buyer already paid for.
    await post.mirrorToGroup(CHANNELS.listing, listingMsg);
    // The tweet sits right under its channel post, as a raw url like the rest —
    // it is one of the things they bought, not a footnote.
    if (coin.xUrl) links.push({ kind: "x", label: "🔔 Dexvra Listing (X)", url: coin.xUrl });

    const annMsg = tierAnnounces(input.tier)
      ? await post.sendMedia(CHANNELS.announce, listMedia, fmt.listingPost(coin), { pin: true, buttons: postButtons.forCoin(coin) })
      : null;
    if (annMsg) links.push({ kind: "announce", label: "🔔 Dexvra Announcement", url: tmeLink(CHANNELS.announce, annMsg.message_id) });

    let trendingMsg = null;
    if (hours > 0) {
      const trendMedia = await postMedia("trending", bannerCoin, logoBuffer, p.logoFileId, artUrl, `Trending ${hours}H`);
      trendingMsg = await post.sendMedia(CHANNELS.trending, trendMedia, fmt.trendingPost(coin), { buttons: postButtons.forCoin(coin) });
      if (trendingMsg) links.push({ kind: "trending", label: "🔔 Dexvra Trending", url: tmeLink(CHANNELS.trending, trendingMsg.message_id) });
    }
    await postids.set(input.chain, input.address, {
      listingMsgId: listingMsg && listingMsg.message_id,
      annMsgId: annMsg && annMsg.message_id,
    });
    // THE ARTWORK DID NOT LOAD, SO THE POSTS ARE QUEUED FOR REPAIR — edited in
    // place the moment it does (services/logoRepair.js). Never awaited past
    // the queue write, and it cannot throw.
    if (postFigures.artworkLost(listArt) || postFigures.artworkUnread(listArt)) {
      const listCaption = fmt.listingPost(coin);
      await logoRepair.enqueue({
        kind: "listing", chain: input.chain, address: input.address, sym: input.sym, name: input.name,
        urls: [artUrl, live && live.logoUrl],
        pinFrom: !p.logoFileId && /^https?:\/\//i.test(input.logoUrl || "") ? input.logoUrl : null,
        bannerCoin,
        posts: [
          repairPost(CHANNELS.listing, listingMsg, "listing", tierBadge, listCaption),
          repairPost(CHANNELS.announce, annMsg, "listing", tierBadge, listCaption),
          repairPost(CHANNELS.trending, trendingMsg, "trending", `Trending ${hours}H`, fmt.trendingPost(coin)),
        ],
      });
    }
    // …AND THE FIGURES. A post that went out reading TBA / — for a reason that
    // is ours is re-read and its caption edited in place the moment a source
    // answers (services/figuresRepair.js). `coin` is the caption's own input,
    // xUrl included, so the card is rendered again exactly as it was sent.
    await queueFiguresRepair("listing", input, coin, live, marketWhy, [
      figuresPost(CHANNELS.listing, listingMsg, "listing"),
      figuresPost(CHANNELS.announce, annMsg, "listing"),
      figuresPost(CHANNELS.trending, trendingMsg, "trending"),
    ]);
  } catch (e) {
    log.warn(`[fulfil] listing channel posts: ${e.message}`);
  }

  step("posts");

  // 6. Buyer DM (the tweet was posted before the channel posts above).
  await dm(ctx, successListing(coin, links, { hours }), menu.postPurchase(coin.siteUrl));
  dexbotSticker.later(ctx.telegram, buyerChat(ctx), "listing"); // Dexbot: NEW LISTING, after the card, never awaited
  step("dm");

  // 7. The broadcast ADD-ON, if this order carried one.
  //
  // ⚠️ LAST, AND IT CAN NEVER FAIL THE LISTING. The listing is already live and
  // already posted by this point, and the funds were swept before fulfilment
  // even started — so a queue that will not take the message is a thing to TELL
  // the buyer about, never a reason to report a delivered listing as failed.
  // Same rule the free-listing report states one service over: it runs after
  // the row is live, and a throw there would turn a successful listing into a
  // failed one.
  //
  // ⚠️ AND IT SENDS ITSELF. The content is the listing card this function just
  // rendered and posted publicly, so there is nothing an admin could approve
  // that @dexvraio is not already showing — `autoSend` is exactly that claim
  // and nothing wider (the standalone /massdm product still waits for a human).
  if (p.broadcast) {
    // An order armed before the add-on became one tap carries the buyer's own
    // composed message, and recovery.js re-checks pending orders for a day — so
    // one that was paid across this deploy still sends what they wrote, under
    // the review it was sold under. Everything new carries `true`.
    const composed = p.broadcast.text || p.broadcast.mediaFileId ? p.broadcast : null;
    const b = await queueBroadcast(ctx, order, composed || listingBroadcast(coin, listMedia), {
      autoSend: !composed,
    });
    const key = !b.ok ? "broadcast_addon_failed" : composed ? "broadcast_addon_queued" : "broadcast_addon_sending";
    await dm(ctx, tpl.render(key, { ref: b.ref })).catch(() => {});
    step("broadcast");
  }
  log.info(
    `[fulfil] listing $${input.sym} (${input.tier || "?"}) took ${((Date.now() - _t0) / 1000).toFixed(1)}s — ${_t.marks.join(" ")}`,
  );
  // Returned, not just logged: the caller decides whether this was slow enough
  // to tell the operator, and "the order took 148s" sends nobody anywhere —
  // "media=48s emoji=31s" does.
  return { phases: _t.marks, ms: Date.now() - _t0 };
}

// ── Trending (standalone slot on an already-listed token) ────────────────────
async function fulfillTrending(ctx, order) {
  const p = order.payload; // { chain, address, hours }
  const listing = await api.bookTrending(p.chain, p.address, p.hours); // hard step
  log.info(`[fulfil] trending booked ${p.chain}/${p.address} ${p.hours}h`);

  // Same bound, same reason — a booked trending slot waits on a buyer too.
  const { live, why: marketWhy } = await readPostMarket(p.chain, p.address, "trending");
  const row = listing || { chain: p.chain, address: p.address, sym: p.symbol, name: p.name };
  // The same watch on the same promise. A rule applied to one of two siblings
  // is a rule half-made, and a trending slot is a purchase too.
  // ⚠️ FETCHED BEFORE THE WATCH, not after it. This used to sit below, and the
  // watch cannot report artwork it has not seen yet — a rule applied to one of
  // two siblings is a rule half-made, which is what this whole watch is about.
  // A row with no logo of its own renders from the chain record's (a Pons
  // curve token's contract logo) — the listing path's `adoptChainLogo`, on the
  // sibling. Not written to the row here: this path cannot create, and the
  // pin CAS refuses to fill a blank; the site's own resolver sweep persists a
  // Pons token's logo, and this post does not wait for it.
  const chainLogo = { logoUrl: row.logoUrl };
  adoptChainLogo(chainLogo, live);
  let logoUrl = chainLogo.logoUrl || null;
  const logoFetch = await readArtwork([logoUrl, live && live.logoUrl]);
  const logoBuffer = logoFetch.bytes;
  if (logoFetch.url) logoUrl = logoFetch.url;
  if (logoBuffer && row.logoUrl && logoUrl === row.logoUrl) row.logoUrl = logoUrl = await pinLogo(row, row.logoUrl, logoBuffer);
  postFigures.reportFigures({
    kind: "trending", chain: p.chain, address: p.address, sym: row.sym || row.symbol,
    name: row.name, tier: null, live, why: marketWhy,
    siteUrl: `${SITE_URL}/token/${p.chain}/${p.address}`,
    // The same third state on the sibling — a rule applied to one of two is a
    // rule half-made, which is what this whole watch is about.
    art: {
      wanted: !!logoUrl, got: !!logoBuffer, url: logoUrl, reached: logoFetch.reached,
      status: logoFetch.status, why: logoFetch.why,
      absentWhy: live && live.logoWhy ? String(live.logoWhy) : null,
      repair: LOGO_REPAIR_ENABLED,
    },
    figuresRepair: FIGURES_REPAIR_ENABLED,
  });
  const trendArt = { wanted: !!logoUrl, got: !!logoBuffer, absentWhy: live && live.logoWhy ? String(live.logoWhy) : null };
  const coin = coinFrom(row, live);
  const bannerCoin = bannerCoinOf(row, live);
  // Reuses the pack made at listing time; builds one now if it never existed.
  await tokenEmoji.ensureTokenEmoji(
    { chain: p.chain, address: p.address, symbol: row.sym || row.symbol },
    logoBuffer,
  );
  const trendMedia = await postMedia("trending", bannerCoin, logoBuffer, null, logoUrl, `Trending ${p.hours}H`);

  // Trending is NOT announced on the X listing account by default: @listingdexvra
  // is the listing feed, and Trending Token is its own product with its own
  // channel (@dexvratrending). X_TRENDING_ENABLED=1 turns it back on. When it is
  // off there is simply no tweet, and the channel card's "Announce On X" line
  // drops itself — no empty label, no code path skipped.
  const tweetId = X_TRENDING_ENABLED
    ? await Promise.race([
        x.postTrending(coin, trendMedia, logoBuffer).catch(() => null),
        new Promise((r) => setTimeout(r, X_POST_TIMEOUT_MS, null)),
      ])
    : null;
  if (tweetId) coin.xUrl = `https://x.com/i/status/${tweetId}`;

  const links = [];
  try {
    const tMsg = await post.sendMedia(CHANNELS.trending, trendMedia, fmt.trendingPost(coin), { buttons: postButtons.forCoin(coin) });
    if (tMsg) links.push({ kind: "trending", label: "🔔 Dexvra Trending", url: tmeLink(CHANNELS.trending, tMsg.message_id) });
    let aMsg = null;
    if (p.hours >= 24) {
      aMsg = await post.sendMedia(CHANNELS.announce, trendMedia, fmt.trendingPost(coin), { buttons: postButtons.forCoin(coin) });
      if (aMsg) links.push({ kind: "announce", label: "🔔 Dexvra Announcement", url: tmeLink(CHANNELS.announce, aMsg.message_id) });
    }
    // The same repair on the sibling — a trending slot is a purchase too.
    if (postFigures.artworkLost(trendArt) || postFigures.artworkUnread(trendArt)) {
      const trendCaption = fmt.trendingPost(coin);
      await logoRepair.enqueue({
        kind: "trending", chain: p.chain, address: p.address, sym: row.sym || row.symbol, name: row.name,
        urls: [logoUrl, live && live.logoUrl],
        pinFrom: /^https?:\/\//i.test(row.logoUrl || "") ? row.logoUrl : null,
        bannerCoin,
        posts: [
          repairPost(CHANNELS.trending, tMsg, "trending", `Trending ${p.hours}H`, trendCaption),
          repairPost(CHANNELS.announce, aMsg, "trending", `Trending ${p.hours}H`, trendCaption),
        ],
      });
    }
    // The same repair on the sibling's FIGURES — a rule applied to one of two
    // siblings is a rule half-made, and a trending slot is a purchase too.
    await queueFiguresRepair("trending", { ...row, chain: p.chain, address: p.address }, coin, live, marketWhy, [
      figuresPost(CHANNELS.trending, tMsg, "trending"),
      figuresPost(CHANNELS.announce, aMsg, "trending"),
    ]);
  } catch (e) {
    log.warn(`[fulfil] trending posts: ${e.message}`);
  }
  await dm(ctx, successTrending(coin, p.hours, links), menu.postPurchase(coin.siteUrl));
  dexbotSticker.later(ctx.telegram, buyerChat(ctx), "trending"); // Dexbot: LFG!, after the card, never awaited
}

// ── Banner ad ────────────────────────────────────────────────────────────────
async function fulfillBanner(ctx, order) {
  const p = order.payload; // { rec, imageFileId, hours }
  const now = Date.now();
  const rec = { ...p.rec, startsAt: now, endsAt: now + (p.hours || 24) * 3_600_000 };

  // Upload the creative — a banner with no image has nothing to show, so this is
  // a hard step (failure leaves the order 'paid' for recovery, not silently lost).
  let buffer = null;
  if (p.imageFileId) buffer = await downloadFile(ctx.telegram, p.imageFileId);
  if (buffer && !rec.imageUrl) {
    try {
      const url = await api.uploadImage(buffer, "banner.png", "image/png");
      if (url) rec.imageUrl = url;
    } catch (e) {
      log.warn(`[fulfil] banner creative upload: ${e.message}`);
    }
  }
  if (!rec.imageUrl) throw new Error("banner creative missing (upload failed)");
  const booking = await api.bookBanner(rec); // hard step
  // The site may have scheduled the run later than requested (row full) — from
  // here on the BOOKING's window is the truth, never the requested one.
  const run = booking && booking.startsAt ? booking : rec;
  log.info(
    `[fulfil] banner booked ${rec.slot} ${new Date(run.startsAt).toISOString()} → ${new Date(run.endsAt).toISOString()}` +
      (booking && booking.queued ? " (QUEUED — slots were full)" : ""),
  );

  const links = [];
  let bTweetId = null;
  let bXUrl = "";
  try {
    // Frame the creative in the Banner Ads artwork when one is set (admin
    // upload or bundled); otherwise post the raw creative as before.
    let adMedia = p.imageFileId || photoSource(null, rec.imageUrl);
    if (bannerTemplate.postingEnabled()) {
      const creative = buffer || (await fetchLogoUrl(rec.imageUrl));
      // An uploaded CLIP wins over the still artwork, exactly as it does for
      // listing/trending — but the ad clip has to carry the buyer's creative in
      // its frame, on every frame. Playing it bare made the animated template
      // pure decoration: the advertiser paid for a banner that never appeared.
      // The sold size decides the shape of the box in the post, so a Standard
      // (2.5:1) and a Wide (5:1) each land edge to edge instead of sharing one
      // compromise rectangle that fits neither.
      const shape = { slotSize: rec.size };
      const clip = bannerTemplate.mediaOverride("banner");
      const framedClip = clip
        ? await bannerTemplate.composeOntoClip("banner", clip, creative, shape).catch(() => null)
        : null;
      if (framedClip) {
        log.info("[fulfil] banner media: admin clip + advertiser creative ✔");
        adMedia = framedClip;
      } else {
        if (clip) log.warn("[fulfil] banner media: clip composite failed — falling back to the still frame");
        const framed = await bannerTemplate.compose("banner", creative, shape);
        if (framed) adMedia = { source: framed };
      }
    }
    // Tweet FIRST (timeboxed), so the channel post can carry the "Announce On X"
    // link — same ordering as a listing. The line drops itself when X is off or
    // the tweet failed.
    // The advertiser's creative rides along as the tweet's image — a banner ad
    // announced as a bare line of text is the one post type that is ALL image.
    bTweetId = await Promise.race([
      x.postBanner(rec, adMedia, buffer || (await fetchLogoUrl(rec.imageUrl))).catch(() => null),
      new Promise((r) => setTimeout(r, X_POST_TIMEOUT_MS, null)),
    ]);
    bXUrl = bTweetId ? `https://x.com/i/status/${bTweetId}` : "";
    const aMsg = await post.sendMedia(CHANNELS.announce, adMedia, fmt.bannerPost(rec, bXUrl));
    if (aMsg) links.push({ label: "📢 Announcement", url: tmeLink(CHANNELS.announce, aMsg.message_id) });
  } catch (e) {
    log.warn(`[fulfil] banner post: ${e.message}`);
  }
  await dm(ctx, successBanner(run, links, bXUrl, booking && booking.queued), menu.postPurchase(SITE_URL));
  return booking;
}

// ── Buyer success copy (premium markup — rendered to entities by tpl.render) ─
// Post links are shown as RAW visible URLs (https://t.me/dexvralisting/6), not
// hidden behind "open ↗" markup — operator preference from live testing.
// The label is OUR text, so its emoji animate like the template's own do: a
// variable is never promoted (a token name must not be rewritten), and the 🔔 a
// saved receipt prints through {postLinks} went out plain beside Dexvra's tiles.
function linkLines(links) {
  return (links || []).map((l) => `${tpl.promoteTemplate(l.label)}: ${l.url}`).join("\n");
}
// The editable {announceX} placeholder — a clean "Announce on X" link when a
// tweet exists, empty otherwise (collapseGaps drops the blank line).
function announceXLine(xUrl) {
  return xUrl ? `${tpl.promoteTemplate("🔔")} Dexvra (X): ${xUrl}` : ""; // our copy: promoted (a var never is)
}
/** The buyer's receipt. Xpress and Listing & Trending are different products —
 *  one is a listing, the other adds a ranked tier and a timed Trending run — so
 *  they get separate, separately-editable templates. */
/** The posted-message urls keyed by destination, so each can be its own editable
 *  line in the template. Empty string = that post didn't happen, and
 *  dropEmptyLines removes the line together with its label.
 *
 *  Keyed on an explicit `kind`, never on the label text: "Dexvra Listing" is a
 *  prefix of "Dexvra Listing (X)", so substring matching hands the listing line
 *  the tweet's url — and the label is exactly the thing an operator is free to
 *  reword. */
function linkVars(links) {
  const url = (kind) => {
    const hit = (links || []).find((l) => l.kind === kind);
    return hit ? hit.url : "";
  };
  return { listingUrl: url("listing"), xUrl: url("x"), announceUrl: url("announce"), trendingUrl: url("trending") };
}

/** A buyer receipt: rendered, then its footer row ("dexvra.io | Listing |
 *  Trending | Announcement") gets its channel links back. An operator's saved
 *  receipt is usually PASTED as plain text, which loses every [label](url), and
 *  "masa channel listing trending announcement tidak ada linknya" was a receipt
 *  whose row said the channels and linked none of them. */
function receipt(key, vars, opts) {
  return fmt.relinkFooter(tpl.render(key, vars, opts));
}

function successListing(coin, links, { hours = 0 } = {}) {
  const tiered = coin.tier && String(coin.tier).toUpperCase() !== "XPRESS";
  return receipt(
    tiered ? "success_listing_tiered" : "success_listing",
    {
      symbol: premium.sanitizeVar(fmt.sym(coin.symbol)),
      name: premium.sanitizeVar(coin.name),
      tier: coin.tier ? premium.sanitizeVar(tierLabel(coin.tier)) : "",
      tierEmoji: coin.tier ? fmt.tierBadge(String(coin.tier).toUpperCase()) : "",
      hours,
      siteUrl: coin.siteUrl,
      ...linkVars(links),
      postLinks: linkLines(links), // legacy shape, for templates saved before the split
      announceX: "", // the tweet has its own line now — never print it twice
      ...fmt.channelLinks(), // {site}/{listing}/{trending}/{announce} stay available
    },
    // A destination with no post drops its whole line, label included.
    { dropEmpty: true },
  );
}
function successTrending(coin, hours, links) {
  return receipt(
    "success_trending",
    {
      symbol: premium.sanitizeVar(fmt.sym(coin.symbol)),
      hours,
      siteUrl: coin.siteUrl,
      ...linkVars(links),
      xUrl: coin.xUrl || "",
      postLinks: linkLines(links),
      announceX: "",
      ...fmt.channelLinks(),
    },
    { dropEmpty: true },
  );
}
// Buyer-facing timestamp: "30 Jul 2026, 12:00 UTC". Always UTC — the buyer and
// the server are rarely in the same timezone, so a local time would be wrong for
// one of them. Built field by field rather than from toUTCString(), which labels
// the same instant "GMT"; Dexvra says UTC everywhere and one vocabulary is worth
// the six lines. Seconds are dropped — noise on an ad run measured in days.
const UTC_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function utcStamp(ms) {
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getUTCDate()} ${UTC_MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${p(d.getUTCHours())}:${p(d.getUTCMinutes())} UTC`;
}
// {startsAt}/{endsAt} describe the run the site actually scheduled. {queueNote}
// is the honest line for a sale made while every slot was taken — the order went
// through, the banner just starts later. Empty (and collapsed away) otherwise.
//
// The note repeats the start time INSIDE itself rather than pointing at the line
// above: this is the one message a queued buyer has to understand, they may skim
// it, and "booked on the homepage" must never be read as "already on screen".
// The announcement post is NOT held back for a queued run (operator's call), so
// the note also says so — a buyer who sees their @dexvraio post go out the same
// minute would otherwise expect the banner to be live too.
function successBanner(run, links, xUrl, queued) {
  const when = utcStamp;
  return receipt("success_banner", {
    slot: premium.sanitizeVar(run.slot),
    startsAt: when(run.startsAt),
    endsAt: when(run.endsAt),
    queueNote: queued
      ? `${tpl.promoteTemplate("⏳")} **Not live yet — every banner slot is taken right now.** Your run is reserved: it goes live ` +
        `automatically on **${when(run.startsAt)}** and runs the full time you paid for — nothing else to do. ` +
        "Your announcement post is going out now."
      : "",
    postLinks: linkLines(links),
    announceX: announceXLine(xUrl),
    ...fmt.channelLinks(),
  });
}

/** A file under our own mass-DM scratch dir, written and returned. */
function massFile(orderId, ext, buf) {
  const os = require("node:os");
  const path = require("node:path");
  const fs = require("node:fs");
  const dir = path.join(os.tmpdir(), "dexvra-massdm");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${orderId}.${ext}`);
  fs.writeFileSync(file, buf);
  return file;
}

/**
 * A postMedia() value → the shape the Mass DM job store persists.
 *
 * ⚠️ THE TYPE TRAVELS WITH IT. postMedia returns a composited still, an admin
 * GIF/MP4 clip, a bare file_id or a URL, and the sender has to pick
 * sendPhoto/sendAnimation/sendVideo the same way channels/post.sendMedia does —
 * a clip pushed through sendPhoto is an error, and the broadcast would arrive
 * as text with no artwork at all.
 *
 * A Buffer is written out because the job is PERSISTED and may be picked up by
 * the sender's next tick (or after a restart); a path is referenced as-is
 * because it is already a file the banner pipeline wrote.
 */
function broadcastMedia(media, orderId) {
  if (!media) return {};
  if (typeof media === "string") return { mediaFileId: media, mediaType: "photo" }; // file_id / URL
  const mediaType = media.type || "photo";
  const src = media.source;
  if (typeof src === "string") return { mediaPath: src, mediaType };
  if (Buffer.isBuffer(src)) return { mediaPath: massFile(orderId, mediaType === "photo" ? "png" : "mp4", src), mediaType };
  return {};
}

/**
 * The listing card, as a broadcast — the SAME payload the channel post carries.
 *
 * "kalo listing ya template listing itu": the add-on does not ask the buyer to
 * write anything, it DMs what the listing already says. Built from
 * fmt.listingPost(coin), so the admin-editable listing template is the one
 * owner of the wording and a broadcast can never drift from the post above it.
 *
 * ⚠️ TRIMMED TO A CAPTION when it rides artwork. Telegram caps a media caption
 * at 1024 UTF-16 units and THROWS past it, which would drop the whole DM.
 * post.fitCaption is the one owner of that cut (it drops the entities that fall
 * past it too); a text-only broadcast keeps the full 4096.
 */
function listingBroadcast(coin, media) {
  const { text, extra } = payloadArgs(fmt.listingPost(coin), false);
  const body = media ? post.fitCaption({ text, entities: extra.entities || [] }) : { text, entities: extra.entities || [] };
  // The card's own parse mode travels with it: a template stored as HTML is
  // markup the sender must parse, while a buyer's typed message never is.
  return { text: body.text, entities: body.entities || [], media, parseMode: extra.parse_mode || null };
}

// ── Paid Mass DM ──────────────────────────────────────────────────────────
// Funds are already swept before fulfilment, so this must NEVER throw: it only
// PERSISTS a job and notifies the ops chat. A failed enqueue tells the buyer to
// contact support — it never bubbles up to abort the order.
//
// ⚠️ TWO DOORS, ONE QUEUE. A Mass DM is bought on its own (/massdm) and as the
// broadcast ADD-ON on a listing order, and both must produce the same job with
// the same audience through the same sender — a second enqueue would be a
// second idea of what a paid broadcast is. queueBroadcast() is that one door;
// fulfillMassDm() is the standalone product wrapped around it.
//
// ⚠️ AND ONLY ONE OF THEM WAITS FOR A HUMAN, which is the whole boundary:
// `autoSend` says the BOT wrote this. The add-on DMs the listing card this
// function has just rendered and posted to the public channel, so there is
// nothing for an admin to read that the channel is not already showing; the
// standalone product is free text a stranger typed at 12,000 inboxes, and that
// still goes to review (the store's own anti-spam note).
//
// It returns {ok, ref, why} rather than throwing, because its two callers owe
// the buyer different sentences: the standalone product IS the order, while the
// add-on rides a listing that has already gone live and must not be reported as
// failed because its broadcast could not be queued.
async function queueBroadcast(ctx, order, content, { autoSend = false } = {}) {
  const massStore = require("./massdm/store");
  const { MASS_DM_REVIEW_CHAT_ID } = require("./config/constants");
  const p = content || {}; // { text, entities, mediaFileId?, media? }
  const ref = require("./handlers/massdm").refFor();
  try {
    let media = {};
    if (p.mediaFileId) {
      // ⚠️ THE TYPE TRAVELS, AND THE EXTENSION FOLLOWS IT. Hardcoding "photo"
      // here sent an animation file through sendPhoto, which THROWS — so a paid
      // broadcast carrying a GIF failed on every one of 12,000 recipients. The
      // same lesson the add-on path already carries, on the standalone product.
      const mediaType = p.mediaType || "photo";
      const buf = await downloadFile(ctx.telegram, p.mediaFileId);
      if (buf) media = { mediaPath: massFile(order.id, mediaType === "photo" ? "jpg" : "mp4", buf), mediaType };
    } else {
      media = broadcastMedia(p.media, order.id);
    }
    const job = await massStore.createJob({
      text: p.text || "",
      entities: p.entities || [],
      parseMode: p.parseMode || null,
      ...media,
      createdBy: order.buyerId,
      createdByUsername: order.buyerUsername || null,
      targets: massStore.audience(),
      test: false, // never an admin test run — this one was paid for
      autoSend,
      // The add-on rides a listing order whose total is the listing + the fee,
      // so quoting that total here would misreport what the broadcast cost. The
      // standalone product IS the order, so its total is exactly its price.
      paid: autoSend
        ? order.adminFree
          ? "included with listing package (admin order — no payment)"
          : "included with listing package"
        : order.adminFree
          ? "admin order (no payment)"
          : order.humanAmount && order.native
            ? `${order.humanAmount} ${order.native}`
            : "paid broadcast",
      reportChatId: MASS_DM_REVIEW_CHAT_ID || null,
      ref,
    });
    log.info(
      `[fulfil] mass DM job ${job.id} ${autoSend ? "SENDING now (bot-written, no review)" : "queued for review"} (ref ${ref}, ${job.total} audience)`,
    );
    if (MASS_DM_REVIEW_CHAT_ID) {
      // A notice for an auto job and a REQUEST for a reviewed one. Wording them
      // the same would send an operator hunting for a /reviewmassdm queue that
      // is already empty — and saying nothing at all would mean a paid DM went
      // to the whole audience with nothing anywhere recording it.
      const note = autoSend
        ? `📣 Listing broadcast going out now — ref <code>${ref}</code>, ${job.total} recipients. Bot-written (the listing card), no review needed.`
        : `🕵️ New paid Mass DM awaiting review — ref <code>${ref}</code>. Use /reviewmassdm in @dexvraadminbot.`;
      await ctx.telegram.sendMessage(MASS_DM_REVIEW_CHAT_ID, note, { parse_mode: "HTML" }).catch(() => {});
    }
    return { ok: true, ref };
  } catch (e) {
    log.error(`[fulfil] mass DM enqueue FAILED (paid, ref ${ref}): ${e.message}`);
    return { ok: false, ref, why: e.message };
  }
}

/** The standalone product: queue it, then tell the buyer either way. */
async function fulfillMassDm(ctx, order) {
  // ⚠️ NO autoSend HERE, deliberately. This is the door a stranger's own words
  // come through, and that is what the review exists for.
  const r = await queueBroadcast(ctx, order, order.payload);
  const key = r.ok ? "massdm_received" : "massdm_enqueue_failed";
  await dm(ctx, tpl.render(key, { ref: r.ref }), menu.postPurchase()).catch(() => {});
}

async function fulfillOrder(ctx, order) {
  switch (order.kind) {
    case "xpress_listing":
    case "tiered_listing":
      return fulfillListing(ctx, order);
    case "trending":
      return fulfillTrending(ctx, order);
    case "banner":
      return fulfillBanner(ctx, order);
    case "mass_dm":
      return fulfillMassDm(ctx, order);
    default:
      throw new Error(`unknown order kind: ${order.kind}`);
  }
}

module.exports = {
  fulfillOrder,
  fulfillListing,
  fulfillTrending,
  fulfillBanner,
  fulfillMassDm,
  postMedia,
  _bannerCoinOf: bannerCoinOf,
  bannerFigures,
  _successBanner: successBanner, // buyer copy — tested directly (see banner.test.js)
  _successTrending: successTrending,
  _successListing: successListing,
  // The artwork path. Exported because "the banner drew the Dexvra mark over a
  // token whose logo we had" is invisible to a source scan: both the broken and
  // the fixed version call fetch() with a url, and only DRIVING them says which
  // url. See bannerLogo.test.js.
  _fetchLogoUrl: fetchLogoUrl,
  _fetchLogoUrlX: fetchLogoUrlX,
  // Public as well: the free-listing artwork lookup and the auto-lister's
  // announcement read logos through it (services/listingLogo, autoLister).
  fetchLogoUrlX,
  // The review card warms the artwork before payment; the post reads it back.
  warmLogo,
  // Read by the listing review card too (handlers/listing reviewPhoto), so the
  // card and the post share one fetch and one warm cache.
  fetchLogoUrlWarm,
  _fetchLogoUrlWarm: fetchLogoUrlWarm,
  readArtwork,
  _finalLook,
  _finalLookRun: finalLook,
  _resetWarm: () => warmed.clear(),
  _pinLogo: pinLogo,
  _PIN_LOGO_MS: PIN_LOGO_MS,
  _photoSource: photoSource,
  _LOGO_PROXY_MS: LOGO_PROXY_MS,
  // The post's own market read, exported so `post:check` DRIVES it rather than
  // asking the indexers its own way. A check with a second copy of the question
  // is how `fonts:check` printed nine green ticks over a banner publishing
  // boxes — it measured a font stack that renderer did not draw with.
  readPostMarket,
  _readPostMarket: readPostMarket,
  _adoptChainLogo: adoptChainLogo,
  // The two halves of "the broadcast IS the listing card". Exported because a
  // source scan cannot tell a listing post from a fabricated string, and
  // because the media TYPE is the thing that decides whether 12,000 people get
  // artwork or an error.
  _listingBroadcast: listingBroadcast,
  _broadcastMedia: broadcastMedia,
  // The ONE door a paid broadcast goes through — the standalone /massdm product
  // and the listing add-on both call it. Exported so a test can DRIVE it rather
  // than read it: a queue that silently refuses every message is a wiring that
  // does nothing, and it refuses beautifully.
  queueBroadcast,
};
