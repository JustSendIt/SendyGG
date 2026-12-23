/**
 * The cast's moves for visitors (public mode, game/PUBLIC.md). On both chains the game server signs
 * for its cast (Sendy, Rugger, …): on the testnet with their testnet-only keys, on the shared practice
 * world as built-in accounts 1–7. This machine's own page asks for any move, as before. A visitor may
 * ask only for what the game's own places ask the cast to do, decoded with the world's ABI:
 *
 *   who      a signed-in session with a Send ID (wallet or email), recorded with every move;
 *   where    the rules below, in one place (CAST_FACETS, DIAMOND_DENY, CAST_REFUSED, WORLD_ARG, ANYONE_ARGS, TO_PLAYER,
 *            GRANTS, PRICED, KEEPS, SAFE, BUY_LIKE and check()'s targets): the diamond (the functions of CAST_FACETS,
 *            an allow-list by facet, each of them classified one by one as PRICED, KEEPS or SAFE with why, minus
 *            DIAMOND_DENY and CAST_REFUSED (with why), plus single functions of other facets classified the same way;
 *            a function nobody classified is refused; every address
 *            argument a cast wallet, the diamond or zero, a token/pair/collection argument any world
 *            contract, ANYONE_ARGS's beneficiaries of permissionless actions anyone, and the visitor's
 *            own playing address in the TO_PLAYER functions), the stand-in $SEND's approve to the diamond,
 *            the faucets' drip, the meme coins' and WETH's approve to the diamond or their pairs, a pair's
 *            swapExactIn paying a cast wallet, and a pocket diamond's crown handed between the cast and
 *            the visitor (a genuine pocket only: the code game.js forgePocket deploys, its crown functions routed
 *            to the world's OwnershipFacet, read again just before the move is sent: H1);
 *   price    what a move pays someone else is read before it is sent (PRICED: the price or max-price
 *            argument, or the listing's own view) and refused above the per-move cap; a buy, bid,
 *            purchase or swap that isn't in PRICED is refused (BUY_LIKE), so a new market can't slip past;
 *   value    only to the diamond's payable functions, at most cfg.cast.value[net].move game ETH a move;
 *   paid out what each move actually cost the cast is measured: its ledger SEND and ETH just before the
 *            send and after the receipt, in the cast wallet's own send queue (ledgerOf, paidOut and
 *            countPaid below, called from gate/index.mjs and testnet.mjs signedSend's `measure`). It counts
 *            against per-Send-ID and global daily budgets;
 *            approvals and lockers handed to the visitor count when made (the value leaves later, in the
 *            visitor's own move). Once a budget is used up, refusals until 00:00 UTC;
 *   keeps    a stake, liquidity, a locker of the cast's own (KEEPS) is capped like a price but not counted as paid out;
 *   lists    what the cast puts up for sale at a visitor's price counts at once: a stake position's SEND, items;
 *   votes    a FOR vote on a grant counts the grant's payout, a bounty vote the bounty's reward, at once and once per
 *            grant or bounty per Send ID a day (decides()); an AGAINST vote and every gauge move count against a
 *            daily vote cap (castVote(), cfg.cast.votesPerAccountDay);
 *   budgets  per Send ID and for everyone, per UTC day: moves, ETH carried, value paid out, items given or listed,
 *            and per Send ID the cast's gauge and AGAINST votes.
 *
 * Anything that decodes to nothing known is refused. Refusals come back as words.
 */
import { Interface, ZeroAddress, concat, id, keccak256, zeroPadBytes } from "ethers";
import { appendFileSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sealText } from "../sendrh/atrest.mjs";
import { memKeyring } from "../sendrh/keyring.mjs";
import { isAddress, lc, utcDay } from "../sendrh/util.mjs";

/** The diamond's functions the cast never calls for a visitor, whatever the arguments: [facet or fn pattern, why]. */
export const DIAMOND_DENY = [
  [/^DiamondCutFacet\./, "cutting the diamond is its owner's"],
  [/^OwnershipFacet\./, "the diamond's crown is its keeper's"],
  [/Admin(Facet)?\./, "owner-only settings"],
  [/\.\w*Sweep\w*$/, "sweeps are the owner's"],
];

/**
 * The facets the cast plays for visitors: the modules the game's places send the cast to, as the world stood before
 * the Sendlings group (S2 of the 78d93b3 audit: a deny-list let every new module's accept, take, lend and fuel moves
 * through, unpriced). Every move on them still passes DIAMOND_DENY, BUY_LIKE, the argument rules and PRICED below.
 * A facet that isn't listed is refused whole, whatever its arguments, unless one of its functions is classified on
 * its own (PRICED, KEEPS or SAFE): a new module stays off the cast until someone decides which of its moves are safe
 * for the cast to make, and at what price. game/gate/test/cast.test.mjs fails for a world facet in neither list.
 */
export const CAST_FACETS = new Set([
  // core
  "DiamondCutFacet", "DiamondLoupeFacet", "OwnershipFacet",
  // ledger
  "LedgerFacet", "AdminFacet",
  // hero
  "HeroFacet", "HeroViewFacet",
  // heroDrop
  "HeroDropFacet",
  // train
  "TrainFacet",
  // quest
  "QuestFacet",
  // monster
  "MonsterFacet", "MonsterAdminFacet",
  // arena
  "ArenaFacet",
  // treasure
  "TreasureFacet",
  // equip
  "EquipFacet", "EquipAdminFacet",
  // shop
  "ShopFacet",
  // craft
  "CraftFacet", "CraftAdminFacet",
  // treasureDrop
  "TreasureDropFacet",
  // exchange
  "ExchangeFacet",
  // amm
  "AmmFacet", "AmmViewFacet", "AmmAdminFacet",
  // twap
  "TwapFacet",
  // referral
  "ReferralFacet",
  // revenue
  "RevenueFacet",
  // pol
  "PolFacet", "PolAdminFacet",
  // feeRouter
  "FeeRouterFacet", "FeeRouterAdminFacet",
  // staking
  "StakingFacet", "StakingExitFacet", "StakingAdminFacet", "StakingViewFacet",
  // farm
  "FarmFacet", "FarmAdminFacet", "FarmViewFacet",
  // gauge
  "GaugeFacet", "GaugeViewFacet",
  // bribe
  "BribeFacet", "BribeAdminFacet", "BribeViewFacet",
  // grant
  "GrantFacet", "GrantPayFacet", "GrantViewFacet",
  // bounty
  "BountyFacet", "BountyViewFacet",
  // drop
  "DropFacet", "DropAdminFacet", "DropViewFacet",
  // premium
  "PremiumFacet", "PremiumViewFacet",
  // curve
  "CurveFacet", "CurveViewFacet",
  // ladder
  "LadderFacet", "LadderViewFacet",
  // nftPool
  "NftPoolFacet", "NftPoolManageFacet", "NftPoolViewFacet",
  // nftLoan
  "NftLoanFacet", "NftLoanAdminFacet", "NftLoanViewFacet",
  // uri
  "UriFacet", "UriCardFacet",
  // lendVault
  "LendVaultFacet", "LendVaultAdminFacet", "LendVaultViewFacet",
  // bnpl
  "BnplFacet", "BnplViewFacet",
  // auction
  "AuctionFacet", "AuctionViewFacet",
  // feeLocker
  "FeeLockerFacet", "FeeLockerViewFacet",
  // positionMarket
  "PositionMarketFacet", "PositionMarketViewFacet",
  // bazaar
  "BazaarFacet", "BazaarViewFacet",
  // aggregator
  "AggregatorFacet", "AggregatorViewFacet",
  // vesting
  "VestingFacet", "VestingViewFacet",
  // airdrop
  "AirdropFacet", "AirdropViewFacet",
  // lockVault
  "LockVaultFacet", "LockVaultViewFacet",
  // restaking
  "RestakingFacet", "RestakingViewFacet",
  // harvest
  "HarvestFacet", "HarvestAdminFacet", "HarvestViewFacet",
  // stream
  "StreamFacet", "StreamViewFacet",
  // sequencer
  "SequencerFacet", "SequencerViewFacet",
  // rugEscrow
  "RugEscrowFacet", "RugEscrowViewFacet",
  // lending
  "LendingFacet", "LendingLiquidateFacet", "LendingAdminFacet", "LendingViewFacet",
  // rhAccounts
  "RhAccountsFacet", "RhAccountsProfileFacet", "RhModerationFacet", "RhAccountsAdminFacet", "RhAccountsViewFacet",
  // rhPoints
  "RhPointsFacet", "RhPointsViewFacet", "RhPointsGameFacet", "RhPointsSiteFacet",
  // rhSocial
  "RhWallFacet", "RhGraphFacet", "RhSocialViewFacet",
  // rhArcade
  "RhArcadeFacet", "RhArcadeViewFacet",
  // rhCommunity
  "RhCommunityFacet", "RhCommunityHooksFacet", "RhCommunityAdminFacet", "RhSquadFacet", "RhProposalFacet", "RhCommunityViewFacet", "RhSquadViewFacet",
  // rhCalls
  "RhCallsFacet", "RhCallsHopFacet", "RhCallsReactFacet", "RhCallsSettleFacet", "RhCallsViewFacet",
  // season
  "SeasonsFacet", "SeasonsViewFacet", "SeasonsAdminFacet", "SeasonServerCreditFacet",
  // party
  "PartyFacet", "PartyViewFacet", "PartyAdminFacet",
]);

/**
 * The world's facets kept off the cast on purpose (every non-view move refused), each with why: the Sendlings group's
 * modules move SEND, items or a Sendling to a counterparty the visitor picks (an offer's bidder, a rental's lister, a
 * loan's lender, a Sendling's Fuel), at prices no PRICED rule reads yet. The game's places never ask the cast for them.
 */
export const OFF_CAST = new Map([
  // rhAccounts: a wallet link is for good, and every Send-ID-based module then spends that wallet's items for its new
  // Send ID with no guard and no budget (#1 of the f4d8199 check). No place asks the cast to link; the ID Office's
  // spare wallets (practice accounts 10-14) aren't the cast and are refused for visitors anyway.
  ["RhAccountsLinkFacet", "linking a wallet hands a cast wallet to the visitor's Send ID for good"],
  ["FarmToolsFacet", "the farm tools are the player's own moves: no place asks the cast to stretch a ladder lock, fund the staking pot or restart a pool"],
  ["SendlingFacet", "Toy Boxes and adoption stake SEND for whoever holds the box"],
  ["SendlingCareFacet", "a Sendling's care is its holder's"],
  ["SendlingFuelFacet", "Fuel moves SEND into a Sendling anyone may hold"],
  ["SendlingJobsFacet", "jobs and treats are a Sendling holder's"],
  ["SendlingViewFacet", "views"],
  ["SendlingRulesViewFacet", "views"],
  ["SendlingAdminFacet", "owner-only"],
  ["SendlingPocketFacet", "a pocket pays tokens to a Sendling's holder"],
  ["WardrobeFacet", "buys and dresses: SEND to the treasury, copies to a Sendling"],
  ["WardrobeLookFacet", "look room is paid in SEND"],
  ["WardrobeLendFacet", "a loan hands copies or rent to a Send ID the visitor names"],
  ["WardrobeViewFacet", "views"],
  ["WardrobeAdminFacet", "owner-only"],
  ["WorkshopFacet", "recycles and builds spend the cast's items; a rush pays SEND"],
  ["WorkshopEggFacet", "cracks spend the cast's eggs"],
  ["WorkshopViewFacet", "views"],
  ["WorkshopAdminFacet", "owner-only"],
  ["PrizeDrawFacet", "entries spend tickets"],
  ["PrizeDrawViewFacet", "views"],
  ["PrizeDrawAdminFacet", "owner-only"],
  ["RallyFacet", "claims credit a Sendling anyone may hold"],
  ["RallyViewFacet", "views"],
  ["RallyAdminFacet", "owner-only"],
  ["RentalFacet", "a take pays the visitor's upfront to a lister the visitor picks"],
  ["RentalViewFacet", "views"],
  ["RentalAdminFacet", "owner-only"],
  // the Kingdom Realm (contracts/realm/REALM.md): a visitor's own hero, wallet and lease; no place sends the cast there
  ["RealmFacet", "buys and forges spend SEND to the treasury; heroes, outfits and leases are the visitor's own Send ID's"],
  ["RealmViewFacet", "views"],
  ["RealmAdminFacet", "owner-only"],
  // the Sendlands (contracts/citadel/CITADEL.md): banking, XP and quests are the operator's; a visitor's deposits,
  // withdrawals and barters are its own Send ID's, and no place sends the cast there
  ["CitadelFacet", "the operator banks, records XP and quests; deposits, withdrawals and barters are the visitor's own Send ID's"],
  ["CitadelViewFacet", "views"],
  ["CitadelAdminFacet", "owner-only"],
  ["PresentsFacet", "the operator's alone: it opens a present for a player standing by it in the 3D world (game/meta/presents.mjs)"],
  ["PresentsViewFacet", "views"],
  ["PresentsAdminFacet", "owner-only"],
  ["SunkenFacet", "the operator's alone: it opens a treasure chest for a player who swam down to it in the 3D world (game/meta/sunken.mjs)"],
  ["SunkenViewFacet", "views"],
  ["SunkenAdminFacet", "owner-only"],
  ["StakesFacet", "a player's own stake, from their own wallet, and the operator's pots (game/meta/sports.mjs): never a cast wallet's"],
  ["StakesViewFacet", "views"],
  ["StakesAdminFacet", "owner-only"],
  ["SendlingDayCareFacet", "checking in pays SEND for a Sendling's care, and checking out is its holder's"],
  ["SendlingDayCareViewFacet", "views"],
  ["SendlingDayCareAdminFacet", "owner-only"],
  ["WearablesFacet", "ERC-1155 transfers hand the visitor's wearables to an address the visitor names"],
  ["WearablesGiftFacet", "the operator's alone: it gives a player their welcome-back gift as they come back to the world (game/meta/wearables.mjs)"],
  ["WearablesViewFacet", "views"],
  ["WearablesAdminFacet", "owner-only"],
  ["WrapSlotViewFacet", "views"],
  ["EyesSlotViewFacet", "views"],
  ["ShoeSlotViewFacet", "views"],
  ["ShoeSlotAdminFacet", "owner-only"],
  ["ShoeSlotFacet", "a player's own Season Hall claim (relayed for their Send ID), never the cast's"],
  ["EmotesViewFacet", "views"],
  ["EmotesAdminFacet", "owner-only"],
  ["EmotesFacet", "a player's own starter set and their Sendling's emote slots (relayed for their Send ID), and the operator's gifts of earned emotes; never the cast's"],
  ["SendlingStatsViewFacet", "views"],
  ["SendlingStatsAdminFacet", "owner-only"],
  ["SendlingElementsFacet", "a holder's own skill-tree pick for its own Sendling (relayed for its Send ID), never the cast's"],
  ["SendlingElementSetsFacet", "the operator's or the owner's gift of a Sendling's element set, never a visitor's"],
  ["SendlingPlayFacet", "a Frenship credit pays nobody anything and moves nothing (the keeper sends it as a player's XP lands)"],
  ["SendlingZeroStartFacet", "views"],
  ["OffersFacet", "an accept hands the cast's items to a bidder the visitor picks, at the bidder's price"],
  ["OffersBuyFacet", "buys at a listing's price for someone else"],
  ["OffersViewFacet", "views"],
  ["OffersAdminFacet", "owner-only"],
]);

/**
 * Every non-view function of a CAST_FACETS facet is classified one by one (#11 of the f4d8199 check: the per-function
 * rule used to cover only OFF_CAST, so a facet kept on the cast still let through moves that hand the cast's items to a
 * counterparty the visitor picks, unpriced and uncounted). A function is PRICED (what it pays or puts up is read first
 * and capped), KEEPS (into a position the cast keeps), SAFE (below, with why it pays nobody), refused by CAST_REFUSED
 * (with why) or by DIAMOND_DENY / BUY_LIKE. Anything else, a function added later and classified by nobody, is refused
 * (check()), and game/gate/test/cast.test.mjs fails for it.
 */
const OWN = "it acts only on the cast's own position, listing, loan or item (the contract refuses another's): nothing goes to anyone else";
const PLAY = "the cast's own hero at play (training, quests, monsters, gear, potions, crafting): nothing of the cast's goes to anyone";
const GAINS = "the cast receives (a claim, a reward, a refund, something handed to it): nothing leaves the cast";
const UPKEEP = "permissionless upkeep: it settles, syncs, distributes or closes by the module's own rules, moving nothing of the cast's";
const SOCIAL = "a social or governance action (a post, a reaction, a follow, a join, a proposal): it moves no asset of the cast's, and any XP it gives goes by the points module's own caps";
const CREW = "every address it names must be the cast or the diamond (the argument rule): it hands nothing to anyone else";
const TREASURY = "it pays the module's fixed price to the treasury, never to a player (the measure counts it as paid out)";
const ROLE_DEMO = "only the owner, or a role the owner names, may: a place shows the contract refusing the cast, or the owner naming a cast member first; it moves no asset";
const safe = (why, ...fns) => fns.map((fn) => [fn, why]);
/** Single functions the cast may make for a visitor: [fn, why it pays nobody]. */
export const SAFE = new Map([
  ...safe(OWN,
    "LedgerFacet.ledgerDepositEth", "LedgerFacet.ledgerDepositSend",
    "HeroFacet.heroChangeName", "HeroFacet.heroLevelUp",
    "ArenaFacet.arenaLeaveBasic", "ArenaFacet.arenaLeaveHill",
    "ExchangeFacet.exchangeDelistHero",
    "StakingFacet.stakeClaim", "StakingFacet.stakeExtendLock", "StakingFacet.stakeToggleAutoMaxLock",
    "StakingExitFacet.stakeEmergencyWithdraw", "StakingExitFacet.stakeWithdraw", // (stakeEarlyWithdraw's 25% is PRICED)
    "FarmFacet.farmClaim", "FarmFacet.farmEmergencyWithdraw", "FarmFacet.farmExit", "FarmFacet.farmWithdraw", "FarmFacet.farmStake",
    "BribeFacet.bribeRefund",
    "GrantPayFacet.grantCancel",
    "BountyFacet.bountyCancel",
    "DropFacet.dropCancel", "DropFacet.dropWithdraw",
    "PremiumFacet.premiumCancel", "PremiumFacet.premiumLockPass", "PremiumFacet.premiumUnlockPass",
    "CurveFacet.curveClaimOpenerFees",
    "LadderFacet.ladderWithdraw", // (an early or emergency exit's penalty is PRICED)
    "NftPoolFacet.nftPoolRemoveLiquidity",
    "NftPoolManageFacet.nftPoolCancel", "NftPoolManageFacet.nftPoolCancelOwner", "NftPoolManageFacet.nftPoolClaimLpFees",
    "NftPoolManageFacet.nftPoolClaimPriorOwnerFees", "NftPoolManageFacet.nftPoolExecute", "NftPoolManageFacet.nftPoolPropose",
    "NftPoolManageFacet.nftPoolSetPoolPaused",
    "NftLoanFacet.nftLoanCancelOffer",
    "LendVaultFacet.lendVaultRedeem", "LendVaultFacet.lendVaultWithdraw",
    "BnplFacet.bnplCancel", "BnplFacet.bnplGiveUp",
    "AuctionFacet.auctionCancel",
    "FeeLockerFacet.feeLockerCollect", "FeeLockerFacet.feeLockerExtend", "FeeLockerFacet.feeLockerUnlock",
    "PositionMarketFacet.positionMarketCancel",
    "BazaarFacet.bazaarCancel",
    "AirdropFacet.airdropReclaim",
    "LockVaultFacet.lockVaultCancelOwner", "LockVaultFacet.lockVaultExtend", "LockVaultFacet.lockVaultWithdraw",
    "RestakingFacet.restakingDeposit", "RestakingFacet.restakingHarvest", "RestakingFacet.restakingSetPayout", "RestakingFacet.restakingWithdraw",
    "HarvestFacet.harvestDeposit", "HarvestFacet.harvestWithdraw",
    "LendingFacet.lendingBorrow", "LendingFacet.lendingWithdraw", "LendingFacet.lendingWithdrawCollateral",
    "RhAccountsFacet.rhAcceptTerms", "RhAccountsFacet.rhSetRelayOptIn", "RhAccountsFacet.rhShareTicket",
    "RhAccountsFacet.rhJoin", // its @handle passes the SendRH.com name rule first (gate/index.mjs practiceCast, sendrh-connect.mjs handleGuard)
    "RhAccountsProfileFacet.rhSetProfile", "RhAccountsProfileFacet.rhSetWallStyle",
    "RhArcadeFacet.rhRocketBoard", "RhArcadeFacet.rhRocketCashOut", "RhArcadeFacet.rhRocketClaim", "RhArcadeFacet.rhRocketLaunch",
    "SeasonsFacet.seasonEquip",
    "PartyFacet.partyCancel",
  ),
  ...safe(PLAY,
    "TrainFacet.trainEndHealth", "TrainFacet.trainEndMana", "TrainFacet.trainStartHealth", "TrainFacet.trainStartMana",
    "QuestFacet.questEndGem", "QuestFacet.questEndGold", "QuestFacet.questStartGem", "QuestFacet.questStartGold",
    "MonsterFacet.monsterFightBasic", "MonsterFacet.monsterFightMagic", "MonsterFacet.monsterFightTreasure", "MonsterFacet.monsterStake", "MonsterFacet.monsterUnstake",
    "EquipFacet.equipPutOn", "EquipFacet.equipTakeOff",
    "ShopFacet.shopUsePotion",
    "CraftFacet.craftMake",
  ),
  ...safe(GAINS,
    "ArenaFacet.arenaDailyReward",
    "TreasureDropFacet.treasureDropClaim",
    "ReferralFacet.referralClaim",
    "RevenueFacet.revenueClaim", "RevenueFacet.revenueClaimUpTo",
    "BribeFacet.bribeClaim", "BribeFacet.bribeClaimBatch",
    "BountyFacet.bountySubmit",
    "DropFacet.dropAcceptCreator",
    "LadderFacet.ladderGetReward",
    "NftPoolManageFacet.nftPoolAcceptOwner",
    "NftLoanFacet.nftLoanClaimDefault", // the cast as lender takes the NFT pledged to it, after the deadline
    "AuctionFacet.auctionClaimRebate",
    "AirdropFacet.airdropClaim",
    "LockVaultFacet.lockVaultAcceptOwner",
    "StreamFacet.streamClaim",
    "SeasonsFacet.seasonClaimChallenge", "SeasonsFacet.seasonClaimCrown", "SeasonsFacet.seasonClaimItem", "SeasonsFacet.seasonClaimPot",
    "PartyFacet.partyRedeem",
  ),
  ...safe(UPKEEP,
    "ArenaFacet.arenaSettleBasic", "ArenaFacet.arenaSettleHill",
    "AmmFacet.ammCreatePool",
    "TwapFacet.twapUpdate",
    "ReferralFacet.referralDisarm", "ReferralFacet.referralMarkBelowStake",
    "RevenueFacet.revenueDistribute", "RevenueFacet.revenueRollOver",
    "FeeRouterFacet.feeRouterAbsorb", "FeeRouterFacet.feeRouterConvertSendFees", "FeeRouterFacet.feeRouterDistribute",
    "StakingFacet.stakeCatchUp", "StakingFacet.stakeSync",
    "FarmFacet.farmCatchUp", "FarmFacet.farmRefreshBoost", "FarmFacet.farmUpdateAll",
    "GrantFacet.grantFinalize",
    "GrantPayFacet.grantLapse", "GrantPayFacet.grantLapseStale", "GrantPayFacet.grantRelease", "GrantPayFacet.grantExecuteCancelApproved",
    "BountyFacet.bountyComplete", "BountyFacet.bountyRefundStale",
    "PremiumFacet.premiumReconcile", "PremiumFacet.premiumReconcileMany",
    "CurveFacet.curveFinalizeGraduation",
    "LendVaultFacet.lendVaultSeize",
    "BnplFacet.bnplForfeit",
    "AuctionFacet.auctionSettle",
    "VestingFacet.vestingRelease", "VestingFacet.vestingReleaseAll",
    "RestakingFacet.restakingCatchUp",
    "HarvestFacet.harvestPlant", "HarvestFacet.harvestRun",
    "StreamFacet.streamCatchUp", "StreamFacet.streamNotify", "StreamFacet.streamSync", "StreamFacet.streamSyncMany",
    "RugEscrowFacet.rugEscrowApproveMilestone", "RugEscrowFacet.rugEscrowClaimRefund", "RugEscrowFacet.rugEscrowConfirm", "RugEscrowFacet.rugEscrowCure",
    "RugEscrowFacet.rugEscrowFlag", "RugEscrowFacet.rugEscrowReclaimOnSilence", "RugEscrowFacet.rugEscrowRelease",
    "LendingFacet.lendingAccrue",
    "LendingLiquidateFacet.lendingLiquidate", // the cast repays a borrower's debt for that borrower's collateral at the liquidation bonus
    "RhModerationFacet.rhProbationCheck",
    "RhPointsFacet.rhEggPayUnpaid", "RhPointsFacet.rhSettleDecay", "RhPointsFacet.rhSettleWeek",
    "RhCallsHopFacet.rhSettleHop",
    "RhCallsSettleFacet.rhObserve", "RhCallsSettleFacet.rhObserveMany", "RhCallsSettleFacet.rhSettleCall",
    "RhCommunityFacet.rhRecheck",
    "RhProposalFacet.rhProposalOpen", "RhProposalFacet.rhProposalResolve", "RhProposalFacet.rhProposalResolveDue",
    "PartyFacet.partyClose",
  ),
  ...safe(SOCIAL,
    "RhPointsFacet.rhCheckIn", "RhPointsFacet.rhEggCommit", "RhPointsFacet.rhEggReveal",
    "RhWallFacet.rhSocialComment", "RhWallFacet.rhSocialDeletePost", "RhWallFacet.rhSocialPost", "RhWallFacet.rhSocialReact", "RhWallFacet.rhSocialVote",
    "RhGraphFacet.rhSocialFollow", "RhGraphFacet.rhSocialPin", "RhGraphFacet.rhSocialUnpin", "RhGraphFacet.rhSocialUnwatch", "RhGraphFacet.rhSocialWatch",
    "RhCommunityFacet.rhCommunityJoin", "RhCommunityFacet.rhCommunityLeave", "RhCommunityFacet.rhCommunityStart",
    "RhSquadFacet.rhSquadCreate", "RhSquadFacet.rhSquadJoin", "RhSquadFacet.rhSquadLeave", "RhSquadFacet.rhSquadSetProfile",
    "RhProposalFacet.rhProposalCreate", "RhProposalFacet.rhProposalVote", "RhProposalFacet.rhProposalWithdraw",
    "RhCallsFacet.rhCall",
    "RhCallsHopFacet.rhHop",
    "RhCallsReactFacet.rhHopComment", "RhCallsReactFacet.rhHopReact",
  ),
  ...safe(CREW,
    "LedgerFacet.setOperator", // GRANTS: an operator only ever the diamond, never the visitor
    "HeroFacet.heroMint", // `to` must be the cast; the fixed mint price goes to the treasury
    "AmmFacet.ammRemoveLiquidity",
    "GrantFacet.grantPropose",
    "DropFacet.dropCreate", "DropFacet.dropTransferCreator",
    "CurveFacet.curveTransferOpener",
    "NftPoolManageFacet.nftPoolProposeOwner",
    "FeeLockerFacet.feeLockerLock", "FeeLockerFacet.feeLockerMovePayee", "FeeLockerFacet.feeLockerTransfer", // (feeLockerAdd: KEEPS, payees read)
    "VestingFacet.vestingTransfer",
    "LendingFacet.lendingRepay",
    "RhAccountsFacet.rhInviteAdd",
    "SeasonsFacet.seasonWithdrawItem",
    "SeasonsFacet.seasonPlace", // puts the board right by the season XP already earned; moves nothing of anyone's
  ),
  ...safe(TREASURY, "HeroDropFacet.heroDropClaim", "HeroDropFacet.heroDropClaimPaladin"),
  ["LadderFacet.ladderNotifyRewardAmount", "only a pool's distributor may: it sets the reward rate of SEND already in the pool's pot, moving nothing of the cast's"],
  ...safe(ROLE_DEMO,
    "AggregatorFacet.aggregatorSetFee", // Rugger tries to raise the toll: the contract refuses him
    "SeasonsFacet.seasonCredit", // the diamond-only hook, tried from outside at Season Hall: the contract refuses
  ),
]);

const OWNER_ONLY = "only the diamond's owner may: the cast holds no such role (the contract would refuse it)";
const OPERATOR_ONLY = "only the game's operator may: the cast holds no such role (the contract would refuse it)";
const MODERATOR_ONLY = "only a moderator may: the cast holds no such role (the contract would refuse it)";
const DIAMOND_ONLY = "only the diamond itself may (another module's hook): never a wallet";
const refused = (why, ...fns) => fns.map((fn) => [fn, why]);
/** Functions of CAST_FACETS facets the cast never makes for a visitor: [fn, why]. */
export const CAST_REFUSED = new Map([
  ...refused(OWNER_ONLY,
    "HeroFacet.heroFundPot", "HeroFacet.heroSetDailyCap",
    "SeasonServerCreditFacet.seasonSetServerCreditCap", // the most season XP the server may post a Send ID a day
    "HeroDropFacet.heroDropCreate", "HeroDropFacet.heroDropSetRoot",
    "QuestFacet.questCreateGold", "QuestFacet.questEditGold", "QuestFacet.questSetGemTreasure",
    "ArenaFacet.arenaCreateBasic", "ArenaFacet.arenaCreateHill", "ArenaFacet.arenaSetDailyReward", "ArenaFacet.arenaSetFee",
    "TreasureFacet.treasureCreateSchema", "TreasureFacet.treasureMint",
    "ShopFacet.shopCreateOffer", "ShopFacet.shopUpdateOffer",
    "TreasureDropFacet.treasureDropAddToList", "TreasureDropFacet.treasureDropCreateList", "TreasureDropFacet.treasureDropCreateMerkle", "TreasureDropFacet.treasureDropSetActive",
    "TwapFacet.twapResetPool", "TwapFacet.twapSetMinLiquidity", "TwapFacet.twapSetUpdateFee", "TwapFacet.twapWithdrawFees",
    "ReferralFacet.referralArmForfeiture", "ReferralFacet.referralClearBelowStakeMark", "ReferralFacet.referralForfeit", "ReferralFacet.referralSetBanned", "ReferralFacet.referralSetFeeBps",
    "RevenueFacet.revenueSetMinDistribute",
    "PolFacet.polAccumulate",
    "GrantPayFacet.grantAbortCancelApproved", "GrantPayFacet.grantProposeCancelApproved",
    "BountyFacet.bountyEmergencyCancel", "BountyFacet.bountyForceCancel", "BountyFacet.bountySetMinReward",
    "PremiumFacet.premiumSetPass", "PremiumFacet.premiumSetPrices", "PremiumFacet.premiumWithdrawToTreasury",
    "CurveFacet.curveOpenSale", "CurveFacet.curveSetConfig",
    "LadderFacet.ladderCreatePool", "LadderFacet.ladderSetDistributor",
    "NftPoolManageFacet.nftPoolSetProtocolFee",
    "BnplFacet.bnplSetMinDown", "BnplFacet.bnplSetSaleFee",
    "AuctionFacet.auctionSetFee",
    "FeeLockerFacet.feeLockerSetMinLockDuration",
    "PositionMarketFacet.positionMarketSetFee",
    "BazaarFacet.bazaarSetFee",
    "VestingFacet.vestingSetCreateFee", "VestingFacet.vestingSetLimits",
    "AirdropFacet.airdropSetMaxClaimWindow",
    "LockVaultFacet.lockVaultSetFee", "LockVaultFacet.lockVaultSetMaxDuration",
    "RestakingFacet.restakingSetBonusRate",
    "StreamFacet.streamSetDuration",
    "SequencerFacet.sequencerSetAttester", "SequencerFacet.sequencerSetGracePeriod",
    "RugEscrowFacet.rugEscrowSetCleanFee", "RugEscrowFacet.rugEscrowSetOpenings",
    "RhPointsFacet.rhEggSetHashes", "RhPointsFacet.rhSetPointKind", "RhPointsFacet.rhSetHouse",
    "RhPointsGameFacet.rhSetGameBudget", "RhPointsGameFacet.rhSetGameKind",
    "RhPointsSiteFacet.rhSetSiteBudget", "RhPointsSiteFacet.rhSetSiteKind", "RhPointsSiteFacet.rhSiteImport", "RhPointsSiteFacet.rhSiteImportClose", "RhPointsSiteFacet.rhSiteImportOpen",
    "RhGraphFacet.rhSocialSetPairSource", "RhGraphFacet.rhSocialSetQuote",
    "RhArcadeFacet.rhRocketSetRevealWindow",
    "RhSquadFacet.rhSquadOwnerOpen", "RhSquadFacet.rhSquadSetOfficial",
    "RhCallsSettleFacet.rhCallsSetFactory", "RhCallsSettleFacet.rhCallsSetFloors", "RhCallsSettleFacet.rhCallsSetHoldFloors",
  ),
  ...refused(OPERATOR_ONLY,
    "RhAccountsFacet.rhRelay", "RhAccountsFacet.rhVouch",
    "RhPointsSiteFacet.rhSiteAward", "RhPointsSiteFacet.rhSiteAwardBatch",
    "RhArcadeFacet.rhRocketCommit", "RhArcadeFacet.rhRocketReveal", "RhArcadeFacet.rhRocketDiscard",
    "PartyFacet.partyCollect",
    "SeasonServerCreditFacet.seasonServerCredit", // the game server's season posts
  ),
  ...refused(MODERATOR_ONLY,
    "RhModerationFacet.rhRestrict", "RhModerationFacet.rhStrike", "RhModerationFacet.rhUnrestrict",
    "RhWallFacet.rhSocialHideComment", "RhWallFacet.rhSocialHidePost",
    "RhArcadeFacet.rhRocketBoardHide",
  ),
  ...refused(DIAMOND_ONLY,
    "RhModerationFacet.rhFlagAccount",
    "RhPointsGameFacet.rhAwardGame",
    "RhWallFacet.rhSocialModulePost",
    "RhCommunityHooksFacet.rhCommunityOnCall", "RhCommunityHooksFacet.rhSpaceCredit", "RhCommunityHooksFacet.rhSpaceOnWall",
    "RhSquadFacet.rhSquadCredit",
  ),
  // value into a pot the visitor picks, which no place asks the cast for
  ["AirdropFacet.airdropTopUp", "it adds the cast's SEND to a drop the visitor picks, whose list the visitor may have written and whose leftovers go back to its creator"],
  ["PartyFacet.partyStart", "a party drops its host's SEND for whoever catches it, at a time the visitor picks"],
  // R9 of the c0b2dc9 check: no place renames the cast (the ID Office's rhSetHandle is the player's own move), and a
  // rename frees the cast's @handle for the visitor to take, or squats a SendRH.com member's name
  ["RhAccountsFacet.rhSetHandle", "no place renames the cast: a new @handle would free the cast's own name for someone else to take"],
  // R10: a named attester's "down" stops every Credit Union liquidation, borrow and collateral withdrawal for everyone
  // until an all-clear and its grace period. The place's demo (the contract refusing a cast member who isn't on the
  // crew) is refused by the page's own preflight read before it is ever sent, so it plays as before
  ["SequencerFacet.sequencerPost", "the beacon freezes the Credit Union's loans and liquidations for every player: only attesters the owner names post it, never a cast member for a visitor"],
]);

/** Address arguments that only name who benefits from an action anyone may take (they move nothing of the cast's). */
export const ANYONE_ARGS = new Map([
  ["LendingLiquidateFacet.lendingLiquidate", ["borrower"]],
  ["RugEscrowFacet.rugEscrowClaimRefund", ["account"]],
  ["FarmFacet.farmRefreshBoost", ["account"]],
  ["PremiumFacet.premiumReconcile", ["user"]],
  ["PremiumFacet.premiumReconcileMany", ["users"]],
  ["VestingFacet.vestingReleaseAll", ["beneficiary"]],
]);

/** Address arguments that name a token, pair or collection: any of the world's own contracts. */
export const WORLD_ARG = /^(token|tokens|tokenIn|tokenOut|pair|pairs|quote|factory|gateToken|collection)$/i;

/**
 * The functions whose recipient may be the visitor's own playing address (never a third address): every
 * gift the game's places have the cast make to the player, each priced (PRICED) so it counts against the
 * paid-out budgets. Any other function naming the visitor is refused: those move what the budgets can't
 * measure (LP, stakes, a whole position, a pool, the cast's Send ID itself).
 */
export const TO_PLAYER = new Set([
  "LedgerFacet.transfer", // Merlina's hero, Dave's SEND back at the Rug Escrow
  "LedgerFacet.transferFrom",
  "LedgerFacet.approve", // the Ledger Bank friend's allowance
  "LockVaultFacet.lockVaultProposeOwner", // Dave's locker
  "VestingFacet.vestingCreate", // Farmer Send's tree
  "ReferralFacet.referralSet", // the referral chain naming the player
  "ReferralFacet.referralUpdate",
]);

/** Ledger grants: who may be the spender or operator (an operator may move everything: never the visitor). */
const GRANTS = new Map([
  ["LedgerFacet.approve", { arg: 0, zeroAmountArg: 2, player: true }],
  ["LedgerFacet.setOperator", { arg: 0, revokeArg: 1, player: false }],
]);

/** A buy, a bid, a purchase or a swap: it must be priced (PRICED) or it is refused. */
export const BUY_LIKE = /Buy|Bid|purchase|swap/i;

const ETH = 1n;
const SEND = 2n;
const kindOf = (id) => Number(BigInt(id) >> 248n);
const KIND_LP = 1;
const KIND_STAKE = 2;
const KIND_HERO = 3;
const heroLedgerId = (heroId) => (BigInt(KIND_HERO) << 248n) | BigInt(heroId);
/** One thing a move pays or puts up: `now` counts as paid out at once; `keep` goes into a position the cast keeps. */
const cost = (id, amount, now = false) => ({ id: BigInt(id), amount: BigInt(amount), now });
const kept = (id, amount) => ({ id: BigInt(id), amount: BigInt(amount), now: false, keep: true });
/**
 * What a cast vote decides out of a shared pot (a grant's payout, a bounty's reward): counted as paid out at once (the
 * vote moves nothing of the cast's, so the measure sees nothing), and once per `key` per Send ID a UTC day (reserve()):
 * a grant or a bounty pays out at most once, however many of the cast vote for it, so a second cast vote on it adds
 * nothing more the visitor could move, and is never refused for the paid-out budgets (T8 of the a00ccec check).
 * Counting each vote would charge one 2M grant six times over (the Council's six voters) and add no protection.
 */
const decides = (id, amount, key) => ({ id: BigInt(id), amount: BigInt(amount), now: true, once: key });
/** Not a ledger id (ETH is 1, SEND 2, items by kind): one cast vote, counted against the per-Send-ID daily vote cap. */
const VOTE_ID = 0n;
const castVote = () => ({ id: VOTE_ID, amount: 1n, now: false, vote: true });

/**
 * What one move pays someone else, puts up for sale, or locks into a position of its own, read before it is
 * sent: (decoded call, ctx) => [{ id, amount, now, keep?, once?, vote? }]. `id` is a ledger id (1 ETH, 2 SEND,
 * anything else an item); `now` counts as paid out at once (an approval, a locker, a listing: the value leaves
 * later, in someone else's move, the visitor's included); `keep` goes into a position the cast still holds (a
 * stake, liquidity, a locker of its own), so it is capped per move but not counted as paid out; `once` (a cast
 * vote's payout, decides()) counts once per key per Send ID a day; `vote` (castVote()) is one against the daily
 * vote cap, no value. The max-price argument is the bound wherever there is one (a seller may change the price
 * between the check and the block); the listing's own view otherwise.
 * ctx: { view(fn, args), value, player, isPlayer(a), isCast(a), castAt(i) (the manifest's cast[i - 1]), sender }.
 */
export const PRICED = {
  // markets: what a counterparty set
  "BazaarFacet.bazaarBuy": async (p, x) => [cost((await x.view("bazaarListing", [p.args[0]])).currency, p.args[1])],
  "AuctionFacet.auctionBuy": async (p, x) => [cost((await x.view("auctionGet", [p.args[0]])).currency, p.args[2])],
  "PositionMarketFacet.positionMarketBuy": async (p, x) => [cost((await x.view("positionMarketOrder", [p.args[0]])).currency, p.args[1])],
  "ExchangeFacet.exchangeBuyHero": async (p, x) => {
    const l = await x.view("exchangeListing", [p.args[0]]);
    return [cost(l.currency, l.price)];
  },
  "BnplFacet.bnplOpen": async (p, x) => {
    const l = await x.view("bnplListing", [p.args[0]]);
    return [cost(l.currency, l.price)]; // the whole plan: its installments follow from this listing
  },
  "NftPoolFacet.nftPoolBuy": async (p) => [cost(ETH, p.args[2])],
  "LendVaultFacet.lendVaultBuyDefaulted": async (p) => [cost(ETH, p.args[1])],
  "DropFacet.dropMint": async (p, x) => [cost((await x.view("dropAt", [p.args[0]])).payToken, p.args[4])],
  "PremiumFacet.premiumSubscribe": async (p) => [cost(p.args[1] ? ETH : SEND, p.args[2])],
  "RhModerationFacet.rhBuyOut": async (p) => [cost(SEND, p.args[0])],
  "ShopFacet.shopBuy": async (p, x) => [cost(SEND, (await x.view("shopOffer", [p.args[0]])).offer.price * p.args[1])],
  // the markets' own curves and pools: what goes in
  "CurveFacet.curveBuy": async (p) => [cost(ETH, p.args[1])],
  "AggregatorFacet.aggregatorBuySend": async (p) => [cost(ETH, p.args[0])],
  "AmmFacet.ammSwapExactIn": async (p) => [cost(p.args[0][0], p.args[1])],
  "AmmFacet.ammSwapExactOut": async (p) => [cost(p.args[0][0], p.args[2])],
  "AmmFacet.ammSwapExactEthIn": async (p, x) => [cost(ETH, x.value)],
  "AmmFacet.ammSwapEthForExactOut": async (p, x) => [cost(ETH, x.value)],
  "FeeRouterFacet.feeRouterSwap": async (p) => [cost(p.args[0][0], p.args[1])],
  "TreasureFacet.treasureSwap": async () => [], // items for items, by the owner's own recipes (treasureCreateSwap is onlyOwner)
  // gifts to the visitor (TO_PLAYER): only when the visitor is the one receiving
  "LedgerFacet.transfer": async (p, x) => (x.isPlayer(p.args[0]) ? [cost(p.args[1], p.args[2])] : []),
  "LedgerFacet.transferFrom": async (p, x) => (x.isPlayer(p.args[1]) && !x.isPlayer(p.args[0]) ? [cost(p.args[2], p.args[3])] : []),
  "LedgerFacet.approve": async (p, x) => (x.isPlayer(p.args[0]) ? [cost(p.args[1], p.args[2], true)] : []),
  "LockVaultFacet.lockVaultProposeOwner": async (p, x) => {
    if (!x.isPlayer(p.args[1])) return [];
    const l = await x.view("lockVaultGet", [p.args[0]]);
    return [cost(l.item, l.amount, true)];
  },
  "VestingFacet.vestingCreate": async (p, x) => (x.isPlayer(p.args[0]) ? [cost(SEND, p.args[1])] : []),
  "ReferralFacet.referralSet": async () => [], // a share of fees, from the protocol, never the cast's
  "ReferralFacet.referralUpdate": async () => [],
  // what the cast puts up for sale at a price a visitor may set, and then buy with their own move: a stake
  // position counts its SEND at once; an item counts against the day's items; LP and stakes as tokens never
  "PositionMarketFacet.positionMarketList": async (p, x) => [cost(SEND, (await x.view("stakePosition", [p.args[0]])).amount, true)],
  "PositionMarketFacet.positionMarketUpdatePrice": async (p, x) => [cost(SEND, (await x.view("stakePosition", [(await x.view("positionMarketOrder", [p.args[0]])).positionId])).amount, true)],
  "BazaarFacet.bazaarList": async (p) => [cost(p.args[0], 1n, true)],
  "BazaarFacet.bazaarListLot": async (p) => [cost(p.args[0], p.args[1], true)],
  "BazaarFacet.bazaarUpdatePrice": async (p, x) => {
    const l = await x.view("bazaarListing", [p.args[0]]);
    return [cost(l.tokenId, l.amount > 0n ? l.amount : 1n, true)];
  },
  "ExchangeFacet.exchangeListHero": async (p) => [cost(heroLedgerId(p.args[0]), 1n, true)],
  "AuctionFacet.auctionCreate": async (p) => p.args[0].map((id) => cost(id, 1n, true)),
  "BnplFacet.bnplList": async (p) => [cost(p.args[0], 1n, true)],
  "NftPoolFacet.nftPoolSell": async (p) => p.args[1].map((id) => cost(id, 1n, true)), // into a pool someone priced
  "NftPoolFacet.nftPoolCreate": async (p, x) => [cost(ETH, x.value > p.args[2] ? x.value : p.args[2]), ...p.args[1].map((id) => cost(id, 1n, true))],
  "NftPoolFacet.nftPoolAddLiquidity": async (p, x) => [cost(ETH, x.value > p.args[2] ? x.value : p.args[2]), ...p.args[1].map((id) => cost(id, 1n, true))],
  // a loan offer: a borrower with any collateral may take the principal
  "NftLoanFacet.nftLoanCreateOffer": async (p) => [cost(ETH, p.args[2])],
  "NftLoanFacet.nftLoanCreateOfferPinned": async (p) => [cost(ETH, p.args[2])],
  // #11: the cast pledges its NFT to an offer the visitor may have made (Pepe pledges to you): an item put up, counted at
  // once, since the lender takes it at a default; and its repayment pays that lender principal and interest
  "NftLoanFacet.nftLoanAccept": async (p) => [cost(p.args[1], 1n, true)],
  "NftLoanFacet.nftLoanRepay": async (p, x) => [cost(ETH, (await x.view("nftLoanDue", [p.args[0]])).total)],
  // the hall's loans: the pledge is an item put up (the hall sells it at a default); a repayment only of the cast's
  // own loan (lendVaultRepay pays anyone's, so the visitor's own debt would be paid off), capped at what is owed
  "LendVaultFacet.lendVaultBorrow": async (p) => [cost(p.args[0], 1n, true)],
  "LendVaultFacet.lendVaultRepay": async (p, x) => {
    const l = await x.view("lendVaultLoan", [p.args[0]]);
    if (lc(l.borrower) !== x.sender) no(`the cast repays only its own hall loans (loan #${p.args[0]} is ${l.borrower}'s)`, { recipient: lc(l.borrower) });
    const owed = (await x.view("lendVaultDue", [p.args[0]])).total;
    return [cost(ETH, p.args[1] < owed ? p.args[1] : owed)];
  },
  "LendVaultFacet.lendVaultSurrender": async (p, x) => [cost((await x.view("lendVaultLoan", [p.args[0]])).tokenId, 1n, true)],
  // a buy-now-pay-later plan: anyone may pay any plan's installment, so only the cast's own plan, at what is due
  "BnplFacet.bnplPay": async (p, x) => {
    const plan = await bnplOwn(p, x);
    return [cost(plan.currency, (await x.view("bnplSchedule", [p.args[0]])).nextAmount)];
  },
  "BnplFacet.bnplPayOff": async (p, x) => {
    const plan = await bnplOwn(p, x);
    return [cost(plan.currency, plan.price - plan.paid)];
  },
  // a wager the visitor's hero may win (the arena's cost, set by the owner)
  "ArenaFacet.arenaEnterBasic": async (p, x) => [cost(SEND, (await x.view("arenaBasicAt", [p.args[1]])).cost)],
  "ArenaFacet.arenaEnterHill": async (p, x) => [cost(SEND, (await x.view("arenaHillAt", [p.args[1]])).cost)],
  "ArenaFacet.arenaFightBasic": async (p, x) => [cost(SEND, (await x.view("arenaBasicAt", [p.args[1]])).cost)],
  "ArenaFacet.arenaFightHill": async (p, x) => [cost(SEND, (await x.view("arenaHillAt", [p.args[1]])).cost)],
  // the cast's SEND or ETH into a pot or pool others (the visitor among them) draw from
  "RevenueFacet.revenueDeposit": async (p) => [cost(ETH, p.args[0])],
  "PolFacet.polDeposit": async (p) => [cost(ETH, p.args[0])],
  "FeeRouterFacet.feeRouterDepositFees": async (p) => [cost(p.args[0], p.args[1])],
  "StreamFacet.streamFund": async (p) => [cost(ETH, p.args[0])],
  "RestakingFacet.restakingFundBonus": async (p) => [cost(ETH, p.args[0])],
  "GrantFacet.grantFund": async (p) => [cost(ETH, p.args[0]), cost(SEND, p.args[1])],
  "BountyFacet.bountyCreate": async (p) => [cost(p.args[2], p.args[3])],
  "AirdropFacet.airdropCreate": async (p) => [cost(SEND, p.args[1])], // Pepe's airdrop: its list is the visitor's page's
  "LadderFacet.ladderFund": async (p) => [cost(SEND, p.args[1])],
  "BribeFacet.bribeDeposit": async (p) => [cost(p.args[2], p.args[3])],
  // the cast's SEND sold into a curve or through the route finder, at a minimum the visitor sets
  "CurveFacet.curveSell": async (p) => [cost(SEND, p.args[1])],
  "AggregatorFacet.aggregatorSellSend": async (p) => [cost(SEND, p.args[0])],
  // a launch escrow: what the cast escrows, and the backers' split the cast posts as refunder. T21 of the a00ccec check
  // (the owner's decision 10: "Let the place's own backers' split on another player's breached launch through. Allow
  // only recipients the chain itself names as that escrow's backers, never a visitor-picked one"): the chain keeps no
  // list of an escrow's backers (LibFrRugEscrow: "it cannot say who backed the launch"), so the guard builds the
  // office's own split itself, the place's fixed backers (RUG_BACKERS) at its weights, each leaf from the escrow's own
  // rugEscrowLeaf view, and lets exactly that root and total through for any launch: it pays only the cast. Any
  // other root names recipients the visitor picked: only on a launch the cast filed, counted at once at what is left
  // (R2 of the c0b2dc9 check), and refused on anyone else's, the visitor's own included
  "RugEscrowFacet.rugEscrowOpen": async (p) => [cost(p.args[0].asset, p.args[0].principal)],
  "RugEscrowFacet.rugEscrowPostRefundRoot": async (p, x) => {
    const [id, root, total] = p.args;
    if (total === RUG_BACKERS_TOTAL && lc(root) === (await rugBackersRoot(id, x))) return [];
    const e = await x.view("rugEscrowGet", [id]);
    if (x.isCast(e.creator)) return [cost(e.asset, e.seized > e.refunded ? e.seized - e.refunded : 0n, true)];
    no(`the cast posts only the office's own backers' split (${RUG_BACKERS_WORDS}) for a launch it didn't file (escrow #${id} is ${e.creator}'s)`, { recipient: lc(e.creator) });
  },
  // a penalty the cast pays to leave its own position early (R8): into the ladder's pot, which pays its stakers (the
  // visitor among them), or the treasury, while the rest comes back, so the measure sees SEND come in and counts
  // nothing: counted at once at what the position's own view says (it only falls as the lock runs down)
  "LadderFacet.ladderEarlyExit": async (p, x) => [cost(SEND, (await x.view("ladderExitPreview", [p.args[0]])).penalty, true)],
  "LadderFacet.ladderEmergencyWithdraw": async (p, x) => [cost(SEND, (await x.view("ladderExitPreview", [p.args[0]])).penalty, true)],
  "StakingExitFacet.stakeEarlyWithdraw": async (p, x) => [cost(SEND, (await x.view("stakePosition", [p.args[0]])).earlyExitPenalty, true)],
  // cast votes (R6, the owner's decision of 2026-11-17: "Don't refuse them: the places need them. Price them instead"):
  // a FOR vote on a grant counts the grant's whole milestone payout (grantAt's sendTotal and ethTotal), and a vote on a
  // bounty entry the bounty's reward, against the visitor's paid-out budgets, once per grant or bounty (decides());
  // an AGAINST vote and every gauge move (vote, seal, reveal, withdraw a seal) count one against the daily vote cap
  "GrantFacet.grantVote": async (p, x) => {
    if (!p.args[1]) return [castVote()];
    const g = await x.view("grantAt", [p.args[0]]);
    const key = `grant:${p.args[0]}`;
    return [decides(SEND, g.sendTotal, key), decides(ETH, g.ethTotal, key)];
  },
  "BountyFacet.bountyVote": async (p, x) => {
    const b = await x.view("bountyAt", [p.args[0]]);
    return [decides(b.rewardToken, b.reward, `bounty:${p.args[0]}`)];
  },
  "GaugeFacet.gaugeVote": async () => [castVote()],
  "GaugeFacet.gaugeCommit": async () => [castVote()],
  "GaugeFacet.gaugeReveal": async () => [castVote()],
  "GaugeFacet.gaugeCancelCommit": async () => [castVote()],
};

/**
 * The Launch Escrow's own backers' split (T21 of the a00ccec check): the place's BACKERS
 * (game/public/js/game/play/rugEscrow.js), [cast index, weight], where the index is C.accounts[i] on a visitor's page,
 * the world manifest's cast[i - 1]: Pepe 5, Paper Hands 3, Merlina 2. game/gate/test/cast.test.mjs holds the place to it.
 */
export const RUG_BACKERS = [[7, 5n], [3, 3n], [6, 2n]];
const RUG_BACKERS_TOTAL = RUG_BACKERS.reduce((n, [, w]) => n + w, 0n);
const RUG_BACKERS_WORDS = "Pepe 5, Paper Hands 3, Merlina 2 parts";
/** A sorted-pair keccak merkle root, an odd node moving up as it is: rugEscrow.js tree(), checked by LibSendDrop.verify. */
export function merkleRoot(leaves) {
  let level = leaves;
  while (level.length > 1) {
    const next = [];
    for (let i = 0; i < level.length; i += 2) {
      const [a, b] = [level[i], level[i + 1]];
      next.push(b === undefined ? a : BigInt(a) < BigInt(b) ? keccak256(concat([a, b])) : keccak256(concat([b, a])));
    }
    level = next;
  }
  return level[0];
}
/** The office's split of escrow `id` (lowercase), its leaves the escrow's own (rugEscrowLeaf); null without the whole cast. */
async function rugBackersRoot(id, x) {
  const leaves = [];
  for (const [k, [i, weight]] of RUG_BACKERS.entries()) {
    const account = x.castAt(i);
    if (!account) return null;
    leaves.push(await x.view("rugEscrowLeaf", [id, BigInt(k), account, weight]));
  }
  return lc(merkleRoot(leaves));
}

/** A buy-now-pay-later plan the sending cast wallet is the buyer of (else refused). */
async function bnplOwn(p, x) {
  const plan = await x.view("bnplPlan", [p.args[0]]);
  if (lc(plan.buyer) !== x.sender) no(`the cast pays only its own plans (plan #${p.args[0]} is ${plan.buyer}'s)`, { recipient: lc(plan.buyer) });
  return plan;
}

/**
 * Moves into positions the cast keeps (only the cast's own guarded moves take them out again): capped per
 * move like a price, and what the measure sees leave up to these amounts is not counted as paid out.
 */
export const KEEPS = {
  "StakingFacet.stakeLock": async (p) => [kept(SEND, p.args[0])],
  "StakingFacet.stakeLockWithHero": async (p) => [kept(SEND, p.args[0])],
  "StakingFacet.stakeIncreaseAmount": async (p) => [kept(SEND, p.args[1])],
  "LadderFacet.ladderStake": async (p) => [kept(SEND, p.args[1])],
  "AmmFacet.ammAddLiquidity": async (p) => [kept(p.args[0], p.args[2]), kept(p.args[1], p.args[3])],
  "AmmFacet.ammAddLiquidityEth": async (p, x) => [kept(p.args[0], p.args[1]), kept(ETH, x.value)],
  "LockVaultFacet.lockVaultLock": async (p) => [kept(p.args[0], p.args[1])],
  "LockVaultFacet.lockVaultIncrease": async (p, x) => [kept((await x.view("lockVaultGet", [p.args[0]])).item, p.args[1])],
  "LendingFacet.lendingSupply": async (p) => [kept(p.args[0], p.args[1])],
  "LendingFacet.lendingDepositCollateral": async (p) => [kept(p.args[0], p.args[1])],
  "LendVaultFacet.lendVaultDeposit": async (p) => [kept(ETH, p.args[0])],
  // LP into a locker the cast owns (the contract refuses another's), only when every payee of its fees is the cast
  // (R7): a locker can be handed to the cast with the visitor's own payees already set, and a forever lock never
  // gives the LP back. No place asks the cast for it (the Fee Locker's Top up is the player's own move)
  "FeeLockerFacet.feeLockerAdd": async (p, x) => {
    const l = await x.view("feeLockerGet", [p.args[0]]);
    const other = [...l.payees].map(lc).find((a) => !x.isCast(a));
    if (other !== undefined) no(`the cast adds LP only to a locker whose fees all go to the cast (locker #${p.args[0]} pays ${other})`, { recipient: other });
    return [];
  },
  // out of the ledger into the cast's own wallet, where only approve-to-the-diamond and a pair's swap reach it
  "LedgerFacet.ledgerWithdrawSend": async (p) => [kept(SEND, p.args[0])],
  "LedgerFacet.ledgerWithdrawEth": async (p) => [kept(ETH, p.args[0])],
};

/** A coin pair's swapExactIn (outside the diamond): its amount in, at most the cast's own trades (memes.js: up to 1 WETH, half a 2M bag). */
export const PAIR_CAPS = { weth: 10n ** 18n, coin: 2_000_000n * 10n ** 18n };

const ERC20 = new Interface(["function approve(address spender, uint256 amount) returns (bool)"]);
const FAUCET = new Interface(["function drip() returns (uint256)"]);
const PAIR = new Interface(["function swapExactIn(address tokenIn, uint256 amountIn, uint256 minOut, address to) returns (uint256)"]);
const CROWN = new Interface(["function acceptOwnership()", "function transferOwnership(address _newOwner)", "function facetAddress(bytes4) view returns (address)", "function owner() view returns (address)"]);
const LEDGER = new Interface(["function balanceOf(address owner, uint256 id) view returns (uint256)"]);

// --- pocket diamonds (H1 of the e099c46 check, the owner's rule) ------------------------------------------------------
// The cast takes or hands back the crown of a GENUINE pocket diamond only: one game.js forgePocket deployed. Its runtime
// code must be a build's Send or ImmutableSend (neither has immutables or linked libraries, so every pocket of one build
// has one code hash, whoever forged it and with whatever owner), and the selector the move calls must be routed, in the
// pocket's own routing table, to the world's OwnershipFacet. Then the move runs only the world's code: a visitor's
// look-alike (any contract whose facetAddress() answers the right address) and a real pocket whose owner cut
// acceptOwnership to a contract of their own are both refused. The routing is read from storage, where Send's fallback
// reads it, not asked of the pocket's loupe: a pocket's owner can cut facetAddress() to answer anything.

/** The contracts game.js forgePocket deploys as pocket diamonds (server.mjs EXTRA_CONTRACTS serves both). */
export const POCKET_CONTRACTS = ["Send", "ImmutableSend"];
/**
 * keccak256 of each pocket contract's runtime code, read from the build (`readArtifact`: Hardhat's
 * artifacts.readArtifact): { Send: hash, ImmutableSend: hash }. server.mjs gameArtifacts serves it as `pocketCode`.
 */
export async function pocketCodeOf(readArtifact) {
  const out = {};
  for (const name of POCKET_CONTRACTS) out[name] = keccak256((await readArtifact(name)).deployedBytecode);
  return out;
}
/** LibDiamond's DIAMOND_STORAGE_POSITION. */
const DIAMOND_STORAGE = id("diamond.standard.diamond.storage");
/**
 * The storage slot of LibDiamond's selectorToFacetAndPosition[selector] (DiamondStorage slot +0; a bytes4 key is
 * left-aligned in its word): the routing entry Send's fallback dispatches on. Its low 20 bytes are the facet.
 */
export const routeSlot = (selector) => keccak256(concat([zeroPadBytes(selector, 32), DIAMOND_STORAGE]));
/**
 * The builds before this rule (V11 of the 27fd58f check): lib/pocket-code.json, each entry derived from that build's own
 * artifacts by game/tools/pocket-code.mjs --add (5965e75, sendy.gg's build before this deploy, first). [{ contract,
 * hash, from }]. A pocket such a build forged keeps its crown door explicitly, not because its compiler happened to give
 * the same bytes.
 */
export const EARLIER_POCKET_CODE = (() => {
  try {
    const record = JSON.parse(readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../lib/pocket-code.json"), "utf8"));
    return (record.builds ?? []).flatMap((b) => Object.entries(b.code ?? {}).filter(([, h]) => /^0x[0-9a-fA-F]{64}$/.test(String(h))).map(([contract, hash]) => ({ contract, hash: lc(hash), from: `lib/pocket-code.json: ${String(b.commit).slice(0, 7)}` })));
  } catch {
    return [];
  }
})();
/**
 * The pocket code hashes a world knows: the running build's (`built`, as pocketCodeOf answers), the earlier builds'
 * (`earlier`: EARLIER_POCKET_CODE), and every hash a build that ran on this save recorded before, in `file` (JSON
 * { hashes: { hash: { contract, since, from? } } }), which is seeded with both. So a pocket forged under an older build
 * whose Send compiled to other code keeps its door. A Set.
 */
export function pocketCodeBook(file, built, clock = Date.now, earlier = EARLIER_POCKET_CODE) {
  const fresh = [...Object.entries(built ?? {}).map(([contract, hash]) => ({ contract, hash })), ...(earlier ?? [])].filter((x) => /^0x[0-9a-fA-F]{64}$/.test(String(x.hash)));
  let saved = {};
  if (file) {
    try {
      saved = JSON.parse(readFileSync(file, "utf8")).hashes ?? {};
    } catch {}
  }
  const add = fresh.filter((x) => !saved[lc(x.hash)]);
  if (file && add.length) {
    for (const x of add) saved[lc(x.hash)] = { contract: x.contract, since: new Date(clock()).toISOString(), ...(x.from ? { from: x.from } : {}) };
    try {
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(`${file}.tmp`, JSON.stringify({ comment: "Runtime code hashes of the pocket diamonds this game's builds forge (game/gate/cast.mjs pocketCodeBook): the cast takes a pocket's crown only at one of them", hashes: saved }, null, 2) + "\n");
      renameSync(`${file}.tmp`, file);
    } catch {}
  }
  return new Set([...Object.keys(saved), ...fresh.map((x) => x.hash)].map(lc));
}
/** The world's OwnershipFacet, and any it had before a core replace (manifest `replaced`): a pocket forged then reuses that one. */
const ownershipFacets = (w) => new Set([w?.contracts?.OwnershipFacet, ...(w?.replaced ?? []).filter((r) => r?.facet === "OwnershipFacet").flatMap((r) => [r.from, r.to])].filter((a) => isAddress(a)).map(lc));
/** ERC-173's OwnershipTransferred(previousOwner, newOwner), both indexed (LibDiamond.setContractOwner emits it). */
const OWNERSHIP_TRANSFERRED = id("OwnershipTransferred(address,address)");
const topicAddress = (t) => lc("0x" + String(t ?? "").slice(-40));
/**
 * Who lent the cast a pocket diamond's crown (V10 of the 27fd58f check), from the pocket's own OwnershipTransferred log:
 * the previous owner in the latest transfer from an account outside the cast to a cast member (a later move between
 * cast members keeps it). null when the cast never took it from anyone (a pocket born owned by the cast). The events
 * come from the pocket's own code, so only someone who held its crown could have written them, and the cast moves a
 * crown only for its lender: nobody but the lender can make the latest one.
 */
export function pocketLenderOf(logs, cast) {
  let lender = null;
  for (const l of logs ?? []) {
    if (lc(l?.topics?.[0]) !== lc(OWNERSHIP_TRANSFERRED) || (l.topics?.length ?? 0) < 3) continue;
    const [from, to] = [topicAddress(l.topics[1]), topicAddress(l.topics[2])];
    if (cast.has(to) && !cast.has(from)) lender = from === lc(ZeroAddress) ? null : from; // born owned by the cast: no lender
  }
  return lender;
}

export class CastRefusal extends Error {
  constructor(message, extra = {}) {
    super(message);
    this.code = 3;
    this.data = { preflight: true, guard: true, refusal: { name: "CastGuard", message }, ...extra };
  }
}
const no = (message, extra) => {
  throw new CastRefusal(message, extra);
};

/**
 * The places the cast may be sent, from the world's manifest: { diamond, approveSend, approveMeme, faucets, pairs, world }.
 * Practice and testnet manifests have the same shape (lib/forge-world.ts).
 */
export function castTargets(w) {
  const sendrh = w?.seeds?.sendrh ?? {};
  const memes = sendrh.memes ?? [];
  const pairs = new Set(memes.map((m) => lc(m.pair)).filter(Boolean));
  const memeTokens = new Set([...memes.map((m) => lc(m.token)), lc(w?.weth)].filter((a) => isAddress(a)));
  const faucets = new Set([lc(w?.faucet), lc(sendrh.wethFaucet), ...memes.map((m) => lc(m.faucet))].filter((a) => isAddress(a)));
  const world = new Set([lc(w?.diamond), lc(w?.sendToken), lc(w?.weth), lc(w?.v2Factory), lc(w?.faucet), ...Object.values(w?.contracts ?? {}).map(lc), ...pairs, ...memeTokens, ...faucets].filter((a) => isAddress(a)));
  return { diamond: lc(w?.diamond), sendToken: lc(w?.sendToken), weth: lc(w?.weth), memeTokens, faucets, pairs, world, cast: new Set((w?.cast ?? []).map(lc)) };
}

/**
 * @param o.net        "local" | "testnet"
 * @param o.cfg        gate/config.mjs readConfig()
 * @param o.world      () => Promise<manifest | null>
 * @param o.facets     () => Promise<[{ name, abi }]>: the world's diamond facets (lib/world.json's), for decoding
 * @param o.read       (method, params) => Promise: eth_call for the views (prices), eth_getCode and eth_getStorageAt
 *                     for the pocket-diamond check
 * @param o.ethUnit    BigInt wei of one game ETH (1e18 on practice, 1e15 on the testnet)
 * @param o.recordFile a JSON-lines file: one line per move sent for a visitor (who asked, what, the hash, what it paid),
 *                     each line encrypted under the save's keyring (`keys`, or a function answering it)
 * @param o.pocketCode () => Promise<{ Send, ImmutableSend }>: the build's pocket code hashes (pocketCodeOf); none, no pocket
 * @param o.pocketFile the save's record of the pocket code hashes of every build that ran on it (pocketCodeBook)
 */
export function createCastGuard({ net, cfg, world, facets, read, ethUnit, recordFile = null, keys = recordFile ? memKeyring(recordFile) : null, clock = Date.now, pocketCode = async () => null, pocketFile = null }) {
  let decoder = null; // { iface, owner: selector -> "Facet.fn" }
  const pockets = new Map(); // address -> true: its runtime code is a pocket diamond's (code never changes once deployed)
  let book = null; // { key, known }: pocketCodeBook's answer for the build's hashes `key`
  const used = new Map(); // `${day}:${key}` -> { moves, value, send, eth, items }
  const C = cfg.cast;
  const V = C.value[net]; // in game ETH
  const PO = C.paid[net]; // SEND in whole tokens, ETH in game ETH
  const wei = (n) => (BigInt(Math.round(n * 1e6)) * ethUnit) / 1_000_000n;
  const sendWei = (n) => BigInt(Math.round(n)) * 10n ** 18n;
  const [valueMax, valueAccountDay, valueGlobalDay] = [wei(V.move), wei(V.account), wei(V.global)];
  const caps = {
    move: { [SEND]: sendWei(PO.sendMove), [ETH]: wei(PO.ethMove) },
    account: { [SEND]: sendWei(PO.sendAccount), [ETH]: wei(PO.ethAccount) },
    global: { [SEND]: sendWei(PO.sendGlobal), [ETH]: wei(PO.ethGlobal) },
  };
  const words = (id, amount) => (BigInt(id) === SEND ? `${(amount / 10n ** 18n).toLocaleString("en-US")} SEND` : `${Number((amount * 1000n) / ethUnit) / 1000} game ETH`);

  async function diamondAbi() {
    if (decoder) return decoder;
    const fragments = [];
    const owner = new Map();
    for (const f of await facets()) {
      const i = new Interface(f.abi);
      i.forEachFunction((fn) => {
        if (owner.has(fn.selector)) return;
        owner.set(fn.selector, `${f.name}.${fn.name}`);
        fragments.push(fn);
      });
    }
    decoder = { iface: new Interface(fragments), owner };
    return decoder;
  }

  /** A view of the diamond by name (the price of a listing, a locker's contents). */
  async function view(diamond, name, args) {
    const { iface } = await diamondAbi();
    const out = await read("eth_call", [{ to: diamond, data: iface.encodeFunctionData(name, args) }, "latest"]);
    const r = iface.decodeFunctionResult(name, out);
    return r.length === 1 ? r[0] : r;
  }

  /** The pocket code hashes this world knows (pocketCodeBook): the build's and those recorded on the save before. */
  async function pocketHashes() {
    let built = null;
    try {
      built = await pocketCode();
    } catch {}
    const key = JSON.stringify(built ?? {});
    if (book?.key !== key) book = { key, known: pocketCodeBook(pocketFile, built, clock) };
    return book.known;
  }
  /**
   * A pocket diamond (H1): its runtime code is a pocket contract's, one game.js forgePocket deploys (a build's Send or
   * ImmutableSend). Only a yes is kept: a contract's code never changes once it is deployed.
   */
  async function isPocket(addr) {
    if (pockets.get(addr)) return true;
    let ok = false;
    try {
      const code = String(await read("eth_getCode", [addr, "latest"]));
      ok = /^0x[0-9a-fA-F]{2,}$/.test(code) && (await pocketHashes()).has(lc(keccak256(code)));
    } catch {}
    if (ok) pockets.set(addr, true);
    return ok;
  }
  /**
   * The facet pocket diamond `to` routes `selector` to, read from its routing table in storage (what Send's fallback
   * dispatches on), and a refusal unless it is the world's OwnershipFacet: a pocket's owner may cut its crown functions,
   * and the loupe it answers with, to a contract of their own. `reader`: a fresh read where the move is sent (pocketStill).
   */
  async function pocketRouted({ to, selector, name }, reader = read, late = false) {
    const w = await world();
    let at = null;
    try {
      const word = String(await reader("eth_getStorageAt", [to, routeSlot(selector), "latest"]));
      if (/^0x[0-9a-fA-F]{1,64}$/.test(word)) at = "0x" + word.slice(2).padStart(64, "0").slice(-40);
    } catch {}
    if (!at) no(`the cast couldn't read which code this pocket diamond's ${name} runs, so it doesn't make the move`);
    if (!ownershipFacets(w).has(lc(at))) {
      no(`on a pocket diamond the cast takes or hands back the crown only through the world's own OwnershipFacet, and this pocket's ${name} ${at === lc(ZeroAddress) ? "runs nothing" : `runs the contract at ${at}`} (its owner cut it there${late ? " while the move waited to be sent: nothing was sent" : ""})`, { pocketCut: true });
    }
  }

  const decode = (iface, data, what) => {
    let p = null;
    try {
      p = iface.parseTransaction({ data });
    } catch {}
    if (!p) no(`the cast doesn't do that for visitors: ${what} only takes the calls the game's places send`);
    return p;
  };

  /** Every address in a decoded argument (address, address[], tuples of them). */
  function addressesIn(param, value, out = []) {
    if (param.baseType === "address") out.push(lc(value));
    else if (param.baseType === "array") for (const v of value) addressesIn(param.arrayChildren, v, out);
    else if (param.baseType === "tuple") param.components.forEach((c, i) => addressesIn(c, value[i], out));
    return out;
  }

  /**
   * The per-move caps on a priced move: SEND and ETH under the caps (kept or paid); items given or put up for
   * sale at most 5 a move, counted for the day; LP and stakes as tokens never handed over or listed.
   */
  function capCosts(fn, costs) {
    let items = 0;
    for (const c of costs) {
      if (c.vote) continue; // a vote, counted against the day's votes (reserve)
      if (c.id === SEND || c.id === ETH) {
        if (c.amount > caps.move[c.id] && c.once) no(`a cast vote counts the payout it decides, and the cast backs at most ${words(c.id, caps.move[c.id])} in one move for a visitor (${fn} decides ${words(c.id, c.amount)})`, { priced: true, vote: true });
        if (c.amount > caps.move[c.id]) no(`the cast ${c.keep ? "puts" : "pays"} at most ${words(c.id, caps.move[c.id])} in one move for a visitor (${fn} would ${c.keep ? "put in" : "pay"} up to ${words(c.id, c.amount)})`, { priced: true });
      } else if (c.keep) {
        continue; // an item or LP into the cast's own position
      } else if (kindOf(c.id) === KIND_LP || kindOf(c.id) === KIND_STAKE) {
        no(`the cast doesn't hand over or sell its LP or stakes for visitors (${fn})`, { priced: true });
      } else {
        if (c.amount > 5n) no(`the cast hands over or puts up at most 5 of an item in one move (${fn})`, { priced: true });
        items += Number(c.amount);
      }
    }
    return items;
  }

  /**
   * Checks one move. `who`: { account, wallet, player } (the Send ID asking, the wallet it signed in
   * with, and the visitor's own playing address). Returns { fn, costs, items } (the priced outlay and the
   * items it gives) for reserve(); throws CastRefusal.
   */
  async function check(tx, who) {
    const w = await world();
    if (!w) no("the Send world isn't ready yet");
    const T = castTargets(w);
    const from = lc(tx.from);
    if (!T.cast.has(from)) no("the game signs only for its cast");
    const to = tx.to ? lc(tx.to) : null;
    const data = String(tx.data ?? tx.input ?? "0x");
    if (!/^0x([0-9a-fA-F]{2})*$/.test(data) || data.length > 2 + 2 * 64 * 1024) no("that isn't a move the cast makes");
    for (const k of ["value", "gas"]) if (tx[k] !== undefined && !/^0x[0-9a-fA-F]{1,64}$/.test(String(tx[k]))) no(`${k} must be a hex quantity`);
    const value = BigInt(tx.value ?? 0);
    // (the gas a move may use is checked against the server's own estimate, in gate/index.mjs and testnet.mjs: the page's `gas` is only a ceiling)
    if (!to) no("the cast deploys nothing for visitors");
    const player = who?.player ? lc(who.player) : null;
    const isPlayer = (a) => Boolean(player) && lc(a) === player && !T.cast.has(player);
    const crew = (a) => T.cast.has(a) || a === T.diamond || a === lc(ZeroAddress);
    const noValue = () => value === 0n || no("the cast sends ETH only into the diamond's own payable functions");

    if (to === T.diamond) {
      const { iface, owner } = await diamondAbi();
      const p = decode(iface, data, "the diamond");
      const fn = owner.get(p.selector) ?? p.name;
      for (const [re, why] of DIAMOND_DENY) if (re.test(fn)) no(`the cast doesn't touch that for visitors (${fn}): ${why}`);
      const facet = fn.split(".")[0];
      if (!CAST_FACETS.has(facet) && !PRICED[fn] && !KEEPS[fn] && !SAFE.has(fn)) {
        no(`the cast doesn't play ${facet} for visitors (${fn}): ${OFF_CAST.get(facet) ?? "a module the game's places never send the cast to"}`);
      }
      if (CAST_REFUSED.has(fn)) no(`the cast doesn't make that move for visitors (${fn}): ${CAST_REFUSED.get(fn)}`);
      if (p.fragment.constant) no(`${fn} is a read: nothing to send`);
      if (value > 0n && !p.fragment.payable) no(`${fn} takes no ETH`);
      if (value > valueMax) no(`a cast move may carry at most ${V.move} game ETH`);
      const priced = PRICED[fn];
      if (!priced && BUY_LIKE.test(p.name)) no(`the cast doesn't make that purchase for visitors (${fn} has no price the game reads first)`);
      // every move is classified one by one (#11): one nobody classified yet stays off the cast
      if (!priced && !KEEPS[fn] && !SAFE.has(fn)) no(`the cast doesn't make that move for visitors (${fn}): nobody has classified it yet (game/gate/cast.mjs)`);
      const g = GRANTS.get(fn);
      if (g) {
        const spender = lc(p.args[g.arg]);
        const revoking = (g.revokeArg !== undefined && p.args[g.revokeArg] === false) || (g.zeroAmountArg !== undefined && p.args[g.zeroAmountArg] === 0n);
        if (!revoking && spender !== T.diamond && !(g.player && isPlayer(spender))) no(`the cast grants its ledger only to the diamond${g.player ? " or to you" : ""}, never to ${spender}`, { recipient: spender });
      } else {
        const anyone = ANYONE_ARGS.get(fn) ?? [];
        const toPlayer = TO_PLAYER.has(fn);
        p.fragment.inputs.forEach((inp, i) => {
          if (anyone.includes(inp.name)) return;
          // a token, pair or collection may be any of the world's contracts; whoever gets, holds or runs something must
          // be the cast, or in a TO_PLAYER function the visitor themselves (priced below)
          const ok = WORLD_ARG.test(inp.name) ? (a) => crew(a) || T.world.has(a) : (a) => crew(a) || ((toPlayer || (fn === "LedgerFacet.transferFrom" && inp.name === "sender")) && isPlayer(a));
          for (const a of addressesIn(inp, p.args[i])) {
            if (!ok(a)) no(isPlayer(a) ? `the cast doesn't hand you that (${fn}): only its gifts, priced, may name you` : `the cast doesn't hand things to other players for visitors (${fn}: ${inp.name || `argument ${i + 1}`} is ${a})`, { recipient: a });
          }
        });
      }
      const ctx = { view: (name, args) => view(T.diamond, name, args), value, player, isPlayer, sender: from, isCast: (a) => T.cast.has(lc(a)), castAt: (i) => (w.cast?.[i - 1] ? lc(w.cast[i - 1]) : null) };
      const costs = [...(priced ? await priced(p, ctx) : []), ...(KEEPS[fn] ? await KEEPS[fn](p, ctx) : [])];
      return { fn, costs, items: capCosts(fn, costs) };
    }
    if (to === T.sendToken || T.memeTokens.has(to)) {
      noValue();
      const p = decode(ERC20, data, "a token");
      const spender = lc(p.args[0]);
      const ok = spender === T.diamond || (to !== T.sendToken && T.pairs.has(spender)) || p.args[1] === 0n;
      if (!ok) no(`the cast approves its tokens only for the diamond${to !== T.sendToken ? " and the coins' pairs" : ""}, never ${spender}`, { recipient: spender });
      return { fn: `${to === T.sendToken ? "MockSendToken" : "TestMemeToken"}.approve`, costs: [], items: 0 };
    }
    if (T.faucets.has(to)) {
      noValue();
      decode(FAUCET, data, "a faucet");
      return { fn: "SendFaucet.drip", costs: [], items: 0 };
    }
    if (T.pairs.has(to)) {
      noValue();
      const p = decode(PAIR, data, "a coin's pair");
      if (!T.cast.has(lc(p.args[3]))) no("the cast swaps only into its own wallets", { recipient: lc(p.args[3]) });
      const cap = lc(p.args[0]) === T.weth ? PAIR_CAPS.weth : PAIR_CAPS.coin;
      if (p.args[1] > cap) no(`the cast trades at most ${lc(p.args[0]) === T.weth ? "1 WETH" : "2,000,000 coins"} in one move on a coin's pair`, { priced: true });
      return { fn: "MockV2Pair.swapExactIn", costs: [], items: 0 };
    }
    if (!T.world.has(to) && (await isPocket(to))) {
      noValue();
      const p = decode(CROWN, data, "a pocket diamond");
      if (p.name !== "acceptOwnership" && p.name !== "transferOwnership") no("on a pocket diamond the cast only takes or hands back the crown");
      if (p.name === "transferOwnership") {
        const heir = lc(p.args[0]);
        if (!T.cast.has(heir) && !isPlayer(heir)) no("the cast hands a pocket diamond's crown only to the cast or back to you", { recipient: heir });
        // V10 of the 27fd58f check: "back to you" means the visitor who lent it, never whoever asks while the cast holds it
        let logs = null;
        try {
          logs = await read("eth_getLogs", [{ address: to, topics: [OWNERSHIP_TRANSFERRED], fromBlock: "0x0", toBlock: "latest" }]);
        } catch {}
        if (!Array.isArray(logs)) no("the cast couldn't read who lent it this pocket diamond's crown, so it doesn't hand it on");
        const lender = pocketLenderOf(logs, T.cast);
        if (!lender || !isPlayer(lender)) no(`the cast hands a pocket diamond's crown on only for the visitor who lent it to the cast${lender ? ` (${lender})` : ""}: ask from that account`, { recipient: heir, lender });
      }
      // the selector this move calls runs the world's OwnershipFacet on that pocket (read again where it is sent: pocketStill)
      const pocket = { to, selector: p.selector, name: p.name };
      await pocketRouted(pocket);
      return { fn: `OwnershipFacet.${p.name} (pocket diamond)`, costs: [], items: 0, pocket };
    }
    // a contract that only looks like a pocket diamond (H1) lands here too
    no("that isn't one of the game's contracts: the cast only plays the Send world and the pocket diamonds the game forges");
  }

  // --- what a move cost the cast ---------------------------------------------------------------------
  /** The cast member's ledger ETH and SEND, read through `reader` (a fresh read: never a cached one). */
  async function ledgerOf(address, reader = read) {
    const w = await world();
    const one = async (id) => BigInt(await reader("eth_call", [{ to: w.diamond, data: LEDGER.encodeFunctionData("balanceOf", [address, id]) }, "latest"]));
    const [eth, send] = await Promise.all([one(ETH), one(SEND)]);
    return { eth, send };
  }
  /**
   * What left the cast's ledger in a move (msg.value counts: payable functions wrap it into the ledger first),
   * less what went into a position the cast keeps (`costs`' keep entries, from check()).
   */
  const paidOut = (before, after, value = 0n, costs = []) => {
    const keep = (id) => costs.filter((c) => c.keep && c.id === id).reduce((n, c) => n + c.amount, 0n);
    const left = (a, b, k) => (a > b + k ? a - b - k : 0n);
    return { eth: left(before.eth + BigInt(value), after.eth, keep(ETH)), send: left(before.send, after.send, keep(SEND)) };
  };

  // --- budgets, per UTC day ---------------------------------------------------------------------
  const bucket = (key) => {
    const k = `${utcDay(clock())}:${key}`;
    let b = used.get(k);
    if (!b) {
      if (used.size > 20_000) for (const old of used.keys()) if (!old.startsWith(utcDay(clock()))) used.delete(old);
      used.set(k, (b = { moves: 0, value: 0n, [SEND]: 0n, [ETH]: 0n, items: 0, votes: 0, once: new Map() }));
    }
    return b;
  };
  /**
   * Takes one move from today's budgets, or refuses: the move itself, the ETH it carries, room in the
   * paid-out budgets (none left, or a priced cost that doesn't fit), items given, and cast votes (the daily
   * vote cap). Costs marked `now` count as paid out here; the rest is counted after the move (countPaid).
   * Give it back with refund() if nothing was sent.
   *
   * A cost with a `once` key (what a cast vote decides: decides()) counts the first time this Send ID holds that
   * key today and never again that day; the key is held by every reservation that named it, and its charge is
   * given back only when the last of them is refunded (so a vote that fails its preflight can't strip the charge
   * from one that was sent alongside it). A move whose costs are all keys already held costs nothing more, so the
   * paid-out budgets never refuse it, not even once they are used up (T8 of the a00ccec check).
   */
  function reserve(account, value = 0n, { costs = [], items = 0 } = {}) {
    const mine = bucket(`a${account}`);
    const all = bucket("all");
    if (mine.moves >= C.perAccountDay) no(`the cast has made ${C.perAccountDay} moves for you today: they rest until 00:00 UTC`, { daily: true });
    if (all.moves >= C.globalDay) no("the cast has made all the moves they make for visitors today: they rest until 00:00 UTC", { daily: true, global: true });
    if (mine.value + value > valueAccountDay) no(`the cast spends at most ${V.account} game ETH a day for you`, { daily: true });
    if (all.value + value > valueGlobalDay) no("the cast has spent all the ETH they spend for visitors today: back at 00:00 UTC", { daily: true, global: true });
    const sum = (list) => list.reduce((n, c) => n + c.amount, 0n);
    const fresh = costs.filter((c) => !c.vote && (!c.once || !mine.once.has(c.once))); // a held key counts nothing more
    const deciding = fresh.some((c) => c.once) ? " (a cast vote counts the payout it decides)" : "";
    // T8 of the a00ccec check (the owner's decision 5: "A vote on a grant or bounty already charged today for that Send
    // ID costs nothing more, so it is never refused for budget"): a move whose every cost is a vote's payout this Send
    // ID already holds today skips the paid-out budgets, even when that charge itself filled the day to the cap (the
    // rest of the Council or the crowd still votes). Any other move still meets them, a used-up day included
    const settled = costs.length > 0 && costs.every((c) => c.once && mine.once.has(c.once));
    const now = { [SEND]: 0n, [ETH]: 0n };
    for (const id of [SEND, ETH]) {
      const want = sum(fresh.filter((c) => c.id === id));
      if (!settled && (mine[id] >= caps.account[id] || mine[id] + want > caps.account[id])) no(`the cast has paid out what it pays for you today (${words(id, caps.account[id])})${deciding}: it rests until 00:00 UTC`, { daily: true, paidOut: true });
      if (!settled && (all[id] >= caps.global[id] || all[id] + want > caps.global[id])) no(`the cast has paid out all it pays for visitors today (${words(id, caps.global[id])})${deciding}: back at 00:00 UTC`, { daily: true, global: true, paidOut: true });
      now[id] = sum(fresh.filter((c) => c.id === id && c.now && !c.once));
    }
    if (items && mine.items + items > C.itemsPerAccountDay) no(`the cast gives you or puts up for sale at most ${C.itemsPerAccountDay} items a day for you`, { daily: true });
    const votes = costs.filter((c) => c.vote).length;
    if (votes && mine.votes + votes > C.votesPerAccountDay) no(`the cast casts at most ${C.votesPerAccountDay} gauge and against votes a day for you: they vote again after 00:00 UTC`, { daily: true, votes: true });
    mine.moves++;
    all.moves++;
    mine.value += value;
    all.value += value;
    for (const id of [SEND, ETH]) (mine[id] += now[id]), (all[id] += now[id]);
    mine.items += items;
    all.items += items;
    mine.votes += votes;
    all.votes += votes;
    const once = [...new Set(costs.filter((c) => c.once).map((c) => c.once))];
    for (const key of once) {
      const held = mine.once.get(key);
      if (held) {
        held.holders++;
        continue;
      }
      const charge = { holders: 1, [SEND]: sum(fresh.filter((c) => c.once === key && c.id === SEND)), [ETH]: sum(fresh.filter((c) => c.once === key && c.id === ETH)) };
      mine.once.set(key, charge);
      for (const id of [SEND, ETH]) (mine[id] += charge[id]), (all[id] += charge[id]);
    }
    return { account, value, day: utcDay(clock()), now, items, votes, once };
  }
  function refund(r) {
    if (!r || r.day !== utcDay(clock())) return;
    const mine = bucket(`a${r.account}`);
    const all = bucket("all");
    const less = (a, b) => (a > b ? a - b : 0n);
    for (const b of [mine, all]) {
      b.moves = Math.max(0, b.moves - 1);
      b.value = less(b.value, r.value);
      for (const id of [SEND, ETH]) b[id] = less(b[id], r.now[id]);
      b.items = Math.max(0, b.items - r.items);
      b.votes = Math.max(0, b.votes - (r.votes ?? 0));
    }
    for (const key of r.once ?? []) {
      const held = mine.once.get(key);
      if (!held || --held.holders > 0) continue;
      mine.once.delete(key);
      for (const id of [SEND, ETH]) (mine[id] = less(mine[id], held[id])), (all[id] = less(all[id], held[id]));
    }
  }
  /** Counts what a sent move measurably paid out ({ eth, send }, from paidOut()). */
  function countPaid(account, paid) {
    for (const b of [bucket(`a${account}`), bucket("all")]) {
      b[ETH] += paid?.eth ?? 0n;
      b[SEND] += paid?.send ?? 0n;
    }
  }
  /**
   * One line per move sent for a visitor: who asked (Send ID, wallet), which cast member, what, its hash and what it
   * paid. No IPs. Who asked is not on-chain (the cast signs), so every line is encrypted (game/PRIVACY.md).
   */
  function record(entry) {
    const k = typeof keys === "function" ? keys() : keys;
    if (!recordFile || !k) return;
    const big = (v) => (typeof v === "bigint" ? v.toString() : v);
    try {
      appendFileSync(recordFile, sealText(k, JSON.stringify({ at: new Date(clock()).toISOString(), net, ...entry }, (_, v) => big(v))) + "\n", { mode: 0o600 });
    } catch {}
  }
  const usage = (account) => {
    const b = bucket(`a${account}`);
    return { moves: b.moves, value: b.value, paidSend: b[SEND], paidEth: b[ETH], items: b.items, votes: b.votes };
  };

  /**
   * A pocket move (check()'s `pocket`) read again where it is sent, with `reader` (a fresh read), just before it is
   * signed: in the practice queue's step, so no move lands in between; on the testnet in the cast wallet's own queue.
   * The pocket's owner could cut its crown function between check() and the send. Throws CastRefusal (nothing sent).
   */
  const pocketStill = (pocket, reader = read) => pocketRouted(pocket, reader, true);

  return { check, pocketStill, reserve, refund, countPaid, ledgerOf, paidOut, record, usage, caps, forget: () => ((decoder = null), pockets.clear(), (book = null)) };
}
