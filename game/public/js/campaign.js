// The campaign: a path through every part of the Send diamond, in an order
// that teaches it. Each step is done when the player has really done it on
// chain (the Codex records that), so nothing can be ticked by hand, and
// nothing is given for the world existing: it is built before anyone plays.
import { fnId } from "./game.js";
import { P, gainXP, mastered, save, stepDone } from "./state.js";
import { toast } from "./ui.js";

const fnDone = (contract, fn) => mastered(fnId(contract, fn));
const anyFn = (pairs) => pairs.some(([c, f]) => fnDone(c, f));

/**
 * Steps only the world's owner can do: on the testnet and on sendy.gg's shared world the owner is the deployer,
 * so for every other player the story leaves them out (the pot is filled, the drop lists are written and POL is
 * grown by the owner). game/meta/test/quests.test.mjs checks every other step against what the public game's cast
 * makes for a player (game/gate/cast.mjs).
 */
export const OWNER_STEPS = new Set(["k-pot", "k-drop", "f-pol"]);

// [id, title, text, [[facet, function], …] (any one of them done counts), xp]
export const KINGDOM = [
  ["k-hero", "Mint your first hero", "heroMint: a warrior, assassin or mage, paid in ETH. Heroes live in the diamond's ledger.", [["HeroFacet", "heroMint"], ["HeroDropFacet", "heroDropClaim"], ["HeroDropFacet", "heroDropClaimPaladin"]], 80],
  ["k-pot", "Fill the royal treasury", "heroFundPot: put SEND in the Kingdom's pot. Quests, monsters and the arena pay out of it, so a new kingdom pays nothing until someone fills it.", [["HeroFacet", "heroFundPot"]], 40],
  ["k-train", "Train your hero", "Rest to win back health, or train mana. It takes time, so come back for it.", [["TrainFacet", "trainStartHealth"], ["TrainFacet", "trainStartMana"]], 40],
  ["k-wake", "Bring your hero back from training", "End the rest or the meditation (trainEndHealth / trainEndMana) when it's done, so your hero is free for the next adventure.", [["TrainFacet", "trainEndHealth"], ["TrainFacet", "trainEndMana"]], 30],
  ["k-quest", "Send your hero on a quest", "Gold quests pay SEND from the Kingdom's pot; gem quests pay a Gem treasure.", [["QuestFacet", "questStartGold"], ["QuestFacet", "questStartGem"]], 50],
  ["k-quest-end", "Bring your hero home", "End the quest when it's done and collect what it earned.", [["QuestFacet", "questEndGold"], ["QuestFacet", "questEndGem"]], 50],
  ["k-fight", "Fight a monster", "Basic, magic or treasure monsters: xp, SEND and treasures for a win.", [["MonsterFacet", "monsterFightBasic"], ["MonsterFacet", "monsterFightMagic"], ["MonsterFacet", "monsterFightTreasure"]], 60],
  ["k-shop", "Buy from the shop", "Gear and potions for SEND, which refills the Kingdom's pot.", [["ShopFacet", "shopBuy"]], 40],
  ["k-equip", "Gear up", "Put gear on one of your hero's seven slots.", [["EquipFacet", "equipPutOn"]], 40],
  ["k-craft", "Craft something", "Upgrade gear or brew a potion from the recipe book.", [["CraftFacet", "craftMake"]], 60],
  ["k-treasure", "Trade up treasures", "treasureSwap at the Treasure Vault: trade treasures up the ladder, such as three Kyber Shards for a Gravity Orb (on the testnet, a Gem for a Kyber Shard too).", [["TreasureFacet", "treasureSwap"]], 50],
  ["k-arena", "Enter the arena", "Wager SEND against other heroes, in a basic arena or on the hill.", [["ArenaFacet", "arenaEnterBasic"], ["ArenaFacet", "arenaEnterHill"], ["ArenaFacet", "arenaFightBasic"], ["ArenaFacet", "arenaFightHill"]], 60],
  ["k-settle", "Settle an arena fight", "A challenge settles one block later from that block's hash, so nobody can see the roll in advance. Anyone may settle it.", [["ArenaFacet", "arenaSettleBasic"], ["ArenaFacet", "arenaSettleHill"]], 50],
  ["k-daily", "Claim the arena's daily SEND", "Once a day, from the Kingdom's pot.", [["ArenaFacet", "arenaDailyReward"]], 30],
  ["k-drop", "Claim a drop", "A hero or treasure drop your account is listed for.", [["HeroDropFacet", "heroDropClaim"], ["HeroDropFacet", "heroDropClaimPaladin"], ["TreasureDropFacet", "treasureDropClaim"]], 40],
  ["k-market", "Trade a hero on the exchange", "List a hero for SEND or ETH, or buy one another player listed.", [["ExchangeFacet", "exchangeListHero"], ["ExchangeFacet", "exchangeBuyHero"]], 60],
];
export const FARMS = [
  ["f-lp", "Open the market: add liquidity", "Put SEND and ETH in the pool for LP shares, a ledger item. The first deposit opens the market and sets its price.", [["AmmFacet", "ammAddLiquidity"], ["AmmFacet", "ammAddLiquidityEth"]], 60],
  ["f-swap", "Swap on the SEND/ETH pool", "The Send DEX: a constant-product pool of SEND and ETH.", [["AmmFacet", "ammSwapExactIn"], ["AmmFacet", "ammSwapExactOut"], ["AmmFacet", "ammSwapExactEthIn"], ["AmmFacet", "ammSwapEthForExactOut"]], 50],
  ["f-stake", "Lock SEND for veSEND", "A staking position: rewards in SEND and votes, boosted by lock length.", [["StakingFacet", "stakeLock"], ["StakingFacet", "stakeLockWithHero"]], 70],
  ["f-farm", "Farm with LP shares", "Stake LP in a farm to earn SEND, boosted by your veSEND.", [["FarmFacet", "farmStake"]], 60],
  ["f-vote", "Vote on the gauges", "Your veSEND decides how the farms share next week's SEND.", [["GaugeFacet", "gaugeVote"], ["GaugeFacet", "gaugeReveal"]], 60],
  ["f-bribe", "Bribe or claim a bribe", "Put SEND or ETH on a gauge, or claim your share as a voter.", [["BribeFacet", "bribeDeposit"], ["BribeFacet", "bribeClaim"], ["BribeFacet", "bribeClaimBatch"]], 50],
  ["f-curve", "Trade on the SEND sale curve", "Buy treasury SEND with ETH along the bonding curve, or sell it back.", [["CurveFacet", "curveBuy"], ["CurveFacet", "curveSell"]], 50],
  ["f-referral", "Set a referrer", "Name who brought you; they earn a share of your swap fees.", [["ReferralFacet", "referralSet"]], 30],
  ["f-fees", "Route the swap fees", "The fee router sends the venue's fees on to stakers and protocol-owned liquidity.", [["FeeRouterFacet", "feeRouterDistribute"], ["FeeRouterFacet", "feeRouterConvertSendFees"]], 40],
  ["f-revenue", "Claim staker revenue", "Your share of the protocol's ETH, by your veSEND.", [["RevenueFacet", "revenueClaim"], ["RevenueFacet", "revenueClaimUpTo"]], 50],
  ["f-pol", "Grow protocol-owned liquidity", "POL buys SEND and adds it to the pool.", [["PolFacet", "polAccumulate"]], 40],
  ["f-twap", "Feed the price oracle", "twapUpdate records the pool's price for time-weighted reads.", [["TwapFacet", "twapUpdate"]], 30],
  ["f-grant", "Propose or vote on a grant", "Community grants paid in milestones, voted by veSEND.", [["GrantFacet", "grantPropose"], ["GrantFacet", "grantVote"]], 50],
  ["f-bounty", "Post or enter a meme bounty", "A reward for the best meme, voted by veSEND.", [["BountyFacet", "bountyCreate"], ["BountyFacet", "bountySubmit"], ["BountyFacet", "bountyVote"]], 50],
  ["f-drop", "Mint from a launchpad drop", "An NFT collection priced in SEND or ETH.", [["DropFacet", "dropMint"], ["DropFacet", "dropCreate"]], 50],
  ["f-premium", "Go premium", "Buy premium days, or lock the pass NFT.", [["PremiumFacet", "premiumSubscribe"], ["PremiumFacet", "premiumLockPass"]], 40],
  ["f-ladder", "Climb a lighthouse ladder", "Lock SEND from 7 days to 4 years for a weighted share of the rewards.", [["LadderFacet", "ladderStake"]], 50],
  ["f-nftpool", "Trade on an NFT pool", "Buy or sell heroes, gear and drop NFTs along a price curve.", [["NftPoolFacet", "nftPoolBuy"], ["NftPoolFacet", "nftPoolSell"], ["NftPoolFacet", "nftPoolCreate"]], 60],
  ["f-nftloan", "Take or give an NFT loan", "Borrow ETH against an NFT, or lend it to another player.", [["NftLoanFacet", "nftLoanCreateOffer"], ["NftLoanFacet", "nftLoanAccept"]], 60],
  ["f-card", "Read a token card", "The on-chain picture and metadata of anything in the ledger.", [["UriFacet", "uriOf"], ["UriFacet", "uriSvgOf"], ["UriFacet", "uriJsonOf"]], 30],
];

export const FRONTIER = [
  ["fr-sequencer", "Ask the Sequencer Beacon", "sequencerIsUp: is Robinhood Chain's sequencer up and past its grace period? Attesters post the status (sequencerPost); after an outage, borrowing waits out a grace period so nobody is liquidated on a stale price.", [["SequencerFacet", "sequencerPost"], ["SequencerFacet", "sequencerIsUp"], ["SequencerFacet", "sequencerRequireUp"]], 40],
  ["fr-vesting", "Plant a vesting schedule", "vestingCreate: SEND that ripens day by day after a cliff, for anyone you name. Nobody can take it back, not even you.", [["VestingFacet", "vestingCreate"], ["VestingFacet", "vestingRelease"]], 50],
  ["fr-airdrop", "Drop SEND from the tower", "airdropCreate: fund a list of accounts behind one merkle root; each claims once before the deadline.", [["AirdropFacet", "airdropCreate"], ["AirdropFacet", "airdropClaim"]], 50],
  ["fr-lockVault", "Lock something in the vault", "lockVaultLock: SEND, ETH or LP shares, locked until a date that can only move later.", [["LockVaultFacet", "lockVaultLock"]], 40],
  ["fr-rugEscrow", "File a launch at the escrow office", "rugEscrowOpen: a launch's funds held against promises, released by milestones, refunded to backers if the team breaks them.", [["RugEscrowFacet", "rugEscrowOpen"], ["RugEscrowFacet", "rugEscrowFlag"]], 60],
  ["fr-aggregator", "Follow the Route Finder's compass", "It quotes the pool, the curve and a split between them, and fills whichever pays you most.", [["AggregatorFacet", "aggregatorBuySend"], ["AggregatorFacet", "aggregatorSellSend"]], 40],
  ["fr-auction", "Run or win a Dutch auction", "auctionCreate puts a hero, gear or a drop NFT up at a price that falls until someone buys.", [["AuctionFacet", "auctionCreate"], ["AuctionFacet", "auctionBuy"]], 50],
  ["fr-crier", "Ring the Town Crier's bell", "The crier reads the diamond's own logs and proclaims the last day's news. No transaction, just reading the chain.", () => mastered("crier"), 30],
  ["fr-stats", "Read the Stats Hall's charts", "Volume, players and value held, all counted from the chain. Pick a range to read them.", () => mastered("stats"), 30],
  ["fr-lending", "Borrow or lend at the Credit Union", "Pooled lending of ETH and SEND against each other, priced by the oracle's average.", [["LendingFacet", "lendingSupply"], ["LendingFacet", "lendingBorrow"]], 60],
  ["fr-lendVault", "Pool ETH for NFT loans", "Deposit ETH in the vault, or borrow from it against a hero or gear.", [["LendVaultFacet", "lendVaultDeposit"], ["LendVaultFacet", "lendVaultBorrow"]], 60],
  ["fr-bnpl", "Buy on layaway", "Put a down payment on an NFT and pay the rest in installments, or list one for others to.", [["BnplFacet", "bnplList"], ["BnplFacet", "bnplOpen"]], 50],
  ["fr-restaking", "Hand a relic to the shrine", "restakingDeposit: your staking position's rewards pour back into its lock on every harvest.", [["RestakingFacet", "restakingDeposit"]], 60],
  ["fr-harvest", "Fill the Harvest Silo", "Deposit LP shares; anyone may harvest the farm's SEND and plant it back as more LP.", [["HarvestFacet", "harvestDeposit"], ["HarvestFacet", "harvestRun"]], 60],
  ["fr-stream", "Step into the Revenue Stream", "ETH that flows to staking positions second by second. Sync yours in, then scoop up your share.", [["StreamFacet", "streamSync"], ["StreamFacet", "streamClaim"], ["StreamFacet", "streamFund"]], 50],
  ["fr-positionMarket", "Trade a relic at the exchange", "List a staking position for SEND or ETH, or buy one, votes and all.", [["PositionMarketFacet", "positionMarketList"], ["PositionMarketFacet", "positionMarketBuy"]], 50],
  ["fr-bazaar", "Trade at the NFT Bazaar", "A fixed-price stall for any ledger NFT; the buyer's referrer earns a cut of the fee.", [["BazaarFacet", "bazaarList"], ["BazaarFacet", "bazaarBuy"]], 40],
  ["fr-feeLocker", "Lock liquidity, keep the fees", "feeLockerLock: LP shares locked until a date or forever, still collecting their trading fees.", [["FeeLockerFacet", "feeLockerLock"], ["FeeLockerFacet", "feeLockerCollect"]], 50],
];

// Send Town (SendRH on the diamond): [id, title, text, pairs, xp, done?]. A step with no pair (signing in)
// is done by what the shell records; a Send ID an email account got through the game server's vouch counts too.
export const TOWN = [
  ["rh-join", "Get your Send ID", "rhJoin: your Send ID (numbered in joining order) and @handle, from your own wallet in one step; or an email account the game server vouches for on-chain.", [["RhAccountsFacet", "rhJoin"]], 80, () => mastered("rh-joined")],
  ["rh-signin", "Sign in to Send Town", "One signature, no gas (a sign-in message): the game server then relays your Send Town taps, so they need no wallet pop-ups.", [], 40, () => mastered("rh-signin")],
  ["rh-checkin", "Check in for XP", "rhCheckIn: XP once a day; it opens again at 00:00 UTC. The calendar's check-in does it in the same press.", [["RhPointsFacet", "rhCheckIn"]], 40],
  ["rh-post", "Post on the Send Wall", "rhSocialPost: your words live on the game server, and the chain keeps their salted hash, your Send ID and the time.", [["RhWallFacet", "rhSocialPost"]], 50],
  ["rh-follow", "Follow someone", "rhSocialFollow: follow a member at Frens Plaza, and their posts fill your Following feed.", [["RhGraphFacet", "rhSocialFollow"]], 40],
  ["rh-community", "Join a community", "rhCommunityJoin: one community per token. Once one goes live (ten verified holders), it adds its 10× to your XP.", [["RhCommunityFacet", "rhCommunityJoin"]], 50],
  ["rh-call", "Make a Send Call", "rhCall: go on the record that a token will run. Its X ladder settles from the pair's on-chain prices.", [["RhCallsFacet", "rhCall"]], 60],
  ["rh-ghost", "Find a ghost", "100 ghosts hide across Sendy Universe. Do what a hint says, then tap the ghost: rhEggCommit, then rhEggReveal a block later.", [["RhPointsFacet", "rhEggReveal"]], 60],
  ["rh-season", "Claim a season item", "seasonClaimItem at Season Hall: every XP you earn is season XP too, and each week of the 90-day season opens new items to claim with it, yours to wear, send or sell.", [["SeasonsFacet", "seasonClaimItem"]], 60],
];

/**
 * Steps per chapter. `where` is the screen hash that does it. The world is
 * built before anyone plays, so no step is about building it: every one is
 * something the player does with its functions. The Cutting Lab, the Crown
 * and Legends play on the player's own pocket diamond (game.js forgePocket).
 */
export function campaign() {
  const steps = [
    { ch: "Welcome to Send", id: "faucet", title: "Get test $SEND from the faucet", text: "SendFaucet.drip sends stand-in $SEND straight to your wallet (1,000,000 a drip, once a day), so you have something to play with.", where: "loc/ledger", pairs: [["SendFaucet", "drip"]], done: () => fnDone("SendFaucet", "drip"), xp: 60 },
    { ch: "Welcome to Send", id: "deposit", title: "Deposit $SEND into the ledger", text: "Approve, then ledgerDepositSend: your $SEND moves into the diamond and the ledger credits exactly what arrived after the token's 1% toll.", where: "loc/ledger", pairs: [["LedgerFacet", "ledgerDepositSend"]], done: () => fnDone("LedgerFacet", "ledgerDepositSend"), xp: 80 },
    { ch: "Welcome to Send", id: "loupe", title: "Look through the loupe", text: "Click any face of the Send diamond: the loupe tells you which facet contract serves that function.", where: "loc/forge", done: () => mastered("loupe"), xp: 50 },
    { ch: "Welcome to Send", id: "hallmarks", title: "Check the hallmarks", text: "Ask the diamond which interfaces it supports (ERC-165): Cut, Loupe, ERC-173 and ERC-6909.", where: "loc/forge", done: () => mastered("hallmarks"), xp: 50 },
    { ch: "Welcome to Send", id: "void", title: "Call into the void", text: "Call a function no facet serves and watch the fallback refuse it with FunctionNotFound.", where: "loc/forge", done: () => mastered("void"), xp: 50 },
    ...KINGDOM.map(([id, title, text, pairs, xp]) => ({ ch: "The Kingdom", id, title, text, where: "map", pairs, done: () => anyFn(pairs), xp, ownerOnly: OWNER_STEPS.has(id) })),
    ...FARMS.map(([id, title, text, pairs, xp]) => ({ ch: "Send Farms", id, title, text, where: "map", pairs, done: () => anyFn(pairs), xp, ownerOnly: OWNER_STEPS.has(id) })),
    { ch: "Side: The Cutting Lab", id: "pocket", title: "Forge your pocket diamond", text: "One transaction deploys a Send diamond of your own, reusing the world's Cut, Loupe and Ownership facets. You own it, so you can cut it.", where: "loc/lab", done: () => mastered("pocket") || Boolean(P.pockets?.length), xp: 60 },
    { ch: "Side: The Cutting Lab", id: "lab-add", title: "Cut a gem in", text: "Add ExampleFacetA's functions to your pocket diamond in one diamondCut.", where: "loc/lab", done: () => mastered("lab-add"), xp: 60 },
    { ch: "Side: The Cutting Lab", id: "lab-power", title: "Store power in the diamond", text: "setValue writes to the facet's own ERC-7201 storage slot inside your pocket diamond.", where: "loc/lab", done: () => mastered("lab-power"), xp: 40 },
    { ch: "Side: The Cutting Lab", id: "lab-echo", title: "Hear the echo", text: "whoAmI and whoSent prove a facet runs as the diamond, with your msg.sender.", where: "loc/lab", done: () => mastered("lab-echo"), xp: 40 },
    { ch: "Side: The Cutting Lab", id: "lab-replace", title: "Upgrade a function", text: "Replace version() with ExampleFacetB's: same selector, new code, and your stored power survives.", where: "loc/lab", done: () => mastered("lab-replace"), xp: 70 },
    { ch: "Side: The Cutting Lab", id: "lab-remove", title: "Chip a function off", text: "Remove func1 and func2. The loupe drops them and calls to them fall into the void.", where: "loc/lab", done: () => mastered("lab-remove"), xp: 60 },
    { ch: "Side: The Cutting Lab", id: "lab-init", title: "Cut with a ritual", text: "Run an initialiser in the same diamondCut: the cut and the init happen in one transaction.", where: "loc/lab", done: () => mastered("lab-init"), xp: 60 },
    { ch: "Side: The Cutting Lab", id: "lab-multi", title: "Combo ritual", text: "DiamondMultiInit runs several initialisers in one cut.", where: "loc/lab", done: () => mastered("lab-multi"), xp: 60 },
    { ch: "Side: The Cutting Lab", id: "lab-atomic", title: "Watch a botched cut roll back", text: "A cut whose initialiser reverts is undone completely: nothing it added stays.", where: "loc/lab", done: () => mastered("lab-atomic"), xp: 60 },
    { ch: "Side: The Crown", id: "crown-nominate", title: "Nominate Sendy as heir", text: "transferOwnership on your pocket diamond only nominates. You still wear its crown until Sendy accepts.", where: "loc/crown", done: () => mastered("crown-nominate"), xp: 50 },
    { ch: "Side: The Crown", id: "crown-accept", title: "Sendy accepts the crown", text: "Sendy calls acceptOwnership on your pocket diamond. Now only he can cut it.", where: "loc/crown", done: () => mastered("crown-accept"), xp: 70 },
    { ch: "Side: The Crown", id: "crown-back", title: "Bring the crown home", text: "Sendy nominates you back, and you accept.", where: "loc/crown", done: () => mastered("crown-back"), xp: 70 },
    { ch: "Side: The Crown", id: "raid", title: "Fend off a Rug Raid", text: "Rugger tries to cut the Send diamond, steal its crown and drain your SEND. The contracts say no.", where: "loc/watchtower", done: () => mastered("raid"), xp: 60 },
    { ch: "Side: Legends", id: "immutable", title: "Forge a diamond with an unbreakable core", text: "ImmutableSend compiles a function into the diamond itself. Forge one, then try to remove it.", where: "loc/crown", done: () => mastered("immutable"), xp: 90 },
    { ch: "Side: Legends", id: "seal", title: "Seal a pocket diamond forever", text: "renounceOwnership: nobody can ever cut it again.", where: "loc/crown", done: () => mastered("seal"), xp: 80 },
    ...FRONTIER.map(([id, title, text, pairs, xp]) => (typeof pairs === "function" ? { ch: "Side: The Frontier", id, title, text, where: "map", done: pairs, xp } : { ch: "Side: The Frontier", id, title, text, where: "map", pairs, done: () => anyFn(pairs), xp })),
    // the HUD's Send ID chip is where joining and signing in also happen, wherever the player is
    ...TOWN.map(([id, title, text, pairs, xp, also]) => ({ ch: "Send Town", id, title, text, where: "map", pairs, done: () => anyFn(pairs) || Boolean(also?.()), xp, fallback: id === "rh-join" || id === "rh-signin" ? ".rh-chip, .hud-me" : null })),
  ];
  return steps;
}

export { anyFn, fnDone };

/** Pays out every step that has become done since the last look. */
export function settleCampaign() {
  let paid = 0;
  for (const s of campaign()) {
    const key = `camp:${s.id}`;
    if (!P.done[key] && s.done()) {
      P.done[key] = Date.now();
      paid += s.xp ?? 50;
      stepDone("campaign", s.id);
      toast(`📜 Campaign: ${s.title}`, { kind: "gold" });
    }
  }
  if (paid) gainXP(paid);
  else save();
}

export function nextStep() {
  return campaign().find((s) => !s.done());
}
