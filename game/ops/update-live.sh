#!/bin/bash
# The one way an update reaches sendy.gg's practice world, every time: no reset, so every visitor's account, Send ID,
# progress and the @send claim are kept. Code, art and server changes, and new diamond modules (marked `optional` in
# lib/world.json), all go the same way:
#
#   game/ops/update-live.sh <commit>                  rehearse on a copy of the live save, then do it for real
#   game/ops/update-live.sh <commit> --rehearse-only  only the rehearsal (the live world is not touched)
#   REHEARSE_SAVE=<dir> game/ops/update-live.sh <commit> --rehearse-only
#                                                     the rehearsal on <dir>, a save folder that is kept (made from a
#                                                     copy of the live save the first time): rehearse one commit, then
#                                                     a later one on top of the world the first upgraded. <dir> holds
#                                                     the live save's keyring: keep it private, delete it after.
#   game/ops/update-live.sh --back                    the one way back from a live step that did not finish (its
#                                                     rollback failed, or it died part-way): the commit it started
#                                                     from, that commit's artifacts/ and node_modules, and its server
#                                                     again (game/ops/live-switch.sh --back). No build, tests,
#                                                     rehearsal or upgrade. Exit 0 back (the half-done mark is gone),
#                                                     2 nothing unfinished, 4 still no server. Run by hand on sendy.gg,
#                                                     a way back that worked also marks the unfinished step's commit
#                                                     failed in the deployer's state (V28): it is not deployed again.
#
# sendy.gg's own runs (the live checkout ~/sendy-live) share the deployer's state (~/.config/sendy-deploy, or
# SENDY_DEPLOY_STATE): the live step reads and clears its half-done mark (live-half, SENDY_LIVE_HALF), so a run by hand
# takes the same way back game/ops/auto-deploy.sh would, and the live step (and --back) holds the deployer's run lock,
# so a run by hand and a deploy pass never overlap (U15). A scratch live checkout has neither unless they are named.
#
# 1. Checks: <commit> exists, this checkout's contracts and lib/world.json are exactly <commit>'s, and artifacts/ is
#    the production build of them (built here when it isn't).
# 2. Rehearsal, in a private temporary folder: a git worktree at <commit> (artifacts and node_modules cloned from here,
#    copy-on-write) runs on a copy of the live save with PRACTICE_UPGRADE=all (first every facet lib/replace.json
#    replaces whose deployed code differs from the build, then every optional module the save lacks is cut in:
#    game/upgrade.mjs), on a throwaway port and origin the tunnel never reaches, then once more without it. The plan
#    must refuse no replace and find no stale facet (and, before it, game/tools/storage-rule.mjs --check must pass for
#    every replace the copy's save hasn't applied, its recorded check current); the upgrade must not stop; the SendRH
#    log walker must not reset its cursor ("index cursor reset": a replay would re-ring cleared bells); the copy must
#    replay with no divergence (the server's "saved blocks replayed differently"; other WARNING lines are only shown),
#    keep the save (never "STOPPED" or set aside), keep the diamond's owner, serve, and answer every NFT loan, NFT pool
#    and LendVault view with the ABI it serves (game/ops/live-reads.mjs; anything on the Sendling collection key is
#    reported). The folder is deleted at the end either way: the copy holds the live save's keyring.
# 3. For real (game/ops/live-switch.sh), with no downtime: <commit>'s server starts in the other live folder
#    (~/sendy-live-a or -b; artifacts and node_modules cloned in when they changed) while the live one serves, and
#    stands by for the save; then the relay in front (game/ops/relay.mjs) holds new connections for the seconds the
#    handover takes: the live server stops, the new one replays the journal, runs the same upgrade once on the live save
#    (asked once, <save>/deploy-upgrade-<commit>; it copies the journal and world.json to <save>/upgrade-<time>/ first)
#    and listens, and the
#    relay passes everything to it. Open pages refresh onto the new build. A failure before the handover touches
#    nothing; one in it or after rolls back: the old server again on its own folder (T20); the live save keeps what the
#    upgrade sent (journaled).
# 4. A check through https://sendy.gg.
#
# Exit: 0 live at <commit>; 1 (or 2) stopped before step 3: the live world was not touched; 3 step 3 failed and rolled
# back (the old server is up again); 4 step 3 failed and the rollback did not bring a server up (sendy.gg may be down);
# 5 live at <commit>, but the check through the public origin failed. The last "update-live:" line says it in words.
# SENDY_LIVE, SENDY_PUBLIC_PLIST, SENDY_PUBLIC_LABEL and LAUNCHCTL point it at a scratch live checkout, plist and
# service manager, to rehearse it all away from sendy.gg (live-switch.sh's header; game/PUBLIC.md has the command).
#
# game/PUBLIC.md, "Updating sendy.gg", has the story.
set -euo pipefail

COMMIT="${1:-}"
MODE="${2:-}"
BACK=0
if [ "$COMMIT" = --back ]; then
  BACK=1
  [ -z "$MODE" ] || { echo "update-live: --back takes nothing else" >&2; exit 2; }
fi
[ -n "$COMMIT" ] || { echo "usage: game/ops/update-live.sh <commit> [--rehearse-only] | --back" >&2; exit 2; }
case "$MODE" in "" | --rehearse-only) ;; *) echo "update-live: unknown option $MODE" >&2; exit 2 ;; esac

OPS="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
PROJECT="$(dirname "$(dirname "$OPS")")"
LIVE="${SENDY_LIVE:-$HOME/sendy-live}"
PLIST="${SENDY_PUBLIC_PLIST:-$HOME/Library/LaunchAgents/com.sendy.public.plist}"
NODE_BIN="${NODE_BIN:-$HOME/.nvm/versions/node/v24.21.0/bin/node}"
REHEARSE_PORT="${REHEARSE_PORT:-4998}"
REHEARSE_ORIGIN="http://play.example.test:$REHEARSE_PORT"
REHEARSE_SAVE="${REHEARSE_SAVE:-}"

say() { echo "[update-live $(date -u +%T)] $*"; }
fail() { echo "update-live: $*" >&2; exit 1; }
plist() { plutil -extract "EnvironmentVariables.$1" raw -o - "$PLIST"; }
real() { (cd "$1" 2>/dev/null && pwd -P) || echo "$1"; }

cd "$PROJECT"
[ -d "$LIVE/.git" ] || [ -f "$LIVE/.git" ] || fail "no live checkout at $LIVE"
[ -f "$PLIST" ] || fail "no LaunchAgent at $PLIST"

# the deployer's state: sendy.gg's (~/.config/sendy-deploy) for the live checkout, none for a scratch one unless named
if [ -n "${SENDY_DEPLOY_STATE:-}" ]; then
  STATE="$SENDY_DEPLOY_STATE"
elif [ "$(real "$LIVE")" = "$(real "$HOME/sendy-live")" ]; then
  STATE="$HOME/.config/sendy-deploy"
else
  STATE=""
fi
# the live step's half-done mark (live-switch.sh): the deployer's, so a run by hand reads and clears the same one
export SENDY_LIVE_HALF="${SENDY_LIVE_HALF-${STATE:+$STATE/live-half}}"
# the deployer's run lock (auto-deploy.sh's $STATE/run), held for the live step: a pass that is running owns it (and
# hands its pid down as SENDY_DEPLOY_PASS_PID when it runs this; a deployer from before that is this script's parent),
# a dead holder's is taken over
LOCKED=""
lock() {
  [ -n "$STATE" ] || return 0
  local holder
  holder="$(cat "$STATE/run/pid" 2>/dev/null || true)"
  if [ -n "$holder" ] && { [ "$holder" = "${SENDY_DEPLOY_PASS_PID:-}" ] || [ "$holder" = "$PPID" ]; }; then return 0; fi
  mkdir -p "$STATE"
  if ! mkdir "$STATE/run" 2>/dev/null; then
    local p
    p="$(cat "$STATE/run/pid" 2>/dev/null || true)"
    if [ -n "$p" ] && kill -0 "$p" 2>/dev/null; then
      fail "the deployer's run lock is held ($(cat "$STATE/run/who" 2>/dev/null || echo "a deploy pass"), pid $p: $STATE/run): wait for it to end, or stop new passes with game/ops/auto-deploy.sh --hold and wait; nothing was touched"
    fi
    rm -rf "$STATE/run"
    mkdir "$STATE/run"
  fi
  echo $$ >"$STATE/run/pid"
  echo "update-live.sh $COMMIT, by hand" >"$STATE/run/who"
  LOCKED=1
}
unlock() { [ -z "$LOCKED" ] || [ "$(cat "$STATE/run/pid" 2>/dev/null || true)" != "$$" ] || rm -rf "$STATE/run"; }
trap unlock EXIT

if [ "$BACK" = 1 ]; then
  [ -n "$SENDY_LIVE_HALF" ] || fail "--back: no half-done mark to read for $LIVE (set SENDY_DEPLOY_STATE, or SENDY_LIVE_HALF)"
  if [ ! -f "$SENDY_LIVE_HALF" ]; then
    echo "update-live: --back: no half-done mark at $SENDY_LIVE_HALF: no live step is unfinished, so there is no way back to take (nothing was touched)" >&2
    exit 2
  fi
  lock
  say "the half-done mark: $(cat "$SENDY_LIVE_HALF")"
  HALF_SHA="$(cut -d' ' -f1 "$SENDY_LIVE_HALF")"
  BACKED=0
  "$OPS/live-switch.sh" --back || BACKED=$?
  # by hand (this run took the deployer's lock itself), a way back that worked gives the unfinished step's commit up in
  # the deployer's state, as the deployer's own way back does: a --release, or the next pass, never deploys that same
  # commit again as if it were new (V28). A newer commit already marked failed (a later push) keeps its mark.
  if [ "$BACKED" = 0 ] && [ -n "$LOCKED" ] && [ -n "$STATE" ] && [ -n "$HALF_SHA" ]; then
    was="$(cut -d' ' -f1 "$STATE/failed" 2>/dev/null || true)"
    if [ -z "$was" ] || [ "$was" = "$HALF_SHA" ] || ! git -C "$PROJECT" merge-base --is-ancestor "$HALF_SHA" "$was" 2>/dev/null; then
      echo "$HALF_SHA $(date -u +%FT%TZ): the way back was taken by hand (update-live.sh --back): not tried again; the next push is" >"$STATE/failed"
      say "${HALF_SHA:0:7} is marked failed in the deployer's state ($STATE/failed): auto-deploy.sh doesn't deploy it again; the next push is"
    fi
  fi
  exit "$BACKED"
fi

SHA="$(git rev-parse --verify "$COMMIT^{commit}")" || fail "no commit $COMMIT"
if [ "$MODE" != --rehearse-only ]; then
  lock
  [ -n "$SENDY_LIVE_HALF" ] && [ -f "$SENDY_LIVE_HALF" ] && say "an earlier live step did not finish ($(cat "$SENDY_LIVE_HALF")): this run's live step goes back to the commit it started from if it fails, and clears the mark when it ends cleanly"
fi
SAVE="$(plist SEND_GAME_SAVE)"
[ -f "$SAVE/world.json" ] || fail "the live save $SAVE has no world.json"
if [ -n "$REHEARSE_SAVE" ]; then
  [ "$MODE" = --rehearse-only ] || fail "REHEARSE_SAVE is for rehearsals only: add --rehearse-only"
  case "$REHEARSE_SAVE" in /*) ;; *) fail "REHEARSE_SAVE must be an absolute path" ;; esac
  [ -e "$REHEARSE_SAVE" ] && [ "$REHEARSE_SAVE" -ef "$SAVE" ] && fail "REHEARSE_SAVE is the live save itself"
fi
LIVE_SHA="$(git -C "$LIVE" rev-parse HEAD)"
say "live is at ${LIVE_SHA:0:7}; updating to ${SHA:0:7} ($(git log -1 --format=%s "$SHA"))"

# 1. the build this checkout holds must be <commit>'s
git diff --quiet "$SHA" -- contracts lib/world.json hardhat.config.ts package-lock.json || fail "this checkout's contracts, lib/world.json, hardhat.config.ts or package-lock.json differ from $COMMIT: commit them, or check out $COMMIT"
say "building the contracts (production profile; a no-op when artifacts/ is current)"
NODE_OPTIONS=--max-old-space-size=12288 npx hardhat build --build-profile production >/dev/null

# runs node game/server.mjs from $1 on save $2 with PRACTICE_UPGRADE=$3 (may be empty) until it listens or stops;
# its log is $4. Fails unless it listened. While it listens, the diamond's owner goes to $WORK/owner, and with $5 =
# "reads" game/ops/live-reads.mjs reads the world through it (its output in $WORK/reads.log, its exit in $WORK/reads.rc).
serve_once() {
  local root="$1" save="$2" upgrade="$3" logf="$4" reads="${5:-}" pid i diamond
  # exec: $! must be node itself, so the kill below stops the server (not only a subshell around it)
  (cd "$root" && exec env PORT="$REHEARSE_PORT" HOST=127.0.0.1 SEND_GAME_SAVE="$save" SEND_TESTNET_STATE="$WORK/testnet" \
    PUBLIC_ORIGIN="$REHEARSE_ORIGIN" NPC_BRAIN=offline ABOUT_SYNC=0 NODE_OPTIONS=--max-old-space-size=12288 \
    PRACTICE_UPGRADE="$upgrade" "$NODE_BIN" game/server.mjs >"$logf" 2>&1) &
  pid=$!
  for i in $(seq 1 600); do # up to 10 min: a busy machine (other builds running) took over 5 to boot the save copy
    grep -q "is running at" "$logf" && break
    kill -0 "$pid" 2>/dev/null || break
    sleep 1
  done
  if grep -q "is running at" "$logf"; then
    diamond="$("$NODE_BIN" -e 'console.log(require(process.argv[1]).diamond)' "$save/world.json")"
    curl -s --max-time 10 "http://127.0.0.1:$REHEARSE_PORT/rpc" -H 'content-type: application/json' \
      -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"eth_call\",\"params\":[{\"to\":\"$diamond\",\"data\":\"0x8da5cb5b\"},\"latest\"]}" |
      grep -o '"result":"0x[0-9a-f]*"' | cut -d'"' -f4 >"$WORK/owner" || true
    if [ "$reads" = reads ]; then
      local rc=0
      (cd "$root" && "$NODE_BIN" game/ops/live-reads.mjs "http://127.0.0.1:$REHEARSE_PORT") >"$WORK/reads.log" 2>&1 || rc=$?
      echo "$rc" >"$WORK/reads.rc"
    fi
  fi
  kill "$pid" 2>/dev/null || true
  wait "$pid" 2>/dev/null || true
  for i in $(seq 1 20); do lsof -nP -iTCP:"$REHEARSE_PORT" -sTCP:LISTEN >/dev/null 2>&1 || break; sleep 1; done
  lsof -nP -iTCP:"$REHEARSE_PORT" -sTCP:LISTEN >/dev/null 2>&1 && fail "the rehearsal server on $REHEARSE_PORT did not stop"
  grep -q "is running at" "$logf" || { tail -20 "$logf" >&2; fail "the rehearsal server did not start ($logf)"; }
  [ -s "$WORK/owner" ] || fail "the rehearsal server did not answer the owner's read ($logf)"
}


# 2. rehearsal
# Never under $TMPDIR: macOS's dirhelper sweeps it daily at 3:35 AM for files over three days old, and the clones of
# artifacts/ and node_modules below keep their sources' dates (f7a442b's rehearsal lost node_modules files as its
# server started at 3:35 AM, 2026-12-06)
UPDATE_TMP="${SENDY_UPDATE_TMP:-$HOME/Library/Caches/sendy-update}"
mkdir -p "$UPDATE_TMP"
WORK="$(mktemp -d "$UPDATE_TMP/sendy-update.XXXXXX")"
chmod 700 "$WORK"
cleanup() {
  git -C "$PROJECT" worktree remove --force "$WORK/tree" >/dev/null 2>&1 || true
  rm -rf "$WORK"
}
trap 'cleanup; unlock' EXIT
lsof -nP -iTCP:"$REHEARSE_PORT" -sTCP:LISTEN >/dev/null 2>&1 && fail "port $REHEARSE_PORT is in use (set REHEARSE_PORT)"
say "rehearsal: a worktree at ${SHA:0:7} and a copy of the live save in $WORK"
git worktree add --detach "$WORK/tree" "$SHA" >/dev/null
cp -cR "$PROJECT/artifacts" "$WORK/tree/artifacts"
cp -cR "$PROJECT/node_modules" "$WORK/tree/node_modules"
mkdir -p "$WORK/testnet"
COPY="$WORK/save"
if [ -n "$REHEARSE_SAVE" ]; then
  COPY="$REHEARSE_SAVE"
  if [ ! -d "$COPY" ]; then
    cp -a "$SAVE" "$COPY"
    chmod 700 "$COPY"
    say "REHEARSE_SAVE: a copy of the live save in $COPY, kept after the rehearsal (it holds the live save's keyring)"
  else
    say "REHEARSE_SAVE: rehearsing on $COPY as it is (the world an earlier rehearsal left)"
  fi
else
  cp -a "$SAVE" "$COPY"
fi
[ -f "$COPY/world.json" ] || fail "the rehearsal's save $COPY has no world.json"
rm -f "$COPY/server.lock" # (the live server's: the copy is the rehearsal's own, nobody stands by for it)
BEFORE_LINES="$(wc -l <"$COPY/journal.jsonl" | tr -d ' ')"
# the storage rule for every facet lib/replace.json replaces that this world still needs, against the commits their
# deployed code came from (git: the live server's sandbox can't read it, so it trusts lib/replace.json's record, which
# this checks is current). A replace the save already records in `replaced`, or whose deployed code is already the
# build's, is never run again here, so it isn't checked again: a later edit to its sources can't stop a deploy.
RULE=0
(cd "$WORK/tree" && "$NODE_BIN" game/tools/storage-rule.mjs --check --applied-from "$COPY/world.json") >"$WORK/rule.log" 2>&1 || RULE=$?
sed 's/^/  /' "$WORK/rule.log"
[ "$RULE" = 0 ] || fail "lib/replace.json: a replace this world still needs fails the storage rule, or its recorded check is stale (see above)"

serve_once "$WORK/tree" "$COPY" plan "$WORK/plan.log"
OWNER_BEFORE="$(cat "$WORK/owner")"
grep -E "upgrade plan|upgrade replace|STOPPED|set aside" "$WORK/plan.log" | sed 's/^/  /'
grep -q "STOPPED\|set aside" "$WORK/plan.log" && fail "the new code would not keep this save (see above)"
grep -q "would be refused\|an upgrade run would stop here" "$WORK/plan.log" && fail "a facet replace would be refused, or a live facet's code differs from the build and lib/replace.json doesn't name it (see above)"
serve_once "$WORK/tree" "$COPY" all "$WORK/up.log"
grep -E "upgrade" "$WORK/up.log" | sed 's/^/  /' || true
grep -q "upgrade stopped" "$WORK/up.log" && fail "the rehearsal's upgrade stopped (see above)"
grep -q "index cursor reset" "$WORK/plan.log" "$WORK/up.log" && fail "the SendRH log walker would reset its cursor and replay (see the server logs): a replay re-rings cleared bells"
serve_once "$WORK/tree" "$COPY" "" "$WORK/after.log" reads
grep -E "restored|WARNING" "$WORK/after.log" | sed 's/^/  /'
# the replay's own divergence line (game/server.mjs); other WARNING lines (a keeper's, say) are shown, not failed on
REPLAY_DIVERGED="saved blocks replayed differently"
grep -q "$REPLAY_DIVERGED" "$WORK/after.log" && fail "the upgraded copy replayed with divergences"
grep -q "STOPPED\|set aside" "$WORK/after.log" && fail "the upgraded copy would not be kept"
grep -q "index cursor reset" "$WORK/after.log" && fail "the SendRH log walker reset its cursor on the upgraded copy"
[ "$(cat "$WORK/owner")" = "$OWNER_BEFORE" ] || fail "the diamond's owner changed in the rehearsal"
sed 's/^/  /' "$WORK/reads.log" 2>/dev/null || true
[ "$(cat "$WORK/reads.rc" 2>/dev/null)" = 0 ] || fail "the upgraded copy's NFT loan, NFT pool or LendVault views don't all decode with the served ABI (see above)"
AFTER_LINES="$(wc -l <"$COPY/journal.jsonl" | tr -d ' ')"
say "rehearsal passed: journal $BEFORE_LINES → $AFTER_LINES lines, replayed with no divergence"
cleanup
trap unlock EXIT
[ "$MODE" = --rehearse-only ] && { say "rehearsal only: the live world was not touched"; exit 0; }

# 3. for real: live-switch.sh moves the live checkout, runs the upgrade and restarts the LaunchAgent, or rolls all of
#    it back (its exit, 3 or 4, is this script's)
SWITCH=0
"$OPS/live-switch.sh" "$SHA" "$PROJECT" || SWITCH=$?
[ "$SWITCH" = 0 ] || exit "$SWITCH"

# 4. the check, through the tunnel
ORIGIN="$(plist PUBLIC_ORIGIN)"
for i in $(seq 1 120); do
  curl -sf -o /dev/null --max-time 5 "$ORIGIN/api/config" && break
  sleep 2
done
curl -sf --max-time 10 "$ORIGIN/api/config" >/dev/null || { echo "update-live: live is at ${SHA:0:7} and its server listens, but $ORIGIN/api/config does not answer (the tunnel?)" >&2; exit 5; }
say "live: $ORIGIN answers, at ${SHA:0:7}"
