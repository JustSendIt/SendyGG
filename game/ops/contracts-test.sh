#!/bin/bash
# The contract suite, both layers, on the production build: light enough to run beside the live server.
#
#   game/ops/contracts-test.sh                      every Solidity and TypeScript test (what auto-deploy.sh runs)
#   game/ops/contracts-test.sh solidity [files…]    the Solidity tests, or these files of them
#   game/ops/contracts-test.sh mocha [files…]       the TypeScript tests, or these files of them
#
# Build first (game/ops/contracts-build.mjs, then `npx hardhat build --build-profile production`): this compiles
# nothing. `hardhat test` reads every compiler's raw output (artifacts/build-info, some 6 GB for this world) into memory
# before the first test runs, only to draw stack traces: on a Mac that also serves sendy.gg that alone pushed the live
# server out of memory (2026-12-09). So the suite runs on a copy of artifacts/ without it (a copy-on-write clone: no
# disk, a second to make). The same bytecode, the same tests and the same asserts; a failure says what failed without
# the Solidity lines, and running that file with `npx hardhat test solidity <file> --build-profile production` shows
# them.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
layer="${1:-all}"
[ $# -eq 0 ] || shift
case "$layer" in all | solidity | mocha) ;; *) echo "usage: game/ops/contracts-test.sh [solidity | mocha] [files…]" >&2; exit 2 ;; esac
[ -d artifacts/contracts ] || { echo "contracts-test: nothing is built here (npx hardhat build --build-profile production)" >&2; exit 2; }
mkdir -p cache
LIGHT="$(mktemp -d "$PWD/cache/light-artifacts.XXXXXX")"
trap 'rm -rf "${LIGHT:?}"' EXIT
for part in artifacts/*; do
  [ "$part" = artifacts/build-info ] || cp -cR "$part" "$LIGHT/"
done
export HARDHAT_ARTIFACTS="$LIGHT"
rc=0
if [ "$layer" != mocha ]; then npx hardhat test solidity "$@" --no-compile --build-profile production || rc=$?; fi
if [ "$layer" != solidity ]; then npx hardhat test mocha "$@" --no-compile --build-profile production || rc=$?; fi
exit "$rc"
