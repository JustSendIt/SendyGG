// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {
    LibFrLockVault, LockVaultLockView, LockVaultItemSummary, LockVaultConfigView
} from "./libraries/LibFrLockVault.sol";

/**
 * @title LockVaultViewFacet
 * @notice Read side of the lock vault, for anyone checking a launch: one
 *         lock, an account's active locks, every lock ever made of an item
 *         (a page at a time, since anyone can add a lock to any item's
 *         list), what a page of them adds up to, how much of an item is
 *         locked now, which items can be locked, and the module's limits.
 */
contract LockVaultViewFacet {
    /// @notice Lock ids issued so far (ids run from 1).
    function lockVaultCount() external view returns (uint256) {
        return LibFrLockVault.s().count;
    }

    function lockVaultGet(uint256 id) external view returns (LockVaultLockView memory) {
        return LibFrLockVault.lockView(id);
    }

    /// @notice The active (not withdrawn) locks `owner` holds now.
    function lockVaultLocksOf(address owner) external view returns (uint256[] memory) {
        return LibFrLockVault.s().byOwner[owner];
    }

    /// @notice `lockVaultLocksOf` with every lock's details.
    function lockVaultLockDetailsOf(address owner) external view returns (LockVaultLockView[] memory out) {
        uint256[] storage ids = LibFrLockVault.s().byOwner[owner];
        out = new LockVaultLockView[](ids.length);
        for (uint256 i = 0; i < ids.length; ++i) {
            out[i] = LibFrLockVault.lockView(ids[i]);
        }
    }

    /// @notice Up to `limit` ids of the locks ever made of `item`, from
    ///         `offset` on (withdrawn ones included), and how many there are.
    function lockVaultLocksOfItem(uint256 item, uint256 offset, uint256 limit)
        external
        view
        returns (uint256[] memory page, uint256 total)
    {
        uint256[] storage ids = LibFrLockVault.s().byItem[item];
        total = ids.length;
        if (offset >= total) return (new uint256[](0), total);
        uint256 end = limit > total - offset ? total : offset + limit;
        page = new uint256[](end - offset);
        for (uint256 i = offset; i < end; ++i) {
            page[i - offset] = ids[i];
        }
    }

    /// @notice What the active locks among `limit` of `item`'s locks from
    ///         `offset` add up to. A reader that stops before `next` is 0
    ///         holds a partial answer.
    function lockVaultItemSummary(uint256 item, uint256 offset, uint256 limit)
        external
        view
        returns (LockVaultItemSummary memory sum)
    {
        LibFrLockVault.Storage storage st = LibFrLockVault.s();
        uint256[] storage ids = st.byItem[item];
        uint256 total = ids.length;
        if (offset >= total || limit == 0) return sum;
        uint256 end = limit > total - offset ? total : offset + limit;
        for (uint256 i = offset; i < end; ++i) {
            LibFrLockVault.Lock storage l = st.locks[ids[i]];
            if (l.withdrawn) continue;
            sum.amountLocked += l.amount;
            sum.activeCount += 1;
            if (sum.earliestUnlock == 0 || l.unlockAt < sum.earliestUnlock) sum.earliestUnlock = l.unlockAt;
            if (l.unlockAt > sum.latestUnlock) sum.latestUnlock = l.unlockAt;
        }
        sum.next = end == total ? 0 : end;
    }

    /// @notice How much of `item` active locks hold now.
    function lockVaultTotalLocked(uint256 item) external view returns (uint256) {
        return LibFrLockVault.s().totalLocked[item];
    }

    /// @notice True for SEND, ETH and fungible ledger items (LP shares,
    ///         items, treasures); false for unique ids and unknown currencies.
    function lockVaultLockable(uint256 item) external pure returns (bool) {
        return LibFrLockVault.lockable(item);
    }

    function lockVaultConfig() external view returns (LockVaultConfigView memory c) {
        LibFrLockVault.Storage storage st = LibFrLockVault.s();
        c.minLockDuration = LibFrLockVault.MIN_LOCK_DURATION;
        c.maxLockDuration = st.maxLockDuration;
        c.maxLockDurationCap = LibFrLockVault.MAX_LOCK_DURATION_CAP;
        c.lockFee = st.lockFee;
        c.maxLockFee = LibFrLockVault.MAX_LOCK_FEE;
        c.escrow = LibFrLockVault.escrow();
    }
}
