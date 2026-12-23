# Send: ERC-2535 diamond (Hardhat 3 + ethers)

## Project layout

```
contracts/Send.sol               the diamond; facets/, interfaces/, libraries/LibDiamond.sol,
                                 upgradeInitializers/DiamondInit.sol, mocks/ (test-only facets)
test/Send.t.sol                  Solidity tests (forge-std), run by `hardhat test solidity`
test/Send.ts                     TypeScript tests (mocha + ethers), run by `hardhat test mocha`
lib/diamond.ts                   getSelectors() / FacetCutAction / INTERFACE_IDS helpers
ignition/modules/Send.ts         Hardhat Ignition deployment module (local, robinhoodTestnet, robinhood)
scripts/facet-cut.ts             plan/execute a facet add, upgrade or removal (env vars, EXECUTE=1 to send)
scripts/diamond-abi.ts           merged ABI for the diamond -> abi/Send.diamond.json (never write JSON into artifacts/: HHE1001)
scripts/check-testnet.ts         read-only on-chain checks of a deployed diamond
contracts/ledger/                ERC-6909 ledger: SEND (id 2) and ETH (id 1) are the only currencies
contracts/kingdoms/              Omni-Kingdoms ported as modules; PORTING.md maps sources to facets
contracts/farms/                 Send Farms, the DeFi modules; README.md holds their rules, calibration and design
contracts/frontier/              Send Frontier, the side modules (same rules; group "Send Frontier", keys frontier.<id>)
lib/world.json, lib/world.ts     every module in cut order; deployWorld()
lib/forge-world.ts, lib/seeds/   the playable world (both game chains): every module + $SEND faucet + lab + cast money + seeds
scripts/deploy-testnet.ts        the playable world to Robinhood Chain Testnet, journaled and resumable (EXECUTE=1 CHAIN_ID=46630)
scripts/verify-testnet.ts        Sourcify + Blockscout verification of everything in the deploy journal
contracts/testnet/               SendFaucet, MockV2Pair, TestMemeToken: testnet scaffolding, not part of the world (never deploy to mainnet)
contracts/sendrh/                SendRH.com's features (six modules, group "SendRH"); DESIGN.md = the owner's decisions; each module has an *.md
game/sendrh/                     the server's SendRH half (sessions, relay, content store, bell, duties); tests: node --test game/sendrh/test/*.test.mjs
game/                            browser game over the whole world (`npm run game`, port 4747): Robinhood
                                 Chain Testnet with the player's own wallet, or the practice chain; see game/TESTNET.md
hardhat.config.ts                solc 0.8.34, evm cancun; networks; chainDescriptors; verify
```

## Working in this project

- `npx hardhat test` runs both suites; `npm run typecheck` builds then runs `tsc --noEmit`
  (tsc needs the generated artifacts, so never run it on a clean checkout without building).
- A clean `--build-profile production` build of the whole world runs out of Node's default 4 GB heap; the npm scripts set `NODE_OPTIONS=--max-old-space-size=12288`, so do the same for a direct `npx hardhat … --build-profile production`.
- Facets keep state in namespaced storage structs, never contract-level variables.
  `LibDiamond.DiamondStorage` may only be appended to; `test_StorageLayoutIsPinned` enforces it.
- Every function change goes through `LibDiamond.diamondCut`; add tests in both suites for new cut shapes.
- No token but $SEND (and native ETH) may enter the diamond. Modules use their own ERC-7201
  namespace, prefix their function names with the module id, and reach other modules only
  through self-calls (`IVotingPower`, `ISendAmm`). `test/world.ts` checks selector clashes,
  facet sizes and a full deploy; `test/storage-namespaces.ts` checks every ERC-7201 namespace.
- Every module's key player actions earn Send Power through `LibSendPower.earn(player, kind, ref)`
  (contracts/libraries/LibSendPower.sol; its table of `game.<module>.<action>` kinds, and the rules in
  contracts/sendrh/POINTS.md "Send Power from the game"). `test/send-power.ts` fails when a module with an
  action earns nothing, or a kind is registered that nothing pays.
- The game's world is built from `lib/forge-world.ts` on both chains; anything a non-owner needs before a module
  can be played is a seed in `lib/seeds/<area>.ts` (stable step keys `seed.<id>.<step>`, so a resumed deploy skips them).
  `test/forge-world.ts` builds it on both chains' amounts and checks a stopped build resumes into the same world.
- `game/.testnet/` holds the game cast's testnet-only keys and player saves: never commit or print it.
- When writing or modifying tests, configuring `hardhat.config.ts`, or interacting with the
  network from TypeScript, invoke the **`hardhat`** skill (and `hardhat-toolbox-mocha-ethers`).

## Docs

- ERC-2535 — https://eips.ethereum.org/EIPS/eip-2535
- Hardhat 3 — https://hardhat.org/llms.txt
- ethers.js — https://docs.ethers.org/v6/
- Robinhood Chain — https://docs.robinhood.com/chain/connecting
