// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../../libraries/LibDiamond.sol";
import {LibFrStream, StreamAlreadyInitialized} from "../libraries/LibFrStream.sol";

/// @title StreamInit
/// @notice Run once, with delegatecall, in the cut that adds the stream
///         facets. Sets 7-day periods. The stream starts dry: anyone pays ETH
///         in with `streamFund` and starts a period with `streamNotify`.
contract StreamInit {
    address private immutable SELF = address(this);

    function initStream() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibFrStream.Storage storage st = LibFrStream.s();
        if (st.initialized) revert StreamAlreadyInitialized();
        st.initialized = true;
        st.rewardsDuration = LibFrStream.DEFAULT_DURATION;
        st.lastUpdate = block.timestamp;
    }
}
