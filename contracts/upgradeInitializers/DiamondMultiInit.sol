// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibDiamond, NotDelegatecalled} from "../libraries/LibDiamond.sol";

/// @notice `multiInit` was given a different number of initialisers and calldatas.
error InitializerCountMismatch(uint256 _initializers, uint256 _calldatas);
/// @notice An initialiser in the list is address(0).
error ZeroInitializer(uint256 _index);

/// @title DiamondMultiInit
/// @notice Runs several initialisers in one `diamondCut`. Pass this contract as
///         `_init` and `abi.encodeCall(DiamondMultiInit.multiInit, (inits, calldatas))`
///         as `_calldata`. Each pair is delegatecalled in order with the same checks as
///         a single initialiser (the address must have code, revert data is bubbled
///         up), so the first failure reverts the whole cut.
/// @dev    Refuses direct calls like `DiamondInit`, so it can never be used as a
///         springboard for arbitrary delegatecalls from its own address. The
///         ERC-2535 reference achieves the same by making it a library.
///         `payable` so it can run from a funded constructor.
contract DiamondMultiInit {
    address private immutable SELF = address(this);

    function multiInit(address[] calldata _initializers, bytes[] calldata _calldatas) external payable {
        if (address(this) == SELF) {
            revert NotDelegatecalled();
        }
        if (_initializers.length != _calldatas.length) {
            revert InitializerCountMismatch(_initializers.length, _calldatas.length);
        }
        for (uint256 i; i < _initializers.length; i++) {
            // LibDiamond skips address(0) silently (ERC-2535 single-init rule); in a
            // list that can only be a mistake.
            if (_initializers[i] == address(0)) {
                revert ZeroInitializer(i);
            }
            LibDiamond.initializeDiamondCut(_initializers[i], _calldatas[i]);
        }
    }
}
