// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import "./libraries/LibWearables.sol";

/**
 * @title WearablesFacet
 * @notice ERC-1155 (EIP-1155, with its metadata URI extension) for every wearable: wardrobe copies and Season Hall
 *         items (contracts/sendlings/WEARABLES.md). `balanceOf(address,uint256)` is the ledger's own (ERC-6909 has the
 *         same selector and meaning), so this facet adds the rest: batch balances, approvals, safe transfers and `uri`.
 *
 *         Transfers move wearables only, from the caller's own balance or one that approved the caller here
 *         (`setApprovalForAll`, which never reaches the ledger's ERC-6909 operators). A contract receiver must answer
 *         the ERC-1155 receiver hook, after the balances moved and under the module's lock. A worn piece sits in the
 *         wardrobe's escrow, which nobody can approve, so it never moves this way.
 *
 *         Pause (key `sendlings.wearables`) stops transfers; a paused ledger stops them too. Approvals stay open.
 */
contract WearablesFacet is Guarded, IWearablesEvents {
    bytes32 private constant MODULE = LibWearables.MODULE;

    // --- ERC-1155 reads ---------------------------------------------------------------------------------------------

    function balanceOfBatch(address[] calldata accounts, uint256[] calldata ids) external view returns (uint256[] memory out) {
        if (accounts.length != ids.length) revert WearablesLengthMismatch(accounts.length, ids.length);
        out = new uint256[](ids.length);
        for (uint256 i; i < ids.length; ++i) out[i] = LibLedger.balanceOf(accounts[i], ids[i]);
    }

    function isApprovedForAll(address account, address operator) external view returns (bool) {
        return LibWearables.s().approved[account][operator];
    }

    /// @notice The metadata URI of wearable `id` (EIP-1155: `{id}` stands for the id in 64 lowercase hex digits).
    function uri(uint256 id) external view returns (string memory) {
        LibWearables.requireWearable(id);
        return LibWearables.s().uri;
    }

    // --- ERC-1155 writes --------------------------------------------------------------------------------------------

    function setApprovalForAll(address operator, bool approved) external {
        if (operator == msg.sender) revert WearablesSelfApproval();
        LibWearables.s().approved[msg.sender][operator] = approved;
        emit ApprovalForAll(msg.sender, operator, approved);
    }

    function safeTransferFrom(address from, address to, uint256 id, uint256 value, bytes calldata data)
        external
        nonReentrant(MODULE)
        whenNotPaused(MODULE)
    {
        _check(from, to);
        _move(from, to, id, value);
        emit TransferSingle(msg.sender, from, to, id, value);
        if (to.code.length != 0) {
            try IERC1155Receiver(to).onERC1155Received(msg.sender, from, id, value, data) returns (bytes4 r) {
                if (r != IERC1155Receiver.onERC1155Received.selector) revert WearablesRefused(to);
            } catch {
                revert WearablesRefused(to);
            }
        }
    }

    function safeBatchTransferFrom(address from, address to, uint256[] calldata ids, uint256[] calldata values, bytes calldata data)
        external
        nonReentrant(MODULE)
        whenNotPaused(MODULE)
    {
        if (ids.length != values.length || ids.length > LibWearables.MAX_BATCH) revert WearablesLengthMismatch(ids.length, values.length);
        _check(from, to);
        for (uint256 i; i < ids.length; ++i) _move(from, to, ids[i], values[i]);
        emit TransferBatch(msg.sender, from, to, ids, values);
        if (to.code.length != 0) {
            try IERC1155Receiver(to).onERC1155BatchReceived(msg.sender, from, ids, values, data) returns (bytes4 r) {
                if (r != IERC1155Receiver.onERC1155BatchReceived.selector) revert WearablesRefused(to);
            } catch {
                revert WearablesRefused(to);
            }
        }
    }

    function _check(address from, address to) private view {
        LibGuard.enforceNotPaused(LibLedger.MODULE);
        if (to == address(0)) revert WearablesZeroAddress();
        if (from != msg.sender && !LibWearables.s().approved[from][msg.sender]) revert WearablesNotApproved(from, msg.sender);
    }

    /// @dev One wearable moves in the ledger (its ERC-6909 Transfer is logged there too).
    function _move(address from, address to, uint256 id, uint256 value) private {
        LibWearables.requireWearable(id);
        LibLedger.move(from, to, id, value);
    }
}
