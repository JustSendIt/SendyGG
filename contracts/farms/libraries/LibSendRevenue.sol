// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {IVotingPower} from "../../interfaces/IVotingPower.sol";
import {LibLedger} from "../../ledger/LibLedger.sol";

/// @notice Epochs are cut at most every 4 hours.
error RevenueDistributeTooSoon(uint256 readyAt);
/// @notice No un-epoched revenue is waiting.
error RevenueNothingToDistribute();
/// @notice An epoch needs at least 1 ETH of revenue.
error RevenueAmountTooSmall(uint256 amount, uint256 minAmount);
/// @notice An epoch needs at least 10,000e18 of total voting power behind it.
error RevenueStakeTooLow(uint256 totalPower, uint256 minPower);
/// @notice Epochs are not cut while the staking module is paused (its checkpoints may be in flux).
error RevenueStakingPaused();
/// @notice Nothing is owed in the epochs the call would scan.
error RevenueNothingToClaim();
/// @notice More than 250 unclaimed epochs; use `revenueClaimUpTo`.
error RevenueTooManyUnclaimedEpochs(uint256 unclaimed);
/// @notice No epoch has this index.
error RevenueEpochNotFound(uint256 epoch);
/// @notice Deposits must be positive.
error RevenueZeroAmount();
/// @notice An epoch's unclaimed remainder can be rolled over only 52 weeks
///         after the epoch was distributed, at `readyAt`.
error RevenueRollOverTooEarly(uint256 epoch, uint256 readyAt);
/// @notice The epoch has nothing left to roll over (fully claimed, or rolled already).
error RevenueNothingToRollOver(uint256 epoch);
/// @notice The owner's distribution minimum is at most 1 ETH (MIN_DISTRIBUTE_AMOUNT; 0 restores it).
error RevenueMinDistributeOutOfRange(uint256 minAmount);

/// @title Events of the Send revenue module
interface ITgRevenueEvents {
    event RevenueReceived(address indexed from, uint256 amount);
    event RevenueEpochDistributed(uint256 indexed epoch, uint256 totalETH, uint256 totalLocked, uint256 timestamp);
    event RevenueClaimed(address indexed user, uint256 amount, uint256 fromEpoch, uint256 toEpoch);
    /// @notice `amount`, epoch `epoch`'s unclaimed remainder, went back into the inbox.
    event RevenueEpochRolledOver(uint256 indexed epoch, uint256 amount);
    event RevenueMinDistributeSet(uint256 minAmount);
}

/// @notice One epoch of revenue, for the game UI.
struct RevenueEpochView {
    uint256 index;
    uint256 totalETH;
    uint256 totalLocked; // total voting power the epoch is split over
    uint256 timestamp; // snapshot time voting power is read at
    uint256 claimed;
    uint256 rolledOver; // unclaimed remainder sent back to the inbox (0 = not rolled)
    uint256 rollOverAt; // from when the remainder can be rolled over
}

/// @notice Module totals and timing.
struct RevenueStatsView {
    uint256 inbox; // revenue waiting for the next epoch
    uint256 totalReceived;
    uint256 totalDistributed;
    uint256 totalClaimed;
    uint256 unclaimed; // earmarked in epochs, not yet claimed
    uint256 epochCount;
    uint256 lastDistributeTime;
    uint256 nextDistributeAt;
    address escrow;
    uint256 totalRolledOver; // epoch remainders sent back to the inbox
}

/// @notice Fixed numbers of the module.
struct RevenueConfigView {
    uint256 minDistributeInterval;
    uint256 minDistributeAmount;
    uint256 minDistributeStake;
    uint256 maxClaimEpochs;
    uint256 rollOverDelay; // 52 weeks: an epoch's remainder returns to the inbox after this
}

/// @notice One account's claim state.
struct RevenueUserView {
    address user;
    uint256 nextEpoch; // first epoch not yet claimed
    uint256 totalClaimed;
    uint256 pending; // owed over the next (at most 250) epochs
    uint256 epochsScanned;
    bool more; // more unclaimed epochs beyond the 250 scanned
}

/**
 * @title LibSendRevenue
 * @notice ETH revenue for veSEND holders, in epochs. Revenue lands in an
 *         inbox; anyone cuts an epoch once the inbox holds 1 ETH and 4 hours
 *         have passed; each holder then claims their pro-rata share of each
 *         epoch, by voting power at the epoch's snapshot.
 * @dev    Ported from the original `RevenueDistributor`. The inbox is an explicit
 *         counter credited by the fee router (`credit`) and by direct
 *         deposits, never `address(this).balance` minus earmarks (:511-513).
 */
library LibSendRevenue {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.farms.revenue")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0xa0d20bd019727f95bd5c9994b4696f0ade9229ab0c85d758d22bb679cfc4e900;

    bytes32 internal constant MODULE = "farms.revenue";
    /// @dev The staking module's pause key; epochs wait while it is set.
    bytes32 internal constant STAKING_MODULE = "farms.staking";

    /// @dev Ported from the original `RevenueDistributor`,190,195,465.
    uint256 internal constant MAX_CLAIM_EPOCHS = 250;
    uint256 internal constant MIN_DISTRIBUTE_INTERVAL = 4 hours;
    uint256 internal constant MIN_DISTRIBUTE_AMOUNT = 1 ether;
    uint256 internal constant MIN_DISTRIBUTE_STAKE = 10_000e18; // source 1,000 veTokens, x10
    /// @dev Port addition: an epoch's unclaimed remainder (weight in the total
    ///      that no account's history holds, plus shares nobody claimed) can
    ///      be rolled back into the inbox this long after its distribution.
    uint256 internal constant ROLLOVER_DELAY = 52 weeks;

    struct Epoch {
        uint256 totalETH;
        uint256 totalLocked;
        uint256 timestamp;
    }

    /// @custom:storage-location erc7201:send.farms.revenue
    struct Storage {
        Epoch[] epochs;
        mapping(uint256 => uint256) epochClaimed;
        mapping(address => uint256) lastClaimedEpoch; // next epoch index to claim from
        mapping(address => mapping(uint256 => uint256)) claimedIn; // user => epoch => amount
        mapping(address => uint256) totalClaimedBy;
        uint256 inbox;
        uint256 totalReceived;
        uint256 totalDistributed;
        uint256 totalClaimed;
        uint256 lastDistributeTime;
        bool initialized;
        mapping(uint256 => uint256) rolledOver; // epoch => remainder rolled into the inbox
        uint256 totalRolledOver;
        uint256 minDistributeSet; // the owner's lower distribution minimum (0 = MIN_DISTRIBUTE_AMOUNT)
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

    /// @notice The inbox a distribution needs: 1 ETH, or the owner's lower minimum (the testnet's, whose
    ///         players hold a few tenths of an ETH).
    function minDistribute() internal view returns (uint256 m) {
        m = s().minDistributeSet;
        if (m == 0) m = MIN_DISTRIBUTE_AMOUNT;
    }

    /// @notice Moves `amount` of ledger ETH from `from` into the inbox.
    function credit(address from, uint256 amount) internal {
        if (amount == 0) return;
        LibLedger.move(from, escrow(), LibLedger.ETH, amount);
        Storage storage st = s();
        st.inbox += amount;
        st.totalReceived += amount;
        emit ITgRevenueEvents.RevenueReceived(from, amount);
    }

    /// @notice `user`'s share of epoch `i`, given what is still unclaimed in it.
    /// @dev Ported from the original `RevenueDistributor`. Claim rights come
    ///      from voting power AT THE SNAPSHOT (an external self-call to the
    ///      staking module), not from a live lock: the source refused anyone
    ///      without live power or within 7 days of lock end (:856-860,942-946),
    ///      so unstaking before claiming lost every unclaimed epoch.
    function shareOf(address user, uint256 i) internal view returns (uint256 share) {
        Storage storage st = s();
        Epoch storage e = st.epochs[i];
        if (e.totalLocked == 0) return 0;
        if (st.rolledOver[i] != 0) return 0; // its remainder went back to the inbox
        uint256 power = IVotingPower(address(this)).stakeVotingPowerAt(user, e.timestamp);
        if (power == 0) return 0;
        if (power > e.totalLocked) power = e.totalLocked;
        share = (e.totalETH * power) / e.totalLocked;
        uint256 remaining = e.totalETH - st.epochClaimed[i];
        if (share > remaining) share = remaining;
    }

    /// @notice When epoch `i`'s remainder may be rolled over: 52 weeks after
    ///         its distribution (its snapshot is distribution time - 1).
    function rollOverAt(Epoch storage e) internal view returns (uint256) {
        return e.timestamp + 1 + ROLLOVER_DELAY;
    }

    /// @notice What `user` is owed over epochs [from, to).
    function owed(address user, uint256 from, uint256 to) internal view returns (uint256 total) {
        for (uint256 i = from; i < to; ++i) {
            total += shareOf(user, i);
        }
    }
}
