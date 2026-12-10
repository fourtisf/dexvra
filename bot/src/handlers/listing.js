// Listing flow: Xpress Listing (instant, XPRESS tier) and Listing & Trending
// (pick a ranked tier). Guided form → review card → tier (tiered) → payment.
// Per-chain contract-address validation is enforced (the reference bot skipped it).
const { answer, toast, sendCard, sendPhotoCardX, getMediaFileId } = require("../helpers/message");
const { chainOf, isValidAddress, payChainOf, payNativeOf } = require("../config/chains");
const { RANKED_TIERS, tierPrice, tierMeta, tierLabel, tierEmoji, tierTrendingHours } = require("../config/packages");
const { fetchMarket, fetchTokenDescription } = require("../marketdata");
const figures = require("../marketFigures");
// Autofill asks every source that indexes the chain, not just DexScreener —
// on Robinhood Chain, which DexScreener does not index, pools.trade is the only
// one that knows the token at all. See discovery.js.
const { fetchTokenInfo, chainMetaWhy, padsWhy } = require("../discovery");
const { escapeHtml } = require("../helpers/format");
const { normalizeTicker, isValidTicker, sanitizeTicker } = require("../helpers/ticker");
// ⚠️ The MODULE, not a destructured startPayment. A destructured import is
// bound at require time, so a test that stubs pay.startPayment afterwards is
// never seen — and what this flow hands the payment path (the total, the coin,
// the attached broadcast) is exactly what needs pinning. The rule autoTrend.js
// and trendingPoster.js already state at their own requires.
const pay = require("./pay");
const menu = require("./menu");
const { Markup } = menu;
const tpl = require("../templates");
const listed = require("../helpers/listedGuard");
const log = require("../helpers/logger");

const URL_RE = /^https?:\/\/\S+$/i;

/*
 * ⚠️ THE AUTOFILL IS BOUNDED, because two of its three sources queue on the
 * shared GeckoTerminal budget with NO deadline of their own.
 *
 * `fetchMarket` and `fetchTokenDescription` wait on `gtTurn()` →
 * `gtSlot(PRIO_BACKGROUND)` (group/gtPairs): a queue released once per
 * GT_MIN_GAP_MS — 12 SECONDS per slot on the keyless 5/min split — capped at
 * 200 entries, i.e. up to ~40 minutes of wait before it even rejects. Every
 * background pipeline (trending poster, autoTrend, pump checker, the candle
 * reads) keeps that queue populated all day, so a USER-PROMPTED paste sat
 * behind timer jobs for minutes. From Telegram that is a prompt card standing
 * over a bot that never answers — reported verbatim as "bot tidak merespon
 * untuk paket listing setelah di minta drop ca", the day after the GT budget
 * was halved and every queue wait tripled.
 *
 * Autofill is an ENRICHMENT: every field it fills, the form lets the user
 * edit. A slow source contributes nothing and the form goes on — the same
 * rule the launchpad registry states for a dead pad. The abandoned lookup
 * keeps running and lands in its cache, so a retry gets it for free.
 */
// The clock and the lookup's options live in config/autofill — one spelling,
// shared with `launchpads:check`, which prints what this form would prefill.
const { AUTOFILL_MAX_MS, INFO_OPTS } = require("../config/autofill");
const tokenIdentity = require("../services/tokenIdentity");
const solanaMeta = require("../solanaMeta");
const sessionStore = require("../helpers/sessionStore");
const caInput = require("../helpers/caInput");

/** Test seam — the three lookups, swappable without a network. The
 *  `core._deps.providerFor` shape, for the same reason. */
const _lookups = {
  fetchTokenInfo,
  fetchMarket,
  fetchTokenDescription,
  resolveInput: (...a) => caInput.resolveInput(...a),
  // The token's own contract — what it calls itself (services/tokenIdentity.js).
  identity: (chain, address) => (tokenIdentity.enabled() ? tokenIdentity.readX(chain, address, { budgetMs: AUTOFILL_MAX_MS }) : null),
};

/** How the listing form reads the market: at the FRONT of the GeckoTerminal
 *  queue (marketdata `opts.urgent`). Nothing else changes — same GT-first
 *  order, same merge — so the form's autofill is exactly what it was, sooner. */
const FORM_MARKET = { urgent: true };

// The pair check is ONE request to DexScreener's documented pair endpoint (the
// chain is already picked), so it gets a tighter ceiling than the autofill: a
// person just pasted and is waiting for the next card.
const CA_INPUT_MS = Math.max(1000, Number(process.env.CA_INPUT_MS) || 5000);

/** Run one lookup with a ceiling. Resolves null on timeout, rejection, or a
 *  synchronous throw — an autofill source can fail, never the form.
 *  ⚠️ NOT unref'd — the gtDrain rule, one module over: a user is waiting on
 *  this timer, an unref'd one does not hold the event loop open, and a process
 *  with nothing else pending would exit with the form hung forever. It lives
 *  at most AUTOFILL_MAX_MS, so reffing it cannot keep a process alive. */
const bounded = (fn, ms = AUTOFILL_MAX_MS) =>
  new Promise((resolve) => {
    const t = setTimeout(() => resolve(null), ms);
    Promise.resolve()
      .then(fn)
      .then(
        (v) => { clearTimeout(t); resolve(v); },
        () => { clearTimeout(t); resolve(null); },
      );
  });

function emptyForm() {
  return {
    chain: null, address: null, sym: null, name: null, emoji: "🪙", overview: null,
    website: null, twitter: null, telegram: null, logoFileId: null, logoUrl: null,
    // Set from the launchpad autofill when the token has not migrated; null
    // otherwise. Declared here so the form has one shape, not two.
    bonding: null,
    // The market figures the autofill read at paste time, dated — the post's
    // fallback for any figure its own live read misses (marketFigures.js).
    market: null,
  };
}

// One clean paragraph — the overview renders on the channel post and the site.
// cpSlice, cleanOverview and autoIntro live with the rule about what a late
// read may fill (listingHoles.js), because fulfilment's final look asks the
// same question and must not grow its own copy of it.
const holes = require("../listingHoles");
const { cpSlice, cleanOverview, autoIntro } = holes;
function freshSession(ctx, patch) {
  const prev = ctx.session && ctx.session.latest_bot_message;
  ctx.session = { latest_bot_message: prev, ...patch };
}
function isListing(ctx) {
  const t = ctx.session && ctx.session.type;
  return t === "xpress_listing" || t === "tiered_listing";
}

// ── Entry ────────────────────────────────────────────────────────────────────
async function entry(ctx, type) {
  await answer(ctx);
  if (ctx.chat && ctx.chat.type !== "private") return;
  freshSession(ctx, { type, form: emptyForm() });
  const intro = tpl.render(type === "xpress_listing" ? "intro_xpress" : "intro_tiered");
  // The Xpress intro points to Listing & Trending — give a one-tap route to it
  // (a button, not just text), so nobody has to backtrack to Home to upgrade.
  const extra =
    type === "xpress_listing"
      ? [[menu.Markup.button.callback("🏆 Listing & Trending", "listing_trend_coin")]]
      : [];
  await sendCard(ctx, intro, menu.chainMenu("lc", extra));
}
const entryXpress = (ctx) => entry(ctx, "xpress_listing");
const entryListingTrending = (ctx) => entry(ctx, "tiered_listing");

// ── Chain pick ───────────────────────────────────────────────────────────────
async function chainPick(ctx) {
  await answer(ctx);
  if (!isListing(ctx)) return;
  const chain = ctx.match[1];
  if (!chainOf(chain)) return toast(ctx, "Unknown chain.");
  ctx.session.form.chain = chain;
  ctx.session.awaitingField = "address";
  await sendCard(ctx, tpl.render("listing_ca_prompt", { chain: chainOf(chain).label }), menu.withHome([]));
}

// ── Free-text field capture ──────────────────────────────────────────────────
async function handleText(ctx) {
  const s = ctx.session;
  const f = s.form;
  if (!f) return;
  const field = s.awaitingField;
  const input = (ctx.message.text || "").trim();

  if (input === "/skip" && ["logo", "website", "twitter", "telegram", "overview"].includes(field)) {
    // overview + logo edit prompts promise "/skip to remove" — honour it
    if (field === "overview") f.overview = null;
    if (field === "logo") { f.logoFileId = null; f.logoUrl = null; }
    // ⚠️ RECORDED, because a removal is a decision and a blank is not. The
    // second look and fulfilment's final look both fill blanks, and a blank
    // the buyer MADE — "not that picture" — would otherwise be filled with the
    // very thing they removed, on a public post.
    if (field === "overview" || field === "logo") f.removed = { ...(f.removed || {}), [field]: true };
    s.awaitingField = null;
    return showReview(ctx);
  }

  switch (field) {
    case "address": {
      // ⚠️ WHAT TOKEN DOES THIS PASTE MEAN? A DexScreener link — and the bare
      // address its URL carries — is the POOL, not the token (helpers/caInput.js).
      // The link used to be refused as "not a valid address", and the pair
      // address went on to be LISTED as if it were the contract: a paid row no
      // price read could ever find again. Resolved before anything else, so
      // every line below works on the token.
      const isLink = caInput.parseInput(input)?.kind === "dslink";
      // A link always costs a request, so the paste is answered first.
      if (isLink) await sendCard(ctx, tpl.render("listing_lookup_wait"), menu.withHome([]));
      const ref = await bounded(() => _lookups.resolveInput(input, { chain: f.chain }), CA_INPUT_MS);
      // A link we could not read in time is refused rather than guessed at: it
      // is almost always a pair, and a pair is exactly what must not be listed.
      // A BARE address that timed out goes on as typed — the behaviour that
      // shipped before this check existed.
      if (isLink && !ref) {
        return toast(ctx, tpl.render("ca_link_refused", { reason: "couldn't read that DexScreener link in time — paste the token's contract address instead, or try again in a minute" }));
      }
      if (ref && ref.refused) return toast(ctx, tpl.render("ca_link_refused", { reason: ref.refused }));
      // The link names its own network, and it wins over the chain picked one
      // screen earlier: the price is not decided until the tier step, and the
      // review card shows the chain the listing is on.
      if (ref && ref.chain && ref.chain !== f.chain && chainOf(ref.chain)) f.chain = ref.chain;
      const address = ref && ref.address ? ref.address : input;
      if (!isValidAddress(f.chain, address)) {
        return toast(ctx, tpl.render("invalid_address", { chain: chainOf(f.chain).label }));
      }
      if (ref && ref.pair) await toast(ctx, tpl.render("ca_pair_resolved", caInput.pairVars(ref.pair)));
      return captureAddress(ctx, f, address, { waited: isLink });
    }
    case "name":
      f.name = input.slice(0, 60);
      if (!s.reviewShown) {
        s.awaitingField = "symbol";
        return sendCard(ctx, tpl.render("listing_symbol_prompt"), menu.withHome([]));
      }
      s.awaitingField = null;
      return showReview(ctx);
    case "symbol":
      // Checked HERE, not at fulfilment: the site rejects a bad ticker with a
      // 400, and by fulfilment the buyer has already paid.
      if (!isValidTicker(input)) return toast(ctx, tpl.render("invalid_ticker"));
      f.sym = normalizeTicker(input);
      if (!s.reviewShown) {
        s.awaitingField = "logo";
        return sendCard(ctx, tpl.render("listing_logo_prompt"), menu.withHome([]));
      }
      s.awaitingField = null;
      return showReview(ctx);
    case "overview":
      f.overview = cleanOverview(input);
      s.awaitingField = null;
      return showReview(ctx);
    case "website":
    case "twitter":
    case "telegram":
      if (!URL_RE.test(input)) return toast(ctx, tpl.render("invalid_url"));
      f[field] = input;
      s.awaitingField = null;
      return showReview(ctx);
    default:
      return; // no active field
  }
}

/**
 * The token's contract, settled: the one-listing check, the wait card, the
 * autofill, then the review card (or the next prompt).
 *
 * Split out of handleText so the resolution in front of it — a DexScreener link,
 * a pasted pair — hands over the TOKEN, and nothing in here can ever see what
 * was typed.
 */
async function captureAddress(ctx, f, input, { waited = false } = {}) {
  const s = ctx.session;
  // One token, one listing. Checked BEFORE the autofill round-trip so a
  // repeat contract is answered immediately, and before any of the form is
  // filled in for a listing that can never be sold.
  if (await listed.blockIfListed(ctx, input, f.chain)) return;
  f.address = input;
  // The paste is ANSWERED before the indexers are asked. The lookups below
  // are bounded but still seconds long, and a prompted input followed by
  // seconds of nothing is "the button does nothing" — the report that
  // produced the atrun fix, on a text prompt. The review card (or the next
  // prompt) replaces this card, so the flow stays one live message. A link
  // was already answered with this card before it was resolved.
  if (!waited) await sendCard(ctx, tpl.render("listing_lookup_wait"), menu.withHome([]));

  // Autofill from the token's own indexer — pools.trade on Robinhood Chain,
  // DexScreener everywhere else (name/symbol/logo + socials: X/Telegram/
  // Website) — and GeckoTerminal (name/symbol/logo + project overview).
  // The indexer wins for socials. Each source has AUTOFILL_MAX_MS to
  // answer; see `bounded` for why a ceiling here is load-bearing.
  let [ds, gt, desc, own] = await Promise.all([
    // The discovery gets a budget INSIDE the form's ceiling, so a source
    // that hangs costs its own answer and never the ones that arrived.
    bounded(() => _lookups.fetchTokenInfo(f.chain, input, INFO_OPTS)),
    // URGENT: a person pasted this contract and is waiting on the card. The
    // figures this read finds are also what the paid post falls back on
    // (`f.market`), so a lookup lost to the background queue costs twice.
    bounded(() => _lookups.fetchMarket(f.chain, input, FORM_MARKET)),
    bounded(() => _lookups.fetchTokenDescription(f.chain, input)),
    // On Solana this shares the discovery's own metadata read (one request).
    bounded(() => _lookups.identity(f.chain, input)),
  ]);
  // ⚠️ THE CONTRACT DECIDES WHOSE TOKEN THIS IS. "harusnya tokenya btc not
  // ltc": the market data was read off a stranger's pool, the card said $LTC,
  // and the buyer confirmed it. When the token's own contract names a
  // different ticker from the market data, that market record is about
  // ANOTHER token: its name, logo, links, overview and figures are all dropped
  // and the contract's name is used, and the review card says so. A contract
  // that could not be read, or carries no symbol, changes nothing.
  // The name travels with the ticker it came from: the same record answers both.
  const mkt = ds && ds.symbol ? ds : gt;
  const clash = !f.sym && own && own.ok ? tokenIdentity.conflict(mkt && mkt.symbol, own.symbol, { published: mkt && mkt.name, contract: own.name }) : null;
  if (clash) {
    tokenIdentity.noteMismatch("listing form", f.chain, input, clash);
    f.identityConflict = { indexer: clash.published, contract: clash.contract };
    ds = { name: own.name || clash.contract, symbol: own.symbol };
    gt = null;
    desc = null;
  }
  const name = (ds && ds.name) || (gt && gt.name);
  const symbol = (ds && ds.symbol) || (gt && gt.symbol);
  const logoUrl = (ds && ds.logoUrl) || (gt && gt.logoUrl);
  // The project's own words: GeckoTerminal's, then the pad's — and then
  // whatever the merge carried, which is where the token's ON-CHAIN
  // metadata document lands. That one was read and thrown away: the merged
  // record's `description` was never looked at, so a pump.fun token whose
  // GT entry and pad were both silent got the auto-written intro over a
  // description its own mint publishes.
  const overview = desc || (ds && ds.description) || null;
  if (overview && !f.overview) f.overview = cleanOverview(overview);
  // ⚠️ KEPT, not thrown away. These two lookups already carry the price,
  // the market cap and the liquidity — and $SFX's paid post published
  // "Market cap: TBA · Price: TBA" minutes later because the only thing the
  // post had was ONE fresh read of its own. The market read (GT-first, with
  // DexScreener filling its holes and pickTrusted refusing a poisoned pool)
  // leads; the DexScreener profile fills what it left.
  f.market = figures.snapshotOf([gt, ds], Date.now());
  // Only when a launchpad SAID the token is on a curve. `onCurve` is
  // three-valued — true, false, or null for "no pad knows" — and treating
  // the null as true would put a bonding notice on every token nothing
  // happened to index.
  f.bonding = ds && ds.onCurve === true
    ? { progressPct: Number.isFinite(ds.progressPct) ? ds.progressPct : null, launchpad: ds.launchpad || null }
    : null;
  // An AUTOFILLED ticker has to satisfy the site's rule too. DexScreener and
  // GeckoTerminal return whatever the token deployer wrote — "SAFE MOON",
  // "PEPE🐸" — and storing that verbatim only failed at fulfilment, i.e.
  // after the buyer paid. Repair what we can; when nothing valid survives,
  // ASK instead of carrying a ticker the site will reject.
  const autoSym = sanitizeTicker(symbol || name);
  if (name || autoSym) {
    f.name = f.name || name || autoSym;
    if (!f.sym && autoSym) f.sym = autoSym;
    if (logoUrl && !f.logoUrl) f.logoUrl = logoUrl;
    if (ds) {
      if (ds.website && !f.website) f.website = ds.website;
      if (ds.twitter && !f.twitter) f.twitter = ds.twitter;
      if (ds.telegram && !f.telegram) f.telegram = ds.telegram;
    }
    // ⚠️ A FORM WITH NO SOCIALS SAYS WHY, at INFO. "Website: not set · X:
    // not set" has four causes — DexScreener has no profile for it, the pad
    // refused this box, the chain could not be read, or the creator wrote
    // none — and the review card renders all four identically. This line
    // is the difference between a diagnosis and a screenshot.
    if (!f.website && !f.twitter && !f.telegram) {
      const why = chainMetaWhy(f.chain, input);
      const pads = padsWhy(f.chain, input);
      log.info(
        `[listing] autofill ${f.chain}/${input}: no website, X or Telegram — merged from ${(ds && ds.source) || (ds ? "dexscreener" : "no source")}` +
          (why ? `; on-chain metadata: ${why}` : "") +
          (pads ? `; launchpads that did not know it: ${pads}` : ""),
      );
    }
    if (!f.sym) {
      log.warn(`[listing] autofill gave no usable ticker for ${f.chain}/${input} (symbol=${symbol ?? "-"})`);
      s.awaitingField = "symbol";
      return sendCard(ctx, tpl.render("listing_symbol_prompt"), menu.withHome([]));
    }
    s.awaitingField = null;
    const shown = await showReview(ctx);
    // ⚠️ FIRE AND FORGET — never awaited. Telegraf fetches no further
    // updates until this handler returns, so a second look that waited
    // here would make the whole bot deaf for its schedule ("mengapa bot
    // tidak bisa merespon lagi", one feature over).
    _late.started = lateFill(ctx, f, shown).catch((e) => log.warn(`[listing] second look for ${f.chain}/${input} failed: ${e.message}`));
    return shown;
  }
  s.awaitingField = "name";
  return sendCard(ctx, tpl.render("listing_name_prompt"), menu.withHome([]));
}

async function handlePhoto(ctx) {
  const s = ctx.session;
  if (!s || !s.form || s.awaitingField !== "logo") return;
  const id = getMediaFileId(ctx);
  if (!id) return;
  s.form.logoFileId = id;
  s.form.logoUrl = null; // uploaded photo wins over any autofill URL
  s.awaitingField = null;
  return showReview(ctx);
}

// ── Review card ──────────────────────────────────────────────────────────────
function reviewKb() {
  return Markup.inlineKeyboard([
    [Markup.button.callback("✏️ Name", "edit_name"), Markup.button.callback("✏️ Symbol", "edit_symbol")],
    [Markup.button.callback("🖼 Logo", "edit_logo"), Markup.button.callback("📝 Overview", "edit_overview")],
    [Markup.button.callback("🌐 Website", "edit_website"), Markup.button.callback("🐦 X", "edit_twitter")],
    [Markup.button.callback("💬 Telegram", "edit_telegram")],
    [Markup.button.callback("✅ Confirm", "approve_listing"), Markup.button.callback("🗑 Discard", "discard_listing")],
    [Markup.button.callback("🏠 Home", "home")],
  ]);
}

/**
 * "Still bonding" for a token that has not migrated yet, or "" for one that
 * has.
 *
 * Worth its own line on the review card because it changes what the buyer is
 * buying: a pre-migration token has no pool, so the chart link on its listing
 * post has nothing to plot and the market cap moves on a curve rather than on
 * trades. Saying so here is cheaper than the support message afterwards.
 *
 * Carries its OWN leading blank line so a migrated token leaves no gap — the
 * template has no line to drop, because the placeholder is not on one.
 */
function bondingLine(f) {
  const b = f.bonding;
  if (!b) return "";
  const premium = require("../premium");
  const pad = b.launchpad ? ` on ${premium.sanitizeVar(String(b.launchpad).slice(0, 30))}` : "";
  // No percentage rather than a made-up one: some pads state a progress figure
  // and some do not, and "0%" would read as a dead launch.
  const pct = Number.isFinite(b.progressPct) ? ` — **${b.progressPct.toFixed(0)}%** to graduation` : "";
  // the 🚀 is our copy, promoted here — a var never is (tpl.promoteTemplate)
  return `\n\n${require("../templates").promoteTemplate("🚀")} **Still bonding**${pad}${pct}\n_No DEX pool yet, so charts and liquidity stay empty until it migrates._`;
}

/**
 * The picture the review card is sent with — the logo the buyer is about to
 * pay to publish, so they can see it is the RIGHT one before they do.
 *
 * "harusnya bot mengirim teks pake logo juga": a Pons launch's logo is an IPFS
 * url rewritten to one gateway, and handing Telegram that URL makes TELEGRAM
 * fetch it — a cold CID on one gateway, inside Telegram's own fetch limits,
 * with no failover. It failed, `sendPhotoCard` fell back to the text card, and
 * the only trace was a debug line production does not print. The card said
 * "Logo: added ✓" over no picture.
 *
 * So the bytes are fetched HERE, through the same path the paid post uses
 * (`fulfillment.fetchLogoUrlWarm` → `/api/logo`, gateway failover included),
 * and uploaded. Same fetch, same cache: the post after payment reads these
 * bytes back instead of betting on a cold gateway a second time.
 *
 *   · BOUNDED (`REVIEW_LOGO_MS`, 6s): the card is the answer to the paste, and
 *     it may never wait on a gateway for longer than that. The fetch is left
 *     running — its result lands in the warm cache for the post.
 *   · Only a format Telegram shows as a PHOTO is uploaded (JPEG/PNG/WEBP/GIF,
 *     by magic bytes). An SVG sent through sendPhoto is an error, and the
 *     card would fall back to text anyway — so it goes the old way.
 *   · A buyer's own upload is a Telegram file id already and is sent as one.
 *   · Anything else keeps the old behaviour — Telegram is handed the url — so
 *     this can only ever ADD a picture, never lose one.
 */
const REVIEW_LOGO_MS = Math.max(1000, Number(process.env.REVIEW_LOGO_MS) || 6000);
function photoFormat(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpeg";
  if (buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (buf.slice(0, 4).toString("ascii") === "RIFF" && buf.slice(8, 12).toString("ascii") === "WEBP") return "webp";
  if (buf.slice(0, 4).toString("ascii") === "GIF8") return "gif";
  return null;
}
async function reviewPhoto(f) {
  return (await reviewPhotoX(f)).photo;
}
/** `{ photo, why }` — `why` is set whenever the bot could NOT hand Telegram
 *  bytes it had already checked, i.e. whenever the card's picture now rests on
 *  Telegram fetching a url by itself (or there is nothing it can fetch). */
async function reviewPhotoX(f) {
  if (f.logoFileId) return { photo: f.logoFileId, why: null };
  const url = f.logoUrl && /^https?:\/\//i.test(f.logoUrl) ? f.logoUrl : null;
  if (!url) return { photo: null, why: f.logoUrl ? `the logo url is not http(s): ${String(f.logoUrl).slice(0, 120)}` : null };
  const fulfil = require("../fulfillment");
  // Started now either way: the post after payment reads the warm copy back.
  try {
    fulfil.warmLogo(url);
  } catch (e) {
    log.warn(`[listing] could not warm the logo for ${f.chain}/${f.address}: ${e.message}`);
  }
  const { bounded } = require("../helpers/bounded");
  const got = await bounded(fulfil.fetchLogoUrlWarm(url).catch(() => null), REVIEW_LOGO_MS, () => null);
  const fmt = got && photoFormat(got.bytes);
  if (fmt) return { photo: { source: got.bytes, filename: `logo.${fmt === "jpeg" ? "jpg" : fmt}` }, why: null };
  const why = got && got.bytes ? "is not a photo format Telegram shows" : got ? `did not load (${got.why || `status ${got.status}`})` : `did not load within ${REVIEW_LOGO_MS}ms`;
  // INFO, not WARN: this is not the outcome yet — Telegram may still fetch the
  // url and the card may still carry the picture. `showReview` warns once, on
  // what the buyer actually got; warning here too paged the ops channel over
  // cards that went out fine.
  log.info(`[listing] review card: logo for ${f.chain}/${f.address} ${why} — handing Telegram the url instead: ${url}`);
  return { photo: url, why: `our fetch ${why}` };
}

/**
 * "bagaimana agar masalah ini tidak terjadi lagi — bot harus mengirim teks with
 * logo". The fix above makes the picture likelier; it cannot make it certain —
 * a cold CID on every gateway, or Telegram refusing a url, still ends in the
 * text card. And a text card is INVISIBLE from the ops side: it reads "Logo:
 * added ✓", the buyer sees no picture, and the operator only learns of it from
 * a screenshot — which is how this was found.
 *
 * So the PROMISE is watched, not the causes: a card whose token HAS a logo and
 * that went out WITHOUT one is a WARN naming the token and every reason, which
 * `log.warn` mirrors to the ops channel with its own de-duplication (a buyer
 * editing five fields re-renders the card five times; that is one incident).
 * A token with no logo pages nobody — that card is right to be text.
 */
function reviewPictureMissed(f, outcome) {
  const wanted = !!(f.logoFileId || f.logoUrl);
  if (!wanted || outcome.photo) return null;
  const why = [outcome.fetchWhy, outcome.sendWhy].filter(Boolean).join("; ") || "no picture could be sent";
  const sym = f.sym ? `$${String(f.sym).replace(/^\$/, "")}` : "?";
  return `[listing] review card for ${sym} ${f.chain}/${f.address} went out WITHOUT its logo — the buyer saw "Logo: added ✓" over no picture (${why}). The paid post fetches it again and repairs it after posting; check the url: ${f.logoUrl || f.logoFileId}`;
}

async function showReview(ctx) {
  const f = ctx.session.form;
  ctx.session.reviewShown = true;
  // Guarantee the listing has an overview — the bot writes one automatically if
  // none was fetched/typed, so nothing ever posts as "not set".
  if (!f.overview) f.overview = autoIntro(f);
  const premium = require("../premium");
  const v = (x) => (x ? premium.sanitizeVar(x) : "not set");
  const text = tpl.render("review_card", {
    chain: chainOf(f.chain).label,
    // the network's own mark, the one the channel post leads its Network line with
    chainEmoji: require("../channels/format").chainEmoji(f.chain),
    name: v(f.name),
    symbol: f.sym ? "$" + premium.sanitizeVar(f.sym) : "not set",
    address: premium.sanitizeVar(f.address),
    logo: f.logoFileId || f.logoUrl ? "added ✓" : "not set",
    bonding: bondingLine(f),
    overview: f.overview
      ? premium.sanitizeVar(Array.from(f.overview).length > 160 ? cpSlice(f.overview, 157).trimEnd() + "…" : f.overview)
      : "not set — a short intro is auto-written on the channel post",
    website: v(f.website),
    twitter: v(f.twitter),
    telegram: v(f.telegram),
  });
  // Appended WHOLE, after the operator's template (premium.appendBlock): a
  // saved review_card would otherwise never show it.
  const shownText = f.identityConflict
    ? premium.appendBlock(text, tpl.render("review_identity_warn", { indexer: f.identityConflict.indexer, contract: f.identityConflict.contract }))
    : text;
  const { photo, why: fetchWhy } = await reviewPhotoX(f);
  let r;
  if (photo) r = await sendPhotoCardX(ctx, photo, shownText, reviewKb());
  else r = { msg: await sendCard(ctx, shownText, reviewKb()), photo: false, why: null };
  const missed = reviewPictureMissed(f, { photo: r.photo, fetchWhy, sendWhy: r.why && `Telegram refused the photo: ${r.why}` });
  if (missed) log.warn(missed);
  return r.msg;
}

// ── The second look ──────────────────────────────────────────────────────────
/*
 * "ini token ada logo website dan x tpi bot kita tidak bisa baca itu" — $KVR,
 * a pump.fun launch three minutes old, came back `Logo: not set · Website: not
 * set · X: not set` beside its pump.fun page drawing all three. The token's
 * own on-chain metadata (solanaMeta.js) is what fills those, and it had been
 * shipped and measured working on the box for BINWISE the day before.
 *
 * What it could not survive is ONE CLOCK. The form asks once, inside
 * AUTOFILL_MAX_MS, and every way that read misses is transient: an RPC that
 * answers 429 for a few seconds under the buy bot's polling, or a CID minted
 * minutes ago that no gateway has cached yet. A miss there was PERMANENT — the
 * review card said "not set" and only the buyer typing it all in could change
 * that, about artwork that was one gateway away. The pattern logoRepair.js
 * already applies to a paid post, applied to the form.
 *
 * So a Solana form that came back without its logo or without any social gets
 * a second look, shortly after, and the review card is REPLACED when it finds
 * something — holes only: nothing the buyer typed, uploaded or that the first
 * read found is ever overwritten.
 *
 * ⚠️ GUARDED BY THE LIVE SESSION, not the `ctx` it started from. Every flow
 * entry replaces the session wholesale, so through the old `ctx` a buyer who
 * moved on is invisible — and a review card repainted over the tier picker or
 * a new flow would be worse than the blank it fixes. The card is touched only
 * while it is still the chat's latest card, the form is still this form, and
 * no edit prompt is open. Checked once before any work and once again
 * immediately before the send, with the picture already fetched so that window
 * is milliseconds.
 *
 * ⚠️ Only when it can change something: a read that ANSWERED (`settled`) says
 * the same for fifteen minutes, so after one look that finds nothing new over
 * a settled answer, the schedule stops.
 *
 * `LISTING_LATE_FILL_MS` is the schedule (comma list, ms after the card);
 * `0`/`off` disables it. Blank is the default — never "no time at all".
 */
const LATE_FILL_MS = (() => {
  const raw = String(process.env.LISTING_LATE_FILL_MS == null ? "" : process.env.LISTING_LATE_FILL_MS).trim();
  if (raw === "") return [4000, 15000];
  if (/^(0|off|false|no)$/i.test(raw)) return [];
  return raw
    .split(",")
    .map((x) => Number(x.trim()))
    .filter((n) => Number.isFinite(n) && n >= 0)
    .slice(0, 4);
})();

/** Seams for the tests: the live session, the schedule and the wait. The wait
 *  is NOT unref'd — the test awaits it, and an unref'd timer lets the loop
 *  empty under an awaited promise. */
const _late = {
  peek: (ctx) => sessionStore.peek(ctx),
  delays: () => LATE_FILL_MS,
  wait: (ms) => new Promise((r) => setTimeout(r, ms)),
  /** The last look started by a paste — for a test to await. Nothing in
   *  production reads it. */
  started: null,
};

const { lacksArt, lacksSocials } = holes;

/** How the form's own state reads to the shared rule: what the buyer removed,
 *  and whether the overview is still the auto-written placeholder. Decided
 *  HERE, where the name and ticker are the ones the intro was written from. */
function autoState(f) {
  return { removed: { ...(f.removed || {}) }, autoOverview: !!f.overview && f.overview === autoIntro(f) };
}

/** What a second look found that the form still lacks — holes only. The rule
 *  is listingHoles.additions, shared with fulfilment's final look. */
function lateAdditions(f, info) {
  return holes.additions(f, info, autoState(f));
}

/** Is the card this look started from still the one the buyer is looking at? */
function stillOnReview(ctx, f, address, msgId) {
  const cur = _late.peek(ctx);
  return !!(cur && cur === ctx.session && cur.form === f && f.address === address && !cur.awaitingField && cur.reviewShown && cur.latest_bot_message === msgId);
}

async function lateFill(ctx, f, msg) {
  const delays = _late.delays();
  if (!delays.length || !msg || !msg.message_id || !f || !solanaMeta.covers(f.chain)) return { applied: false, why: "not applicable" };
  if (!lacksArt(f) && !lacksSocials(f)) return { applied: false, why: "nothing missing" };
  // The market data named ANOTHER token; a second look through the same
  // lookup would put that token's logo and links straight back.
  if (f.identityConflict) return { applied: false, why: "the market data named another token" };
  const { chain, address } = f;
  const msgId = msg.message_id;
  const { bounded } = require("../helpers/bounded");
  for (const ms of delays) {
    await _late.wait(ms);
    if (!stillOnReview(ctx, f, address, msgId)) return { applied: false, why: "moved on" };
    const info = await bounded(
      Promise.resolve()
        .then(() => _lookups.fetchTokenInfo(chain, address, INFO_OPTS))
        .catch(() => null),
      AUTOFILL_MAX_MS,
      () => null,
    );
    const add = lateAdditions(f, info);
    const found = Object.keys(add);
    if (found.length) {
      // The picture is fetched BEFORE the second guard, so the window between
      // the guard and the send is not a gateway round trip.
      if (add.logoUrl) await reviewPhotoX({ ...f, ...add }).catch(() => null);
      if (!stillOnReview(ctx, f, address, msgId)) {
        log.info(`[listing] autofill ${chain}/${address}: a second look found ${found.join(", ")} after the buyer moved on — not applied`);
        return { applied: false, why: "moved on", add };
      }
      Object.assign(f, add);
      log.info(`[listing] autofill ${chain}/${address}: a second look found ${found.join(", ")} — review card updated`);
      const sent = await showReview(ctx);
      return { applied: true, add, msg: sent };
    }
    if (solanaMeta.settled(address)) break; // an answer, with nothing new in it
  }
  const why = solanaMeta.lastWhy(address);
  // ⚠️ "WE COULD NOT ASK" IS SAID WHERE THE OPERATOR READS, not only in pm2.
  // $KVR's blank card was found by a person comparing it with pump.fun, and
  // every look had logged the reason at INFO — a level nobody watches. A
  // SETTLED answer means the chain was read and the creator published nothing,
  // which is not a fault and stays at INFO; an unsettled one means the token's
  // own metadata could not be read at all, across the paste and every look.
  if (!solanaMeta.settled(address)) {
    log.warn(lateUnreadLine(f, why));
    return { applied: false, why: "unread" };
  }
  log.info(`[listing] autofill ${chain}/${address}: a second look found nothing new${why ? ` — on-chain metadata: ${why}` : ""}`);
  return { applied: false, why: "nothing new" };
}

/**
 * The ops line for a review card still blank after its second look because the
 * token's own metadata could not be read. PURE, so the test calls it. Names the
 * holes, the reason, what happens next (the paid order asks once more), and the
 * check that measures it on the box — with the real mint, never a blank.
 */
function lateUnreadLine(f, why) {
  const sym = f.sym ? `$${String(f.sym).replace(/^\$/, "")}` : "?";
  const missing = holes.holeNames(f, { removed: f.removed });
  return (
    `[listing] review card for ${sym} ${f.chain}/${f.address} is still missing ${missing.join(", ") || "nothing"} — ` +
    `the token's own on-chain metadata could not be read (${why || "no answer within the budget"}), so this is ` +
    `NOT the project publishing none. The paid order asks once more before it creates the listing. ` +
    `Measure it on the box: cd /opt/dexvra/bot && npm run launchpads:check -- ${f.address}`
  );
}

// ── Edit buttons ─────────────────────────────────────────────────────────────
async function editField(ctx) {
  await answer(ctx);
  if (!isListing(ctx)) return;
  const field = ctx.match[1];
  const labels = {
    name: "name",
    symbol: "symbol (ticker)",
    logo: "logo — send it as a photo, or /skip to remove",
    overview: "project overview — 1-3 sentences about your project (shown on the listing post), or /skip to remove",
    website: "website URL (https://…), or /skip",
    twitter: "X URL (https://…), or /skip",
    telegram: "Telegram URL (https://…), or /skip",
  };
  if (!labels[field]) return;
  ctx.session.awaitingField = field;
  await sendCard(ctx, tpl.render("edit_field_prompt", { field: labels[field] }), menu.withHome([]));
}

// ── Confirm → tier / payment ─────────────────────────────────────────────────
function buildListingInput(f, tier) {
  return {
    chain: f.chain,
    address: f.address,
    sym: f.sym,
    name: f.name,
    emoji: f.emoji || "🪙",
    tier,
    overview: f.overview || undefined,
    website: f.website || undefined,
    twitter: f.twitter || undefined,
    telegram: f.telegram || undefined,
    logoUrl: f.logoUrl && f.logoUrl.startsWith("http") ? f.logoUrl : undefined,
  };
}

async function goPay(ctx, tier) {
  const f = ctx.session.form;
  const chain = f.chain;
  const price = tierPrice(tier, chain);
  if (price == null) return toast(ctx, tpl.render("pricing_unavailable"));
  const kind = tier === "XPRESS" ? "xpress_listing" : "tiered_listing";
  const label =
    (tier === "XPRESS" ? "Xpress Listing" : `${tierLabel(tier)} Listing`) +
    ` — $${f.sym} on ${chainOf(chain).label}`;
  await pay.startPayment(ctx, {
    kind,
    chain: payChainOf(chain),
    tokenChain: chain,
    native: payNativeOf(chain),
    humanAmount: price,
    // Every tier is priced per CURRENCY already, so handing the table over is
    // what lets the buyer settle in ETH instead — on Ethereum or on Robinhood
    // Chain, same amount either way. Without it there is no choice to offer and
    // startPayment arms the token's own chain exactly as it always did.
    prices: (tierMeta(tier) || {}).price,
    label,
    payload: {
      listingInput: buildListingInput(f, tier),
      logoFileId: f.logoFileId || null,
      // What fulfilment's final look needs to fill holes WITHOUT overruling the
      // buyer: what they removed, and whether the overview is the placeholder.
      autofill: autoState(f),
      // The market data named another token: fulfilment's final look may not
      // refill the logo and links from it.
      identityConflict: f.identityConflict || null,
      // Dated, so fulfilment can refuse it once it is too old to publish.
      market: f.market || null,
      trendHours: tierTrendingHours(tier),
    },
  });
}

async function approve(ctx) {
  await answer(ctx);
  if (!isListing(ctx)) return;
  const f = ctx.session.form;
  if (!f.chain || !f.address || !f.name || !f.sym) {
    await toast(ctx, tpl.render("listing_incomplete"));
    return showReview(ctx);
  }
  // The last gate before money changes hands. A ticker can still be bad here —
  // autofilled, or carried over from an older session — and the site would only
  // say so at fulfilment, with the payment already taken.
  if (!isValidTicker(f.sym)) {
    await toast(ctx, tpl.render("invalid_ticker"));
    ctx.session.awaitingField = "symbol";
    return sendCard(ctx, tpl.render("listing_symbol_prompt"), menu.withHome([]));
  }
  // Re-checked here, at the last gate before money moves: the contract step ran
  // minutes ago and the same token may have been listed in between. FAIL CLOSED
  // — unlike the earlier check, an unreachable listings API stops the sale
  // rather than risking a payment for a listing that would OVERWRITE an existing
  // one (see helpers/listedGuard.js), and fulfilment could not have created it
  // through that same API anyway.
  try {
    const dup = await listed.existingListing(f.address, f.chain);
    if (dup) return listed.sendAlreadyListed(ctx, dup);
  } catch (e) {
    log.warn(`[listing] duplicate re-check failed for ${f.chain}/${f.address}: ${e.message}`);
    return toast(ctx, tpl.render("trending_service_down"));
  }
  if (ctx.session.type === "xpress_listing") return goPay(ctx, "XPRESS");

  // Listing & Trending → tier chooser
  const chain = f.chain;
  const native = payNativeOf(chain);
  // Same badge the channel post will carry (plain char — a bot keyboard can't
  // render a premium emoji), so the buyer sees in the chooser what they get.
  const badge = (key) => require("../channels/format").tierBadgeChar(key) || tierEmoji(key);
  const rows = RANKED_TIERS.map((t) => [
    Markup.button.callback(`${badge(t.key)} ${t.label} · ${tierPrice(t.key, chain)} ${native}`, `lt_${t.key}`),
  ]);
  await sendCard(ctx, tpl.render("tier_chooser", { native }), menu.withHome(rows));
}

async function tierPick(ctx) {
  await answer(ctx);
  if (!isListing(ctx)) return;
  const tier = ctx.match[1];
  if (!RANKED_TIERS.find((t) => t.key === tier)) return toast(ctx, "Unknown tier.");
  ctx.session.form.tier = tier;
  return goPay(ctx, tier);
}

async function discard(ctx) {
  await answer(ctx);
  const { showHome } = require("./start");
  log.debug(`[listing] discarded by ${ctx.from && ctx.from.id}`);
  return showHome(ctx);
}

module.exports = {
  showReview,
  _reviewPhoto: reviewPhoto,
  _late,
  _lateFill: lateFill,
  _lateAdditions: lateAdditions,
  _lateUnreadLine: lateUnreadLine,
  _autoState: autoState,
  _reviewPictureMissed: reviewPictureMissed,
  _photoFormat: photoFormat,
  goPay,
  entryXpress,
  entryListingTrending,
  chainPick,
  tierPick,
  editField,
  approve,
  discard,
  handleText,
  handlePhoto,
  _lookups,
  _test: { bondingLine, emptyForm, AUTOFILL_MAX_MS, DISCOVERY_BUDGET_MS: INFO_OPTS.budgetMs },
};
