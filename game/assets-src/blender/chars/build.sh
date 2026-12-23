#!/bin/bash
# Rebuilds every character asset of Sendy's Universe from nothing, then writes and checks the manifest:
#   game/assets-src/blender/chars/build.sh [--sheets]
# Six Blender runs go in parallel (the avatar, Sendy and the Glitchlings; two halves of the cast; Season 1's items;
# Season 2's items; the sea's talkers), then chars-manifest.mjs, merge-manifest.mjs and check-chars.mjs. --sheets
# also renders the contact sheets (into $CHARS_SHEETS, default game/assets-src/.build/chars/sheets). Only this
# builder's files are removed first (sendling, npc-*, glitch-*, item-* models, portraits, item icons, build
# records); the world's stay.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
SRC=$(cd "$HERE/../.." && pwd)
GAME=$(cd "$SRC/.." && pwd)
B=${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}
WORK=${CHARS_WORK:-$SRC/.build/chars}
export CHARS_WORK=$WORK
mkdir -p "$WORK/logs"

rm -f "$GAME"/public/models/meta/sendling.glb "$GAME"/public/models/meta/npc-*.glb "$GAME"/public/models/meta/glitch-*.glb \
      "$GAME"/public/models/meta/item-*.glb "$GAME"/public/models/meta/manifest.chars.json
rm -rf "$GAME/public/img/meta/portraits" "$GAME/public/img/meta/items" "$WORK/records" "$WORK/cards" "$WORK/tmp"

run() {          # run <log name> <blender args...>
  local name=$1; shift
  if ! "$B" -b --factory-startup --python "$HERE/build.py" -- "$@" > "$WORK/logs/$name.log" 2>&1; then
    echo "FAILED: $name (see $WORK/logs/$name.log)"; grep -E 'FAILED|Error|Traceback' "$WORK/logs/$name.log" | grep -v -E 'msl_|glsl' | head -5
    return 1
  fi
  grep -c '^BUILT' "$WORK/logs/$name.log" | sed "s/^/$name: built /"
}
t0=$(date +%s)
run avatar sendling sendy glitch & p1=$!
run cast-a npcs only=ribbit,shibe,ape,bull,bear,rooster,wizard,upbot & p2=$!
run cast-b npcs only=raccoon,whale,hammy,gigabrain,feels,chad,moonkid,glitchcat,ser & p3=$!
run items items & p4=$!
run sea sea & p5=$!
run season2 season2 & p6=$!
ok=0
for p in $p1 $p2 $p3 $p4 $p5 $p6; do wait "$p" || ok=1; done
[ $ok -eq 0 ] || exit 1
echo "models and sprites in $(( $(date +%s) - t0 )) s"
if [ "${1:-}" = "--sheets" ]; then run sheets sheets; run season2sheets season2sheets; fi
node "$SRC/chars-manifest.mjs"
node "$SRC/merge-manifest.mjs" || echo "merge-manifest.mjs did not write manifest.json (see above); manifest.chars.json is written"
node "$SRC/check-chars.mjs"
