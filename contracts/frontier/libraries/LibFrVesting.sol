// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../../ledger/LibLedger.sol";

/// @notice Everything the UI shows about one schedule, with the live numbers
///         already worked out at the current block.
struct VestingScheduleView {
    uint256 id;
    address creator;
    address beneficiary;
    uint64 start;
    uint64 cliff; // absolute: nothing is releasable before it
    uint64 end; // absolute: everything has vested from here on
    uint256 amount; // SEND put in at creation
    uint256 released; // paid to the beneficiary so far
    uint256 vested; // vested by now (0 before the cliff)
    uint256 releasable; // vested − released
    uint256 locked; // amount − vested: still in escrow and not yet payable
    bool cliffReached;
    bool fullyVested;
    bool finished; // everything released; the schedule left its beneficiary's list
}

struct VestingConfigView {
    uint64 minDuration;
    uint64 maxDuration;
    uint64 maxDurationCap;
    uint64 maxStartDelay;
    uint64 maxBackdate;
    uint256 minAmount;
    uint32 maxPerBeneficiary;
    uint32 maxPerBeneficiaryCap;
    uint256 createFee; // ledger ETH paid to the treasury per schedule
    uint256 maxCreateFee;
    address escrow;
}

struct VestingTotalsView {
    uint256 schedules; // ids issued
    uint256 deposited; // SEND put into every schedule ever
    uint256 released; // SEND paid out of every schedule ever
    uint256 held; // deposited − released: what the escrow owes beneficiaries
}

error VestingAlreadyInitialized();
error VestingZeroAddress();
/// @notice The module's own escrow can never be a beneficiary.
error VestingBadBeneficiary(address beneficiary);
error VestingAmountTooSmall(uint256 amount, uint256 minimum);
error VestingInvalidDuration(uint64 duration, uint64 minimum, uint64 maximum);
error VestingInvalidCliff(uint64 cliffSeconds, uint64 duration);
/// @notice The start is more than a year ahead or more than 30 days back.
error VestingInvalidStart(uint64 start);
error VestingTooManySchedules(address beneficiary, uint256 maximum);
error VestingNoSuchSchedule(uint256 id);
error VestingCliffNotReached(uint256 id, uint64 cliff);
error VestingNothingToRelease(uint256 id);
/// @notice Everything in the schedule has been paid out.
error VestingFinished(uint256 id);
error VestingNotBeneficiary(uint256 id, address caller);
error VestingLimitOutOfRange(uint256 value, uint256 minimum, uint256 maximum);
error VestingFeeAboveCap(uint256 fee, uint256 cap);
error VestingNothingToSweep();

/// @notice Events of the vesting module.
interface IVestingEvents {
    event VestingCreated(
        uint256 indexed id,
        address indexed creator,
        address indexed beneficiary,
        uint256 amount,
        uint64 start,
        uint64 cliff,
        uint64 end
    );
    /// @dev `by` is whoever sent the release; the SEND always goes to `beneficiary`.
    event VestingReleased(uint256 indexed id, address indexed beneficiary, address by, uint256 amount, bool finished);
    event VestingTransferred(uint256 indexed id, address indexed from, address indexed to);
    event VestingCreateFeePaid(address indexed payer, address indexed treasury, uint256 fee);
    event VestingLimitsSet(uint64 maxDuration, uint32 maxPerBeneficiary);
    event VestingCreateFeeSet(uint256 oldFee, uint256 newFee);
    event VestingStrandedSwept(address indexed to, uint256 amount);
}

/**
 * @title LibFrVesting
 * @notice State and maths of the vesting module: SEND that ripens for a
 *         beneficiary over time. A schedule has a start, a cliff and an end;
 *         nothing is payable before the cliff, everything is payable from the
 *         end, and in between the vested part grows linearly from the start
 *         (so the cliff releases the part that built up behind it at once).
 * @dev    All schedules' SEND sits in the module's ledger escrow. `held` is
 *         Σ(amount − released) over every schedule, so the escrow's SEND
 *         balance is always at least `held`; anything above it is a stray
 *         transfer the owner may sweep.
 */
library LibFrVesting {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.frontier.vesting")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0x3654c89f30636a7c881458fdb4452537a5764a5190cd53efc524804725f82f00;

    bytes32 internal constant MODULE = "frontier.vesting";

    /// @dev Below a day a "vest" only delays: nobody could read it before it unlocked.
    uint64 internal constant MIN_DURATION = 1 days;
    /// @dev The owner's limit on durations can never go above ten years.
    uint64 internal constant MAX_DURATION_CAP = 3650 days;
    uint64 internal constant DEFAULT_MAX_DURATION = 4 * 365 days;
    /// @dev A start further ahead is more likely a units mistake than a plan.
    uint64 internal constant MAX_START_DELAY = 365 days;
    /// @dev Back-dating makes part of a schedule payable at once; a month is the most allowed.
    uint64 internal constant MAX_BACKDATE = 30 days;
    /// @dev 0.01 ETH of SEND at 10,000,000 SEND per ETH: dust schedules cannot fill a beneficiary's list cheaply.
    uint256 internal constant MIN_AMOUNT = 100_000e18;
    uint32 internal constant DEFAULT_MAX_PER_BENEFICIARY = 20;
    uint32 internal constant MAX_PER_BENEFICIARY_CAP = 100;
    /// @dev The per-schedule fee in ledger ETH can never go above this; it starts at 0.
    uint256 internal constant MAX_CREATE_FEE = 0.02 ether;

    struct Schedule {
        address creator;
        uint64 start;
        address beneficiary;
        uint64 cliff;
        uint64 end;
        uint256 amount;
        uint256 released;
    }

    /// @custom:storage-location erc7201:send.frontier.vesting
    struct Storage {
        bool initialized;
        uint64 maxDuration;
        uint32 maxPerBeneficiary;
        uint256 createFee;
        uint256 count; // schedule ids issued, from 1
        mapping(uint256 => Schedule) schedules;
        mapping(address => uint256[]) open; // beneficiary => schedules not yet fully released
        mapping(uint256 => uint256) openIndex; // schedule id => index in its beneficiary's `open`
        mapping(address => uint256[]) byCreator; // append-only
        uint256 held; // Σ(amount − released)
        uint256 deposited;
        uint256 released;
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

    function schedule(uint256 id) internal view returns (Schedule storage sc) {
        if (id == 0 || id > s().count) revert VestingNoSuchSchedule(id);
        sc = s().schedules[id];
    }

    /// @notice How much of `sc` has vested at time `t`: 0 before the cliff,
    ///         all of it from the end, linear from the start in between.
    function vestedAt(Schedule storage sc, uint256 t) internal view returns (uint256) {
        if (t < sc.cliff) return 0;
        if (t >= sc.end) return sc.amount;
        return (sc.amount * (t - sc.start)) / (sc.end - sc.start);
    }

    function releasable(Schedule storage sc) internal view returns (uint256) {
        return vestedAt(sc, block.timestamp) - sc.released;
    }

    /// @notice Pays what has vested and not been paid yet to the beneficiary;
    ///         a schedule paid in full leaves its beneficiary's list. Returns 0
    ///         (and changes nothing) when nothing is payable.
    function release(uint256 id, Schedule storage sc) internal returns (uint256 paid) {
        paid = releasable(sc);
        if (paid == 0) return 0;
        Storage storage st = s();
        sc.released += paid;
        st.held -= paid;
        st.released += paid;
        bool finished = sc.released == sc.amount;
        if (finished) unlist(sc.beneficiary, id);
        LibLedger.move(escrow(), sc.beneficiary, LibLedger.SEND, paid);
        emit IVestingEvents.VestingReleased(id, sc.beneficiary, msg.sender, paid, finished);
    }

    /// @notice Adds `id` to `beneficiary`'s open list, within the owner's limit.
    function list(address beneficiary, uint256 id) internal {
        Storage storage st = s();
        uint256[] storage ids = st.open[beneficiary];
        if (ids.length >= st.maxPerBeneficiary) revert VestingTooManySchedules(beneficiary, st.maxPerBeneficiary);
        st.openIndex[id] = ids.length;
        ids.push(id);
    }

    function unlist(address beneficiary, uint256 id) internal {
        Storage storage st = s();
        uint256[] storage ids = st.open[beneficiary];
        uint256 idx = st.openIndex[id];
        uint256 last = ids[ids.length - 1];
        ids[idx] = last;
        st.openIndex[last] = idx;
        ids.pop();
        delete st.openIndex[id];
    }

    function scheduleView(uint256 id) internal view returns (VestingScheduleView memory v) {
        Schedule storage sc = schedule(id);
        v.id = id;
        v.creator = sc.creator;
        v.beneficiary = sc.beneficiary;
        v.start = sc.start;
        v.cliff = sc.cliff;
        v.end = sc.end;
        v.amount = sc.amount;
        v.released = sc.released;
        v.vested = vestedAt(sc, block.timestamp);
        v.releasable = v.vested - sc.released;
        v.locked = sc.amount - v.vested;
        v.cliffReached = block.timestamp >= sc.cliff;
        v.fullyVested = block.timestamp >= sc.end;
        v.finished = sc.released == sc.amount;
    }
}
