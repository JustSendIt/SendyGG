// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibDiamond} from "../libraries/LibDiamond.sol";
import {IDiamondLoupe} from "../interfaces/IDiamondLoupe.sol";
import {IDiamondCut} from "../interfaces/IDiamondCut.sol";
import {IERC165} from "../interfaces/IERC165.sol";
import {IERC173} from "../interfaces/IERC173.sol";

/// @title DiamondLoupeFacet
/// @notice ERC-2535 loupe (introspection) functions plus ERC-165.
/// @dev    The loupe functions are required by the standard. They are expected
///         to be called by tools, so they favour clarity over gas.
contract DiamondLoupeFacet is IDiamondLoupe, IERC165 {
    /// @inheritdoc IDiamondLoupe
    function facets() external view override returns (Facet[] memory facets_) {
        LibDiamond.DiamondStorage storage ds = LibDiamond.diamondStorage();
        uint256 numFacets = ds.facetAddresses.length;
        facets_ = new Facet[](numFacets);
        for (uint256 i; i < numFacets; i++) {
            address facetAddress_ = ds.facetAddresses[i];
            facets_[i].facetAddress = facetAddress_;
            facets_[i].functionSelectors = ds.facetFunctionSelectors[facetAddress_].functionSelectors;
        }
    }

    /// @inheritdoc IDiamondLoupe
    function facetFunctionSelectors(address _facet)
        external
        view
        override
        returns (bytes4[] memory facetFunctionSelectors_)
    {
        LibDiamond.DiamondStorage storage ds = LibDiamond.diamondStorage();
        facetFunctionSelectors_ = ds.facetFunctionSelectors[_facet].functionSelectors;
    }

    /// @inheritdoc IDiamondLoupe
    function facetAddresses() external view override returns (address[] memory facetAddresses_) {
        LibDiamond.DiamondStorage storage ds = LibDiamond.diamondStorage();
        facetAddresses_ = ds.facetAddresses;
    }

    /// @inheritdoc IDiamondLoupe
    function facetAddress(bytes4 _functionSelector) external view override returns (address facetAddress_) {
        LibDiamond.DiamondStorage storage ds = LibDiamond.diamondStorage();
        facetAddress_ = ds.selectorToFacetAndPosition[_functionSelector].facetAddress;
    }

    /// @inheritdoc IERC165
    /// @dev ERC-165 itself is implemented by this very function, so its id is
    ///      always supported. The ERC-2535 and ERC-173 ids are derived from the
    ///      selectors registered right now, so they follow every cut (a diamond
    ///      whose diamondCut was removed stops advertising IDiamondCut). Any
    ///      other id is a flag an initialiser sets in
    ///      `LibDiamond.diamondStorage().supportedInterfaces`.
    function supportsInterface(bytes4 _interfaceId) external view override returns (bool) {
        if (_interfaceId == type(IERC165).interfaceId) {
            return true;
        }
        LibDiamond.DiamondStorage storage ds = LibDiamond.diamondStorage();
        if (_interfaceId == type(IDiamondCut).interfaceId) {
            return _has(ds, IDiamondCut.diamondCut.selector);
        }
        if (_interfaceId == type(IDiamondLoupe).interfaceId) {
            return _has(ds, IDiamondLoupe.facets.selector) && _has(ds, IDiamondLoupe.facetFunctionSelectors.selector)
                && _has(ds, IDiamondLoupe.facetAddresses.selector) && _has(ds, IDiamondLoupe.facetAddress.selector);
        }
        if (_interfaceId == type(IERC173).interfaceId) {
            return _has(ds, IERC173.owner.selector) && _has(ds, IERC173.transferOwnership.selector);
        }
        return ds.supportedInterfaces[_interfaceId];
    }

    function _has(LibDiamond.DiamondStorage storage ds, bytes4 _selector) private view returns (bool) {
        return ds.selectorToFacetAndPosition[_selector].facetAddress != address(0);
    }
}
