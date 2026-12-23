// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../../ledger/LibLedger.sol";
import {LibKdHero} from "./LibKdHero.sol";

/// @notice A per-run reward (quest reward, monster SEND reward, the arena's
///         daily reward) or the per-hero daily cap is above its bound.
error KdRewardTooHigh(uint256 amount, uint256 max);
/// @notice The hero changed hands less than a day ago, so it cannot claim
///         a pot reward yet (`readyAt`).
error KdHeroSettlingIn(uint256 heroId, uint256 readyAt);

/// @notice Events of the Kingdom reward pot, emitted qualified (`IKdPotEvents.X`)
///         by every Kingdoms module that funds or pays from it. The pot is
///         administered by the hero module (`heroFundPot`), hence the prefix.
interface IKdPotEvents {
    event HeroPotFunded(address indexed from, uint256 amount, uint256 balance);
    event HeroPotPaid(address indexed to, uint256 amount, uint256 balance);
    /// @dev The SEND one hero may draw from the pot per UTC day through gold
    ///      quests and monster rewards.
    event HeroDailyCapSet(uint256 cap);
}

/**
 * @title LibKdPot
 * @notice The Kingdom reward pot: the SEND every Kingdoms module pays its
 *         rewards from (quest and monster rewards, the arena's daily claim)
 *         and that fees refill (shop, arena). The diamond never mints SEND,
 *         so the pot only ever holds SEND the owner funded or players paid in.
 * @dev    One pot for all Kingdoms modules, shared by agents KA and KB. The
 *         SEND sits in the keyless escrow `LibLedger.escrow("kingdoms.pot")`
 *         and `balance` counts it, so the pot never reads a shared account.
 *         `pay` is capped: when the pot runs dry a reward shrinks to what is
 *         left (possibly 0), and callers report the amount actually paid.
 */
library LibKdPot {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.kingdoms.pot")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0xe2f1f0a5426f39f8ab60279ebf988b5dda702cb11cc9c913895f9ff77e318100;

    /// @dev The pot's escrow key.
    bytes32 internal constant ESCROW = "kingdoms.pot";

    /// @dev The Kingdom's price unit: one Omni-Kingdoms GOLD is 1,000 SEND
    ///      (about $0.30 at Robinhood Chain's $SEND price of 2026-10-24,
    ///      ~13.2M SEND per ETH, 10B supply). Every SEND amount the Kingdom
    ///      seeds or bounds is a whole number of GOLD; ETH amounts (the hero
    ///      price, drop prices) are not.
    uint256 internal constant GOLD = 1_000 ether;
    /// @dev Upper bound of every per-run reward the owner sets (a gold
    ///      quest's reward, a monster's SEND reward, the arena's daily
    ///      reward): 10,000 GOLD = 10,000,000 SEND.
    uint256 internal constant MAX_REWARD = 10_000 * GOLD;
    /// @dev What one hero may draw from the pot per UTC day through gold
    ///      quests and monster rewards, until the owner sets another cap:
    ///      200 GOLD = 200,000 SEND.
    uint256 internal constant DEFAULT_HERO_DAILY_CAP = 200 * GOLD;
    /// @dev Upper bound of the per-hero daily cap: 10,000 GOLD = 10,000,000 SEND.
    uint256 internal constant MAX_HERO_DAILY_CAP = 10_000 * GOLD;
    /// @dev How long a hero that changed hands waits before it earns pot SEND
    ///      again, so nobody can buy a hero (from an NFT pool, say), cash its
    ///      instant rewards and sell it straight back. A freshly minted hero
    ///      earns at once.
    uint256 internal constant SETTLE_IN = 1 days;

    /// @custom:storage-location erc7201:send.kingdoms.pot
    struct Storage {
        uint256 balance; // SEND in the pot's escrow
        uint256 totalFunded; // all SEND ever paid in
        uint256 totalPaid; // all SEND ever paid out
        // appended: the per-hero daily cap on quest and monster rewards
        uint256 heroDailyCap; // read only when heroDailyCapSet
        bool heroDailyCapSet; // false: DEFAULT_HERO_DAILY_CAP
        mapping(uint256 => mapping(uint256 => uint256)) heroPaidOnDay; // heroId => UTC day => SEND paid
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    function escrow() internal pure returns (address) {
        return LibLedger.escrow(ESCROW);
    }

    /// @notice SEND available to pay rewards.
    function balance() internal view returns (uint256) {
        return s().balance;
    }

    /// @notice Moves `amount` ledger SEND from `from` into the pot. `from` is
    ///         the caller of the module's entry point (or a module escrow the
    ///         module controls); reverts if it holds too little.
    function fund(address from, uint256 amount) internal {
        if (amount == 0) return;
        LibLedger.move(from, escrow(), LibLedger.SEND, amount);
        Storage storage st = s();
        st.balance += amount;
        st.totalFunded += amount;
        emit IKdPotEvents.HeroPotFunded(from, amount, st.balance);
    }

    /// @notice Reverts unless `amount` is within the per-run reward bound.
    function checkReward(uint256 amount) internal pure {
        if (amount > MAX_REWARD) revert KdRewardTooHigh(amount, MAX_REWARD);
    }

    /// @notice SEND one hero may draw per UTC day through quests and monsters.
    function heroDailyCap() internal view returns (uint256) {
        Storage storage st = s();
        return st.heroDailyCapSet ? st.heroDailyCap : DEFAULT_HERO_DAILY_CAP;
    }

    function setHeroDailyCap(uint256 cap) internal {
        if (cap > MAX_HERO_DAILY_CAP) revert KdRewardTooHigh(cap, MAX_HERO_DAILY_CAP);
        Storage storage st = s();
        st.heroDailyCap = cap;
        st.heroDailyCapSet = true;
        emit IKdPotEvents.HeroDailyCapSet(cap);
    }

    /// @notice The UTC day number of `timestamp`.
    function day(uint256 timestamp) internal pure returns (uint256) {
        return timestamp / 1 days;
    }

    /// @notice When `heroId` may earn pot SEND again after changing hands
    ///         (0 or a past time: it may now).
    function settledAt(uint256 heroId) internal view returns (uint256) {
        uint256 moved = LibLedger.s().movedAt[LibKdHero.ledgerId(heroId)];
        return moved == 0 ? 0 : moved + SETTLE_IN;
    }

    /// @notice Reverts while `heroId` is still settling in with a new holder.
    function enforceSettled(uint256 heroId) internal view {
        uint256 readyAt = settledAt(heroId);
        if (block.timestamp < readyAt) revert KdHeroSettlingIn(heroId, readyAt);
    }

    /// @notice What is left of `heroId`'s daily cap today (0 while it settles in).
    function heroCapLeft(uint256 heroId) internal view returns (uint256) {
        if (block.timestamp < settledAt(heroId)) return 0;
        uint256 cap = heroDailyCap();
        uint256 paid = s().heroPaidOnDay[heroId][day(block.timestamp)];
        return paid >= cap ? 0 : cap - paid;
    }

    /// @notice Pays a hero's quest or monster reward: up to `amount` SEND to
    ///         `to`, capped at what is left of the hero's daily cap and at
    ///         the pot's balance.
    /// @return paid What was actually paid.
    function payHero(uint256 heroId, address to, uint256 amount) internal returns (uint256 paid) {
        uint256 left = heroCapLeft(heroId);
        paid = pay(to, amount < left ? amount : left);
        if (paid != 0) s().heroPaidOnDay[heroId][day(block.timestamp)] += paid;
    }

    /// @notice Pays up to `amount` SEND to `to`, capped at the pot's balance.
    /// @return paid What was actually paid (0 when the pot is empty).
    function pay(address to, uint256 amount) internal returns (uint256 paid) {
        Storage storage st = s();
        paid = amount < st.balance ? amount : st.balance;
        if (paid == 0) return 0;
        st.balance -= paid;
        st.totalPaid += paid;
        LibLedger.move(escrow(), to, LibLedger.SEND, paid);
        emit IKdPotEvents.HeroPotPaid(to, paid, st.balance);
    }
}
