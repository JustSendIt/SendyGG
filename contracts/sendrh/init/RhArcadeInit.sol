// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../../libraries/LibDiamond.sol";
import {LibRhAccounts} from "../libraries/LibRhAccounts.sol";
import {LibRhArcade, IRhArcadeEvents, RhArcadeAlreadyInitialized} from "../libraries/LibRhArcade.sol";
import {RhArcadeFacet} from "../RhArcadeFacet.sol";

/// @title RhArcadeInit
/// @notice Run once, with delegatecall, in the cut that adds the arcade. Sets
///         the one-hour reveal window and marks the player's three taps as
///         relayable, so the game server can send them for the player with no
///         wallet pop-up: the launch, the cash-out (the whole point of a live
///         cash-out is that it lands the instant the button is pressed) and
///         the board toggle. Commit and reveal are the operator's own calls and
///         are never relayed. No seeds are committed here: the operator does
///         that once it is named.
contract RhArcadeInit {
    address private immutable SELF = address(this);

    function initRhArcade() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibRhArcade.Storage storage st = LibRhArcade.s();
        if (st.initialized) revert RhArcadeAlreadyInitialized();
        st.initialized = true;
        st.revealWindow = uint32(LibRhArcade.DEFAULT_REVEAL_WINDOW);
        emit IRhArcadeEvents.RhRocketRevealWindowSet(0, LibRhArcade.DEFAULT_REVEAL_WINDOW);
        LibRhAccounts.setRelayable(RhArcadeFacet.rhRocketLaunch.selector, true);
        LibRhAccounts.setRelayable(RhArcadeFacet.rhRocketCashOut.selector, true);
        LibRhAccounts.setRelayable(RhArcadeFacet.rhRocketBoard.selector, true);
    }
}
