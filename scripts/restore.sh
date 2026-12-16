#!/usr/bin/env bash
#
# Put a backup made by scripts/backup.sh back — on a NEW server, or this one:
#
#   npm run backup:restore                # the newest backup in .backups/
#   npm run backup:restore -- --check     # only open it and list what is inside
#
# Or name the file: any path after the options (for a backup that came in
# parts, the first part; the others must sit beside it).
#
# On a new server, in order:
#   1. git clone the repo to /opt/dexvra, install Node, pm2 and MongoDB
#      (+ MongoDB Database Tools for mongorestore), and start MongoDB;
#   2. download the backup from the private Telegram channel (every part of it)
#      and put the file(s) in /opt/dexvra/.backups/;
#   3. npm run backup:restore — it asks for the backup passphrase;
#   4. npm run deploy:all, then pm2 start dexvote/ecosystem.config.js if DexVote
#      ran on the old server.
#
# Files that already exist are MOVED to .restore-old-<time>/ first, never
# overwritten in place. Each database is restored with --drop, so it ends up
# exactly as it was in the backup.
set -euo pipefail
umask 077

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
OUT_DIR="$ROOT/.backups"
CONF="$ROOT/.backup.env"

ok()   { printf '\033[32m✓ %s\033[0m\n' "$*"; }
warn() { printf '\033[33m⚠ %s\033[0m\n' "$*"; }
die()  { printf '\033[31m✗ %s\033[0m\n' "$*" >&2; exit 1; }
envval() {                        # the same reader as backup.sh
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

CHECK=0; YES=0; FILE=""
for a in "$@"; do
  case "$a" in
    --check) CHECK=1 ;;
    --yes)   YES=1 ;;
    -*)      die "unknown option: $a (--check and --yes are the only ones)" ;;
    *)       FILE="$a" ;;
  esac
done

# ── which backup ────────────────────────────────────────────────────────────
if [ -z "$FILE" ]; then
  FILE="$(ls -1t "$OUT_DIR"/dexvra-*.tar.gz.enc "$OUT_DIR"/dexvra-*.tar.gz.enc.part00 2>/dev/null | head -1 || true)"
  [ -n "$FILE" ] || die "no backup in $OUT_DIR — download it from the private Telegram channel (every part) and put it there"
fi
[ -f "$FILE" ] || die "$FILE does not exist"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
ENC="$FILE"
case "$FILE" in
  *.part[0-9][0-9])
    base="${FILE%.part[0-9][0-9]}"
    parts=("$base".part[0-9][0-9])
    # Parts are numbered 00, 01, …; a gap means one was not downloaded.
    for ((i = 0; i < ${#parts[@]}; i++)); do
      want="$(printf '%s.part%02d' "$base" "$i")"
      [ -f "$want" ] || die "part $(printf '%02d' "$i") of this backup is missing (looked for $want) — download every part"
    done
    cat "${parts[@]}" > "$WORK/joined.enc"
    ENC="$WORK/joined.enc"
    ok "joined ${#parts[@]} part(s)"
    ;;
esac

# ── open it ─────────────────────────────────────────────────────────────────
PASS="${BACKUP_PASSPHRASE:-$(envval "$CONF" BACKUP_PASSPHRASE)}"
if [ -z "$PASS" ]; then
  [ -t 0 ] || die "no passphrase: set BACKUP_PASSPHRASE, or run this in a terminal to be asked"
  read -rsp "Backup passphrase: " PASS; echo
fi
BACKUP_PASS="$PASS" openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass env:BACKUP_PASS -in "$ENC" 2>/dev/null \
  | tar -C "$WORK" -xzf - 2>/dev/null \
  || die "could not open $FILE — wrong passphrase, or a part is missing or damaged"
SRC="$(ls -d "$WORK"/dexvra-*/ 2>/dev/null | head -1)"
[ -n "$SRC" ] || die "$FILE is not a Dexvra backup"
SRC="${SRC%/}"
ok "opened $(basename "$SRC")"
sed 's/^/    /' "$SRC/INFO"

FILES=0
[ -f "$SRC/files/state.tar" ] && FILES="$(tar -tf "$SRC/files/state.tar" | grep -vc '/$' || true)"
printf '    %s file(s); databases:\n' "$FILES"
while read -r f envf key; do
  [ -n "${f:-}" ] && printf '      %s → the %s in %s\n' "$f" "$key" "$envf"
done < "$SRC/mongo/MANIFEST"

if [ "$CHECK" = 1 ]; then
  [ -f "$SRC/files/state.tar" ] && tar -tf "$SRC/files/state.tar" | grep -E '(^|/)\.env' | sed 's/^/    · /'
  ok "the backup opens and is complete — nothing was changed (--check)"
  exit 0
fi

if [ "$YES" != 1 ]; then
  [ -t 0 ] || die "this replaces files and databases here — run it in a terminal, or pass --yes"
  read -rp "Restore these files and databases into $ROOT? Existing files are moved aside first. [y/N] " a
  case "$a" in y|Y|yes|YES) ;; *) die "cancelled, nothing changed" ;; esac
fi

# ── files ───────────────────────────────────────────────────────────────────
if [ -f "$SRC/files/state.tar" ]; then
  OLD="$ROOT/.restore-old-$(date +%Y%m%d-%H%M%S)"
  MOVED=0
  while IFS= read -r p; do
    p="${p%/}"
    [ -n "$p" ] || continue
    if [ -e "$ROOT/$p" ] && [ ! -d "$ROOT/$p" ]; then
      mkdir -p "$OLD/$(dirname "$p")"
      mv "$ROOT/$p" "$OLD/$p"
      MOVED=$((MOVED + 1))
    fi
  done < <(tar -tf "$SRC/files/state.tar")
  tar -C "$ROOT" -xf "$SRC/files/state.tar"
  ok "$FILES file(s) restored"
  [ "$MOVED" -gt 0 ] && warn "$MOVED file(s) that were already here are in $OLD"
fi

# ── databases ───────────────────────────────────────────────────────────────
FAILED=0
while read -r f envf key; do
  [ -n "${f:-}" ] || continue
  uri="$(envval "$envf" "$key")"
  if [ -z "$uri" ]; then
    warn "$f: no $key in $envf any more — not restored"; FAILED=1; continue
  fi
  command -v mongorestore >/dev/null || die "mongorestore is not installed — install MongoDB Database Tools, then run this again"
  if mongorestore --uri="$uri" --archive="$SRC/mongo/$f" --gzip --drop --quiet; then
    ok "database from $envf restored"
  else
    warn "mongorestore failed for the $key in $envf — is MongoDB running?"; FAILED=1
  fi
done < "$SRC/mongo/MANIFEST"

[ "$FAILED" = 0 ] || die "restore finished with errors (above)"
ok "restore complete. Next: npm run deploy:all — and if DexVote ran on the old server: cd dexvote && npm run install:all && npm run build && pm2 start ecosystem.config.js && pm2 save"
