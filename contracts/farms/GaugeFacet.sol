// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {IVotingPower} from "../interfaces/IVotingPower.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibSendStaking} from "./libraries/LibSendStaking.sol";
import {LibSendFarm} from "./libraries/LibSendFarm.sol";
import {
    LibSendGauge,
    ITgGaugeEvents,
    GaugeAllocation,
    GaugeNotInitialized,
    GaugeNotPositionOwner,
    GaugeArrayLengthMismatch,
    GaugeTooManyGauges,
    GaugeVoteWindowClosed,
    GaugeCommitWindowClosed,
    GaugeAlreadyVotedThisEpoch,
    GaugeUserAlreadyVoted,
    GaugeLockExpired,
    GaugeZeroVotingPower,
    GaugeInvalidGauge,
    GaugeZeroWeight,
    GaugeWeightAboveCap,
    GaugeDuplicateGauge,
    GaugeWeightsMustSumToBps,
    GaugeZeroCommitment,
    GaugeAlreadyCommitted,
    GaugeUserHasActiveCommit,
    GaugeNoActiveCommit,
    GaugeCancelWindowClosed,
    GaugeRevealWindowNotOpen,
    GaugeNoCommitment,
    GaugeNotCommitter,
    GaugeCommitmentMismatch
} from "./libraries/LibSendGauge.sol";

/**
 * @title GaugeFacet
 * @notice Weekly gauge voting (GaugeController, ported). A veSEND holder who
 *         owns a running staking position splits 10,000 bps of their
 *         address's power over 1-8 farms' gauges (at most 5,000 each), once
 *         per 7-day epoch: openly with `gaugeVote`, or hidden with
 *         `gaugeCommit` and then `gaugeReveal` in the epoch's last 24 hours.
 *         Power is the smaller of the address's veSEND one second before the
 *         epoch began and its veSEND now. The tally steers the farms' SEND
 *         emission in the following epoch, and revealed votes earn bribes.
 * @dev    Ported from the original `GaugeController` and the original `VotePowerOracle`.
 *         Voting power is read with external self-calls to IVotingPower
 *         (`stakeVotingPowerAt`, `stakeVotingPower`). The position's lock is
 *         read from the staking module's storage. Pausing stops open votes
 *         and new commits; cancelling and revealing a commitment stay open,
 *         so a pause cannot strand votes already committed.
 */
contract GaugeFacet is Guarded {
    bytes32 private constant MODULE = LibSendGauge.MODULE;

    /// @notice Votes openly with position `positionId` as proof of a running lock.
    /// @dev Ported from the original `GaugeController`.
    function gaugeVote(uint256 positionId, uint256[] calldata gauges, uint256[] calldata weights)
        external
        nonReentrant(MODULE)
        whenNotPaused(MODULE)
    {
        LibSendGauge.Storage storage st = _init();
        _requireHolder(positionId);
        if (gauges.length != weights.length) revert GaugeArrayLengthMismatch();
        if (gauges.length > LibSendGauge.MAX_GAUGES_PER_VOTER) revert GaugeTooManyGauges(gauges.length);
        uint256 epoch = LibSendGauge.currentEpoch(st);
        if (block.timestamp + LibSendGauge.REVEAL_GRACE >= LibSendGauge.revealOpens(st, epoch)) {
            revert GaugeVoteWindowClosed();
        }
        if (st.positionVoted[positionId][epoch]) revert GaugeAlreadyVotedThisEpoch(positionId, epoch);
        if (st.voterVoted[msg.sender][epoch]) revert GaugeUserAlreadyVoted(msg.sender, epoch);
        _requireLive(positionId);
        uint256 power = _power(st, epoch);
        _tally(st, epoch, positionId, gauges, weights, power, false);
        emit ITgGaugeEvents.GaugeVoted(msg.sender, positionId, epoch, gauges, weights, power);
        LibSendPower.earn(msg.sender, LibSendPower.GAUGE_VOTE, LibSendPower.ref1(epoch)); // once per account and epoch
    }

    /// @notice Commits to a hidden vote, `gaugeComputeCommitment(...)`, for
    ///         this epoch; reveal it in the epoch's last 24 hours.
    /// @dev Ported from the original `GaugeController`.
    function gaugeCommit(uint256 positionId, bytes32 commitment) external nonReentrant(MODULE) whenNotPaused(MODULE) {
        if (commitment == bytes32(0)) revert GaugeZeroCommitment();
        LibSendGauge.Storage storage st = _init();
        _requireHolder(positionId);
        uint256 epoch = LibSendGauge.currentEpoch(st);
        if (block.timestamp + LibSendGauge.REVEAL_GRACE >= LibSendGauge.revealOpens(st, epoch)) {
            revert GaugeCommitWindowClosed();
        }
        if (st.positionVoted[positionId][epoch]) revert GaugeAlreadyVotedThisEpoch(positionId, epoch);
        if (st.commitmentOf[positionId][epoch] != bytes32(0)) revert GaugeAlreadyCommitted(positionId, epoch);
        if (st.voterVoted[msg.sender][epoch]) revert GaugeUserAlreadyVoted(msg.sender, epoch);
        if (st.activeCommit[msg.sender][epoch] != bytes32(0)) revert GaugeUserHasActiveCommit(msg.sender, epoch);
        _requireLive(positionId);
        st.commitmentOf[positionId][epoch] = commitment;
        st.committerOf[positionId][epoch] = msg.sender;
        st.activeCommit[msg.sender][epoch] = commitment;
        st.activeCommitPosition[msg.sender][epoch] = positionId;
        emit ITgGaugeEvents.GaugeVoteCommitted(msg.sender, positionId, epoch, commitment);
    }

    /// @notice Withdraws your commitment for `epoch`, until 10 minutes
    ///         before reveals open, so you can commit or vote again.
    /// @dev Ported from the original `GaugeController`.
    function gaugeCancelCommit(uint256 epoch) external nonReentrant(MODULE) {
        LibSendGauge.Storage storage st = _init();
        if (st.activeCommit[msg.sender][epoch] == bytes32(0)) revert GaugeNoActiveCommit(epoch);
        if (block.timestamp + 2 * LibSendGauge.REVEAL_GRACE >= LibSendGauge.revealOpens(st, epoch)) {
            revert GaugeCancelWindowClosed();
        }
        uint256 positionId = st.activeCommitPosition[msg.sender][epoch];
        delete st.commitmentOf[positionId][epoch];
        delete st.committerOf[positionId][epoch];
        delete st.activeCommit[msg.sender][epoch];
        delete st.activeCommitPosition[msg.sender][epoch];
        emit ITgGaugeEvents.GaugeVoteCommitCancelled(msg.sender, positionId, epoch);
    }

    /// @notice Reveals your committed vote and tallies it. Open from 24 h +
    ///         5 min before the epoch ends until 5 min after it.
    /// @dev Ported from the original `GaugeController`, including the
    ///      cross-epoch grace that reveals last epoch's commitment in the
    ///      first 5 minutes of the next.
    function gaugeReveal(uint256 positionId, uint256[] calldata gauges, uint256[] calldata weights, bytes32 salt)
        external
        nonReentrant(MODULE)
    {
        LibSendGauge.Storage storage st = _init();
        uint256 epoch = _openReveal(st, positionId);
        if (_hash(positionId, gauges, weights, salt, epoch) != st.commitmentOf[positionId][epoch]) {
            revert GaugeCommitmentMismatch();
        }
        if (gauges.length != weights.length) revert GaugeArrayLengthMismatch();
        if (gauges.length > LibSendGauge.MAX_GAUGES_PER_VOTER) revert GaugeTooManyGauges(gauges.length);
        if (st.voterVoted[msg.sender][epoch]) revert GaugeUserAlreadyVoted(msg.sender, epoch);
        _requireHolder(positionId);
        _requireLive(positionId);
        uint256 power = _power(st, epoch);
        delete st.commitmentOf[positionId][epoch];
        delete st.committerOf[positionId][epoch];
        delete st.activeCommit[msg.sender][epoch];
        delete st.activeCommitPosition[msg.sender][epoch];
        _tally(st, epoch, positionId, gauges, weights, power, true);
        emit ITgGaugeEvents.GaugeVoteRevealed(msg.sender, positionId, epoch, gauges, weights, power);
        LibSendPower.earn(msg.sender, LibSendPower.GAUGE_VOTE, LibSendPower.ref1(epoch)); // once per account and epoch
    }

    // ------------------------------------------------------------------
    // internals
    // ------------------------------------------------------------------

    function _init() private view returns (LibSendGauge.Storage storage st) {
        st = LibSendGauge.s();
        if (st.genesis == 0) revert GaugeNotInitialized();
    }

    /// @dev The epoch being revealed, checked to be in its reveal window and
    ///      to hold the caller's commitment. Ported from the original `GaugeController`.
    function _openReveal(LibSendGauge.Storage storage st, uint256 positionId) private view returns (uint256 epoch) {
        epoch = _revealEpoch(st, positionId);
        uint256 opens = LibSendGauge.revealOpens(st, epoch);
        uint256 closes = LibSendGauge.epochStart(st, epoch) + LibSendGauge.EPOCH_DURATION;
        if (block.timestamp + LibSendGauge.REVEAL_GRACE < opens) revert GaugeRevealWindowNotOpen();
        if (block.timestamp > closes + LibSendGauge.REVEAL_GRACE) revert GaugeRevealWindowNotOpen();
        if (st.positionVoted[positionId][epoch]) revert GaugeAlreadyVotedThisEpoch(positionId, epoch);
        if (st.commitmentOf[positionId][epoch] == bytes32(0)) revert GaugeNoCommitment(positionId, epoch);
        address committer = st.committerOf[positionId][epoch];
        if (committer != msg.sender) revert GaugeNotCommitter(msg.sender, committer);
    }

    /// @dev Ported from the original `GaugeController` (computeCommitment).
    function _hash(uint256 positionId, uint256[] memory gauges, uint256[] memory weights, bytes32 salt, uint256 epoch)
        private
        view
        returns (bytes32)
    {
        return keccak256(abi.encode(block.chainid, address(this), msg.sender, positionId, gauges, weights, salt, epoch));
    }

    /// @dev Ported from the original `GaugeController`.
    function _revealEpoch(LibSendGauge.Storage storage st, uint256 positionId) private view returns (uint256 epoch) {
        epoch = LibSendGauge.currentEpoch(st);
        if (
            epoch > 0 && st.commitmentOf[positionId][epoch] == bytes32(0)
                && st.commitmentOf[positionId][epoch - 1] != bytes32(0)
                && block.timestamp <= LibSendGauge.epochStart(st, epoch) + LibSendGauge.REVEAL_GRACE
        ) epoch -= 1;
    }

    function _requireHolder(uint256 positionId) private view {
        if (LibLedger.ownerOf(LibSendStaking.ledgerId(positionId)) != msg.sender) {
            revert GaugeNotPositionOwner(positionId, msg.sender);
        }
    }

    function _requireLive(uint256 positionId) private view {
        LibSendStaking.Position storage p = LibSendStaking.s().positions[positionId];
        if (p.amount == 0 || block.timestamp >= p.lockEnd) revert GaugeLockExpired(positionId);
    }

    /// @dev min(power one second before the epoch, power now): no
    ///      flash-staking into a vote, no voting with a lock that has ended.
    ///      Ported from the original `GaugeController`.
    function _power(LibSendGauge.Storage storage st, uint256 epoch) private view returns (uint256 power) {
        uint256 start = LibSendGauge.epochStart(st, epoch);
        uint256 snap = start > 0 ? start - 1 : 0;
        uint256 historical = IVotingPower(address(this)).stakeVotingPowerAt(msg.sender, snap);
        uint256 live = IVotingPower(address(this)).stakeVotingPower(msg.sender);
        power = historical < live ? historical : live;
        if (power == 0) revert GaugeZeroVotingPower();
    }

    /// @dev Ported from the original `GaugeController`.
    function _validate(uint256[] calldata gauges, uint256[] calldata weights) private view {
        LibSendFarm.Storage storage fs = LibSendFarm.s();
        uint256 total;
        for (uint256 i; i < gauges.length; ++i) {
            uint256 g = gauges[i];
            if (g == 0 || g > fs.farmCount || !fs.farms[g].active) revert GaugeInvalidGauge(g);
            uint256 w = weights[i];
            if (w == 0) revert GaugeZeroWeight(g);
            if (w > LibSendGauge.MAX_WEIGHT_PER_GAUGE_BPS) revert GaugeWeightAboveCap(g, w);
            for (uint256 j; j < i; ++j) {
                if (gauges[j] == g) revert GaugeDuplicateGauge(g);
            }
            total += w;
        }
        if (total != LibSendGauge.BPS) revert GaugeWeightsMustSumToBps(total);
    }

    /// @dev Ported from the original `GaugeController`, plus the per-voter
    ///      record bribes are paid from and the snapshot the quorum reads.
    function _tally(
        LibSendGauge.Storage storage st,
        uint256 epoch,
        uint256 positionId,
        uint256[] calldata gauges,
        uint256[] calldata weights,
        uint256 power,
        bool viaReveal
    ) private {
        _validate(gauges, weights);
        if (st.snapshotPower[epoch] == 0) {
            uint256 start = LibSendGauge.epochStart(st, epoch);
            st.snapshotPower[epoch] =
                IVotingPower(address(this)).stakeTotalVotingPowerAt(start > 0 ? start - 1 : 0) + 1;
        }
        delete st.positionVotes[positionId];
        st.lastVotedEpoch[positionId] = epoch + 1;
        st.positionVoted[positionId][epoch] = true;
        st.voterVoted[msg.sender][epoch] = true;
        ++st.distinctVoters[epoch];
        st.voterPower[epoch][msg.sender] = power;
        st.voterPosition[epoch][msg.sender] = positionId;
        st.revealed[epoch][msg.sender] = viaReveal;
        for (uint256 i; i < gauges.length; ++i) {
            uint256 g = gauges[i];
            uint256 allocated = (power * weights[i]) / LibSendGauge.BPS;
            uint256 w = st.weight[epoch][g] + allocated;
            st.weight[epoch][g] = w;
            st.totalWeight[epoch] += allocated;
            st.votesOf[epoch][msg.sender][g] = allocated;
            st.votedGauges[epoch][msg.sender].push(g);
            if (viaReveal) st.revealedWeight[epoch][g] += allocated;
            if (w > st.topWeight[epoch]) {
                st.topWeight[epoch] = w;
                st.topGauge[epoch] = g;
            }
            st.positionVotes[positionId].push(GaugeAllocation(g, weights[i]));
        }
    }
}
