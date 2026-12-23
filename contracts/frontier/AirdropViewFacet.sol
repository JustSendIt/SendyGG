// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibFrAirdrop, AirdropView, AirdropConfigView} from "./libraries/LibFrAirdrop.sol";

/**
 * @title AirdropViewFacet
 * @notice Read side of the airdrop module: a drop, whether an account has
 *         claimed, whether a proof would pass, the leaf a list needs for an
 *         (account, amount) pair, a funder's drops, and the module's limits.
 */
contract AirdropViewFacet {
    /// @notice Drop ids issued so far (ids run from 1).
    function airdropCount() external view returns (uint256) {
        return LibFrAirdrop.s().count;
    }

    function airdropGet(uint256 id) external view returns (AirdropView memory) {
        return LibFrAirdrop.dropView(id);
    }

    function airdropHasClaimed(uint256 id, address account) external view returns (bool) {
        LibFrAirdrop.drop(id);
        return LibFrAirdrop.s().hasClaimed[id][account];
    }

    /// @notice True when `proof` puts (account, amount) under drop `id`'s
    ///         root. Says nothing about the deadline, a past claim or the funds.
    function airdropVerify(uint256 id, address account, uint256 amount, bytes32[] calldata proof)
        external
        view
        returns (bool)
    {
        return LibFrAirdrop.verify(proof, LibFrAirdrop.drop(id).root, LibFrAirdrop.leaf(account, amount));
    }

    /// @notice The leaf of (account, amount) in a list for this diamond:
    ///         keccak256(keccak256(abi.encode(diamond, account, amount))).
    function airdropLeaf(address account, uint256 amount) external view returns (bytes32) {
        return LibFrAirdrop.leaf(account, amount);
    }

    /// @notice Up to `limit` ids of the drops `funder` made, from `offset`
    ///         on, and how many it made in all.
    function airdropsByFunder(address funder, uint256 offset, uint256 limit)
        external
        view
        returns (uint256[] memory page, uint256 total)
    {
        uint256[] storage ids = LibFrAirdrop.s().byFunder[funder];
        total = ids.length;
        if (offset >= total) return (new uint256[](0), total);
        uint256 end = limit > total - offset ? total : offset + limit;
        page = new uint256[](end - offset);
        for (uint256 i = offset; i < end; ++i) {
            page[i - offset] = ids[i];
        }
    }

    /// @notice SEND every drop not yet reclaimed still holds for claimers.
    function airdropHeld() external view returns (uint256) {
        return LibFrAirdrop.s().held;
    }

    function airdropConfig() external view returns (AirdropConfigView memory c) {
        c.minClaimWindow = LibFrAirdrop.MIN_CLAIM_WINDOW;
        c.maxClaimWindow = LibFrAirdrop.s().maxClaimWindow;
        c.maxClaimWindowCap = LibFrAirdrop.MAX_CLAIM_WINDOW_CAP;
        c.minTotal = LibFrAirdrop.MIN_TOTAL;
        c.escrow = LibFrAirdrop.escrow();
    }
}
