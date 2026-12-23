// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibSendPremium} from "./libraries/LibSendPremium.sol";

/**
 * @title PremiumViewFacet
 * @notice Reads for premium access: who has it and why, quotes, refund
 *         previews, the subscriber list, prices and revenue.
 */
contract PremiumViewFacet {
    struct PremiumStatus {
        bool active; // subscription or pass
        bool subscribed; // a running paid subscription
        bool passActive; // a matching pass locked for at least 15 s
        uint256 startedAt;
        uint256 expiresAt;
        uint256 escrowSend;
        uint256 escrowEth;
        uint256 refundSend; // what premiumCancel would return now
        uint256 refundEth;
        uint256 cancelOrExtendAt; // 1 day after the last purchase
        uint256 passTokenId;
        bool passLocked;
        uint256 passActiveAt; // lockedAt + 15 s
    }

    struct PremiumConfig {
        uint256 sendPerMonth;
        uint256 ethPerMonth;
        uint256 passKey;
        uint256 month;
        uint256 maxDays;
        uint256 minHoldingPeriod;
        uint256 passActivationDelay;
    }

    /// @notice Revenue counters. `realised*` is what was actually earned
    ///         (released escrow); the source's `totalRevenue` counted gross
    ///         sales, refunds included.
    struct PremiumStats {
        uint256 subscribers; // addresses that ever subscribed
        uint256 activeSubscribers;
        uint256 passesLocked;
        uint256 grossSend;
        uint256 grossEth;
        uint256 refundedSend;
        uint256 refundedEth;
        uint256 escrowSend;
        uint256 escrowEth;
        uint256 realisedSend;
        uint256 realisedEth;
        uint256 earnedSend; // realised, not yet sent to the treasury
        uint256 earnedEth;
    }

    /// @notice True while `user` has premium: a running subscription or a
    ///         locked pass (what the source's hasPremium meant on-chain).
    function premiumIsActive(address user) external view returns (bool) {
        return LibSendPremium.subscriptionActive(user) || LibSendPremium.passActive(user);
    }

    /// @notice Paid access only (the source's hasPremiumSecure).
    function premiumHasSubscription(address user) external view returns (bool) {
        return LibSendPremium.subscriptionActive(user);
    }

    function premiumStatusOf(address user) external view returns (PremiumStatus memory r) {
        LibSendPremium.Storage storage st = LibSendPremium.s();
        LibSendPremium.Subscription storage sub = st.subs[user];
        LibSendPremium.Pass storage p = st.passes[user];
        r.subscribed = LibSendPremium.subscriptionActive(user);
        r.passActive = LibSendPremium.passActive(user);
        r.active = r.subscribed || r.passActive;
        r.startedAt = sub.startedAt;
        r.expiresAt = sub.expiresAt;
        r.escrowSend = sub.escrowSend;
        r.escrowEth = sub.escrowEth;
        r.refundSend = LibSendPremium.unused(sub.escrowSend, sub);
        r.refundEth = LibSendPremium.unused(sub.escrowEth, sub);
        r.cancelOrExtendAt = sub.startedAt == 0 ? 0 : uint256(sub.startedAt) + LibSendPremium.MIN_HOLDING_PERIOD;
        r.passTokenId = p.tokenId;
        r.passLocked = p.locked;
        r.passActiveAt = p.locked ? uint256(p.lockedAt) + LibSendPremium.MIN_ACTIVATION_DELAY + 1 : 0;
    }

    function premiumSubscriptionOf(address user) external view returns (LibSendPremium.Subscription memory) {
        return LibSendPremium.s().subs[user];
    }

    function premiumPassOf(address user) external view returns (LibSendPremium.Pass memory) {
        return LibSendPremium.s().passes[user];
    }

    /// @notice True when `tokenId` belongs to the configured pass collection.
    function premiumIsPass(uint256 tokenId) external view returns (bool) {
        uint256 key = LibSendPremium.s().passKey;
        return key != 0 && LibSendPremium.collectionOf(tokenId) == key;
    }

    /// @notice What `days_` days cost now in the chosen asset (0 if switched off).
    function premiumQuote(uint256 days_, bool payEth) external view returns (uint256) {
        LibSendPremium.Storage storage st = LibSendPremium.s();
        uint256 price = payEth ? st.ethPerMonth : st.sendPerMonth;
        return (price * days_ + 29) / 30;
    }

    /// @notice Total paid by `user`, per asset.
    function premiumPaidBy(address user) external view returns (uint256 send, uint256 eth) {
        LibSendPremium.Storage storage st = LibSendPremium.s();
        return (st.paidSendBy[user], st.paidEthBy[user]);
    }

    function premiumSubscriberCount() external view returns (uint256) {
        return LibSendPremium.s().subscribers.length;
    }

    function premiumSubscriberAt(uint256 index) external view returns (address) {
        return LibSendPremium.s().subscribers[index];
    }

    /// @notice Subscribers `[start, start + limit)`.
    function premiumSubscribers(uint256 start, uint256 limit) external view returns (address[] memory page) {
        address[] storage all = LibSendPremium.s().subscribers;
        if (start >= all.length) return page;
        uint256 end = start + limit > all.length ? all.length : start + limit;
        page = new address[](end - start);
        for (uint256 i = start; i < end; ++i) {
            page[i - start] = all[i];
        }
    }

    function premiumConfig() external view returns (PremiumConfig memory) {
        LibSendPremium.Storage storage st = LibSendPremium.s();
        return PremiumConfig({
            sendPerMonth: st.sendPerMonth,
            ethPerMonth: st.ethPerMonth,
            passKey: st.passKey,
            month: LibSendPremium.MONTH,
            maxDays: LibSendPremium.MAX_DAYS,
            minHoldingPeriod: LibSendPremium.MIN_HOLDING_PERIOD,
            passActivationDelay: LibSendPremium.MIN_ACTIVATION_DELAY
        });
    }

    function premiumStats() external view returns (PremiumStats memory r) {
        LibSendPremium.Storage storage st = LibSendPremium.s();
        r.subscribers = st.subscribers.length;
        r.activeSubscribers = st.activeSubscribers;
        r.passesLocked = st.passesLocked;
        r.grossSend = st.grossSend;
        r.grossEth = st.grossEth;
        r.refundedSend = st.refundedSend;
        r.refundedEth = st.refundedEth;
        r.escrowSend = st.escrowSend;
        r.escrowEth = st.escrowEth;
        r.earnedSend = st.earnedSend;
        r.earnedEth = st.earnedEth;
        r.realisedSend = st.earnedSend + st.withdrawnSend;
        r.realisedEth = st.earnedEth + st.withdrawnEth;
    }

    /// @notice The module's escrow account (payments and locked passes).
    function premiumEscrow() external pure returns (address) {
        return LibSendPremium.escrow();
    }
}
