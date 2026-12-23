// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../../libraries/LibDiamond.sol";
import {LibFrRestaking, RestakingAlreadyInitialized} from "../libraries/LibFrRestaking.sol";

/// @title RestakingInit
/// @notice Run once, with delegatecall, in the cut that adds the restaking
///         facets. Starts the ETH bonus stream at its default rate (0.00001
///         ETH per second) with an empty pot: anyone funds it with
///         `restakingFundBonus`.
contract RestakingInit {
    address private immutable SELF = address(this);

    function initRestaking() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibFrRestaking.Storage storage st = LibFrRestaking.s();
        if (st.initialized) revert RestakingAlreadyInitialized();
        st.initialized = true;
        st.bonusRate = LibFrRestaking.DEFAULT_BONUS_RATE;
        st.lastUpdate = block.timestamp;
    }
}
