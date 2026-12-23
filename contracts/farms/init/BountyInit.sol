// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../../libraries/LibDiamond.sol";
import {LibLedger} from "../../ledger/LibLedger.sol";
import {LibSendBounty} from "../libraries/LibSendBounty.sol";

/// @notice The bounty module has been initialised already.
error BountyAlreadyInitialized();

/// @title BountyInit
/// @notice Run once, with delegatecall, in the cut that adds the bounty
///         facets. Sets the minimum reward to the source's 0.001 ETH
///         (the original `MemeBountyBoard`) and, for SEND rewards, 10,000 SEND (the
///         same 0.001 ETH at 10,000,000 SEND per ETH).
contract BountyInit {
    address private immutable SELF = address(this);

    function initBounty() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibSendBounty.Storage storage st = LibSendBounty.s();
        if (st.initialized) revert BountyAlreadyInitialized();
        st.initialized = true;
        st.minReward[LibLedger.ETH] = LibSendBounty.DEFAULT_MIN_REWARD;
        st.minReward[LibLedger.SEND] = LibSendBounty.DEFAULT_MIN_REWARD_SEND;
    }
}
