// SPDX-License-Identifier: GPL-3.0-or-later
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibSendAmm, ITgAmmEvents, AmmNothingToSkim} from "./libraries/LibSendAmm.sol";

/**
 * @title AmmAdminFacet
 * @notice The AMM's circuit breakers (owner) and its two permissionless
 *         maintenance calls: materialising the protocol fee and returning
 *         tokens donated to the AMM escrow.
 * @dev    the original `Factory`'s governance (feeToSetter, guardian, 24-48 h
 *         timelocks, 3 emergency disables a day; the original `Factory`)
 *         is dropped: the diamond owner flips the breakers directly, and the
 *         protocol fee always goes to `LibGuard.treasury()`. As in the source,
 *         a disabled pool or a blocked token stops swaps, deposits and
 *         harvests but never withdrawals.
 */
contract AmmAdminFacet is ITgAmmEvents, Guarded {
    bytes32 private constant MODULE = LibSendAmm.MODULE;

    /// @notice Disables or re-enables one pool.
    /// @dev Ported from the original `Factory`,757-818 (disabledPairs).
    function ammSetPoolDisabled(uint256 poolId, bool disabled) external onlyOwner {
        LibSendAmm.requirePool(poolId).disabled = disabled;
        emit AmmPoolDisabledSet(poolId, disabled);
    }

    /// @notice Blocks or unblocks a token in every pool that holds it, and for new pools.
    /// @dev Ported from the original `Factory` (blockedTokens).
    function ammSetTokenBlocked(uint256 token, bool blocked) external onlyOwner {
        LibSendAmm.s().blocked[token] = blocked;
        emit AmmTokenBlockedSet(token, blocked);
    }

    /// @notice Mints the protocol fee accrued in `poolId` to the treasury now,
    ///         without waiting for a deposit or withdrawal. Anyone may, at most
    ///         every five minutes per pool.
    /// @dev Ported from the original `Pair`, without the feeToSetter-only bootstrap.
    function ammHarvest(uint256 poolId) external nonReentrant(MODULE) returns (uint256 lpMinted) {
        return LibSendAmm.harvest(poolId, msg.sender);
    }

    /// @notice Sends `to` whatever the AMM escrow holds of `token` beyond the
    ///         pools' reserves (a donation by plain ledger transfer). Anyone may.
    /// @dev Ported from the original `Pair`, per token instead of per pair:
    ///      in a singleton no donation belongs to one pool. `sync` is dropped
    ///      for the same reason.
    function ammSkim(uint256 token, address to) external nonReentrant(MODULE) returns (uint256 amount) {
        LibSendAmm.checkRecipient(to);
        address esc = LibSendAmm.escrow();
        uint256 held = LibLedger.balanceOf(esc, token);
        uint256 reserved = LibSendAmm.s().reserveTotal[token];
        if (held <= reserved) revert AmmNothingToSkim(token);
        amount = held - reserved;
        LibLedger.move(esc, to, token, amount);
        emit AmmSkimmed(token, to, amount);
    }
}
