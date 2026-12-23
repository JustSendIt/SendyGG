# Governance: who can change the Send diamond

Short version: today one key owns the diamond. That is fine on the practice chain (play money, upgraded by the
game server at each deploy) and not fine anywhere value is real. Before any real value: arm the cut delay, and
move ownership to a multisig. Creating the multisig and moving keys is the owner's job; nothing in this repo
generates, asks for or handles a private key.

## What the owner can do

| Power | Function | Waits? |
|---|---|---|
| Change any code (add, replace, remove functions) | `diamondCut` (DiamondCutFacet) | The cut delay, on every chain but the practice chain once armed |
| Hand the diamond to another owner | `transferOwnership`, then the new owner's `acceptOwnership` | Two steps, no delay |
| Pause a module, set the treasury | `adminSetPaused`, `adminSetTreasury` | No |
| Name the game server's operator and moderators | `rhSetOperator`, `rhSetModerator` | No |
| Each module's dials (fees, caps, prices, sweeps) | the functions `game/tools/owner-fns.mjs` lists | No |

The operator (the game server's key) is not the owner: it relays play, credits drops and settles matches, and can
change no code and no dial.

## The cut delay (timelock)

`DiamondCutFacet` holds a per-chain delay (`contracts/libraries/LibCutTimelock.sol`, tests in
`test/CutTimelock.t.sol`):

- **Practice chain (31337): no delay, ever.** The contract returns 0 there and refuses to set one, so the server's
  upgrade at each deploy (`game/upgrade.mjs`) keeps working in one call.
- **Every other chain: 0 until armed, then a real delay.** `scripts/deploy-testnet.ts` arms it as its last step
  (`CUT_DELAY`, two days by default; `diamondSetCutDelay`), once the world is built. `scripts/check-testnet.ts`
  fails while a deployed chain has no delay.
- **With a delay set**, `diamondCut` runs only a cut that was proposed first (and a cut can only be proposed
  while a delay is in force, so none is ever ready without having waited):
  1. `diamondProposeCut(cuts, init, calldata)` emits `DiamondCutProposed(id, cuts, init, calldata, readyAt)`: the
     whole change, in public, before it can take effect.
  2. After the delay, the owner calls `diamondCut` with exactly the same arguments. It may run for 14 days from
     `readyAt`, then the proposal lapses.
  3. `diamondCancelCut(id)` calls it off at any time before.
- **Changing the delay**: longer takes effect at once; shorter (or 0) only after the delay it replaces has passed
  (`DiamondCutDelaySet(delay, effectiveAt)`), so a stolen key cannot switch the wait off and cut in the same
  breath. The cap is 30 days.
- With the script: `PROPOSE=1 CHAIN_ID=… DIAMOND=… FACET=… npx hardhat run scripts/facet-cut.ts --network …`, then
  the same command with `EXECUTE=1` and `FACET_ADDRESS=<the facet it deployed>` once the delay is over.

What to watch on a chain with value: every `DiamondCutProposed`, `DiamondCutDelaySet` and
`OwnershipTransferStarted`/`OwnershipTransferred` event. A proposal nobody expected is the alarm: cancel it
(`diamondCancelCut`) and rotate the owner.

What the delay does not cover: the owner's dials above act at once, and so does an ownership handover. The delay
buys time to see a code change; it does not replace the multisig.

## Before any real value: a multisig owner

1. Create a multisig on the chain (for example a Safe), with signers on separate hardware wallets held by
   separate people; a threshold of at least 2 of 3. The deploying key is not one of them.
2. From the current owner: `transferOwnership(<multisig>)`.
3. From the multisig: `acceptOwnership()`. Until this lands the old owner still owns the diamond;
   `pendingOwner()` shows the handover.
4. Check: `owner()` is the multisig, `pendingOwner()` is the zero address, `diamondCutDelay()` is not 0
   (`scripts/check-testnet.ts`).
5. Retire the deploying key: it holds nothing and owns nothing from here.
6. Keep the operator key (the game server) and the treasury address separate from the owner. The treasury
   (`adminSetTreasury`) should be the multisig or another one, never a hot key.

Upgrades then go: any signer proposes the cut from the multisig (`diamondProposeCut`), everyone can read it
for the length of the delay, and the multisig runs it (`diamondCut`).

Never `renounceOwnership` while the world is live: nobody could pause a module or fix a bug again.

## Left for the owner

- Creating the multisig, choosing its signers and threshold, and the handover above.
- Choosing the delay for each chain (two days is the script's default; longer is safer and slower).
- Real-value randomness for the Prize Draw (a VRF, or the committed-secret roll in
  `contracts/sendlings/PRIZEDRAW.md` run by the server), and the legal check the stakes module's own notes ask for.
