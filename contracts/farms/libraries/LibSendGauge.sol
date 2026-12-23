// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

// ---------------------------------------------------------------------------
// Errors of the gauge module (GaugeController, ported).
// ---------------------------------------------------------------------------

/// @notice The gauge module has been initialised already.
error GaugeAlreadyInitialized();
/// @notice Only the ledger holder of the staking position may vote with it.
error GaugeNotPositionOwner(uint256 positionId, address caller);
/// @notice `gauges` and `weights` differ in length.
error GaugeArrayLengthMismatch();
/// @notice A vote spreads over at most 8 gauges.
error GaugeTooManyGauges(uint256 count);
/// @notice Open votes and commits close 5 minutes before reveals open.
error GaugeVoteWindowClosed();
/// @notice This position has voted in this epoch already.
error GaugeAlreadyVotedThisEpoch(uint256 positionId, uint256 epoch);
/// @notice This address has voted in this epoch already.
error GaugeUserAlreadyVoted(address voter, uint256 epoch);
/// @notice The position's lock has ended (or it was closed).
error GaugeLockExpired(uint256 positionId);
/// @notice No veSEND at the epoch snapshot (or now).
error GaugeZeroVotingPower();
/// @notice Not an active farm's gauge.
error GaugeInvalidGauge(uint256 gauge);
/// @notice Every listed gauge needs a weight.
error GaugeZeroWeight(uint256 gauge);
/// @notice One gauge may take at most 5,000 bps of a vote.
error GaugeWeightAboveCap(uint256 gauge, uint256 weight);
/// @notice A gauge is listed twice.
error GaugeDuplicateGauge(uint256 gauge);
/// @notice Weights must add up to 10,000 bps.
error GaugeWeightsMustSumToBps(uint256 sum);
/// @notice Commits close 5 minutes before reveals open.
error GaugeCommitWindowClosed();
/// @notice The commitment hash is zero.
error GaugeZeroCommitment();
/// @notice This position has a commitment for this epoch already.
error GaugeAlreadyCommitted(uint256 positionId, uint256 epoch);
/// @notice This address has an open commitment for this epoch already.
error GaugeUserHasActiveCommit(address voter, uint256 epoch);
/// @notice No open commitment of the caller's for that epoch.
error GaugeNoActiveCommit(uint256 epoch);
/// @notice Commitments can be cancelled until 10 minutes before reveals open.
error GaugeCancelWindowClosed();
/// @notice Reveals run in the last 24 hours of the epoch (5 minutes either side).
error GaugeRevealWindowNotOpen();
/// @notice The position has no commitment for that epoch.
error GaugeNoCommitment(uint256 positionId, uint256 epoch);
/// @notice Only the address that committed may reveal.
error GaugeNotCommitter(address caller, address committer);
/// @notice The revealed vote does not hash to the commitment.
error GaugeCommitmentMismatch();
/// @notice The gauge module is not installed (no genesis).
error GaugeNotInitialized();

/// @notice Events of the gauge module, emitted as `ITgGaugeEvents.<Name>`.
interface ITgGaugeEvents {
    event GaugeVoted(
        address indexed voter, uint256 indexed positionId, uint256 indexed epoch, uint256[] gauges, uint256[] weights, uint256 power
    );
    event GaugeVoteCommitted(
        address indexed voter, uint256 indexed positionId, uint256 indexed epoch, bytes32 commitment
    );
    event GaugeVoteRevealed(
        address indexed voter, uint256 indexed positionId, uint256 indexed epoch, uint256[] gauges, uint256[] weights, uint256 power
    );
    event GaugeVoteCommitCancelled(address indexed voter, uint256 indexed positionId, uint256 indexed epoch);
}

/// @notice A gauge and the bps of a vote it got.
struct GaugeAllocation {
    uint256 gauge;
    uint256 weight;
}

/// @notice One epoch's timetable and tally.
struct GaugeEpochView {
    uint256 epoch;
    uint256 start;
    uint256 commitClosesAt; // open votes and commits stop (reveal - 5 min)
    uint256 revealOpensAt;
    uint256 revealClosesAt; // epoch end; reveals are taken until 5 min after
    uint256 totalWeight;
    uint256 distinctVoters;
    uint256 snapshotPower; // total veSEND at start - 1 (read at the first vote)
    bool quorumMet;
    bool isFinal; // reveals are over: the tally can no longer change
}

/// @notice One address's vote in one epoch.
struct GaugeVoterView {
    bool voted;
    bool revealed; // came through commit-reveal (earns bribes)
    uint256 positionId;
    uint256 power;
    uint256[] gauges;
    uint256[] powers;
}

/**
 * @title LibSendGauge
 * @notice Storage and tally maths of the gauge module: Curve-style weekly
 *         votes of veSEND across the farms' gauges (gauge id = farm id), by
 *         open vote or commit-reveal, with the quorum and 50% cap the source
 *         declared but never applied. The farm module splits its emission by
 *         the result.
 * @dev    Ported from the original `GaugeController` and the original `VotePowerOracle`.
 */
library LibSendGauge {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.farms.gauge")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0xaf47dc018af55c6c848bcb53e7b03991993c7c52db11968327dec44fd7d55500;

    bytes32 internal constant MODULE = "farms.gauge";

    // Ported from the original `GaugeController`.
    uint256 internal constant EPOCH_DURATION = 7 days;
    uint256 internal constant MAX_GAUGES_PER_VOTER = 8;
    uint256 internal constant MAX_WEIGHT_PER_GAUGE_BPS = 5000;
    uint256 internal constant BPS = 10000;
    uint256 internal constant MAX_GAUGE_RELATIVE_WEIGHT_BPS = 5000;
    uint256 internal constant REVEAL_WINDOW = 24 hours;
    uint256 internal constant REVEAL_GRACE = 5 minutes;
    uint256 internal constant MIN_TOTAL_VOTE_WEIGHT_BPS = 500;
    uint256 internal constant MIN_VOTING_NFTS_PER_EPOCH = 3;

    /// @custom:storage-location erc7201:send.farms.gauge
    struct Storage {
        bool initialized;
        uint256 genesis; // first epoch start, a Unix-week boundary
        mapping(uint256 => mapping(uint256 => uint256)) weight; // epoch => gauge => veSEND
        mapping(uint256 => mapping(uint256 => uint256)) revealedWeight; // the commit-reveal part
        mapping(uint256 => uint256) totalWeight;
        mapping(uint256 => uint256) distinctVoters;
        mapping(uint256 => uint256) snapshotPower; // total veSEND at start - 1, plus 1 (0 = not read yet)
        mapping(uint256 => uint256) topGauge; // epoch => gauge with the most weight
        mapping(uint256 => uint256) topWeight;
        mapping(uint256 => uint256) lastVotedEpoch; // position => epoch + 1
        mapping(uint256 => mapping(uint256 => bool)) positionVoted; // position => epoch
        mapping(uint256 => GaugeAllocation[]) positionVotes; // position => last allocation
        mapping(address => mapping(uint256 => bool)) voterVoted; // voter => epoch
        mapping(uint256 => mapping(address => mapping(uint256 => uint256))) votesOf; // epoch => voter => gauge => veSEND
        mapping(uint256 => mapping(address => uint256[])) votedGauges; // epoch => voter => gauges
        mapping(uint256 => mapping(address => uint256)) voterPower; // epoch => voter => veSEND used
        mapping(uint256 => mapping(address => uint256)) voterPosition; // epoch => voter => position
        mapping(uint256 => mapping(address => bool)) revealed; // epoch => voter => vote came by reveal
        mapping(uint256 => mapping(uint256 => bytes32)) commitmentOf; // position => epoch
        mapping(uint256 => mapping(uint256 => address)) committerOf; // position => epoch
        mapping(address => mapping(uint256 => bytes32)) activeCommit; // voter => epoch
        mapping(address => mapping(uint256 => uint256)) activeCommitPosition; // voter => epoch
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    /// @dev Ported from the original `GaugeController`.
    function currentEpoch(Storage storage st) internal view returns (uint256) {
        return (block.timestamp - st.genesis) / EPOCH_DURATION;
    }

    function epochStart(Storage storage st, uint256 epoch) internal view returns (uint256) {
        return st.genesis + epoch * EPOCH_DURATION;
    }

    function revealOpens(Storage storage st, uint256 epoch) internal view returns (uint256) {
        return epochStart(st, epoch) + EPOCH_DURATION - REVEAL_WINDOW;
    }

    /// @notice When epoch `epoch`'s tally is final: its reveals are over.
    function finalAt(Storage storage st, uint256 epoch) internal view returns (uint256) {
        return epochStart(st, epoch) + EPOCH_DURATION + REVEAL_GRACE;
    }

    /// @notice At least three distinct voters AND at least 5% of the total
    ///         veSEND at the snapshot voted.
    /// @dev Ported from the original `GaugeController`, plus the declared but
    ///      never checked MIN_TOTAL_VOTE_WEIGHT_BPS floor (:108).
    function quorumMet(Storage storage st, uint256 epoch) internal view returns (bool) {
        uint256 total = st.totalWeight[epoch];
        if (total == 0) return false;
        if (st.distinctVoters[epoch] < MIN_VOTING_NFTS_PER_EPOCH) return false;
        uint256 snap = st.snapshotPower[epoch];
        uint256 power = snap == 0 ? 0 : snap - 1;
        return total * BPS >= power * MIN_TOTAL_VOTE_WEIGHT_BPS;
    }

    /// @notice Gauge's share of the epoch in bps: 0 below quorum; no gauge
    ///         above 50%, the excess shared out over the others in proportion.
    /// @dev Ported from the original `GaugeController`, with the
    ///      MAX_GAUGE_RELATIVE_WEIGHT_BPS cap and renormalisation its NatSpec
    ///      describes (:63-68). At most one gauge can exceed half the total.
    function relativeWeight(Storage storage st, uint256 epoch, uint256 gauge) internal view returns (uint256) {
        if (!quorumMet(st, epoch)) return 0;
        uint256 total = st.totalWeight[epoch];
        uint256 w = st.weight[epoch][gauge];
        if (w == 0) return 0;
        uint256 top = st.topWeight[epoch];
        if (top * BPS > total * MAX_GAUGE_RELATIVE_WEIGHT_BPS) {
            if (gauge == st.topGauge[epoch]) return MAX_GAUGE_RELATIVE_WEIGHT_BPS;
            return (w * (BPS - MAX_GAUGE_RELATIVE_WEIGHT_BPS)) / (total - top);
        }
        return (w * BPS) / total;
    }
}
