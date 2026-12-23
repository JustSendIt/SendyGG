// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {
    LibFrVesting,
    IVestingEvents,
    VestingZeroAddress,
    VestingBadBeneficiary,
    VestingAmountTooSmall,
    VestingInvalidDuration,
    VestingInvalidCliff,
    VestingInvalidStart,
    VestingCliffNotReached,
    VestingNothingToRelease,
    VestingFinished,
    VestingNotBeneficiary,
    VestingLimitOutOfRange,
    VestingFeeAboveCap,
    VestingNothingToSweep
} from "./libraries/LibFrVesting.sol";

/**
 * @title VestingFacet
 * @notice SEND that ripens for someone over time. Anyone puts SEND into a
 *         schedule for a beneficiary (a start, a cliff and a duration); the
 *         SEND waits in the module's escrow and is paid out to the
 *         beneficiary as it vests. A release may be sent by anyone, but the
 *         SEND only ever goes to the beneficiary.
 *
 *         The creator cannot take a schedule back: there is no revoke and no
 *         clawback, so a schedule is a promise anyone can check on chain.
 *         The beneficiary may hand a schedule to another account.
 *
 *         Pause (key `frontier.vesting`) stops new schedules only. Releases
 *         and hand-overs never stop.
 */
contract VestingFacet is Guarded {
    bytes32 private constant MODULE = LibFrVesting.MODULE;

    // ------------------------------------------------------------------
    // creators
    // ------------------------------------------------------------------

    /// @notice Puts `amount` of the caller's ledger SEND into a new schedule
    ///         for `beneficiary`: nothing before `start + cliffSeconds`, all of
    ///         it at `start + durationSeconds`, linear from `start` in between.
    ///         Pays the create fee (ledger ETH, 0 by default) to the treasury.
    /// @param start May be up to a year ahead or up to 30 days back.
    function vestingCreate(
        address beneficiary,
        uint256 amount,
        uint64 start,
        uint64 cliffSeconds,
        uint64 durationSeconds
    ) external whenNotPaused(MODULE) nonReentrant(MODULE) returns (uint256 id) {
        _checkTerms(beneficiary, amount, start, cliffSeconds, durationSeconds);
        LibFrVesting.Storage storage st = LibFrVesting.s();
        id = ++st.count;
        LibFrVesting.list(beneficiary, id);
        LibFrVesting.Schedule storage sc = st.schedules[id];
        sc.creator = msg.sender;
        sc.start = start;
        sc.beneficiary = beneficiary;
        sc.cliff = start + cliffSeconds;
        sc.end = start + durationSeconds;
        sc.amount = amount;
        st.byCreator[msg.sender].push(id);
        st.held += amount;
        st.deposited += amount;
        LibLedger.move(msg.sender, LibFrVesting.escrow(), LibLedger.SEND, amount);
        emit IVestingEvents.VestingCreated(id, msg.sender, beneficiary, amount, start, sc.cliff, sc.end);

        uint256 fee = st.createFee;
        if (fee != 0) {
            address treasury = LibGuard.treasury();
            LibLedger.move(msg.sender, treasury, LibLedger.ETH, fee);
            emit IVestingEvents.VestingCreateFeePaid(msg.sender, treasury, fee);
        }
        // the creator, for SEND that vests at least a day from now (a backdated schedule is releasable at once)
        if (sc.end >= block.timestamp + 1 days) LibSendPower.earn(msg.sender, LibSendPower.VESTING_CREATE, LibSendPower.ref1(id));
    }

    /// @dev Every rule a new schedule must meet, except the per-beneficiary
    ///      limit (checked when it is listed).
    function _checkTerms(
        address beneficiary,
        uint256 amount,
        uint64 start,
        uint64 cliffSeconds,
        uint64 durationSeconds
    ) private view {
        if (beneficiary == address(0)) revert VestingZeroAddress();
        if (beneficiary == LibFrVesting.escrow()) revert VestingBadBeneficiary(beneficiary);
        if (amount < LibFrVesting.MIN_AMOUNT) revert VestingAmountTooSmall(amount, LibFrVesting.MIN_AMOUNT);
        uint64 maxDuration = LibFrVesting.s().maxDuration;
        if (durationSeconds < LibFrVesting.MIN_DURATION || durationSeconds > maxDuration) {
            revert VestingInvalidDuration(durationSeconds, LibFrVesting.MIN_DURATION, maxDuration);
        }
        if (cliffSeconds > durationSeconds) revert VestingInvalidCliff(cliffSeconds, durationSeconds);
        uint64 nowTs = uint64(block.timestamp);
        if (start > nowTs + LibFrVesting.MAX_START_DELAY) revert VestingInvalidStart(start);
        if (nowTs > LibFrVesting.MAX_BACKDATE && start < nowTs - LibFrVesting.MAX_BACKDATE) {
            revert VestingInvalidStart(start);
        }
    }

    // ------------------------------------------------------------------
    // beneficiaries (anyone may crank a release; it always pays the beneficiary)
    // ------------------------------------------------------------------

    /// @notice Pays schedule `id`'s beneficiary everything vested and not
    ///         yet paid. Anyone may send it.
    function vestingRelease(uint256 id) external nonReentrant(MODULE) returns (uint256 paid) {
        LibFrVesting.Schedule storage sc = LibFrVesting.schedule(id);
        if (block.timestamp < sc.cliff) revert VestingCliffNotReached(id, sc.cliff);
        paid = LibFrVesting.release(id, sc);
        if (paid == 0) revert VestingNothingToRelease(id);
    }

    /// @notice Releases every open schedule of `beneficiary` that has
    ///         something payable (at most the owner's per-beneficiary limit
    ///         of them). Anyone may send it.
    function vestingReleaseAll(address beneficiary) external nonReentrant(MODULE) returns (uint256 paid) {
        LibFrVesting.Storage storage st = LibFrVesting.s();
        uint256[] storage ids = st.open[beneficiary];
        // backwards: a finished schedule is swapped out with the last one
        for (uint256 i = ids.length; i > 0; --i) {
            uint256 id = ids[i - 1];
            paid += LibFrVesting.release(id, st.schedules[id]);
        }
        if (paid == 0) revert VestingNothingToRelease(0);
    }

    /// @notice The beneficiary hands schedule `id` to `to`, who then
    ///         receives every later release. Nothing vests faster or slower.
    function vestingTransfer(uint256 id, address to) external nonReentrant(MODULE) {
        LibFrVesting.Schedule storage sc = LibFrVesting.schedule(id);
        if (msg.sender != sc.beneficiary) revert VestingNotBeneficiary(id, msg.sender);
        if (to == address(0)) revert VestingZeroAddress();
        if (to == LibFrVesting.escrow() || to == msg.sender) revert VestingBadBeneficiary(to);
        if (sc.released == sc.amount) revert VestingFinished(id);
        LibFrVesting.unlist(msg.sender, id);
        LibFrVesting.list(to, id);
        sc.beneficiary = to;
        emit IVestingEvents.VestingTransferred(id, msg.sender, to);
    }

    // ------------------------------------------------------------------
    // owner
    // ------------------------------------------------------------------

    /// @notice The longest schedule a creator may make (1 day to 10 years)
    ///         and how many open schedules one beneficiary may have (1 to
    ///         100). Existing schedules never change.
    function vestingSetLimits(uint64 maxDuration, uint32 maxPerBeneficiary) external onlyOwner {
        if (maxDuration < LibFrVesting.MIN_DURATION || maxDuration > LibFrVesting.MAX_DURATION_CAP) {
            revert VestingLimitOutOfRange(maxDuration, LibFrVesting.MIN_DURATION, LibFrVesting.MAX_DURATION_CAP);
        }
        if (maxPerBeneficiary == 0 || maxPerBeneficiary > LibFrVesting.MAX_PER_BENEFICIARY_CAP) {
            revert VestingLimitOutOfRange(maxPerBeneficiary, 1, LibFrVesting.MAX_PER_BENEFICIARY_CAP);
        }
        LibFrVesting.Storage storage st = LibFrVesting.s();
        st.maxDuration = maxDuration;
        st.maxPerBeneficiary = maxPerBeneficiary;
        emit IVestingEvents.VestingLimitsSet(maxDuration, maxPerBeneficiary);
    }

    /// @notice The flat fee, in ledger ETH, a new schedule pays the treasury
    ///         (at most 0.02 ETH).
    function vestingSetCreateFee(uint256 fee) external onlyOwner {
        if (fee > LibFrVesting.MAX_CREATE_FEE) revert VestingFeeAboveCap(fee, LibFrVesting.MAX_CREATE_FEE);
        LibFrVesting.Storage storage st = LibFrVesting.s();
        emit IVestingEvents.VestingCreateFeeSet(st.createFee, fee);
        st.createFee = fee;
    }

    /// @notice Sends SEND that reached the escrow outside any schedule (a
    ///         plain ledger transfer) to `to`. What schedules hold is never
    ///         touched.
    function vestingSweepStranded(address to) external onlyOwner returns (uint256 amount) {
        if (to == address(0)) revert VestingZeroAddress();
        address esc = LibFrVesting.escrow();
        uint256 balance = LibLedger.balanceOf(esc, LibLedger.SEND);
        uint256 held = LibFrVesting.s().held;
        if (balance <= held) revert VestingNothingToSweep();
        amount = balance - held;
        LibLedger.move(esc, to, LibLedger.SEND, amount);
        emit IVestingEvents.VestingStrandedSwept(to, amount);
    }
}
