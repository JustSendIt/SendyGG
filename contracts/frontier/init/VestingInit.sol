// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../../libraries/LibDiamond.sol";
import {LibFrVesting, IVestingEvents, VestingAlreadyInitialized} from "../libraries/LibFrVesting.sol";

/// @title VestingInit
/// @notice Run once, with delegatecall, in the cut that adds the vesting
///         facets: schedules of up to 4 years, 20 open schedules per
///         beneficiary, and no create fee.
contract VestingInit {
    address private immutable SELF = address(this);

    function initVesting() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibFrVesting.Storage storage st = LibFrVesting.s();
        if (st.initialized) revert VestingAlreadyInitialized();
        st.initialized = true;
        st.maxDuration = LibFrVesting.DEFAULT_MAX_DURATION;
        st.maxPerBeneficiary = LibFrVesting.DEFAULT_MAX_PER_BENEFICIARY;
        emit IVestingEvents.VestingLimitsSet(st.maxDuration, st.maxPerBeneficiary);
    }
}
