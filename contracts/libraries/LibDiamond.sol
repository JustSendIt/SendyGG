// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {IDiamond} from "../interfaces/IDiamond.sol";
import {IERC173} from "../interfaces/IERC173.sol";
import {IERC173TwoStep} from "../interfaces/IERC173TwoStep.sol";

// ---------------------------------------------------------------------------
// Errors. Declared at file level so the diamond, its facets and tests can all
// import them.
// ---------------------------------------------------------------------------

/// @notice `msg.sender` is not the contract owner.
error NotContractOwner(address _user, address _contractOwner);
/// @notice `msg.sender` is not the pending owner, so it cannot accept ownership.
error NotPendingOwner(address _user, address _pendingOwner);
/// @notice A FacetCut carried an empty selector list.
error NoSelectorsProvidedForFacetForCut(address _facetAddress);
/// @notice `Add` with `facetAddress == address(0)`.
error CannotAddSelectorsToZeroAddress(bytes4[] _selectors);
/// @notice The address has no code, so it can be neither a facet nor an init contract.
error NoBytecodeAtAddress(address _contractAddress, string _message);
/// @notice `Add` of a selector that already has a facet.
error CannotAddFunctionToDiamondThatAlreadyExists(bytes4 _selector);
/// @notice `Replace` with `facetAddress == address(0)`.
error CannotReplaceFunctionsFromFacetWithZeroAddress(bytes4[] _selectors);
/// @notice `Replace` of a function defined directly in the diamond (an immutable function).
error CannotReplaceImmutableFunction(bytes4 _selector);
/// @notice `Replace` of a selector with the facet it already points to.
error CannotReplaceFunctionWithTheSameFunctionFromTheSameFacet(bytes4 _selector);
/// @notice `Replace` of a selector that has no facet.
error CannotReplaceFunctionThatDoesNotExists(bytes4 _selector);
/// @notice `Remove` must carry `facetAddress == address(0)`.
error RemoveFacetAddressMustBeZeroAddress(address _facetAddress);
/// @notice `Remove` of a selector that has no facet.
error CannotRemoveFunctionThatDoesNotExist(bytes4 _selector);
/// @notice `Remove` of a function defined directly in the diamond (an immutable function).
error CannotRemoveImmutableFunction(bytes4 _selector);
/// @notice `Add`/`Replace` naming the diamond itself as the facet. Only an `Add` while
///         the diamond is being constructed is allowed (see `enforceFacetHasCode`).
error CannotRegisterDiamondAsFacet(bytes4[] _selectors);
/// @notice The `_init` delegatecall reverted without any return data.
error InitializationFunctionReverted(address _initializationContractAddress, bytes _calldata);
/// @notice An initialiser was called directly instead of through a diamond's delegatecall.
error NotDelegatecalled();

/**
 * @title LibDiamond
 * @notice Storage layout and upgrade logic shared by the Send diamond, its
 *         facets and its initializers. The per-facet selector arrays follow
 *         Nick Mudge's "diamond-3-hardhat" reference implementation; the
 *         custom errors follow "diamond-1-hardhat".
 * @dev    All diamond bookkeeping lives in one namespaced storage slot
 *         (`DIAMOND_STORAGE_POSITION`), so facets that keep their own state in
 *         their own namespaced slots never collide with it.
 *
 *         STORAGE LAYOUT IS AN UPGRADE CONTRACT. Facets deployed later read
 *         this struct from the live diamond, so fields may only ever be
 *         appended. test/Send.t.sol pins the slot positions.
 */
library LibDiamond {
    bytes32 internal constant DIAMOND_STORAGE_POSITION = keccak256("diamond.standard.diamond.storage");

    struct FacetAddressAndPosition {
        address facetAddress;
        uint96 functionSelectorPosition; // position in facetFunctionSelectors.functionSelectors array
    }

    struct FacetFunctionSelectors {
        bytes4[] functionSelectors;
        uint256 facetAddressPosition; // position of facetAddress in facetAddresses array
    }

    struct DiamondStorage {
        // slot +0: maps function selector to the facet address and
        // the position of the selector in the facetFunctionSelectors.selectors array
        mapping(bytes4 => FacetAddressAndPosition) selectorToFacetAndPosition;
        // slot +1: maps facet addresses to function selectors
        mapping(address => FacetFunctionSelectors) facetFunctionSelectors;
        // slot +2: facet addresses
        address[] facetAddresses;
        // slot +3: used to query if a contract implements an interface (ERC-165)
        mapping(bytes4 => bool) supportedInterfaces;
        // slot +4: owner of the contract
        address contractOwner;
        // slot +5: account nominated by `transferOwnership`; it becomes the
        // owner when it calls `acceptOwnership`. address(0) when none.
        address pendingOwner;
    }

    function diamondStorage() internal pure returns (DiamondStorage storage ds) {
        bytes32 position = DIAMOND_STORAGE_POSITION;
        assembly ("memory-safe") {
            ds.slot := position
        }
    }

    // ----------------------------------------------------------------------
    // Ownership (ERC-173, two-step)
    // ----------------------------------------------------------------------

    /// @dev Makes `_newOwner` the owner straight away and clears any pending
    ///      nomination. Used by the Send constructor, `acceptOwnership` and
    ///      `renounceOwnership`; facets should not call it with any other
    ///      address, or they bypass the acceptance step.
    function setContractOwner(address _newOwner) internal {
        DiamondStorage storage ds = diamondStorage();
        address previousOwner = ds.contractOwner;
        ds.contractOwner = _newOwner;
        delete ds.pendingOwner;
        emit IERC173.OwnershipTransferred(previousOwner, _newOwner);
    }

    /// @dev Nominates `_pendingOwner`, replacing any earlier nomination.
    ///      address(0) cancels the nomination. Ownership itself does not change.
    function setPendingOwner(address _pendingOwner) internal {
        DiamondStorage storage ds = diamondStorage();
        ds.pendingOwner = _pendingOwner;
        emit IERC173TwoStep.OwnershipTransferStarted(ds.contractOwner, _pendingOwner);
    }

    function pendingOwner() internal view returns (address pendingOwner_) {
        pendingOwner_ = diamondStorage().pendingOwner;
    }

    function contractOwner() internal view returns (address contractOwner_) {
        contractOwner_ = diamondStorage().contractOwner;
    }

    function enforceIsContractOwner() internal view {
        address owner_ = diamondStorage().contractOwner;
        if (msg.sender != owner_) {
            revert NotContractOwner(msg.sender, owner_);
        }
    }

    // ----------------------------------------------------------------------
    // diamondCut
    // ----------------------------------------------------------------------

    /// @notice Internal version of `IDiamondCut.diamondCut`. Used by the Send
    ///         constructor and by `DiamondCutFacet`.
    /// @dev    Applies every cut in order, then emits `DiamondCut`, then
    ///         delegatecalls `_init` with `_calldata` (skipped when `_init` is
    ///         address(0)). Any failure reverts the whole transaction.
    function diamondCut(IDiamond.FacetCut[] memory _diamondCut, address _init, bytes memory _calldata) internal {
        for (uint256 facetIndex; facetIndex < _diamondCut.length; facetIndex++) {
            IDiamond.FacetCutAction action = _diamondCut[facetIndex].action;
            if (action == IDiamond.FacetCutAction.Add) {
                addFunctions(_diamondCut[facetIndex].facetAddress, _diamondCut[facetIndex].functionSelectors);
            } else if (action == IDiamond.FacetCutAction.Replace) {
                replaceFunctions(_diamondCut[facetIndex].facetAddress, _diamondCut[facetIndex].functionSelectors);
            } else {
                // FacetCutAction.Remove. The enum has no other members: the ABI
                // decoder rejects any out-of-range value before this code runs.
                removeFunctions(_diamondCut[facetIndex].facetAddress, _diamondCut[facetIndex].functionSelectors);
            }
        }
        emit IDiamond.DiamondCut(_diamondCut, _init, _calldata);
        initializeDiamondCut(_init, _calldata);
    }

    function addFunctions(address _facetAddress, bytes4[] memory _functionSelectors) internal {
        if (_functionSelectors.length == 0) {
            revert NoSelectorsProvidedForFacetForCut(_facetAddress);
        }
        if (_facetAddress == address(0)) {
            revert CannotAddSelectorsToZeroAddress(_functionSelectors);
        }
        enforceFacetHasCode(_facetAddress, _functionSelectors, "LibDiamondCut: Add facet has no code");
        DiamondStorage storage ds = diamondStorage();
        uint96 selectorPosition = uint96(ds.facetFunctionSelectors[_facetAddress].functionSelectors.length);
        // add new facet address if it does not exist
        if (selectorPosition == 0) {
            addFacet(ds, _facetAddress);
        }
        for (uint256 selectorIndex; selectorIndex < _functionSelectors.length; selectorIndex++) {
            bytes4 selector = _functionSelectors[selectorIndex];
            address oldFacetAddress = ds.selectorToFacetAndPosition[selector].facetAddress;
            if (oldFacetAddress != address(0)) {
                revert CannotAddFunctionToDiamondThatAlreadyExists(selector);
            }
            addFunction(ds, selector, selectorPosition, _facetAddress);
            selectorPosition++;
        }
    }

    function replaceFunctions(address _facetAddress, bytes4[] memory _functionSelectors) internal {
        if (_functionSelectors.length == 0) {
            revert NoSelectorsProvidedForFacetForCut(_facetAddress);
        }
        if (_facetAddress == address(0)) {
            revert CannotReplaceFunctionsFromFacetWithZeroAddress(_functionSelectors);
        }
        // Immutable functions are only ever *added* at construction (ERC-2535:
        // "emitted in the DiamondCut event as new functions added"), never replaced in.
        if (_facetAddress == address(this)) {
            revert CannotRegisterDiamondAsFacet(_functionSelectors);
        }
        enforceFacetHasCode(_facetAddress, _functionSelectors, "LibDiamondCut: Replace facet has no code");
        DiamondStorage storage ds = diamondStorage();
        uint96 selectorPosition = uint96(ds.facetFunctionSelectors[_facetAddress].functionSelectors.length);
        // add new facet address if it does not exist
        if (selectorPosition == 0) {
            addFacet(ds, _facetAddress);
        }
        for (uint256 selectorIndex; selectorIndex < _functionSelectors.length; selectorIndex++) {
            bytes4 selector = _functionSelectors[selectorIndex];
            address oldFacetAddress = ds.selectorToFacetAndPosition[selector].facetAddress;
            // can't replace immutable functions -- functions defined directly in the diamond
            if (oldFacetAddress == address(this)) {
                revert CannotReplaceImmutableFunction(selector);
            }
            if (oldFacetAddress == _facetAddress) {
                revert CannotReplaceFunctionWithTheSameFunctionFromTheSameFacet(selector);
            }
            if (oldFacetAddress == address(0)) {
                revert CannotReplaceFunctionThatDoesNotExists(selector);
            }
            // replace old facet address
            removeFunction(ds, oldFacetAddress, selector);
            addFunction(ds, selector, selectorPosition, _facetAddress);
            selectorPosition++;
        }
    }

    function removeFunctions(address _facetAddress, bytes4[] memory _functionSelectors) internal {
        if (_functionSelectors.length == 0) {
            revert NoSelectorsProvidedForFacetForCut(_facetAddress);
        }
        // Remove cuts carry no facet: the selector's current facet is looked up.
        if (_facetAddress != address(0)) {
            revert RemoveFacetAddressMustBeZeroAddress(_facetAddress);
        }
        DiamondStorage storage ds = diamondStorage();
        for (uint256 selectorIndex; selectorIndex < _functionSelectors.length; selectorIndex++) {
            bytes4 selector = _functionSelectors[selectorIndex];
            address oldFacetAddress = ds.selectorToFacetAndPosition[selector].facetAddress;
            // removeFunction reverts when the selector is unset (ERC-2535 Remove rule)
            removeFunction(ds, oldFacetAddress, selector);
        }
    }

    function addFacet(DiamondStorage storage ds, address _facetAddress) internal {
        ds.facetFunctionSelectors[_facetAddress].facetAddressPosition = ds.facetAddresses.length;
        ds.facetAddresses.push(_facetAddress);
    }

    function addFunction(DiamondStorage storage ds, bytes4 _selector, uint96 _selectorPosition, address _facetAddress)
        internal
    {
        ds.selectorToFacetAndPosition[_selector].functionSelectorPosition = _selectorPosition;
        ds.facetFunctionSelectors[_facetAddress].functionSelectors.push(_selector);
        ds.selectorToFacetAndPosition[_selector].facetAddress = _facetAddress;
    }

    function removeFunction(DiamondStorage storage ds, address _facetAddress, bytes4 _selector) internal {
        if (_facetAddress == address(0)) {
            revert CannotRemoveFunctionThatDoesNotExist(_selector);
        }
        // an immutable function is a function defined directly in a diamond
        if (_facetAddress == address(this)) {
            revert CannotRemoveImmutableFunction(_selector);
        }
        // replace selector with last selector, then delete last selector
        uint256 selectorPosition = ds.selectorToFacetAndPosition[_selector].functionSelectorPosition;
        uint256 lastSelectorPosition = ds.facetFunctionSelectors[_facetAddress].functionSelectors.length - 1;
        // if not the same then replace _selector with lastSelector
        if (selectorPosition != lastSelectorPosition) {
            bytes4 lastSelector = ds.facetFunctionSelectors[_facetAddress].functionSelectors[lastSelectorPosition];
            ds.facetFunctionSelectors[_facetAddress].functionSelectors[selectorPosition] = lastSelector;
            ds.selectorToFacetAndPosition[lastSelector].functionSelectorPosition = uint96(selectorPosition);
        }
        // delete the last selector
        ds.facetFunctionSelectors[_facetAddress].functionSelectors.pop();
        delete ds.selectorToFacetAndPosition[_selector];

        // if no more selectors for facet address then delete the facet address
        if (lastSelectorPosition == 0) {
            // replace facet address with last facet address and delete last facet address
            uint256 lastFacetAddressPosition = ds.facetAddresses.length - 1;
            uint256 facetAddressPosition = ds.facetFunctionSelectors[_facetAddress].facetAddressPosition;
            if (facetAddressPosition != lastFacetAddressPosition) {
                address lastFacetAddress = ds.facetAddresses[lastFacetAddressPosition];
                ds.facetAddresses[facetAddressPosition] = lastFacetAddress;
                ds.facetFunctionSelectors[lastFacetAddress].facetAddressPosition = facetAddressPosition;
            }
            ds.facetAddresses.pop();
            delete ds.facetFunctionSelectors[_facetAddress].facetAddressPosition;
        }
    }

    function initializeDiamondCut(address _init, bytes memory _calldata) internal {
        if (_init == address(0)) {
            // Per ERC-2535, when _init is address(0) the _calldata is not executed.
            return;
        }
        enforceHasContractCode(_init, "LibDiamondCut: _init address has no code");
        (bool success, bytes memory error) = _init.delegatecall(_calldata);
        if (!success) {
            if (error.length > 0) {
                // bubble up the init contract's revert data (reason string, custom error, panic)
                assembly ("memory-safe") {
                    let returndata_size := mload(error)
                    revert(add(32, error), returndata_size)
                }
            } else {
                revert InitializationFunctionReverted(_init, _calldata);
            }
        }
    }

    /// @dev A facet must have code. The diamond's own address is accepted only
    ///      while the diamond is being constructed (it has no code yet) and only
    ///      for `Add`: that is how functions compiled into the diamond itself
    ///      ("immutable functions") are registered so the loupe reports them at
    ///      the diamond's address, as ERC-2535 requires. After deployment the
    ///      diamond can never become its own facet. Registration cannot check
    ///      that the diamond really implements the selector; Send's fallback
    ///      refuses to delegatecall into the diamond itself, so a selector
    ///      registered here by mistake reverts FunctionNotFound instead of
    ///      recursing, but it can never be replaced or removed.
    function enforceFacetHasCode(address _facetAddress, bytes4[] memory _selectors, string memory _errorMessage)
        internal
        view
    {
        if (_facetAddress == address(this)) {
            if (address(this).code.length != 0) {
                revert CannotRegisterDiamondAsFacet(_selectors);
            }
            return;
        }
        enforceHasContractCode(_facetAddress, _errorMessage);
    }

    function enforceHasContractCode(address _contract, string memory _errorMessage) internal view {
        if (_contract.code.length == 0) {
            revert NoBytecodeAtAddress(_contract, _errorMessage);
        }
    }
}
