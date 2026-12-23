# The Pocket (module `sendlingPocket`)

ERC-20s a Sendling carries. Group **Sendlings** (`contracts/sendlings/SENDLINGS.md`, the owner's decision 5), optional
in `lib/world.json`, cut in place on a live world like the rest of the group. Its place is **the Pocket** on Sendling
Isle.

The design comes from the gotchi-style Sendling another session built for sendy.gg (it never went live), folded into
ours: the separate pocket contract, the credit of what actually arrived, the refusal of the pocket and the diamond as
tokens, the lock, and withdrawals open while paused are kept; the wallet-keyed accounts are not (a pocket belongs to
a Sendling, moved by the Send ID that holds it).

| | |
|---|---|
| Facets | `SendlingPocketFacet` (deposit, withdraw, forfeit, the owner's sweep, the views) |
| Init | `SendlingPocketInit.initSendlingPocket()`: deploys the `SendlingPocket` contract (the diamond its only caller); runs once |
| Contract | `SendlingPocket.sol`: holds every Sendling's ERC-20s; `pull(token, from, amount)` and `push(token, to, amount)` for the diamond alone, each returning what actually moved |
| Library | `libraries/LibSendlingPocket.sol`, ERC-7201 `send.sendlings.sendlingPocket` |
| Pause and lock key | `sendlings.sendlingPocket` |
| Send Power | `game.sendlingPocket.deposit` (5, once a UTC day) |
| Seed | `lib/seeds/sendlingPocket.ts`: nothing to set up; it checks neither move is marked relayable |
| Play layer | `game/public/js/game/play/pocket.js` (the Pocket's Play tab), and the steering HUD's 👛 row |
| Tests | `test/sendlings/SendlingPocket.t.sol` |

## The rules

- **The tokens sit in the pocket contract, never in the diamond**, so the ledger still holds only SEND and ETH. The
  diamond keeps the books: per Sendling id, per token (`held`), and per token for every Sendling together
  (`booked`). A Sendling's pocket holds at most 16 different tokens at once.
- **The pocket goes with its Sendling.** The books are keyed by the Sendling's ledger id, so a sale, a gift or any
  transfer hands the pocket over with it; the previous holder loses access at once.
- **Only the holding Send ID** moves a pocket: the Send ID whose linked wallet or vault (Season Hall's `vaultOf`, as
  every Sendlings module resolves a holder) holds the Sendling, adopted (a sealed or opening Toy Box has no pocket).
  A Sendling listed at the Bazaar, rented out, or in any other escrow has no Send ID holding it, so nobody can reach
  its pocket until it comes back.
- **Never relayed.** `sendlingPocketDeposit` and `sendlingPocketWithdraw` are the wallet's own calls (`walletActor`):
  a relayed call's sender is the diamond, and an ERC-20 moves out of a wallet only on that wallet's own approval of
  the pocket contract. The seed checks neither is marked relayable, and a test marks one by mistake and sees the
  wallet-only check refuse the relay anyway.
- **What arrived is what is credited.** A deposit pulls from the calling wallet (which approved the pocket contract,
  `sendlingPocketConfig().pocket`, not the diamond) and credits the pocket's gain: a fee-on-transfer token credits
  its net. A withdrawal debits what actually left the pocket.
- **Where a withdrawal goes**: the wallet holding the Sendling. When the Send ID's vault holds it (a keyless account
  no ERC-20 should go to), to the calling wallet, the same Send ID's.
- **Tokens it never holds**: address 0, the pocket contract itself, the diamond (`SendlingPocketBadToken`).
- **The pause** stops deposits; withdrawals stay open, for a read-only Send ID too, so nothing is ever trapped.
- **A Send-off waits for an empty pocket.** The sendling module's `sendlingSendOff` asks
  `sendlingPocketTokenCount(id)` by a bounded self-call (when this module is cut in) and refuses with
  `SendlingPocketNotEmpty(id, tokens)` until the holder has taken every token out. (Paying the pocket out inside the
  Send-off was the alternative; it would let any token in the pocket that refuses a transfer block the Send-off from
  inside, and it would push arbitrary token calls into a SEND-moving move. Empty first keeps both apart.)
- **A token that won't come out is forfeited, never stuck** (audit S5 of 78d93b3). A token can stop moving (paused,
  blacklisting the pocket contract, an owner kill-switch) or keep a residue (a fee on top, a negative rebase), and a
  seller could plant one before a sale. `sendlingPocketForfeit(id, token)` lets the holder give up all of it: it leaves
  the Sendling's books, stays in the pocket contract as stranded (the owner's sweep takes it, once it moves), and the
  Send-off goes ahead. The holder's own wallet only, never relayed, open while paused. The game shows a pocket's
  tokens by address wherever a Sendling is bid on, sold or rented, and an offer can pin the pocket exactly.
- **The sweep never takes a Sendling's share** (audit S14): after a sweep the pocket must still hold every Sendling's
  booked amount of the token, or it is refused (`SendlingPocketSweepTookShare`). The owner may sweep part of what is
  stranded (`maxAmount`), so a token whose transfer takes a fee on top of the amount (a forfeited fee-on-top residue,
  #57 of f4d8199) is still swept: ask for the stranded amount minus the fee. Rebasing tokens are the depositor's own
  risk: growth reads as stranded and is swept to the treasury, shrinkage leaves the last withdrawer short (and
  `sendlingPocketForfeit` gives the residue a way out).

## Functions

| Function | Who | What |
|---|---|---|
| `sendlingPocketDeposit(id, token, amount)` | the holding Send ID's wallet, active, not paused | pulls `amount` of `token` from the calling wallet; credits what arrived; Send Power once a day |
| `sendlingPocketWithdraw(id, token, amount)` | the holding Send ID's wallet; open while paused or read-only | `amount` to the holding wallet (or the calling wallet, from the vault) |
| `sendlingPocketForfeit(id, token)` | the holding Send ID's wallet, never relayed; open while paused or read-only | all of `token` leaves the Sendling's books (stranded in the pocket contract, sweepable); `SendlingPocketForfeited` |
| `sendlingPocketSweepStranded(token, maxAmount)` | owner | up to `maxAmount` (0: all) of what the pocket contract holds of `token` beyond every Sendling's books (sent to it directly, forfeited, or a rebasing token's growth) goes to `LibGuard.treasury()`; refused when the pocket would then hold less than the books (never a Sendling's share) |
| `sendlingPocketOf(id)`, `sendlingPocketBalance(id, token)`, `sendlingPocketTokenCount(id)`, `sendlingPocketBooks(token)`, `sendlingPocketConfig()`, `sendlingPocketMayUse(id, account)` | view | a pocket's tokens, one balance, how many tokens, the books against the contract's balance, the pocket's address and cap and the pause, whether a Send ID may use a Sendling's pocket now |

## Errors

`SendlingPocketNotASendling(id)`, `SendlingPocketNotHolder(id, account)`, `SendlingPocketBadToken(token)`,
`SendlingPocketEmpty()`, `SendlingPocketShort(token, held, needed)`, `SendlingPocketFull(id, max)`,
`SendlingPocketNothingStranded(token)`, `SendlingPocketSweepTookShare(token, amount, sent)`,
`SendlingPocketAlreadyInitialized()`, and the contract's
`SendlingPocketTransferFailed()` (a token that refuses, returns false, has no code, or a caller other than the
diamond).
