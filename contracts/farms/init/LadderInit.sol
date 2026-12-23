// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../../libraries/LibDiamond.sol";
import {
    LibSendLadder, ILadderEvents, LadderExitRule, LadderAlreadyInitialized
} from "../libraries/LibSendLadder.sol";

/// @title LadderInit
/// @notice Run once, with delegatecall, in the cut that adds the ladder
///         facets. Opens pool 1, a SEND ladder under the source's exit
///         schedule, with the owner running the cut as its distributor. Its
///         reward pot starts empty: the owner (or anyone) funds it with
///         `ladderFund` before notifying a period. The six deployed rooms
///         (PEPE on Ethereum; QR, MFER, BNKR, DRB, JBM on Base) stake tokens
///         that do not exist in Send, so they are not seeded; see contracts/farms/README.md.
contract LadderInit {
    address private immutable SELF = address(this);

    function initLadder() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibSendLadder.Storage storage st = LibSendLadder.s();
        if (st.initialized) revert LadderAlreadyInitialized();
        st.initialized = true;
        uint256 poolId = ++st.poolCount;
        LibSendLadder.Pool storage p = st.pools[poolId];
        p.distributor = msg.sender;
        p.exitRule = LadderExitRule.SCHEDULE;
        p.createdAt = block.timestamp;
        emit ILadderEvents.LadderPoolCreated(poolId, msg.sender, LadderExitRule.SCHEDULE);
    }
}
