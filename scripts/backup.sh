#!/usr/bin/env bash
#
# Back up EVERYTHING that is not in git — on the server, in one command:
#
#   npm run backup                  # from /opt/dexvra: make one backup now
#   npm run backup:install          # …and every day at 03:17 (server time), via cron
#
# What goes in (one encrypted file, .backups/dexvra-YYYYMMDD-HHMMSS.tar.gz.enc):
#   - a mongodump of every database a MONGO_URI in an .env points at
#     (DexVote's votes, tokens, invoices and wallets; the bot's mirror);
#   - every file git ignores that is state, not build output: all .env files
#     (WALLET_ENC_KEY, bot tokens, wallet secrets), data/ of the site, bot/ and
#     tradebot/, .keys/, sessions, uploads.
# Code is NOT in it: code is on GitHub.
#
# Off the box: the file is sent to a PRIVATE Telegram channel by the main bot
# (BACKUP_CHAT_ID, else bot/.env's PK_CHANNEL — the private channel that already
# receives wallet keys), split into 45 MB parts (the Bot API's upload limit is
# 50 MB). With BACKUP_RCLONE_REMOTE set it is also copied there with rclone
# (Google Drive, S3, R2, …). A backup that never left the box dies with the box,
# so that case ends in a red line, never a green one.
#
# Encrypted with AES-256 (openssl, PBKDF2) under BACKUP_PASSPHRASE. The first
# run makes one and writes it to .backup.env (chmod 600). WRITE IT DOWN OFF THE
# BOX: on a new server it is the only way to open the backups.
#
# Restore on a new server: scripts/restore.sh (npm run backup:restore).
#
# Settings live in .backup.env at the repo root (gitignored, created on the
# first run): BACKUP_PASSPHRASE, BACKUP_CHAT_ID, BACKUP_RCLONE_REMOTE,
# BACKUP_KEEP (local copies kept, default 7), BACKUP_BOT_TOKEN (default: the
# BOT_TOKEN in bot/.env).
set -euo pipefail
umask 077

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
OUT_DIR="$ROOT/.backups"
CONF="$ROOT/.backup.env"
PART_SIZE="${BACKUP_PART_SIZE:-45m}"
TG_API="${BACKUP_TG_API:-https://api.telegram.org}"

say()  { printf '%s\n' "$*"; }
ok()   { printf '\033[32m✓ %s\033[0m\n' "$*"; }
warn() { printf '\033[33m⚠ %s\033[0m\n' "$*"; }
die()  { printf '\033[31m✗ %s\033[0m\n' "$*" >&2; exit 1; }

# The value of KEY in an .env file, read the way dotenv reads it — never by
# sourcing the file, which would RUN it.
envval() {                        # envval <file> <KEY>
  [ -f "$1" ] || return 0
  local line v
  line="$(grep -E "^[[:space:]]*(export[[:space:]]+)?$2=" "$1" | tail -1 || true)"
  [ -n "$line" ] || return 0
  v="${line#*=}"
  v="${v#"${v%%[![:space:]]*}"}"
  case "$v" in
    \"*) v="${v#\"}"; v="${v%%\"*}" ;;
    \'*) v="${v#\'}"; v="${v%%\'*}" ;;
    *)   v="${v%%[[:space:]]#*}"; v="${v%"${v##*[![:space:]]}"}" ;;
  esac
  printf '%s' "$v"
}

# ── cron ────────────────────────────────────────────────────────────────────
if [ "${1:-}" = "--install-cron" ]; then
  command -v crontab >/dev/null || die "crontab is not installed on this box (apt-get install -y cron)"
  LINE="17 3 * * * cd $ROOT && bash scripts/backup.sh >> $ROOT/.backups/cron.log 2>&1"
  mkdir -p "$OUT_DIR"
  CURRENT="$(crontab -l 2>/dev/null || true)"
  if printf '%s\n' "$CURRENT" | grep -Fq "scripts/backup.sh"; then
    ok "the daily backup is already in crontab:"
    printf '%s\n' "$CURRENT" | grep -F "scripts/backup.sh"
  else
    { [ -n "$CURRENT" ] && printf '%s\n' "$CURRENT"; printf '%s\n' "$LINE"; } | crontab -
    ok "daily backup installed: every day at 03:17 server time"
    say "  $LINE"
  fi
  say "Its output goes to $ROOT/.backups/cron.log"
  exit 0
fi
[ $# -eq 0 ] || die "unknown option: $1 (the only one is --install-cron)"

for tool in tar openssl split git; do command -v "$tool" >/dev/null || die "$tool is not installed"; done

# ── settings, made on the first run ─────────────────────────────────────────
if [ ! -f "$CONF" ]; then
  PASS="$(openssl rand -base64 33 | tr -d '\n/+=' | cut -c1-40)"
  {
    printf '# Backup settings (scripts/backup.sh). Never commit this file.\n'
    printf '# Keep BACKUP_PASSPHRASE somewhere OFF this server too: without it no backup can be opened.\n'
    printf 'BACKUP_PASSPHRASE=%s\n' "$PASS"
    printf '# A PRIVATE Telegram channel id the main bot is admin of. Blank = PK_CHANNEL from bot/.env.\n'
    printf 'BACKUP_CHAT_ID=\n'
    printf '# Optional rclone destination, e.g. a remote you made with `rclone config`.\n'
    printf 'BACKUP_RCLONE_REMOTE=\n'
    printf 'BACKUP_KEEP=7\n'
  } > "$CONF"
  chmod 600 "$CONF"
  printf '\n\033[1;33m══ NEW BACKUP PASSPHRASE ══════════════════════════════════════════════\033[0m\n'
  printf '  %s\n' "$PASS"
  printf '\033[1;33m  Save it in your password manager NOW. It is also in %s,\n' "$CONF"
  printf '  but that file is on this server — if the server is gone, so is the copy.\n'
  printf '══════════════════════════════════════════════════════════════════════\033[0m\n\n'
fi

PASS="${BACKUP_PASSPHRASE:-$(envval "$CONF" BACKUP_PASSPHRASE)}"
[ "${#PASS}" -ge 16 ] || die "BACKUP_PASSPHRASE in $CONF is missing or shorter than 16 characters"
CHAT="${BACKUP_CHAT_ID:-$(envval "$CONF" BACKUP_CHAT_ID)}"
CHAT_FROM="BACKUP_CHAT_ID"
if [ -z "$CHAT" ]; then CHAT="$(envval bot/.env PK_CHANNEL)"; CHAT_FROM="PK_CHANNEL (bot/.env)"; fi
REMOTE="${BACKUP_RCLONE_REMOTE:-$(envval "$CONF" BACKUP_RCLONE_REMOTE)}"
KEEP="${BACKUP_KEEP:-$(envval "$CONF" BACKUP_KEEP)}"; KEEP="${KEEP:-7}"
case "$KEEP" in ''|*[!0-9]*) KEEP=7 ;; esac
TOKEN="${BACKUP_BOT_TOKEN:-$(envval "$CONF" BACKUP_BOT_TOKEN)}"
[ -n "$TOKEN" ] || TOKEN="$(envval bot/.env BOT_TOKEN)"

# A chat id is -100… digits, plain digits, or @name. Anything else is a
# placeholder somebody pasted, and must not be "sent to" in silence.
if [ -n "$CHAT" ] && ! [[ "$CHAT" =~ ^-?[0-9]+$ || "$CHAT" =~ ^@[A-Za-z0-9_]{5,}$ ]]; then
  die "$CHAT_FROM is \"$CHAT\" — that is not a Telegram chat id (-100… digits) or @channel"
fi

STAMP="$(date +%Y%m%d-%H%M%S)"
NAME="dexvra-$STAMP"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
STAGE="$WORK/$NAME"
mkdir -p "$STAGE/files" "$STAGE/mongo" "$OUT_DIR"

# ── 1. databases ────────────────────────────────────────────────────────────
say "▸ Databases"
: > "$STAGE/mongo/MANIFEST"
SEEN=""
DUMPS=0
for envf in .env .env.local bot/.env tradebot/.env dexvote/server/.env; do
  uri="$(envval "$envf" MONGO_URI)"
  [ -n "$uri" ] || continue
  case " $SEEN " in *" $uri "*) continue ;; esac
  SEEN="$SEEN $uri"
  command -v mongodump >/dev/null || die "$envf has a MONGO_URI but mongodump is not installed — install MongoDB Database Tools (mongodump + mongorestore), then run this again"
  DUMPS=$((DUMPS + 1))
  f="dump$DUMPS.archive.gz"
  mongodump --uri="$uri" --archive="$STAGE/mongo/$f" --gzip --quiet \
    || die "mongodump failed for the MONGO_URI in $envf — is MongoDB running?"
  # The URI itself is NOT written here (it carries the password); restore reads
  # it from the restored .env file this line names.
  printf '%s %s MONGO_URI\n' "$f" "$envf" >> "$STAGE/mongo/MANIFEST"
  ok "$envf → $f ($(du -h "$STAGE/mongo/$f" | cut -f1))"
done
[ "$DUMPS" -gt 0 ] || warn "no MONGO_URI in any .env — no database to dump"

# ── 2. files git does not have ──────────────────────────────────────────────
# Every untracked or ignored file, minus what a build or an install recreates.
# A future state file is covered without anyone remembering to list it here.
say "▸ Files"
EXCL='(^|/)(node_modules|\.next|\.git|dist|out|build|coverage|\.run|\.backups|e2e-shots|chart-shots)(/|$)|\.log$|\.tsbuildinfo$|(^|/)next-env\.d\.ts$|^dexvote/video/out/'
# File by file, never --directory: a folder holding only ignored files would
# collapse to ONE entry, and with it the node_modules/ inside it.
git ls-files -z --others --exclude-standard > "$WORK/untracked" || true
git ls-files -z --others --ignored --exclude-standard > "$WORK/ignored" || true
cat "$WORK/untracked" "$WORK/ignored" | tr '\0' '\n' | grep -Ev "$EXCL" | grep -v '^$' | sort -u > "$WORK/list" || true
NFILES="$(wc -l < "$WORK/list" | tr -d ' ')"
if [ "$NFILES" -gt 0 ]; then
  tar -cf "$STAGE/files/state.tar" -T "$WORK/list"
fi
ok "$NFILES file(s), including: $(grep -E '(^|/)\.env' "$WORK/list" | tr '\n' ' ' | cut -c1-200)"

{
  printf 'created %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  printf 'commit %s\n' "$(git rev-parse --short HEAD 2>/dev/null || echo unknown)"
  printf 'host %s\n' "$(hostname 2>/dev/null || echo unknown)"
  printf 'files %s\n' "$NFILES"
  printf 'dumps %s\n' "$DUMPS"
} > "$STAGE/INFO"

# ── 3. one encrypted file ───────────────────────────────────────────────────
say "▸ Encrypting"
OUT="$OUT_DIR/$NAME.tar.gz.enc"
tar -C "$WORK" -czf - "$NAME" \
  | BACKUP_PASS="$PASS" openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -pass env:BACKUP_PASS -out "$OUT"
# Prove it opens before calling it a backup.
BACKUP_PASS="$PASS" openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass env:BACKUP_PASS -in "$OUT" | tar -tzf - >/dev/null \
  || die "the backup just written does not decrypt — nothing was sent"
SIZE="$(du -h "$OUT" | cut -f1)"
ok "$OUT ($SIZE)"

# ── 4. off the box ──────────────────────────────────────────────────────────
say "▸ Sending it off this server"
OFFBOX=0
if [ -n "$CHAT" ] && [ -n "$TOKEN" ]; then
  command -v curl >/dev/null || die "curl is not installed"
  ( cd "$WORK" && split -b "$PART_SIZE" -d -a 2 "$OUT" "$NAME.tar.gz.enc.part" )
  PARTS=("$WORK/$NAME.tar.gz.enc.part"*)
  N=${#PARTS[@]}
  i=0
  SENT=1
  for p in "${PARTS[@]}"; do
    i=$((i + 1))
    up="$p"
    # One part: send the file under its own name, so restoring needs no joining.
    if [ "$N" -eq 1 ]; then up="$WORK/$NAME.tar.gz.enc"; cp "$p" "$up"; fi
    resp="$(curl -sS --max-time 600 "$TG_API/bot$TOKEN/sendDocument" \
      --form-string "chat_id=$CHAT" \
      --form-string "caption=🔐 Dexvra backup $STAMP — part $i/$N ($SIZE total). Encrypted; open with scripts/restore.sh." \
      -F "document=@$up" 2>&1 || true)"
    if printf '%s' "$resp" | grep -q '"ok":true'; then
      ok "Telegram ($CHAT_FROM): part $i/$N sent"
    else
      SENT=0
      warn "Telegram ($CHAT_FROM) refused part $i/$N: $(printf '%s' "$resp" | sed "s#$TOKEN#<token>#g" | cut -c1-300)"
      break
    fi
  done
  [ "$SENT" = 1 ] && OFFBOX=1
else
  if [ -z "$CHAT" ]; then
    warn "no Telegram destination: set BACKUP_CHAT_ID in $CONF (a private channel the main bot is admin of), or PK_CHANNEL in bot/.env"
  else
    warn "no bot token: BOT_TOKEN is not set in bot/.env (or set BACKUP_BOT_TOKEN in $CONF)"
  fi
fi
if [ -n "$REMOTE" ]; then
  if ! command -v rclone >/dev/null; then
    warn "BACKUP_RCLONE_REMOTE is set but rclone is not installed (https://rclone.org/install/)"
  elif rclone copy "$OUT" "$REMOTE" 2>&1; then
    ok "rclone: copied to $REMOTE"; OFFBOX=1
  else
    warn "rclone could not copy to $REMOTE"
  fi
fi

# ── 5. local copies: keep the newest $KEEP ──────────────────────────────────
ls -1t "$OUT_DIR"/dexvra-*.tar.gz.enc 2>/dev/null | tail -n +"$((KEEP + 1))" | while read -r old; do rm -f "$old"; done

if [ "$OFFBOX" = 1 ]; then
  ok "backup $NAME is done and is off this server"
else
  printf '\033[31m✗ backup %s exists ONLY on this server (%s) — it dies with the server. Fix the destination above.\033[0m\n' "$NAME" "$OUT" >&2
  exit 1
fi
