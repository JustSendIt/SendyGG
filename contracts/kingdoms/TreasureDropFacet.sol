// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibKdTreasure, KdNoSuchTreasure} from "./libraries/LibKdTreasure.sol";
import {
    LibKdTreasureDrop,
    IKdTreasureDropEvents,
    TreasureDropClosed,
    TreasureDropAlreadyClaimed,
    TreasureDropNotEligible,
    TreasureDropZeroAmount,
    TreasureDropNotAList
} from "./libraries/LibKdTreasureDrop.sol";

/**
 * @title TreasureDropFacet
 * @notice Treasure airdrops: the owner creates a drop of one treasure for a
 *         Merkle tree or an allow-list of accounts, and each of them claims
 *         it once.
 * @dev    Ported from Omni-Kingdoms TreasureDropFacet.sol. Fixed:
 *         - `createTreasureDrop` was open to anyone (TreasureDropFacet.sol:199-201):
 *           anyone could publish a root of their own addresses and claim;
 *           owner-only now.
 *         - The claim functions were hard-wired to two treasures
 *           (`claimTreasureDropKyberShard`, `claimTreasureDropGravityOrb`,
 *           TreasureDropFacet.sol:143-171) and never checked which one the
 *           drop was for, so a proof for any drop could claim the rank-2
 *           Gravity Orb; a drop now names its treasure and amount.
 *         The claim no longer needs a hero: treasures belong to the account
 *         (see LibKdTreasure). Pause blocks claiming, since a claim mints;
 *         an unclaimed drop stays claimable once the module is unpaused.
 */
contract TreasureDropFacet is Guarded, IKdTreasureDropEvents {
    // ------------------------------------------------------------------
    // owner
    // ------------------------------------------------------------------

    /// @notice A drop of `amount` of treasure `schemaId` for every account
    ///         in the Merkle tree with root `root`
    ///         (leaf = keccak256(abi.encodePacked(account)), sorted pairs).
    /// @dev Ported from TreasureDropFacet.sol:137-141 (`_createTreasureDrop`).
    function treasureDropCreateMerkle(uint256 schemaId, uint256 amount, bytes32 root, string calldata name)
        external
        onlyOwner
        returns (uint256 dropId)
    {
        dropId = _create(LibKdTreasureDrop.MODE_MERKLE, schemaId, amount, root, name);
    }

    /// @notice A drop of `amount` of treasure `schemaId` for the accounts listed.
    function treasureDropCreateList(uint256 schemaId, uint256 amount, string calldata name, address[] calldata accounts)
        external
        onlyOwner
        returns (uint256 dropId)
    {
        dropId = _create(LibKdTreasureDrop.MODE_LIST, schemaId, amount, bytes32(0), name);
        _list(dropId, accounts);
    }

    /// @notice Adds accounts to a list drop (listing one twice is a no-op).
    function treasureDropAddToList(uint256 dropId, address[] calldata accounts) external onlyOwner {
        if (LibKdTreasureDrop.drop(dropId).mode != LibKdTreasureDrop.MODE_LIST) revert TreasureDropNotAList(dropId);
        _list(dropId, accounts);
    }

    /// @notice Opens or closes a drop.
    function treasureDropSetActive(uint256 dropId, bool active) external onlyOwner {
        LibKdTreasureDrop.drop(dropId).active = active;
        emit TreasureDropActiveSet(dropId, active);
    }

    // ------------------------------------------------------------------
    // players
    // ------------------------------------------------------------------

    /// @notice Claims the drop for the caller. `proof` is the Merkle proof of
    ///         the caller's leaf (pass an empty array for a list drop).
    /// @dev Ported from TreasureDropFacet.sol:143-156: claim once per
    ///      address, proof checked against the drop's root.
    function treasureDropClaim(uint256 dropId, bytes32[] calldata proof)
        external
        whenNotPaused(LibKdTreasureDrop.MODULE)
    {
        LibKdTreasureDrop.Drop storage d = LibKdTreasureDrop.drop(dropId);
        if (!d.active) revert TreasureDropClosed(dropId);
        LibKdTreasureDrop.Storage storage st = LibKdTreasureDrop.s();
        if (st.claimed[dropId][msg.sender]) revert TreasureDropAlreadyClaimed(dropId, msg.sender);
        if (!LibKdTreasureDrop.eligible(dropId, msg.sender, proof)) revert TreasureDropNotEligible(dropId, msg.sender);
        st.claimed[dropId][msg.sender] = true;
        d.claims++;
        LibKdTreasure.mint(msg.sender, d.schemaId, d.amount);
        emit TreasureDropClaimed(dropId, msg.sender, d.schemaId, d.amount);
        LibSendPower.earn(msg.sender, LibSendPower.TREASURE_DROP_CLAIM, LibSendPower.ref1(dropId));
    }

    // ------------------------------------------------------------------
    // views
    // ------------------------------------------------------------------

    function treasureDropCount() external view returns (uint256) {
        return LibKdTreasureDrop.s().dropCount;
    }

    /// @notice Drop number `index` (0-based: index 0 is drop id 1).
    function treasureDropAt(uint256 index) external view returns (LibKdTreasureDrop.Drop memory) {
        return LibKdTreasureDrop.drop(index + 1);
    }

    function treasureDropGet(uint256 dropId) external view returns (LibKdTreasureDrop.Drop memory) {
        return LibKdTreasureDrop.drop(dropId);
    }

    function treasureDropAll() external view returns (LibKdTreasureDrop.Drop[] memory list) {
        LibKdTreasureDrop.Storage storage st = LibKdTreasureDrop.s();
        list = new LibKdTreasureDrop.Drop[](st.dropCount);
        for (uint256 i = 0; i < list.length; i++) {
            list[i] = st.drops[i + 1];
        }
    }

    /// @dev Ported from TreasureDropFacet.sol:179-182 (`claimedStatus`).
    function treasureDropHasClaimed(uint256 dropId, address account) external view returns (bool) {
        LibKdTreasureDrop.drop(dropId);
        return LibKdTreasureDrop.s().claimed[dropId][account];
    }

    function treasureDropIsListed(uint256 dropId, address account) external view returns (bool) {
        LibKdTreasureDrop.drop(dropId);
        return LibKdTreasureDrop.s().listed[dropId][account];
    }

    /// @notice The Merkle leaf of `account`.
    function treasureDropLeaf(address account) external pure returns (bytes32) {
        return LibKdTreasureDrop.leaf(account);
    }

    /// @notice Whether `account` could claim now with `proof`.
    /// @dev Ported from TreasureDropFacet.sol:173-177 (`_verifyTreasureDropWhitelist`).
    function treasureDropCanClaim(uint256 dropId, address account, bytes32[] calldata proof)
        external
        view
        returns (bool)
    {
        LibKdTreasureDrop.Drop storage d = LibKdTreasureDrop.drop(dropId);
        return d.active && !LibKdTreasureDrop.s().claimed[dropId][account]
            && LibKdTreasureDrop.eligible(dropId, account, proof);
    }

    /// @notice For every drop (entry i is drop id i + 1): whether `account`
    ///         has claimed it and whether it is on its list.
    function treasureDropStatusOf(address account)
        external
        view
        returns (bool[] memory claimed, bool[] memory listed)
    {
        LibKdTreasureDrop.Storage storage st = LibKdTreasureDrop.s();
        claimed = new bool[](st.dropCount);
        listed = new bool[](st.dropCount);
        for (uint256 i = 0; i < claimed.length; i++) {
            claimed[i] = st.claimed[i + 1][account];
            listed[i] = st.listed[i + 1][account];
        }
    }

    // ------------------------------------------------------------------
    // internals
    // ------------------------------------------------------------------

    function _create(uint256 mode, uint256 schemaId, uint256 amount, bytes32 root, string calldata name)
        private
        returns (uint256 dropId)
    {
        if (!LibKdTreasure.s().schemas[schemaId].exists) revert KdNoSuchTreasure(schemaId);
        if (amount == 0) revert TreasureDropZeroAmount();
        LibKdTreasureDrop.Storage storage st = LibKdTreasureDrop.s();
        dropId = ++st.dropCount;
        st.drops[dropId] = LibKdTreasureDrop.Drop(dropId, mode, schemaId, amount, root, true, 0, 0, name);
        emit TreasureDropCreated(dropId, mode, schemaId, amount, name);
    }

    function _list(uint256 dropId, address[] calldata accounts) private {
        LibKdTreasureDrop.Storage storage st = LibKdTreasureDrop.s();
        LibKdTreasureDrop.Drop storage d = st.drops[dropId];
        for (uint256 i = 0; i < accounts.length; i++) {
            if (!st.listed[dropId][accounts[i]]) {
                st.listed[dropId][accounts[i]] = true;
                d.listed++;
                emit TreasureDropListed(dropId, accounts[i]);
            }
        }
    }
}
