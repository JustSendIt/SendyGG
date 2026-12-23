// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {
    LibFrSequencer,
    SequencerRound,
    SequencerStatusView,
    SequencerConfigView,
    SequencerNoSuchRound
} from "./libraries/LibFrSequencer.sol";

/**
 * @title SequencerViewFacet
 * @notice Read side of the sequencer beacon: the status with its grace
 *         period, the same answer in the five-field form of a sequencer
 *         uptime feed, the attesters, and the log of every change.
 */
contract SequencerViewFacet {
    /// @notice The beacon now: status, when it changed, the grace period and
    ///         whether reads are safe.
    function sequencerStatus() external view returns (SequencerStatusView memory v) {
        LibFrSequencer.Storage storage st = LibFrSequencer.s();
        v.down = st.down;
        v.changedAt = st.changedAt;
        v.round = st.round;
        v.gracePeriod = st.gracePeriod;
        uint256 readyAt;
        (v.ok, v.reason, readyAt) = LibFrSequencer.check();
        v.readyAt = st.down ? 0 : readyAt;
        v.attesterCount = st.attesters.length;
    }

    /// @notice The status in the shape uptime-feed readers expect: `answer`
    ///         0 means up and 1 down, `startedAt` (and `updatedAt`) is when
    ///         the current answer was posted, and `answeredInRound` equals
    ///         `roundId`.
    function sequencerLatestRoundData()
        external
        view
        returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)
    {
        LibFrSequencer.Storage storage st = LibFrSequencer.s();
        roundId = uint80(st.round);
        answer = st.down ? int256(1) : int256(0);
        startedAt = st.changedAt;
        updatedAt = st.changedAt;
        answeredInRound = roundId;
    }

    function sequencerAttesters() external view returns (address[] memory) {
        return LibFrSequencer.s().attesters;
    }

    function sequencerIsAttester(address account) external view returns (bool) {
        return LibFrSequencer.s().attesterSlot[account] != 0;
    }

    /// @notice One posted change, by round number (1 is the beacon's first light).
    function sequencerRound(uint256 round) public view returns (SequencerRound memory r) {
        LibFrSequencer.Storage storage st = LibFrSequencer.s();
        if (round == 0 || round > st.round) revert SequencerNoSuchRound(round);
        LibFrSequencer.Round storage x = st.rounds[round];
        r = SequencerRound({round: round, down: x.down, changedAt: x.changedAt, by: x.by});
    }

    /// @notice The last `count` changes (at most 50), newest first.
    function sequencerHistory(uint256 count) external view returns (SequencerRound[] memory list) {
        uint256 total = LibFrSequencer.s().round;
        if (count > LibFrSequencer.MAX_HISTORY) count = LibFrSequencer.MAX_HISTORY;
        if (count > total) count = total;
        list = new SequencerRound[](count);
        for (uint256 i; i < count; ++i) {
            list[i] = sequencerRound(total - i);
        }
    }

    function sequencerConfig() external pure returns (SequencerConfigView memory c) {
        c.minGracePeriod = LibFrSequencer.MIN_GRACE_PERIOD;
        c.maxGracePeriod = LibFrSequencer.MAX_GRACE_PERIOD;
        c.defaultGracePeriod = LibFrSequencer.DEFAULT_GRACE_PERIOD;
        c.maxAttesters = LibFrSequencer.MAX_ATTESTERS;
        c.maxHistory = LibFrSequencer.MAX_HISTORY;
    }
}
