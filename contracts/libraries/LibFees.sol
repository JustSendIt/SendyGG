// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibGuard} from "./LibGuard.sol";
import {LibLedger} from "../ledger/LibLedger.sol";

/// @notice The fee sink cannot be the diamond's own address: nothing could ever move a fee from there.
error FeeSinkIsDiamond();

/// @notice Events of the world's fee collection.
interface IFeeEvents {
    /// @notice A fee was collected: `amount` of ledger token `token`, from `from` to the fee sink `to`, for `reason`
    ///         (a short tag naming the fee, such as "party.start").
    event FeeCollected(uint256 indexed token, bytes32 indexed reason, address indexed from, address to, uint256 amount);
}

/**
 * @title LibFees
 * @notice The one way a fee is taken (2026-12-08). A module that charges a fee calls `collect`: the fee moves on
 *         the ledger to the fee sink and `FeeCollected` says which token, how much and what for. The sink is one
 *         address for the whole world: the owner's (`AdminFacet.adminSetFeeSink`), or the treasury while none is
 *         named. New fees go through here, so where fees are kept can change in one place, not per module.
 * @dev    Its own ERC-7201 namespace. Fees taken before this library pay `LibGuard.treasury()` directly, which
 *         is the same account until a sink is named.
 */
library LibFees {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.fees")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0x20dbfff6d87116bbab13cf55641cffdbd1c11ca629d257d9408024a36f1acf00;

    /// @custom:storage-location erc7201:send.fees
    struct Storage {
        address sink; // where collected fees go (address(0): the treasury)
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    /// @notice Where collected fees go: the sink the owner named, or the treasury while none is.
    function sink() internal view returns (address to) {
        to = s().sink;
        if (to == address(0)) to = LibGuard.treasury();
    }

    /// @notice Names the sink (address(0): back to the treasury). Never the diamond itself.
    function setSink(address to) internal {
        if (to == address(this)) revert FeeSinkIsDiamond();
        s().sink = to;
    }

    /// @notice Takes a fee: `amount` of ledger token `token` from `from` to the sink, for `reason`. Nothing moves
    ///         and nothing is said for a fee of 0.
    /// @return to the sink it went to
    function collect(address from, uint256 token, uint256 amount, bytes32 reason) internal returns (address to) {
        to = sink();
        if (amount == 0) return to;
        LibLedger.move(from, to, token, amount);
        emit IFeeEvents.FeeCollected(token, reason, from, to, amount);
    }
}
