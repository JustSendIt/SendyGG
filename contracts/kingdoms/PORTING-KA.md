# PORTING-KA: Omni-Kingdoms heroes and adventure

Agent KA ported six Omni-Kingdoms modules into the Send diamond: `hero`,
`heroDrop`, `train`, `quest`, `monster` and `arena`. The source is
`~/References/omni-kingdoms/contracts` at HEAD 0c5a7ad. Paths
below are relative to it.

All six follow the mid-run rule that **SEND is the only token**. Omni's GOLD
and GEM coins are gone:

- every reward Omni minted is now **SEND paid out of the Kingdom reward pot**
  (`LibKdPot`), capped to what the pot holds;
- Omni's GOLD amounts are counted in **GOLD of 1,000 SEND** (`LibKdPot.GOLD`,
  about $0.30 at Robinhood Chain's $SEND price of 2026-10-24: 10B supply,
  ~13.2M SEND per ETH). Every SEND amount the Kingdom seeds or bounds is a
  whole number of GOLD: a 10-GOLD quest pays 10,000 SEND. ETH amounts (the
  0.016 ETH hero, drop prices) are not scaled. (Calibrated 2026-10-24; the
  amounts were 1 SEND per GOLD before.)
- a gem quest yields a **"Gem" treasure** (an item, not a currency);
- hero prices stay in **ETH**, as in the source, and are paid to
  `LibGuard.treasury()`.

## Shared pieces (read this first, KB)

### The Kingdom reward pot: `libraries/LibKdPot.sol`

- **Namespace:** `send.kingdoms.pot`. **Escrow:** `LibLedger.escrow("kingdoms.pot")`.
- **Functions:**
  - `fund(from, amount)` moves ledger SEND from `from` into the pot. It is a
    no-op for 0 and reverts `LedgerInsufficientBalance` when `from` is short.
  - `pay(to, amount)` pays at most the balance and **returns what was
    actually paid**. That is 0 when the pot is empty.
  - `payHero(heroId, to, amount)` is `pay` capped also by what is left of
    the hero's **daily cap** (below). Gold quests and monster rewards pay
    through it; the arena's daily reward keeps its own rule and uses `pay`.
  - `balance()` returns the SEND available.
  - `checkReward(amount)` reverts `KdRewardTooHigh` above `MAX_REWARD`.
- **Per-hero daily cap:** one hero may draw at most `heroDailyCap()` SEND a
  UTC day (`block.timestamp / 1 days`) from gold quests and monster rewards
  together. It is 200,000 SEND (200 GOLD) until the owner sets it with
  `heroSetDailyCap(cap)` (HeroFacet, at most 10,000,000 SEND; 0 turns these
  rewards off). Past the cap a reward shrinks to what is left of it, and the
  events report the amount actually paid (`QuestGoldEnded.paid`,
  `MonsterFought.paid`); an unpaid quest reward goes back to the quest's
  budget. `heroDailyCapLeft(heroId)` (HeroViewFacet) returns what is left
  today and when the next UTC day starts. Without the cap one 0.016 ETH hero
  on the old 60-second Village Errands took 12,700 GOLD a day.
- **Reward bounds:** every per-run reward the owner sets is at most
  `MAX_REWARD` = 10,000,000 SEND (10,000 GOLD): a gold quest's `reward`, a monster's
  `sendReward` (all three kinds, on create and edit) and the arena's
  `dailyReward`.
- **Storage:** `{balance, totalFunded, totalPaid}`, all counted in the pot's
  own storage and never read from a shared account, then (appended)
  `{heroDailyCap, heroDailyCapSet, heroPaidOnDay[heroId][day]}`.
- **Events:** `IKdPotEvents.HeroPotFunded(from, amount, balance)`,
  `HeroPotPaid(to, amount, balance)` and `HeroDailyCapSet(cap)`, emitted
  from the library.
- **Who funds it:**
  - the owner, through `heroFundPot(amount)` (HeroFacet, `onlyOwner`);
  - fees: the arena's optional fight fee here, and KB's shop.
- **Views:** `heroPot()` returns `{balance, totalFunded, totalPaid}` and
  `heroPotEscrow()` returns the escrow address (both on HeroViewFacet).
- **Settling in (added at review).** A hero that changed hands less than
  `SETTLE_IN` (1 day) ago earns no pot SEND: `heroCapLeft` is 0 for it, so
  quest and monster rewards shrink to 0, and `arenaDailyReward` reverts
  `KdHeroSettlingIn(heroId, readyAt)`. The time comes from the ledger's
  `movedAt` (`ledgerMovedAt`), which only a transfer sets, never a mint.
  `heroSettledAt(heroId)` and `heroDailyCapLeft` (its `resetsAt`) show when
  the hero may earn again. This stops a hero from being bought out of an NFT
  pool, cashed in and sold straight back in one transaction. The ledger cannot
  tell an escrow from a buyer, so a hero coming back to its own holder from an
  escrow (an exchange delist, a repaid loan, an unlocked premium pass, a
  closed stake position that held it) settles in for a day as well.
  Treasure-monster drops wait for it too (the luck is kept).
- SEND only leaves the pot as rewards. There is no withdrawal function, but
  **the owner can direct pot SEND to itself through rewards** (an owner
  power): it sets the rewards and can play its own heroes, e.g. a
  zero-second, zero-damage gold quest whose reward is up to 10,000,000 SEND.
  That is bounded by the reward bounds and the per-hero daily cap: at most
  the daily cap per hero it holds per UTC day from quests and monsters, plus
  the arena's daily reward once per account and hero a day.

### Treasure schemas created by KA: `libraries/LibKdKaSeed.sol`

`LibKdKaSeed.treasures()` runs from both `QuestInit` and `MonsterInit`.

- It creates these four schemas only when `LibKdTreasure.s().schemaCount == 0`.
- It returns true when ids 1–4 are KA's: either it just created them, or the
  other KA init did.

| id | name | rank | used by |
|---|---|---|---|
| 1 | Gem | 1 | gem quests (one per quest; Omni's GEM coin) |
| 2 | Dragon Scale | 2 | treasure monster 3 "Dragon" (Omni's "Dscale") |
| 3 | Goblin Ear | 1 | treasure monster 1 "Goblin Chief" |
| 4 | Wisp Essence | 1 | treasure monster 2 "Wisp Queen" |

KB should create its own schemas **after** these, from id 5 on.

In a world deployed from `lib/world.json`, quest runs before monster, so
QuestInit creates ids 1–4.

If another module fills the catalogue before either KA init runs:

- the names do not match, so nothing is created;
- gem quests yield nothing until the owner calls `questSetGemTreasure`;
- no treasure monsters are seeded.

Omni's Craft paid in gems (`CraftFacet.sol:248`, 15 gem). The port's
equivalent is to burn Gem treasures (schema 1).

### Hero record and classes

- **Hero record:** heroes use the shared `LibKdHero`. Equipment adds straight
  to its stat fields, so combat reads only `LibKdHero`.
- **Classes:** 0 warrior, 1 assassin, 2 mage, and **3 paladin**. Paladins are
  minted only by a drop named "Scroll" (`PlayerDropFacet.sol:220`) and have
  13 in every stat.
- **Status codes:** used per `LibKdHero`:
  - 1 is health training;
  - 2 is a gold quest;
  - 3 is mana training;
  - 4 is the arena (a host of either kind, or a challenger waiting for its
    fight to be settled);
  - 5 is a gem quest.

## Module: `hero` (prefix `hero`)

**Source → facets.** `PlayerFacet.sol`, `ERC721Facet.sol`,
`ERC721FacetInternal.sol` and `libraries/PlayerSlotLib.sol` became:

- `HeroFacet` (5 functions): mint, level-up, rename, fund pot, set the
  per-hero daily cap;
- `HeroViewFacet` (16 views);
- `libraries/LibKdHeroMint.sol`: the shared mint path and rules, with no
  storage;
- `libraries/LibKdHeroUri.sol`: tokenURI JSON and base64.

The module has no initialiser: GOLD/GEM metadata no longer exists.

**Kept (numbers).**

- **Price:** 0.016 ETH (`PlayerFacet.sol:295`).
- **Name:** 3–10 bytes at mint and unique (`:84-87`). A rename takes 4–9
  bytes (`:196-197`, Omni's `> 3` and `< 10`) and frees the old name.
- **Starting stats per class** (`:90-170`). Every class starts at level 1
  with 0 xp, status 0 and luck/wisdom/haki/perception 1.

  | class | str | health | magic | mana | agility | defense |
  |---|---|---|---|---|---|---|
  | warrior | 11 | 12 | 10 | 10 | 10 | 11 |
  | assassin | 11 | 11 | 10 | 10 | 12 | 10 |
  | mage | 10 | 10 | 12 | 12 | 10 | 10 |

  Current health and max mana equal health and mana.
- The source's IPFS image URIs, per class and gender.
- **Level-up** (`:242-272`):
  - it costs `level * 10` xp;
  - it gives +1 to the chosen stat: 0 strength, 1 health, 2 agility,
    3 magic, 4 defense, 5 max mana (which refills mana) or 6 luck;
  - it restores full health.
- **One stat table.** The stat codes are `LibKdHero.STAT_*`, Omni's
  "stat/equipment" numbering (`PlayerSlotLib.sol:48-56`), used by level-up
  and by gear (`LibKdEquip`) alike. Omni's own level-up had 5 luck and
  6 mana, the reverse of its gear table; the port uses one table everywhere.
- `mint(name, male, class, to)` may mint to another address.
- `tokenURI` is ported as `heroTokenUri`, with the same six attributes and
  the hero's image.

**Changed and why.**

- **Ownership:** a hero is ledger id `LibKdHero.ledgerId(id)` with supply 1.
  The ERC-721 copy (balances, approvals, safe transfers) is replaced by the
  ledger's ERC-6909 functions.
- **Ledger metadata:** each hero's ledger name is its hero name and its
  symbol is HERO. A rename updates them.
- **Payment:**
  - `msg.value` is wrapped into ledger ETH and the price moves to the
    treasury;
  - an overpayment stays the caller's ledger ETH (Omni forwarded all of it);
  - a caller may also pay from ledger ETH deposited earlier.
- **`heroIdsOf(account)`:** ledger transfers do not notify modules, so a
  stored `addressToPlayers` list would go stale. The view scans ids
  1..heroCount against `LibLedger.ownerOf`. That costs about 2,700 gas per
  hero cold, 21.4M measured for 8,000. `heroIdsOfRange(account, from, to)`
  pages the scan.
- **Not ported:**
  - `getBlocktime` became `heroBlockTime` and is kept for the UI's time
    machine;
  - the paid twin of rename, `changeNameFee` (`PlayerDropFacet.sol:328-332`:
    10 wei that stayed in the diamond), is not ported because the free
    rename covers it;
  - ScriptFacet (event replays) is not ported.

**Issues fixed (regression tests in `test/kingdoms/Hero.t.sol`).**

- **Fee address:** fees went to a hard-coded address, 0x08d8…6B8D. They now
  go to `LibGuard.treasury()`; see
  `test_MintWarriorWithSourceStatsPaysTreasury`.
- **Open level-up:** `levelUp` had no owner check, so anyone could spend
  another player's xp on a stat they chose. It is now holder-only
  (`test_LevelUpOnlyByHolder`). A stat above 6 reverts `HeroBadStat`
  instead of defaulting to mana.
- **Cap off-by-one:** `playerCount <= 8000` let an 8,001st paid mint
  through. The cap is now 8,000 (`test_MintStopsAt8000Heroes`).
- **Inverted name check:** `nameAvailable` returned true for TAKEN names
  (`test_NameAvailableIsNotInverted`).
- **JSON injection:** names went raw into the tokenURI JSON, so a `"`
  rewrote the attributes. Control characters, `"` and `\` are now rejected
  (`test_MintRevertsOnBadClassBadNameTakenNameZeroRecipient`).

**Known limits.**

- Names are case-sensitive, as in Omni.
- Level-up, rename and metadata stay open while the module is paused. Only
  minting is an entry.

## Module: `heroDrop` (prefix `heroDrop`)

**Source → facets.** `PlayerDropFacet.sol` became `HeroDropFacet` (9
functions) and `libraries/LibKdHeroDrop.sol` (`send.kingdoms.heroDrop`). It
has no initialiser.

**Kept.**

- **Drops:** each drop has a Merkle root, a name and a price
  (`:14-19, :225-229`).
- **Leaves:** `keccak256(abi.encodePacked(account))`, verified as
  OpenZeppelin's sorted-pair tree.
- **One claim per account per drop** (`:208, :211`).
- **Classes:** `heroDropClaim` takes classes 0–2. `heroDropClaimPaladin`
  only works for a drop named "Scroll" and mints class 3 with 13 in every
  stat (`:166-203, :220`).
- **Cap:** drops ignore the paid mint's 8,000 cap, as in Omni
  (`test_DropsIgnoreThePaidMintCap`).
- **Prices:** in ETH, paid to the treasury; an overpayment stays the
  caller's ledger ETH.

**Changed.**

- **Admin:** a hard-coded EOA became `onlyOwner`.
- **Closing a drop:** `heroDropSetRoot` lets the owner replace a root or
  close a drop (root 0).
- **New views:** `heroDropGet` (with a `claims` count), `heroDropClaimed`,
  `heroDropVerify(dropId, account, proof)` (the argument order of
  `treasureDropCanClaim`) and `heroDropLeaf`. Omni's never-written
  `addressToDrops` is dropped.

**Issues fixed (`test/kingdoms/HeroDrop.t.sol`).**

- **Open mints like `reMintPlayer`:** a claim always goes through
  `LibKdHeroMint.mint` with the source's fixed stats. A missing drop id,
  root 0 and an empty proof all revert (`test_NoOpenMintPaths`), and no path
  takes caller-chosen stats.
- **Admin and fee addresses:** they were hard-coded; now `onlyOwner` and the
  treasury (`test_CreateIsOwnerOnly`, `test_ClaimMintsSourceStatsAndPaysTreasury`).

## Module: `train` (prefix `train`)

**Source → facets.** `TrainFacet.sol` became `TrainFacet` (8 functions) and
`libraries/LibKdTrain.sol` (`send.kingdoms.train`).

**Kept (numbers).**

- **Health:**
  - the hero must be idle and below max health (`:56-65`);
  - a session lasts `30 - agility` seconds, or 10 seconds from agility 20
    up (`:74`);
  - it gives +3 current health (`:78-79`).
- **Mana:**
  - a session lasts 300 seconds and gives +1 mana (`:102, :107`);
  - the next session may start 1 second after the last one ended (`:90`);
  - starting either kind clears that cooldown, as in Omni.
- **Status:** 1 during health training and 3 during mana training. The
  holder ends the session; a new holder can end it after a ledger transfer.

**Dropped.** `_startMeditation` and `_adminMaxHealth` were internal and never
reachable, and `education` was never written.

**Issues fixed (`test/kingdoms/Train.t.sol`).**

- **Max health lost:** when a hero was 1–2 short of full, Omni's last
  session set **max** health down to current (`health = currentHealth`,
  `:81`). It now heals to full
  (`test_LastHealthSessionHealsToFullWithoutLosingMaxHealth`).
- **Stuck at full mana:** full mana was checked only when a mana session
  ended (`:106`), so a hero that started at full mana could never end its
  session. Start now reverts `TrainManaFull` (`test_ManaAtFullCannotStart`),
  and an end caps at max mana.
- **Gear mid-session:** gear can change max health or mana during a
  session. An end clamps to the maximum instead of underflowing.

## Module: `quest` (prefix `quest`)

**Source → facets.** `QuestFacet.sol` became `QuestFacet` (17 functions),
`libraries/LibKdQuest.sol` (`send.kingdoms.quest`) and `init/QuestInit.sol`.

**Kept (numbers).**

- **Gold quests:** the owner creates them with a reward, a total budget
  (`maxReward`), a minimum level, damage and a duration (`:128-139`).
- **Starting a gold quest:**
  - the hero must be idle and held by the caller;
  - its current health must exceed the damage;
  - its level must be at least the quest's (`:141-155`).
- **Duration:** `time` if agility ≥ time, else `time + 10 - agility`
  (`:178`).
- **Damage:** 1 if defense ≥ damage, else damage − defense (`:182`).
- **Gem quests:** they last `610 - agility` seconds, at least 300
  (`:198`). The next one may start that long after the last ended. Each
  yields one gem (`:218`).

**Changed (SEND rule).**

- **Rewards:** gold quest rewards are **SEND from the reward pot**, paid at
  the end and capped to the pot. Event
  `QuestGoldEnded(account, hero, quest, reward, paid, damage)` reports both
  the reward and the amount paid. Any shortfall goes back into the quest's
  budget.
- **Gems:** a gem quest mints one **"Gem" treasure** (schema
  `questConfig().gemTreasure`; `questSetGemTreasure(id)`, where 0 means
  none) instead of a GEM coin.
- **No fee-wallet check:** Omni required its hard-coded fee wallet to hold
  `10,000 + reward` GOLD at the start (`:149`). That is dropped, and the
  pot's cap replaces it.
- **Edits:** `questEditGold` is new. It lets the owner refill or retune a
  quest. A run keeps the numbers it started with: `questStartGold` fixes
  its end time (`goldReadyAt`) and its damage (`goldDamage`, from the
  hero's defense then), so an edit only changes runs that start after it.
  Omni read the quest at the end, so an edit to a huge duration stranded
  every hero on it (and its worn gear) for good.
- **Bounds:** a gold quest's reward is at most 10,000,000 SEND and its
  duration at most 7 days (`QuestTimeTooLong`), on create and edit.
- **Daily cap:** rewards are paid through `LibKdPot.payHero`, so they count
  against the hero's daily cap (200,000 SEND a UTC day by default).
- **Argument order:** `questGoldStart(heroId, questId)`, like
  `questStartGold` and `questGoldTime` (it was `(questId, heroId)`).
- **Names:** quests have a name for the UI.
- **Seeds:** the init seeds three quests. Omni shipped no data, so these
  numbers are the port's:

  | quest | reward | budget | min level | damage | duration |
  |---|---|---|---|---|---|
  | Village Errands | 10,000 SEND | 100,000,000 SEND | 1 | 2 | 600 s |
  | Bandit Camp | 30,000 SEND | 100,000,000 SEND | 3 | 8 | 600 s |
  | Haunted Mine | 100,000 SEND | 100,000,000 SEND | 5 | 14 | 3,600 s |

  (10, 30 and 100 GOLD rewards from a 100,000-GOLD budget each.)

**Issues fixed (`test/kingdoms/Quest.t.sol`).**

- **Budget underflow:** the budget was charged only at the END (`:189`), so
  two heroes racing for its last reward made the second `endQuestGold`
  underflow forever. The reward is now reserved at start
  (`test_BudgetIsReservedAtStart`).
- **Admin and fee wallet:** both were hard-coded; now `onlyOwner` and the
  pot (`test_CreateAndEditAreOwnerOnly`, `test_RewardIsCappedToThePot`).
- **Health underflow:** health lowered by gear mid-quest underflowed. It
  now clamps to 0 (`test_GoldQuestEndsAtZeroHealthIfGearDroppedIt`).

Village Errands was a 60-second quest; at 10 GOLD a run that let one hero
take 12,700 GOLD a day, so it is now a 10-minute quest (and capped).

**Known limits.** A gold quest cannot be abandoned, as in Omni. The reward
reserved at start is released only when the quest ends; a run lasts at most
7 days.

## Module: `monster` (prefix `monster`)

**Source → facets.** `MonsterFacet.sol` and `libraries/MonsterLib.sol`
became:

- `MonsterFacet` (18 functions): fights, stake and views;
- `MonsterAdminFacet` (6 functions): create and edit monsters;
- `libraries/LibKdMonster.sol` (`send.kingdoms.monster`);
- `init/MonsterInit.sol`.

MonsterLib held only a class enum, which `LibKdHero` covers.

**Kept (numbers).**

- **Basic fight** (`:235-252`):
  - power is max(strength, magic) and must reach the monster's hp;
  - damage is 1 if defense ≥ damage, else damage − defense, and must leave
    the hero alive;
  - the per-hero, per-monster cooldown is `cooldown/2` if agility ≥
    `cooldown/2`, else `cooldown - agility + 10`;
  - the reward is the monster's xp.
- **Magic fight** (`:254-271`):
  - magic must reach hp and mana must cover the cost;
  - the fight spends the mana;
  - xp is the reward plus the hero's stake units.
- **Stake:** each stake unit costs 1,000 GOLD (1,000,000 SEND here) and
  adds 1 xp to every magic fight (`:398-405`).
- Basic and magic fights stay **deterministic**, as in the source; so do
  treasure fights (below).

**Changed.**

- **Admin:** Omni's per-chain admin list, kept by a hard-coded EOA, became
  `onlyOwner`.
- **Treasure monsters:** Omni stored them (`:81-92, :292-316`) but shipped
  neither a create function nor a fight.
  - The port's fight is a basic fight plus a **luck meter**, per hero and
    per treasure monster: each win adds the monster's `dropChance` (a
    percentage) to the meter, and when it reaches 100 the win drops one
    treasure and the meter loses 100. A 5% monster drops on every 20th win,
    the average rate of a 5% roll, with nothing to force: a roll the caller
    sees in its own transaction (LibRandom or prevrandao) could be forced
    by reverting every miss. `monsterTreasureLuck(heroId, monsterId)` shows
    the meter. The 5% is Omni's commented-out dragon quest (`:319-344`).
  - The monster's `slot` and `equipmentSchemaId` requirement is **not
    enforced**, because gear schemas live in KB's module.
- **Rewards:** each monster kind has a `sendReward` (at most 10,000,000 SEND),
  paid from the pot through the hero's daily cap. The event
  `MonsterFought(..., reward, paid, ...)` reports both amounts. The seeded
  basic and magic monsters pay 0 (Omni's monsters gave xp only).
- **Stake lock (new):** a hero's stake can be withdrawn from 7 days after
  its last stake (`MonsterStakeLocked`, view `monsterStakeUnlockAt`).
  Without it a stake added and refunded around one magic fight bought its
  xp for nothing (100 stake units for zero seconds gave +100 xp).
- **Seeds:** the init seeds a roster (port numbers):

  Basic monsters:

  | name | xp | damage | hp | cooldown |
  |---|---|---|---|---|
  | Slime | 1 | 1 | 5 | 60 s |
  | Goblin | 3 | 13 | 11 | 300 s |
  | Orc Brute | 6 | 18 | 14 | 900 s |
  | Troll | 12 | 25 | 18 | 1,800 s |

  Magic monsters (hp is the magic needed):

  | name | xp | damage | hp | cooldown | mana cost |
  |---|---|---|---|---|---|
  | Wisp | 2 | 5 | 10 | 300 s | 1 |
  | Shade | 5 | 12 | 12 | 900 s | 2 |
  | Lich | 15 | 20 | 18 | 3,600 s | 4 |

  Treasure monsters:

  | name | xp | SEND | damage | hp | cooldown | drop |
  |---|---|---|---|---|---|---|
  | Goblin Chief | 4 | 10,000 | 14 | 12 | 3,600 s | Goblin Ear, 50% |
  | Wisp Queen | 6 | 15,000 | 12 | 13 | 7,200 s | Wisp Essence, 25% |
  | Dragon | 1 | 50,000 | 30 | 20 | 43,200 s | Dragon Scale, 5% |

  The Dragon follows the dragon quest: a 12-hour cooldown, a 5% drop and
  1 xp.

**Issues fixed (`test/kingdoms/Monster.t.sol`).**

- **prevrandao:** `_random` used `block.prevrandao`, which is 1 on
  Robinhood. There is no roll now: see `testFuzz_TreasureDropIsTheLuckMeter`
  and `test_DragonDropsOnEveryTwentiethWin`.
- **Magic cooldown:** the magic fight wrote the **basic** cooldown
  (`:270`), so magic monsters never cooled down
  (`test_MagicCooldownIsItsOwn`).
- **Wrong ids:**
  - `_createMagicMonster` stored the basic counter as its id (`:232`);
  - `_createTreasureMonster` stored it under the basic counter's key
    (`:305`).

  Each kind now uses its own id (`test_CreateUsesEachKindsOwnIds`).
- **Unstake:** `unstakeMonsterGoldBasic` CHARGED another 1,000 instead of
  refunding, and anyone could unstake any hero. Unstaking now refunds the
  holder only (`test_UnstakeRefundsOnlyTheHolder`).
- **Ghost monsters:** editing an id that did not exist wrote a ghost record.
  It now reverts `MonsterNoSuchMonster`.
- **Hard-coded admin:** replaced by `onlyOwner` (`test_AdminIsOwnerOnly`).

## Module: `arena` (prefix `arena`)

**Source → facets.** `ArenaFacet.sol` became `ArenaFacet` (24 functions),
`libraries/LibKdArena.sol` (`send.kingdoms.arena`) and `init/ArenaInit.sol`.

**Kept (numbers).**

- **Arena cooldown:** `cooldown/2` if agility ≥ `cooldown/2`, else
  `cooldown/2 - agility + 10` (`:140`).
- **Attacks:** each side attacks with strength × `(roll(0..98) + 100) / 100`
  (`:315`). Damage is the attack less defense, and an attack of at least
  health + defense takes all the health (`:255-268`). The challenger wins
  only with more health left; ties go to the host (`:269`). The damage
  persists.
- **Basic arena** (`:131-208`):
  - the host stakes the cost and waits (status 4);
  - a winning challenger takes the stake;
  - a winning host gets its stake back plus the challenger's cost;
  - the arena reopens and the host goes idle;
  - leaving refunds the stake.
- **Hill** (`:150-247`):
  - a losing challenger pays the cost to the host, who stays;
  - a winning challenger becomes the host and the old host banks its score
    (the seconds it held the hill);
  - leaving refunds the stake and banks the score.
- **Records:** wins, losses and hill scores per hero.

**Changed (SEND rule and fixes).**

- **Two-step fights (challenge, then settle).** Omni rolled inside the
  fight, and so did the first port with LibRandom; a contract challenger
  could read the winner inside its own transaction and revert every loss,
  winning 10 out of 10 fights at ~14% odds and taking host stakes at no
  risk. Now:
  - `arenaFightBasic(heroId, arenaId)` / `arenaFightHill(heroId, hillId)`
    are the **challenge**: they check the challenger as before, escrow its
    wager (the arena's cost) in the arena escrow, make it busy (status 4),
    record the challenge block and fix both heroes' strength, defense and
    current health. One challenge may be pending per arena; meanwhile no
    other challenge is accepted and the host cannot leave
    (`ArenaChallengePending`). Event `ArenaChallenged(kind, arenaId,
    challengerId, hostId, account, challengeBlock)`.
  - `arenaSettleBasic(arenaId)` / `arenaSettleHill(hillId)` are the
    **settlement**, open to anyone once `block.number > challengeBlock`
    (`ArenaSettleTooEarly`), and also while the module is paused. The rolls
    come from `blockhash(challengeBlock)` mixed with the arena and both
    hero ids (`LibRandom.fromSeed`), so they did not exist inside the
    challenge, and the settler cannot change them. The fight uses the
    numbers fixed at the challenge, so a level-up in between changes
    nothing; its result replaces both heroes' current health. Event
    `ArenaFought` at settlement, as before.
  - **Expiry:** `blockhash` returns 0 for blocks more than 256 back. A
    challenge settled after that has expired: the host wins without a fight
    (no damage) and the challenger forfeits its wager
    (`ArenaChallengeExpired(kind, arenaId, challengerId)`, then
    `ArenaFought` with both attacks 0). Without that rule a challenger who
    saw a losing hash could wait for the window to close and re-roll.
  - **Payouts** go to whoever holds each hero at settlement. Fee, records,
    escrow and the hill takeover are as before: a basic winner gets both
    stakes less the fee; on the hill a winning host gets the challenger's
    wager less the fee, and a winning challenger gets its wager back less
    the fee and takes over the old host's stake.
  - `arenaChallengeOf(kind, arenaId)` returns the pending challenge: who
    (hero and account), the host, the wager, the challenge block, the first
    block it can be settled in, and whether it can be settled yet or has
    expired.
  - On Robinhood Chain (Arbitrum Orbit) `block.number` is ArbOS's estimate
    of the L1 block number and `blockhash` is ArbOS's pseudo-random hash for
    it (0 outside the last 256 numbers, about 50 minutes). It is not known
    while the challenge's block number is current. The sequencer orders
    transactions and could in principle bias it; nobody else can.

- **Wagers:** SEND instead of GOLD. Stakes sit in the arena escrow, tracked
  in `escrowedSend`.
- **Payouts:** stakes and winnings go to whoever **holds the host hero**
  when the fight or the leave happens. Omni's `hostAddress` is dropped
  (`test_PayoutGoesToTheHostsCurrentHolder`).
- **Fight fee (new):** `arenaSetFee(bps)`, at most 1,000 bps, sends a cut of
  each fight's prize to the reward pot. It defaults to **0** to keep Omni's
  payouts, so the owner must set it for the arena to refill the pot. The fee
  falls on the prize:
  - in a basic arena, on the stake or the cost that changes hands;
  - on the hill, the losing challenger pays it, or the winning challenger
    pays it on the stake it takes over.
- **Daily faucet:** `freeGold` (an open mint of 100 GOLD per call) is
  replaced by **`arenaDailyReward(heroId)`**, the game's deliberate daily
  faucet.
  - It pays `dailyReward` from the pot: 100,000 SEND (100 GOLD) at install,
    changed with `arenaSetDailyReward` (at most 10,000,000 SEND). The
    payment is capped to
    the pot; the per-hero daily cap of quests and monsters does not apply.
  - It can be claimed once per UTC day per account **and** once per UTC day
    per hero: it opens again at 00:00 UTC. The caller must hold the hero, so
    one hero cannot be passed around to claim for many accounts.
  - When the pot is empty or the reward is 0, it reverts `ArenaPotEmpty`
    rather than use up the day.
- **Seeds:** the init seeds three arenas (port numbers): two basic arenas and
  one hill.

  | arena | kind | cost | cooldown |
  |---|---|---|---|
  | Training Pit | basic | 10,000 SEND | 600 s |
  | Champion's Ring | basic | 100,000 SEND | 3,600 s |
  | King of the Hill | hill | 50,000 SEND | 600 s |

**Issues fixed (`test/kingdoms/Arena.t.sol`).**

- **Open faucet:** `freeGold` was an open mint
  (`test_DailyRewardOncePerDayFromThePot`,
  `test_DailyRewardIsPerAccountAndPerHero`).
- **prevrandao:** the rolls used `block.prevrandao` (1 on Robinhood) inside
  the fight. They now come from the challenge block's hash at settlement
  (`testFuzz_FightMaths` checks the attack bounds, the damage, the winner
  rule and that SEND is conserved; `test_RegressionArenaLosingRollsCannotBeReverted`
  checks that a losing roll cannot be reverted).
- **Unbacked hill prize:** a winning hill challenger was credited the cost
  AND became host with no stake, so its refund or the next prize was GOLD
  from nothing. The old stake now stays in escrow as the new host's stake
  (`test_HillChallengerTakesTheHillWithTheStake`).
- **New host idle:** the new hill host was left idle, so it could quest
  while hosting and could never `leaveHillArena`. It is now in the arena
  (status 4) (same test).
- **Hard-coded admin:** replaced by `onlyOwner` (`test_OwnerFunctions`).

**Known limits.** A host cannot pull out of a challenged fight, and a
challenger cannot back out of its challenge. The sequencer could bias the
settling hash (see above).

## Pause keys

Each module's pause key is `bytes32("kingdoms.<module>")`.

| module | blocked while paused | still open |
|---|---|---|
| hero | mint | level-up, rename |
| heroDrop | claims | owner admin |
| train | starts | ends |
| quest | starts | ends (reward claims) |
| monster | fights, stake | unstake (after its 7-day lock) |
| arena | enter, challenge (`arenaFight*`), daily reward | leave, settle |

`heroFundPot`, `heroSetDailyCap` and every other owner function are never
paused.

## Tests

The Solidity tests are in `test/kingdoms/{Hero,HeroDrop,Train,Quest,Monster,Arena}.t.sol`,
with `KaFixture.sol` as the base, fuzz tests included.
`test/kingdoms/RobinhoodFit.t.sol` pins the calibrated GOLD amounts and checks
they fit Robinhood Chain's $SEND (million-SEND rewards, a 0.2-ETH player).
`test/kingdoms/Regression.t.sol` (on `KdWorldFixture.sol`, every Kingdoms
module) holds the `test_Regression…` tests of the 2026-10-24 review: arena
rerolls, forced drops, the pot faucet, zero-second stakes, stranded quests,
the owner's pot sweep, gear cycling and the stat table.

`test/kingdoms/ka-world.ts` has 2 mocha tests:

- one deploys the KA modules from `lib/world.json` and checks their selector
  counts;
- one plays a session paid from the pot and checks that no SEND is minted.

`contracts/mocks/MockKaHeroFacet.sol` (test-only) sets hero stats. It stands
in for gear and long grinds.
