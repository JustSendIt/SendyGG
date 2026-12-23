// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../../libraries/LibDiamond.sol";
import {LibRhAccounts} from "../libraries/LibRhAccounts.sol";
import {LibRhCalls, RhCallsAlreadyInitialized, RhCallsZeroAddress} from "../libraries/LibRhCalls.sol";
import {RhCallsFacet} from "../RhCallsFacet.sol";
import {RhCallsHopFacet} from "../RhCallsHopFacet.sol";
import {RhCallsReactFacet} from "../RhCallsReactFacet.sol";

/// @title RhCallsInit
/// @notice Run once, with delegatecall, in the cut that adds rhCalls. Sets
///         the chain's WETH (a callable pair holds WETH on one side), names
///         the first v2 factory whose pairs count (0 = none yet; the owner
///         names more with `rhCallsSetFactory`), sets the site's dollar floors
///         restated in WETH (the pool floors, and what a Sender's holding must
///         be worth to be funded and to sit in the crew), and marks the four
///         account actions relayable. Calls and Sent Its take listed tokens
///         only (LibRhTokens, curated in rhCommunity).
///         The point kinds the calls pay (send_call, hop_on, call_x,
///         call_hold, hop_hold, comment, react_give, react_get) are rhPoints'.
contract RhCallsInit {
    address private immutable SELF = address(this);

    function initRhCalls(address weth, address v2Factory) external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibRhCalls.Storage storage st = LibRhCalls.s();
        if (st.initialized) revert RhCallsAlreadyInitialized();
        if (weth == address(0)) revert RhCallsZeroAddress();
        st.initialized = true;
        st.weth = weth;
        LibRhCalls.setFloors(
            LibRhCalls.DEFAULT_MIN_LIQUIDITY, LibRhCalls.DEFAULT_RUG_LIQUIDITY, LibRhCalls.DEFAULT_DEPTH_PER_X
        );
        LibRhCalls.setHoldFloors(LibRhCalls.DEFAULT_FUND_MIN, LibRhCalls.DEFAULT_CREW_MIN);
        if (v2Factory != address(0)) LibRhCalls.setFactory(v2Factory, true);
        LibRhAccounts.setRelayable(RhCallsFacet.rhCall.selector, true);
        LibRhAccounts.setRelayable(RhCallsHopFacet.rhHop.selector, true);
        LibRhAccounts.setRelayable(RhCallsReactFacet.rhHopReact.selector, true);
        LibRhAccounts.setRelayable(RhCallsReactFacet.rhHopComment.selector, true);
    }
}
