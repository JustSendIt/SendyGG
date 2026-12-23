# Omni-Kingdoms in the Send diamond: porting index

Which Send module and facets each Omni-Kingdoms facet became. Details, numbers
and every change from the source are in [PORTING-KA.md](PORTING-KA.md) (heroes,
drops, training, quests, monsters, arena, the shared hero and pot libraries)
and [PORTING-KB.md](PORTING-KB.md) (treasures, gear, shop, crafting, treasure
drops, the hero exchange).

Ported from the clone at `~/References/omni-kingdoms`, commit
`0c5a7ad73520c02919e4fd5ea830af99c7049acf` (2024-11-27), sources in
`contracts/facets/` and `contracts/libraries/`.

## The rules every port follows

- **SEND is the only token.** Omni's GOLD and GEM ERC-20s are gone: rewards and
  prices are $SEND, paid from and into the Kingdom's reward pot (`LibKdPot`),
  which only ever holds SEND someone paid in. Hero mints cost ETH, the native
  coin. A "Gem" is a treasure item, not a currency.
- **Amounts are in GOLD of 1,000 SEND.** Omni's GOLD amounts (rewards,
  prices, wagers, the stake unit, the reward bounds and caps, quest budgets)
  are counted in `LibKdPot.GOLD` = 1,000 SEND, about $0.30 at Robinhood
  Chain's $SEND price of 2026-10-24 (10B supply, ~13.2M SEND per ETH). ETH
  amounts are not scaled.
- **Heroes, gear, items and treasures are ledger items** (ERC-6909 kinds HERO,
  GEAR, ITEM, TREASURE), not separate ERC-721 or ERC-1155 contracts.
- **One shared catalogue.** Treasures are created once by name, whichever
  module's initialiser runs first (`LibKdKaSeed`, `LibKdTreasureSwap.ensureDefaults`).
- **No roll the caller can see decides anything of value.** Omni rolled
  with `block.prevrandao` (1 on Robinhood Chain). Arena fights are two-step:
  the challenge escrows the wager, and anyone settles it from a later block
  with that challenge block's hash (an unsettled challenge expires to the
  host after 256 blocks). Treasure-monster drops are a deterministic luck
  meter. See PORTING-KA.md.
- **Pot payouts are bounded.** Gold quest and monster SEND counts against a
  per-hero daily cap (200,000 SEND a UTC day by default, owner-set up to
  10,000,000), and every per-run reward the owner sets is at most
  10,000,000 SEND.
- **A hero that changes hands settles in for a day.** It earns no pot SEND
  (quests, monsters, the arena's daily reward) until a day after its last
  transfer (`heroSettledAt`; the ledger's `ledgerMovedAt`), so a hero bought
  from an NFT pool or the exchange cannot be cashed in and sold straight
  back. Minting does not count.

## Source → module

| Omni-Kingdoms source | Send module | Facets |
|---|---|---|
| PlayerFacet.sol, ERC721Facet.sol | `hero` | HeroFacet, HeroViewFacet |
| PlayerDropFacet.sol | `heroDrop` | HeroDropFacet |
| TrainFacet.sol | `train` | TrainFacet |
| QuestFacet.sol | `quest` | QuestFacet |
| MonsterFacet.sol, libraries/MonsterLib.sol | `monster` | MonsterFacet, MonsterAdminFacet |
| ArenaFacet.sol | `arena` | ArenaFacet |
| TreasureFacet.sol, libraries/TreasureLib.sol | `treasure` | TreasureFacet |
| EquipFacet.sol (+ CraftFacet.sol's gear schemas) | `equip` | EquipFacet, EquipAdminFacet |
| ShopFacet.sol (+ CraftFacet.sol's purchases) | `shop` | ShopFacet |
| CraftFacet.sol | `craft` | CraftFacet, CraftAdminFacet |
| TreasureDropFacet.sol | `treasureDrop` | TreasureDropFacet |
| ExchangeFacet.sol | `exchange` | ExchangeFacet |
| DiamondCutFacet.sol, DiamondLoupeFacet.sol, OwnershipFacet.sol | the Send core | DiamondCutFacet, DiamondLoupeFacet, OwnershipFacet (two-step) |

## Not ported, and why

| Source | Why |
|---|---|
| ERC20Facet (`@okg/erc20-diamond`), GOLD and GEM | Other tokens: the diamond holds only SEND and ETH. |
| RandomnessFacet.sol | Internal helpers only; replaced by `LibRandom`. |
| ScriptFacet.sol | Event replays for Omni's indexer, no game mechanic (PORTING-KA.md). |
| BridgeFacet.sol, OmniFacet.sol | Entirely commented out in the source. |
| BossFacet.sol | Empty file. |

## Owner powers over the Kingdom

The owner (the diamond's ERC-173 owner) configures every module. Beyond
creating content and pausing, these touch value or player positions:

- **The reward pot.** There is no withdrawal function, but the owner sets
  every reward (gold quests, monster SEND, the arena's daily reward) and can
  play its own heroes, so it can direct pot SEND to itself, e.g. with a
  zero-second quest. That is bounded: at most 10,000,000 SEND per run, the
  per-hero daily cap (`heroSetDailyCap`, at most 10,000,000 SEND) per hero per
  UTC day for quests and monsters, and the daily reward once per account
  and hero a day. Pot SEND is what the owner funded and what players paid
  the shop, crafting and arena fees.
- **Treasures.** `treasureMint` mints any treasure to anyone.
- **Fees and treasury.** The arena fee (at most 10%), the exchange's 5% and
  hero prices go where `adminSetTreasury` points.
- **Quests in progress are safe from edits.** A gold run keeps the end time,
  damage and reward fixed at its start, and durations are at most 7 days.
- The owner cannot move a player's ledger balance, monster stake, arena
  stake or wager, listed hero or worn gear (beyond `diamondCut` itself,
  which can run any code; see the README).

