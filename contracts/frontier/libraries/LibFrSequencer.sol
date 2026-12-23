// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

// Why the beacon is not ready (0 = up and settled).
uint8 constant SEQUENCER_OK = 0;
// The attested status is "down".
uint8 constant SEQUENCER_DOWN = 1;
// The status is "up", but it came up less than one grace period ago.
uint8 constant SEQUENCER_IN_GRACE = 2;

/// @notice One attested change of status.
struct SequencerRound {
    uint256 round; // 1, 2, 3, … (round 1 is the "up" the beacon was lit with)
    bool down;
    uint256 changedAt; // when this status was posted
    address by; // the attester who posted it (the owner running the cut for round 1)
}

/// @notice Everything a reader needs about the beacon right now.
struct SequencerStatusView {
    bool down;
    uint256 changedAt; // when the current status was posted
    uint256 round;
    uint256 gracePeriod;
    uint256 readyAt; // when reads become safe: changedAt + gracePeriod while up, 0 while down
    bool ok; // up and past its grace period
    uint8 reason; // SEQUENCER_OK, SEQUENCER_DOWN or SEQUENCER_IN_GRACE
    uint256 attesterCount;
}

struct SequencerConfigView {
    uint256 minGracePeriod;
    uint256 maxGracePeriod;
    uint256 defaultGracePeriod;
    uint256 maxAttesters;
    uint256 maxHistory;
}

error SequencerAlreadyInitialized();
/// @notice Only an attester the owner named may post a status.
error SequencerNotAttester(address caller);
/// @notice The beacon already shows that status; posting it again would restart the grace period.
error SequencerSameStatus(bool down);
error SequencerZeroAddress();
/// @notice The attester already has that standing.
error SequencerAttesterUnchanged(address attester, bool allowed);
error SequencerTooManyAttesters(uint256 max);
/// @notice The grace period is at least one minute and at most one day.
error SequencerGraceOutOfRange(uint256 gracePeriod, uint256 min, uint256 max);
/// @notice The sequencer is attested down.
error SequencerDown(uint256 since);
/// @notice The sequencer came back up less than one grace period ago.
error SequencerInGrace(uint256 readyAt);
error SequencerNoSuchRound(uint256 round);

/// @notice Events of the sequencer beacon.
interface ISequencerEvents {
    event SequencerStatusPosted(uint256 indexed round, bool indexed down, uint256 changedAt, address indexed by);
    event SequencerAttesterSet(address indexed attester, bool allowed);
    event SequencerGracePeriodSet(uint256 oldGracePeriod, uint256 newGracePeriod);
}

/**
 * @title LibFrSequencer
 * @notice State of the sequencer beacon: whether Robinhood Chain's sequencer
 *         is up, as posted by attesters the owner names, and how long after
 *         it comes back up readers should still wait (the grace period).
 * @dev    The status is attested, not observed: nobody on chain can see a
 *         sequencer outage, so the beacon is only as good as its attesters.
 *         Every post records when the status changed; a status equal to
 *         the current one is refused, because re-posting "up" would quietly
 *         restart every reader's grace period. The beacon is lit "up as of
 *         the cut", so the first grace period after install is a settling
 *         period: readers wait, which is the safe direction.
 */
library LibFrSequencer {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.frontier.sequencer")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0xb5e7497571a28d71c594366f57e6304ad9d636326d8c65353ef6ef244a986d00;

    bytes32 internal constant MODULE = "frontier.sequencer";

    /// @dev Below a minute the gate is inert (a block or two passes).
    uint256 internal constant MIN_GRACE_PERIOD = 60;
    uint256 internal constant MAX_GRACE_PERIOD = 1 days;
    /// @dev An hour, the usual wait for pool reserves and averaged prices to catch up after an outage.
    uint256 internal constant DEFAULT_GRACE_PERIOD = 1 hours;
    uint256 internal constant MAX_ATTESTERS = 16;
    /// @dev The longest history one view returns.
    uint256 internal constant MAX_HISTORY = 50;

    struct Round {
        bool down;
        uint64 changedAt;
        address by;
    }

    /// @custom:storage-location erc7201:send.frontier.sequencer
    struct Storage {
        bool initialized;
        bool down;
        uint64 changedAt;
        uint256 round;
        uint256 gracePeriod;
        address[] attesters;
        mapping(address => uint256) attesterSlot; // index in `attesters` + 1 (0 = not an attester)
        mapping(uint256 => Round) rounds;
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    /// @dev Records a new status as the next round.
    function post(bool down, address by) internal returns (uint256 round) {
        Storage storage st = s();
        round = ++st.round;
        st.down = down;
        st.changedAt = uint64(block.timestamp);
        st.rounds[round] = Round({down: down, changedAt: uint64(block.timestamp), by: by});
        emit ISequencerEvents.SequencerStatusPosted(round, down, block.timestamp, by);
    }

    function setAttester(address who, bool allowed) internal {
        if (who == address(0)) revert SequencerZeroAddress();
        Storage storage st = s();
        uint256 slot = st.attesterSlot[who];
        if ((slot != 0) == allowed) revert SequencerAttesterUnchanged(who, allowed);
        if (allowed) {
            if (st.attesters.length >= MAX_ATTESTERS) revert SequencerTooManyAttesters(MAX_ATTESTERS);
            st.attesters.push(who);
            st.attesterSlot[who] = st.attesters.length;
        } else {
            uint256 last = st.attesters.length;
            if (slot != last) {
                address moved = st.attesters[last - 1];
                st.attesters[slot - 1] = moved;
                st.attesterSlot[moved] = slot;
            }
            st.attesters.pop();
            delete st.attesterSlot[who];
        }
        emit ISequencerEvents.SequencerAttesterSet(who, allowed);
    }

    function setGracePeriod(uint256 gracePeriod) internal {
        if (gracePeriod < MIN_GRACE_PERIOD || gracePeriod > MAX_GRACE_PERIOD) {
            revert SequencerGraceOutOfRange(gracePeriod, MIN_GRACE_PERIOD, MAX_GRACE_PERIOD);
        }
        Storage storage st = s();
        emit ISequencerEvents.SequencerGracePeriodSet(st.gracePeriod, gracePeriod);
        st.gracePeriod = gracePeriod;
    }

    /// @notice Up and past its grace period? `readyAt` is when it will be
    ///         (0 while the beacon says down: nobody knows yet).
    function check() internal view returns (bool ok, uint8 reason, uint256 readyAt) {
        Storage storage st = s();
        if (st.down) return (false, SEQUENCER_DOWN, 0);
        readyAt = uint256(st.changedAt) + st.gracePeriod;
        if (block.timestamp < readyAt) return (false, SEQUENCER_IN_GRACE, readyAt);
        return (true, SEQUENCER_OK, readyAt);
    }
}
