// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibDiamond} from "../libraries/LibDiamond.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibRhAccounts, RhAccount, RH_PERMANENT} from "./libraries/LibRhAccounts.sol";
import {LibRhAccountsRules} from "./RhAccountsRules.sol";
import "./RhAccountsTypes.sol";

/**
 * @title RhModerationFacet
 * @notice Read-only sanctions: the strike ladder, a moderator's restriction
 *         and lift, the paid buy-out, and probation (JustSendIt server.js:
 *         flagUser 14900-14916, /api/admin/restrict 16671-16690,
 *         /api/restriction/redeem 18299-18330, checkProbation 14918-14938).
 * @dev    The ladder: strikes never expire; the first is 24 hours, the second
 *         a week, the third and every later one permanent (`RH_PERMANENT`,
 *         year 3000). No strike lands while a sanction runs. A moderator may
 *         instead restrict any account except a moderator's or the owner's
 *         for 1–365 days (level 1) or permanently (0 days, level 3), or lift
 *         it; neither touches the strikes. A strike is refused on those
 *         protected accounts too, and a module's automatic flag
 *         (`rhFlagAccount`) never strikes one, nor anyone while a relay runs:
 *         then it only emits `RhFlagForReview`, so the operator gains no
 *         strike power. The owner may lift any sanction, a protected
 *         account's included.
 *
 *         The buy-out. On the site it is "buy $25 of $SEND per day of the
 *         sanction ($1,000 for a permanent one, × 2 for a sybil ring), then
 *         hold it". Here the price is stated in SEND and set by the owner,
 *         defaulting to the site's dollars at the reference price in
 *         RhAccountsTypes (13.2M SEND per ETH and ETH at $2,700: 122,000 SEND
 *         a day, 4,880,000 SEND permanent), because USD stays on the website
 *         (decision 2). The payment is real ledger SEND moved from the
 *         paying wallet (`msg.sender`, never a relay) to the treasury. It
 *         lifts the sanction at once and starts probation: the account must
 *         keep the SEND it holds then (its wallets' ledger SEND plus their
 *         $SEND ERC-20) for the sanction's length, or 40 days for a permanent
 *         one. Anyone may settle probation (`rhProbationCheck`): below 98% of
 *         the floor before the end, a timed sanction comes back doubled (at
 *         least a day) and a permanent one comes back permanent; held to the
 *         end, it clears. A new strike during probation replaces it.
 *
 *         Every change to `readOnlyUntil` (strike, restriction, lift,
 *         buy-out, broken probation) self-calls the points module's
 *         `rhSettleDecay(account)` just before and just after it, when that
 *         module is cut in, so decay's extra 1% a day for a read-only account
 *         covers exactly the sanction's days.
 *
 *         The module's pause stops the buy-out (it moves money), never a
 *         moderator or a probation settlement. The owner sets the prices in
 *         RhAccountsAdminFacet.
 */
contract RhModerationFacet is Guarded, IRhAccountsModuleEvents {
    bytes32 private constant MODULE = LibRhAccounts.MODULE;

    // ------------------------------------------------------------------
    // moderators
    // ------------------------------------------------------------------

    /// @notice Moderator only: one strike (flagUser). The account goes
    ///         read-only for 24 h, a week, or for good at the third. Never on
    ///         a moderator's or the owner's account, as for a restriction.
    /// @param reason hash of the reason's words (≤ 200 characters on the site)
    /// @param sybil  a same-connection ring: the buy-out costs double
    function rhStrike(uint256 account, bytes32 reason, bool sybil) external nonReentrant(MODULE) {
        _requireTarget(account);
        RhAccount storage a = LibRhAccounts.s().accounts[account];
        if (a.readOnlyUntil > block.timestamp) revert RhAlreadyReadOnly(account, a.readOnlyUntil);
        _strike(account, reason, sybil);
    }

    /// @notice The diamond only: a module's automatic flag (the site's
    ///         `flagUser` from its scanners, e.g. rhCalls' spam trap), on the
    ///         same strike ladder as `rhStrike`. It never reverts, so the
    ///         action that tripped the trap still stands, and it strikes only
    ///         a wallet's own action on an account that is not protected:
    ///         - inside a relay (the operator acted), it only emits
    ///           `RhFlagForReview` for a moderator, so the operator can never
    ///           strike anyone through a module;
    ///         - a protected account (the owner's, a moderator's) is only
    ///           flagged for review too;
    ///         - an account already read-only is left as it is (no strike
    ///           while restricted).
    /// @return struck whether a strike landed
    function rhFlagAccount(uint256 account, bytes32 reason) external nonReentrant(MODULE) returns (bool struck) {
        if (msg.sender != address(this)) revert RhOnlyDiamond(msg.sender);
        LibRhAccounts.requireExists(account);
        if (LibRhAccounts.relayed() != 0) {
            emit RhFlagForReview(account, reason, RH_REVIEW_RELAYED);
            return false;
        }
        if (LibRhAccounts.isProtected(account)) {
            emit RhFlagForReview(account, reason, RH_REVIEW_PROTECTED);
            return false;
        }
        if (LibRhAccounts.s().accounts[account].readOnlyUntil > block.timestamp) return false;
        _strike(account, reason, false);
        return true;
    }

    function _strike(uint256 account, bytes32 reason, bool sybil) private {
        RhAccount storage a = LibRhAccounts.s().accounts[account];
        LibRhAccountsRules.settleDecay(account);
        uint8 strikes = a.strikes < type(uint8).max ? a.strikes + 1 : type(uint8).max;
        uint8 level = strikes >= 3 ? 3 : strikes;
        uint64 dur = level >= 3 ? 0 : (level == 2 ? RH_STRIKE2 : RH_STRIKE1);
        uint64 until = level >= 3 ? RH_PERMANENT : uint64(block.timestamp) + dur;
        a.strikes = strikes;
        a.readOnlyUntil = until;
        LibRhAccounts.Standing storage x = LibRhAccounts.s().standing[account];
        x.level = level;
        x.mult = sybil ? RH_SYBIL_MULT : 1;
        x.flaggedAt = uint64(block.timestamp);
        x.dur = dur;
        x.reason = reason;
        x.holdUntil = 0;
        x.floor = 0;
        emit RhStruck(account, strikes, level, until, reason, sybil, msg.sender);
        LibRhAccountsRules.settleDecay(account);
    }

    /// @notice Moderator only: read-only for `days_` days (1–365), or
    ///         permanently with 0. Replaces a running sanction.
    function rhRestrict(uint256 account, uint256 days_, bytes32 reason) external nonReentrant(MODULE) {
        _requireTarget(account);
        if (days_ > RH_RESTRICT_MAX_DAYS) revert RhDaysOutOfRange(days_);
        uint64 until = days_ != 0 ? uint64(block.timestamp + days_ * 1 days) : RH_PERMANENT;
        LibRhAccountsRules.settleDecay(account);
        LibRhAccounts.s().accounts[account].readOnlyUntil = until;
        LibRhAccounts.Standing storage x = LibRhAccounts.s().standing[account];
        x.level = days_ != 0 ? 1 : 3;
        x.reason = reason;
        x.dur = uint64(days_ != 0 ? days_ * 1 days : 1 days);
        emit RhRestricted(account, days_, until, reason, msg.sender);
        LibRhAccountsRules.settleDecay(account);
    }

    /// @notice Moderator only: lifts a read-only sanction (strikes stay). The
    ///         owner may lift any sanction, a protected account's included (a
    ///         moderator never may lift one on the owner's or a moderator's account).
    function rhUnrestrict(uint256 account) external nonReentrant(MODULE) {
        if (msg.sender == LibDiamond.contractOwner()) LibRhAccounts.requireExists(account);
        else _requireTarget(account);
        LibRhAccountsRules.settleDecay(account);
        LibRhAccounts.s().accounts[account].readOnlyUntil = 0;
        LibRhAccounts.Standing storage x = LibRhAccounts.s().standing[account];
        x.level = 0;
        x.reason = 0;
        emit RhUnrestricted(account, msg.sender);
        LibRhAccountsRules.settleDecay(account);
    }

    // ------------------------------------------------------------------
    // the buy-out and probation
    // ------------------------------------------------------------------

    /// @notice Pays the buy-out in ledger SEND from the sending wallet to the
    ///         treasury, lifts the sender's account's sanction and starts
    ///         probation.
    /// @param maxCost the most SEND the caller agrees to pay (the owner can change the price)
    /// @return cost what was paid
    function rhBuyOut(uint256 maxCost) external nonReentrant(MODULE) whenNotPaused(MODULE) returns (uint256 cost) {
        uint256 id = LibRhAccounts.walletActor();
        RhAccount storage a = LibRhAccounts.s().accounts[id];
        if (a.readOnlyUntil <= block.timestamp) revert RhNotReadOnly(id);
        cost = LibRhAccountsRules.buyOutCost(id);
        if (cost > maxCost) revert RhBuyOutAboveMax(cost, maxCost);
        LibLedger.move(msg.sender, LibGuard.treasury(), LibLedger.SEND, cost);
        LibRhAccountsRules.settleDecay(id);
        a.readOnlyUntil = 0;
        LibRhAccounts.Standing storage x = LibRhAccounts.s().standing[id];
        uint64 holdUntil = uint64(block.timestamp + LibRhAccountsRules.holdFor(id));
        uint256 floor = LibRhAccounts.sendOf(id); // never lifts on an unread balance
        x.holdUntil = holdUntil;
        x.floor = floor;
        emit RhBoughtOut(id, msg.sender, cost, holdUntil, floor);
        LibRhAccountsRules.settleDecay(id);
    }

    /// @notice Anyone: settles the account's probation now.
    /// @return result RH_PROBATION_NONE, _HOLDING, _CLEARED or _BROKEN
    function rhProbationCheck(uint256 account) external nonReentrant(MODULE) returns (uint8 result) {
        LibRhAccounts.requireExists(account);
        return LibRhAccountsRules.settleProbation(account, true);
    }

    // ------------------------------------------------------------------
    // internals
    // ------------------------------------------------------------------

    /// @dev A moderator, and an account that is not a moderator's or the owner's ("not on an admin").
    function _requireTarget(uint256 account) private view {
        LibRhAccounts.requireModerator();
        LibRhAccounts.requireExists(account);
        if (LibRhAccounts.isProtected(account)) revert RhProtectedAccount(account);
    }
}
