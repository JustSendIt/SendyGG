// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibKdHero, KdHeroBusy} from "../kingdoms/libraries/LibKdHero.sol";
import {
    LibSendPremium,
    ITgPremiumEvents,
    PremiumBadDuration,
    PremiumPriceNotSet,
    PremiumCostAboveMax,
    PremiumTooSoonToExtend,
    PremiumNoSubscription,
    PremiumMinHoldingNotMet,
    PremiumZeroFee,
    PremiumNoPass,
    PremiumBadPassKey,
    PremiumNotAPass,
    PremiumNotPassHolder,
    PremiumPassAlreadyLocked,
    PremiumNoPassLocked,
    PremiumNothingToWithdraw
} from "./libraries/LibSendPremium.sol";

/**
 * @title PremiumFacet
 * @notice Premium access (the original PremiumAccess): subscribe for N days in
 *         SEND or ETH at owner-set prices, cancel for a pro-rata refund,
 *         and get access free by locking an owner-chosen pass NFT.
 * @dev    The whole payment is escrowed per user; only the used share
 *         becomes revenue, released on extension, cancel or reconcile, and
 *         only released revenue can go to `LibGuard.treasury()`. Pausing the
 *         module stops subscribing and locking a pass; cancels, reconciles,
 *         withdrawals and unlocking stay open (audit M10).
 */
contract PremiumFacet is Guarded {
    bytes32 private constant MODULE = LibSendPremium.MODULE;

    /// @notice Buys or extends premium for `days_` days (1–3,600), paying in
    ///         ledger ETH when `payEth`, else SEND. A 30-day month costs the
    ///         monthly price; other lengths pay pro rata, rounded up. ETH sent
    ///         with the call is credited first.
    /// @dev    Ported from subscribe (the original `PremiumAccess`), months → days.
    ///         An extension needs 1 day since the last purchase and carries the
    ///         unused share of the old payment into the new period (DEEP-DR-M-06).
    function premiumSubscribe(uint256 days_, bool payEth, uint256 maxCost)
        external
        payable
        whenNotPaused(MODULE)
        nonReentrant(MODULE)
        returns (uint256 expiresAt)
    {
        LibLedger.wrapValue();
        if (days_ == 0 || days_ > LibSendPremium.MAX_DAYS) revert PremiumBadDuration(days_);
        LibSendPremium.Storage storage st = LibSendPremium.s();
        uint256 price = payEth ? st.ethPerMonth : st.sendPerMonth;
        if (price == 0) revert PremiumPriceNotSet();
        uint256 cost = (price * days_ + 29) / 30;
        if (cost > maxCost) revert PremiumCostAboveMax(cost, maxCost);

        LibSendPremium.Subscription storage sub = st.subs[msg.sender];
        bool isNew = sub.expiresAt <= block.timestamp;
        if (!isNew && block.timestamp < uint256(sub.startedAt) + LibSendPremium.MIN_HOLDING_PERIOD) {
            revert PremiumTooSoonToExtend(uint256(sub.startedAt) + LibSendPremium.MIN_HOLDING_PERIOD);
        }
        LibLedger.move(msg.sender, LibSendPremium.escrow(), payEth ? LibLedger.ETH : LibLedger.SEND, cost);

        // The used share of the old payment (all of it once expired) is earned.
        uint256 keepSend = LibSendPremium.unused(sub.escrowSend, sub);
        uint256 keepEth = LibSendPremium.unused(sub.escrowEth, sub);
        LibSendPremium.release(sub.escrowSend - keepSend, sub.escrowEth - keepEth);

        expiresAt = (isNew ? block.timestamp : uint256(sub.expiresAt)) + days_ * 1 days;
        sub.expiresAt = uint64(expiresAt);
        sub.startedAt = uint64(block.timestamp);
        if (payEth) {
            sub.escrowSend = keepSend;
            sub.escrowEth = keepEth + cost;
            st.escrowEth += cost;
            st.grossEth += cost;
            st.paidEthBy[msg.sender] += cost;
        } else {
            sub.escrowSend = keepSend + cost;
            sub.escrowEth = keepEth;
            st.escrowSend += cost;
            st.grossSend += cost;
            st.paidSendBy[msg.sender] += cost;
        }
        if (!st.isActiveSubscriber[msg.sender]) {
            st.isActiveSubscriber[msg.sender] = true;
            st.activeSubscribers++;
        }
        if (!st.everSubscribed[msg.sender]) {
            st.everSubscribed[msg.sender] = true;
            st.subscribers.push(msg.sender);
        }
        emit ITgPremiumEvents.PremiumSubscribed(msg.sender, days_, payEth, cost, expiresAt);
        // at least a day's price, which a cancel (a day later at the soonest) never refunds
        LibSendPower.earn(msg.sender, LibSendPower.PREMIUM_SUBSCRIBE, 0);
    }

    /// @notice Ends the caller's subscription now and refunds the unused
    ///         share of what they paid (`paid × timeLeft / period`), in the
    ///         asset(s) they paid. Needs 1 day since the last purchase.
    /// @dev    Ported from cancelSubscription (:369-450). The refund is always
    ///         covered by this module's own escrow counter, so the source's
    ///         balance cap and shortfall IOU are not needed.
    function premiumCancel() external nonReentrant(MODULE) returns (uint256 refundSend, uint256 refundEth) {
        LibSendPremium.Storage storage st = LibSendPremium.s();
        LibSendPremium.Subscription storage sub = st.subs[msg.sender];
        if (sub.expiresAt <= block.timestamp) revert PremiumNoSubscription();
        uint256 readyAt = uint256(sub.startedAt) + LibSendPremium.MIN_HOLDING_PERIOD;
        if (block.timestamp < readyAt) revert PremiumMinHoldingNotMet(readyAt);

        uint256 remaining = uint256(sub.expiresAt) - block.timestamp;
        refundSend = LibSendPremium.unused(sub.escrowSend, sub);
        refundEth = LibSendPremium.unused(sub.escrowEth, sub);
        LibSendPremium.release(sub.escrowSend - refundSend, sub.escrowEth - refundEth);
        st.escrowSend -= refundSend;
        st.escrowEth -= refundEth;
        st.refundedSend += refundSend;
        st.refundedEth += refundEth;
        sub.expiresAt = uint64(block.timestamp);
        sub.escrowSend = 0;
        sub.escrowEth = 0;
        LibSendPremium.deactivate(msg.sender);

        address esc = LibSendPremium.escrow();
        if (refundSend != 0) LibLedger.move(esc, msg.sender, LibLedger.SEND, refundSend);
        if (refundEth != 0) LibLedger.move(esc, msg.sender, LibLedger.ETH, refundEth);
        emit ITgPremiumEvents.PremiumCancelled(msg.sender, refundSend, refundEth, remaining);
    }

    /// @notice Anyone: releases an expired subscriber's escrow to earned
    ///         revenue. Does nothing for running or settled subscriptions.
    /// @dev    Ported from reconcileExpired (:459-471).
    function premiumReconcile(address user) external nonReentrant(MODULE) {
        _reconcile(user);
    }

    /// @notice `premiumReconcile` for several users (batchReconcileExpired, :478-492).
    function premiumReconcileMany(address[] calldata users) external nonReentrant(MODULE) {
        for (uint256 i; i < users.length; ++i) {
            _reconcile(users[i]);
        }
    }

    /// @notice Owner: sends earned (released) revenue to the treasury.
    /// @dev    Ported from withdrawToTreasury (:497-508). Escrow of running
    ///         subscriptions can never be withdrawn.
    function premiumWithdrawToTreasury() external onlyOwner nonReentrant(MODULE) {
        LibSendPremium.Storage storage st = LibSendPremium.s();
        uint256 send = st.earnedSend;
        uint256 eth = st.earnedEth;
        if (send == 0 && eth == 0) revert PremiumNothingToWithdraw();
        st.earnedSend = 0;
        st.earnedEth = 0;
        st.withdrawnSend += send;
        st.withdrawnEth += eth;
        address treasury = LibGuard.treasury();
        address esc = LibSendPremium.escrow();
        if (send != 0) LibLedger.move(esc, treasury, LibLedger.SEND, send);
        if (eth != 0) LibLedger.move(esc, treasury, LibLedger.ETH, eth);
        emit ITgPremiumEvents.PremiumWithdrawn(treasury, send, eth);
    }

    /// @notice Locks a pass NFT the caller holds into the premium vault.
    ///         Premium is free while it stays locked (from 15 s after locking),
    ///         and the pass comes back on `premiumUnlockPass` at any time.
    /// @dev    Replaces activateNFTPremium / deactivateNFTPremium (:202-234).
    ///         Holding is proved by custody, so an activation can no longer
    ///         outlive the sale of the NFT or be reused after buying it back,
    ///         and a pass borrowed for one transaction never counts.
    function premiumLockPass(uint256 tokenId) external whenNotPaused(MODULE) nonReentrant(MODULE) {
        LibSendPremium.Storage storage st = LibSendPremium.s();
        if (st.passKey == 0) revert PremiumNoPass();
        if (LibSendPremium.collectionOf(tokenId) != st.passKey) revert PremiumNotAPass(tokenId);
        if (LibLedger.ownerOf(tokenId) != msg.sender) revert PremiumNotPassHolder(tokenId);
        LibSendPremium.Pass storage p = st.passes[msg.sender];
        if (p.locked) revert PremiumPassAlreadyLocked(p.tokenId);
        // A busy hero must not move into an escrow that cannot end its activity.
        if (LibLedger.kindOf(tokenId) == LibLedger.KIND_HERO) {
            uint256 heroId = LibLedger.subOf(tokenId);
            if (LibKdHero.exists(heroId)) {
                uint256 status = LibKdHero.s().heroes[heroId].status;
                if (status != LibKdHero.IDLE) revert KdHeroBusy(heroId, status);
            }
        }
        LibLedger.move(msg.sender, LibSendPremium.escrow(), tokenId, 1);
        p.tokenId = tokenId;
        p.lockedAt = uint64(block.timestamp);
        p.locked = true;
        st.passesLocked++;
        emit ITgPremiumEvents.PremiumPassLocked(msg.sender, tokenId);
    }

    /// @notice Returns the caller's locked pass. Never paused.
    function premiumUnlockPass() external nonReentrant(MODULE) {
        LibSendPremium.Storage storage st = LibSendPremium.s();
        LibSendPremium.Pass storage p = st.passes[msg.sender];
        if (!p.locked) revert PremiumNoPassLocked();
        uint256 tokenId = p.tokenId;
        delete st.passes[msg.sender];
        st.passesLocked--;
        LibLedger.move(LibSendPremium.escrow(), msg.sender, tokenId, 1);
        emit ITgPremiumEvents.PremiumPassUnlocked(msg.sender, tokenId);
    }

    /// @notice Owner: monthly (30-day) prices for new purchases. The SEND
    ///         price must be above 0; an ETH price of 0 switches ETH off.
    /// @dev    Replaces the 24 h fee timelock (:563-585); buyers are protected
    ///         by `maxCost`, and running subscriptions keep what they paid.
    function premiumSetPrices(uint256 sendPerMonth, uint256 ethPerMonth) external onlyOwner {
        if (sendPerMonth == 0) revert PremiumZeroFee();
        LibSendPremium.Storage storage st = LibSendPremium.s();
        st.sendPerMonth = sendPerMonth;
        st.ethPerMonth = ethPerMonth;
        emit ITgPremiumEvents.PremiumPricesSet(sendPerMonth, ethPerMonth);
    }

    /// @notice Owner: the pass collection, as a collection key: a launchpad
    ///         drop (`makeId(DROP, collectionId << 64)`) or a whole unique
    ///         kind (`makeId(HERO|GEAR|STAKE, 0)`). 0 turns passes off.
    /// @dev    Stands in for the Gold Card NFT collection of the source
    ///         (its NFT setting, :36). Locked passes of another collection stop
    ///         counting but can always be unlocked.
    function premiumSetPass(uint256 collectionKey) external onlyOwner {
        if (collectionKey != 0 && LibSendPremium.collectionOf(collectionKey) != collectionKey) {
            revert PremiumBadPassKey(collectionKey);
        }
        LibSendPremium.s().passKey = collectionKey;
        emit ITgPremiumEvents.PremiumPassSet(collectionKey);
    }

    function _reconcile(address user) private {
        LibSendPremium.Storage storage st = LibSendPremium.s();
        LibSendPremium.Subscription storage sub = st.subs[user];
        if (sub.expiresAt > block.timestamp) return;
        uint256 send = sub.escrowSend;
        uint256 eth = sub.escrowEth;
        LibSendPremium.deactivate(user);
        if (send == 0 && eth == 0) return;
        sub.escrowSend = 0;
        sub.escrowEth = 0;
        LibSendPremium.release(send, eth);
        emit ITgPremiumEvents.PremiumReconciled(user, send, eth);
    }
}
