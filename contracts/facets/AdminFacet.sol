// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibFees} from "../libraries/LibFees.sol";

/// @title AdminFacet
/// @notice Owner switches shared by every module: pause a module, set the
///         treasury that module fees and penalties are paid to, and name the
///         one account fees collected through LibFees go to.
/// @dev    A paused module refuses new deposits, trades and mints. Each
///         module decides which exits stay open while paused (withdrawals
///         always should).
contract AdminFacet is Guarded {
    event AdminModulePaused(bytes32 indexed module, bool paused);
    event AdminTreasurySet(address indexed previousTreasury, address indexed newTreasury);
    event AdminFeeSinkSet(address indexed previousSink, address indexed newSink);

    function adminSetPaused(bytes32 module, bool paused) external onlyOwner {
        LibGuard.setPaused(module, paused);
        emit AdminModulePaused(module, paused);
    }

    function adminIsPaused(bytes32 module) external view returns (bool) {
        return LibGuard.s().paused[module];
    }

    /// @notice address(0) resets the treasury to the diamond owner.
    function adminSetTreasury(address treasury) external onlyOwner {
        LibGuard.Storage storage st = LibGuard.s();
        emit AdminTreasurySet(LibGuard.treasury(), treasury);
        st.treasury = treasury;
    }

    function adminTreasury() external view returns (address) {
        return LibGuard.treasury();
    }

    /// @notice Names the one account every fee collected through LibFees is paid to. address(0) resets it to
    ///         the treasury (where it points until the owner names one). Never the diamond itself.
    function adminSetFeeSink(address sink) external onlyOwner {
        emit AdminFeeSinkSet(LibFees.sink(), sink);
        LibFees.setSink(sink);
    }

    /// @notice Where fees collected through LibFees go now.
    function adminFeeSink() external view returns (address) {
        return LibFees.sink();
    }
}
