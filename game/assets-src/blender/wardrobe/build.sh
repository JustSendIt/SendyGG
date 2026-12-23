#!/bin/bash
# Rebuilds the whole wardrobe from nothing, then writes and checks its manifest:
#   game/assets-src/blender/wardrobe/build.sh [--sheets]
# The eye kit and sendling-looks.json first, then the 302 items in four parallel Blender runs (every fourth
# catalogue item each), then wardrobe-manifest.mjs and check-wardrobe.mjs. --sheets also renders the contact
# sheet and the outfit renders into $WARDROBE_SHEETS (default game/assets-src/.build/wardrobe/sheets).
# Only this factory's outputs are removed first: models/wardrobe, img/wardrobe, models/meta/sendling-eyes.glb,
# meta/sendling-looks.json and its build records. Blender is $BLENDER or the app's (as chars/build.sh).
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
SRC=$(cd "$HERE/../.." && pwd)
GAME=$(cd "$SRC/.." && pwd)
B=${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}
WORK=${WARDROBE_WORK:-$SRC/.build/wardrobe}
export WARDROBE_WORK=$WORK
mkdir -p "$WORK/logs"
rm -rf "$GAME/public/models/wardrobe" "$GAME/public/img/wardrobe" "$WORK/records" "$WORK/tmp"
rm -f "$GAME/public/models/meta/sendling-eyes.glb" "$GAME/public/meta/sendling-looks.json"

run() {          # run <log name> <blender args...>
  local name=$1; shift
  if ! "$B" -b --factory-startup --python "$HERE/build.py" -- "$@" > "$WORK/logs/$name.log" 2>&1; then
    echo "FAILED: $name (see $WORK/logs/$name.log)"; grep -E 'FAILED|Error|Traceback' "$WORK/logs/$name.log" | grep -v -E 'msl_|glsl' | head -8
    return 1
  fi
  { grep -c '^BUILT' "$WORK/logs/$name.log" || true; } | sed "s/^/$name: built /"
}
t0=$(date +%s)
run looks looks
pids=()
for k in 0 1 2 3; do run "items-$k" items "shard=$k/4" & pids+=($!); done
ok=0
for p in "${pids[@]}"; do wait "$p" || ok=1; done
[ $ok -eq 0 ] || exit 1
echo "models and icons in $(( $(date +%s) - t0 )) s"
node "$SRC/wardrobe-manifest.mjs"
if [ "${1:-}" = "--sheets" ]; then
  run sheets sheets
  node "$HERE/contact-sheet.mjs" "${WARDROBE_SHEETS:-$WORK/sheets}/contact-sheet.png"
fi
node "$SRC/check-wardrobe.mjs"
