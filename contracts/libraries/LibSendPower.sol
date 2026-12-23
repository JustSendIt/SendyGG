// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

/// @notice One way the game pays Send Power: a `game.<module>.<action>` kind, its base and its daily count cap.
struct SendPowerKind {
    bytes32 kind;
    uint256 base;
    uint16 dailyCap;
}

/**
 * @title LibSendPower
 * @notice How every module of the world earns Send Power for the player who
 *         acts: `earn(wallet, kind, ref)` after a key player action. Send Power
 *         is SendRH's one score (the rhPoints module, contracts/sendrh/POINTS.md
 *         "Send Power from the game"); this library only knocks on its door.
 * @dev    `earn` is a guarded self-call of the diamond-only
 *         `rhAwardGame(wallet, kind, base, ref)`, as modules reach each other
 *         only through self-calls:
 *         - it forwards exactly `EARN_GAS` and copies no return data, so
 *           earning costs a bounded amount of gas (and only what it uses: the
 *           allowance is a limit, not a charge);
 *         - before the call it requires that much gas left (`EARN_GAS_NEEDED`,
 *           since a call passes on at most 63/64 of what is left) and reverts
 *           the host action with `SendPowerNeedsGas` if not. A node's gas
 *           estimate is the least gas the action does not revert with, so the
 *           estimate always includes the whole allowance, and the award and its
 *           season credit (which needs its own 400,000 inside) always get to run;
 *         - its result is ignored, so with that gas earning never makes the
 *           host action revert: the points module missing, paused, refusing the
 *           kind or failing inside all leave the action standing.
 *
 *         Pass the player: `msg.sender` (or the winner, buyer or lender the
 *         action paid), never the diamond or an escrow. The points module maps
 *         the wallet to its Send ID (the relayed account when the diamond itself
 *         is the wallet inside `rhRelay`); a wallet with no Send ID earns
 *         nothing. `ref` names the object the action finished (a quest run, a
 *         position, a listing; `ref1(id)`, never a bare id, since ids may start
 *         at 0): the points module scopes it to the kind and the account, so
 *         each object pays an account once. 0 means no ref: the kind's daily
 *         cap alone limits it.
 *
 *         The kinds, bases and caps are this file's table (`kinds()`), which
 *         the rhPoints init registers; `earn` asks for the registered base
 *         (`REGISTERED_BASE`), so the table is the one place a number lives.
 */
library LibSendPower {
    /// @dev `rhAwardGame(address,bytes32,uint256,bytes32)`, the points module's door for the game.
    bytes4 internal constant AWARD_GAME_SELECTOR = bytes4(keccak256("rhAwardGame(address,bytes32,uint256,bytes32)"));
    /// @dev The gas one earn's self-call gets, exactly. Its dearest case is an account's first award after a
    ///      long absence: the award settles every missed day of decay (one event a day, at most 366: about
    ///      2.1M with the boards), then needs about 411,000 left for Season Hall's credit
    ///      (LibRhPoints.SEASON_GAS and its margin). test/sendrh/RhPointsGame.t.sol measures it. A typical earn
    ///      uses 60,000 to 120,000 of it (POINTS.md, "Gas"); the rest is a limit, never charged.
    uint256 internal constant EARN_GAS = 3_000_000;
    /// @dev What must be left before the call so it gets all of `EARN_GAS` (a call passes on at most 63/64
    ///      of what is left, less the call's own cost).
    uint256 internal constant EARN_GAS_NEEDED = EARN_GAS + EARN_GAS / 63 + 10_000;
    /// @dev Asks for the base the points module registered for the kind.
    uint256 internal constant REGISTERED_BASE = type(uint256).max;

    // Dust floors for the actions whose size is the player's free choice (a deposit, a donation):
    // below them the action still works and simply earns nothing.
    uint256 internal constant DUST_ETH = 1e14; // 0.0001 ETH (0.1 game ETH on the testnet)
    uint256 internal constant DUST_SEND = 1_000e18; // 1,000 SEND

    /// @notice Too little gas was left for the earn's allowance: send the action with a higher gas limit
    ///         (only the gas used is charged).
    error SendPowerNeedsGas(uint256 gasLeft, uint256 needed);

    // ------------------------------------------------------------------
    // the kinds (game.<module>.<action>); bases and caps are in `kinds()`
    // ------------------------------------------------------------------

    // Forge Peak
    bytes32 internal constant LEDGER_DEPOSIT = "game.ledger.deposit";
    // the Kingdom
    bytes32 internal constant HERO_MINT = "game.hero.mint";
    bytes32 internal constant HERO_LEVEL_UP = "game.hero.levelUp";
    bytes32 internal constant HERO_DROP_CLAIM = "game.heroDrop.claim";
    bytes32 internal constant TRAIN_SESSION = "game.train.session";
    bytes32 internal constant QUEST_GOLD = "game.quest.gold";
    bytes32 internal constant QUEST_GEM = "game.quest.gem";
    bytes32 internal constant MONSTER_FIGHT = "game.monster.fight";
    bytes32 internal constant MONSTER_STAKE = "game.monster.stake";
    bytes32 internal constant ARENA_WIN = "game.arena.win";
    bytes32 internal constant TREASURE_SWAP = "game.treasure.swap";
    bytes32 internal constant EQUIP_PUT_ON = "game.equip.putOn";
    bytes32 internal constant SHOP_BUY = "game.shop.buy";
    bytes32 internal constant CRAFT_MAKE = "game.craft.make";
    bytes32 internal constant TREASURE_DROP_CLAIM = "game.treasureDrop.claim";
    bytes32 internal constant EXCHANGE_BUY = "game.exchange.buy";
    // Send Valley (Send Farms)
    bytes32 internal constant AMM_SWAP = "game.amm.swap";
    bytes32 internal constant AMM_LIQUIDITY = "game.amm.liquidity";
    bytes32 internal constant TWAP_UPDATE = "game.twap.update";
    bytes32 internal constant REFERRAL_SET = "game.referral.set";
    bytes32 internal constant REFERRAL_CLAIM = "game.referral.claim";
    bytes32 internal constant REVENUE_CLAIM = "game.revenue.claim";
    bytes32 internal constant POL_DEPOSIT = "game.pol.deposit";
    bytes32 internal constant FEE_ROUTER_SWAP = "game.feeRouter.swap";
    bytes32 internal constant STAKING_LOCK = "game.staking.lock";
    bytes32 internal constant STAKING_EXTEND = "game.staking.extend";
    bytes32 internal constant FARM_STAKE = "game.farm.stake";
    bytes32 internal constant FARM_CLAIM = "game.farm.claim";
    bytes32 internal constant GAUGE_VOTE = "game.gauge.vote";
    bytes32 internal constant BRIBE_DEPOSIT = "game.bribe.deposit";
    bytes32 internal constant BRIBE_CLAIM = "game.bribe.claim";
    bytes32 internal constant GRANT_VOTE = "game.grant.vote";
    bytes32 internal constant GRANT_FUND = "game.grant.fund";
    bytes32 internal constant BOUNTY_ENTER = "game.bounty.enter";
    bytes32 internal constant BOUNTY_VOTE = "game.bounty.vote";
    bytes32 internal constant BOUNTY_WIN = "game.bounty.win";
    bytes32 internal constant DROP_MINT = "game.drop.mint";
    bytes32 internal constant PREMIUM_SUBSCRIBE = "game.premium.subscribe";
    bytes32 internal constant CURVE_BUY = "game.curve.buy";
    bytes32 internal constant LADDER_STAKE = "game.ladder.stake";
    bytes32 internal constant NFT_POOL_TRADE = "game.nftPool.trade";
    bytes32 internal constant NFT_LOAN_LEND = "game.nftLoan.lend";
    bytes32 internal constant NFT_LOAN_REPAY = "game.nftLoan.repay";
    // the Send Frontier
    bytes32 internal constant LEND_VAULT_DEPOSIT = "game.lendVault.deposit";
    bytes32 internal constant LEND_VAULT_REPAY = "game.lendVault.repay";
    bytes32 internal constant BNPL_PAY_OFF = "game.bnpl.payOff";
    bytes32 internal constant AUCTION_BUY = "game.auction.buy";
    bytes32 internal constant FEE_LOCKER_LOCK = "game.feeLocker.lock";
    bytes32 internal constant POSITION_MARKET_BUY = "game.positionMarket.buy";
    bytes32 internal constant BAZAAR_BUY = "game.bazaar.buy";
    bytes32 internal constant AGGREGATOR_SWAP = "game.aggregator.swap";
    bytes32 internal constant VESTING_CREATE = "game.vesting.create";
    bytes32 internal constant AIRDROP_CLAIM = "game.airdrop.claim";
    bytes32 internal constant LOCK_VAULT_LOCK = "game.lockVault.lock";
    bytes32 internal constant RESTAKING_DEPOSIT = "game.restaking.deposit";
    bytes32 internal constant HARVEST_DEPOSIT = "game.harvest.deposit";
    bytes32 internal constant STREAM_CLAIM = "game.stream.claim";
    bytes32 internal constant SEQUENCER_POST = "game.sequencer.post";
    bytes32 internal constant RUG_ESCROW_OPEN = "game.rugEscrow.open";
    bytes32 internal constant LENDING_SUPPLY = "game.lending.supply";
    bytes32 internal constant LENDING_REPAY = "game.lending.repay";
    // Sendy's Universe
    bytes32 internal constant PARTY_HOST = "game.party.host";
    // Send Farms tools (optional module)
    bytes32 internal constant FARM_TOOLS_RELOCK = "game.farmTools.relock";
    // sendling (Sendlings)
    bytes32 internal constant SENDLING_BUY = "game.sendling.buy";
    bytes32 internal constant SENDLING_CLAIM = "game.sendling.claim";
    bytes32 internal constant SENDLING_OPEN = "game.sendling.open";
    bytes32 internal constant SENDLING_ADOPT = "game.sendling.adopt";
    bytes32 internal constant SENDLING_PAT = "game.sendling.pat";
    bytes32 internal constant SENDLING_NAME = "game.sendling.name";
    bytes32 internal constant SENDLING_SETTLE_XP = "game.sendling.settleXp";
    bytes32 internal constant SENDLING_FUEL = "game.sendling.fuel";
    bytes32 internal constant SENDLING_SEND_OFF = "game.sendling.sendOff";
    // rental (Borrow a Buddy)
    bytes32 internal constant RENTAL_LIST = "game.rental.list";
    bytes32 internal constant RENTAL_TAKE = "game.rental.take";
    // offers (Bazaar Offers)
    bytes32 internal constant OFFERS_ACCEPT = "game.offers.accept";
    bytes32 internal constant OFFERS_BUY = "game.offers.buy";
    // wardrobe
    bytes32 internal constant WARDROBE_BUY = "game.wardrobe.buy";
    bytes32 internal constant WARDROBE_EQUIP = "game.wardrobe.equip";
    bytes32 internal constant WARDROBE_SET = "game.wardrobe.set";
    bytes32 internal constant WARDROBE_SAVE_LOOK = "game.wardrobe.saveLook";
    bytes32 internal constant WARDROBE_LEND = "game.wardrobe.lend";
    // workshop (Sendlings)
    bytes32 internal constant WORKSHOP_RECYCLE = "game.workshop.recycle";
    bytes32 internal constant WORKSHOP_BUILD = "game.workshop.build";
    bytes32 internal constant WORKSHOP_CRACK = "game.workshop.crack";
    // prizeDraw (Sendlings)
    bytes32 internal constant PRIZE_DRAW_ENTER = "game.prizeDraw.enter";
    // rally (Sendlings)
    bytes32 internal constant RALLY_SUBMIT = "game.rally.submit";
    // sendlingPocket (Sendlings)
    bytes32 internal constant SENDLING_POCKET_DEPOSIT = "game.sendlingPocket.deposit";
    // realm (the Kingdom Realm, contracts/realm/REALM.md)
    bytes32 internal constant REALM_JOIN = "game.realm.join";
    bytes32 internal constant REALM_EQUIP = "game.realm.equip";
    bytes32 internal constant REALM_BUY = "game.realm.buy";
    bytes32 internal constant REALM_CRAFT = "game.realm.craft";
    bytes32 internal constant REALM_LOOT = "game.realm.loot";
    bytes32 internal constant REALM_PLOT = "game.realm.plot";

    // Sendy's Present Hunt (contracts/sendlings/PRESENTS.md)
    bytes32 internal constant PRESENTS_OPEN = "game.presents.open";
    // the Sunken Treasure (contracts/sendlings/SUNKEN.md)
    bytes32 internal constant SUNKEN_FIND = "game.sunken.find";
    // Wearables (contracts/sendlings/WEARABLES.md)
    bytes32 internal constant WEARABLES_GIFT = "game.wearables.gift";

    // the Sendlands (contracts/citadel/CITADEL.md)
    bytes32 internal constant CITADEL_BANK = "game.citadel.bank";
    bytes32 internal constant CITADEL_BARTER = "game.citadel.barter";
    bytes32 internal constant CITADEL_LEVEL = "game.citadel.level";
    bytes32 internal constant CITADEL_QUEST = "game.citadel.quest";

    /// @notice Every game kind with its base and daily count cap (contracts/sendrh/POINTS.md has the
    ///         reasoning). The rhPoints init registers exactly these.
    function kinds() internal pure returns (SendPowerKind[] memory k) {
        k = new SendPowerKind[](100);
        uint256 i;
        k[i++] = SendPowerKind(LEDGER_DEPOSIT, 10, 1);
        k[i++] = SendPowerKind(HERO_MINT, 40, 3);
        k[i++] = SendPowerKind(HERO_LEVEL_UP, 25, 10);
        k[i++] = SendPowerKind(HERO_DROP_CLAIM, 30, 2);
        k[i++] = SendPowerKind(TRAIN_SESSION, 5, 4);
        k[i++] = SendPowerKind(QUEST_GOLD, 20, 8);
        k[i++] = SendPowerKind(QUEST_GEM, 10, 6);
        k[i++] = SendPowerKind(MONSTER_FIGHT, 10, 10);
        k[i++] = SendPowerKind(MONSTER_STAKE, 20, 2);
        k[i++] = SendPowerKind(ARENA_WIN, 20, 5);
        k[i++] = SendPowerKind(TREASURE_SWAP, 15, 3);
        k[i++] = SendPowerKind(EQUIP_PUT_ON, 5, 3);
        k[i++] = SendPowerKind(SHOP_BUY, 10, 3);
        k[i++] = SendPowerKind(CRAFT_MAKE, 20, 5);
        k[i++] = SendPowerKind(TREASURE_DROP_CLAIM, 20, 2);
        k[i++] = SendPowerKind(EXCHANGE_BUY, 25, 3);
        k[i++] = SendPowerKind(AMM_SWAP, 10, 5);
        k[i++] = SendPowerKind(AMM_LIQUIDITY, 20, 1);
        k[i++] = SendPowerKind(TWAP_UPDATE, 5, 4);
        k[i++] = SendPowerKind(REFERRAL_SET, 15, 1);
        k[i++] = SendPowerKind(REFERRAL_CLAIM, 10, 1);
        k[i++] = SendPowerKind(REVENUE_CLAIM, 15, 1);
        k[i++] = SendPowerKind(POL_DEPOSIT, 20, 1);
        k[i++] = SendPowerKind(FEE_ROUTER_SWAP, 10, 3);
        k[i++] = SendPowerKind(STAKING_LOCK, 50, 2);
        k[i++] = SendPowerKind(STAKING_EXTEND, 15, 1);
        k[i++] = SendPowerKind(FARM_STAKE, 20, 1);
        k[i++] = SendPowerKind(FARM_CLAIM, 10, 1);
        k[i++] = SendPowerKind(GAUGE_VOTE, 25, 2);
        k[i++] = SendPowerKind(BRIBE_DEPOSIT, 20, 1);
        k[i++] = SendPowerKind(BRIBE_CLAIM, 10, 2);
        k[i++] = SendPowerKind(GRANT_VOTE, 15, 5);
        k[i++] = SendPowerKind(GRANT_FUND, 20, 1);
        k[i++] = SendPowerKind(BOUNTY_ENTER, 15, 3);
        k[i++] = SendPowerKind(BOUNTY_VOTE, 5, 5);
        k[i++] = SendPowerKind(BOUNTY_WIN, 60, 1);
        k[i++] = SendPowerKind(DROP_MINT, 15, 3);
        k[i++] = SendPowerKind(PREMIUM_SUBSCRIBE, 30, 1);
        k[i++] = SendPowerKind(CURVE_BUY, 15, 3);
        k[i++] = SendPowerKind(LADDER_STAKE, 25, 2);
        k[i++] = SendPowerKind(NFT_POOL_TRADE, 10, 3);
        k[i++] = SendPowerKind(NFT_LOAN_LEND, 15, 2);
        k[i++] = SendPowerKind(NFT_LOAN_REPAY, 30, 2);
        k[i++] = SendPowerKind(LEND_VAULT_DEPOSIT, 15, 1);
        k[i++] = SendPowerKind(LEND_VAULT_REPAY, 30, 2);
        k[i++] = SendPowerKind(BNPL_PAY_OFF, 40, 2);
        k[i++] = SendPowerKind(AUCTION_BUY, 20, 3);
        k[i++] = SendPowerKind(FEE_LOCKER_LOCK, 40, 1);
        k[i++] = SendPowerKind(POSITION_MARKET_BUY, 25, 2);
        k[i++] = SendPowerKind(BAZAAR_BUY, 15, 3);
        k[i++] = SendPowerKind(AGGREGATOR_SWAP, 10, 3);
        k[i++] = SendPowerKind(VESTING_CREATE, 25, 1);
        k[i++] = SendPowerKind(AIRDROP_CLAIM, 15, 3);
        k[i++] = SendPowerKind(LOCK_VAULT_LOCK, 40, 1);
        k[i++] = SendPowerKind(RESTAKING_DEPOSIT, 30, 1);
        k[i++] = SendPowerKind(HARVEST_DEPOSIT, 20, 1);
        k[i++] = SendPowerKind(STREAM_CLAIM, 10, 1);
        k[i++] = SendPowerKind(SEQUENCER_POST, 10, 1);
        k[i++] = SendPowerKind(RUG_ESCROW_OPEN, 40, 1);
        k[i++] = SendPowerKind(LENDING_SUPPLY, 15, 1);
        k[i++] = SendPowerKind(LENDING_REPAY, 20, 1);
        k[i++] = SendPowerKind(PARTY_HOST, 30, 1);
        // sendling
        k[i++] = SendPowerKind(SENDLING_BUY, 15, 3);
        k[i++] = SendPowerKind(SENDLING_CLAIM, 30, 1);
        k[i++] = SendPowerKind(SENDLING_OPEN, 5, 3);
        k[i++] = SendPowerKind(SENDLING_ADOPT, 25, 3);
        k[i++] = SendPowerKind(SENDLING_PAT, 5, 2);
        k[i++] = SendPowerKind(SENDLING_NAME, 10, 1);
        // switched off (the XP rule, owner 2026-12-01): settling is bookkeeping anyone may do, not play, and its Send
        // Power would ride along as Sendling XP (lib/seeds/dayCare.ts switches it off on a world registered before)
        k[i++] = SendPowerKind(SENDLING_SETTLE_XP, 0, 1);
        k[i++] = SendPowerKind(SENDLING_FUEL, 15, 1);
        k[i++] = SendPowerKind(SENDLING_SEND_OFF, 20, 1);
        // rental
        k[i++] = SendPowerKind(RENTAL_LIST, 15, 2);
        k[i++] = SendPowerKind(RENTAL_TAKE, 20, 2);
        // offers
        k[i++] = SendPowerKind(OFFERS_ACCEPT, 15, 3);
        k[i++] = SendPowerKind(OFFERS_BUY, 15, 3);
        // wardrobe
        k[i++] = SendPowerKind(WARDROBE_BUY, 10, 3);
        k[i++] = SendPowerKind(WARDROBE_EQUIP, 5, 3);
        k[i++] = SendPowerKind(WARDROBE_SET, 25, 5);
        k[i++] = SendPowerKind(WARDROBE_SAVE_LOOK, 5, 1);
        k[i++] = SendPowerKind(WARDROBE_LEND, 15, 2);
        // workshop
        k[i++] = SendPowerKind(WORKSHOP_RECYCLE, 10, 5);
        k[i++] = SendPowerKind(WORKSHOP_BUILD, 30, 2);
        k[i++] = SendPowerKind(WORKSHOP_CRACK, 10, 3);
        // prizeDraw
        k[i++] = SendPowerKind(PRIZE_DRAW_ENTER, 10, 3);
        // rally
        k[i++] = SendPowerKind(RALLY_SUBMIT, 20, 3);
        // sendlingPocket
        k[i++] = SendPowerKind(SENDLING_POCKET_DEPOSIT, 5, 1);
        // realm
        k[i++] = SendPowerKind(REALM_JOIN, 25, 1);
        k[i++] = SendPowerKind(REALM_EQUIP, 5, 3);
        k[i++] = SendPowerKind(REALM_BUY, 10, 3);
        k[i++] = SendPowerKind(REALM_CRAFT, 20, 3);
        k[i++] = SendPowerKind(REALM_LOOT, 10, 3);
        k[i++] = SendPowerKind(REALM_PLOT, 15, 1);
        k[i++] = SendPowerKind(PRESENTS_OPEN, 15, 5);
        k[i++] = SendPowerKind(SUNKEN_FIND, 20, 5);
        k[i++] = SendPowerKind(WEARABLES_GIFT, 10, 1);
        // citadel
        k[i++] = SendPowerKind(CITADEL_BANK, 10, 3);
        k[i++] = SendPowerKind(CITADEL_BARTER, 10, 3);
        k[i++] = SendPowerKind(CITADEL_LEVEL, 10, 10);
        k[i++] = SendPowerKind(CITADEL_QUEST, 20, 5);
        k[i++] = SendPowerKind(FARM_TOOLS_RELOCK, 15, 1);
    }

    // ------------------------------------------------------------------
    // earning
    // ------------------------------------------------------------------

    /// @notice Earns `kind`'s registered base for `wallet`'s Send ID, once per `ref` (0 = no ref).
    function earn(address wallet, bytes32 kind, bytes32 ref) internal {
        earn(wallet, kind, REGISTERED_BASE, ref);
    }

    /// @notice `earn` asking for `base` (the points module pays at most the kind's registered base).
    function earn(address wallet, bytes32 kind, uint256 base, bytes32 ref) internal {
        bytes memory data = abi.encodeWithSelector(AWARD_GAME_SELECTOR, wallet, kind, base, ref);
        uint256 left = gasleft();
        if (left < EARN_GAS_NEEDED) revert SendPowerNeedsGas(left, EARN_GAS_NEEDED);
        uint256 gasCap = EARN_GAS;
        assembly ("memory-safe") {
            // the result is deliberately dropped: a failure inside, with its whole allowance, is the award's own
            pop(call(gasCap, address(), 0, add(data, 32), mload(data), 0, 0))
        }
    }

    /// @notice The ref for object `id` (never 0, which means no ref, even for an id 0).
    function ref1(uint256 id) internal pure returns (bytes32) {
        return keccak256(abi.encode(id));
    }

    /// @notice A ref from two numbers (an object and its round, a hero and its level).
    function ref2(uint256 a, uint256 b) internal pure returns (bytes32) {
        return keccak256(abi.encode(a, b));
    }
}
