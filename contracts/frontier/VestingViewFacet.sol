// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {
    LibFrVesting, VestingScheduleView, VestingConfigView, VestingTotalsView
} from "./libraries/LibFrVesting.sol";

/**
 * @title VestingViewFacet
 * @notice Read side of the vesting module: one schedule with its live
 *         numbers, a beneficiary's open schedules, the schedules a creator
 *         made (a page at a time), what a schedule will have vested at any
 *         moment, the module's totals and its limits.
 */
contract VestingViewFacet {
    /// @notice Schedule ids issued so far (ids run from 1).
    function vestingCount() external view returns (uint256) {
        return LibFrVesting.s().count;
    }

    /// @notice Schedule `id` with what has vested, been paid and is payable now.
    function vestingSchedule(uint256 id) external view returns (VestingScheduleView memory) {
        return LibFrVesting.scheduleView(id);
    }

    /// @notice The schedules still paying `beneficiary` (fully paid ones drop off).
    function vestingSchedulesOf(address beneficiary) external view returns (uint256[] memory) {
        return LibFrVesting.s().open[beneficiary];
    }

    /// @notice `vestingSchedulesOf` with every schedule's live numbers.
    function vestingScheduleDetailsOf(address beneficiary)
        external
        view
        returns (VestingScheduleView[] memory out)
    {
        uint256[] storage ids = LibFrVesting.s().open[beneficiary];
        out = new VestingScheduleView[](ids.length);
        for (uint256 i = 0; i < ids.length; ++i) {
            out[i] = LibFrVesting.scheduleView(ids[i]);
        }
    }

    /// @notice Up to `limit` ids of the schedules `creator` made, from
    ///         `offset` on, and how many it made in all.
    function vestingCreatedBy(address creator, uint256 offset, uint256 limit)
        external
        view
        returns (uint256[] memory page, uint256 total)
    {
        uint256[] storage ids = LibFrVesting.s().byCreator[creator];
        total = ids.length;
        if (offset >= total) return (new uint256[](0), total);
        uint256 end = limit > total - offset ? total : offset + limit;
        page = new uint256[](end - offset);
        for (uint256 i = offset; i < end; ++i) {
            page[i - offset] = ids[i];
        }
    }

    /// @notice How much of schedule `id` has vested (paid or not) at `timestamp`.
    function vestingVestedAt(uint256 id, uint64 timestamp) external view returns (uint256) {
        return LibFrVesting.vestedAt(LibFrVesting.schedule(id), timestamp);
    }

    function vestingTotals() external view returns (VestingTotalsView memory t) {
        LibFrVesting.Storage storage st = LibFrVesting.s();
        t.schedules = st.count;
        t.deposited = st.deposited;
        t.released = st.released;
        t.held = st.held;
    }

    function vestingConfig() external view returns (VestingConfigView memory c) {
        LibFrVesting.Storage storage st = LibFrVesting.s();
        c.minDuration = LibFrVesting.MIN_DURATION;
        c.maxDuration = st.maxDuration;
        c.maxDurationCap = LibFrVesting.MAX_DURATION_CAP;
        c.maxStartDelay = LibFrVesting.MAX_START_DELAY;
        c.maxBackdate = LibFrVesting.MAX_BACKDATE;
        c.minAmount = LibFrVesting.MIN_AMOUNT;
        c.maxPerBeneficiary = st.maxPerBeneficiary;
        c.maxPerBeneficiaryCap = LibFrVesting.MAX_PER_BENEFICIARY_CAP;
        c.createFee = st.createFee;
        c.maxCreateFee = LibFrVesting.MAX_CREATE_FEE;
        c.escrow = LibFrVesting.escrow();
    }
}
