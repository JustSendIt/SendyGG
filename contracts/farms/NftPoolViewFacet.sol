// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibGuard} from "../libraries/LibGuard.sol";
import {LibSendNftCollection} from "./libraries/LibSendNftCollection.sol";
import {
    LibSendNftPool,
    NftPoolType,
    NftPoolQuote,
    NftPoolView,
    NftPoolPendingView,
    NftPoolConfigView,
    NftPoolNoSuchPool
} from "./libraries/LibSendNftPool.sol";

/**
 * @title NftPoolViewFacet
 * @notice Everything the game UI needs to draw the NFT pools without an
 *         indexer: pools by id, by owner and by collection, held ids, quotes,
 *         the best pool to buy from or sell to, queued changes and config.
 * @dev    Ported from the original `NFTPool` (quotes, held ids, pool
 *         info, max sellable) and the original `NFTPoolFactory`'s finders
 *         (getBestBuyPool / getBestSellPool and their paginated forms).
 */
contract NftPoolViewFacet {
    /// @notice What opening a pool costs on top of its deposit (ledger ETH, to the treasury).
    function nftPoolOpeningFee() external pure returns (uint256) {
        return LibSendNftPool.OPENING_FEE;
    }

    /// @notice Number of pools ever created; ids run from 1 to this.
    function nftPoolCount() external view returns (uint256) {
        return LibSendNftPool.s().poolCount;
    }

    function nftPoolGet(uint256 poolId) external view returns (NftPoolView memory) {
        return LibSendNftPool.poolView(poolId);
    }

    /// @notice The pool at index `i` (0-based), i.e. pool id `i + 1`.
    function nftPoolAt(uint256 i) external view returns (NftPoolView memory) {
        if (i >= LibSendNftPool.s().poolCount) revert NftPoolNoSuchPool(i + 1);
        return LibSendNftPool.poolView(i + 1);
    }

    /// @notice Pools `owner` currently owns.
    function nftPoolsOf(address owner) external view returns (uint256[] memory) {
        return LibSendNftPool.s().poolsOf[owner];
    }

    /// @notice Every pool ever created for `collection`, oldest first.
    function nftPoolsOfCollection(uint256 collection) external view returns (uint256[] memory) {
        return LibSendNftPool.s().poolsOfCollection[collection];
    }

    function nftPoolHeldIds(uint256 poolId) external view returns (uint256[] memory) {
        return LibSendNftPool.pool(poolId).heldIds;
    }

    /// @notice The pool holding `id`, or 0.
    function nftPoolOfToken(uint256 id) external view returns (uint256) {
        return LibSendNftPool.s().poolOfToken[id];
    }

    /// @notice What buying `numItems` would cost now; `status` 0 means the
    ///         buy would go through (1 spot cap, 4 not enough NFTs held).
    function nftPoolBuyQuote(uint256 poolId, uint256 numItems) external view returns (NftPoolQuote memory) {
        return LibSendNftPool.quoteBuy(LibSendNftPool.pool(poolId), numItems);
    }

    /// @notice What selling `numItems` would pay now; `status` 0 means the
    ///         sell would go through (2 curve underflow, 3 pool lacks ETH).
    function nftPoolSellQuote(uint256 poolId, uint256 numItems) external view returns (NftPoolQuote memory) {
        return LibSendNftPool.quoteSell(LibSendNftPool.pool(poolId), numItems);
    }

    /// @notice The cheapest pool of `collection` to buy `numItems` from,
    ///         scanning `count` pools from index `start` of
    ///         `nftPoolsOfCollection` (the source scanned 200). Skips BUY
    ///         pools, paused pools and pools that cannot fill the order.
    /// @return poolId 0 when none qualifies
    /// @return cost type(uint256).max when none qualifies
    function nftPoolBestBuy(uint256 collection, uint256 numItems, uint256 start, uint256 count)
        external
        view
        returns (uint256 poolId, uint256 cost)
    {
        cost = type(uint256).max;
        uint256[] storage ids = LibSendNftPool.s().poolsOfCollection[collection];
        uint256 end = _end(ids.length, start, count);
        for (uint256 i = start; i < end; ++i) {
            LibSendNftPool.Pool storage p = LibSendNftPool.s().pools[ids[i]];
            if (p.poolType == NftPoolType.BUY || p.paused) continue;
            NftPoolQuote memory q = LibSendNftPool.quoteBuy(p, numItems);
            if (q.status == LibSendNftPool.QUOTE_OK && q.total < cost) {
                cost = q.total;
                poolId = ids[i];
            }
        }
    }

    /// @notice The best-paying pool of `collection` to sell `numItems` to
    ///         (same scan rules; skips SELL pools).
    /// @return poolId 0 when none qualifies
    function nftPoolBestSell(uint256 collection, uint256 numItems, uint256 start, uint256 count)
        external
        view
        returns (uint256 poolId, uint256 payout)
    {
        uint256[] storage ids = LibSendNftPool.s().poolsOfCollection[collection];
        uint256 end = _end(ids.length, start, count);
        for (uint256 i = start; i < end; ++i) {
            LibSendNftPool.Pool storage p = LibSendNftPool.s().pools[ids[i]];
            if (p.poolType == NftPoolType.SELL || p.paused) continue;
            NftPoolQuote memory q = LibSendNftPool.quoteSell(p, numItems);
            if (q.status == LibSendNftPool.QUOTE_OK && q.total > payout) {
                payout = q.total;
                poolId = ids[i];
            }
        }
    }

    /// @notice Most items one sell can take before the curve underflows,
    ///         capped at the 100-item swap limit (ignores the pool's ETH).
    function nftPoolMaxSellable(uint256 poolId) external view returns (uint256) {
        return LibSendNftPool.maxSellable(LibSendNftPool.pool(poolId));
    }

    function nftPoolPending(uint256 poolId) external view returns (NftPoolPendingView memory v) {
        LibSendNftPool.Pool storage p = LibSendNftPool.pool(poolId);
        v.value = p.pendingValue;
        v.executeAfter = p.pendingAfter;
        v.pendingOwner = p.pendingOwner;
        v.ownerExecuteAfter = p.pendingOwnerAfter;
    }

    function nftPoolPriorOwnerOwed(uint256 poolId, address priorOwner) external view returns (uint256) {
        return LibSendNftPool.s().priorOwnerOwed[poolId][priorOwner];
    }

    /// @notice How many pools `creator` has opened for `collection` (cap 20).
    function nftPoolCreatedBy(address creator, uint256 collection) external view returns (uint256) {
        return LibSendNftPool.s().createdBy[creator][collection];
    }

    /// @notice Total ledger ETH the pools track in the escrow.
    function nftPoolEthHeld() external view returns (uint256) {
        return LibSendNftPool.s().ethHeld;
    }

    function nftPoolConfig() external view returns (NftPoolConfigView memory c) {
        c.protocolFeeBps = LibSendNftPool.s().protocolFeeBps;
        c.maxProtocolFeeBps = LibSendNftPool.MAX_PROTOCOL_FEE_BPS;
        c.maxFeeBps = LibSendNftPool.MAX_FEE_BPS;
        c.maxLinearDelta = LibSendNftPool.MAX_DELTA;
        c.maxExponentialDelta = LibSendNftPool.MAX_EXPONENTIAL_DELTA;
        c.maxSpotPrice = LibSendNftPool.MAX_SPOT_PRICE;
        c.minDeposit = LibSendNftPool.MIN_DEPOSIT;
        c.maxItemsPerSwap = LibSendNftPool.MAX_ITEMS;
        c.maxPoolsPerCreatorCollection = LibSendNftPool.MAX_POOLS_PER_CREATOR_COLLECTION;
        c.parameterTimelock = LibSendNftPool.PARAMETER_TIMELOCK;
        c.ownerTimelock = LibSendNftPool.OWNER_TIMELOCK;
        c.withdrawCooldown = LibSendNftPool.WITHDRAW_COOLDOWN;
        c.treasury = LibGuard.treasury();
        c.escrow = LibSendNftPool.escrow();
    }

    /// @notice The collection key of a ledger id: `makeId(kind, 0)` for any
    ///         hero, gear piece or stake position, the id with its 64 serial
    ///         bits cleared for a drop, and 0 for ids that are not collectible.
    ///         Stake positions have a key (loans use it) but pools refuse them.
    function nftPoolCollectionOf(uint256 id) external pure returns (uint256) {
        return LibSendNftCollection.collectionOf(id);
    }

    function _end(uint256 length, uint256 start, uint256 count) private pure returns (uint256 end) {
        if (start >= length) return start;
        end = count > length - start ? length : start + count;
    }
}
