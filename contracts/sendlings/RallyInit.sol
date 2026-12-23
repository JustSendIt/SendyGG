// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../libraries/LibDiamond.sol";
import "./libraries/LibRally.sol";

/// @title RallyInit
/// @notice Run once, with delegatecall, in the cut that adds the Rarity Rally. The Rally has no settings of its own
///         (its calendar is Season Hall's, its tables are fixed); this marks it installed and checks that Season
///         Hall's calendar answers, since the Rally reads it by self-call. Submitting is marked relayable by the
///         seed (lib/seeds/rally.ts). Never re-runnable.
contract RallyInit {
    address private immutable SELF = address(this);

    function initRally() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibRally.Storage storage st = LibRally.s();
        if (st.initialized) revert RallyAlreadyInitialized();
        st.initialized = true;
        LibRally.current(); // Season Hall must be cut in first: the Rally runs on its seasons
    }
}
