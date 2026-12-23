// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibSendNftCollection} from "./libraries/LibSendNftCollection.sol";
import {
    LibSendNftPool,
    INftPoolEvents,
    NftPoolType,
    NftPoolSpec,
    NftPoolQuote,
    NftPoolBadCollection,
    NftPoolOpeningFee,
    NftPoolWrongCollection,
    NftPoolExpired,
    NftPoolMaxCostExceeded,
    NftPoolInsufficientPayout,
    NftPoolTypeMismatch,
    NftPoolIsPaused,
    NftPoolWithdrawalThisBlock,
    NftPoolSpotPriceTooHigh,
    NftPoolPriceUnderflow,
    NftPoolInsufficientEth,
    NftPoolMinDeposit,
    NftPoolCreatorCapReached,
    NftPoolWithdrawCooldown
} from "./libraries/LibSendNftPool.sol";

/**
 * @title NftPoolFacet
 * @notice Sudoswap-style NFT/ETH pools: create a pool for one collection of
 *         unique ledger ids (heroes, gear or one drop; staking positions are
 *         refused, see LibSendNftPool.checkPoolable), buy
 *         NFTs from it, sell NFTs to it, and add or remove its liquidity.
 * @dev    Ported from the original `NFTPoolFactory` (createPool) and
 *         the original `NFTPool` (swaps and liquidity), with every pool a record
 *         in one namespace instead of a clone. All NFTs and ETH sit in the
 *         module's ledger escrow; each pool's share is tracked in its own
 *         counters, so no pool can spend another's ETH (the explainer's
 *         "per-pool ledgers are mandatory" note).
 *
 *         Ledger moves never call out of the diamond, so the reference's
 *         `onERC721Received` re-entry and deposit-stuffing fixes
 *         (V2/V3/V4-NFTPOOL-01) have nothing left to guard; the module lock
 *         is kept anyway. Traders are protected per transaction by
 *         `maxTotalCost` / `minOutput` and `deadline`, and pool owners can
 *         reprice only on a 24-hour delay (NftPoolManageFacet), which is the
 *         sandwich defence.
 *
 *         ETH: payable entry points first credit `msg.value` to the caller as
 *         ledger ETH, then pull exactly what is owed from the caller's ledger
 *         ETH. Anything sent above that stays in the caller's ledger balance
 *         (the source's refund).
 */
contract NftPoolFacet is Guarded {
    bytes32 private constant MODULE = LibSendNftPool.MODULE;

    /// @notice Opens a pool owned by the caller, seeded with `ids` of
    ///         `spec.collection` and `ethAmount` of the caller's ledger ETH.
    /// @dev Ported from the original `NFTPoolFactory`: at least 0.05 ETH or
    ///      one NFT (:264), at most 20 pools per creator per collection
    ///      (:282-285), and the original `NFTPool`'s parameter checks. The
    ///      pool snapshots the current protocol fee for life (:263). Opening
    ///      costs `OPENING_FEE` (0.006 ETH) of the caller's ledger ETH on top
    ///      of `ethAmount`, paid to the treasury once the pool exists; the
    ///      0.05 ETH minimum is checked on the deposit alone.
    function nftPoolCreate(NftPoolSpec calldata spec, uint256[] calldata ids, uint256 ethAmount)
        external
        payable
        whenNotPaused(MODULE)
        nonReentrant(MODULE)
        returns (uint256 poolId)
    {
        LibLedger.wrapValue();
        uint256 collection = spec.collection;
        if (!LibSendNftCollection.isCollection(collection)) revert NftPoolBadCollection(collection);
        LibSendNftPool.checkPoolable(collection);
        if (ethAmount < LibSendNftPool.MIN_DEPOSIT && ids.length == 0) revert NftPoolMinDeposit(ethAmount, 0);
        LibSendNftPool.Storage storage st = LibSendNftPool.s();
        if (st.createdBy[msg.sender][collection] >= LibSendNftPool.MAX_POOLS_PER_CREATOR_COLLECTION) {
            revert NftPoolCreatorCapReached(msg.sender, collection);
        }
        LibSendNftPool.checkSpot(spec.spotPrice);
        LibSendNftPool.checkDelta(spec.curve, spec.delta);
        LibSendNftPool.checkFee(spec.poolType, spec.feeBps);

        poolId = ++st.poolCount;
        LibSendNftPool.Pool storage p = st.pools[poolId];
        p.collection = collection;
        p.owner = msg.sender;
        p.creator = msg.sender;
        p.poolType = spec.poolType;
        p.curve = spec.curve;
        p.spotPrice = spec.spotPrice;
        p.delta = spec.delta;
        p.feeBps = spec.feeBps;
        p.protocolFeeBps = st.protocolFeeBps;
        p.createdAt = block.timestamp;
        st.createdBy[msg.sender][collection] += 1;
        st.poolsOfCollection[collection].push(poolId);
        LibSendNftPool.addOwned(st, msg.sender, poolId);
        emit INftPoolEvents.NftPoolCreated(poolId, collection, msg.sender, spec, p.protocolFeeBps);
        _deposit(st, poolId, p, ids, ethAmount);
        _payOpeningFee(poolId);
    }

    function _payOpeningFee(uint256 poolId) private {
        uint256 have = LibLedger.balanceOf(msg.sender, LibLedger.ETH);
        if (have < LibSendNftPool.OPENING_FEE) revert NftPoolOpeningFee(have, LibSendNftPool.OPENING_FEE);
        address treasury = LibGuard.treasury();
        LibLedger.move(msg.sender, treasury, LibLedger.ETH, LibSendNftPool.OPENING_FEE);
        emit INftPoolEvents.NftPoolOpeningFeePaid(poolId, msg.sender, treasury, LibSendNftPool.OPENING_FEE);
    }

    /// @notice Buys the named NFTs from a SELL or TRADE pool for at most
    ///         `maxTotalCost` ledger ETH (curve cost + LP fee + protocol fee).
    /// @dev Ported from the original `NFTPool`. The protocol fee goes
    ///      straight to `LibGuard.treasury()` instead of accruing for the
    ///      factory (the original `NFTPoolFactory` claim/withdraw flow dropped).
    /// @return cost the ETH taken from the caller
    function nftPoolBuy(uint256 poolId, uint256[] calldata ids, uint256 maxTotalCost, uint256 deadline)
        external
        payable
        whenNotPaused(MODULE)
        nonReentrant(MODULE)
        returns (uint256 cost)
    {
        LibLedger.wrapValue();
        LibSendNftPool.Storage storage st = LibSendNftPool.s();
        LibSendNftPool.Pool storage p = LibSendNftPool.pool(poolId);
        _checkSwap(poolId, p, deadline);
        if (p.poolType == NftPoolType.BUY) revert NftPoolTypeMismatch(poolId, p.poolType);
        NftPoolQuote memory q = LibSendNftPool.quoteBuy(p, ids.length);
        if (q.status == LibSendNftPool.QUOTE_SPOT_TOO_HIGH) revert NftPoolSpotPriceTooHigh(q.newSpotPrice);
        if (q.total > maxTotalCost) revert NftPoolMaxCostExceeded(q.total, maxTotalCost);

        p.spotPrice = q.newSpotPrice;
        address esc = LibSendNftPool.escrow();
        for (uint256 i = 0; i < ids.length; ++i) {
            LibSendNftPool.removeHeld(st, poolId, ids[i]); // reverts NftPoolNotHeld for an id this pool lacks
            LibLedger.move(esc, msg.sender, ids[i], 1);
        }
        LibLedger.move(msg.sender, esc, LibLedger.ETH, q.base + q.lpFee);
        if (q.protocolFee != 0) LibLedger.move(msg.sender, LibGuard.treasury(), LibLedger.ETH, q.protocolFee);
        p.ethBalance += q.base;
        p.lpFees += q.lpFee;
        st.ethHeld += q.base + q.lpFee;
        p.lastSwapAt = block.timestamp;
        emit INftPoolEvents.NftPoolBought(poolId, msg.sender, ids, q.total, q.lpFee, q.protocolFee);
        _earnTrade(p);
        return q.total;
    }

    /// @notice Sells the caller's NFTs to a BUY or TRADE pool for at least
    ///         `minOutput` ledger ETH (curve payout − LP fee − protocol fee).
    /// @dev Ported from the original `NFTPool`; the pool must hold the
    ///      whole curve payout in its own `ethBalance` (:1150-1154).
    /// @return payout the ETH credited to the caller
    function nftPoolSell(uint256 poolId, uint256[] calldata ids, uint256 minOutput, uint256 deadline)
        external
        whenNotPaused(MODULE)
        nonReentrant(MODULE)
        returns (uint256 payout)
    {
        LibSendNftPool.Storage storage st = LibSendNftPool.s();
        LibSendNftPool.Pool storage p = LibSendNftPool.pool(poolId);
        _checkSwap(poolId, p, deadline);
        if (p.poolType == NftPoolType.SELL) revert NftPoolTypeMismatch(poolId, p.poolType);
        NftPoolQuote memory q = LibSendNftPool.quoteSell(p, ids.length);
        if (q.status == LibSendNftPool.QUOTE_PRICE_UNDERFLOW) revert NftPoolPriceUnderflow(LibSendNftPool.maxSellable(p));
        if (q.status == LibSendNftPool.QUOTE_NO_ETH) revert NftPoolInsufficientEth(p.ethBalance, q.base);
        if (q.total < minOutput) revert NftPoolInsufficientPayout(q.total, minOutput);

        p.spotPrice = q.newSpotPrice;
        _pullNfts(st, poolId, ids);
        address esc = LibSendNftPool.escrow();
        p.ethBalance -= q.base;
        p.lpFees += q.lpFee;
        st.ethHeld -= q.total + q.protocolFee;
        LibLedger.move(esc, msg.sender, LibLedger.ETH, q.total);
        if (q.protocolFee != 0) LibLedger.move(esc, LibGuard.treasury(), LibLedger.ETH, q.protocolFee);
        p.lastSwapAt = block.timestamp;
        emit INftPoolEvents.NftPoolSold(poolId, msg.sender, ids, q.total, q.lpFee, q.protocolFee);
        _earnTrade(p);
        return q.total;
    }

    /// @dev A trade with someone else's pool earns Send Power (trading with your own pays the fees to yourself).
    function _earnTrade(LibSendNftPool.Pool storage p) private {
        if (msg.sender != p.owner) LibSendPower.earn(msg.sender, LibSendPower.NFT_POOL_TRADE, 0);
    }

    /// @notice Pool owner: deposits more NFTs and ledger ETH.
    /// @dev Ported from the original `NFTPool`.
    function nftPoolAddLiquidity(uint256 poolId, uint256[] calldata ids, uint256 ethAmount)
        external
        payable
        whenNotPaused(MODULE)
        nonReentrant(MODULE)
    {
        LibLedger.wrapValue();
        LibSendNftPool.Pool storage p = LibSendNftPool.ownedPool(poolId);
        _deposit(LibSendNftPool.s(), poolId, p, ids, ethAmount);
    }

    /// @notice Pool owner: takes NFTs and ETH back out. Locked for 10 minutes
    ///         after a swap unless the pool is paused; open while the module is
    ///         paused.
    /// @dev Ported from the original `NFTPool` (also covers withdrawETH
    ///      :738-767 and withdrawNFTs :769-795). FIX (explainer "LP exit
    ///      liveness"): the `_minLiquidityBuffer` floor (:1182-1197) is gone,
    ///      so the last ETH tranche leaves without a 24-hour reprice; the
    ///      cooldown and the traders' slippage bounds already cover what it
    ///      defended.
    function nftPoolRemoveLiquidity(uint256 poolId, uint256[] calldata ids, uint256 ethAmount)
        external
        nonReentrant(MODULE)
    {
        LibSendNftPool.Storage storage st = LibSendNftPool.s();
        LibSendNftPool.Pool storage p = LibSendNftPool.ownedPool(poolId);
        uint256 readyAt = LibSendNftPool.withdrawReadyAt(p);
        if (block.timestamp < readyAt) revert NftPoolWithdrawCooldown(readyAt);
        address esc = LibSendNftPool.escrow();
        for (uint256 i = 0; i < ids.length; ++i) {
            LibSendNftPool.removeHeld(st, poolId, ids[i]);
            LibLedger.move(esc, msg.sender, ids[i], 1);
        }
        if (ethAmount != 0) {
            if (ethAmount > p.ethBalance) revert NftPoolInsufficientEth(p.ethBalance, ethAmount);
            p.ethBalance -= ethAmount;
            st.ethHeld -= ethAmount;
            LibLedger.move(esc, msg.sender, LibLedger.ETH, ethAmount);
        }
        p.lastWithdrawAt = block.timestamp;
        emit INftPoolEvents.NftPoolLiquidityRemoved(poolId, msg.sender, ids, ethAmount);
    }

    // ------------------------------------------------------------------
    // internals
    // ------------------------------------------------------------------

    /// @dev Ported from the original `NFTPool` / :387-393: deadline, the
    ///      same-second guard after an owner withdrawal (DEEP-NFTPOOL-01) and
    ///      the pool's own pause. The factory's emergency pause is the module
    ///      pause (`whenNotPaused`).
    function _checkSwap(uint256 poolId, LibSendNftPool.Pool storage p, uint256 deadline) private view {
        if (block.timestamp > deadline) revert NftPoolExpired(deadline);
        if (block.timestamp == p.lastWithdrawAt) revert NftPoolWithdrawalThisBlock(poolId);
        if (p.paused) revert NftPoolIsPaused(poolId);
    }

    function _deposit(
        LibSendNftPool.Storage storage st,
        uint256 poolId,
        LibSendNftPool.Pool storage p,
        uint256[] calldata ids,
        uint256 ethAmount
    ) private {
        _pullNfts(st, poolId, ids);
        if (ethAmount != 0) {
            LibLedger.move(msg.sender, LibSendNftPool.escrow(), LibLedger.ETH, ethAmount);
            p.ethBalance += ethAmount;
            st.ethHeld += ethAmount;
        }
        emit INftPoolEvents.NftPoolLiquidityAdded(poolId, msg.sender, ids, ethAmount);
    }

    /// @dev Moves the caller's NFTs into the escrow and records which pool
    ///      holds each. `LibLedger.move` reverts if the caller lacks one.
    function _pullNfts(LibSendNftPool.Storage storage st, uint256 poolId, uint256[] calldata ids) private {
        uint256 collection = st.pools[poolId].collection;
        address esc = LibSendNftPool.escrow();
        for (uint256 i = 0; i < ids.length; ++i) {
            uint256 id = ids[i];
            LibSendNftPool.checkPoolable(id);
            if (LibSendNftCollection.collectionOf(id) != collection) revert NftPoolWrongCollection(id, collection);
            LibSendNftCollection.enforceIdleIfHero(id);
            LibSendNftPool.checkBareHero(id);
            LibLedger.move(msg.sender, esc, id, 1);
            LibSendNftPool.addHeld(st, poolId, id);
        }
    }
}
