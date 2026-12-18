# DexVote

Community token voting: a **website** (also a Telegram **Mini App**) and the
Telegram bot **@dexvrabot**. It follows Fourtis' **FourVote** system: the same
activation flow, vote banners, buttons, 48h DexRank reset, 1,000-vote
trending, Buy Votes packages and reminders.

```
dexvote/
├── server/   Express API + Telegraf bot + serves the website (one Node process)
│   ├── src/
│   │   ├── index.js            boot: Mongo → API → bot → round watchdog
│   │   ├── app.js              Express, security headers, static site
│   │   ├── routes/api.js       REST API
│   │   ├── services/           voteService (the ONE vote path), leaderboard, rounds,
│   │   │                       trending, buyService, tokenService
│   │   ├── bot/                index (commands), poster (banners, pin, mirror, reports),
│   │   │                       jobs (reminder, Top 50 pin, dashboard, rounds),
│   │   │                       buyVotes, banner (sharp), render (captions)
│   │   ├── lib/                telegramAuth, chain, dexscreener, wallets (Buy Votes)
│   │   └── models/             Token, Vote, Cooldown, Voter, Config, Round, Invoice
│   └── test/                   jest; uses a real MongoDB
└── web/      React + Vite: DexRank, DexTrending, Winners (website and Mini App)
```

## How it works (FourVote's system)

### Activation (group admin)
1. Add @dexvrabot to the group as **admin** (it pins the banner).
2. Any of these, like FourVote:
   - `/dvsetup <contract address>` (an optional chain can follow: `/dvsetup 0x… base`);
   - paste the bare CA in the group. With the main bot (relay mode) the buy bot answers it, and its card
     "Activate the buy bot for this token?" has an **⚡ Activate DexVote** button (admins only);
   - `/dvsetup` → **🗳 Setup New DexVote** → "👇 Paste your token address below".
     If the group already runs DexVote, the active tokens are listed with 🗑 Delete buttons first.
     In a DM, Setup New opens Telegram's group picker.
3. `/dvsetup <CA>` and a pasted CA first ask **"❓ DexVote activation — Activate DexVote for this token?"**
   with `[✅ DexVote]` `[❌ Cancel]`. Only the admin who asked can confirm.
4. One message is edited through the steps: "🔎 looking up…" → "found $SYM on bsc. Building banner…" →
   "✅ DexVote activated for $SYM! Members can tap Dexvote It! every 60s."
   If the pin fails, that message says so and names the missing right.
5. The **activation banner** (token logo + $TICKER on the banner image) is posted and pinned:

```
⚡ DexVote is now ACTIVATED for $SYM

🚀 Total Dexvotes: 1,234 💎
📊 DexRank: #7
(56 more votes to break into DexRank!)

⏱ Each user gets to dexvote every 60 seconds

📊 Top 3 on DexRank
🥇 $AAA [solana] — 5,210 ⚡ …
[⚡ Dexvote It!]
[⚡ Buy Votes]
[📊 DexRank] [⚡ DexVote]
```

📊 **DexRank** opens the website (https://dexvra.io/dexvote?view=rank). ⚡ **DexVote** opens the DexVote channel
(@dexvravote, or the link set in `/dvsettings` → ✨ Look & Wording → ⚡ DexVote Button Link).

`/delact` deactivates (with a confirmation) and unpins. The votes are **preserved**: activating the same
contract again restores them.

### Voting
Tap **⚡ Dexvote It!**. Like FourVote:
- toast **"✅ You Dexvoted!"** (or "⏱ Slow down! Try again in Ns.");
- a **new vote banner** is posted in the group ("$SYM has received a new Dexvote!");
- the pinned activation banner is re-captioned with the new numbers;
- the voter gets a DM: "💎 You Have Successfully Dexvoted $SYM" with
  `↗ Return to Group`, `⚡ Dexvote Again`, DexRank (website), DexVote (channel);
- the banner is mirrored to `DEXVOTE_CHANNEL`, an audit line goes to `DEXVOTE_REPORTS_CHANNEL`.

Votes from the website / Mini App also post the group's vote banner (no DM).
One vote per user every 60s **per group DexVote**, like FourVote: the button, the Mini App and the website share
that window for the same group's token; the same token running in another group is a separate DexVote.

Telegram allows about 20 messages a minute in a group. Every post goes through a
per-chat queue that spaces messages, honours 429 `retry_after`, and **merges a
burst**: while a token's vote banner is still waiting to be sent, newer votes
update it instead of queueing more. So a busy minute posts fewer, up-to-date
banners instead of being rejected by Telegram.

### System auto (one switch; system points, never votes)
**One switch for the whole product** (operator, 2026-12-18: "auto vote is a system, not about the admin"). A Dexvra
admin turns it **ON or OFF** in **@dexvraadminbot → ⚡ DexVote System Auto** (`bot/src/admin/dexvoteAuto.js`); there is
nothing to pick and nothing per admin. The admin bot calls DexVote's `POST /internal/autovote` on this box with the
relay secret (root only, never behind dexvra.io; the path kept its old name). Once ON it runs by itself in the
`dexvote` process until somebody turns it OFF (`server/src/services/systemAuto.js`):
- **Every minute** it adds **one system point** to **one token of the DexRank top 10** (paused tokens are left out).
- The token is **drawn at random**, and the system **stays on it for a random 1–5 minutes**, then moves to another one.
  So every token ends a round with a **different number**: about 1,440 points a day in all, 2,880 in a 48 h round.
- A new round starts every token's system points at zero.

**A system point is not a vote**, and nothing in DexVote treats it as one:
- It is stored in its own collection (`SystemPoint`). `totalVotes` / `periodVotes` never move, no `Vote` is logged, the
  trending threshold never sees it, and the round results (`Round.top`) are votes only.
- **DexRank is ranked by votes only.** A token with 5,000 system points and no vote stays below a token with one vote.
- **It is always shown apart and labelled.** The pinned board, `/dexrank` and the hourly summary write
  `$SYM — 12 · system +340` with the line "system +N: points the DexVote system adds by itself. They are not votes and
  do not count for DexRank, trending or the round results." **The website shows the vote count only**: no system
  number, tag or text there (operator, 2026-12-18), and its count is `totalVotes` alone. The API gives `totalVotes`
  and `systemCount` as two fields.
- **Each point is announced, as a system point.** One post in DexVote's channel and one in every group that runs the
  token, right after the minute's point: the DexVote clip (diamond → the DexVote logo) and a caption laid out like
  the vote post (Total Dexvotes, DexRank, the cooldown line, Top 3 on DexRank) under the headline
  "System point for $SYM", with `System: +N this round (not votes)` on its own line and the line above closing it. It never uses the token's own vote video (that one says "+1 vote" and "Dexvoted") or the vote wording, and it
  does nothing else a vote does (no count, no DM, no trending post).
  `DEXVOTE_SYSTEM_POSTS` turns it off or keeps one of the two.
- The auto channel gets one line when the switch is flipped and one summary an hour.
- **Never sum the two numbers, rank by the sum, or drop the label.** Votes are what the community did, and they are
  sold (Buy Votes): a number the system made up must not be readable as one. `test/systemAuto.test.js` pins each rule.

The admins' own auto vote that existed before (one vote per admin per round) is **retired**: nothing casts a vote for
anybody any more, and an auto vote that was still on is turned off at start (`autoVote.retireAll`). Auto votes already
counted in the current round stay labelled "N auto" on the site until that round resets. @dexvrabot has no auto at all:
no `/dvauto`, the buttons of old panels do nothing, and there is no public API route.

### DexRank and rounds
- Ranked by **total votes**, one row per token (summed over groups).
- Every **48h** (`periodDays` = 2) the round ends:
  - the Top 10 is archived (Winners tab) and posted to the channels and to every group that was running;
  - **only the votes reset to 0** (trending windows too). Every group keeps its DexVote and its pinned banner:
    nobody runs `/dvsetup` again, the banner's numbers refresh by themselves;
  - the board is seeded with DexScreener's top boosted tokens (FourVote seeded its top gainers).
- Activating a token in a new group starts from the votes it already has in its highest-vote group
  (FourVote's seed); re-activating in the same group keeps that group's votes.

### Trending
Every **1,000 votes** (`trendingThreshold`) a token trends for **24h**:
- "🔥 $SYM is now TRENDING for 24h!" goes to `DEXVOTE_TRENDING_CHANNEL`;
- "🔥 $SYM is TRENDING!" is posted and pinned in the group;
- the website shows a 🔥 Trending badge.

Each crossing is claimed once, whether it came from votes or a bought package.

### Buy Votes
A group admin taps **⚡ Buy Votes**:
1. The package picker arrives in their **DM**, and the group sees a callout.
   The wallet address never appears in the group.
2. Packages are 100 / 300 / 500 / 1000 votes. FourVote's prices are the defaults:

   | chain | 100 | 300 | 500 | 1000 |
   |---|---|---|---|---|
   | solana | 0.2 SOL | 0.6 | 1 | 2 |
   | bsc | 0.075 BNB | 0.225 | 0.375 | 0.75 |
   | ethereum / base / robinhood | 0.015 ETH | 0.045 | 0.075 | 0.15 |
   | monad | 0.015 MON | 0.045 | 0.075 | 0.15 |
   | tron | 212.5 TRX | 637.5 | 1062.5 | 2125 |

3. A **new temporary wallet per order** shows the exact amount. Tap **✅ Confirm Payment** and the bot checks for 5 minutes.
   A watcher keeps checking every 20s for 24h, so a late payment is still credited.
4. When paid:
   - "✨ +N votes just landed for $SYM!" in the group;
   - the pin is refreshed;
   - the trending check runs;
   - the buyer gets a DM;
   - the funds are swept to the treasury.

Rules:
- The votes are credited exactly once per order, even if the confirm poll and the watcher race.
- Private keys are encrypted at rest (AES-256-GCM, `WALLET_ENC_KEY`).
- Funds only ever go to `TREASURY_EVM` / `TREASURY_SOLANA` / `TREASURY_TRON`.
- A failed sweep is retried every 10 minutes and listed by `/dvinvoices`.
- Operators (`ADMIN_IDS`) get packages free.
- Supported chains, as FourVote: **solana, bsc, ethereum, base, tron, monad, robinhood**. Other chains get "aren't enabled yet".

### Activation once, reminder
- **The ACTIVATED post is sent once**, at activation, and pinned (the bot needs the "Pin Messages" admin right; the
  activation reply says so when the pin fails). Nothing reposts it; a new activation replaces and unpins the old one.
- **Reminder:** after 60 minutes (`reminderMinutes`): "⚡ $SYM is waiting for your dexvote!"
- A group that removed the bot is muted until the bot is added again.

### Channels (all optional; the bot must be admin)
| env | like FourVote's | gets |
|---|---|---|
| `DEXVOTE_CHANNEL` | [@dexvravote](https://t.me/dexvravote) (default) | every vote banner + one pinned **DexRank — Top 50** (edited in place) + round results |
| `DEXVOTE_TRENDING_CHANNEL` | @FourtisTrending | trending posts |
| `DEXVOTE_REPORTS_CHANNEL` | reports channel | one audit line per vote + a pinned summary dashboard |
| `DEXVOTE_SYSTEM_POSTS` | blank = channel and groups | where each system point is announced (as a system point, never as a vote): `channel` = DexVote's channel only, `groups` = the token's groups only, `0` = nowhere |
| `DEXVOTE_AUTOVOTE_CHANNEL` | `-1005712977711` | system auto reports: one line when the switch is turned ON or OFF, and one summary an hour while it is ON (votes and system points apart); empty = off |

**Premium emoji in the channels.** Telegram removes a bot's custom emoji in a channel, so DexVote's channel posts and
edits (vote mirror, DexRank board, trending, round results) are handed to the main Dexvra bot on
`127.0.0.1:8081`, which posts them with its GramJS Telegram Premium account. Make that account an admin of the
channel with "Post messages" and "Edit messages of others". If the main bot does not answer, the post goes out as
@dexvrabot with plain emoji. `DEXVOTE_CHANNEL_PROXY=0` turns this off.

### Banners
Drawn with sharp: the token logo (a monogram when it has none) and `$TICKER` on a base image.
There are 4 kinds: `activation`, `vote`, `reminder`, `trending`.
- Upload, test and position them in `/dvsettings` → 🎬 Banners & Media.
- The activation banner is a video (below); the other three are still images.

### ACTIVATED video and vote clip
DexVote posts loop one of two videos from [`video/`](video/README.md):
- **ACTIVATED** (`scene-activated.html`): the activation post. A transparent 3D Dexvra
  diamond rolls a switch ON, then "ACTIVATED for [logo] $TICKER".
- **Vote video** (`scene.html`, 8 s): every vote banner, the "waiting for your dexvote" reminder, trending alerts and
  the channel mirror. The Dexvra diamond becomes the DexVote logo, then the token's card ([logo] $TICKER, name · chain)
  slides in, gets "+1 vote" and its Dexvote button is pressed. Rendered once per token in the background; until then
  (and for a token with no logo) the generic clip `scene-vote.html` → `server/assets/vote.mp4` is posted.

The drawn banner photo is only the fallback (video off, or Telegram refuses it).
It is sent with `sendAnimation` without an audio track, so Telegram shows it as a GIF.
1. **At once:** the generic video in `server/assets/activated.mp4` (no token on it), so activation never waits.
2. **In the background:** the server renders the token's own video, about 40 s, one at a time, cached in `DATA_DIR/videos`.
   When it is ready, it replaces the media of the pinned post (`editMessageMedia`, same caption and buttons).
   A later re-activation posts the token's own video straight away.
3. **Fallback:** if a group refuses animations, the banner photo is posted instead.
   - `/dvsettings` → ⏱ Behaviour → 🎬 Activation Video turns the video off for all groups.
   - Telegram's `file_id` is reused, so each file is uploaded once.

Per-token rendering needs Playwright/Chromium and ffmpeg on the server:

```bash
cd /opt/dexvra/dexvote/video && npm ci && npx playwright install --with-deps chromium
```
```bash
apt-get install -y ffmpeg
```
```bash
cd /opt/dexvra/dexvote/video && npm run check
```

`npm run check` says whether this server can render, and prints the fix for the first thing missing (Node version,
Playwright, Chromium, ffmpeg). Then `pm2 restart dexvote` once: after a failed render the bot stops trying until restart.

Without them the bot logs it once and keeps posting the generic video. `DEXVOTE_VIDEO_RENDER=0` turns rendering off.

### Admin panel — `/dvsettings` (FourVote's `/fvsettings`)
For operators (`ADMIN_IDS`), in a DM with @dexvrabot. Everything FourVote's panel edits, except uploading your own GIF/MP4 banners:

| Section | What it does |
|---|---|
| 🪙 **Tokens** | add a token manually (votable on the website), edit a token's votes, list all, reset votes, pause/resume, delete, reset the period for all tokens, unpause all |
| 🎬 **Banners & Media** | upload the activation / vote / reminder / trending base image, 🔬 test each one, reset to built-in, 🧹 regenerate all, 🎨 logo overlay (logo size/position, ticker size/position) |
| ✨ **Look & Wording** | ✏️ **edit every message template** (premium emoji and formatting are kept), 📦 **import the Dexvra emoji pack** + premium emoji per slot (31 slots, every emoji the bot writes), rank emojis 1–20, chain emojis, ⚡ DexVote button link, brand name and handle |
| ⏱ **Behaviour & Timing** | cooldown, activation video on/off, reminder on/off + interval, period, trending threshold + duration, seeded tokens, vote cap |
| 💰 **Buy Votes Pricing** | price of every package on every chain |
| 🛡 **Moderation & Stats** | stats dashboard, ban / unban |

**Templates** use the same placeholders as FourVote (`{symbolLink}`, `{totalVotes}`, `{rank}`, `{breakIn}`, `{cooldownSec}`, `{top3}`, `{brandHandle}`, …).
- Send the new wording as a normal message; bold, links and premium emoji are kept.
- After saving, the bot shows a preview with sample data.
- A template Telegram cannot display is rolled back, not saved.
- `/clear` returns to the built-in text.
- 18 templates: activation, vote, vote-success DM, cooldown, launcher, `/dexrank`, `/dextrending`, setup wizard, paste-CA prompt, activation confirm, active-token list, reminder, trending channel, trending group, Buy Votes invoice, owner bypass, group callout, "+N votes landed".

Inputs are only read from the operator who tapped the button, in that DM, for 10 minutes. `/cancel` stops.

#### Dexvra premium emoji everywhere
Every emoji the bot writes has a slot: ⚡ 📊 🚀 ⏱ 🔥 💎 ⏳ 🗳 ✅ ❌ ⚠️ ℹ️ 🔎 ❓ 👉 👇 📜 👤 👥 🏁 ✨ 🛡 🗑 🟢 📈 ⏸ ▶️ 🏄 ⌛ 💳 💰, plus 🥇 🥈 🥉.
- **The Dexvra pack is built in:** [`dexvra_by_dexvrabot`](https://t.me/addemoji/dexvra_by_dexvrabot)
  ("Dexvra Emoji by @dexvralisting"). The bot imports it on its first start, while no pack was imported yet;
  the log line lists any slot it had no match for. `DEXVOTE_EMOJI_PACK` names another pack, or is left empty for none.
- **Import a pack by hand:** `/dvsettings` → ✨ Look & Wording → ✨ Premium Emojis → 📦 Import Dexvra Emoji Pack, then send
  `https://t.me/addemoji/<pack>`. The bot reads the pack (`getStickerSet`) and gives each slot the pack's emoji with
  the same character (⚡ → vote, ✅ → success…). Slots with no match are listed; set those by hand (tap a slot, send the emoji).
- **Where they show:** once a slot has a premium emoji, the plain character becomes the premium one in every HTML
  text and caption the bot sends or edits. That covers banners, DMs, acks, errors, wizards, Buy Votes, round results,
  channel posts, reports, the admin panel and your saved templates (`premiumEmoji.js`, on the Telegram client).
- **Buttons:** in private chats and groups, a button's leading emoji becomes a premium icon (Bot API 9.4). Channel
  posts keep plain buttons, because Telegram allows button icons only in private chats and groups.
- **Where they don't:** pop-up toasts (plain text in Telegram).

**Verified live (2026-12-16):** the Dexvra bot's posts show the pack's premium emoji in a real group ([screenshot](docs/premium-emoji-live.png)).
If a future bot account is not allowed to send them, Telegram shows the emoji's normal character, with no error.

Shortcuts: `/dvtemplates`, `/dvbanners`, `/dvreminder`, `/dvtokens`, `/dvemoji`, `/dvranks`, `/dvchains`, `/dvstats`.

### Bot commands
| Command | Who | Where |
|---|---|---|
| `/dexvote` (launcher: Top 3, Mini App, ⚡ Dexvote $SYM!, Leaderboard, Trending) | everyone | anywhere |
| `/dvsetup [CA] [chain]` | group admin | group (or DM: group picker) |
| `/delact` | group admin | group |
| `/dexrank` (Top 50), `/dextrending` (last 24h) | everyone | anywhere |
| `/start`, `/help` | everyone | anywhere |
| `/dvsettings` + shortcuts above, `/dvinvoices` | operator (`ADMIN_IDS`) | DM |
| `/dvban`, `/dvunban`, `/dvpause`, `/dvresume`, `/dvset`, `/dvprice`, `/dvbanner`, `/dvnewround` | operator | DM (quick commands, same settings as the panel) |

### API
| Route | |
|---|---|
| `GET /api/period` | round, `secondsLeft` to the reset, cooldown, trending threshold |
| `GET /api/leaderboard?limit=` | DexRank: one row per token, ranked by `totalVotes`; `systemCount` (system points this round, NOT votes, never part of `totalVotes`), `autoVotes` (retired auto votes still inside this round's total), `trendingUntil` |
| `GET /api/trending` | votes in the last 24h, plus unique voters |
| `GET /api/rounds` | past winners |
| `GET /api/token/:tokenKey` | one token + rank (`tokenKey` = `chain:address`) |
| `POST /api/auth/telegram` | Login Widget payload → session token |
| `POST /api/vote {tokenKey}` | auth: `X-Telegram-Init-Data` (Mini App) **or** `Authorization: Bearer <session>` |

Errors carry a `code`:
- `COOLDOWN` (429, with `secondsLeft`)
- `RATE_LIMIT` (429)
- `BANNED` (403)
- `PAUSED` (409)
- `NOT_FOUND` (404)
- `NO_AUTH` / `AUTH` (401)

## Setup

### 1. BotFather (for @dexvrabot)
- `/setjoingroups` → Enable.
- `/setprivacy` → **Disable**. The bot must read a pasted CA. Commands work either way.
- `/setdomain` → `dexvra.io`. This is required for the **Telegram Login** button on the website.
- `/newapp` (recommended) → a Mini App with URL `https://dexvra.io/dexvote` and a short name, e.g. `rank`.
  Then set `MINIAPP_SHORT_NAME=rank`, so DexRank opens inside Telegram, including from groups.

### 2. Server
Requires Node 18+ and MongoDB 6+ (tested on Node 18 and 22). The banner text needs a system font (DejaVu is on most Linux servers).

On the Dexvra server the repo is at `/opt/dexvra`, and DexVote is the `dexvote/` folder. First start:

```bash
cd /opt/dexvra/dexvote && npm run install:all && npm run build && pm2 start ecosystem.config.js && pm2 save
```

Fill in `server/.env` before that (copy `server/.env.example`; see below). After the first start,
`npm run deploy` in `/opt/dexvra` installs, builds and restarts DexVote whenever `dexvote/` changes.

#### One bot, two apps: relay mode
@dexvrabot is also the main Dexvra bot (`bot/`), which long-polls its updates. Telegram lets one process
poll a token; a second poller gets 409 Conflict and one of the two goes deaf. So DexVote never polls:

- the main bot forwards DexVote's updates to `POST /internal/telegram` on this server
  (`bot/src/dexvoteRelay.js`): `dv_` buttons, `/dexvote` `/dvsetup` `/dexrank` `/dextrending` `/delact`
  and every `/dv…` command, `?start=vote` / `?startgroup=dexvote`, and the next message of a user DexVote
  asked to paste a CA;
- a bare CA pasted in a group stays with the main bot's buy bot; `/start` with no payload is the main menu;
- the secret: `DEXVOTE_RELAY_SECRET` in `server/.env` = `INTERNAL_API_TOKEN` in `bot/.env`
  (or set `DEXVOTE_RELAY_SECRET` in both). The URL defaults to `http://127.0.0.1:8080/internal/telegram`;
  set `DEXVOTE_RELAY_URL` in `bot/.env` if DexVote's `PORT` is not 8080;
- the main bot owns the "/" command menu and the webhook; DexVote does not touch them.

`DEXVOTE_BOT_MODE=polling` is only for a bot token of DexVote's own.

What `server/.env` needs:
- **always:** `BOT_TOKEN` (the same @dexvrabot token as `bot/.env`), `MONGO_URI`, `PUBLIC_URL`, `SESSION_SECRET`, `ADMIN_IDS`, `DEXVOTE_RELAY_SECRET`;
- **channels:** `DEXVOTE_CHANNEL`, `DEXVOTE_TRENDING_CHANNEL`, `DEXVOTE_REPORTS_CHANNEL`;
- **Buy Votes:** `WALLET_ENC_KEY`, `TREASURY_EVM` (ethereum, bsc, base, monad, robinhood), `TREASURY_SOLANA`, `TREASURY_TRON`, and private RPCs (`RPC_*`) for production.
  **Back up `WALLET_ENC_KEY`**: without it, an unswept invoice wallet cannot be opened.

#### Where the website lives: https://dexvra.io/dexvote
DexVote has no domain of its own. `PUBLIC_URL=https://dexvra.io/dexvote` (the default):

- dexvra.io (the Next.js app in the repo root) forwards `/dexvote` and `/dexvote/*` to this server
  (`next.config.mjs` `rewrites`, `DEXVOTE_ORIGIN`, default `http://127.0.0.1:8080`), path intact. The
  existing nginx + TLS of dexvra.io carry it, so there is no new DNS record, nginx block or certificate.
- this server mounts every public route under the path of `PUBLIC_URL` as well as at the root, and the
  website build (`web/vite.config.js`) reads the same `PUBLIC_URL` from `server/.env` for its asset and API paths.
  **Change `PUBLIC_URL` → rebuild the web (`npm run build`)**.
- the site's own `X-Frame-Options` / `frame-ancestors 'self'` skip `/dexvote`: Telegram's web client frames the Mini App.
- `/internal/telegram` is only at the root (the local relay); it is not reachable through dexvra.io.
- links: `https://dexvra.io/dexvote?view=rank`, no trailing slash (dexvra.io redirects `/dexvote/` to `/dexvote`).

A domain of its own still works: set `PUBLIC_URL` to a bare origin and use `deploy/nginx.conf`.
The Mini App and Telegram Login both need **https**.

For local development, run `npm --prefix server run dev` and `npm --prefix web run dev`. Vite proxies `/api` to `:8080`.

### 3. Email sign-up (Create account on dexvra.io)
Create account mails a 6-digit code to confirm the address, so it needs an SMTP sender in `dexvote/server/.env`.
Without one, the site answers "Accounts are not set up yet."

**One command sets it up** (`scripts/mail-setup.js`). Put the address that should send the codes after the `--`:

```bash
cd /opt/dexvra && npm --prefix dexvote/server run mail:setup -- supported@dexvra.io
```

It finds the SMTP server from the domain's MX records (Google Workspace, Zoho, Hostinger, Titan, Microsoft 365,
Namecheap; otherwise it guesses `mail.<domain>` and asks), asks for that mailbox's password without showing it,
logs in and sends a test code to the same address, and only THEN writes `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`,
`SMTP_PASS` and `MAIL_FROM` into `dexvote/server/.env` (the old file is kept as `.env.bak-<time>`, `SMTP_URL` is
commented out because it would outrank them) and runs `pm2 restart dexvote`. A refused login writes nothing.
An address that only FORWARDS mail (Cloudflare Email Routing, ImprovMX) cannot send, and it says so.
`MAIL_SETUP_HOST` / `MAIL_SETUP_PORT` in the environment override the detected server.

With Gmail or Google Workspace the password is an **App password** (2-Step Verification on, then Google Account →
Security → App passwords), not the normal one.

`npm --prefix dexvote/server run mail:check` checks the settings afterwards: it says which are missing and logs in
without sending; your own address after `--` gets a test code.

## Where DexVote still differs from FourVote

| FourVote | DexVote | Why |
|---|---|---|
| API cooldown in a process `Map` (forgotten on restart), bot cooldown in Redis | one `Cooldown` collection, claimed atomically | same rule, but a restart or a second surface cannot open a second window |
| round end deletes every token; groups must activate again | only the votes reset; activations stay | the group owner should not have to set it up again every 48h |
| a vote banner sent as fast as votes come | the same per-vote banner, through a queue that respects Telegram's ~20 messages/minute per group | above that limit Telegram rejects the post |
| base58 addresses could be lower-cased | EVM lower-cased, base58 kept as-is | base58 is case-sensitive |

**Not included:**
- **Auto-voter.** FourVote posts synthetic votes from a fake user every few minutes, and they count in the
  public ranking that projects pay to climb. DexVote does not fake votes. Its system auto (above) adds **system
  points**, shown apart from the votes and labelled as the system's; they never count as votes or move the ranking.
- **Uploading your own GIF/MP4 banners.** DexVote posts its own videos (ACTIVATED and the vote clip).
- FourVote's links to Fourtis' own products (the "listed on Fourtis" check, BuyBot, Fourtis trending slots):
  DexVote has no listing site; a token only needs a DexScreener pair.
