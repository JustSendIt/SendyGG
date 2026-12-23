// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibDiamond} from "./libraries/LibDiamond.sol";
import {IDiamond} from "./interfaces/IDiamond.sol";

/// @notice No facet is registered for the called function selector.
error FunctionNotFound(bytes4 _functionSelector);
/// @notice The constructor was given address(0) as owner. Deploy with an owner
///         and renounce it afterwards (`renounceOwnership()`, or a cut that
///         removes diamondCut) to make a diamond immutable.
error OwnerIsZeroAddress();

/// @notice Constructor arguments that are not facet cuts.
/// @param owner        Initial ERC-173 owner. Only the owner may call `diamondCut`.
/// @param init         Contract to delegatecall once the constructor cuts are
///                     applied, or address(0) to skip initialisation.
/// @param initCalldata Calldata for `init` (function selector plus arguments).
struct SendArgs {
    address owner;
    address init;
    bytes initCalldata;
}

/**
 * @title Send
 * @notice An ERC-2535 "Diamond": a multi-facet proxy. All external functions
 *         live in facets. This contract only holds storage and routes calls.
 *
 * - Every function change goes through `LibDiamond.diamondCut`, which emits the
 *   standard `DiamondCut` event, including for the cuts made here at deploy.
 * - Function selectors are resolved in the fallback and delegatecalled, so a
 *   facet executes with this contract's storage, `msg.sender` and `msg.value`.
 * - The contract defines no "immutable functions" (functions compiled directly
 *   into the diamond). Everything, including `diamondCut` itself, can be
 *   replaced or removed by the owner through a cut. A contract that inherits
 *   Send and adds external functions of its own must register them from its
 *   own constructor with an `Add` cut whose facet is `address(this)` (see
 *   contracts/mocks/ImmutableSend.sol); the loupe then reports them at the
 *   diamond's address and they can never be replaced or removed. Such a
 *   subclass must never declare a function whose selector is, or may later
 *   be, registered to a facet: the compiled-in function would shadow the facet
 *   while the loupe keeps reporting the facet.
 * - The constructor is `payable`. The initialiser it delegatecalls runs with
 *   that `msg.value`, so it must be `payable` too when the diamond is funded
 *   at creation (DiamondInit.init is). The diamond itself cannot be the
 *   constructor-time initialiser (it has no code yet); after deployment it can
 *   be, which runs `initCalldata` through the fallback into a facet.
 * - Calls with fewer than four bytes of calldata are dispatched on the
 *   zero-padded `msg.sig`, exactly as in the reference implementation; a plain
 *   transfer with empty calldata goes to `receive()`.
 *
 * @dev https://eips.ethereum.org/EIPS/eip-2535
 */
contract Send {
    /// @param _diamondCut Facets and selectors to register at deployment. The
    ///                    standard set is DiamondCutFacet, DiamondLoupeFacet
    ///                    and OwnershipFacet (see ignition/modules/Send.ts).
    /// @param _args       Owner and optional initialiser.
    constructor(IDiamond.FacetCut[] memory _diamondCut, SendArgs memory _args) payable {
        if (_args.owner == address(0)) {
            revert OwnerIsZeroAddress();
        }
        LibDiamond.setContractOwner(_args.owner);
        LibDiamond.diamondCut(_diamondCut, _args.init, _args.initCalldata);
    }

    /// @dev Find the facet for `msg.sig` and execute it with delegatecall,
    ///      returning or reverting with whatever the facet returned.
    fallback() external payable {
        LibDiamond.DiamondStorage storage ds = LibDiamond.diamondStorage();
        address facet = ds.selectorToFacetAndPosition[msg.sig].facetAddress;
        // address(this) marks an immutable function. Those are dispatched by the
        // diamond's own code and never reach the fallback, so a selector that maps
        // here without being compiled in must not delegatecall the diamond into
        // itself (that would recurse until out of gas).
        if (facet == address(0) || facet == address(this)) {
            revert FunctionNotFound(msg.sig);
        }
        assembly {
            // copy function selector and any arguments
            calldatacopy(0, 0, calldatasize())
            // execute function call using the facet
            let result := delegatecall(gas(), facet, 0, calldatasize(), 0, 0)
            // get any return value
            returndatacopy(0, 0, returndatasize())
            // return any return value or error back to the caller
            switch result
            case 0 { revert(0, returndatasize()) }
            default { return(0, returndatasize()) }
        }
    }

    /// @dev Accept plain ETH transfers. Add a facet to move funds out again.
    receive() external payable {}
}
