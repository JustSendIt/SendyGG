// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../../libraries/LibDiamond.sol";
import "../libraries/LibRhPoints.sol";
import {LibRhSite} from "../RhPointsSiteFacet.sol";

/// @title RhPointsGameInit
/// @notice For a diamond whose Send Power was cut in before the game's path and
///         the site bridge existed (the testnet's): run once, with delegatecall,
///         in the cut that adds RhPointsGameFacet and RhPointsSiteFacet. It
///         registers what RhPointsInit registers for a new diamond: every game
///         kind with the game's day budget, and the kinds the site may post with
///         the site's day budget. A new world never needs it (lib/world.json runs
///         RhPointsInit, which does both).
contract RhPointsGameInit {
    address private immutable SELF = address(this);

    function initRhPointsGame() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibRhPoints.setUpGame();
        LibRhSite.setUp();
    }
}
