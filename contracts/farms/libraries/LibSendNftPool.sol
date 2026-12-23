// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibSendlingIds} from "../../sendlings/libraries/LibSendlingIds.sol";
import {LibLedger} from "../../ledger/LibLedger.sol";
import {LibKdHero} from "../../kingdoms/libraries/LibKdHero.sol";
import {LibKdMonster} from "../../kingdoms/libraries/LibKdMonster.sol";

/// @notice BUY pools buy NFTs from traders, SELL pools sell NFTs to traders,
///         TRADE pools do both and may charge an LP fee.
enum NftPoolType {
    BUY,
    SELL,
    TRADE
}

/// @notice LINEAR steps the price by `delta` wei per item (the original only
///         curve); EXPONENTIAL multiplies it by `delta / 1e18` per item
///         (Sudoswap's ExponentialCurve, added by the port).
enum NftPoolCurve {
    LINEAR,
    EXPONENTIAL
}

/// @notice The three pool parameters a pool owner reprices on a 24-hour delay.
enum NftPoolParam {
    SPOT,
    DELTA,
    FEE
}

/// @notice The terms of a new pool (see NftPoolFacet.nftPoolCreate).
/// @param collection a collection key (see nftPoolCollectionOf)
/// @param delta wei per item (LINEAR) or a 1e18-based multiplier above 1e18 (EXPONENTIAL)
/// @param feeBps LP fee, TRADE pools only (at most 9,000), 0 otherwise
struct NftPoolSpec {
    uint256 collection;
    NftPoolType poolType;
    NftPoolCurve curve;
    uint256 spotPrice;
    uint256 delta;
    uint256 feeBps;
}

/// @notice A price quote. `total` is what the buyer pays (buy quotes) or what
///         the seller receives (sell quotes); `status` is 0 when the swap
///         would go through, see LibSendNftPool.QUOTE_*.
struct NftPoolQuote {
    uint256 total;
    uint256 base;
    uint256 lpFee;
    uint256 protocolFee;
    uint256 newSpotPrice;
    uint8 status;
}

/// @notice Everything the UI shows about one pool.
struct NftPoolView {
    uint256 id;
    uint256 collection;
    address owner;
    address creator;
    NftPoolType poolType;
    NftPoolCurve curve;
    bool paused;
    uint256 spotPrice;
    uint256 delta;
    uint256 feeBps;
    uint256 protocolFeeBps;
    uint256 ethBalance;
    uint256 lpFees;
    uint256 heldCount;
    uint256 lastSwapAt;
    uint256 lastWithdrawAt;
    uint256 withdrawReadyAt;
    uint256 createdAt;
}

/// @notice A pool's queued repricings (index = NftPoolParam) and handover.
struct NftPoolPendingView {
    uint256[3] value;
    uint256[3] executeAfter;
    address pendingOwner;
    uint256 ownerExecuteAfter;
}

/// @notice Module constants and the protocol fee new pools snapshot.
struct NftPoolConfigView {
    uint256 protocolFeeBps;
    uint256 maxProtocolFeeBps;
    uint256 maxFeeBps;
    uint256 maxLinearDelta;
    uint256 maxExponentialDelta;
    uint256 maxSpotPrice;
    uint256 minDeposit;
    uint256 maxItemsPerSwap;
    uint256 maxPoolsPerCreatorCollection;
    uint256 parameterTimelock;
    uint256 ownerTimelock;
    uint256 withdrawCooldown;
    address treasury;
    address escrow;
}

error NftPoolAlreadyInitialized();
/// @notice `collection` is not a collection key (see nftPoolCollectionOf).
error NftPoolBadCollection(uint256 collection);
/// @notice `id` is not part of the pool's collection.
error NftPoolWrongCollection(uint256 id, uint256 collection);
error NftPoolNoSuchPool(uint256 poolId);
error NftPoolNotPoolOwner(uint256 poolId, address caller);
error NftPoolExpired(uint256 deadline);
error NftPoolMaxCostExceeded(uint256 cost, uint256 maxTotalCost);
error NftPoolInsufficientPayout(uint256 payout, uint256 minOutput);
error NftPoolEmptySwap();
error NftPoolTooManyItems(uint256 numItems);
error NftPoolTypeMismatch(uint256 poolId, NftPoolType poolType);
/// @notice The pool owner has paused this pool's swaps.
error NftPoolIsPaused(uint256 poolId);
/// @notice The pool owner withdrew in this same second; trade in the next.
error NftPoolWithdrawalThisBlock(uint256 poolId);
error NftPoolSpotPriceTooHigh(uint256 spotPrice);
/// @notice Selling this many items would take the price to zero or below.
error NftPoolPriceUnderflow(uint256 maxSellable);
error NftPoolInsufficientEth(uint256 available, uint256 needed);
error NftPoolNotHeld(uint256 poolId, uint256 id);
error NftPoolInvalidSpotPrice(uint256 spotPrice);
error NftPoolInvalidDelta(uint256 delta);
error NftPoolInvalidFee(uint256 feeBps);
/// @notice A new pool needs at least 0.05 ETH or one NFT.
error NftPoolMinDeposit(uint256 eth, uint256 nfts);
error NftPoolCreatorCapReached(address creator, uint256 collection);
/// @notice Liquidity is locked for 10 minutes after a swap unless the pool is paused.
error NftPoolWithdrawCooldown(uint256 readyAt);
error NftPoolProposalPending(uint256 poolId, NftPoolParam param);
error NftPoolNoPendingChange(uint256 poolId, NftPoolParam param);
error NftPoolTimelockNotElapsed(uint256 readyAt);
error NftPoolZeroAddress();
error NftPoolNotPendingOwner(uint256 poolId, address caller);
error NftPoolNoPendingOwnerChange(uint256 poolId);
error NftPoolOwnerChangePending(uint256 poolId);
error NftPoolNoPriorOwnerCredit(uint256 poolId, address caller);
error NftPoolNothingToSweep(uint256 id);
/// @notice Staking positions cannot be pooled: their unclaimed reward, their
///         voting record and the right to re-rate them go with whoever holds
///         the id, so a pool would rent them out for one transaction.
error NftPoolStakeNotPoolable(uint256 id);
/// @notice A Sendling (or its collection) never goes into a pool: its Fuel, pocket and outfit travel with it.
error NftPoolSendlingNotPoolable(uint256 id);
/// @notice A hero goes into an NFT pool bare: no gear worn and no monster
///         stake, which its holder could take off or cash out, so a buyer
///         holding it for one transaction would strip them.
error NftPoolHeroNotBare(uint256 heroId);
/// @notice Opening a pool costs `OPENING_FEE` of ledger ETH on top of the deposit (send it with the call).
error NftPoolOpeningFee(uint256 available, uint256 needed);

/// @notice Events of the nftPool module, emitted by its three facets.
interface INftPoolEvents {
    event NftPoolCreated(
        uint256 indexed poolId, uint256 indexed collection, address indexed owner, NftPoolSpec spec, uint256 protocolFeeBps
    );
    event NftPoolBought(
        uint256 indexed poolId, address indexed buyer, uint256[] ids, uint256 cost, uint256 lpFee, uint256 protocolFee
    );
    event NftPoolSold(
        uint256 indexed poolId, address indexed seller, uint256[] ids, uint256 payout, uint256 lpFee, uint256 protocolFee
    );
    event NftPoolLiquidityAdded(uint256 indexed poolId, address indexed provider, uint256[] ids, uint256 eth);
    event NftPoolLiquidityRemoved(uint256 indexed poolId, address indexed provider, uint256[] ids, uint256 eth);
    event NftPoolChangeProposed(
        uint256 indexed poolId, NftPoolParam param, uint256 current, uint256 proposed, uint256 executeAfter
    );
    event NftPoolChangeExecuted(uint256 indexed poolId, NftPoolParam param, uint256 oldValue, uint256 newValue);
    event NftPoolChangeCancelled(uint256 indexed poolId, NftPoolParam param, uint256 cancelled);
    event NftPoolOwnerChangeProposed(
        uint256 indexed poolId, address indexed oldOwner, address indexed newOwner, uint256 executeAfter
    );
    event NftPoolOwnerChangeCancelled(uint256 indexed poolId, address indexed cancelled);
    event NftPoolOwnerChanged(uint256 indexed poolId, address indexed oldOwner, address indexed newOwner);
    event NftPoolLpFeesClaimed(uint256 indexed poolId, address indexed to, uint256 amount);
    event NftPoolPriorOwnerFeesSnapshotted(uint256 indexed poolId, address indexed priorOwner, uint256 amount);
    event NftPoolPriorOwnerFeesClaimed(uint256 indexed poolId, address indexed priorOwner, uint256 amount);
    event NftPoolPausedSet(uint256 indexed poolId, bool paused);
    event NftPoolProtocolFeeSet(uint256 oldBps, uint256 newBps);
    event NftPoolStrandedSwept(uint256 indexed id, address indexed to, uint256 amount);
    event NftPoolOpeningFeePaid(uint256 indexed poolId, address indexed opener, address indexed treasury, uint256 fee);
}

/**
 * @title LibSendNftPool
 * @notice State and pricing of the nftPool module: the original *         the original `NFTPoolFactory` + the original `NFTPool` clones as ONE singleton.
 *         Pools live in `pools[poolId]`, every pool's NFTs and ETH sit in the
 *         module's ledger escrow, and each pool's share of that escrow is kept
 *         in explicit counters (`ethBalance`, `lpFees`, `priorOwed`, the
 *         `poolOfToken` custody index), never read from a balance.
 * @dev    Ported from the original `NFTPool` and the original `NFTPoolFactory`. The
 *         pricing functions return a status instead of reverting so the
 *         best-pool finders can skip a pool the way the factory's try/catch did.
 */
library LibSendNftPool {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.farms.nftPool")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0xd6721e4506a39288801d27e29368a84ab630ad794f093ffddd65a4eb8f261700;

    /// @dev Pause key, reentrancy lock and escrow name of the module.
    bytes32 internal constant MODULE = "farms.nftPool";

    // ---------------------------------------------------------------
    // numbers (the original `NFTPool`; the original `NFTPoolFactory`)
    // ---------------------------------------------------------------
    uint256 internal constant BPS = 10_000;
    uint256 internal constant WAD = 1e18;
    uint256 internal constant MAX_FEE_BPS = 9_000; // LP fee, TRADE pools only
    uint256 internal constant MAX_PROTOCOL_FEE_BPS = 1_000; // 10%
    uint256 internal constant DEFAULT_PROTOCOL_FEE_BPS = 25; // script/DeployNFTPoolFactory.s.sol:15
    uint256 internal constant MAX_DELTA = 10 ether; // linear
    uint256 internal constant MAX_EXPONENTIAL_DELTA = 2e18; // port: at most x2 per item
    uint256 internal constant MAX_SPOT_PRICE = 1_000_000 ether;
    uint256 internal constant PARAMETER_TIMELOCK = 24 hours;
    uint256 internal constant OWNER_TIMELOCK = 48 hours;
    uint256 internal constant WITHDRAW_COOLDOWN = 10 minutes; // WITHDRAW_NFT_COOLDOWN_BLOCKS, really seconds
    uint256 internal constant MAX_ITEMS = 100;
    uint256 internal constant MIN_DEPOSIT = 0.05 ether;
    /// @dev The upstream ruling of 2026-10-25 (the original `NFTPoolFactory`, POOL_OPENING_FEE): opening a pool
    ///      costs exactly 0.006 ETH on top of the opener's deposit, to the treasury, and is never deposit.
    uint256 internal constant OPENING_FEE = 0.006 ether;
    uint256 internal constant MAX_POOLS_PER_CREATOR_COLLECTION = 20;
    uint256 internal constant BEST_SCAN_LIMIT = 200; // MAX_POOLS_PER_COLLECTION, the finders' scan cap

    uint8 internal constant QUOTE_OK = 0;
    uint8 internal constant QUOTE_SPOT_TOO_HIGH = 1;
    uint8 internal constant QUOTE_PRICE_UNDERFLOW = 2;
    uint8 internal constant QUOTE_NO_ETH = 3;
    uint8 internal constant QUOTE_NO_NFTS = 4;

    struct Pool {
        uint256 collection;
        address owner;
        address creator;
        NftPoolType poolType;
        NftPoolCurve curve;
        bool paused;
        uint256 spotPrice;
        uint256 delta;
        uint256 feeBps;
        uint256 protocolFeeBps; // snapshot at creation, never re-priced
        uint256 ethBalance; // trading ETH (the pool's free liquidity)
        uint256 lpFees; // accrued LP fees the current owner may claim
        uint256 priorOwed; // LP fees snapshotted to prior owners, not yet claimed
        uint256 lastSwapAt;
        uint256 lastWithdrawAt;
        uint256 createdAt;
        uint256[] heldIds;
        uint256[3] pendingValue;
        uint256[3] pendingAfter;
        address pendingOwner;
        uint256 pendingOwnerAfter;
    }

    /// @custom:storage-location erc7201:send.farms.nftPool
    struct Storage {
        bool initialized;
        uint256 protocolFeeBps; // what new pools snapshot
        uint256 poolCount;
        mapping(uint256 => Pool) pools;
        mapping(uint256 => uint256) poolOfToken; // ledger id => pool holding it (custody index)
        mapping(uint256 => uint256) heldIndex; // ledger id => index + 1 in its pool's heldIds
        mapping(address => uint256[]) poolsOf; // current owner => pool ids
        mapping(uint256 => uint256) ownerIndex; // pool id => index + 1 in poolsOf[owner]
        mapping(uint256 => uint256[]) poolsOfCollection;
        mapping(address => mapping(uint256 => uint256)) createdBy; // creator => collection => pools created
        mapping(uint256 => mapping(address => uint256)) priorOwnerOwed;
        uint256 ethHeld; // ledger ETH of all pools in the escrow (ethBalance + lpFees + priorOwed)
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    function escrow() internal pure returns (address) {
        return LibLedger.escrow(MODULE);
    }

    function pool(uint256 poolId) internal view returns (Pool storage p) {
        Storage storage st = s();
        if (poolId == 0 || poolId > st.poolCount) revert NftPoolNoSuchPool(poolId);
        p = st.pools[poolId];
    }

    function ownedPool(uint256 poolId) internal view returns (Pool storage p) {
        p = pool(poolId);
        if (p.owner != msg.sender) revert NftPoolNotPoolOwner(poolId, msg.sender);
    }

    // ---------------------------------------------------------------
    // pricing
    // ---------------------------------------------------------------

    /// @notice Cost of buying `n` items from `p`.
    /// @dev Ported from the original `NFTPool` (linear: base = n·S + δ·n(n−1)/2,
    ///      spot rises by n·δ, :323) and the post-swap spot cap (:324). The
    ///      exponential branch charges S, S·r, S·r², … (r = δ/1e18) and leaves the
    ///      spot at S·rⁿ, rounding up in the pool's favour.
    function quoteBuy(Pool storage p, uint256 n) internal view returns (NftPoolQuote memory q) {
        _checkItems(n);
        uint256 spot = p.spotPrice;
        uint256 delta = p.delta;
        if (p.curve == NftPoolCurve.LINEAR) {
            q.base = n * spot + (delta * n * (n - 1)) / 2;
            q.newSpotPrice = spot + delta * n;
        } else {
            for (uint256 i = 0; i < n; ++i) {
                q.base += spot;
                spot = _mulWadUp(spot, delta);
            }
            q.newSpotPrice = spot;
        }
        _fees(p, q);
        q.total = q.base + q.lpFee + q.protocolFee;
        if (q.newSpotPrice > MAX_SPOT_PRICE) q.status = QUOTE_SPOT_TOO_HIGH;
        else if (p.heldIds.length < n) q.status = QUOTE_NO_NFTS;
    }

    /// @notice Payout for selling `n` items to `p`.
    /// @dev Ported from the original `NFTPool` (linear: base = n·S − δ·n(n+1)/2,
    ///      spot falls by n·δ, :425; the curve may not reach zero, :1114-1117;
    ///      the pool must hold the whole base, :1150-1154).
    ///      The exponential branch pays S/r, S/r², … and leaves the spot at
    ///      S/rⁿ, rounding down. Royalties are not ported (no ERC-2981 in the ledger).
    function quoteSell(Pool storage p, uint256 n) internal view returns (NftPoolQuote memory q) {
        _checkItems(n);
        uint256 spot = p.spotPrice;
        uint256 delta = p.delta;
        if (p.curve == NftPoolCurve.LINEAR) {
            if (delta * n >= spot) {
                q.status = QUOTE_PRICE_UNDERFLOW;
                return q;
            }
            q.base = n * spot - (delta * n * (n + 1)) / 2;
            q.newSpotPrice = spot - delta * n;
        } else {
            for (uint256 i = 0; i < n; ++i) {
                spot = (spot * WAD) / delta;
                q.base += spot;
            }
            if (spot == 0) {
                q.status = QUOTE_PRICE_UNDERFLOW;
                return q;
            }
            q.newSpotPrice = spot;
        }
        _fees(p, q);
        q.total = q.base - q.lpFee - q.protocolFee;
        if (p.ethBalance < q.base) q.status = QUOTE_NO_ETH;
    }

    /// @notice How many items one sell may take before the curve underflows,
    ///         capped at the 100-item swap limit.
    /// @dev Ported from the original `NFTPool` (`(spot − 1) / delta`, unbounded when delta is 0).
    function maxSellable(Pool storage p) internal view returns (uint256 n) {
        uint256 spot = p.spotPrice;
        if (p.curve == NftPoolCurve.LINEAR) {
            if (p.delta == 0) return MAX_ITEMS;
            n = (spot - 1) / p.delta;
            return n > MAX_ITEMS ? MAX_ITEMS : n;
        }
        while (n < MAX_ITEMS) {
            spot = (spot * WAD) / p.delta;
            if (spot == 0) break;
            ++n;
        }
    }

    function _fees(Pool storage p, NftPoolQuote memory q) private view {
        if (p.poolType == NftPoolType.TRADE) q.lpFee = (q.base * p.feeBps) / BPS;
        q.protocolFee = (q.base * p.protocolFeeBps) / BPS;
    }

    function _checkItems(uint256 n) private pure {
        if (n == 0) revert NftPoolEmptySwap();
        if (n > MAX_ITEMS) revert NftPoolTooManyItems(n);
    }

    function _mulWadUp(uint256 x, uint256 y) private pure returns (uint256) {
        return (x * y + WAD - 1) / WAD;
    }

    // ---------------------------------------------------------------
    // parameter checks (the original `NFTPool`)
    // ---------------------------------------------------------------

    function checkSpot(uint256 spot) internal pure {
        if (spot == 0) revert NftPoolInvalidSpotPrice(spot);
        if (spot > MAX_SPOT_PRICE) revert NftPoolSpotPriceTooHigh(spot);
    }

    function checkDelta(NftPoolCurve curve, uint256 delta) internal pure {
        if (curve == NftPoolCurve.LINEAR) {
            if (delta > MAX_DELTA) revert NftPoolInvalidDelta(delta);
        } else if (delta <= WAD || delta > MAX_EXPONENTIAL_DELTA) {
            revert NftPoolInvalidDelta(delta);
        }
    }

    /// @dev Refuses staking positions (KIND_STAKE, as an id or a collection
    ///      key). A position earns SEND and carries veSEND that its ledger
    ///      holder claims, records (`stakeSync`) and re-rates; with no transfer
    ///      hook a TRADE pool would let anyone hold it for one transaction to
    ///      claim the owner's reward, adopt its revenue record, set a farm
    ///      boost or switch on auto-max-lock, and sell it straight back.
    function checkPoolable(uint256 id) internal pure {
        if (LibLedger.kindOf(id) == LibLedger.KIND_STAKE) revert NftPoolStakeNotPoolable(id);
        // a Sendling (or its collection key) carries Fuel, a pocket and what it wears: one spot price can't cover it
        if (LibSendlingIds.isSendling(id)) revert NftPoolSendlingNotPoolable(id);
    }

    /// @dev A hero goes into a pool bare, for the same reason: its worn gear
    ///      comes off to, and its monster stake refunds to, whoever holds it.
    function checkBareHero(uint256 id) internal view {
        if (LibLedger.kindOf(id) != LibLedger.KIND_HERO) return;
        uint256 heroId = LibLedger.subOf(id);
        if (heroId == 0 || !LibKdHero.exists(heroId)) return; // a collection key, or no Kingdom
        uint256[7] storage gear = LibKdHero.s().heroes[heroId].gear;
        for (uint256 i; i < 7; ++i) {
            if (gear[i] != 0) revert NftPoolHeroNotBare(heroId);
        }
        if (LibKdMonster.s().stake[heroId] != 0) revert NftPoolHeroNotBare(heroId);
    }

    function checkFee(NftPoolType poolType, uint256 feeBps) internal pure {
        if (poolType == NftPoolType.TRADE ? feeBps > MAX_FEE_BPS : feeBps != 0) revert NftPoolInvalidFee(feeBps);
    }

    // ---------------------------------------------------------------
    // custody index (the original `NFTPool`, made diamond-wide)
    // ---------------------------------------------------------------

    function addHeld(Storage storage st, uint256 poolId, uint256 id) internal {
        Pool storage p = st.pools[poolId];
        p.heldIds.push(id);
        st.heldIndex[id] = p.heldIds.length;
        st.poolOfToken[id] = poolId;
    }

    function removeHeld(Storage storage st, uint256 poolId, uint256 id) internal {
        if (st.poolOfToken[id] != poolId) revert NftPoolNotHeld(poolId, id);
        uint256[] storage list = st.pools[poolId].heldIds;
        uint256 index = st.heldIndex[id] - 1;
        uint256 last = list[list.length - 1];
        if (last != id) {
            list[index] = last;
            st.heldIndex[last] = index + 1;
        }
        list.pop();
        delete st.heldIndex[id];
        delete st.poolOfToken[id];
    }

    function addOwned(Storage storage st, address owner, uint256 poolId) internal {
        st.poolsOf[owner].push(poolId);
        st.ownerIndex[poolId] = st.poolsOf[owner].length;
    }

    function removeOwned(Storage storage st, address owner, uint256 poolId) internal {
        uint256[] storage list = st.poolsOf[owner];
        uint256 index = st.ownerIndex[poolId] - 1;
        uint256 last = list[list.length - 1];
        if (last != poolId) {
            list[index] = last;
            st.ownerIndex[last] = index + 1;
        }
        list.pop();
        delete st.ownerIndex[poolId];
    }

    /// @notice When the pool owner may next withdraw (0 = now).
    /// @dev Ported from the original `NFTPool` (no cooldown before the
    ///      first swap or while the pool is paused).
    function withdrawReadyAt(Pool storage p) internal view returns (uint256) {
        if (p.lastSwapAt == 0 || p.paused) return 0;
        return p.lastSwapAt + WITHDRAW_COOLDOWN + 1;
    }

    function poolView(uint256 poolId) internal view returns (NftPoolView memory v) {
        Pool storage p = pool(poolId);
        v.id = poolId;
        v.collection = p.collection;
        v.owner = p.owner;
        v.creator = p.creator;
        v.poolType = p.poolType;
        v.curve = p.curve;
        v.paused = p.paused;
        v.spotPrice = p.spotPrice;
        v.delta = p.delta;
        v.feeBps = p.feeBps;
        v.protocolFeeBps = p.protocolFeeBps;
        v.ethBalance = p.ethBalance;
        v.lpFees = p.lpFees;
        v.heldCount = p.heldIds.length;
        v.lastSwapAt = p.lastSwapAt;
        v.lastWithdrawAt = p.lastWithdrawAt;
        v.withdrawReadyAt = withdrawReadyAt(p);
        v.createdAt = p.createdAt;
    }
}
