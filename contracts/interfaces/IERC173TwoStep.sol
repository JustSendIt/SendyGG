// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {IERC173} from "./IERC173.sol";

/// @title Two-step ownership on top of ERC-173
/// @dev   The functions and event of OpenZeppelin's Ownable2Step, so wallets,
///        explorers and Safe apps that know that pattern work unchanged.
///        `owner()` still reports the current owner, and the ERC-165 id for
///        ERC-173 stays 0x7f5828d0, because that id only covers `owner` and
///        `transferOwnership`. What changes is that `transferOwnership` only
///        nominates: nothing moves until the nominee calls `acceptOwnership`.
interface IERC173TwoStep is IERC173 {
    /// @dev Emitted when the owner nominates `newOwner`, or cancels a nomination
    ///      (`newOwner == address(0)`). Ownership has not changed yet.
    event OwnershipTransferStarted(address indexed previousOwner, address indexed newOwner);

    /// @notice The account that may call `acceptOwnership`, or address(0) when
    ///         no transfer is pending.
    function pendingOwner() external view returns (address pendingOwner_);

    /// @notice Called by the pending owner to complete the transfer.
    function acceptOwnership() external;

    /// @notice Gives up ownership for good and cancels any pending nomination.
    ///         Afterwards nobody can cut the diamond again.
    function renounceOwnership() external;
}
