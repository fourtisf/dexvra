# DexVote

Community token voting: a **website** (also a Telegram **Mini App**) and the
Telegram bot **@dexvrabot**. It follows Fourtis' **FourVote** system: the same
activation flow, vote banners, buttons, 48h DexRank reset, 1,000-vote
trending, Buy Votes packages, heartbeat and reminders.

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
│   │   │                       jobs (heartbeat, reminder, Top 50 pin, dashboard, rounds),
│   │   │                       buyVotes, banner (sharp), render (captions)
│   │   ├── lib/                telegramAuth, chain, dexscreener, wallets (Buy Votes)
│   │   └── models/             Token, Vote, Cooldown, Voter, Config, Round, Invoice
│   └── test/                   jest; uses a real MongoDB
└── web/      React + Vite: DexRank, DexTrending, Winners (website and Mini App)
```

## How it works (FourVote's system)

### Activation (group admin)
1. Add @dexvrabot to the group as **admin** (it pins the banner).
2. Send `/dvsetup <contract address>` in the group (an optional chain can follow: `/dvsetup 0x… base`).
   Or send `/dvsetup` and paste the CA, or paste a bare CA and tap **✅ Activate DexVote**.
3. The bot looks the token up on DexScreener, then posts and **pins the activation banner**
   (token logo + $TICKER drawn on the banner image):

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
[📊 DexRank] [🔥 DexTrending]
```

`/delact` deactivates (with a confirmation) and unpins.

### Voting
Tap **⚡ Dexvote It!**. Like FourVote:
- toast **"✅ You Dexvoted!"** (or "⏱ Slow down! Try again in Ns.");
- a **new vote banner** is posted in the group ("$SYM has received a new Dexvote!");
- the pinned activation banner is re-captioned with the new numbers;
- the voter gets a DM: "💎 You Have Successfully Dexvoted $SYM" with
  `↗ Return to Group`, `⚡ Dexvote Again`, DexRank, DexTrending;
- the banner is mirrored to `DEXVOTE_CHANNEL`, an audit line goes to `DEXVOTE_REPORTS_CHANNEL`.

Votes from the website / Mini App also post the group's vote banner (no DM).
One vote per user per token every 60s, shared by every surface and every group.

Telegram allows about 20 messages a minute in a group. Every post goes through a
per-chat queue that spaces messages, honours 429 `retry_after`, and **merges a
burst**: while a token's vote banner is still waiting to be sent, newer votes
update it instead of queueing more. So a busy minute posts fewer, up-to-date
banners instead of being rejected by Telegram.

### DexRank and rounds
- Ranked by **total votes**, one row per token (summed over groups).
- Every **48h** (`periodDays` = 2) the round ends:
  - the Top 10 is archived (Winners tab) and posted to the channels and groups;
  - **every count goes back to zero**, trending windows too;
  - the board is seeded with DexScreener's top boosted tokens (FourVote seeded its top gainers).
- Unlike FourVote, group activations survive the reset. FourVote deleted every
  token, which also killed each group's pinned button.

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
   | ethereum / base | 0.015 ETH | 0.045 | 0.075 | 0.15 |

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
- Funds only ever go to `TREASURY_EVM` / `TREASURY_SOLANA`.
- A failed sweep is retried every 10 minutes and listed by `/dvinvoices`.
- Operators (`ADMIN_IDS`) get packages free.
- Supported chains: **solana, bsc, ethereum, base**. Other chains get "aren't enabled yet".

### Heartbeat and reminder
- **Heartbeat:** a group with no vote for 5 minutes (`heartbeatMinutes`) gets the activation banner again.
- **Reminder:** after 60 minutes (`reminderMinutes`): "⚡ $SYM is waiting for your dexvote!"
- A group that removed the bot is muted until the bot is added again.

### Channels (all optional; the bot must be admin)
| env | like FourVote's | gets |
|---|---|---|
| `DEXVOTE_CHANNEL` | @fourvoted | every vote banner + one pinned **DexRank — Top 50** (edited in place) + round results |
| `DEXVOTE_TRENDING_CHANNEL` | @FourtisTrending | trending posts; the 🔥 DexTrending button opens it |
| `DEXVOTE_REPORTS_CHANNEL` | reports channel | one audit line per vote + a pinned summary dashboard |

### Banners
Drawn with sharp: the token logo (a monogram when it has none) and `$TICKER` on a base image.
There are 4 kinds: `activation`, `vote`, `reminder`, `trending`.
- To replace a base: send a photo to @dexvrabot in DM with the caption `/dvbanner vote`.
- To go back to the built-in design: `/dvbanner reset vote`.
- Static images only; FourVote's GIF/MP4 banners are not included.

### Bot commands
| Command | Who | Where |
|---|---|---|
| `/dexvote` (launcher: Top 3, open DexVote, vote for this group's token) | everyone | anywhere |
| `/dvsetup [CA] [chain]` | group admin | group |
| `/delact` | group admin | group |
| `/dexrank` (Top 50), `/dextrending` (24h) | everyone | anywhere |
| `/start`, `/help` | everyone | anywhere |
| `/dvstats`, `/dvinvoices` | operator (`ADMIN_IDS`) | DM |
| `/dvban <userId> [reason]`, `/dvunban <userId>` | operator | DM |
| `/dvpause <CA or chain:CA>`, `/dvresume …` | operator | DM |
| `/dvset cooldown\|period\|trending\|trendhours\|heartbeat\|reminder\|seed\|maxpm\|top\|brand\|handle <value>` | operator | DM |
| `/dvprice <chain> <100\|300\|500\|1000> <amount>` | operator | DM |
| `/dvbanner <kind>` (photo caption), `/dvbanner reset <kind>` | operator | DM |
| `/dvnewround` (end the round now) | operator | DM |

### API
| Route | |
|---|---|
| `GET /api/period` | round, `secondsLeft` to the reset, cooldown, trending threshold |
| `GET /api/leaderboard?limit=` | DexRank: one row per token, `totalVotes`, `trendingUntil` |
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
- `/setdomain` → your website domain. This is required for the **Telegram Login** button on the website.
- `/newapp` (recommended) → a Mini App with URL `https://<your domain>/` and a short name, e.g. `rank`.
  Then set `MINIAPP_SHORT_NAME=rank`, so DexRank opens inside Telegram, including from groups.

### 2. Server
Requires Node 20+ and MongoDB 6+. The banner text needs a system font (DejaVu is on most Linux servers).

```bash
cd dexvote
npm run install:all
cp server/.env.example server/.env    # fill it in (see below)
npm run build                         # builds web/dist, served by the server
npm test                              # needs MongoDB on 127.0.0.1:27017 (or TEST_MONGO_URI)
pm2 start ecosystem.config.js         # ONE instance only (long polling)
```

What `server/.env` needs:
- **always:** `BOT_TOKEN`, `MONGO_URI`, `PUBLIC_URL`, `SESSION_SECRET`, `ADMIN_IDS`;
- **channels:** `DEXVOTE_CHANNEL`, `DEXVOTE_TRENDING_CHANNEL`, `DEXVOTE_REPORTS_CHANNEL`;
- **Buy Votes:** `WALLET_ENC_KEY`, `TREASURY_EVM`, `TREASURY_SOLANA`, and private RPCs (`RPC_*`) for production.
  **Back up `WALLET_ENC_KEY`**: without it, an unswept invoice wallet cannot be opened.

Put nginx and TLS in front (`deploy/nginx.conf`). The Mini App and Telegram Login both need **https**.

For local development, run `npm --prefix server run dev` and `npm --prefix web run dev`. Vite proxies `/api` to `:8080`.

## Where DexVote differs from FourVote, and why

| FourVote | DexVote | Why |
|---|---|---|
| API cooldown in a process `Map`, bot cooldown in Redis | one `Cooldown` collection; the claim is atomic | with two windows, a vote on the button and on the Mini App both counted |
| cooldown per group document | per **token** (`chain:address`) | the same token in two groups gave two windows |
| round reset deletes every token | counts reset to 0, activations stay | the groups' pinned buttons keep working |
| one message per vote, sent as fast as votes come | the same per-vote banner, through a rate-limited, merging queue | Telegram rejects more than ~20 messages a minute per group |
| base58 addresses could be lower-cased | EVM lower-cased, base58 kept as-is | base58 is case-sensitive |

**Not included, on purpose:**
- **Auto-voter.** FourVote casts synthetic votes from a fake user every few minutes. That is fake engagement, misleading to the people who vote and to projects who buy votes, so it is not built.
- **GIF/MP4 banners, premium emoji, admin panel UI.** Banners are static PNGs; settings are operator commands in DM.
- **Tron payments.** Buy Votes covers Solana, BSC, Ethereum and Base.
