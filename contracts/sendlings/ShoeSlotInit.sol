// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../libraries/LibDiamond.sol";
import {LibRhAccounts} from "../sendrh/libraries/LibRhAccounts.sol";
import {ShoeSlotFacet} from "./ShoeSlotFacet.sol";

/// @title ShoeSlotInit
/// @notice Run once, with delegatecall, in the cut that adds the shoe slot module: a week's shoes are claimed through
///         the game server's relay for a Send ID (no pop-up), as Season Hall's own items are, so the claim is marked
///         relayable as it goes in (it moves no SEND or ETH). Nothing else to set: no week names shoes until the owner
///         does (seasonSetShoes).
contract ShoeSlotInit {
    address private immutable SELF = address(this);

    function initShoeSlot() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibRhAccounts.setRelayable(ShoeSlotFacet.seasonClaimShoes.selector, true);
    }
}
