// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {IDiamondLoupe} from "../interfaces/IDiamondLoupe.sol";
import {LibDiamond} from "../libraries/LibDiamond.sol";

// Test-only contracts used to exercise `diamondCut`. They are NOT part of the
// Send deployment. They double as a template for writing your own facets:
// keep state in a namespaced storage slot, never in contract-level variables.

/// @dev Namespaced storage shared by the example facets, so it never collides
///      with LibDiamond's slot or with other facets. The template for every
///      facet's storage: ONE library per namespace, in one file, imported by
///      every facet that touches it (never a copy of the struct in a facet
///      file), the slot derived with ERC-7201, and fields only ever appended.
///      test/storage-namespaces.ts enforces the first two rules and the slot.
library LibExample {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.example")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0xd0e3eb026af1bf9915fa873819662a22c04ff92b3ce4d72b6dd8194753918c00;

    /// @custom:storage-location erc7201:send.example
    struct Storage {
        uint256 value;
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }
}

contract ExampleFacetA {
    event ValueSet(uint256 value);

    function setValue(uint256 _value) external {
        LibExample.s().value = _value;
        emit ValueSet(_value);
    }

    function getValue() external view returns (uint256) {
        return LibExample.s().value;
    }

    function version() external pure returns (uint256) {
        return 1;
    }

    /// @dev Under delegatecall this is the diamond's address, not the facet's.
    function whoAmI() external view returns (address) {
        return address(this);
    }

    /// @dev Under delegatecall this is the original caller of the diamond.
    function whoSent() external view returns (address) {
        return msg.sender;
    }

    /// @dev Under delegatecall `msg.value` is the value sent to the diamond.
    function pay() external payable returns (uint256) {
        return msg.value;
    }

    function revertWith(string calldata reason) external pure {
        revert(reason);
    }

    function func1() external pure returns (uint256) {
        return 1;
    }

    function func2() external pure returns (uint256) {
        return 2;
    }
}

contract ExampleFacetB {
    function version() external pure returns (uint256) {
        return 2;
    }

    function getValue() external view returns (uint256) {
        return LibExample.s().value;
    }

    function funcB1() external pure returns (uint256) {
        return 11;
    }

    function funcB2() external pure returns (uint256) {
        return 22;
    }
}

/// @dev Initialiser run with delegatecall from the diamond during a cut.
contract ExampleInit {
    function init(uint256 _value) external {
        LibExample.s().value = _value;
    }

    /// @dev Registers a custom ERC-165 id, the way a real initialiser would for its facets.
    function registerInterface(bytes4 _interfaceId) external {
        LibDiamond.diamondStorage().supportedInterfaces[_interfaceId] = true;
    }
}

/// @dev A facet that only inherits its functions (for the selector helper test).
contract InheritingFacet is ExampleFacetB {}

/// @dev Initialisers that fail in each of the three ways a delegatecall can.
contract RevertingInit {
    error InitFailed(uint256 code);

    function fail() external pure {
        revert("init failed");
    }

    function failWithCustomError() external pure {
        revert InitFailed(7);
    }

    function failSilently() external pure {
        assembly {
            revert(0, 0)
        }
    }
}

/// @dev Initialiser that accepts value, for funded deployments.
contract PayableInit {
    function init(uint256 _value) external payable {
        LibExample.s().value = _value;
    }
}

/// @dev Initialiser that inspects the diamond while it runs. It calls the diamond
///      externally, so it cannot run from the constructor (no code there yet). Delegatecalled
///      from the diamond, so `address(this)` is the diamond and the loupe call
///      below is an external self-call through the fallback.
contract ObservingInit {
    event Observed(bytes4 selector, address facet);

    function observe(bytes4 _selector) external payable {
        address facet = IDiamondLoupe(address(this)).facetAddress(_selector);
        LibExample.s().value = uint256(uint160(facet));
        emit Observed(_selector, facet);
    }
}
