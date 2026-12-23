// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {IVotingPower} from "../../interfaces/IVotingPower.sol";
import {LibLedger} from "../../ledger/LibLedger.sol";

/// @notice Nobody can refer themselves.
error ReferralSelfReferral();
/// @notice The referrer cannot be address(0).
error ReferralZeroAddress();
/// @notice The caller already has a referrer; use `referralUpdate`.
error ReferralAlreadyReferred();
/// @notice The caller has no referrer yet; use `referralSet`.
error ReferralNoReferrerSet();
/// @notice That is already the caller's referrer.
error ReferralSameReferrer();
/// @notice The referrer is banned.
error ReferralBanned(address referrer);
/// @notice The referral chain would loop back to the caller.
error ReferralCircular();
/// @notice A referrer can be changed once every 30 days.
error ReferralCooldown(uint256 readyAt);
/// @notice Referrers claim 7 days after their first referral.
error ReferralAgeTooRecent(uint256 readyAt);
/// @notice Nothing to claim or forfeit.
error ReferralNothingToClaim();
/// @notice The referrer share is 1-3,000 bps (zero is refused, as in the source).
error ReferralFeeOutOfRange(uint256 bps);
/// @notice The forfeiture rules are not met yet.
error ReferralForfeitureConditionsNotMet();
/// @notice A banned referrer's balance can be forfeited 7 days after the ban.
error ReferralForfeitGracePending(uint256 readyAt);
/// @notice The referrer is not banned.
error ReferralNotBanned();
/// @notice The referrer is already banned.
error ReferralAlreadyBanned();
/// @notice The referrer has no below-stake mark.
error ReferralNotMarked();
/// @notice The referrer still has less than 10,000e18 voting power.
error ReferralStillBelowThreshold();
/// @notice The referrer has at least 10,000e18 voting power.
error ReferralNotBelowThreshold();
/// @notice The referrer has no forfeiture arm to clear.
error ReferralNotArmed();

/// @title Events of the Send referral module
interface ITgReferralEvents {
    event ReferralReferrerSet(address indexed user, address indexed referrer);
    event ReferralReferrerUpdated(address indexed user, address indexed oldReferrer, address indexed newReferrer);
    event ReferralFeeRecorded(address indexed user, address indexed referrer, uint256 totalFee, uint256 referrerShare);
    event ReferralClaimed(address indexed referrer, uint256 amount);
    event ReferralFeeBpsChanged(uint256 oldBps, uint256 newBps);
    event ReferralBelowStakeMarked(address indexed referrer, uint256 timestamp);
    event ReferralBelowStakeMarkCleared(address indexed referrer);
    event ReferralForfeitureArmed(address indexed referrer, uint256 armedAt);
    event ReferralForfeitureDisarmed(address indexed referrer);
    event ReferralRewardsForfeited(address indexed referrer, address indexed treasury, uint256 amount);
    event ReferralBannedSet(address indexed referrer, bool banned);
}

/// @notice Everything about one account as user and as referrer.
struct ReferralInfoView {
    address account;
    address referrer; // who referred this account
    uint256 lastReferrerChange;
    uint256 nextReferrerChangeAt;
    uint256 totalReferred; // accounts that name this one as referrer
    uint256 totalEarned;
    uint256 pending; // claimable ledger ETH
    uint256 totalForfeited;
    uint256 registeredAt; // first referral, starts the 7-day claim wait
    uint256 claimableAt;
    uint256 lastClaimTime;
    uint256 belowStakeMarkedAt;
    uint256 forfeitureArmedAt;
    bool banned;
    uint256 bannedAt;
    uint256 votingPower;
    bool qualified; // >= 10,000e18 voting power and not banned: earns the share
}

/// @notice Fixed numbers and totals of the referral module.
struct ReferralConfigView {
    uint256 referralFeeBps;
    uint256 maxReferralFeeBps;
    uint256 minReferralStakePower;
    uint256 referrerCooldown;
    uint256 minReferralAge;
    uint256 forfeiturePeriod;
    uint256 belowStakeGracePeriod;
    uint256 banForfeitGrace;
    uint256 totalPendingETH;
    uint256 totalReferralsPaid;
    uint256 totalForfeited;
    address escrow;
}

/**
 * @title LibSendReferral
 * @notice Referral state: who referred whom, and the referrers' claimable
 *         share of swap fees, held as ledger ETH in the module escrow.
 * @dev    Ported from the original `ReferralSplitter`. The fee router calls `recordFee`
 *         internally with each ETH swap fee; only the referrer's share moves
 *         here. The other 80% never leaves the fee router (the source parked
 *         it as `callerCredit[router]` until someone called
 *         `recoverCallerCredit`, :417-427, the original `SwapFeeRouter`).
 */
library LibSendReferral {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.farms.referral")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0x48cf003e83a2cd79cd07fe5855052159e1f4efb69a96edaa1a09c7f5202e0a00;

    bytes32 internal constant MODULE = "farms.referral";

    /// @dev Ported from the original `ReferralSplitter`,354; the original deploy script sets 2,000 bps.
    uint256 internal constant DEFAULT_REFERRAL_FEE_BPS = 2000;
    uint256 internal constant MAX_REFERRAL_FEE = 3000;
    uint256 internal constant MIN_REFERRAL_STAKE_POWER = 10_000e18; // source 1,000 veTokens, x10
    uint256 internal constant REFERRER_COOLDOWN = 30 days;
    uint256 internal constant FORFEITURE_PERIOD = 90 days;
    uint256 internal constant BELOW_STAKE_GRACE_PERIOD = 7 days;
    uint256 internal constant MIN_REFERRAL_AGE = 7 days;
    uint256 internal constant BAN_FORFEIT_GRACE = 7 days;
    uint256 internal constant CIRCULAR_DEPTH = 100;
    uint256 internal constant BPS = 10_000;
    /// @dev Gas cap for the voting-power self-call; the source forwarded 700k
    ///      for the whole split (the original `SwapFeeRouter`). R3 review: a referrer
    ///      at the staking module's 50-position maximum costs ~491k cold, so
    ///      500k left no headroom; 1M does.
    uint256 internal constant VOTING_POWER_GAS = 1_000_000;

    /// @custom:storage-location erc7201:send.farms.referral
    struct Storage {
        uint256 referralFeeBps;
        mapping(address => address) referrerOf;
        mapping(address => uint256) pendingETH;
        mapping(address => uint256) totalReferred;
        mapping(address => uint256) totalEarned;
        mapping(address => uint256) lastReferrerChange;
        mapping(address => uint256) lastClaimTime;
        mapping(address => uint256) lastBelowStakeTime;
        mapping(address => uint256) forfeitureArmedAt;
        mapping(address => uint256) referrerRegisteredAt;
        mapping(address => bool) banned;
        mapping(address => uint256) banExecutedAt;
        mapping(address => uint256) totalForfeited;
        uint256 totalPendingETH; // what the escrow holds
        uint256 totalReferralsPaid;
        uint256 totalForfeitedAll;
        mapping(address => address[]) referees;
        mapping(address => uint256) refereeSlot; // 1-based index in referees[referrerOf[user]]
        address[] referrers; // every account that has ever been named a referrer
        mapping(address => bool) listed;
        bool initialized;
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

    /// @notice veSEND power of `account`, read with a gas-bounded self-call;
    ///         0 if the staking module is missing or reverts (fail closed, never reverting).
    function votingPowerOf(address account) internal view returns (uint256) {
        try IVotingPower(address(this)).stakeVotingPower{gas: VOTING_POWER_GAS}(account) returns (uint256 power) {
            return power;
        } catch {
            return 0;
        }
    }

    /// @notice Whether `referrer` earns the share now: not banned and at least 10,000e18 power.
    function qualified(address referrer) internal view returns (bool) {
        if (referrer == address(0) || s().banned[referrer]) return false;
        return votingPowerOf(referrer) >= MIN_REFERRAL_STAKE_POWER;
    }

    /// @notice Splits an ETH fee the fee router holds in `from`: the
    ///         qualified referrer's share moves to this escrow, and the
    ///         return value tells the router how much it gave away.
    /// @dev Ported from the original `ReferralSplitter`. Two deliberate changes:
    ///      the remainder stays with the router directly (no callerCredit),
    ///      and a share with no qualified referrer (none, banned, under the
    ///      stake minimum, or rounding to 0) stays with the router for the
    ///      stakers instead of going to the treasury (:406-415,467-470), so
    ///      stakers keep at least the router's staker share of every fee.
    function recordFee(address user, uint256 fee, address from) internal returns (uint256 share) {
        if (fee == 0) return 0;
        Storage storage st = s();
        address referrer = st.referrerOf[user];
        if (referrer == address(0)) return 0;
        share = (fee * st.referralFeeBps) / BPS;
        if (share == 0 || !qualified(referrer)) return 0;
        LibLedger.move(from, escrow(), LibLedger.ETH, share);
        st.pendingETH[referrer] += share;
        st.totalPendingETH += share;
        st.totalEarned[referrer] += share;
        st.totalReferralsPaid += share;
        if (st.lastClaimTime[referrer] == 0) st.lastClaimTime[referrer] = block.timestamp;
        emit ITgReferralEvents.ReferralFeeRecorded(user, referrer, fee, share);
    }

    /// @notice What `recordFee` would give `user`'s referrer for `fee` now.
    function previewShare(address user, uint256 fee) internal view returns (uint256) {
        Storage storage st = s();
        address referrer = st.referrerOf[user];
        if (!qualified(referrer)) return 0;
        return (fee * st.referralFeeBps) / BPS;
    }

    /// @dev Ported from the original `ReferralSplitter`: walks up to 100 links.
    function checkCircular(address referrer, address user) internal view {
        Storage storage st = s();
        address current = referrer;
        for (uint256 i; i < CIRCULAR_DEPTH; ++i) {
            current = st.referrerOf[current];
            if (current == address(0)) return;
            if (current == user || current == referrer) revert ReferralCircular();
        }
    }

    function addReferee(address referrer, address user) internal {
        Storage storage st = s();
        st.referees[referrer].push(user);
        st.refereeSlot[user] = st.referees[referrer].length;
        st.totalReferred[referrer] += 1;
        if (st.referrerRegisteredAt[referrer] == 0) st.referrerRegisteredAt[referrer] = block.timestamp;
        if (!st.listed[referrer]) {
            st.listed[referrer] = true;
            st.referrers.push(referrer);
        }
    }

    function removeReferee(address referrer, address user) internal {
        Storage storage st = s();
        address[] storage list = st.referees[referrer];
        uint256 slot = st.refereeSlot[user];
        address last = list[list.length - 1];
        list[slot - 1] = last;
        st.refereeSlot[last] = slot;
        list.pop();
        st.refereeSlot[user] = 0;
        if (st.totalReferred[referrer] > 0) st.totalReferred[referrer] -= 1;
    }
}
