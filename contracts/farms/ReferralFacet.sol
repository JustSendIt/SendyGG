// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {
    LibSendReferral,
    ITgReferralEvents,
    ReferralInfoView,
    ReferralConfigView,
    ReferralSelfReferral,
    ReferralZeroAddress,
    ReferralAlreadyReferred,
    ReferralNoReferrerSet,
    ReferralSameReferrer,
    ReferralBanned,
    ReferralCooldown,
    ReferralAgeTooRecent,
    ReferralNothingToClaim,
    ReferralFeeOutOfRange,
    ReferralForfeitureConditionsNotMet,
    ReferralForfeitGracePending,
    ReferralNotBanned,
    ReferralAlreadyBanned,
    ReferralNotMarked,
    ReferralStillBelowThreshold,
    ReferralNotBelowThreshold,
    ReferralNotArmed
} from "./libraries/LibSendReferral.sol";

/**
 * @title ReferralFacet
 * @notice Name a referrer once; your referrer then earns 20% of the swap fee
 *         on every ETH-fee swap you make through the fee router, as long as
 *         they hold at least 1,000 veSEND of voting power. Referrers claim
 *         their ledger ETH 7 days after their first referral.
 * @dev    Ported from the original `ReferralSplitter`. Dropped: approved callers and
 *         `setupComplete` (the fee router calls in internally), `callerCredit`
 *         (the 80% stays with the router), the restaking power source, the
 *         treasury pot and sweep (forfeits go straight to the treasury), and
 *         the 24-48 h timelocks on fee, treasury, ban and mark clearing.
 */
contract ReferralFacet is ITgReferralEvents, Guarded {
    bytes32 private constant MODULE = LibSendReferral.MODULE;

    /// @notice Names `referrer` as the caller's referrer, once.
    /// @dev Ported from the original `ReferralSplitter`.
    function referralSet(address referrer) external whenNotPaused(MODULE) {
        LibSendReferral.Storage storage st = LibSendReferral.s();
        _checkReferrer(referrer);
        if (st.referrerOf[msg.sender] != address(0)) revert ReferralAlreadyReferred();
        LibSendReferral.checkCircular(referrer, msg.sender);
        st.referrerOf[msg.sender] = referrer;
        st.lastReferrerChange[msg.sender] = block.timestamp;
        bool first = st.referrerRegisteredAt[referrer] == 0;
        LibSendReferral.addReferee(referrer, msg.sender);
        // Ported from :302: the 90-day forfeiture clock starts at the first referral.
        if (first) st.lastClaimTime[referrer] = block.timestamp;
        emit ReferralReferrerSet(msg.sender, referrer);
        LibSendPower.earn(msg.sender, LibSendPower.REFERRAL_SET, LibSendPower.ref1(uint256(1))); // once per account
    }

    /// @notice Switches the caller's referrer, at most once every 30 days.
    /// @dev Ported from the original `ReferralSplitter`.
    function referralUpdate(address newReferrer) external whenNotPaused(MODULE) {
        LibSendReferral.Storage storage st = LibSendReferral.s();
        _checkReferrer(newReferrer);
        address old = st.referrerOf[msg.sender];
        if (old == address(0)) revert ReferralNoReferrerSet();
        if (newReferrer == old) revert ReferralSameReferrer();
        LibSendReferral.checkCircular(newReferrer, msg.sender);
        uint256 readyAt = st.lastReferrerChange[msg.sender] + LibSendReferral.REFERRER_COOLDOWN;
        if (block.timestamp < readyAt) revert ReferralCooldown(readyAt);
        LibSendReferral.removeReferee(old, msg.sender);
        st.referrerOf[msg.sender] = newReferrer;
        st.lastReferrerChange[msg.sender] = block.timestamp;
        LibSendReferral.addReferee(newReferrer, msg.sender);
        emit ReferralReferrerUpdated(msg.sender, old, newReferrer);
    }

    /// @notice Pays the caller's referral earnings as ledger ETH. Open while paused.
    /// @dev Ported from the original `ReferralSplitter`.
    function referralClaim() external nonReentrant(MODULE) returns (uint256 amount) {
        LibSendReferral.Storage storage st = LibSendReferral.s();
        if (st.banned[msg.sender]) revert ReferralBanned(msg.sender);
        uint256 registered = st.referrerRegisteredAt[msg.sender];
        // Nobody has named the caller as a referrer, so it has earned nothing
        // (its readyAt would only be the bare MIN_REFERRAL_AGE constant).
        if (registered == 0) revert ReferralNothingToClaim();
        uint256 readyAt = registered + LibSendReferral.MIN_REFERRAL_AGE;
        if (block.timestamp < readyAt) revert ReferralAgeTooRecent(readyAt);
        amount = st.pendingETH[msg.sender];
        if (amount == 0) revert ReferralNothingToClaim();
        st.pendingETH[msg.sender] = 0;
        st.totalPendingETH -= amount;
        st.lastClaimTime[msg.sender] = block.timestamp;
        st.forfeitureArmedAt[msg.sender] = 0;
        LibLedger.move(LibSendReferral.escrow(), msg.sender, LibLedger.ETH, amount);
        emit ReferralClaimed(msg.sender, amount);
        LibSendPower.earn(msg.sender, LibSendPower.REFERRAL_CLAIM, 0); // earnings from real swaps only
    }

    /// @notice Stamps a referrer who is under the 10,000e18 power minimum now. Anyone may.
    /// @dev Ported from the original `ReferralSplitter`.
    function referralMarkBelowStake(address referrer) external {
        LibSendReferral.Storage storage st = LibSendReferral.s();
        if (
            st.lastBelowStakeTime[referrer] == 0
                && LibSendReferral.votingPowerOf(referrer) < LibSendReferral.MIN_REFERRAL_STAKE_POWER
        ) {
            st.lastBelowStakeTime[referrer] = block.timestamp;
            emit ReferralBelowStakeMarked(referrer, block.timestamp);
        }
    }

    /// @notice Clears a referrer's forfeiture arm once its power is back at or
    ///         above the 10,000e18 minimum. Anyone may (the referrer usually).
    /// @dev R3 review: an arm set during one dip stayed live after the
    ///      referrer recovered (here and in the source), so the next one-block
    ///      dip could be forfeited at once, with none of the 7-day grace the
    ///      owner arm exists for (the original `ReferralSplitter` LOW-4). A failed power
    ///      read counts as 0, so it can never disarm a referrer under the minimum.
    function referralDisarm(address referrer) external {
        LibSendReferral.Storage storage st = LibSendReferral.s();
        if (st.forfeitureArmedAt[referrer] == 0) revert ReferralNotArmed();
        if (LibSendReferral.votingPowerOf(referrer) < LibSendReferral.MIN_REFERRAL_STAKE_POWER) {
            revert ReferralStillBelowThreshold();
        }
        st.forfeitureArmedAt[referrer] = 0;
        emit ReferralForfeitureDisarmed(referrer);
    }

    // ------------------------------------------------------------------
    // owner
    // ------------------------------------------------------------------

    /// @notice Starts the 7-day forfeiture grace for a referrer under the minimum.
    /// @dev Ported from the original `ReferralSplitter`.
    function referralArmForfeiture(address referrer) external onlyOwner {
        if (referrer == address(0)) revert ReferralZeroAddress();
        if (LibSendReferral.votingPowerOf(referrer) >= LibSendReferral.MIN_REFERRAL_STAKE_POWER) {
            revert ReferralNotBelowThreshold();
        }
        LibSendReferral.s().forfeitureArmedAt[referrer] = block.timestamp;
        emit ReferralForfeitureArmed(referrer, block.timestamp);
    }

    /// @notice Sends a stale or banned referrer's unclaimed earnings to the treasury.
    /// @dev Ported from the original `ReferralSplitter`. An unbanned referrer must be
    ///      marked below stake, armed for 7 days, unclaimed for 90 days and still
    ///      under the minimum; a banned one can be forfeited 7 days after the ban.
    function referralForfeit(address referrer) external onlyOwner nonReentrant(MODULE) returns (uint256 amount) {
        LibSendReferral.Storage storage st = LibSendReferral.s();
        amount = st.pendingETH[referrer];
        if (amount == 0) revert ReferralNothingToClaim();
        if (!st.banned[referrer]) {
            uint256 armed = st.forfeitureArmedAt[referrer];
            if (
                LibSendReferral.votingPowerOf(referrer) >= LibSendReferral.MIN_REFERRAL_STAKE_POWER
                    || st.lastBelowStakeTime[referrer] == 0 || armed == 0
                    || block.timestamp < armed + LibSendReferral.BELOW_STAKE_GRACE_PERIOD
                    || block.timestamp < st.lastClaimTime[referrer] + LibSendReferral.FORFEITURE_PERIOD
            ) revert ReferralForfeitureConditionsNotMet();
        } else {
            uint256 readyAt = st.banExecutedAt[referrer] + LibSendReferral.BAN_FORFEIT_GRACE;
            if (block.timestamp < readyAt) revert ReferralForfeitGracePending(readyAt);
        }
        st.pendingETH[referrer] = 0;
        st.totalPendingETH -= amount;
        st.forfeitureArmedAt[referrer] = 0;
        st.totalForfeited[referrer] += amount;
        st.totalForfeitedAll += amount;
        address treasury = LibGuard.treasury();
        LibLedger.move(LibSendReferral.escrow(), treasury, LibLedger.ETH, amount);
        emit ReferralRewardsForfeited(referrer, treasury, amount);
    }

    /// @notice Bans (no new referees, no share, no claim) or unbans a referrer.
    /// @dev Ported from the original `ReferralSplitter` without the 24-hour delay.
    function referralSetBanned(address referrer, bool banned) external onlyOwner {
        if (referrer == address(0)) revert ReferralZeroAddress();
        LibSendReferral.Storage storage st = LibSendReferral.s();
        if (banned) {
            if (st.banned[referrer]) revert ReferralAlreadyBanned();
            st.banExecutedAt[referrer] = block.timestamp;
        } else if (!st.banned[referrer]) {
            revert ReferralNotBanned();
        }
        st.banned[referrer] = banned;
        emit ReferralBannedSet(referrer, banned);
    }

    /// @notice Clears a below-stake mark (and any forfeiture arm) once the
    ///         referrer is back over the minimum.
    /// @dev Ported from the original `ReferralSplitter` without the 24-hour delay.
    ///      R3 review: the arm is cleared too; the source left it live.
    function referralClearBelowStakeMark(address referrer) external onlyOwner {
        LibSendReferral.Storage storage st = LibSendReferral.s();
        if (st.lastBelowStakeTime[referrer] == 0) revert ReferralNotMarked();
        if (LibSendReferral.votingPowerOf(referrer) < LibSendReferral.MIN_REFERRAL_STAKE_POWER) {
            revert ReferralStillBelowThreshold();
        }
        st.lastBelowStakeTime[referrer] = 0;
        emit ReferralBelowStakeMarkCleared(referrer);
        if (st.forfeitureArmedAt[referrer] != 0) {
            st.forfeitureArmedAt[referrer] = 0;
            emit ReferralForfeitureDisarmed(referrer);
        }
    }

    /// @notice Sets the referrer share of each ETH swap fee: 1-3,000 bps.
    /// @dev Ported from the original `ReferralSplitter` without the 24-hour delay.
    function referralSetFeeBps(uint256 bps) external onlyOwner {
        if (bps == 0 || bps > LibSendReferral.MAX_REFERRAL_FEE) revert ReferralFeeOutOfRange(bps);
        LibSendReferral.Storage storage st = LibSendReferral.s();
        emit ReferralFeeBpsChanged(st.referralFeeBps, bps);
        st.referralFeeBps = bps;
    }

    // ------------------------------------------------------------------
    // views
    // ------------------------------------------------------------------

    /// @notice `account` as a user (its referrer) and as a referrer (earnings, status).
    function referralInfo(address account) public view returns (ReferralInfoView memory v) {
        LibSendReferral.Storage storage st = LibSendReferral.s();
        v.account = account;
        v.referrer = st.referrerOf[account];
        v.lastReferrerChange = st.lastReferrerChange[account];
        v.nextReferrerChangeAt = v.referrer == address(0) ? 0 : v.lastReferrerChange + LibSendReferral.REFERRER_COOLDOWN;
        v.totalReferred = st.totalReferred[account];
        v.totalEarned = st.totalEarned[account];
        v.pending = st.pendingETH[account];
        v.totalForfeited = st.totalForfeited[account];
        v.registeredAt = st.referrerRegisteredAt[account];
        v.claimableAt = v.registeredAt == 0 ? 0 : v.registeredAt + LibSendReferral.MIN_REFERRAL_AGE;
        v.lastClaimTime = st.lastClaimTime[account];
        v.belowStakeMarkedAt = st.lastBelowStakeTime[account];
        v.forfeitureArmedAt = st.forfeitureArmedAt[account];
        v.banned = st.banned[account];
        v.bannedAt = v.banned ? st.banExecutedAt[account] : 0;
        v.votingPower = LibSendReferral.votingPowerOf(account);
        v.qualified = !v.banned && v.votingPower >= LibSendReferral.MIN_REFERRAL_STAKE_POWER;
    }

    /// @notice Accounts that currently name `referrer` as their referrer.
    function referralRefereesOf(address referrer) external view returns (address[] memory) {
        return LibSendReferral.s().referees[referrer];
    }

    /// @notice Number of accounts ever named as a referrer.
    function referralCount() external view returns (uint256) {
        return LibSendReferral.s().referrers.length;
    }

    /// @notice The `index`-th referrer ever named, with its info.
    function referralAt(uint256 index) external view returns (ReferralInfoView memory) {
        return referralInfo(LibSendReferral.s().referrers[index]);
    }

    /// @notice The share `user`'s referrer would earn from a `fee` of ETH now.
    function referralPreviewShare(address user, uint256 fee) external view returns (uint256) {
        return LibSendReferral.previewShare(user, fee);
    }

    function referralConfig() external view returns (ReferralConfigView memory) {
        LibSendReferral.Storage storage st = LibSendReferral.s();
        return ReferralConfigView({
            referralFeeBps: st.referralFeeBps,
            maxReferralFeeBps: LibSendReferral.MAX_REFERRAL_FEE,
            minReferralStakePower: LibSendReferral.MIN_REFERRAL_STAKE_POWER,
            referrerCooldown: LibSendReferral.REFERRER_COOLDOWN,
            minReferralAge: LibSendReferral.MIN_REFERRAL_AGE,
            forfeiturePeriod: LibSendReferral.FORFEITURE_PERIOD,
            belowStakeGracePeriod: LibSendReferral.BELOW_STAKE_GRACE_PERIOD,
            banForfeitGrace: LibSendReferral.BAN_FORFEIT_GRACE,
            totalPendingETH: st.totalPendingETH,
            totalReferralsPaid: st.totalReferralsPaid,
            totalForfeited: st.totalForfeitedAll,
            escrow: LibSendReferral.escrow()
        });
    }

    function _checkReferrer(address referrer) private view {
        if (referrer == msg.sender) revert ReferralSelfReferral();
        if (referrer == address(0)) revert ReferralZeroAddress();
        if (LibSendReferral.s().banned[referrer]) revert ReferralBanned(referrer);
    }
}
