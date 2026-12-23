#!/bin/bash
# sendy.gg follows GitHub: what is pushed to main of the owner's deploy repo goes live, once it
# passes. The LaunchAgent com.sendy.deploy (game/ops/com.sendy.deploy.plist) starts this, and it stays: a pass every 2
# minutes, each from GitHub's newest copy of this script. A pass with nothing new to do takes a second and logs nothing.
# (It used to be started afresh by launchd for each pass. On a Mac short of memory launchd holds such timed starts back,
# "pended nondemand spawn = interval" in `launchctl print`: on 2026-12-13 none came for 6 hours, with a commit waiting.
# A job that is already running needs no start.)
#
#   game/ops/auto-deploy.sh            one pass (what the LaunchAgent runs)
#   game/ops/auto-deploy.sh --status   what is live, what GitHub has, and whether deploys are held
#   game/ops/auto-deploy.sh --hold "why"  /  --release
#                                      stop deploying (pushes still land on GitHub), and start again
#   game/ops/auto-deploy.sh --retry    a commit that failed is tried again (what it already passed isn't run again)
#
# A pass, when origin/main has moved past what is live:
# 1. the build worktree (~/sendy-build) checks out the new commit; `npm ci` when package-lock.json changed;
# 2. the production build of the contracts, then the quick checks (a generated file behind its source, the commonest
#    real failure: it stops the pass in the first minutes, not after the rest), then every test: the contracts (both
#    layers, production profile) and the game server's (node --test). A server test file that fails is run again on its
#    own, up to three times, the later ones once the Mac is calm: a real failure fails them all. What a commit passed is
#    kept (state proved), so a pass that was stopped, or --retry, goes on from there;
# 3. game/ops/update-live.sh <commit> from that worktree: a rehearsal on a copy of the live save, then the same upgrade
#    on the live save (no reset: accounts, Send IDs, progress and the @send claim are kept) and a check through
#    https://sendy.gg.
# A commit that fails any step is not deployed and is not tried again (but by --retry); the next push is. The log says
# what the failure left on sendy.gg: before update-live.sh's live step, nothing; in it, update-live.sh rolls the live checkout and server
# back to what was live (the live save keeps what the upgrade sent, journaled), and when even that fails, the
# commit is NOT marked failed: ~/.config/sendy-deploy/live-half stays (the half-done state), and the commit is tried
# once more (T20). When sendy.gg looks down in the half-done state (the mark says the rollback failed, or launchctl
# shows com.sendy.public isn't loaded) and no way back has failed since, a pass takes the way back first, before any
# gate (D3); the commit's retry (state retry-of) or a newer push's first try follows at a later pass. In the half-done
# state (U28) a forward attempt waits DEPLOY_MIN_GAP after the end of the last attempt (not
# only the last deploy: V26); a retry of the unfinished step's own commit (V27: a newer push gets its own first try)
# that fails again (before the live step, or with a second failed rollback) marks the commit failed, and from then on a
# pass only takes the one way back (`update-live.sh --back`: the old commit and its server again, no build or tests),
# at once and on any machine load (V26; a way back that brought no server up is taken again DEPLOY_BACK_GAP later,
# default 5 minutes), until it brings a server up or a new push comes. Only a
# fast-forward of what is live is deployed by itself: a push that rewrites main (a rollback, a force-push) waits for a
# person (`game/ops/update-live.sh <commit>` by hand, which takes this deployer's run lock and half-done mark). The log
# is ~/Library/Logs/sendy-deploy/deploy.log, each attempt's full output beside it (<commit>.log, one "== attempt" section
# per attempt); the state is in ~/.config/sendy-deploy. A change to this script itself takes effect from the pass after
# the one that fetched it (the LaunchAgent copies origin/main's before the pass fetches: game/ops/README.md).
# SENDY_DEPLOY_REHEARSE_ONLY=1 does every step but the last one's live half (update-live.sh --rehearse-only) and
# records nothing, to try a pass by hand.
set -euo pipefail

REPO="${SENDY_REPO:-$HOME/SendSolidityTest}"
BUILD="${SENDY_BUILD:-$HOME/sendy-build}"
LIVE="${SENDY_LIVE:-$HOME/sendy-live}"
STATE="${SENDY_DEPLOY_STATE:-$HOME/.config/sendy-deploy}"
LOGDIR="${SENDY_DEPLOY_LOGS:-$HOME/Library/Logs/sendy-deploy}"
BRANCH="${SENDY_BRANCH:-main}"
mkdir -p "$STATE" "$LOGDIR"
chmod 700 "$STATE"

note() { echo "[$(date -u +%FT%TZ)] $*" >>"$LOGDIR/deploy.log"; }
short() { echo "${1:0:7}"; }
# sendy.gg's LaunchAgent, only ever read here (launchctl print: whether it is loaded). The live server's label is the
# installed plist's own: com.sendy.public, or com.sendy.public.a / .b once the two live folders exist (live-switch.sh)
LAUNCHCTL="${LAUNCHCTL:-launchctl}"
PUBLIC_PLIST="${SENDY_PUBLIC_PLIST:-$HOME/Library/LaunchAgents/com.sendy.public.plist}"
PUBLIC_LABEL="${SENDY_PUBLIC_LABEL:-gui/$(id -u)/com.sendy.public}"
PUBLIC_JOB="$(plutil -extract Label raw -o - "$PUBLIC_PLIST" 2>/dev/null)" || PUBLIC_JOB="${PUBLIC_LABEL##*/}" # (plutil says a missing plist on stdout)
PUBLIC_LABEL="${PUBLIC_LABEL%/*}/$PUBLIC_JOB"
agent_down() { ! "$LAUNCHCTL" print "$PUBLIC_LABEL" >/dev/null 2>&1; }
# the relay in front (game/ops/relay.mjs) still holding every connection: a handover that never finished (a restart or a
# kill part-way): sendy.gg is as good as down, whatever is loaded
RELAY_BACKEND="${SENDY_RELAY_DIR:-$HOME/sendy-relay}/backend"
relay_holding() { [ "$(cat "$RELAY_BACKEND" 2>/dev/null)" = hold ]; }
# why sendy.gg looks down, in words (the half-done state's back-first)
down_why() {
  if [ "$(cut -d' ' -f3- "$STATE/live-half" 2>/dev/null)" = "rollback failed" ]; then echo "the rollback failed"
  elif agent_down; then echo "its LaunchAgent isn't loaded"
  else echo "the relay still holds every connection"; fi
}
# What the next pass does about an unfinished live step (the half-done mark), for commit $1 (GitHub's main):
#   back-only   $1 is given up (failed): only the way back (V26)
#   back-first  the mark says the rollback failed, or sendy.gg's LaunchAgent isn't loaded, or the relay still holds
#               (sendy.gg is down), and no way back has failed since: the way back first, before any gate (D3), then
#               the commit's retry
#   forward     the commit is tried (once more), behind the deploy gap, a calm machine and the deploy slot
half_next() {
  if [ "$(cut -d' ' -f1 "$STATE/failed" 2>/dev/null || true)" = "$1" ]; then echo back-only
  elif [ ! -f "$STATE/back-at" ] && { [ "$(cut -d' ' -f3- "$STATE/live-half")" = "rollback failed" ] || agent_down || relay_holding; }; then echo back-first
  else echo forward; fi
}

case "${1:-}" in
  --status)
    git -C "$REPO" fetch --quiet origin "$BRANCH" 2>/dev/null || echo "(could not reach GitHub; showing the last fetch)"
    echo "live:    $(git -C "$LIVE" log -1 --format='%h %s' HEAD)"
    echo "GitHub:  $(git -C "$REPO" log -1 --format='%h %s' "origin/$BRANCH")"
    [ -f "$STATE/hold" ] && echo "held:    $(cat "$STATE/hold")"
    if [ -f "$STATE/live-half" ]; then
      echo "half:    $(cat "$STATE/live-half") (the last live step did not finish: sendy.gg may be down or part-way; the way back by hand: game/ops/update-live.sh --back)"
      # what the next pass does with the failed mark depends on whose it is (V27): GitHub's commit is given up (only the
      # way back is taken); the unfinished step's own commit, given up for a newer push, is not tried again; any other
      # is an old mark that changes nothing here
      if [ -f "$STATE/failed" ]; then
        f="$(cut -d' ' -f1 "$STATE/failed")"
        om="$(git -C "$REPO" rev-parse "origin/$BRANCH" 2>/dev/null || true)"
        if [ "$f" = "$om" ]; then echo "failed:  $(cat "$STATE/failed") (GitHub's commit, given up: each attempt now only takes the way back, until a server is up or a new push comes)"
        elif [ "$f" = "$(cut -d' ' -f1 "$STATE/live-half")" ]; then echo "failed:  $(cat "$STATE/failed") (the unfinished step's commit, given up: GitHub's $(short "$om") is tried next)"
        else echo "failed:  $(cat "$STATE/failed") (an older mark: not retried; it changes nothing about the unfinished step)"; fi
      fi
      # what the next pass does (D4: "tried" only when it will retry forward, behind the deploy gap)
      case "$(half_next "$(git -C "$REPO" rev-parse "origin/$BRANCH" 2>/dev/null || true)")" in
        back-only) echo "next:    the way back only (no build or tests), whatever the machine's load" ;;
        back-first) echo "next:    the way back first (sendy.gg looks down: $(down_why)), at once and whatever the machine's load; then the commit's retry" ;;
        forward)
          echo "next:    the commit is tried once more, behind the deploy gap, a calm machine and the deploy slot"
          [ -f "$STATE/attempt-at" ] && echo "tried:   $(date -u -r "$(cat "$STATE/attempt-at")" +%FT%TZ) (the end of the last attempt: the next one waits ${DEPLOY_MIN_GAP:-1800} s after it)"
          ;;
      esac
      [ -f "$STATE/back-at" ] && echo "back:    $(date -u -r "$(cat "$STATE/back-at")" +%FT%TZ) (the last way back that brought no server up: the next one waits ${DEPLOY_BACK_GAP:-300} s after it)"
    else
      [ -f "$STATE/failed" ] && echo "failed:  $(cat "$STATE/failed") (not retried; the next push is)"
      # a commit whose retry is still owed (its unfinished step was undone by the way back first: D3)
      if [ -f "$STATE/retry-of" ] && [ "$(cat "$STATE/retry-of")" = "$(git -C "$REPO" rev-parse "origin/$BRANCH" 2>/dev/null || true)" ]; then
        echo "retry:   $(short "$(cat "$STATE/retry-of")") is tried once more (the way back undid its unfinished live step), behind the deploy gap, a calm machine and the deploy slot"
        [ -f "$STATE/attempt-at" ] && echo "tried:   $(date -u -r "$(cat "$STATE/attempt-at")" +%FT%TZ) (the end of the last attempt: the retry waits ${DEPLOY_MIN_GAP:-1800} s after it)"
      fi
    fi
    [ -f "$STATE/deployed" ] && echo "last:    $(cat "$STATE/deployed")"
    if [ -f "$STATE/last-pass" ]; then
      ago=$((($(date +%s) - $(cat "$STATE/last-pass")) / 60))
      if [ "$ago" -ge 10 ] && [ ! -d "$STATE/run" ]; then echo "passes:  none for $ago minutes: launchd has not started the deployer (launchctl kickstart gui/$(id -u)/com.sendy.deploy)"
      else echo "passes:  the last one $ago minutes ago"; fi
    fi
    [ -d "$STATE/run" ] && echo "running: $(cat "$STATE/run/who" 2>/dev/null || echo "a pass") is in progress (pid $(cat "$STATE/run/pid" 2>/dev/null))"
    tail -5 "$LOGDIR/deploy.log" 2>/dev/null | sed 's/^/  /'
    exit 0
    ;;
  --hold)
    echo "${2:-held by hand} (since $(date -u +%FT%TZ))" >"$STATE/hold"
    note "held: $(cat "$STATE/hold")"
    echo "held: pushes still land on GitHub; nothing goes live until --release"
    exit 0
    ;;
  --release)
    rm -f "$STATE/hold"
    note "released"
    echo "released: the next pass deploys what GitHub's $BRANCH has"
    exit 0
    ;;
  --retry)
    if [ ! -f "$STATE/failed" ]; then echo "no commit is marked failed"; exit 0; fi
    note "retry asked for: $(cat "$STATE/failed")"
    rm -f "$STATE/failed"
    echo "the next pass tries it again, from the step it stopped at"
    exit 0
    ;;
  "") ;;
  *) echo "usage: game/ops/auto-deploy.sh [--status | --hold \"why\" | --release | --retry]" >&2; exit 2 ;;
esac

# Started by launchd: stay. One pass at a time as a child, then GitHub's newest copy of this script takes over for the
# next one (when it is there and bash can read it: a push that broke this script would otherwise stop every later pass,
# its own fix's too).
if [ "${XPC_SERVICE_NAME:-}" = com.sendy.deploy ] && [ -z "${SENDY_DEPLOY_ONE_PASS:-}" ]; then
  # (launchd gives a Background job, and everything it starts, next to no processor on a busy Mac: 8% of one core when
  # measured on 2026-12-13, so a 12 minute build took hours. A pass runs as an ordinary program instead, one that gives way
  # to sendy.gg's server and everything else: nice)
  as="$(command -v taskpolicy || true)"
  SENDY_DEPLOY_ONE_PASS=1 nice -n 10 ${as:+"$as" -a} /bin/bash "$0" || true
  sleep "${SENDY_DEPLOY_EVERY:-120}"
  if git -C "$REPO" show "origin/$BRANCH:game/ops/auto-deploy.sh" >"$STATE/pass.next" 2>/dev/null && [ -s "$STATE/pass.next" ] && /bin/bash -n "$STATE/pass.next" 2>/dev/null; then
    mv -f "$STATE/pass.next" "$STATE/pass.sh"
  else
    rm -f "$STATE/pass.next"
    [ -f "$STATE/pass.sh" ] && /bin/bash -n "$STATE/pass.sh" 2>/dev/null || exec /bin/bash "$0"
  fi
  exec /bin/bash "$STATE/pass.sh"
fi

# one pass at a time (a pass that died leaves its pid behind: a dead pid frees the lock)
if ! mkdir "$STATE/run" 2>/dev/null; then
  old="$(cat "$STATE/run/pid" 2>/dev/null || true)"
  if [ -n "$old" ] && kill -0 "$old" 2>/dev/null; then exit 0; fi
  rm -rf "$STATE/run"
  mkdir "$STATE/run"
  date +%s >"$STATE/last-pass" # (the pass that died was running until now, as far as anyone knows)
fi
echo $$ >"$STATE/run/pid"
trap 'date +%s >"$STATE/last-pass"; rm -rf "$STATE/run"' EXIT
# Passes come every 2 minutes. A long silence is said when it ends, so a commit that waited through it has its reason
# in the log: the Mac was off or asleep, or launchd held the job back.
if [ -f "$STATE/last-pass" ]; then
  quiet=$((($(date +%s) - $(cat "$STATE/last-pass")) / 60))
  [ "$quiet" -lt "${SENDY_DEPLOY_QUIET:-15}" ] || note "no pass ran for $quiet minutes before this one (the Mac was off or asleep, or launchd held the deployer back)"
fi
date +%s >"$STATE/last-pass"

# GitHub's main, in a few tries: this Mac's resolver now and then can't find github.com for a moment ("Could not
# resolve host: github.com" was every "could not fetch" line up to 2026-11-17), so a failed fetch is tried again
# after 5, 10 and 20 s (SENDY_FETCH_TRIES, SENDY_FETCH_WAIT) before the pass gives up until the next one. The log
# keeps what git said, on one line, with anything that looks like a credential masked.
masked() { tr '\n' ' ' | sed -E 's#://[^/@ ]+@#://***@#g; s#(gh[pousr]_|github_pat_)[A-Za-z0-9_]+#\1***#g; s/[[:space:]]+/ /g; s/^ //; s/ $//' | cut -c1-300; }
TRIES="${SENDY_FETCH_TRIES:-4}"
WAIT="${SENDY_FETCH_WAIT:-5}"
try=1
until said="$(GIT_TERMINAL_PROMPT=0 git -C "$REPO" fetch --quiet origin "$BRANCH" 2>&1)"; do
  if [ -z "${first:-}" ]; then first="$(printf '%s' "$said" | masked)"; fi
  if [ "$try" -ge "$TRIES" ]; then
    note "could not fetch origin/$BRANCH after $try tries (git: $(printf '%s' "$said" | masked)): trying again next pass"
    exit 0
  fi
  sleep $((WAIT * 2 ** (try - 1)))
  try=$((try + 1))
done
if [ "$try" -gt 1 ]; then note "fetched origin/$BRANCH on try $try (the first said: $first)"; fi
TARGET="$(git -C "$REPO" rev-parse "origin/$BRANCH")"
LIVE_SHA="$(git -C "$LIVE" rev-parse HEAD)"
# update-live.sh's live step left unfinished (its rollback failed, or a pass died in it): the live checkout's commit
# is not a finished deploy, so the pass goes on and tries again (T20), and says so once per state
HALF="$STATE/live-half"
IN_HALF=""
HALF_SHA=""
IS_RETRY=""
FAILED_TARGET=""
[ "$(cat "$STATE/failed" 2>/dev/null | cut -d' ' -f1)" = "$TARGET" ] && FAILED_TARGET=1
NEXT=""
if [ -f "$HALF" ]; then
  IN_HALF=1
  HALF_SHA="$(cut -d' ' -f1 "$HALF")"
  # this attempt is the commit's retry only when the unfinished step was its own: a newer push into another commit's
  # half-done state gets the first try and the one retry every commit gets (V27)
  [ "$HALF_SHA" = "$TARGET" ] && IS_RETRY=1
  NEXT="$(half_next "$TARGET")"
  if [ "$NEXT" = back-only ]; then what="taking the way back to the commit it started from (update-live.sh --back; $(short "$TARGET") is given up)"
  elif [ "$NEXT" = back-first ]; then what="taking the way back first (update-live.sh --back), then $(short "$TARGET") is tried${IS_RETRY:+ once more}"
  elif [ -n "$IS_RETRY" ]; then what="trying $(short "$TARGET") once more"
  else what="trying $(short "$TARGET"), a newer push (the unfinished step was $(short "$HALF_SHA")'s)"; fi
  [ "$(cat "$STATE/half-noted" 2>/dev/null)" = "$(cat "$HALF") $NEXT" ] || { note "the last live step did not finish ($(cat "$HALF")): sendy.gg may be down or part-way; $what"; echo "$(cat "$HALF") $NEXT" >"$STATE/half-noted"; }
else
  # a retry still owed: the way back first undid the commit's unfinished live step (D3), so its next attempt is its retry
  if [ -f "$STATE/retry-of" ]; then
    if [ "$(cat "$STATE/retry-of")" = "$TARGET" ]; then IS_RETRY=1; else rm -f "$STATE/retry-of"; fi
  fi
  [ "$TARGET" = "$LIVE_SHA" ] && exit 0
  [ -n "$FAILED_TARGET" ] && exit 0
fi
if [ -f "$STATE/hold" ]; then
  [ "$(cat "$STATE/held-at" 2>/dev/null)" = "$TARGET" ] || { note "held ($(cat "$STATE/hold")): $(short "$TARGET") waits"; echo "$TARGET" >"$STATE/held-at"; }
  exit 0
fi

GAP="${DEPLOY_MIN_GAP:-1800}"
BACK_GAP="${DEPLOY_BACK_GAP:-300}"
waiting() {
  [ "$(cat "$STATE/waiting" 2>/dev/null)" = "$TARGET $1" ] || { note "$(short "$TARGET") waits: $2"; echo "$TARGET $1" >"$STATE/waiting"; }
  exit 0
}
RUNLOG="$LOGDIR/$(short "$TARGET").log"
FORWARD=""
WENT_BACK=""
# an attempt's end: in the half-done state the next attempt is spaced from it (U28, V26: from its end, so an attempt
# that ran long on a busy machine is never followed by another at the next tick), and a way back that brought no
# server up spaces the next way back
end_attempt() {
  [ "${SENDY_DEPLOY_REHEARSE_ONLY:-}" = 1 ] && return 0
  # a forward attempt of a commit whose retry was owed has had its retry, whatever its end
  [ -z "$FORWARD" ] || rm -f "$STATE/retry-of"
  if [ -f "$HALF" ]; then
    [ -z "$FORWARD" ] || date +%s >"$STATE/attempt-at"
    [ -z "$WENT_BACK" ] || date +%s >"$STATE/back-at"
  elif [ -f "$STATE/retry-of" ]; then
    rm -f "$STATE/back-at" # (the retry is spaced from the last attempt's end, attempt-at, which stays)
  else
    rm -f "$STATE/attempt-at" "$STATE/back-at"
  fi
  return 0
}
# this attempt's part of RUNLOG (a retried commit appends to the same file): what it says about this attempt (the
# failed test files, update-live's own words) is read from its own section only (U16)
ATTEMPT_AT=0
begin_attempt() {
  ATTEMPT_AT=0
  [ -f "$RUNLOG" ] && ATTEMPT_AT="$(wc -c <"$RUNLOG" | tr -d ' ')"
  echo "== attempt $(date -u +%FT%TZ) $(short "$TARGET")${IN_HALF:+ (the last live step did not finish: $(cat "$HALF"))}$1" >>"$RUNLOG"
}
this_attempt() { tail -c +"$((ATTEMPT_AT + 1))" "$RUNLOG" 2>/dev/null || true; }
said_now() { this_attempt | grep '^update-live:' | tail -1 || true; }
# the one way back (update-live.sh --back: live-switch.sh puts back the commit the unfinished step started from, its
# artifacts/ and node_modules, and its server): no build, no tests, no rehearsal
back() {
  local rc=0 now
  WENT_BACK=1
  note "$1: taking the way back (update-live.sh --back: the commit the unfinished step started from and its server again; no build or tests)"
  {
    echo "== the way back"
    # the scripts only (no npm ci, no build): the build worktree at the target
    if [ ! -e "$BUILD/.git" ]; then git -C "$REPO" worktree add --detach "$BUILD" "$TARGET"; else git -C "$BUILD" checkout -q -f --detach "$TARGET"; fi
    SENDY_DEPLOY_PASS_PID=$$ SENDY_DEPLOY_STATE="$STATE" SENDY_LIVE_HALF="$HALF" "$BUILD/game/ops/update-live.sh" --back
  } >>"$RUNLOG" 2>&1 || rc=$?
  now="$(git -C "$LIVE" rev-parse HEAD 2>/dev/null || echo "?")"
  rm -f "$STATE/half-noted"
  if [ "$rc" = 0 ]; then
    if [ -n "$FAILED_TARGET" ]; then
      note "the way back: sendy.gg runs $(short "$now") again ($(said_now)); $(short "$TARGET") stays failed (not retried; the next push is)"
    else
      # the way back first (D3): the commit still has its retry (its own unfinished step was undone), or, a newer
      # push, its first try; either behind the usual gates
      [ -z "$IS_RETRY" ] || echo "$TARGET" >"$STATE/retry-of"
      note "the way back: sendy.gg runs $(short "$now") again ($(said_now)); $(short "$TARGET") is tried${IS_RETRY:+ once more} at a later pass, behind the deploy gap and a calm machine"
    fi
    exit 1
  fi
  if [ -n "$FAILED_TARGET" ]; then
    note "the way back did not bring a server up either ($(said_now)): sendy.gg may be down; the next pass takes it again at least $((BACK_GAP / 60)) minutes after this one (see $RUNLOG)"
  else
    note "the way back did not bring a server up either ($(said_now)): sendy.gg may be down; $(short "$TARGET")'s $( [ -n "$IS_RETRY" ] && echo retry || echo "first try") comes next, behind the deploy gap and a calm machine (see $RUNLOG)"
  fi
  exit 1
}
# A commit given up while the last live step is unfinished: only the way back, which builds and tests nothing, so it
# waits for no deploy gap, no calm machine and no deploy slot (V26: a down sendy.gg is not kept down by a busy Mac);
# only a way back that brought no server up spaces the next one (DEPLOY_BACK_GAP, default 5 minutes)
if [ -n "$IN_HALF" ] && [ "$NEXT" = back-only ] && [ "${SENDY_DEPLOY_REHEARSE_ONLY:-}" != 1 ]; then
  BACKED_AT="$(cat "$STATE/back-at" 2>/dev/null || echo 0)"
  [ $(($(date +%s) - BACKED_AT)) -ge "$BACK_GAP" ] || waiting back "the last way back was under $((BACK_GAP / 60)) minutes ago"
  rm -f "$STATE/waiting"
  trap 'end_attempt; date +%s >"$STATE/last-pass"; rm -rf "${STATE:?}/run"' EXIT
  begin_attempt " (the way back only)"
  back "$(short "$TARGET") is given up while the last live step is unfinished ($(cat "$HALF"))"
fi
# sendy.gg looks down (the rollback failed, or its LaunchAgent isn't loaded) and no way back has failed since: the way
# back first, before any gate (D3); the commit's own retry (or a newer push's first try) follows at a later pass,
# behind the usual gates. A way back that fails lets that retry go next (it may be the only way up).
if [ -n "$IN_HALF" ] && [ "$NEXT" = back-first ] && [ "${SENDY_DEPLOY_REHEARSE_ONLY:-}" != 1 ]; then
  rm -f "$STATE/waiting"
  trap 'end_attempt; date +%s >"$STATE/last-pass"; rm -rf "${STATE:?}/run"' EXIT
  begin_attempt " (the way back first)"
  back "sendy.gg looks down ($(down_why)) with the last live step unfinished ($(cat "$HALF"))"
fi
if ! git -C "$REPO" merge-base --is-ancestor "$LIVE_SHA" "$TARGET"; then
  [ "$(cat "$STATE/held-at" 2>/dev/null)" = "$TARGET" ] || { note "$(short "$TARGET") is not a fast-forward of live $(short "$LIVE_SHA") (main was rewritten): it waits for a person (game/ops/update-live.sh $(short "$TARGET"))"; echo "$TARGET" >"$STATE/held-at"; }
  exit 0
fi

# Spaced out, and only on a calm machine (owner, 2026-11-03: "space out the deploy to manage the load of the machine
# memory. No rush"): at least DEPLOY_MIN_GAP seconds after the last deploy (default 30 min), only while the 5-minute load
# average is under HEAVY_MAX_LOAD (default 36), and in its own slot beside the builders' heavy-job slots
# (~/.config/sendy-heavy). Otherwise the next tick tries again.
LAST="$(cat "$STATE/deployed-at" 2>/dev/null || echo 0)"
[ $(($(date +%s) - LAST)) -ge "$GAP" ] || waiting gap "the last deploy was under $((GAP / 60)) minutes ago"
# the half-done state retries, so it is spaced from the end of the last attempt too (U28, V26: a retry is never back
# to back)
TRIED="$(cat "$STATE/attempt-at" 2>/dev/null || echo 0)"
{ [ -z "$IN_HALF" ] && [ -z "$IS_RETRY" ]; } || [ $(($(date +%s) - TRIED)) -ge "$GAP" ] || waiting gap "the last attempt was under $((GAP / 60)) minutes ago"
HEAVY="$HOME/.config/sendy-heavy"
mkdir -p "$HEAVY"
LOAD="$(sysctl -n vm.loadavg | awk '{print int($3)}')"
[ "$LOAD" -lt "${HEAVY_MAX_LOAD:-36}" ] || waiting load "the machine is busy (load $LOAD)"
# the deployer's own slot, beside the builders' (a builder's long-lived test server holds one of theirs for hours:
# the load check above is what keeps a deploy from piling onto a busy machine)
p="$(cat "$HEAVY/deploy/pid" 2>/dev/null || true)" # || true: under set -e a missing file would end the pass
if [ -d "$HEAVY/deploy" ] && { [ -z "$p" ] || ! kill -0 "$p" 2>/dev/null; }; then rm -rf "$HEAVY/deploy"; fi
mkdir "$HEAVY/deploy" 2>/dev/null || waiting slot "another deploy holds the deploy slot"
echo $$ >"$HEAVY/deploy/pid"
FORWARD=1
trap 'end_attempt; date +%s >"$STATE/last-pass"; rm -rf "${STATE:?}/run" "${HEAVY:?}/deploy"' EXIT
rm -f "$STATE/waiting"
begin_attempt ""
note "deploying $(short "$TARGET") ($(git -C "$REPO" log -1 --format=%s "$TARGET")) over live $(short "$LIVE_SHA"); full output in $RUNLOG"
# failed <why> [<what live is left with>]: not deployed, and not tried again (the next push is). In the half-done state
# it was this commit's retry: the way back follows at once (U28)
failed() {
  [ "${SENDY_DEPLOY_REHEARSE_ONLY:-}" = 1 ] || echo "$TARGET $(date -u +%FT%TZ): $1" >"$STATE/failed"
  local left="the live world is unchanged"
  [ -f "$HALF" ] && left="the last live step still hasn't finished ($(cat "$HALF")): sendy.gg may be down or part-way"
  note "NOT deployed $(short "$TARGET"): $1 (${2:-$left}; see $RUNLOG)"
  if [ -f "$HALF" ] && [ "${SENDY_DEPLOY_REHEARSE_ONLY:-}" != 1 ]; then
    if [ -n "$IS_RETRY" ]; then back "$(short "$TARGET") failed on its retry"; else back "$(short "$TARGET") failed while $(short "$(cut -d' ' -f1 "$HALF")")'s live step was unfinished"; fi
  fi
  exit 1
}

{
  echo "== $(date -u +%FT%TZ) $(git -C "$REPO" log -1 --format='%h %s' "$TARGET")"
  if [ ! -e "$BUILD/.git" ]; then
    git -C "$REPO" worktree add --detach "$BUILD" "$TARGET"
  else
    git -C "$BUILD" checkout -q -f --detach "$TARGET"
    git -C "$BUILD" clean -fdq
  fi
  cd "$BUILD"
  LOCK_SUM="$(shasum -a 256 package-lock.json | cut -d' ' -f1)"
  if [ ! -d node_modules ] || [ "$(cat "$STATE/npm-lock" 2>/dev/null)" != "$LOCK_SUM" ]; then
    echo "== npm ci"
    npm ci --no-audit --no-fund
    echo "$LOCK_SUM" >"$STATE/npm-lock"
  fi
} >>"$RUNLOG" 2>&1 || failed "the build worktree or npm ci failed"

cd "$BUILD"
export NODE_OPTIONS=--max-old-space-size=12288
# The storage rule's checks (the server suites' storage-rule test, the contract suite's practice-upgrade) ask every
# replace lib/replace.json still has pending to carry a current recorded check (game/tools/storage-rule.mjs
# staleRecords) and never ask an applied one to pass again (V12). A replace the live save already applied (its
# world.json `replaced`) is never run on sendy.gg again, so a later commit that staled its record, or brought new
# storage into its closure, must still deploy: name the live save, for both suites.
LIVE_SAVE="$(plutil -extract EnvironmentVariables.SEND_GAME_SAVE raw -o - "$PUBLIC_PLIST" 2>/dev/null || true)"
[ -n "$LIVE_SAVE" ] && export STORAGE_RULE_APPLIED_FROM="$LIVE_SAVE/world.json"
# What this commit has already passed, over this live commit: a pass that was stopped part-way (a restart of the Mac, a
# hold), or one asked for again (--retry), doesn't run it twice. The first line names both commits; the rest are steps
# ("contracts", "server"), or the server test files still owed ("left <files>").
PROVED="$STATE/proved"
[ "$(head -1 "$PROVED" 2>/dev/null)" = "$TARGET $LIVE_SHA" ] || echo "$TARGET $LIVE_SHA" >"$PROVED"
proved() { grep -qx "$1" "$PROVED"; }
prove() { echo "$1" >>"$PROVED"; }
# the test files a run named as failing, read from where RUNLOG stood before it ($1)
at_now() { wc -c <"$RUNLOG" | tr -d ' '; }
failing_since() { tail -c +"$(($1 + 1))" "$RUNLOG" 2>/dev/null | grep -oE 'test at game/[^:]+\.test\.mjs' | sed 's/^test at //' | sort -u | tr '\n' ' ' | sed 's/ $//' || true; }
# calm: little else running (the 1-minute load) and macOS not short of memory (its pressure level, 1 is normal)
calm() { [ "$(sysctl -n vm.loadavg | awk '{print int($2)}')" -lt "${DEPLOY_CALM_LOAD:-10}" ] && [ "$(sysctl -n kern.memorystatus_vm_pressure_level 2>/dev/null || echo 1)" = 1 ]; }
wait_calm() {
  local until=$(($(date +%s) + ${DEPLOY_CALM_WAIT:-600}))
  while ! calm && [ "$(date +%s)" -lt "$until" ]; do sleep 15; done
}

# the contracts, a few files at a time (game/ops/contracts-build.mjs: what it built is kept as it goes, and its memory
# stays small beside the live server), then the plain build, which finds them built and writes the types
{
  echo "== build"
  if [ -f game/ops/contracts-build.mjs ]; then npx hardhat --build-profile production --no-typechain run --no-compile game/ops/contracts-build.mjs; fi &&
    npx hardhat build --build-profile production
} >>"$RUNLOG" 2>&1 || failed "the contracts did not build"
# the quick checks: files written from others (the README from the white paper, the features and the updates) that a
# push forgot. They read the build above. Once more on a failure, then it is real
QUICK_TESTS=()
for f in game/tools/test/readme-sync.test.mjs game/tools/test/about-sync.test.mjs; do [ ! -f "$f" ] || QUICK_TESTS+=("$f"); done
if [ "${#QUICK_TESTS[@]}" -gt 0 ]; then
  { echo "== quick checks"; node --test "${QUICK_TESTS[@]}" || node --test "${QUICK_TESTS[@]}"; } >>"$RUNLOG" 2>&1 ||
    failed "a quick check failed: $(this_attempt | grep -oE 'AssertionError \[ERR_ASSERTION\]: .*' | tail -1 | cut -d' ' -f3- | cut -c1-200)"
fi
# the contract suite (the heaviest step) runs when anything it tests changed since what is live
if git -C "$REPO" diff --quiet "$LIVE_SHA" "$TARGET" -- contracts lib test hardhat.config.ts package-lock.json; then
  echo "== contract tests: skipped (contracts, lib, test and the lockfile are the same as live $(short "$LIVE_SHA"))" >>"$RUNLOG"
elif proved contracts; then
  echo "== contract tests: skipped ($(short "$TARGET") passed them in an earlier pass)" >>"$RUNLOG"
else
  {
    echo "== contract tests"
    if [ -f game/ops/contracts-test.sh ]; then game/ops/contracts-test.sh; else npx hardhat test --build-profile production; fi
  } >>"$RUNLOG" 2>&1 || failed "contract tests failed"
  prove contracts
fi
# The server suites hold long timing tests (sockets, keepers, the bell) that time out when this Mac is busy with other
# work. So they run four files at a time, and a file that fails is run again on its own, SERVER_TRIES runs in all, the
# later ones once the Mac is calm (or DEPLOY_CALM_WAIT is over): a real failure fails every one and stops the pass; a
# file that only failed on a busy machine is named in the log. (c9e95eb, 2026-12-12: three files failed twice on a Mac
# out of memory and threw the whole try away; all three passed when it was calm.)
SERVER_TESTS=(game/meta/test/*.test.mjs game/sendrh/test/*.test.mjs game/tools/test/*.test.mjs game/gate/test/*.test.mjs)
SERVER_TRIES="${DEPLOY_SERVER_TRIES:-4}"
if proved server; then
  echo "== server tests: skipped ($(short "$TARGET") passed them in an earlier pass)" >>"$RUNLOG"
else
  LEFT="$(sed -n 's/^left //p' "$PROVED" | tail -1)"
  at="$(at_now)"
  if [ -n "$LEFT" ]; then
    echo "== server tests: only the files an earlier pass of $(short "$TARGET") left failing" >>"$RUNLOG"
  elif ! { echo "== server tests"; node --test --test-concurrency=4 "${SERVER_TESTS[@]}"; } >>"$RUNLOG" 2>&1; then
    LEFT="$(failing_since "$at")"
    [ -n "$LEFT" ] || failed "server tests failed"
  fi
  if [ -n "$LEFT" ]; then
    WAS="$LEFT"
    n=1
    while n=$((n + 1)); do
      at="$(at_now)"
      # shellcheck disable=SC2086
      if { echo "== server tests, the failed files again, one at a time (run $n of at most $SERVER_TRIES): $LEFT"; node --test --test-concurrency=1 $LEFT; } >>"$RUNLOG" 2>&1; then break; fi
      again="$(failing_since "$at")"
      [ -z "$again" ] || LEFT="$again"
      if [ "$n" -ge "$SERVER_TRIES" ]; then
        prove "left $LEFT"
        failed "server tests failed ($n times): $LEFT"
      fi
      wait_calm
    done
    note "$(short "$TARGET"): these server test files failed once and passed on their own (a busy machine): $WAS"
  fi
  prove server
fi
if [ "${SENDY_DEPLOY_REHEARSE_ONLY:-}" = 1 ]; then
  { echo "== update-live --rehearse-only"; "$BUILD/game/ops/update-live.sh" "$TARGET" --rehearse-only; } >>"$RUNLOG" 2>&1 || failed "the rehearsal stopped ($(said_now))"
  note "rehearsal only: $(short "$TARGET") passed every step; the live world was not touched"
  exit 0
fi
# update-live.sh's exit says what it left on sendy.gg (its header): 0 live; 1-2 nothing touched; 3 rolled back to what
# was live; 4 the rollback failed too (sendy.gg may be down: tried again on the next attempt); 5 live, but the public
# check failed. It runs inside this pass's run lock (SENDY_DEPLOY_PASS_PID) with this deployer's half-done mark.
UP=0
{ echo "== update-live"; SENDY_DEPLOY_PASS_PID=$$ SENDY_DEPLOY_STATE="$STATE" SENDY_LIVE_HALF="$HALF" "$BUILD/game/ops/update-live.sh" "$TARGET"; } >>"$RUNLOG" 2>&1 || UP=$?
said="$(said_now)"
# what the live checkout is at now (a rollback goes to the commit the half-done mark names, not always the one this
# pass started from: U16)
NOW_SHA="$(git -C "$LIVE" rev-parse HEAD 2>/dev/null || echo "?")"
case "$UP" in
  0 | 5) ;;
  3) failed "update-live stopped in its live step ($said)" "rolled back: sendy.gg runs $(short "$NOW_SHA") again; the live save keeps what the upgrade sent before it stopped" ;;
  4)
    rm -f "$STATE/half-noted" "$PROVED" # (its one retry runs every step again)
    if [ -n "$IS_RETRY" ]; then
      # its retry (the unfinished step was its own: V27) ended the same way: no more forward tries for this commit,
      # only the way back from now on (U28), at the next pass
      echo "$TARGET $(date -u +%FT%TZ): update-live stopped in its live step and could not roll back, twice" >"$STATE/failed"
      note "NOT deployed $(short "$TARGET"): its retry stopped in the live step and could not roll back either ($said): sendy.gg may be down; it is not tried again: the next pass takes the way back (see $RUNLOG)"
      exit 1
    fi
    note "NOT deployed $(short "$TARGET"): update-live stopped in its live step and could not roll back ($said): sendy.gg may be down; the next attempt (at least $((GAP / 60)) minutes from this one) tries it once more (see $RUNLOG)"
    exit 1
    ;;
  *) failed "update-live stopped ($said)" ;;
esac

rm -f "$STATE/failed" "$STATE/held-at" "$HALF" "$STATE/half-noted" "$STATE/attempt-at" "$PROVED"
date +%s >"$STATE/deployed-at"
echo "$(short "$TARGET") $(date -u +%FT%TZ) $(git -C "$REPO" log -1 --format=%s "$TARGET")" >"$STATE/deployed"
if [ "$UP" = 5 ]; then note "LIVE: $(short "$TARGET") is on sendy.gg, but the check through its public origin failed ($said)"; else note "LIVE: $(short "$TARGET") is on sendy.gg"; fi
