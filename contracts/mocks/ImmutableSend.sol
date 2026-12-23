// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Send, SendArgs} from "../Send.sol";
import {IDiamond} from "../interfaces/IDiamond.sol";
import {LibDiamond} from "../libraries/LibDiamond.sol";

/// @dev Test-only, and the template for a Send subclass with "immutable
///      functions": functions compiled into the diamond itself. The subclass
///      registers them from its own constructor with an `Add` cut whose facet
///      is `address(this)`, which LibDiamond accepts only while the diamond is
///      under construction. The loupe then reports them at the diamond's
///      address and they can never be replaced or removed. A second
///      `DiamondCut` event records them at deployment, as ERC-2535 requires.
contract ImmutableSend is Send {
    constructor(IDiamond.FacetCut[] memory _diamondCut, SendArgs memory _args) payable Send(_diamondCut, _args) {
        bytes4[] memory selectors = new bytes4[](1);
        selectors[0] = ImmutableSend.immutableVersion.selector;
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](1);
        cuts[0] = IDiamond.FacetCut(address(this), IDiamond.FacetCutAction.Add, selectors);
        LibDiamond.diamondCut(cuts, address(0), "");
    }

    function immutableVersion() external pure returns (uint256) {
        return 42;
    }
}
