#!/bin/bash
# Runs the public game server (node game/server.mjs in public mode) under the sandbox
# game/ops/public.sb, with a clean environment. game/ops/README.md has the whole story.
#
#   game/ops/public-run.sh              run it in the foreground (logs go to the log folder)
#   game/ops/public-run.sh --console    the same, logging to this terminal instead
#   PORT=4996 game/ops/public-run.sh --check
#                                       instead of the server, run game/ops/sandbox-check.mjs under the
#                                       same sandbox: it tries to get out and prints what happened (use a
#                                       free PORT: it listens there for a moment)
#
# The LaunchAgent (game/ops/com.sendy.public.plist) runs it the first way. Stop it with Ctrl-C,
# `launchctl bootout gui/$(id -u)/com.sendy.public` for the LaunchAgent, or
# `kill $(cat <log folder>/server.pid)`.
#
# Settings (environment; the defaults are the go-live ones):
#   PUBLIC_ORIGIN   https://sendy.gg
#   PORT            4800
#   SEND_GAME_SAVE  game/.public-save
#   PUBLIC_LOGS     game/.public-logs     (server.log, server.pid)
#   PUBLIC_TMP      game/.public-tmp      (the server's TMPDIR)
#   SEND_TESTNET_STATE  game/.public-testnet  (its own testnet SendRH store; this machine's own game
#                   keeps game/.testnet, which the sandbox then hides: README, "The testnet at go-live")
#   NODE_BIN        the node this was set up with (launchd has no nvm on its PATH)
#   NPC_BRAIN       offline
#   PUBLIC_ONLY     1: nothing on this machine reaches the server as "this machine's page"
# HOST is always 127.0.0.1 here: the tunnel on this machine is the only way in.
# Passed through when set: ANTHROPIC_API_KEY, SEND_TESTNET_RPC/_EXPLORER/_DIR, TRUST_PROXY, META_*,
# NPC_*, PARTY_*, game/PUBLIC.md's limits (PUBLIC_EMAIL, PUBLIC_PRACTICE, PUBLIC_SOCKETS_PER_IP, PRACTICE_*,
# CAST_*, RPC_*, SAVE_*, SENDLINGS_KEEPER_*: the Sendlings keeper's day limits), NODE_OPTIONS when it only
# sizes the heap (--max-old-space-size=N), and SEND_MEMORY_LOG_MS when it is a number (the heap's peaks in the log:
# game/server.mjs; for measuring an upgrade and a restart, G3 of round 4).
# Nothing else from the calling environment reaches the server.
set -euo pipefail

OPS="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
GAME="$(dirname "$OPS")"
PROJECT="$(dirname "$GAME")"

NODE_BIN="${NODE_BIN:-$HOME/.nvm/versions/node/v24.21.0/bin/node}"
PORT="${PORT:-4800}"
SAVE="${SEND_GAME_SAVE:-$GAME/.public-save}"
LOGS="${PUBLIC_LOGS:-$GAME/.public-logs}"
TMP="${PUBLIC_TMP:-$GAME/.public-tmp}"
TESTNET_STATE="${SEND_TESTNET_STATE:-$GAME/.public-testnet}"
ORIGIN="${PUBLIC_ORIGIN:-https://sendy.gg}"
HOME_DIR="$(cd ~ && pwd -P)"

fail() { echo "public-run: $*" >&2; exit 1; }
[[ "$PORT" =~ ^[0-9]{2,5}$ ]] || fail "PORT must be a number"
[ "$PORT" != 4747 ] || fail "4747 is this machine's own game: pick another port"
[ -x "$NODE_BIN" ] || fail "no node at $NODE_BIN (set NODE_BIN)"
NODE_BIN="$(cd "$(dirname "$NODE_BIN")" && pwd -P)/$(basename "$NODE_BIN")"
NODE_PREFIX="$(dirname "$(dirname "$NODE_BIN")")"

# the folders the sandbox lets the server write: made here, this user's only
for d in "$SAVE" "$LOGS" "$TMP"; do
  mkdir -p "$d"
  chmod 700 "$d"
done
SAVE="$(cd "$SAVE" && pwd -P)"
LOGS="$(cd "$LOGS" && pwd -P)"
TMP="$(cd "$TMP" && pwd -P)"
mkdir -p "$TESTNET_STATE" && chmod 700 "$TESTNET_STATE"
TESTNET_STATE="$(cd "$TESTNET_STATE" && pwd -P)"
case "$SAVE" in "$PROJECT/game/.save" | "$PROJECT/game/.save"*) fail "SEND_GAME_SAVE must not be this machine's own save ($SAVE)" ;; esac

MODE="${1:-}"
case "$MODE" in "" | --console | --check) ;; *) fail "unknown option $MODE" ;; esac
if [ -z "$MODE" ]; then
  # one old log is kept: past 50 MB the log starts again at the next start
  if [ -f "$LOGS/server.log" ] && [ "$(stat -f %z "$LOGS/server.log")" -gt 52428800 ]; then mv -f "$LOGS/server.log" "$LOGS/server.log.1"; fi
  exec >>"$LOGS/server.log" 2>&1
fi
if [ "$MODE" != --check ]; then
  echo "[public-run $(date -u +%FT%TZ)] starting on 127.0.0.1:$PORT for $ORIGIN (sandbox: game/ops/public.sb)"
  echo $$ >"$LOGS/server.pid"
fi

# a clean environment: only what the server reads (game/PUBLIC.md's table), never the caller's secrets
ENV=(
  "PATH=/usr/bin:/bin"
  "HOME=$TMP"
  "TMPDIR=$TMP/"
  "LANG=en_US.UTF-8"
  "NODE_ENV=production"
  "PUBLIC_ORIGIN=$ORIGIN"
  "PORT=$PORT"
  "HOST=127.0.0.1"
  "SEND_GAME_SAVE=$SAVE"
  "SEND_TESTNET_STATE=$TESTNET_STATE"
  "NPC_BRAIN=${NPC_BRAIN:-offline}"
  "PUBLIC_ONLY=${PUBLIC_ONLY:-1}"
  "ABOUT_SYNC=0"
)
# Cloudflare's page views for the HUD's 🚀 panel (gate/stats.mjs): a token with Zone → Analytics → Read on the
# zone, in a file the sandbox hides from the server (so it is handed over here, never printed)
CF_TOKEN_FILE="${CF_ANALYTICS_TOKEN_FILE:-$HOME_DIR/.config/sendy-cloudflare-analytics-token}"
if [ -r "$CF_TOKEN_FILE" ]; then
  CF_TOKEN="$(tr -d '[:space:]' <"$CF_TOKEN_FILE")"
  [[ "$CF_TOKEN" =~ ^[A-Za-z0-9_-]{20,200}$ ]] && ENV+=("CF_ANALYTICS_TOKEN=$CF_TOKEN")
  unset CF_TOKEN
fi
for name in $(compgen -e); do
  case "$name" in
    NPC_BRAIN) ;;
    NODE_OPTIONS) [[ "$NODE_OPTIONS" =~ ^(--max-old-space-size=[0-9]+ ?)+$ ]] && ENV+=("NODE_OPTIONS=$NODE_OPTIONS") ;;
    SEND_MEMORY_LOG_MS) [[ "$SEND_MEMORY_LOG_MS" =~ ^[0-9]{1,6}$ ]] && ENV+=("SEND_MEMORY_LOG_MS=$SEND_MEMORY_LOG_MS") ;;
    FRONT_PORT) [[ "$FRONT_PORT" =~ ^[0-9]{2,5}$ ]] && ENV+=("FRONT_PORT=$FRONT_PORT") ;;
    ANTHROPIC_API_KEY | SEND_TESTNET_RPC | SEND_TESTNET_EXPLORER | SEND_TESTNET_DIR | TRUST_PROXY | META_* | NPC_* | PARTY_* | PRACTICE_* | CAST_* | RPC_* | SAVE_* | SENDLINGS_KEEPER_* | PUBLIC_EMAIL | PUBLIC_PRACTICE | PUBLIC_SOCKETS_PER_IP)
      ENV+=("$name=${!name}")
      ;;
  esac
done

MAIN=(game/server.mjs)
[ "$MODE" != --check ] || MAIN=("$OPS/sandbox-check.mjs" "$HOME_DIR" "$(getconf DARWIN_USER_TEMP_DIR)" "${SSH_AUTH_SOCK:--}")

cd "$PROJECT"
exec /usr/bin/env -i "${ENV[@]}" /usr/bin/sandbox-exec -f "$OPS/public.sb" \
  -D PROJECT="$PROJECT" \
  -D NODE_BIN="$NODE_BIN" \
  -D NODE_PREFIX="$NODE_PREFIX" \
  -D SAVE="$SAVE" \
  -D TESTNET_STATE="$TESTNET_STATE" \
  -D TMP="$TMP" \
  -D HOME="$HOME_DIR" \
  -D PORT="$PORT" \
  "$NODE_BIN" --import "$OPS/loopback-only.mjs" "${MAIN[@]}"
