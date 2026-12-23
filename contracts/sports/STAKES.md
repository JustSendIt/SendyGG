# Sports Stakes (module `stakes`)

A Send Sports party (game/meta/sports.mjs, every sport page) can play for something. The host picks **bragging rights**
(free, nothing on-chain), **SEND** or **ETH** and an amount; each player locks the same stake in from their own wallet
before their Ready counts; the game server, which runs the match, posts the result. Module `stakes` (group "Sendy's
Universe", optional, additive), facets `StakesFacet`, `StakesViewFacet`, `StakesAdminFacet`, initialiser
`StakesInit.initStakes()`, storage `LibStakes` (ERC-7201 `send.sports.stakes`, pause and lock key `sports.stakes`).
Tests: `test/sports/Stakes.t.sol`.

## Rules

- **Custody on the diamond.** Stakes sit in the module's keyless escrow on the ledger (`ledgerEscrowOf("sports.stakes")`),
  never in a wallet the game server or anyone holds. Winnings and refunds go back as ledger ETH or SEND to the wallet
  each stake came from; the Ledger Bank takes them out.
- **Practice chains only.** `stakesOpen` and `stakesLock` refuse every chain but the practice chain (31337) and Robinhood
  Chain Testnet (46630): play money. Real-money stakes on Robinhood Chain (4663) need the owner's explicit OK after a
  legal check, and a code change; the game's copy and terms say so.
- **18+.** A Send ID locks in only with `RH_FLAG_ADULT` (every `rhJoin` sets it), only while active (no read-only
  sanction), only from a linked wallet (never relayed). The game server also refuses stakes to visitors from the places
  SendRH.com blocks (Cuba, Iran, North Korea, Crimea, Donetsk, Luhansk).
- **No Send Power.** Locking a stake in or winning a pot earns none (test/send-power.ts): that would reward wagering itself.
- **Caps** (`stakesSetConfig`, owner): 10,000 SEND and 0.05 ETH a player by default, 22 players, an hour to lock in, two
  hours to play.

## Functions

| Function | Who | What |
|---|---|---|
| `stakesOpen(currency, amount, seats, lockFor)` | an rhAccounts operator (the game server) | A pot: `amount` of ETH (1) or SEND (2) a player, up to `seats` players, locking open `lockFor` seconds. |
| `stakesLock(id)` | a wallet linked to an adult, active Send ID | Locks its Send ID in: ETH sent with the call (exactly the stake) or the wallet's ledger ETH or SEND, into the escrow. |
| `stakesInvite(id, accounts)` | operator | Names the Send IDs that may lock into an open pot (its party). Once any is named, only named ones are seated; with none named, any adult Send ID is, first come. Naming more adds to the list. |
| `stakesRelease(id, account)` | operator | Before the match: a player who left gets their stake back. |
| `stakesStart(id, playFor)` | operator | The match began (at least two locked in): locking closes; it must be settled within `playFor`. |
| `stakesSettle(id, winners)` | operator | The pot split evenly between `winners` (locked-in Send IDs, each once): the winner, the winning team, or everyone in a tie; the remainder to the first. Never held by a pause: a match already played is paid. |
| `stakesCancel(id)` | operator | Before it is settled (a host who left, a match that never started): every stake back. |
| `stakesRefund(id)` | anyone | A pot not started by its lock deadline, or not settled 30 minutes after its end (`SETTLE_GRACE`: the server's time to post a result that lands late, so the loser can't undo it): every stake back. Never held by a pause. |
| `stakesPot`, `stakesCount`, `stakesSeatOf`, `stakesConfig`, `stakesTotals`, `stakesOnThisChain` | view | The pot, how many, a Send ID's seat, the limits, the books (held == escrow), whether this chain takes stakes. |
| `stakesSetConfig(maxSend, maxEth, maxSeats, maxLock, maxPlay)` | owner | The limits for new pots. |
