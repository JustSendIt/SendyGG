#!/bin/bash
# Step 3 of game/ops/update-live.sh, the part that touches sendy.gg, with no downtime. The new commit's server starts in
# a second live folder while the live one keeps serving, makes its slow start there (the imports and the artifacts:
# half a minute and more) and stands by for the save (game/save-lock.mjs). Then the handover: the relay in front
# (game/ops/relay.mjs, the tunnel's 127.0.0.1:4800) holds new connections, the live server finishes what is queued and
# stops, the new one replays the journal, runs the upgrade (asked once: <save>/deploy-upgrade-<commit>) and listens, and
# the relay passes every connection to it. Visitors wait a few seconds at most; nothing is refused. Open pages see the
# new build in /api/config and refresh onto it (js/engine/update.js).
#
# The two live folders (slots) are <live>-a and <live>-b (~/sendy-live-a, ~/sendy-live-b): git worktrees with their own
# artifacts/ and node_modules, each run by its own LaunchAgent (com.sendy.public.a, .b) on its own port (the relay's
# +1, +2). <live> (~/sendy-live) is a link to the live one. The installed plist (~/Library/LaunchAgents/
# com.sendy.public.plist) is always the live slot's, so it is the one launchd starts at login; the other one's waits in
# <slots>/com.sendy.public.<slot>.plist. The relay's own LaunchAgent (com.sendy.relay) runs ~/sendy-relay/relay.mjs
# under game/ops/relay.sb; ~/sendy-relay/backend names the live slot's port ("hold" during a handover).
#
# The first switch on a sendy.gg from before (one LaunchAgent, com.sendy.public, serving ~/sendy-live itself on 4800)
# sets all of this up on the way: the new server starts in <live>-b; at the handover the old server stops and the relay
# takes 4800 straight after it (connections in that moment are refused, that once); then ~/sendy-live moves to
# <live>-a and becomes the link.
#
#   game/ops/live-switch.sh <commit> <project>     (update-live.sh runs it after its rehearsal passed)
#   game/ops/live-switch.sh --back                  the one way back from a switch that did not finish (update-live.sh
#                                                   --back runs it): the server the switch started from, on its own
#                                                   folder, again; no build, tests or upgrade (U15, U28)
#
# What a failure leaves:
#   - before the handover (the next folder, or its server not standing by): nothing touched; the next server is
#     stopped (exit 1);
#   - in the handover or after it: the way back (T20): the new server stopped, the old one started again on its own
#     folder (never moved), the relay pointed back at it (exit 3). The live save keeps what the upgrade sent (every
#     transaction is journaled, and the next commit's upgrade carries on from there); it is never put back (a rollback
#     of the save would set the SendRH log walker's cursor ahead of the chain);
#   - a way back that brought no server up: exit 4 (sendy.gg may be down: game/ops/update-live.sh --back).
# SENDY_LIVE_HALF (when set; update-live.sh sets it to the deployer's ~/.config/sendy-deploy/live-half) holds
# "<commit> <old commit> <what>" from the moment the next server starts until the switch ends cleanly either way, and
# is kept when the way back failed (auto-deploy.sh then never takes the live checkout's commit for a finished deploy).
# A switch that finds one from before takes the way back first.
#
# Settings (environment), so all of it can be rehearsed away from sendy.gg (game/tools/test/update-live.test.mjs,
# live-fixture.mjs):
#   SENDY_LIVE           the live checkout (once the slots exist, a link to the live one)  (~/sendy-live)
#   SENDY_PUBLIC_PLIST   the live server's LaunchAgent plist, installed     (~/Library/LaunchAgents/com.sendy.public.plist)
#   SENDY_PUBLIC_LABEL   the launchd domain, as gui/<uid>/<label>           (gui/<uid>/com.sendy.public)
#   SENDY_RELAY_DIR      the relay's folder                                 (~/sendy-relay)
#   SENDY_RELAY_PLIST    the relay's LaunchAgent plist                      (~/Library/LaunchAgents/com.sendy.relay.plist)
#   SENDY_SLOTS          the other slot's plist and a switch's own record   (~/.config/sendy-deploy/slots)
#   LAUNCHCTL            the service manager                                (launchctl)
#   START_WAIT           seconds for the next server to stand by, and for a server to listen (600)
#   UPDATE_LIVE_INJECT   checkout | start | upgrade: a failure injected once the next folder is ready, at the
#                        handover, or once the new server listens. Refused unless the live checkout and the plists are
#                        all scratch ones: it exists for rehearsals only.
set -euo pipefail

BACK=0
if [ "${1:-}" = --back ]; then
  BACK=1
  SHA=""
  PROJECT=""
else
  SHA="${1:-}"
  PROJECT="${2:-}"
  [ -n "$SHA" ] && [ -d "$PROJECT" ] || { echo "usage: game/ops/live-switch.sh <commit> <project> | --back" >&2; exit 2; }
fi
INSTALLED_PLIST="$HOME/Library/LaunchAgents/com.sendy.public.plist"
INSTALLED_RELAY="$HOME/Library/LaunchAgents/com.sendy.relay.plist"
LIVE="${SENDY_LIVE:-$HOME/sendy-live}"
LIVE="${LIVE%/}"
PLIST="${SENDY_PUBLIC_PLIST:-$INSTALLED_PLIST}"
DOMAIN="${SENDY_PUBLIC_LABEL:-gui/$(id -u)/com.sendy.public}"
DOMAIN="${DOMAIN%/*}"
RELAY_DIR="${SENDY_RELAY_DIR:-$HOME/sendy-relay}"
RELAY_PLIST="${SENDY_RELAY_PLIST:-$INSTALLED_RELAY}"
SLOTS="${SENDY_SLOTS:-$HOME/.config/sendy-deploy/slots}"
LAUNCHCTL="${LAUNCHCTL:-launchctl}"
START_WAIT="${START_WAIT:-600}"
HALF="${SENDY_LIVE_HALF:-}"
INJECT="${UPDATE_LIVE_INJECT:-}"
NODE_BIN="${NODE_BIN:-$HOME/.nvm/versions/node/v24.21.0/bin/node}"
RELAY_LABEL=com.sendy.relay

say() { echo "[update-live $(date -u +%T)] $*"; }
real() { (cd "$1" 2>/dev/null && pwd -P) || echo "$1"; }
# a plist's value, or nothing (plutil says a missing key on stdout: never taken for a value)
px() {
  local v
  v="$(plutil -extract "$2" raw -o - "$1" 2>/dev/null)" || return 0
  printf '%s' "$v"
}
penv() { px "$1" "EnvironmentVariables.$2"; }

SCRATCH=1
[ "$(real "$LIVE")" = "$(real "$HOME/sendy-live")" ] && SCRATCH=0
if [ "$SCRATCH" = 1 ] && { [ "$RELAY_DIR" = "$HOME/sendy-relay" ] || [ "$RELAY_PLIST" = "$INSTALLED_RELAY" ] || [ "$SLOTS" = "$HOME/.config/sendy-deploy/slots" ] || [ "$PLIST" = "$INSTALLED_PLIST" ]; }; then
  echo "update-live: a scratch live checkout ($LIVE) takes scratch plists, relay and slots too (SENDY_PUBLIC_PLIST, SENDY_RELAY_DIR, SENDY_RELAY_PLIST, SENDY_SLOTS): nothing was touched" >&2
  exit 2
fi
if [ -n "$INJECT" ]; then
  case "$INJECT" in checkout | start | upgrade) ;; *) echo "update-live: UPDATE_LIVE_INJECT is checkout, start or upgrade" >&2; exit 2 ;; esac
  if [ "$SCRATCH" = 0 ] || [ "$PLIST" = "$INSTALLED_PLIST" ] || [ "$RELAY_PLIST" = "$INSTALLED_RELAY" ]; then
    echo "update-live: UPDATE_LIVE_INJECT is for rehearsals on a scratch live checkout and plist only" >&2
    exit 2
  fi
fi
injected() { [ "$INJECT" = "$1" ]; }

[ -d "$LIVE/.git" ] || [ -f "$LIVE/.git" ] || { echo "update-live: no live checkout at $LIVE" >&2; exit 2; }
[ -f "$PLIST" ] || { echo "update-live: no LaunchAgent plist at $PLIST" >&2; exit 2; }

slot_of() { case "$1" in com.sendy.public.a) echo a ;; com.sendy.public.b) echo b ;; *) echo "" ;; esac; }
other() { if [ "$1" = a ]; then echo b; else echo a; fi; }
ACT_LABEL="$(px "$PLIST" Label)"
ACT="$(slot_of "$ACT_LABEL")"
LEGACY=0
if [ -z "$ACT" ]; then
  LEGACY=1 # one LaunchAgent serving the live checkout itself on the front port: the slots are set up on the way
  FRONT="$(penv "$PLIST" PORT)"
else
  FRONT="$(penv "$RELAY_PLIST" RELAY_PORT)"
fi
[[ "$FRONT" =~ ^[0-9]{2,5}$ ]] || { echo "update-live: no front port (the relay's RELAY_PORT in $RELAY_PLIST, or a one-LaunchAgent plist's PORT): nothing was touched" >&2; exit 2; }
port_of() { if [ "$1" = a ]; then echo $((FRONT + 1)); else echo $((FRONT + 2)); fi; }
OLD_DIR="$(real "$(px "$PLIST" WorkingDirectory)")"
SAVE="$(penv "$PLIST" SEND_GAME_SAVE)"
[ -d "$SAVE" ] || { echo "update-live: the live save ($SAVE) isn't there: nothing was touched" >&2; exit 2; }
# the way back: the commit live is at, or, when an earlier switch never finished (SENDY_LIVE_HALF is still there), the
# commit that switch started from, the last one known to have run
LIVE_SHA="$(git -C "$OLD_DIR" rev-parse HEAD)"
EARLIER=0
if [ -n "$HALF" ] && [ -f "$HALF" ]; then
  EARLIER=1
  from="$(cut -d' ' -f2 "$HALF")"
  if git -C "$OLD_DIR" cat-file -e "$from^{commit}" 2>/dev/null; then
    LIVE_SHA="$(git -C "$OLD_DIR" rev-parse "$from")"
  elif [ "$BACK" = 1 ]; then
    echo "update-live: the half-done mark ($(cat "$HALF")) names $from as the way back, and the live checkout has no such commit: nothing was touched" >&2
    exit 2
  fi
  say "an earlier switch did not finish ($(cat "$HALF")): the way back is ${LIVE_SHA:0:7}"
fi
if [ "$BACK" = 1 ]; then
  [ "$EARLIER" = 1 ] || { echo "update-live: --back: no half-done mark${HALF:+ at $HALF}: no switch is unfinished, so there is no way back to take (nothing was touched)" >&2; exit 2; }
  SHA="$(cut -d' ' -f1 "$HALF")"
fi

loaded() { "$LAUNCHCTL" print "$DOMAIN/$1" >/dev/null 2>&1; }
# stops a LaunchAgent (launchd sends SIGTERM: the server mines what is queued and stops) and waits until it has
stop_job() {
  loaded "$1" || return 0
  "$LAUNCHCTL" bootout "$DOMAIN/$1" 2>/dev/null || true
  local i
  for i in $(seq 1 40); do loaded "$1" || return 0; sleep 1; done
  return 1
}
# loads a LaunchAgent and sees it start. Short of memory, launchd holds a background job's RunAtLoad start back (state
# "not running", no process, nothing in the log: 2026-12-13, 25 minutes of it): a job still not running 10 s on is
# started by name, which launchd doesn't hold back
start_job() { # LABEL PLIST
  "$LAUNCHCTL" bootstrap "$DOMAIN" "$2" || return 1
  local i
  for i in $(seq 1 "${NUDGE_AFTER:-10}"); do
    grep -q "state = running" <<<"$("$LAUNCHCTL" print "$DOMAIN/$1" 2>/dev/null)" && return 0
    sleep 1
  done
  say "launchd holds $1's start back: starting it by name"
  "$LAUNCHCTL" kickstart "$DOMAIN/$1" || true
}
# where a server log stands now: what a run logs from here on is after this line (public-run.sh starts a new log past
# 50 MB, and then everything from here on is in the new one)
mark() {
  local m=0 f="$1/server.log"
  if [ -f "$f" ]; then
    m="$(wc -l <"$f" | tr -d ' ')"
    [ "$(stat -f %z "$f")" -gt 52428800 ] && m=0
  fi
  echo "$m"
}
# the log since mark $2 (into a variable, never a pipe: with pipefail, a reader that stops early would fail the writer)
since() { tail -n +"$(($2 + 1))" "$1/server.log" 2>/dev/null || true; }
has() { grep -q -- "$2" <<<"$1"; }
# waits until log folder $1 says (since mark $2) one of the words after them: prints the one it said, or STOPPED (the
# server refused the save), or nothing (START_WAIT ran out); true only for one of the words
wait_log() {
  local logs="$1" m="$2" i now w
  shift 2
  for i in $(seq 1 "$START_WAIT"); do
    now="$(since "$logs" "$m")"
    has "$now" "STOPPED" && { echo STOPPED; return 1; }
    for w in "$@"; do has "$now" "$w" && { echo "$w"; return 0; }; done
    sleep 1
  done
  return 1
}
base_of() { local v="${1%-a}"; echo "${v%-b}"; }
# the plist of slot $3 (folder $4, port $5) made from plist $1, written to $2 (never with PRACTICE_UPGRADE: a deploy's
# upgrade is a one-time ask in the save, deploy-upgrade-<commit>, so a restart never runs it again)
slot_plist() {
  local from="$1" to="$2" slot="$3" dir="$4" port="$5" k v
  mkdir -p "$(dirname "$to")"
  cp "$from" "$to.tmp"
  plutil -replace Label -string "com.sendy.public.$slot" "$to.tmp"
  plutil -replace ProgramArguments -json "[\"/bin/bash\",\"$dir/game/ops/public-run.sh\"]" "$to.tmp"
  plutil -replace WorkingDirectory -string "$dir" "$to.tmp"
  plutil -replace EnvironmentVariables.PORT -string "$port" "$to.tmp"
  plutil -replace EnvironmentVariables.FRONT_PORT -string "$FRONT" "$to.tmp"
  # (an app's priority: a "Standard" service waits behind every test, render and browser tab on this Mac, and on a busy
  # one a match's clock then came up to 97 ms late, not 4)
  plutil -replace ProcessType -string Interactive "$to.tmp"
  for k in PUBLIC_LOGS PUBLIC_TMP; do
    v="$(penv "$from" "$k")"
    [ -z "$v" ] || plutil -replace "EnvironmentVariables.$k" -string "$(base_of "$v")-$slot" "$to.tmp"
  done
  for k in StandardOutPath StandardErrorPath; do
    v="$(px "$from" "$k")"
    [ -z "$v" ] || plutil -replace "$k" -string "$(base_of "$(dirname "$v")")-$slot/$(basename "$v")" "$to.tmp"
  done
  plutil -remove EnvironmentVariables.PRACTICE_UPGRADE "$to.tmp" >/dev/null 2>&1 || true
  mv "$to.tmp" "$to"
}
# a plist's own folders, made before launchd starts it (it opens StandardOutPath before the program runs)
make_dirs() {
  local k v
  for k in EnvironmentVariables.PUBLIC_LOGS EnvironmentVariables.PUBLIC_TMP; do
    v="$(px "$1" "$k")"
    [ -z "$v" ] || { mkdir -p "$v" && chmod 700 "$v"; }
  done
  v="$(px "$1" StandardOutPath)"
  [ -z "$v" ] || mkdir -p "$(dirname "$v")"
}
# the relay's files and LaunchAgent (the first switch): the new build's relay, backend "hold", not started yet. Its plist
# waits in the slots folder until the switch has finished (only then is it one launchd starts at login: a restart
# part-way through comes back to the old server on the front port, as before)
STAGED_RELAY="$SLOTS/$RELAY_LABEL.plist"
install_relay() {
  mkdir -p "$RELAY_DIR"
  chmod 700 "$RELAY_DIR"
  cp "$PROJECT/game/ops/relay.mjs" "$PROJECT/game/ops/relay.sb" "$RELAY_DIR/"
  echo hold >"$RELAY_DIR/backend"
  local rd nb np
  rd="$(real "$RELAY_DIR")"
  nb="$(real "$(dirname "$NODE_BIN")")/$(basename "$NODE_BIN")"
  np="$(dirname "$(dirname "$nb")")"
  cat >"$STAGED_RELAY.tmp" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>$RELAY_LABEL</string>
<key>ProgramArguments</key><array>
<string>/usr/bin/sandbox-exec</string><string>-f</string><string>$rd/relay.sb</string>
<string>-D</string><string>NODE_BIN=$nb</string><string>-D</string><string>NODE_PREFIX=$np</string>
<string>-D</string><string>RELAY_DIR=$rd</string><string>-D</string><string>PORT=$FRONT</string>
<string>-D</string><string>SLOT_A=$(port_of a)</string><string>-D</string><string>SLOT_B=$(port_of b)</string>
<string>$nb</string><string>$rd/relay.mjs</string>
</array>
<key>EnvironmentVariables</key><dict>
<key>RELAY_PORT</key><string>$FRONT</string>
<key>RELAY_BACKEND_FILE</key><string>$rd/backend</string>
</dict>
<key>WorkingDirectory</key><string>$rd</string>
<key>RunAtLoad</key><true/>
<key>KeepAlive</key><true/>
<key>ThrottleInterval</key><integer>2</integer>
<key>ProcessType</key><string>Interactive</string>
<key>StandardOutPath</key><string>$rd/relay.log</string>
<key>StandardErrorPath</key><string>$rd/relay.log</string>
</dict></plist>
EOF
  plutil -lint "$STAGED_RELAY.tmp" >/dev/null
  mv "$STAGED_RELAY.tmp" "$STAGED_RELAY"
}
# the live server's lock on the save, when it has none (a server from before game/save-lock.mjs takes none): written for
# it, its pid and this Mac's boot, so the next server stands by instead of taking the save beside it
lock_for_live() {
  local f="$SAVE/server.lock" pid boot held
  held="$(cut -d' ' -f1 "$f" 2>/dev/null || true)"
  [[ "$held" =~ ^[0-9]+$ ]] && kill -0 "$held" 2>/dev/null && return 0
  pid="$("$LAUNCHCTL" print "$DOMAIN/$ACT_LABEL" 2>/dev/null | awk '$1 == "pid" && $2 == "=" { print $3; exit }')"
  [[ "$pid" =~ ^[0-9]+$ ]] || return 0 # (not running: nobody has the save)
  boot="$(sysctl -n kern.boottime 2>/dev/null | sed -n 's/^{ sec = \([0-9]*\),.*/\1/p')" # ("{ sec = N, usec = M } ...")
  printf '%s %s\n' "$pid" "$boot" >"$f.tmp" && mv "$f.tmp" "$f"
  say "the live server ($pid) had no lock on the save: written for it (this Mac's boot: $boot)"
}
# a switch's own record (for its way back): what it started from
record() { printf '%s=%s\n' LEGACY "$LEGACY" NEXT_LABEL "$1" NEXT_DIR "$2" >"$SLOTS/switch"; }
recorded() { sed -n "s/^$1=//p" "$SLOTS/switch" 2>/dev/null | head -1; }

STAGE=before
WHY=""
half() { [ -z "$HALF" ] || echo "$SHA $LIVE_SHA $1" >"$HALF"; }
done_half() { [ -z "$HALF" ] || rm -f "$HALF"; }

# the way back itself: the server the switch started from, on its own folder, serving again behind the relay (or, for
# a switch from the one-LaunchAgent sendy.gg, on the front port again, the relay gone); true when it listens (the
# half-done mark is then gone)
way_back() {
  half "rolling back"
  local was="$SLOTS/was.plist" legacy next_label was_label was_dir was_port logs m
  [ -z "$SHA" ] || rm -f "$SAVE/deploy-upgrade-$SHA" # (the new commit's ask, if its server never got to it)
  mkdir -p "$SLOTS"
  if [ -f "$SLOTS/switch" ] && [ -f "$was" ]; then
    legacy="$(recorded LEGACY)"
    next_label="$(recorded NEXT_LABEL)"
  else
    # a mark with no record (an older switch's, or one written by hand): the installed plist is the one to bring back
    cp "$PLIST" "$was"
    legacy="$LEGACY"
    if [ "$legacy" = 1 ]; then next_label=com.sendy.public.b; else next_label="com.sendy.public.$(other "$ACT")"; fi
  fi
  was_label="$(px "$was" Label)"
  was_dir="$(px "$was" WorkingDirectory)"
  was_port="$(penv "$was" PORT)"
  [ "$legacy" = 1 ] || echo hold >"$RELAY_DIR/backend"
  stop_job "$next_label" || say "$next_label did not stop in 40 s; going on"
  if [ "$legacy" = 1 ]; then
    # its server takes the front port again: the relay goes, and ~/sendy-live is its own folder again
    stop_job "$RELAY_LABEL" || say "the relay did not stop in 40 s; going on"
    rm -f "$RELAY_PLIST" "$STAGED_RELAY"
    if [ -L "$LIVE" ] && [ -d "$LIVE-a" ]; then
      rm -f "$LIVE"
      git -C "$LIVE-a" worktree move "$LIVE-a" "$LIVE" 2>/dev/null || mv "$LIVE-a" "$LIVE"
    fi
  fi
  local ok=1
  # (a slot's folder never moves; this puts back a folder an older switch moved)
  git -C "$was_dir" checkout -q -f --detach "$LIVE_SHA" || ok=0
  [ "$was" -ef "$PLIST" ] || cp "$was" "$PLIST" || ok=0
  if [ "$ok" = 1 ] && ! loaded "$was_label"; then
    logs="$(penv "$was" PUBLIC_LOGS)"
    make_dirs "$was"
    m="$(mark "$logs")"
    start_job "$was_label" "$was" || ok=0
    [ "$ok" = 1 ] && { wait_log "$logs" "$m" "is running at" >/dev/null || ok=0; }
  fi
  if [ "$ok" = 1 ]; then
    if [ "$legacy" != 1 ]; then
      echo "$was_port" >"$RELAY_DIR/backend"
      ln -sfn "$was_dir" "$LIVE"
    fi
    rm -f "$SLOTS/switch" "$was"
    done_half
    return 0
  fi
  half "rollback failed"
  return 1
}
# what a person does when even the way back did not bring a server up (the one way back: U15)
# (D5: run from this script's own checkout, the new build's: ~/sendy-build when the deployer ran the switch, never
# ~/sendy-live, whose older commit may have no --back at all)
OPS_HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
STILL_DOWN="sendy.gg may be down: read $(penv "$PLIST" PUBLIC_LOGS)/server.log; then the one way back is $OPS_HERE/update-live.sh --back (this checkout's, the new build's: ~/sendy-live's older commit may have no --back; the old commit and its server again: no build, tests or upgrade; once it works the commit is marked failed, so a --release deploys only a newer push), after game/ops/auto-deploy.sh --hold if the deployer is still retrying"

rollback() {
  set +e
  trap - EXIT
  local why="${WHY:-the switch stopped (exit $1)}"
  say "rolling back to ${LIVE_SHA:0:7}: $why"
  if way_back; then
    say "rolled back: ${LIVE_SHA:0:7}'s server listens again"
    echo "update-live: $why; rolled back: sendy.gg runs ${LIVE_SHA:0:7} again, and the live save keeps what the upgrade sent before it stopped (journaled: the next deploy of a later commit carries on from there)" >&2
    exit 3
  fi
  echo "update-live: $why; the rollback to ${LIVE_SHA:0:7} did not bring a server up (live checkout at $(git -C "$LIVE" rev-parse --short HEAD 2>/dev/null)): $STILL_DOWN" >&2
  exit 4
}
# before the handover nothing live was touched: only the next server goes
untouched() {
  set +e
  trap - EXIT
  local why="${WHY:-the switch stopped (exit $1)}"
  stop_job "${NXT_LABEL:-}" >/dev/null 2>&1
  rm -f "$SLOTS/switch" "$SLOTS/was.plist" "$SAVE/deploy-upgrade-$SHA"
  done_half
  echo "update-live: $why; nothing was touched: sendy.gg runs ${LIVE_SHA:0:7} as before" >&2
  exit 1
}
on_exit() {
  local rc=$?
  case "$STAGE" in
    before | done) exit "$rc" ;;
    preparing | warming) untouched "$rc" ;;
    *) rollback "$rc" ;;
  esac
}
trap on_exit EXIT
trap 'WHY="${WHY:-update-live was stopped by a signal}"; exit 143' TERM INT HUP
stopped() {
  WHY="$1"
  exit 1
}

# --back: only the way back (an earlier switch's mark says where to), never a switch forward
if [ "$BACK" = 1 ]; then
  trap - EXIT
  trap 'exit 143' TERM INT HUP # stopped part-way, it leaves its mark ("rolling back"): --back again takes it up
  say "the way back from an unfinished switch to ${SHA:0:7}: ${LIVE_SHA:0:7} and its server again (no build, tests or upgrade)"
  if way_back; then
    say "back: ${LIVE_SHA:0:7}'s server listens again"
    echo "update-live: the way back: sendy.gg runs ${LIVE_SHA:0:7} again (the unfinished switch to ${SHA:0:7} is undone; the live save keeps what its upgrade sent, journaled)" >&2
    exit 0
  fi
  echo "update-live: the way back to ${LIVE_SHA:0:7} did not bring a server up either (live checkout at $(git -C "$LIVE" rev-parse --short HEAD 2>/dev/null)): $STILL_DOWN" >&2
  exit 4
fi

# an earlier switch left unfinished: its way back first, then this one from where that leaves sendy.gg
if [ "$EARLIER" = 1 ]; then
  trap - EXIT
  if ! way_back; then
    echo "update-live: an earlier switch did not finish, and its way back to ${LIVE_SHA:0:7} did not bring a server up: $STILL_DOWN" >&2
    exit 4
  fi
  say "the earlier switch is undone: ${LIVE_SHA:0:7} serves; now ${SHA:0:7}"
  exec /bin/bash "${BASH_SOURCE[0]}" "$SHA" "$PROJECT"
fi

if [ "$LEGACY" = 1 ]; then NXT=b; else NXT="$(other "$ACT")"; fi
OLD_PORT="$(penv "$PLIST" PORT)"
NXT_DIR="$LIVE-$NXT"
NXT_LABEL="com.sendy.public.$NXT"
NXT_PORT="$(port_of "$NXT")"
NXT_PLIST="$SLOTS/$NXT_LABEL.plist"
mkdir -p "$SLOTS"
chmod 700 "$SLOTS"

# 1. the next folder, at the new commit (nothing live is touched: the live server keeps serving from its own folder)
STAGE=preparing
cp "$PLIST" "$SLOTS/was.plist"
record "$NXT_LABEL" "$NXT_DIR"
stop_job "$NXT_LABEL" || stopped "an earlier start of $NXT_LABEL did not stop in 40 s"
say "preparing $NXT_DIR at ${SHA:0:7} (${LIVE_SHA:0:7} keeps serving)"
PREV=""
if [ -e "$NXT_DIR/.git" ]; then
  PREV="$(git -C "$NXT_DIR" rev-parse HEAD 2>/dev/null || true)"
  git -C "$NXT_DIR" checkout -q -f --detach "$SHA" || stopped "$NXT_DIR could not move to ${SHA:0:7}"
else
  rm -rf "$NXT_DIR"
  git -C "$OLD_DIR" worktree prune
  git -C "$OLD_DIR" worktree add -q --detach "$NXT_DIR" "$SHA" || stopped "$NXT_DIR could not be made (git worktree add)"
fi
# artifacts/ and node_modules: the project's, cloned in when they differ from what this folder had (or it had none)
fresh() {
  local d="$1"
  shift
  [ -d "$NXT_DIR/$d" ] && [ -n "$PREV" ] && git -C "$PROJECT" diff --quiet "$PREV" "$SHA" -- "$@" 2>/dev/null && return 1
  return 0
}
take() {
  rm -rf "$NXT_DIR/$1.new"
  cp -cR "$PROJECT/$1" "$NXT_DIR/$1.new" && rm -rf "$NXT_DIR/$1" && mv "$NXT_DIR/$1.new" "$NXT_DIR/$1"
}
if fresh artifacts contracts hardhat.config.ts; then
  say "cloning artifacts/ into $NXT_DIR"
  take artifacts || stopped "artifacts/ could not be cloned into $NXT_DIR"
fi
if fresh node_modules package-lock.json; then
  say "cloning node_modules into $NXT_DIR"
  take node_modules || stopped "node_modules could not be cloned into $NXT_DIR"
fi
echo "$SHA" >"$NXT_DIR/game/.build" # (the build /api/config names: open pages refresh onto it)
# the About page's What's new: every change this build ships, from its own history (game/tools/shipped.mjs); an older
# build without the tool shows the rest of the log, and the list is never a reason to stop a deploy
rm -f "$NXT_DIR/game/public/meta/shipped.json"
if [ -f "$NXT_DIR/game/tools/shipped.mjs" ] && ! node "$NXT_DIR/game/tools/shipped.mjs" "$NXT_DIR" >/dev/null 2>&1; then
  say "What's new: this build's changes could not be listed (the About page shows the rest of its log)"
fi
# what the live folder holds that git doesn't: the SendRH.com client (gate/config.mjs reads it beside the code)
if [ -d "$OLD_DIR/game/.public-connect" ]; then
  rm -rf "$NXT_DIR/game/.public-connect"
  cp -Rp "$OLD_DIR/game/.public-connect" "$NXT_DIR/game/" || stopped "game/.public-connect could not be copied into $NXT_DIR"
fi
injected checkout && stopped "a failure injected once the next folder was ready (UPDATE_LIVE_INJECT)"
slot_plist "$PLIST" "$NXT_PLIST" "$NXT" "$NXT_DIR" "$NXT_PORT"
NXT_LOGS="$(penv "$NXT_PLIST" PUBLIC_LOGS)"
make_dirs "$NXT_PLIST"

# 2. its server, beside the live one: the slow start while the live one serves, then it stands by for the save
STAGE=warming
half "warming"
lock_for_live
echo all >"$SAVE/deploy-upgrade-$SHA" # (the upgrade, once, as the new server takes the save: server.mjs upgradePractice)
chmod 600 "$SAVE/deploy-upgrade-$SHA"
M="$(mark "$NXT_LOGS")"
say "starting ${SHA:0:7}'s server beside the live one ($NXT_LABEL, 127.0.0.1:$NXT_PORT): it makes its slow start, then stands by for the save"
start_job "$NXT_LABEL" "$NXT_PLIST" || stopped "the next server's LaunchAgent would not load"
GOT="$(wait_log "$NXT_LOGS" "$M" "standing by" "is running at")" || true
case "$GOT" in
  "standing by") say "it stands by: the handover" ;;
  "is running at")
    loaded "$ACT_LABEL" && stopped "the next server took the save while ${LIVE_SHA:0:7}'s still ran"
    say "it took the save at once (no server had it): the handover" ;;
  STOPPED) stopped "the next server refused the save (STOPPED)" ;;
  *) stopped "the next server did not get as far as standing by within $START_WAIT s" ;;
esac

# 3. the handover: the relay holds new connections, the live server stops, the new one takes the save and listens
STAGE=handover
half "handing over"
if [ "$LEGACY" = 1 ]; then
  say "the relay goes in front (game/ops/relay.mjs on 127.0.0.1:$FRONT), from now on"
  install_relay
else
  echo hold >"$RELAY_DIR/backend"
fi
say "the relay holds new connections; ${LIVE_SHA:0:7}'s server mines what is queued and stops"
stop_job "$ACT_LABEL" || stopped "${LIVE_SHA:0:7}'s server did not stop in 40 s"
if [ "$LEGACY" = 1 ]; then
  start_job "$RELAY_LABEL" "$STAGED_RELAY" || stopped "the relay's LaunchAgent would not load"
fi
injected start && stopped "a failure injected at the handover (UPDATE_LIVE_INJECT)"
GOT="$(wait_log "$NXT_LOGS" "$M" "is running at")" || true
[ "$GOT" = STOPPED ] && stopped "the new server refused the save (STOPPED)"
[ "$GOT" = "is running at" ] || stopped "the new server did not take the save over and listen within $START_WAIT s"
NEW="$(since "$NXT_LOGS" "$M")"
grep -E "standing by|upgrade|restored|WARNING|index cursor reset" <<<"$NEW" | sed 's/^/  /' || true
has "$NEW" "upgrade stopped" && stopped "the live upgrade stopped part-way ($(grep "upgrade stopped" <<<"$NEW" | tail -1 | cut -c1-300))"
echo "$NXT_PORT" >"$RELAY_DIR/backend"
say "the relay passes connections to ${SHA:0:7}'s server (127.0.0.1:$NXT_PORT)"
injected upgrade && stopped "a failure injected once the new server listened (UPDATE_LIVE_INJECT)"

# 4. the new slot is the live one: its plist installed (launchd's at login), the old one's kept for the next switch,
#    ~/sendy-live the link to it
STAGE=finishing
half "finishing"
slot_plist "$NXT_PLIST" "$PLIST.next" "$NXT" "$NXT_DIR" "$NXT_PORT"
if [ "$LEGACY" = 1 ]; then
  mkdir -p "$(dirname "$RELAY_PLIST")"
  mv -f "$STAGED_RELAY" "$RELAY_PLIST"
  slot_plist "$SLOTS/was.plist" "$SLOTS/com.sendy.public.a.plist" a "$LIVE-a" "$(port_of a)"
  if [ ! -L "$LIVE" ]; then
    git -C "$LIVE" worktree move "$LIVE" "$LIVE-a" 2>/dev/null || mv "$LIVE" "$LIVE-a" || stopped "$LIVE could not move to $LIVE-a"
  fi
else
  slot_plist "$SLOTS/was.plist" "$SLOTS/$ACT_LABEL.plist" "$ACT" "$OLD_DIR" "$OLD_PORT"
fi
ln -sfn "$NXT_DIR" "$LIVE"
mv -f "$PLIST.next" "$PLIST"
rm -f "$NXT_PLIST"
STAGE=done
done_half
rm -f "$SLOTS/switch" "$SLOTS/was.plist"
# the relay's own code, when this build changed it: restarted (open connections drop once; pages reconnect)
if [ "$LEGACY" = 0 ] && { ! cmp -s "$PROJECT/game/ops/relay.mjs" "$RELAY_DIR/relay.mjs" || ! cmp -s "$PROJECT/game/ops/relay.sb" "$RELAY_DIR/relay.sb"; }; then
  cp "$PROJECT/game/ops/relay.mjs" "$PROJECT/game/ops/relay.sb" "$RELAY_DIR/"
  "$LAUNCHCTL" kickstart -k "$DOMAIN/$RELAY_LABEL" || say "the relay's restart failed: it runs its old code until it restarts"
  say "the relay's code changed: restarted on it"
fi
say "the live checkout is at ${SHA:0:7} ($NXT_DIR, 127.0.0.1:$NXT_PORT behind the relay) and its server listens; ${LIVE_SHA:0:7}'s folder waits as the next switch's"
