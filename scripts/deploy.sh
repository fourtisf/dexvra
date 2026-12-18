#!/usr/bin/env bash
#
# THE deploy command. Run it ON the server, from anywhere:
#
#   npm run deploy            # from /opt/dexvra
#   bash /opt/dexvra/scripts/deploy.sh
#
# There is no path to fill in and no host to name: the repo root is derived
# from this file's own location, so the script cannot be pointed at the wrong
# tree by a typo — this file's own first rule about pasteable commands.
#
# WHAT IT RESTARTS IS DECIDED FROM THE DIFF, NEVER FROM MEMORY.
# CLAUDE.md states the rule twice ("If a change touches only bot/, there is no
# npm run build and no pm2 restart dexvra") and it was still a thing an operator
# had to remember — and `--with-bots` was OPT-IN, so forgetting it deployed the
# web app and left BOTH bots on the old code. That fails silently: the main bot
# shows a feature working while @dexvraadminbot has no menu entry for it, which
# reads as a missing feature rather than a stale process. The script has BEFORE
# and AFTER in hand, so it computes the answer instead of asking for it.
#
#   --with-bots   force the bot suite on, whatever the diff says
#   --all         force everything on (use when the box's state is in doubt)
#
# WITH NOTHING NEW TO PULL IT RESTARTS ONLY WHAT IS BEHIND. A process running
# a commit older than HEAD, with a file of its OWN changed since, is restarted
# however HEAD got there — so a second run on a healthy box is a report, not
# another rebuild, and a second run on a half-deployed box finishes the job.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

FORCE_BOTS=0
FORCE_ALL=0
for arg in "$@"; do
  case "$arg" in
    --with-bots) FORCE_BOTS=1 ;;
    --all)       FORCE_ALL=1 ;;
    *) echo "unknown option: $arg (--with-bots and --all are the only ones)" >&2; exit 2 ;;
  esac
done

step() { printf '\n\033[1m▸ %s\033[0m\n' "$1"; }
die() { printf '\033[31m✗ %s\033[0m\n' "$1" >&2; exit 1; }

# ── 1. Refuse to deploy on top of uncommitted work ────────────────────────
# A deploy that stashes or clobbers an operator's edit is how a hotfix made on
# the box disappears without anyone noticing it is gone.
step "Checking the working tree"
if [ -n "$(git status --porcelain)" ]; then
  git status --short
  die "the working tree has changes — commit, stash or discard them first"
fi

BRANCH="$(git rev-parse --abbrev-ref HEAD)"
# HERE is where THIS copy of the script found the checkout; BEFORE is where the
# DEPLOY started. They differ only when an earlier copy handed over to this one
# (step 2a), and the scope below must still be the whole pull.
HERE="$(git rev-parse --short HEAD)"
BEFORE="$HERE"
if [ -n "${DEXVRA_DEPLOY_FROM:-}" ] \
   && git cat-file -e "${DEXVRA_DEPLOY_FROM}^{commit}" 2>/dev/null \
   && git merge-base --is-ancestor "$DEXVRA_DEPLOY_FROM" HEAD 2>/dev/null; then
  BEFORE="$(git rev-parse --short "$DEXVRA_DEPLOY_FROM")"
fi
if [ "$BEFORE" = "$HERE" ]; then
  echo "on $BRANCH at $HERE"
else
  echo "on $BRANCH at $HERE — continuing the deploy that started at $BEFORE"
fi

# ── 2. Fast-forward only ──────────────────────────────────────────────────
step "Fetching origin/$BRANCH"
git fetch origin "$BRANCH"
git merge --ff-only "origin/$BRANCH" || die "cannot fast-forward — the box has commits origin does not; resolve by hand"
AFTER="$(git rev-parse --short HEAD)"

# ── 2a. Hand over to the script this pull brought ─────────────────────────
# ⚠️ THE PULL REPLACES THIS FILE WHILE IT RUNS, and bash goes on executing the
# copy it opened. So a fix to this script was never used by the deploy that
# carried it: 2e83241 fixed a false "the restart did not take", and the deploy
# that pulled 2e83241 was still verified by the OLD copy and could print the
# same false red. The only way round was a `git pull` typed by hand first —
# an operator having to remember something, which is the defect this script
# exists to end.
#
# So when the pull changed this file, the rest of the deploy is run by the NEW
# copy, from the top. Every step above is safe to repeat (a clean-tree check, a
# fetch, a fast-forward that is now a no-op), and DEXVRA_DEPLOY_FROM carries
# where the deploy started, so the scope is still the whole pull rather than
# "nothing new to pull".
#
# Compared against HERE, not BEFORE: the copy that takes over finds HERE equal
# to AFTER and does not hand over again, so this cannot loop.
if [ "$HERE" != "$AFTER" ] && [ -n "$(git diff --name-only "$HERE" "$AFTER" -- scripts/deploy.sh)" ]; then
  echo "scripts/deploy.sh changed in this pull — the rest of this deploy is run by the new copy"
  DEXVRA_DEPLOY_FROM="$BEFORE" exec bash "$ROOT/scripts/deploy.sh" ${1+"$@"}
fi
if [ "$BEFORE" = "$AFTER" ]; then
  echo "already at $AFTER — nothing new to pull"
else
  echo "$BEFORE → $AFTER"
  git --no-pager log --oneline "$BEFORE..$AFTER" | head -20
fi

# ── 2b. What actually changed ─────────────────────────────────────────────
# CLAUDE.md's own test, automated: "git diff --name-only <base>..HEAD |
# grep -v '^bot/' — empty output means bot-only." A web rebuild is minutes, and
# restarting the wrong process is the silent-stale failure this file documents
# over and over, so the diff decides both.
#
# ⚠️ shared/ COUNTS AS EVERYTHING. `shared/launchpads/` is required by src/,
# bot/src/ and tradebot/ alike — it exists precisely so those three cannot hold
# three ideas of one launchpad — so a change there restarts all of them.
#
# ⚠️ AND "NOTHING CHANGED" MAY NOT MEAN "RESTART NOTHING" SILENTLY. With no new
# commits the script verifies and restarts nothing, which is what makes a second
# run a report rather than another rebuild — but a stale process is then found
# by the verify and named, and --all is what fixes it.
DO_WEB=0; DO_BOTS=0; DO_TRADE=0; DO_DEXVOTE=0
if [ "$BEFORE" = "$AFTER" ]; then
  CHANGED=""
else
  CHANGED="$(git diff --name-only "$BEFORE" "$AFTER")"
fi

# Each process's OWN files — one spelling, read by the scope below and by the
# verification in step 7, so the two cannot disagree about what "behind" means.
#
# ⚠️ A ROOT-LEVEL *.md IS NOBODY'S FILE. CLAUDE.md is committed beside nearly
# every fix, and as "anything else" it rebuilt the web app (minutes) and then
# reported it "behind on WEB files" over a build whose code had not changed —
# the red that teaches its reader to ignore red. Next reads no root markdown.
BOT_PATHS='^(bot|shared)/'
TRADE_PATHS='^(tradebot|shared)/'
# DexVote requires exactly ONE file of shared/: the stamp writer its boot calls
# (dexvote/server/src/lib/build.js). deployScript.test.ts fails if it ever
# requires another, so this stays the whole truth about "its own files".
DEXVOTE_PATHS='^dexvote/|^shared/buildStamp\.js$'
WEB_PATHS_E='^(bot|tradebot|dexvote)/|^[^/]+\.md$'   # the web test is an INVERTED match

while IFS= read -r f; do
  [ -z "$f" ] && continue
  case "$f" in
    bot/*)      DO_BOTS=1 ;;
    tradebot/*) DO_TRADE=1 ;;
    # DexVote is its own Node app (dexvote/server, pm2 "dexvote"): no Next
    # build for it, and the web app is not behind over it.
    dexvote/*)  DO_DEXVOTE=1 ;;
    # The stamp writer is DexVote's too (DEXVOTE_PATHS). Listed BEFORE shared/*:
    # the first pattern that matches wins.
    shared/buildStamp.js) DO_WEB=1; DO_BOTS=1; DO_TRADE=1; DO_DEXVOTE=1 ;;
    shared/*)   DO_WEB=1; DO_BOTS=1; DO_TRADE=1 ;;
    */*)        DO_WEB=1 ;;
    *.md)       ;;
    *)          DO_WEB=1 ;;
  esac
done <<< "$CHANGED"

# ── 2c. What is RUNNING, not only what this pull brought ──────────────────
# ⚠️ "ab8deda is checked out, but not everything is running it." The scope
# above is BEFORE..AFTER of THIS pull, so a checkout that moved by any other
# road — a `git pull` typed by hand, a deploy that died between the merge and
# the restart — read as "nothing new to pull", restarted nothing, and every
# process stayed on the old code while the verify below said so and told the
# operator to remember --all. That is the scope being a thing an operator had to
# remember, which is the defect this script was written to end.
#
# So each process is asked what it is RUNNING, and one with a file of its own
# changed since is restarted. Read the same way step 7 reads it. A commit we
# cannot read (no stamp, a sha this checkout does not have, +dirty) decides
# nothing here; step 7 names it.
running_bot_sha() {               # running_bot_sha <proc>
  local pid f
  pid="$(pm2 pid "$1" 2>/dev/null | head -1 | tr -dc '0-9')"
  f="$ROOT/.run/build/$pid.json"
  if [ -n "$pid" ] && [ "$pid" != "0" ] && [ -f "$f" ]; then
    grep -o '"sha" *: *"[^"]*"' "$f" | sed 's/.*"\([^"]*\)"$/\1/' | head -1
    return
  fi
  pm2 logs "$1" --lines 2000 --nostream 2>/dev/null | grep '\[boot\] build' | tail -1 \
    | grep -o '[0-9a-f]\{7,40\}\(+dirty\)\?' | tail -1 || true
}
behind_on() {                     # behind_on <sha> <ERE> [invert]
  [ -n "$1" ] || return 1
  # `abc1234+dirty` is not a commit name, so a +dirty stamp decides nothing
  # here and step 7 reports it. Recorded as behaviour, not as a guarantee: a
  # mutation that let it through changed no test, because restarting such a
  # process from this (clean) checkout would fix it just as well.
  git cat-file -e "${1}^{commit}" 2>/dev/null || return 1
  if [ "${3:-}" = "invert" ]; then
    [ -n "$(git diff --name-only "$1" HEAD | grep -Ev "$2" || true)" ]
  else
    [ -n "$(git diff --name-only "$1" HEAD | grep -E "$2" || true)" ]
  fi
}
# ── the web app's commit: ONE reader, for this step and for step 7 ─────────
# ⚠️ THE STAMP IS THE `build` FIELD OF AN API ANSWER, AND NOTHING ELSE IS ONE.
#
# /api/version FIRST. It returns the commit the process BOOTED on and imports
# nothing that can wait, so it answers the moment the server listens. The
# `build` field of /api/tokens is the fallback, for a process on a build older
# than that route (it answers 404 there, and `curl -f` reads that as nothing).
#
# ⚠️ THE FALLBACK IS GIVEN LONGER THAN IT TAKES TO ANSWER. A process that has
# just restarted has an empty cache, and /api/tokens then waits up to
# COLD_WAIT_MS (8s, lib/providers/index.ts) for the board before it answers.
# This read once allowed exactly 8 seconds, lost that race on a cold process,
# and fell back to the PAGE — taking the first run of hex it found there, which
# was a webpack chunk name. So the deploy of 16ad246 ended
#
#     · dexvra   a37b60cbb7983921 — the restart did not take
#     ✗ 16ad246 is checked out, but not everything is running it.
#
# over a web app that had restarted onto 16ad246 perfectly well. The allowance
# is a CONTRACT with that number (deployScript.test.ts reads both): it must be
# the larger one. And the page is never asked what it contains.
WEB_STAMP_MAX_S=20
stamp_of() { grep -o '"build" *: *"[^"]*"' | grep -o '[0-9a-f]\{7,\}' | head -1; }
web_stamp() {
  local s
  # An unanswered read is an EMPTY answer, never an abort. Both callers read
  # this through `$(web_stamp)`, and bash clears `set -e` inside a command
  # substitution, so the `|| true` changes no outcome today — a mutation run
  # says so. It is kept for a caller that is not one: under pipefail a curl
  # that could not connect fails the whole pipeline.
  s="$(curl -fsS --max-time 5 http://127.0.0.1:3005/api/version 2>/dev/null | stamp_of || true)"
  if [ -z "$s" ]; then
    s="$(curl -fsS --max-time "$WEB_STAMP_MAX_S" http://127.0.0.1:3005/api/tokens 2>/dev/null | stamp_of || true)"
  fi
  printf '%s' "$s"
}

HEALED=""
if command -v pm2 >/dev/null 2>&1; then
  if [ "$DO_WEB" = "0" ]; then
    web_now="$(web_stamp)"
    if behind_on "$web_now" "$WEB_PATHS_E" invert; then DO_WEB=1; HEALED="$HEALED dexvra@$web_now"; fi
  fi
  for proc in dexvra-bot dexvra-adminbot; do
    [ "$DO_BOTS" = "1" ] && break
    pm2 describe "$proc" >/dev/null 2>&1 || continue
    s="$(running_bot_sha "$proc")"
    if behind_on "$s" "$BOT_PATHS"; then DO_BOTS=1; HEALED="$HEALED $proc@$s"; fi
  done
  for proc in dexvra-tradebot dexvra-trade; do
    [ "$DO_TRADE" = "1" ] && break
    pm2 describe "$proc" >/dev/null 2>&1 || continue
    s="$(running_bot_sha "$proc")"
    if behind_on "$s" "$TRADE_PATHS"; then DO_TRADE=1; HEALED="$HEALED $proc@$s"; fi
  done
  # ⚠️ AND DEXVOTE WAS THE ONE PROCESS NOBODY ASKED. 2026-12-18: the code that
  # announces system points was on main, the operator ran `npm run deploy`, and
  # DexVote stayed on the build of 10:18 UTC. The checkout had already moved, so
  # the deploy had nothing new to pull; this step healed the web app and the
  # bots, and DexVote printed no stamp to be asked about. It ended green over a
  # process on the old code, and the operator was the detector. DexVote stamps
  # its boot now (dexvote/server/src/lib/build.js) and is asked like the rest.
  # Being behind means its whole deploy: install, website build, restart.
  if [ "$DO_DEXVOTE" = "0" ] && pm2 describe dexvote >/dev/null 2>&1; then
    s="$(running_bot_sha dexvote)"
    if behind_on "$s" "$DEXVOTE_PATHS"; then DO_DEXVOTE=1; HEALED="$HEALED dexvote@$s"; fi
  fi
fi

[ "$FORCE_BOTS" = "1" ] && DO_BOTS=1
if [ "$FORCE_ALL" = "1" ]; then DO_WEB=1; DO_BOTS=1; DO_TRADE=1; DO_DEXVOTE=1; fi

# DexVote is deployed only on a box that runs it. Before its first start
# (server/.env filled in, `pm2 start` once) a dexvote/ change installs and
# restarts nothing, and the scope says how to start it.
DEXVOTE_RUNS=0
command -v pm2 >/dev/null 2>&1 && pm2 describe dexvote >/dev/null 2>&1 && DEXVOTE_RUNS=1

step "Scope"
if [ -n "$HEALED" ]; then
  # SAID, because a restart nobody asked for must be traceable to a reason.
  for h in $HEALED; do
    printf '%s was running %s, and files of its own changed since — restarting it\n' "${h%@*}" "${h#*@}"
  done
fi
if [ -z "$CHANGED" ] && [ -z "$HEALED" ] && [ "$FORCE_ALL" = "0" ] && [ "$FORCE_BOTS" = "0" ]; then
  echo "nothing new to pull, and everything is running what it should — restarting nothing"
  echo "(pass --all to rebuild and restart anyway)"
else
  printf 'web app  %s\nbot suite %s\ntradebot  %s\n' \
    "$([ "$DO_WEB" = 1 ] && echo 'rebuild + restart' || echo 'untouched')" \
    "$([ "$DO_BOTS" = 1 ] && echo 'restart (dexvra-bot + dexvra-adminbot)' || echo 'untouched')" \
    "$([ "$DO_TRADE" = 1 ] && echo 'restart' || echo 'untouched')"
  if [ "$DO_DEXVOTE" = 1 ] && [ "$DEXVOTE_RUNS" = 1 ]; then
    echo "dexvote   install + build + restart"
  elif [ "$DO_DEXVOTE" = 1 ]; then
    echo "dexvote   not running under pm2 on this box — nothing to restart."
    echo "          First start: fill in dexvote/server/.env (see dexvote/README.md), then"
    echo "          cd /opt/dexvra/dexvote && npm run install:all && npm run build && pm2 start ecosystem.config.js && pm2 save"
  fi
fi
[ "$DEXVOTE_RUNS" = 1 ] || DO_DEXVOTE=0

# ── 3. Dependencies ───────────────────────────────────────────────────────
# `npm ci` from the lockfile, never `npm install`: a deploy must install the
# versions that were tested, not resolve new ones on the box.
#
# WITH devDependencies, deliberately. `--omit=dev` looks right for a server and
# is wrong here: the build happens ON this box, and next build needs typescript
# and the @types packages to compile at all. Omitting them fails the build with
# a message about TypeScript not being installed, several minutes in.
#
# Only for the packages this deploy touches: `npm ci` DELETES node_modules and
# reinstalls, so running it for an untouched package is minutes spent to arrive
# at the bytes already on disk.
step "Installing dependencies"
if [ "$DO_WEB" = "1" ]; then
  echo "· root (web app)"
  npm ci --no-audit --no-fund
fi
[ "$DO_BOTS" = "1" ]  && { echo "· bot";      (cd bot && npm ci --no-audit --no-fund); }
[ "$DO_TRADE" = "1" ] && { echo "· tradebot"; (cd tradebot && npm ci --no-audit --no-fund); }
if [ "$DO_DEXVOTE" = "1" ]; then
  echo "· dexvote (server + website)"
  (cd dexvote/server && npm ci --omit=dev --no-audit --no-fund)
  (cd dexvote/web && npm ci --no-audit --no-fund && npm run build)
  # The video renderer (per-token vote and ACTIVATED videos). It was never
  # installed by a deploy, so the Playwright pin (1.61.1, the last for Node 18)
  # never reached the box and every render failed: votes posted the generic
  # clip for ever. Best-effort: without it DexVote still posts, generically.
  echo "· dexvote video renderer"
  if (cd dexvote/video && npm ci --no-audit --no-fund && npm exec --no -- playwright install chromium); then
    (cd dexvote/video && node check.js) || echo "⚠ DexVote's video renderer is not ready (see above): votes post the generic clip until it is."
  else
    echo "⚠ could not install DexVote's video renderer: votes post the generic clip. Retry: npm --prefix dexvote/video ci && npm --prefix dexvote/video exec -- playwright install chromium"
  fi
fi
[ "$DO_WEB$DO_BOTS$DO_TRADE$DO_DEXVOTE" = "0000" ] && echo "nothing to install"
true

# ── 4. Tests before build ─────────────────────────────────────────────────
# Both suites are offline, so a box with egress blocked still runs them, and a
# red test stops the deploy here while the old build is still the one serving.
#
# ⚠️ BOTH NEED NODE 22, AND PRODUCTION RUNS 18. They are `node --test` over
# `.ts` files, which needs --experimental-strip-types (22.6+). Running them
# unconditionally makes the script abort on the one box it is written for — a
# deploy tool that cannot run on the server is "apt-get install is not a fix,
# it is a request", one feature over. So the box's Node decides, and a skip is
# LOUD: a silent one would read as a suite that passed.
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)"
NODE_MINOR="$(node -p 'process.versions.node.split(".")[1]' 2>/dev/null || echo 0)"
if [ "$DO_WEB" = "0" ]; then
  step "Skipping the test suites"
  echo "no web file changed — these two are the WEB app's suites."
  echo "bot/ and tradebot/ have their own; they are the merge gate, not this."
elif [ "$NODE_MAJOR" -gt 22 ] || { [ "$NODE_MAJOR" -eq 22 ] && [ "$NODE_MINOR" -ge 6 ]; }; then
  step "Running the test suites"
  npm test
  npm run test:pons
else
  step "Skipping the test suites"
  printf 'node %s cannot strip types — both suites need 22.6+.\n' "$(node -v)"
  printf 'They are the MERGE gate, not the deploy gate: run them where you develop.\n'
fi

# ── 5. Build ──────────────────────────────────────────────────────────────
# `npm run build` stamps NEXT_PUBLIC_BUILD from HEAD; step 7 reads it back out
# of the running server, which is the only way to tell a deployed build from a
# stale one.
if [ "$DO_WEB" = "1" ]; then
  step "Building"
  npm run build
fi

# ── 6. Restart ────────────────────────────────────────────────────────────
command -v pm2 >/dev/null || die "pm2 is not on PATH"

# Which bot processes exist on THIS box. The tradebot's name differs between
# boxes, so an absent one is skipped rather than failing the deploy.
BOT_PROCS=""
for proc in dexvra-bot dexvra-adminbot dexvra-tradebot dexvra-trade; do
  pm2 describe "$proc" >/dev/null 2>&1 && BOT_PROCS="$BOT_PROCS $proc"
done

# How many times each has ever printed its boot stamp. Step 7 waits for this to
# GO UP before believing a line it reads.
#
# ⚠️ `pm2 logs --nostream` reads the log FILE, which still holds every earlier
# boot — so `grep | tail -1` on its own would read a stamp from three days ago
# as though it were this restart, which is the reassuring reading this whole
# verification step exists to refuse.
bootcount() { pm2 logs "$1" --lines 2000 --nostream 2>/dev/null | grep -c '\[boot\] build' || true; }
# DexVote is verified by the same rule as the bots (step 7), where it runs.
STAMPED_PROCS="$BOT_PROCS"
[ "$DEXVOTE_RUNS" = "1" ] && STAMPED_PROCS="$STAMPED_PROCS dexvote"
declare -A BOOTS_BEFORE=()
for proc in $STAMPED_PROCS; do BOOTS_BEFORE[$proc]="$(bootcount "$proc")"; done

RESTARTED=""
# Before any restart: a stamp FILE written by a restarted process must be newer
# than this, or it is not this boot's (see stampfile_sha).
RESTART_MS="$(date +%s%3N 2>/dev/null || echo 0)"
step "Restarting"
if [ "$DO_WEB" = "1" ]; then
  echo "· dexvra (web app)"
  pm2 restart dexvra --update-env
fi
if [ "$DO_BOTS" = "1" ]; then
  # ⚠️ THE ECOSYSTEM FILE, NOT THE TWO NAMES. CLAUDE.md: bot/ runs BOTH
  # dexvra-bot and dexvra-adminbot, and restarting one by name leaves the other
  # on the old code — which fails silently and reads as a missing feature
  # rather than a stale process.
  if [ -f bot/ecosystem.config.js ]; then
    echo "· bot/ (dexvra-bot + dexvra-adminbot)"
    (cd bot && pm2 restart ecosystem.config.js --update-env)
    for proc in dexvra-bot dexvra-adminbot; do
      pm2 describe "$proc" >/dev/null 2>&1 && RESTARTED="$RESTARTED $proc"
    done
  fi
fi
if [ "$DO_TRADE" = "1" ]; then
  for proc in dexvra-tradebot dexvra-trade; do
    if pm2 describe "$proc" >/dev/null 2>&1; then
      echo "· $proc"
      pm2 restart "$proc" --update-env
      RESTARTED="$RESTARTED $proc"
    fi
  done
fi
if [ "$DO_DEXVOTE" = "1" ]; then
  echo "· dexvote"
  pm2 restart dexvote --update-env
  RESTARTED="$RESTARTED dexvote"
fi
[ "$DO_WEB$DO_BOTS$DO_TRADE$DO_DEXVOTE" = "0000" ] && echo "nothing restarted"
true

# ── 7. Verify EVERY process is on the commit it should be ─────────────────
# CLAUDE.md: "Step 5 is not optional … a pull that never reached the server and
# a change that did not work are indistinguishable from Telegram, and an evening
# was spent debugging the first while assuming the second."
#
# ⚠️ AND IT ONLY EVER CHECKED THE WEB APP. The bot suite is where most of this
# repo's features live and where every one of those evenings was lost, and its
# three processes print `[boot] build <sha>` for exactly this reason — nothing
# read them back. So all four are checked here, by ONE rule.
#
# ⚠️ AND THEN IT STILL SKIPPED DEXVOTE, the fifth process: "every process is on
# the commit it should be" was printed over a DexVote nobody had read. It is
# verified here with the bots, where it runs (STAMPED_PROCS).
step "Verifying"
EXPECTED="$(git rev-parse --short HEAD)"
STALE=0

# THE RULE, and it is a DIFF rather than an equality.
#
# ⚠️ The first cut compared every process to HEAD, and a driven test said no: on
# a tradebot-only deploy the bot suite sitting on an older commit is CORRECT,
# and calling it red leaves this command permanently red on a healthy box — the
# state `chart:preview` sat in for weeks, which teaches its reader to ignore the
# red. A process is behind only when a file in ITS OWN paths has changed since
# the commit it is running.
#
# Restarted is the strict case: we just pointed it at HEAD, so anything else
# means the restart did not take.
#
# An unresolvable sha (history rewritten, a tarball deploy) is NOT a verdict —
# it is a fact we cannot establish, so it is reported and never counted.
# `+dirty` means the checkout has uncommitted changes and is not what `main`
# says it is; step 1 refuses that, so it can only be somebody editing the box.
verdict() {                       # verdict <label> <sha> <restarted 0|1> <paths-regex>
  local label="$1" sha="$2" restarted="$3" mine="$4" bare="${2%+dirty}"
  if [ -z "$sha" ]; then
    # ⚠️ UNTOUCHED AND UNREADABLE IS NOT A VERDICT. `da073b4` ended red with
    # "dexvra-tradebot no build stamp — did it start?" over a tradebot this
    # deploy correctly did NOT restart: its boot line had simply scrolled out of
    # a log the snipe loop fills several lines a second. "We could not read it"
    # and "it is stale" are different facts — this block's own rule for an
    # unresolvable sha — so it is SAID, never counted. A process this deploy
    # RESTARTED and that printed nothing is still red: that one did not start.
    if [ "$restarted" != "1" ]; then
      printf '· %-16s \033[33mstamp not readable — not restarted by this deploy, so its commit cannot be read; npm run deploy:all establishes it\033[0m\n' "$label"; return
    fi
    printf '· %-16s \033[31mno build stamp — did it start?\033[0m\n' "$label"; STALE=1; return
  fi
  case "$sha" in *+dirty)
    printf '· %-16s \033[31m%s — the checkout has uncommitted changes\033[0m\n' "$label" "$sha"; STALE=1; return ;;
  esac
  if [ "$sha" = "$EXPECTED" ]; then
    printf '· %-16s \033[32m%s\033[0m\n' "$label" "$sha"; return
  fi
  if [ "$restarted" = "1" ]; then
    printf '· %-16s \033[31m%s — the restart did not take\033[0m\n' "$label" "$sha"; STALE=1; return
  fi
  if ! git cat-file -e "${bare}^{commit}" 2>/dev/null; then
    printf '· %-16s %s (not a commit in this checkout — cannot tell)\n' "$label" "$sha"; return
  fi
  if [ -z "$(git diff --name-only "$bare" "$EXPECTED" | grep -E "$mine" || true)" ]; then
    printf '· %-16s %s (older, and nothing of its own changed since — fine)\n' "$label" "$sha"
  else
    printf '· %-16s \033[31m%s — behind on its own files; re-run with --all\033[0m\n' "$label" "$sha"
    STALE=1
  fi
}

# BOT_PATHS / TRADE_PATHS / DEXVOTE_PATHS / WEB_PATHS_E are defined once, in step 2b.

# ── the web app ───────────────────────────────────────────────────────────
# Read by `web_stamp` (step 2c): /api/version, then the `build` field of
# /api/tokens. A process that is not listening yet refuses at once, so this
# wait is mostly two-second sleeps.
WEB_STAMP_WAIT_S="${DEPLOY_WEB_WAIT_S:-60}"
SERVED=""
WEB_DEADLINE=$((SECONDS + WEB_STAMP_WAIT_S))
while :; do
  SERVED="$(web_stamp)"
  [ -n "$SERVED" ] && break
  [ "$SECONDS" -ge "$WEB_DEADLINE" ] && break
  sleep 2
done

WEB_UNREAD=0
if [ -z "$SERVED" ]; then
  WEB_UNREAD=1
  echo "· dexvra           stamp unreadable — checking it answers at all"
  curl -fsS --max-time 5 -o /dev/null -w '                   HTTP %{http_code}\n' http://127.0.0.1:3005/ \
    || die "the app is not answering on port 3005 — pm2 logs dexvra"
  echo "                   it answers; confirm with: pm2 logs dexvra --lines 40"
elif [ "$SERVED" = "$EXPECTED" ] || [ "$DO_WEB" = "1" ]; then
  verdict dexvra "$SERVED" "$DO_WEB" 'NEVER-MATCHES'
else
  # The web app's "own files" are everything that is not a bot package, so its
  # test is the one inversion: behind when the diff has a NON-bot path in it.
  if [ -z "$(git cat-file -e "${SERVED}^{commit}" 2>/dev/null && git diff --name-only "$SERVED" "$EXPECTED" | grep -Ev "$WEB_PATHS_E" || true)" ]; then
    if git cat-file -e "${SERVED}^{commit}" 2>/dev/null; then
      printf '· %-16s %s (older, and no web file changed since — fine)\n' dexvra "$SERVED"
    else
      printf '· %-16s %s (not a commit in this checkout — cannot tell)\n' dexvra "$SERVED"
    fi
  else
    printf '· %-16s \033[31m%s — behind on WEB files; re-run with --all\033[0m\n' dexvra "$SERVED"
    STALE=1
  fi
fi

# ── the bots ──────────────────────────────────────────────────────────────
# THE STAMP FILE FIRST. Every process writes `.run/build/<pid>.json` at boot
# (shared/buildStamp.js), keyed by the pid that wrote it. Asking pm2 for the pid
# RUNNING NOW and reading that file cannot return an earlier boot's stamp, and —
# unlike the log line — it cannot scroll away: the tradebot's boot line was gone
# from `--lines 2000` within hours, and a healthy box ended red.
#
# A RESTARTED process's file must also be newer than RESTART_MS, in case pm2
# still answers the old pid for a moment. The log line stays as the fallback,
# for a process that has not booted on this code yet.
STAMP_DIR="$ROOT/.run/build"
stampfile_sha() {                 # stampfile_sha <proc> <want_new 0|1>
  local pid f at
  pid="$(pm2 pid "$1" 2>/dev/null | head -1 | tr -dc '0-9')"
  [ -n "$pid" ] && [ "$pid" != "0" ] || return 0
  f="$STAMP_DIR/$pid.json"
  [ -f "$f" ] || return 0
  if [ "$2" = "1" ]; then
    at="$(grep -o '"at" *: *[0-9]*' "$f" | grep -o '[0-9]*$' || true)"
    [ -n "$at" ] && [ "$at" -ge "$RESTART_MS" ] || return 0
  fi
  grep -o '"sha" *: *"[^"]*"' "$f" | sed 's/.*"\([^"]*\)"$/\1/' | head -1
}

# A restarted process is given time to write a NEW stamp; an untouched one is
# read as it stands.
for proc in $STAMPED_PROCS; do
  want_new=0
  case " $RESTARTED " in *" $proc "*) want_new=1 ;; esac
  line=""
  for attempt in 1 2 3 4 5 6 7 8 9 10 11 12; do
    line="$(stampfile_sha "$proc" "$want_new")"
    [ -n "$line" ] && break
    n="$(bootcount "$proc")"
    if [ "$want_new" = "0" ] || [ "$n" -gt "${BOOTS_BEFORE[$proc]:-0}" ]; then
      line="$(pm2 logs "$proc" --lines 2000 --nostream 2>/dev/null | grep '\[boot\] build' | tail -1 || true)"
      [ -n "$line" ] && break
    fi
    # An untouched process has nothing new to wait for — one look is the answer.
    [ "$want_new" = "0" ] && break
    sleep 2
  done
  sha="$(printf '%s' "$line" | grep -o '[0-9a-f]\{7,40\}\(+dirty\)\?' | tail -1 || true)"
  case "$proc" in
    dexvra-trade*) verdict "$proc" "$sha" "$want_new" "$TRADE_PATHS" ;;
    dexvote)       verdict "$proc" "$sha" "$want_new" "$DEXVOTE_PATHS" ;;
    *)             verdict "$proc" "$sha" "$want_new" "$BOT_PATHS" ;;
  esac
done

if [ "$STALE" = "1" ]; then
  printf '\n\033[31m✗ %s is checked out, but not everything is running it.\033[0m\n' "$EXPECTED"
  echo "Re-run with --all, then read the line above that is still red."
  exit 1
fi

# ⚠️ "EVERY PROCESS IS ON ITS COMMIT" IS A CLAIM, and it is not made over a web
# app whose stamp could not be read. That case is not a failure — the app
# answers, and nothing says it is stale — but a green tick there would be the
# reassuring reading of a fact nobody established. A second run a minute later
# has nothing to pull and reads the stamp off a warm process.
if [ "$WEB_UNREAD" = "1" ]; then
  printf '\n\033[33m· nothing is stale, but the web app did not report its build yet (HEAD %s).\033[0m\n' "$EXPECTED"
  echo "Run npm run deploy again in a minute: with nothing to pull it only reads the stamps."
  exit 0
fi

printf '\n\033[32m✓ every process is on the commit it should be (HEAD %s)\033[0m\n' "$EXPECTED"
echo "logs: pm2 logs dexvra --lines 40"
