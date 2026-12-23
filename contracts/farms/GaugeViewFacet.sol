// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {IVotingPower} from "../interfaces/IVotingPower.sol";
import {LibSendFarm} from "./libraries/LibSendFarm.sol";
import {
    LibSendGauge, GaugeAllocation, GaugeEpochView, GaugeVoterView, GaugeNotInitialized
} from "./libraries/LibSendGauge.sol";

/// @notice One gauge (one farm) in the current epoch.
struct GaugeView {
    uint256 id; // = farm id
    uint256 lpId;
    bool active; // votable
    uint256 weight; // veSEND voted this epoch
    uint256 relativeWeightBps; // this epoch's share so far (0 below quorum)
    uint256 lastEpochRelativeBps; // last epoch's final share: what the farms pay by now
}

/// @notice The module's constants.
struct GaugeConfig {
    uint256 genesis;
    uint256 epochDuration;
    uint256 revealWindow;
    uint256 revealGrace;
    uint256 maxGaugesPerVoter;
    uint256 maxWeightPerGaugeBps;
    uint256 maxRelativeWeightBps;
    uint256 minTotalVoteWeightBps;
    uint256 minVoters;
}

/**
 * @title GaugeViewFacet
 * @notice Everything the game needs to draw gauge voting: the epoch clock and
 *         windows, every gauge's weight and share, each voter's vote and
 *         commitment, and the commitment hash to sign.
 * @dev    Ported from the views of the original `GaugeController`. Gauges are
 *         the farms (`gaugeCount() == farmCount()`). `emissionBudget` and
 *         `getGaugeEmission` are dropped: the farm module pays the real
 *         emission (`farmShareAt`, `farmInfo`).
 */
contract GaugeViewFacet {
    function gaugeConfig() external view returns (GaugeConfig memory c) {
        c.genesis = LibSendGauge.s().genesis;
        c.epochDuration = LibSendGauge.EPOCH_DURATION;
        c.revealWindow = LibSendGauge.REVEAL_WINDOW;
        c.revealGrace = LibSendGauge.REVEAL_GRACE;
        c.maxGaugesPerVoter = LibSendGauge.MAX_GAUGES_PER_VOTER;
        c.maxWeightPerGaugeBps = LibSendGauge.MAX_WEIGHT_PER_GAUGE_BPS;
        c.maxRelativeWeightBps = LibSendGauge.MAX_GAUGE_RELATIVE_WEIGHT_BPS;
        c.minTotalVoteWeightBps = LibSendGauge.MIN_TOTAL_VOTE_WEIGHT_BPS;
        c.minVoters = LibSendGauge.MIN_VOTING_NFTS_PER_EPOCH;
    }

    function gaugeCurrentEpoch() external view returns (uint256) {
        return LibSendGauge.currentEpoch(_st());
    }

    function gaugeEpochStart(uint256 epoch) external view returns (uint256) {
        return LibSendGauge.epochStart(_st(), epoch);
    }

    /// @notice An epoch's timetable and tally.
    function gaugeEpoch(uint256 epoch) public view returns (GaugeEpochView memory v) {
        LibSendGauge.Storage storage st = _st();
        v.epoch = epoch;
        v.start = LibSendGauge.epochStart(st, epoch);
        v.revealOpensAt = LibSendGauge.revealOpens(st, epoch);
        v.commitClosesAt = v.revealOpensAt - LibSendGauge.REVEAL_GRACE;
        v.revealClosesAt = v.start + LibSendGauge.EPOCH_DURATION;
        v.totalWeight = st.totalWeight[epoch];
        v.distinctVoters = st.distinctVoters[epoch];
        uint256 snap = st.snapshotPower[epoch];
        v.snapshotPower = snap == 0 ? 0 : snap - 1;
        v.quorumMet = LibSendGauge.quorumMet(st, epoch);
        v.isFinal = block.timestamp > v.revealClosesAt + LibSendGauge.REVEAL_GRACE;
    }

    function gaugeCurrent() external view returns (GaugeEpochView memory) {
        return gaugeEpoch(LibSendGauge.currentEpoch(_st()));
    }

    function gaugeQuorumMet(uint256 epoch) external view returns (bool) {
        return LibSendGauge.quorumMet(_st(), epoch);
    }

    /// @notice Number of gauges: one per farm.
    function gaugeCount() external view returns (uint256) {
        return LibSendFarm.s().farmCount;
    }

    /// @notice The gauge with id `index + 1`.
    function gaugeAt(uint256 index) external view returns (GaugeView memory) {
        return _view(index + 1);
    }

    function gaugeInfo(uint256 gauge) external view returns (GaugeView memory) {
        return _view(gauge);
    }

    /// @notice Every gauge, in id order.
    function gaugeList() external view returns (GaugeView[] memory out) {
        uint256 n = LibSendFarm.s().farmCount;
        out = new GaugeView[](n);
        for (uint256 i; i < n; ++i) {
            out[i] = _view(i + 1);
        }
    }

    function gaugeWeightAt(uint256 gauge, uint256 epoch) external view returns (uint256) {
        return _st().weight[epoch][gauge];
    }

    /// @notice The commit-reveal part of a gauge's weight (what bribes pay on).
    function gaugeRevealedWeightAt(uint256 gauge, uint256 epoch) external view returns (uint256) {
        return _st().revealedWeight[epoch][gauge];
    }

    /// @notice A gauge's share of epoch `epoch`, in bps (quorum and 50% cap applied).
    function gaugeRelativeWeightAt(uint256 gauge, uint256 epoch) external view returns (uint256) {
        return LibSendGauge.relativeWeight(_st(), epoch, gauge);
    }

    /// @notice `voter`'s vote in `epoch`.
    function gaugeVoteOf(address voter, uint256 epoch) external view returns (GaugeVoterView memory v) {
        LibSendGauge.Storage storage st = LibSendGauge.s();
        v.voted = st.voterVoted[voter][epoch];
        v.revealed = st.revealed[epoch][voter];
        v.positionId = st.voterPosition[epoch][voter];
        v.power = st.voterPower[epoch][voter];
        v.gauges = st.votedGauges[epoch][voter];
        v.powers = new uint256[](v.gauges.length);
        for (uint256 i; i < v.gauges.length; ++i) {
            v.powers[i] = st.votesOf[epoch][voter][v.gauges[i]];
        }
    }

    /// @notice veSEND `voter` put on `gauge` in `epoch`.
    function gaugeVotesOf(address voter, uint256 epoch, uint256 gauge) external view returns (uint256) {
        return LibSendGauge.s().votesOf[epoch][voter][gauge];
    }

    /// @notice A position's last allocation and the epoch it was cast in
    ///         (`lastVotedEpoch` is epoch + 1; 0 = never).
    function gaugePositionVotes(uint256 positionId)
        external
        view
        returns (GaugeAllocation[] memory votes, uint256 lastVotedEpoch)
    {
        LibSendGauge.Storage storage st = LibSendGauge.s();
        return (st.positionVotes[positionId], st.lastVotedEpoch[positionId]);
    }

    function gaugePositionVoted(uint256 positionId, uint256 epoch) external view returns (bool) {
        return LibSendGauge.s().positionVoted[positionId][epoch];
    }

    /// @notice `voter`'s open commitment for `epoch` and the position it uses.
    function gaugeCommitOf(address voter, uint256 epoch) external view returns (bytes32 commitment, uint256 positionId) {
        LibSendGauge.Storage storage st = LibSendGauge.s();
        return (st.activeCommit[voter][epoch], st.activeCommitPosition[voter][epoch]);
    }

    /// @notice What to commit for a vote; keep `salt` secret until the reveal.
    /// @dev Ported from the original `GaugeController`.
    function gaugeComputeCommitment(
        address voter,
        uint256 positionId,
        uint256[] calldata gauges,
        uint256[] calldata weights,
        bytes32 salt,
        uint256 epoch
    ) external view returns (bytes32) {
        return keccak256(abi.encode(block.chainid, address(this), voter, positionId, gauges, weights, salt, epoch));
    }

    /// @notice Whether reveals are open now, for the current epoch.
    /// @dev Ported from the original `GaugeController`.
    function gaugeRevealWindow()
        external
        view
        returns (uint256 epoch, bool open, uint256 revealOpensAt, uint256 revealClosesAt)
    {
        LibSendGauge.Storage storage st = _st();
        epoch = LibSendGauge.currentEpoch(st);
        revealOpensAt = LibSendGauge.revealOpens(st, epoch);
        revealClosesAt = LibSendGauge.epochStart(st, epoch) + LibSendGauge.EPOCH_DURATION;
        open = block.timestamp + LibSendGauge.REVEAL_GRACE >= revealOpensAt
            && block.timestamp <= revealClosesAt + LibSendGauge.REVEAL_GRACE;
    }

    /// @notice The veSEND `voter` would vote with now: min(snapshot, live).
    function gaugeVotingPowerOf(address voter) external view returns (uint256) {
        LibSendGauge.Storage storage st = _st();
        uint256 start = LibSendGauge.epochStart(st, LibSendGauge.currentEpoch(st));
        uint256 historical = IVotingPower(address(this)).stakeVotingPowerAt(voter, start > 0 ? start - 1 : 0);
        uint256 live = IVotingPower(address(this)).stakeVotingPower(voter);
        return historical < live ? historical : live;
    }

    function _st() private view returns (LibSendGauge.Storage storage st) {
        st = LibSendGauge.s();
        if (st.genesis == 0) revert GaugeNotInitialized();
    }

    function _view(uint256 gauge) private view returns (GaugeView memory v) {
        LibSendGauge.Storage storage st = _st();
        LibSendFarm.Storage storage fs = LibSendFarm.s();
        v.id = gauge;
        if (gauge == 0 || gauge > fs.farmCount) return v;
        uint256 epoch = LibSendGauge.currentEpoch(st);
        v.lpId = fs.farms[gauge].lpId;
        v.active = fs.farms[gauge].active;
        v.weight = st.weight[epoch][gauge];
        v.relativeWeightBps = LibSendGauge.relativeWeight(st, epoch, gauge);
        if (epoch > 0) v.lastEpochRelativeBps = LibSendGauge.relativeWeight(st, epoch - 1, gauge);
    }
}
