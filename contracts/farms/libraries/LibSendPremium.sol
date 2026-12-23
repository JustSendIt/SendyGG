// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../../ledger/LibLedger.sol";

/// @notice Subscriptions run 1 to 3,600 days (120 thirty-day months).
error PremiumBadDuration(uint256 days_);
/// @notice Paying in this asset is switched off (its price is 0).
error PremiumPriceNotSet();
/// @notice The cost is above the caller's `maxCost`.
error PremiumCostAboveMax(uint256 cost, uint256 maxCost);
/// @notice An extension needs 1 day since the last purchase; possible at `readyAt`.
error PremiumTooSoonToExtend(uint256 readyAt);
/// @notice The caller has no running subscription.
error PremiumNoSubscription();
/// @notice Cancelling needs 1 day since the last purchase; possible at `readyAt`.
error PremiumMinHoldingNotMet(uint256 readyAt);
/// @notice The SEND price may not be 0.
error PremiumZeroFee();
/// @notice The owner has not configured a pass.
error PremiumNoPass();
/// @notice `key` is not a collection key (a unique kind, or one drop).
error PremiumBadPassKey(uint256 key);
/// @notice `tokenId` does not belong to the configured pass collection.
error PremiumNotAPass(uint256 tokenId);
/// @notice The caller does not hold `tokenId`.
error PremiumNotPassHolder(uint256 tokenId);
/// @notice The caller already has a pass locked.
error PremiumPassAlreadyLocked(uint256 tokenId);
/// @notice The caller has no pass locked.
error PremiumNoPassLocked();
/// @notice There is nothing earned to send to the treasury.
error PremiumNothingToWithdraw();

/// @notice Events of the premium module.
interface ITgPremiumEvents {
    event PremiumSubscribed(address indexed user, uint256 days_, bool paidInEth, uint256 cost, uint256 expiresAt);
    event PremiumCancelled(address indexed user, uint256 refundSend, uint256 refundEth, uint256 remainingTime);
    event PremiumReconciled(address indexed user, uint256 releasedSend, uint256 releasedEth);
    event PremiumWithdrawn(address indexed treasury, uint256 send, uint256 eth);
    event PremiumPricesSet(uint256 sendPerMonth, uint256 ethPerMonth);
    event PremiumPassSet(uint256 collectionKey);
    event PremiumPassLocked(address indexed user, uint256 indexed tokenId);
    event PremiumPassUnlocked(address indexed user, uint256 indexed tokenId);
}

/**
 * @title LibSendPremium
 * @notice Storage and shared rules of the premium module, the port of
 *         the original PremiumAccess: paid subscriptions with escrowed,
 *         pro-rata refundable payments, plus free access for pass holders.
 * @dev    Ported from the original `PremiumAccess`. Every amount is counted here
 *         (`escrow*`, `earned*`), never read from a ledger balance, so the
 *         refund cap and treasury withdrawals can only touch this module's
 *         money (the source used `token.balanceOf(this)`, :398, :498).
 */
library LibSendPremium {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.farms.premium")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0x30388bd3a477efadf39b8b3fdbf8d6d39abae97333e7a92c1ed2dd4163a89100;

    bytes32 internal constant MODULE = "farms.premium";

    uint256 internal constant MONTH = 30 days; // the original `PremiumAccess`
    uint256 internal constant MAX_MONTHS = 120; // :248
    uint256 internal constant MAX_DAYS = MAX_MONTHS * 30;
    uint256 internal constant MIN_HOLDING_PERIOD = 1 days; // :48
    uint256 internal constant MIN_ACTIVATION_DELAY = 15 seconds; // :78
    /// @dev Deployment value on Ethereum (the original deploy script, 10,000 tokens a
    ///      month) x10 for $SEND's supply (Robinhood calibration). The ETH
    ///      price stays off (0) until the owner sets one.
    uint256 internal constant DEFAULT_SEND_PER_MONTH = 100_000 ether;

    /// @dev Low bits of a DROP sub-id that hold the serial within its drop.
    uint256 internal constant DROP_SERIAL_BITS = 64;

    struct Subscription {
        uint64 startedAt; // start of the current paid period
        uint64 expiresAt;
        uint256 escrowSend; // refundable payment for the current period
        uint256 escrowEth;
    }

    struct Pass {
        uint256 tokenId;
        uint64 lockedAt;
        bool locked;
    }

    /// @custom:storage-location erc7201:send.farms.premium
    struct Storage {
        bool initialized;
        uint256 sendPerMonth;
        uint256 ethPerMonth; // 0 = ETH payments off
        uint256 passKey; // collection key of the pass, 0 = none
        mapping(address => Subscription) subs;
        mapping(address => Pass) passes;
        mapping(address => uint256) paidSendBy;
        mapping(address => uint256) paidEthBy;
        mapping(address => bool) isActiveSubscriber;
        mapping(address => bool) everSubscribed;
        address[] subscribers;
        uint256 activeSubscribers;
        uint256 passesLocked;
        uint256 escrowSend; // all refundable escrow
        uint256 escrowEth;
        uint256 earnedSend; // released, not yet sent to the treasury
        uint256 earnedEth;
        uint256 grossSend; // every payment ever taken
        uint256 grossEth;
        uint256 refundedSend;
        uint256 refundedEth;
        uint256 withdrawnSend;
        uint256 withdrawnEth;
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    function escrow() internal pure returns (address) {
        return LibLedger.escrow(MODULE);
    }

    /// @dev The share of `amount` still unused at `now`, for a period
    ///      [startedAt, expiresAt) (the original `PremiumAccess`).
    function unused(uint256 amount, Subscription storage sub) internal view returns (uint256) {
        if (sub.expiresAt <= block.timestamp) return 0;
        uint256 total = uint256(sub.expiresAt) - sub.startedAt;
        if (total == 0) return amount;
        return (amount * (uint256(sub.expiresAt) - block.timestamp)) / total;
    }

    /// @dev Moves escrow to earned revenue.
    function release(uint256 send, uint256 eth) internal {
        Storage storage st = s();
        st.escrowSend -= send;
        st.escrowEth -= eth;
        st.earnedSend += send;
        st.earnedEth += eth;
    }

    function deactivate(address user) internal {
        Storage storage st = s();
        if (st.isActiveSubscriber[user]) {
            st.isActiveSubscriber[user] = false;
            st.activeSubscribers--;
        }
    }

    /// @dev Collection key of a unique id, the same rule as the NFT pool and
    ///      lending modules: `makeId(kind, 0)` for heroes, gear and stake
    ///      positions, the id with its serial cleared for a launchpad drop.
    ///      0 for anything else.
    function collectionOf(uint256 id) internal pure returns (uint256) {
        uint8 kind = LibLedger.kindOf(id);
        if (kind == LibLedger.KIND_HERO || kind == LibLedger.KIND_GEAR || kind == LibLedger.KIND_STAKE) {
            return uint256(kind) << 248;
        }
        if (kind == LibLedger.KIND_DROP) return (id >> DROP_SERIAL_BITS) << DROP_SERIAL_BITS;
        return 0;
    }

    /// @dev True while `user` has a matching pass locked for 15 s or more.
    function passActive(address user) internal view returns (bool) {
        Storage storage st = s();
        Pass storage p = st.passes[user];
        return p.locked && st.passKey != 0 && collectionOf(p.tokenId) == st.passKey
            && block.timestamp > uint256(p.lockedAt) + MIN_ACTIVATION_DELAY;
    }

    function subscriptionActive(address user) internal view returns (bool) {
        return s().subs[user].expiresAt > block.timestamp;
    }
}
