# DexVote

Community token voting: a **website** (also a Telegram **Mini App**) and the
Telegram bot **@dexvrabot**. Modelled on Fourtis' FourVote, rebuilt as its own
product, with the weak spots found while reading FourVote fixed (see the
bottom of this file).

```
dexvote/
├── server/   Express API + Telegraf bot + serves the website (one Node process)
│   ├── src/
│   │   ├── index.js            boot: Mongo → API → bot → round scheduler
│   │   ├── app.js              Express, security headers, static site
│   │   ├── routes/api.js       REST API
│   │   ├── services/           voteService (the ONE vote path), leaderboard, rounds, tokenService
│   │   ├── bot/                @dexvrabot: commands, live card, announcer
│   │   ├── lib/                telegramAuth (initData / Login Widget / session), chain, dexscreener
│   │   └── models/             Token, Vote, Cooldown, Voter, Config, Round
│   └── test/                   jest; uses a real MongoDB
└── web/      React + Vite leaderboard (website and Mini App)
```

## How it works

**For a project (group admin)**
1. Add @dexvrabot to the group as **admin** (it needs to pin messages).
2. Send `/dexvote <contract address>` in the group. An optional chain can follow it: `/dexvote 0x… base`.
   You can also send `/dexvote` and then paste the CA, or paste a bare CA and confirm.
3. The bot looks the token up on DexScreener (name, logo, chain, chart), then posts and **pins one live card**:

```
🗳 DexVote is LIVE for $SYM
Name · SOLANA

🔥 Votes this round: 123
🚀 All-time votes: 1,456
📊 Rank: #7
(56 more votes to enter the Top 10)
⏳ Round 3 ends: 18 Dec 14:00 UTC

🏆 Top 3 …
⏱ Everyone can vote once every 60s
[🗳 Vote $SYM]
[🏆 Leaderboard] [📈 Chart]
```

The card is **edited in place** after votes (debounced 3s). It is not re-posted.
`/dexstop` stops a token in that group.

**For voters:** tap **🗳 Vote** on the card. You can also vote on the website or Mini App.
- One vote per user, per token, every `cooldown` seconds (default 60).
- That one window is shared by every surface: the group button, the Mini App, the website, and every group running the same token.
- There is also a per-user cap of 20 votes/minute across all tokens.

**Rounds:** `periodDays` (default 2) is one round.
- The board ranks by **votes this round**. "All-time" is kept too.
- When a round ends:
  - the Top 10 is archived (the **Winners** tab);
  - the round counter goes back to 0, while tokens and all-time totals stay;
  - the results are posted to the channel and to the groups that placed.

**Milestones:** every `milestoneEvery` votes (default 100) the bot posts in the group, and in the channel if one is set.

### Bot commands
| Command | Who | Where |
|---|---|---|
| `/dexvote [CA] [chain]` | group admin | group |
| `/dexstop` | group admin | group |
| `/dexrank`, `/dextrending` | everyone | anywhere |
| `/start`, `/help` | everyone | anywhere |
| `/dvstats` | operator (`ADMIN_IDS`) | DM |
| `/dvban <userId> [reason]`, `/dvunban <userId>` | operator | DM |
| `/dvpause <CA or chain:CA>`, `/dvresume …` | operator | DM |
| `/dvset cooldown\|period\|milestone\|maxpm\|top\|brand <value>` | operator | DM |
| `/dvnewround` (end the round now) | operator | DM |

### API
| Route | |
|---|---|
| `GET /api/period` | round number, `secondsLeft`, cooldown |
| `GET /api/leaderboard?by=period\|total&limit=` | one row per token, counts summed over groups |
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
- `/setprivacy` → **Disable**. The bot must read a pasted CA after `/dexvote`. Commands work either way.
- `/setdomain` → your website domain. This is required for the **Telegram Login** button on the website.
- `/newapp` (optional, recommended) → create a Mini App with URL `https://<your domain>/` and a short name, e.g. `rank`. Then set `MINIAPP_SHORT_NAME=rank`, so the leaderboard opens inside Telegram, including from groups.

### 2. Server
Requires Node 20+ and MongoDB 6+.

```bash
cd dexvote
npm run install:all
cp server/.env.example server/.env    # fill BOT_TOKEN, MONGO_URI, PUBLIC_URL, SESSION_SECRET, ADMIN_IDS
npm run build                         # builds web/dist, served by the server
npm test                              # needs MongoDB on 127.0.0.1:27017 (or TEST_MONGO_URI)
pm2 start ecosystem.config.js         # ONE instance only (long polling)
```

Put nginx and TLS in front (`deploy/nginx.conf`). The Mini App and Telegram Login both need **https**.

For local development, run `npm --prefix server run dev` and `npm --prefix web run dev`. Vite proxies `/api` to `:8080`.

### 3. Optional channel
Set `DEXVOTE_CHANNEL=@yourchannel` and make the bot an admin there. It then:
- keeps one pinned Top 20 that is edited in place;
- posts milestones;
- posts round results.

## Compared with FourVote — what was deliberately done differently

| FourVote | DexVote | Why |
|---|---|---|
| API cooldown in a process `Map`, bot cooldown in Redis | one `Cooldown` collection shared by bot and API; the claim is atomic | FourVote's two windows meant a vote on the button and on the Mini App both counted. Its API forgot cooldowns on every restart |
| cooldown per group document | per **token** (`chain:address`) | the same token in two groups gave two windows |
| website voter `web:<accountId>` next to the Telegram id | Telegram identity only (Login Widget) | one human = one id = one window |
| a **new** banner message for every vote | one pinned card **edited** in place | a busy group was flooded |
| rollover deleted every token and reseeded | rollover is non-destructive: round votes are zeroed, winners are archived | a project's activation survives the round |
| countdown shown, but the board sorted by all-time | the board sorts by the round | the countdown means something |
| `$WIF` showed as `$$WIF` | leading `$` stripped | — |
| base58 addresses could be lower-cased | EVM addresses lower-cased, base58 kept as-is | base58 is case-sensitive |

**Not included in this version, and why:**
- **Auto-voter.** It is fake votes, so it was left out on purpose.
- **Buy Votes.** It needs payment wallets and sweeping, which is a separate, security-heavy piece. The current design leaves room for it: `castVote` + `$inc`.
- **Image banners** composed with ffmpeg/sharp. The card uses the token logo as a link preview instead.
- **Reports channel / premium emoji.**
