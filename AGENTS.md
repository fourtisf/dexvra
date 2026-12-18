# Dexvra — notes for AI agents and contributors

Dexvra is a multi-chain token listing & discovery platform:
- **The web app** in this repo root is Next.js 14 + TypeScript. Read `README.md` and `docs/HANDOFF.md`.
- **DexVote** lives in [`dexvote/`](dexvote/): community token voting with the Telegram bot **@dexvrabot**.
  Read [`dexvote/AGENTS.md`](dexvote/AGENTS.md) and [`dexvote/README.md`](dexvote/README.md) before changing it.

## Brand (applies to everything: site, bot, banners, videos)
- **Name:** `Dexvra`. In the web app, brand strings come from `src/config/brand.ts`; never hard-code them in components.
- **Logo:** the Dexvra **diamond in blue**, used **transparent** (no black tile or background behind it).
  Gradient `#9FF8FF → #22D3EE → #12B9E0`, deep blue `#2563EB`.
  Files are in `public/brand/` (`logomark.png`, `logo-horizontal-*.png`) and the vector is `public/icons/icon.svg`.
- **Palette:** deep navy background (`#03040A`–`#0B0D26`), cyan `#22D3EE`, blue `#2563EB`, light `#7DF9FF`.
- **Font:** Inter / Inter Display for text and table figures; Sora for titles and headline figures
  (site theme layer "DEXVRA LUMEN" at the end of `src/app/globals.css`, 2026-12-17: the DexVote look on the whole site).
- **Originality:** artwork, animation and layouts are Dexvra's own. Do not copy other products' designs
  (MoonVote, FourVote, Fourtis…), even when asked to make something "like" them. Take the idea, not the look.

## Premium emoji (Telegram)
- **The official pack:** **https://t.me/addemoji/dexvra_by_dexvrabot** (set name `dexvra_by_dexvrabot`,
  "Dexvra Emoji by @dexvralisting").
- **Always use this pack** in anything Dexvra sends on Telegram.
- **In DexVote:** the bot imports the pack into its emoji slots on its first start, and swaps every plain slot emoji
  for the pack's premium one in every HTML message (`dexvote/server/src/bot/premiumEmoji.js`).
  - Add new emoji as slots (`DEFAULT_EMOJI` in `dexvote/server/src/bot/render.js`).
  - Never hard-code `custom_emoji_id`s.
- **Verified live (2026-12-16):** the Dexvra bot already posts this pack's premium emoji in real Telegram groups
  (screenshot: `dexvote/docs/premium-emoji-live.png`). Keep using the pack in every bot message.
- **Buttons:** DexVote buttons in private chats and groups get the pack emoji as their icon (`icon_custom_emoji_id`,
  Bot API 9.4), like the main bot's `shared/emoji/buttonIcons.js`. Channel buttons stay plain (Telegram rule).
  Pop-up toasts stay plain text.

## One bot, two apps
- **@dexvrabot is shared** by the main bot (`bot/`) and DexVote (`dexvote/`). Only `bot/` polls it.
  It forwards DexVote's updates (`dv_` buttons, `/dexvote` `/dv…` commands, `?start=vote`) to DexVote's
  `POST /internal/telegram` (`bot/src/dexvoteRelay.js`). Read `dexvote/AGENTS.md` before touching either side.
- **DexVote's channel posts** (@dexvravote) go the other way: DexVote hands them to the main bot's localhost
  endpoint (`bot/src/dexvoteChannel.js`, port 8081), which posts them with the GramJS premium account so the pack's
  emoji survive in the channel (a bot's custom emoji are stripped there).

## Rules
- **Secrets:** never commit them (`.env`, bot tokens, wallet keys).
- **Pull requests:** keep DexVote's tests green: `npm --prefix dexvote/server test`.
- **Backups:** `npm run backup` (daily with `npm run backup:install`) puts every database and every file git
  does not hold into one encrypted file and sends it to a private Telegram channel; `npm run backup:restore`
  puts it back on a new server. See "Backups" in `CLAUDE.md`.
- **Deploy:** `npm run deploy` rebuilds and restarts the pm2 process `dexvote` when `dexvote/` changes (no Next build),
  or when DexVote is running an older commit with a file of its own changed since. It verifies DexVote's commit like the
  bots'; `https://dexvra.io/dexvote/health` shows it (`build`).
