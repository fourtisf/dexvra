# DexVote — notes for AI agents and contributors

DexVote is community token voting for Dexvra: an Express + MongoDB server, the Telegram bot
**@dexvrabot** (Telegraf) and a React/Vite website + Mini App. It follows the system of Fourtis'
FourVote (activation, per-vote banners, DexRank rounds every 48 h, trending, Buy Votes).
Read `README.md` first; it documents every behaviour.

## One bot token, two apps (relay mode)
- @dexvrabot is ALSO the main Dexvra bot (`bot/` in the repo root), and that bot is the only process that
  polls it. Never make DexVote call `launch()`/`getUpdates`/`deleteWebhook`/`setMyCommands` on that token:
  two pollers get 409 Conflict and one of them goes deaf.
- The main bot forwards DexVote's updates to `POST /internal/telegram` (`bot/src/dexvoteRelay.js`):
  `dv_` callback data, `/dexvote` `/dvsetup` `/dexrank` `/dextrending` `/delact` and every `/dv…` command,
  `/start vote|dexvote|dv…`, and the next message of a user DexVote is waiting on (`awaiting()`).
- **New DexVote command or button:** give it a `dv…` command name or `dv_` callback data, or add it to
  `COMMANDS` in `bot/src/dexvoteRelay.js`. Otherwise it never reaches DexVote.
  `bot/test/dexvoteRelay.test.js` fails if the main bot ever registers a command or button DexVote routes.
- Bare CAs in groups belong to the main bot's buy bot; in relay mode DexVote ignores them.
- **A dropped CA can still activate DexVote:** the buy bot's card ("Activate the buy bot for this token?",
  `bot/src/group/setup.js`) carries **⚡ Activate DexVote** with callback data `dv_actca_<address>`
  (`dexvoteRelay.activateCallback`; no button when it would pass Telegram's 64-byte limit, or with the relay off).
  DexVote handles it (`bot.action(/^dv_actca_/)`): group admins only, "already active" answered as a toast,
  and the activation ack is a NEW message so the buy-bot card stays usable.
- **Channel posts carry no buttons** (vote mirror and trending post): the 📊 DexRank button was removed at the
  operator's request. Telegram draws a button icon in a channel only for a bot that owns a Fragment username, so a
  channel button could never be premium anyway (`bot/src/channels/postButtons.js`, `POST_BUTTON_ICONS`).

## Website: https://dexvra.io/dexvote
- **Part of dexvra.io:** `https://dexvra.io/dexvote` is a page of dexvra.io itself (`src/app/(site)/dexvote`: the site's
  rail, header, ticker and phone nav) that frames this app at `/dexvote/app` (`src/components/DexVoteFrame.tsx`,
  `src/lib/dexvoteEmbed.ts`). Framed, the app is "embedded" (`web/src/embed.js`): no page background, links open on
  dexvra.io (`<base target=_top>`), it reports its height and tab to the page. A browser that lands on `/dexvote/app`
  is sent back to `/dexvote`; a Telegram launch (`tgWebApp` in the URL) of `/dexvote` goes to `/dexvote/app` alone.
  Mini App `web_app` buttons open `render.appUrl()` (`/dexvote/app`).
- **dexvra.io's service worker never touches `/dexvote`** (`public/sw.js`). DexVote's API is `/dexvote/api/`, not
  `/api/`, so it fell into the worker's cache-FIRST branch: a browser kept the first leaderboard it ever fetched (the
  site showed 1 token while the channel pinned 13; a hard refresh showed the truth). The cache name was bumped so old
  copies are deleted, and every API GET carries `_=<time>` (`src/lib/serviceWorker.test.ts` runs the worker).
- dexvra.io's `next.config.mjs` forwards everything UNDER `/dexvote/` (`/dexvote/:path+`) to this server (port 8080),
  path intact. `/dexvote` itself is the dexvra.io page.
- Every public route is mounted under the path of `PUBLIC_URL` and at the root; the web build reads the same
  `PUBLIC_URL`. Never write `/api/...` or `/favicon.svg` as absolute paths in `web/`: use `import.meta.env.BASE_URL`.
- Bot links come from `render.siteUrl(view)` (no trailing slash under a path). `test/basePath.test.js` covers it.
- **Layout (2026-12-17):** ONE column. A top line (name, Log in / Sign up); a ROUND PANEL (Live + round, the headline
  "Vote your token to the top", the reset clock as four tiles, and a foot row: tokens, votes this round, cooldown);
  then **Leaderboard**: every token as its own card (rank, logo, token, votes, vote); the top 3 that have votes carry
  a trophy, a metal ring on the logo and a faint metal wash. A token without artwork gets a monogram in its own colour.
  Then "Got a token?" as a band and how it works as four steps. Depth is soft light and fine borders. Tried and
  rejected by the operator: a leader hero + race bars + tiles ("too strange"), and a flat table ("looks bad"). One
  board only (DexRank): the DexTrending and Winners tabs were removed, old `?view=` links land on DexRank.
  **No three-card podium and no side column**: that arrangement is FourVote's, and the operator asked for DexVote not
  to look like it. No footer when embedded (dexvra.io has its own).
- **Look:** dexvra.io's own visual language, so the framed app reads as one page with the site: near-black surfaces
  (`--bg #090c12`, `--panel`, `--card`), white hairlines, Sora for titles and figures, JetBrains Mono for small labels,
  Inter for text, ONE accent (cyan). Row vote buttons are the SAME quiet outlined pill that fills on hover. Every vote count is in Sora. No gradients on buttons, no glow, no purple. **The website
  draws NO emoji** (operator's choice, 2026-12-17: the pack's animated emoji looked out of place there; the premium
  pack is for Telegram messages only). Ranks are numbers; the top 3 carry a drawn trophy (gold / silver / bronze) and vote counts are plain white, chains show ONLY the logo, no name (name = tooltip; text only when a logo file is missing), from dexvra.io's own
  `/chains/<chain>.svg` logos, the vote button has an SVG bolt. dexvra.io's sidebar links `/dexvote`.
- **Accounts (website): email + password** (operator's choice, 2026-12-17: first a bot code, then an email code, then
  "create account must ask for a password"). The address is proved ONCE with a mailed 6-digit code.
  - **Create account / reset password:** `POST /api/auth/email {email, password, mode: "signup"|"reset"}` mails the
    code (`services/mailer.js`, any SMTP provider: `SMTP_URL` or `SMTP_HOST/PORT/USER/PASS`, plus `MAIL_FROM`) and
    returns a login code + a secret only that browser holds; `POST /api/auth/link/claim` trades code + secret + OTP
    for the session and only THEN writes the account (`models/Account.js`: the id and a scrypt hash). 5 wrong codes end
    it (`services/webLogin.js`, in memory, 10 min). Sign-up for an email that has an account is 409; a reset without
    one is 404. **Without SMTP settings these answer 503**; a mail that could not be sent is an error, never "sent".
    **`npm --prefix dexvote/server run mail:setup`** (the sending address after `--`) sets SMTP up in one go (MX lookup, hidden password
    prompt, login + test mail BEFORE writing `.env`, `pm2 restart dexvote`; `scripts/mailSetupLib.js`, `test/mailSetup.test.js`).
    **`npm --prefix dexvote/server run mail:check`** says which SMTP settings are missing (names only) and logs in to the
    SMTP server without sending; with an email address after it, it sends a test code there. The live site answered
    "Accounts are not set up yet" on 2026-12-18 because SMTP was never set: the operator's Gmail needs an APP password.
  - **Log in:** `POST /api/auth/login {email, password}`. ONE answer for a wrong password and an unknown email; five
    wrong passwords lock the account 15 min (`services/passwords.js`); a reset opens it. Works without SMTP.
  - The address is NOT stored: the account/voter id is `em_` + HMAC(SESSION_SECRET, normalised address), the public
    name is masked (`al•••`), because vote banners are public. **Changing `SESSION_SECRET` orphans every account.**
  - One mailbox = one account as far as an email can say: case, `+tags` and Gmail dots are folded, throwaway-mail
    domains refused, one address mailed at most once a minute and 6 times an hour (`services/emailLogin.js`,
    `test/emailLogin.test.js`). An email is still weaker than a Telegram id: watch the reports channel for abuse.
  - **The ONE account box is dexvra.io's**, in its header beside Connect Wallet (`src/components/AccountLogin.tsx`,
    `src/lib/account.ts`): Log in / Create account tabs, Forgot password. It calls this API at `/dexvote/api` and keeps
    the session under the localStorage key this app reads (`dexvote.session`); both sides listen for `storage`.
    **This app has no login box of its own:** framed, its Log in / Sign up buttons (and a vote without a session) ask
    the page to open that box (`tellShell({type: "login"})` → `OPEN_LOGIN_EVENT`); alone in a browser it goes to the
    page that frames it. The password rule (8–128) is the same on both sides (`src/lib/account.test.ts` reads both).
  - The Mini App still signs in by Telegram itself; the bot's `/start dvlogin_` code and `/api/auth/link` still exist
    server-side but the website no longer uses them.
- **Live, the same board as the channel pin:** `/api/leaderboard` is `rankRows`, the very rows `jobs.updateBoard` pins.
  Every Token write (any vote, a reset, a seed, an admin edit) bumps `services/live.js` (a schema hook in
  `models/Token.js`); that ONE signal pushes `event: board` on `GET /api/live` (Server-Sent Events) so the site reloads in
  under a second, and re-edits the pinned board. The site polls every 5 s as a fallback, reloads when the tab comes
  back, shows "● Live", drops late answers for another tab, and every `/api` answer is `Cache-Control: no-store`
  (`test/live.test.js`, `test/boardLive.test.js`). The signal is in-process: every writer is the `dexvote` process.

## Channels
- **DexVote channel:** [@dexvravote](https://t.me/dexvravote) (`DEXVOTE_CHANNEL`, default). Every vote banner is
  mirrored there, the pinned DexRank board is kept there (titled "DexRank — Top N", N = the tokens on it in the
  pack's premium badge, at most 50; re-edited as votes and tokens arrive), round results are posted there. @dexvrabot must be an admin.
- **Premium emoji in channels:** Telegram strips a BOT's custom emoji in a channel. So in relay mode every post and
  edit DexVote makes in its channels goes through the main bot (`server/src/bot/channelProxy.js` →
  `POST http://127.0.0.1:8081/dexvote/channel`, header `x-dexvote-relay-secret` → `bot/src/dexvoteChannel.js`), which
  posts it with the Dexvra GramJS Telegram Premium account, like Fourtis' channels. The proxy sits below the premium
  wrapper, so it receives finished `<tg-emoji>` HTML. If the main bot does not answer, the post goes out as the bot
  (plain emoji) and the proxy rests for a minute: a post is never lost. Channel media is sent as a local PATH
  (`poster.sendBanner`), because a Bot API file_id means nothing to GramJS. Pins stay with the bot.
  - Needs: the premium account is an admin of @dexvravote with "Post messages" and "Edit messages of others" (to edit
    the board the bot posted earlier); `DEXVOTE_RELAY_SECRET` (or `INTERNAL_API_TOKEN`) the same on both sides.
  - `DEXVOTE_CHANNEL_PROXY=0` turns it off (either side); `DEXVOTE_CHANNEL_PORT` / `DEXVOTE_CHANNEL_PROXY_URL` move it.
- **Every vote reaches the channel:** a vote on a token in NO group (a seeded token voted from the website or the
  Mini App) is posted to @dexvravote by `poster.postChannelVote`; before, it reached no chat at all
  (`test/channelVote.test.js`, the one test that turns the channel on).
- **Every group that runs the token hears the vote** (`poster.announceVote`, 2026-12-18): a vote from the website, the
  Mini App or any group posts the vote banner in EVERY group where that token is active, and once in the channel.
  `castVote()` counts it on one Token document; before, only that document's group got the banner, and a website vote
  that landed on the seed document reached no group at all (`test/channelVote.test.js`).
- **Speed:** the channel copy of a vote is queued BEFORE the group post (it used to wait for it), and the main bot
  uploads each clip file ONCE: later posts reuse the sent media (`bot/src/gramjs.js` media cache, keyed by path, size
  and mtime; a refused copy is uploaded again). Each channel vote logs its lag:
  `[poster] channel vote SYM: Ns after the vote (queue Ns, send Ns, via gramjs)`.

## Brand rules (Dexvra)
- **Name:** "Dexvra" (the platform), "DexVote" (this product), "Dexvote" (the verb, as in "⚡ Dexvote It!").
- **Logo:** the Dexvra diamond, in **blue**: `#9FF8FF → #22D3EE → #12B9E0 / #2563EB`.
  Use it **transparent**, with no dark tile or black background behind it.
  The files are in the Dexvra repo at `public/brand/`, and the vector is `public/icons/icon.svg`.
- **Palette:** background `#03040A`–`#0B0D26` (deep navy), accent cyan `#22D3EE`, blue `#2563EB`,
  light `#7DF9FF`. Do not use green or purple as the main logo colour.
- **Font:** Inter Display (bundled in `video/fonts/`, SIL OFL).
- **Originality:** DexVote's videos and banners are its own designs. Do not copy MoonVote's, FourVote's
  or any other product's artwork, animation or layout.

## Premium emoji: always the Dexvra pack
- **The pack:** https://t.me/addemoji/dexvra_by_dexvrabot (set name `dexvra_by_dexvrabot`,
  "Dexvra Emoji by @dexvralisting").
- **Slots, not literal ids:** every emoji the bot writes in a message is a slot in
  `server/src/bot/render.js` (`DEFAULT_EMOJI`, 31 slots, plus the rank medals 🥇 🥈 🥉).
  - Write the slot's plain character (or `render.emoji(cfg, "slot")`) and never hard-code a `custom_emoji_id`.
  - `server/src/bot/premiumEmoji.js` swaps the plain character for the pack's premium emoji in every HTML text
    and caption the bot sends or edits.
  - **A new emoji in a message** needs a slot in `DEFAULT_EMOJI` (and an alias in `ALIASES` if the pack might
    use another character), or it stays plain.
- **Verified live (2026-12-16):** premium emoji from this pack render in a real Telegram group for the
  Dexvra bot (a "NEW BUY ALERT" post with 💎 ⚡ 📈 💰 $ and more, all premium). So Telegram lets the bot send them;
  do not treat premium emoji as unsupported or "might fall back". Screenshot: `docs/premium-emoji-live.png`.
- **Send HTML:** messages go out with `parse_mode: "HTML"`, or they cannot carry premium emoji.
- **Buttons (Bot API 9.4 `icon_custom_emoji_id`):** `premiumEmoji.js` also decorates every inline button the bot
  sends in a private chat or a group: a LEADING emoji that has a premium id (slot, rank or any pack emoji,
  `Config.packIds`) becomes the button's icon and is removed from the label. Emoji-only labels, trailing emoji and
  ✖/🔢 stay plain. Channel posts (`@dexvravote`, the configured channels) keep plain buttons: Telegram allows icons
  only in private chats and groups. If Telegram refuses an icon, the message is resent plain and icons pause 1h.
  Existing installs fetch the whole pack once at boot (`ensurePackIds`). Write buttons with the plain emoji first.
- **Chain logos and counts:** `render.chainLabel` shows the pack's chain logo (`CHAIN_EMOJI`: 🟣 solana, 🔷 ethereum,
  🔶 bsc, 🔵 base, 🪶 robinhood, 🔺 tron, 🌀 elysium; each is the first pack emoji uploaded under that character, see
  `public/brand/emoji/manifest.json`), else `[chain]`.
- **Numbers are premium badges:** the pack has number badges **1–20** (`n1`…`n20`; 11–20 all uploaded under 🔢, in
  order). `premiumEmoji.numberIdsOf` reads them into `Config.numberIds` (once, at import or at boot): the k-th 🔢 of the
  set is 10+k, the same rule as the main bot's `npm run emoji:ids`.
  `render.countEmoji` writes 1–20 as one badge and larger numbers digit by digit; `render.rankLabel` writes
  "DexRank: #2" as the 2 badge; board positions 4–20 use the badges too. The pack has no 0, so a number above 20
  containing 0 stays plain.
- **Token links:** `$SYM` links to `https://dexvra.io/token/<chain>/<address>` (`render.tokenPageUrl`, any token),
  never DexScreener unless that page cannot be built.
- **Not covered:** `answerCbQuery` toasts. Telegram shows plain text there.
- **How the pack gets in:**
  - The bot imports the pack on its first start (`config.emojiPack`, env `DEXVOTE_EMOJI_PACK`).
  - Operators can re-import it, or override single slots, in `/dvsettings` → ✨ Look & Wording → ✨ Premium Emojis.
  - The import never runs again once a pack is stored, so operator choices are kept.

## Media
- **Media of every DexVote post:** the ACTIVATED video for the activation, which is posted ONCE and pinned (no heartbeat repost: removed at the operator's request); for votes, reminders,
  trending and the channel mirror, the token's **own vote video**: the DexVote intro (`video/scene.html`: the token's
  card with logo, $TICKER, name · chain, "+1 vote", the Dexvoted button), rendered once per token in the background
  (`activationVideo.renderVote`, started at activation and at the first vote, `--scene intro --gif`, 960px, ~0.5 MB,
  cached as `DATA_DIR/videos/vote-*.mp4`; bump `VOTE_SCENE_VERSION` when `scene.html` changes).
  **ONE look for every vote** (operator, 2026-12-18: "bot selalu make gif yang di gambar ke 2"):
  - a token without a logo gets its own intro too, with a MONOGRAM (first letter on a disc in its own colour,
    `activationVideo.monogramFor`) instead of the generic clip;
  - `jobs` runs `poster.prerenderVotes` every 5 min: every active token without its vote video is rendered ahead of its
    votes, busiest first, at most 3 in the queue (seeded tokens are never activated, so nothing else rendered theirs);
  - the generic clip posted until a token's render is ready (or while the renderer is down) is the SAME intro's opening:
    diamond → DexVote logo, held (`node video/render.js --scene brand --gif --out server/assets/vote.mp4`). The old
    diamond "+1" clip (`scene-vote.html`) is no longer used.
  - **So it cannot happen silently again:** every vote post that could not use the token's own video is noted; a token
    still on the generic clip 30 min later (`DEXVOTE_VIDEO_STUCK_MS`) while the renderer is up is told to the operators
    (`poster.watchStuck`, once per 12 h per token). **`npm --prefix dexvote/server run video:status`** lists, per active
    token, whether its own vote video exists and whether the box can render (exit 1 otherwise). A test pins the generic
    clip as the wide intro opening, so the old square clip cannot come back by accident (`test/prerender.test.js`). `poster.sendBanner` falls back to the
  drawn banner photo only when video is off (`activationVideoEnabled`) or Telegram refuses it.
- **Banner buttons:** 📊 DexRank → the website (`render.rankUrl()`), ⚡ DexVote → the DexVote channel
  (`render.channelUrl(cfg)`).
- **The ACTIVATED video files:**
  - The scene is `video/scene-activated.html`; the generic render is `server/assets/activated.mp4`.
  - Per-token renders are made by `server/src/bot/activationVideo.js` → `video/render.js`.
  - When the scene changes, bump `SCENE_VERSION` and re-render the generic file:
    `node video/render.js --scene activated --out server/assets/activated.mp4`.
- **The renderer runs on the server's Node (18.19.1 today).** Playwright 1.62+ needs Node 20, so `video/package.json`
  pins **1.61.1**, the last release that accepts Node 18. Do not bump it without upgrading Node on the server for every
  process. `npm --prefix video run check` tells an operator whether the box can render and what to fix.
- **`npm run deploy` installs the renderer** (`dexvote/video`: `npm ci` + `playwright install chromium`, then
  `check.js`) on every dexvote/ change. Before that it never did, so the 1.61.1 pin never reached the box and every
  render failed: votes kept the generic clip. A missing or refused renderer (incl. "requires Node 20") now PAUSES
  rendering for 30 min and is tried again, so a box fixed by hand recovers without a restart.
- **So it cannot happen silently again** (the operator found it from a screenshot):
  - **At boot** DexVote runs `video/check.js` (`activationVideo.probe`); a box that cannot render is reported at once.
  - **Operators are TOLD**: renderer down (missing, refused, or 3 renders in a row failing) → one message to
    `DEXVOTE_REPORTS_CHANNEL`, else to every `ADMIN_IDS` DM, with the reason and the fix; again every 12 h while it
    lasts; and "✅ rendering again" once it works (`poster.opsAlert`).
  - **`src/lib/deployScript.test.ts` fails** for any `package.json` in the repo that `npm run deploy` never installs.
- **Intro video:** `video/scene.html`. Scenes are pure functions of time (`window.render(t)`), so every frame is deterministic.
- **Telegram encoding:** H.264 Main profile, `yuv420p`. GIF-like loops have **no audio track**, so Telegram's
  `sendAnimation` loops them.
- **Keep GIF-like loops LIGHT:** 720×720, CRF 24, ~1.2 Mbps cap, 1 s GOP (`render.js` does this by default; about
  300–700 KB per file). Telegram downloads a GIF whole before it plays it, and the first 1080px / 2.7 Mbps renders
  (1.2–1.4 MB) started late and stuttered on phones. A re-encode of the per-token renders needs a `SCENE_VERSION` bump.

## The board between and across rounds
- **Every 48 h (`periodDays`) all counts reset to 0 and every token STAYS on the board** (`services/rounds.js`).
- **Seeded tokens** (`SEED_GROUP_ID`, "DexScreener Top Boosted", `seedLimit` in /dvsettings): real top boosted tokens
  with 0 votes, so the board is never empty. `jobs.js` tops the board up every 30 min (`topUpSeeds`), not only at
  the round boundary. At the boundary the unvoted seeds are replaced; **a seed that got real votes stays** (its
  votes reset like everyone's).
- **No synthetic votes.** Seeds start at 0 and only real people move them. See the rule below.

## Engineering rules
- **Tests:** run with `npm --prefix server test` (jest, needs MongoDB at `TEST_MONGO_URI`, default `127.0.0.1:27017`).
  Telegram is faked by replacing `Telegram.prototype.callApi`.
- **Counts:** every counter changes through atomic claims (cooldown upsert, round boundary, invoice
  pending → paid → credited, trending threshold). Keep it that way.
- **No fake votes:** DexVote does not fake votes. Do not add a vote-bot, synthetic votes, or anything that votes
  without a real account behind it (declined several times, including "like Fourtis' auto vote, just copy it", and
  "the system should auto vote the top 10 every minute": that one became system points, below, which are not votes).
- **System auto adds SYSTEM POINTS, never votes** (2026-12-18, `services/systemAuto.js`, `models/SystemAuto.js`,
  `models/SystemPoint.js`). What the operator asked for: ONE switch in **@dexvraadminbot → ⚡ DexVote System Auto**
  ("auto vote is a system not about the admin", "hapus kategori admin on") that, once ON, runs by itself: every minute
  +1 for one token of the DexRank top 10, the token drawn at random and kept for a random 1–5 minutes, so every token
  gets a different number. Asked for as VOTES, and declined as votes several times: they would be votes with no account
  behind them, inside a count that is sold (Buy Votes), that trends a token at every 1,000 and that the public reads as
  community support. What was built, with the operator's "Buat angka sistem": the same mechanics, as a SEPARATE number.
  Keep every one of these, each is pinned in `test/systemAuto.test.js`:
  - a system point is written to `SystemPoint` (its own collection, keyed `<round>|<tokenKey>`) and to nothing else:
    no `Token.totalVotes` / `periodVotes`, no `Vote` document, no `claimTrending`, nothing in `Round.top`;
  - **never sum it into a vote count, never rank by it, never let it trend a token**: `rankRows` does not know it
    exists, and `systemAuto.withSystem` only attaches `systemCount` beside the votes, order untouched;
  - **never show it without its label**: Telegram rows write `· system +N` (`render.systemTag`) and the message carries
    `render.SYSTEM_LEGEND` ("They are not votes…"), also outside an operator's own `/dexrank` template; the admin panel prints
    votes and system points apart. **The website shows VOTES ONLY** (operator, 2026-12-18: "di website tidak usah ada
    system, cukup jumlah vote aja"): no system number, tag or legend, and `web/src` does not read `systemCount` at all,
    so its count is `totalVotes` alone. Hiding the number there is fine; adding it into the vote count is not. Do not rename it to "votes", "auto votes" or anything a reader takes for people;
  - ONE switch (`SystemAuto` singleton), flipped only through `POST /internal/autovote` (`app.js`, relay secret, root
    only: `panel` / `on` / `off`). No public route, nothing in @dexvrabot (`/dvauto` gets no answer, old `dv_auto*`
    buttons are answered silently), nothing per admin: the panel has no "admins with auto on" list;
  - at most one point a minute, by an atomic claim on `lastTickAt` (two processes or two timers count once); an expired
    round is rolled FIRST; a new round starts at zero; the last round's points are kept, older ones are deleted;
  - **each point is ANNOUNCED, as a system point** (operator, 2026-12-18: "setiap vote auto system diumumkan ke channel
    vote realtime, dan ke grup yang memasang tokennya"; `poster.announceSystemPoint`, called by `jobs.runSystemAuto`):
    one post in DexVote's channel (no buttons) and one in every group where the token is active and not paused (with
    the vote keyboard). It must never say a vote was cast:
    - **media = the DexVote clip that is already set** (`video.brandClip()`, `server/assets/vote.mp4`: diamond → the
      DexVote logo; it names no token and says nothing about a vote). Operator: "gifnya ga usah pake system point,
      pake gif yang sudah di set aja", so there is no "SYSTEM POINT" artwork. **Never the token's own vote video**: it
      says "+1 vote" and "Dexvoted", which is false for a point nobody cast (asked for, and declined). Never the
      ACTIVATED video or the drawn "NEW DEXVOTE" banner photo: with video off, no clip, or a group that refuses GIFs,
      the post is text;
    - **published as "Dexvra Boost", written like a vote post** (`render.systemPointCaption`). Operator, 2026-12-18:
      "dexvra boost gpp tpi copy writingnya sama seperti vote beneran". It is the vote post line for line (headline,
      `Total Dexvotes`, `DexRank`, the break-in line, the cooldown line, the Top 3 block) with two differences that
      keep it true, and a test compares the two captions so nothing else drifts: the headline is
      "$SYM has received a new Dexvra Boost!" (NEVER "a new Dexvote": nobody voted; asked for, and declined), and one
      line `Dexvra Boost: +N this round`. `Total Dexvotes` is the votes alone. No legend in the post; the board rows
      read `· boost +N` with `render.SYSTEM_LEGEND`. Never `voteCaption` itself, and no operator template;
    - nothing else a vote does: no count, no DM, no reports line, no re-captioned pin, no trending;
    - `DEXVOTE_SYSTEM_POSTS` = `channel` / `groups` keeps one, `0` turns both off, blank = both. Coalesced per token
      per chat; a group the bot left is skipped after one log line (`test/systemPosts.test.js`);
  - no DM. **The auto channel** (`DEXVOTE_AUTOVOTE_CHANNEL`, default `-1005712977711`; empty = off)
    gets a line when the switch is flipped (`systemAuto.events` → `jobs.listenSystemAuto`) and one summary an hour;
  - `jobs.runSystemAuto` runs every minute. Tests: `test/systemAuto.test.js`, `test/systemPosts.test.js`, the system
    auto test in `test/bot.test.js`, `bot/test/dexvoteAutoAdmin.test.js` (the admin bot panel, driven against a stub of the route).
- **The admins' own auto vote is RETIRED** (it was one vote per admin per round, 2026-12-17/18). `services/autoVote.js`
  only turns off what was still on (`retireAll`, at start) and keeps the auto votes already inside the current round's
  totals labelled until it resets (`castThisRound` → `autoVotes` → "N auto" on the site). Nothing casts a vote for
  anybody. Do not bring a vote-casting job back (`test/autoVote.test.js`).
- **Build stamp** (2026-12-18, `src/lib/build.js`): DexVote says which commit it runs, ONCE, at boot: the
  `[boot] build <sha>` line (before MongoDB), `.run/build/<pid>.json` through the repo's `shared/buildStamp.js`, and
  `GET /health` → `build`, `bootedAt`. `npm run deploy` reads it to rebuild and restart a DexVote that is behind and to
  verify the restart. Before, a deploy with nothing new to pull left DexVote on old code and still ended green (the
  system point announcements "did not work": they were never running).
  - Never compute the stamp on request: after a pull an old process would answer with the new commit.
  - `shared/buildStamp.js` is the ONLY file of the repo's `shared/` this app may require: `scripts/deploy.sh` counts
    it among DexVote's files (`DEXVOTE_PATHS`) and `src/lib/deployScript.test.ts` fails on any other.
  - A changed `.env` still needs `pm2 restart dexvote --update-env`: a setting is not a commit.
  - Tests: `test/build.test.js`; the deploy's side is driven in `src/lib/deployScript.test.ts` (repo root).
- **Secrets:** never commit them (`BOT_TOKEN`, `WALLET_ENC_KEY`, `.env`).
