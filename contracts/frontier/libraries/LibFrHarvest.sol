// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../../ledger/LibLedger.sol";
import {LibGuard} from "../../libraries/LibGuard.sol";
import {LibDiamond} from "../../libraries/LibDiamond.sol";
import {LibSendFarm, ITgFarmEvents} from "../../farms/libraries/LibSendFarm.sol";

// ---------------------------------------------------------------------------
// Errors of the harvest module (the Harvest Silo).
// ---------------------------------------------------------------------------

error HarvestAlreadyInitialized();
error HarvestNoSuchSilo(uint256 siloId);
/// @notice The silo is retired: it takes no deposits and plants nothing.
error HarvestSiloInactive(uint256 siloId);
/// @notice No farm has this id.
error HarvestNoSuchFarm(uint256 farmId);
/// @notice A silo only plants the AMM's SEND/ETH LP shares.
error HarvestNotSendEthFarm(uint256 farmId, uint256 lpId);
/// @notice The AMM has no SEND/ETH pool yet.
error HarvestNoPool();
/// @notice Farm `farmId` already has silo `siloId`.
error HarvestFarmHasSilo(uint256 farmId, uint256 siloId);
error HarvestTooManySilos(uint256 max);
error HarvestZeroAmount();
/// @notice Deposits are at least `minimum` LP units.
error HarvestDepositTooSmall(uint256 amount, uint256 minimum);
/// @notice The deposit is too small to be worth one share.
error HarvestZeroShares();
error HarvestInsufficientShares(uint256 balance, uint256 needed);
/// @notice Less than `minimum` SEND to re-pool: let it grow first.
error HarvestTooSmall(uint256 amount, uint256 minimum);
/// @notice The TWAP cannot price the pool right now, so only the owner and
///         its keepers may harvest (with their own minimums).
error HarvestKeeperOnly(address caller);
/// @notice The pool's price is too far from its TWAP: someone moved it.
error HarvestPriceOff(uint256 spotOut, uint256 twapOut);
/// @notice The re-pooling minted fewer LP shares than asked.
error HarvestLpBelowMinimum(uint256 lp, uint256 minimum);
error HarvestFeeTooHigh(uint256 bps, uint256 max);
error HarvestCallerRewardTooHigh(uint256 bps, uint256 max);
error HarvestSlippageOutOfRange(uint256 bps, uint256 min, uint256 max);
error HarvestTwapPeriodOutOfRange(uint256 period, uint256 min, uint256 max);
error HarvestZeroAddress();
error HarvestTooManyKeepers(uint256 max);
/// @notice The escrow holds nothing of `id` beyond what the silos owe.
error HarvestNothingToSweep(uint256 id);
/// @notice Nothing staked or idle to move.
error HarvestNothingToMove(uint256 siloId);

/// @notice Events of the harvest module.
interface IHarvestEvents {
    event HarvestSiloOpened(uint256 indexed siloId, uint256 indexed farmId, uint256 lpId, uint256 shareId);
    event HarvestSiloActiveSet(uint256 indexed siloId, bool active);
    /// @notice `sendIn` and `ethIn` buy the new shares their part of the SEND
    ///         and ETH already waiting to be pooled, at par.
    event HarvestDeposited(
        address indexed account, uint256 indexed siloId, uint256 lp, uint256 sendIn, uint256 ethIn, uint256 shares
    );
    event HarvestWithdrawn(
        address indexed account, uint256 indexed siloId, uint256 shares, uint256 lp, uint256 sendOut, uint256 ethOut
    );
    /// @notice The farm's SEND reached the silo: `fee` to the treasury, `tip`
    ///         into the jar for whoever runs the next harvest, the rest held
    ///         for the shares until a harvest pools it.
    event HarvestCollected(uint256 indexed siloId, uint256 paid, uint256 fee, uint256 tip);
    event HarvestStrandedSwept(uint256 indexed id, address indexed to, uint256 amount);
    event HarvestPlanted(uint256 indexed siloId, uint256 lp);
    event HarvestUnplanted(uint256 indexed siloId, uint256 lp);
    event HarvestRun(
        address indexed caller,
        uint256 indexed siloId,
        uint256 harvested,
        uint256 fee,
        uint256 callerReward,
        uint256 swappedSend,
        uint256 ethOut,
        uint256 lpMinted,
        bool twapPriced
    );
    event HarvestFeeSet(uint256 oldBps, uint256 newBps);
    event HarvestCallerRewardSet(uint256 oldBps, uint256 newBps);
    event HarvestSlippageSet(uint256 oldBps, uint256 newBps);
    event HarvestTwapPeriodSet(uint256 oldPeriod, uint256 newPeriod);
    event HarvestKeeperSet(address indexed keeper, bool allowed);
}

/// @notice Everything the game shows about one silo.
struct HarvestSiloView {
    uint256 id;
    uint256 farmId;
    uint256 lpId;
    uint256 poolId;
    uint256 shareId; // ledger id of the silo's shares (kind LP)
    bool active;
    uint256 totalShares;
    uint256 totalAssets; // LP: staked + idle
    uint256 staked; // LP planted in the farm
    uint256 idle; // LP waiting in the silo (below the farm's minimum, or the farm is closed)
    uint256 sendHeld; // SEND held for the shares, waiting for a harvest to pool it
    uint256 ethHeld; // ETH held for the shares, waiting for a harvest to pool it
    uint256 tipJar; // SEND for whoever runs the next harvest
    uint256 pending; // SEND the farm owes the silo now
    uint256 lpPerShareE18; // LP one share redeems for, x1e18
    uint256 harvests;
    uint256 totalHarvested;
    uint256 totalFees;
    uint256 totalCallerRewards;
    uint256 totalCompounded; // LP minted by harvests
    uint256 lastHarvest;
    uint256 createdAt;
}

/// @notice What `harvestRun` would do now.
struct HarvestPreview {
    uint256 pending; // SEND the farm owes the silo now
    uint256 fee; // of it, to the treasury
    uint256 callerReward; // to whoever runs it: the tip jar plus the tip on `pending`
    uint256 toPool; // SEND pooled: what the shares hold plus `pending` less fee and tip
    uint256 swapSend; // SEND swapped to ETH first
    bool twapOk; // the TWAP prices the pool
    uint256 twapOut; // ETH the TWAP gives for swapSend
    uint256 spotOut; // ETH the pool's spot price gives for swapSend
    uint256 minEthOut; // the floor the silo enforces on the swap
    bool priceOk; // spot within the slippage band of the TWAP
    bool keeperOnly; // no TWAP: only the owner and keepers may run it
    bool canRun; // enough to harvest and the price is sane (ignoring who calls)
}

struct HarvestAccountView {
    uint256 siloId;
    uint256 shares;
    uint256 lp; // LP the shares redeem for now
    uint256 send; // SEND they redeem for now (their part of what waits to be pooled, the farm's owed SEND included)
    uint256 eth; // ETH they redeem for now
}

/// @notice What a deposit or a withdrawal of a given size moves now.
struct HarvestQuote {
    uint256 shares;
    uint256 lp;
    uint256 send; // SEND paid in (deposit) or out (withdrawal)
    uint256 eth; // ETH paid in (deposit) or out (withdrawal)
}

struct HarvestConfig {
    uint256 feeBps;
    uint256 callerRewardBps;
    uint256 slippageBps;
    uint256 twapPeriod;
    uint256 maxFeeBps;
    uint256 maxCallerRewardBps;
    uint256 minSlippageBps;
    uint256 maxSlippageBps;
    uint256 minTwapPeriod;
    uint256 maxTwapPeriod;
    uint256 minHarvest;
    uint256 minDeposit;
    uint256 farmMinStake;
    uint256 siloCount;
    address treasury;
    address escrow;
}

/// @dev The TWAP reading the silo makes through the diamond.
interface IHarvestTwap {
    function twapTryConsult(uint256 poolId, uint256 tokenIn, uint256 amountIn, uint256 period)
        external
        view
        returns (uint256 amountOut, uint8 status);
}

/**
 * @title LibFrHarvest
 * @notice Storage and helpers of the Harvest Silo: an auto-compounder over
 *         the LP farms. Depositors hand in SEND/ETH LP shares and get silo
 *         shares (a ledger id of kind LP); the silo plants the LP in its farm,
 *         and each harvest swaps about half of the SEND the farm paid to ETH
 *         on the AMM, re-pools both into LP and plants that too. A share
 *         therefore redeems for more LP over time.
 *
 *         A share is a pro-rata claim on everything the silo holds for its
 *         shareholders: the LP (planted and idle) AND the SEND and ETH waiting
 *         to be pooled. Every deposit, withdrawal and harvest first collects
 *         what the farm owes (`collect`), so SEND always belongs to the shares
 *         that earned it: a withdrawal pays its part of the waiting SEND and
 *         ETH with its LP, and a deposit buys its part of them at par (SEND
 *         for SEND, ETH for ETH) on top of its LP. No price is needed to value
 *         a share, so nobody can buy into a day of farming just before the
 *         harvest that pools it, and nobody forfeits it by leaving before one.
 *         The owner's fee and the next harvester's tip are taken from the
 *         farm's SEND as it arrives.
 * @dev    The farm is driven through `LibSendFarm`'s internal functions with the
 *         silo's own escrow as the farm account, under the farm module's lock
 *         and honouring its pause, exactly as `farmStake`, `farmWithdraw` and
 *         `farmClaim` act for a caller. An external self-call would stake as
 *         the diamond's own account, which every module's self-calls share.
 *         The AMM is used the way the AMM documents it, by an external
 *         self-call after moving the tokens to the diamond's own account.
 */
library LibFrHarvest {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.frontier.harvest")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0x58b8c8a96ea52de551ba3d481e98b72c147b200822bb80ed8f30692fe47c1900;

    bytes32 internal constant MODULE = "frontier.harvest";

    uint256 internal constant BPS = 10_000;
    /// @dev The owner's fee on harvested SEND: 3% by default, 10% at most.
    uint256 internal constant DEFAULT_FEE_BPS = 300;
    uint256 internal constant MAX_FEE_BPS = 1_000;
    /// @dev Whoever runs a harvest keeps 0.5% of it (1% at most).
    uint256 internal constant DEFAULT_CALLER_REWARD_BPS = 50;
    uint256 internal constant MAX_CALLER_REWARD_BPS = 100;
    /// @dev How far the swap may land from the TWAP, and how far the pool's
    ///      spot may stray from it: 3% by default, 0.1% to 10%.
    uint256 internal constant DEFAULT_SLIPPAGE_BPS = 300;
    uint256 internal constant MIN_SLIPPAGE_BPS = 10;
    uint256 internal constant MAX_SLIPPAGE_BPS = 1_000;
    /// @dev The TWAP window: 30 minutes by default, 15 minutes to 12 hours.
    uint256 internal constant DEFAULT_TWAP_PERIOD = 30 minutes;
    uint256 internal constant MIN_TWAP_PERIOD = 15 minutes;
    uint256 internal constant MAX_TWAP_PERIOD = 12 hours;
    /// @dev Less SEND than this (about 0.000076 ETH) is not worth re-pooling.
    uint256 internal constant MIN_HARVEST = 1_000e18;
    /// @dev Smallest deposit, in LP units (a SEND/ETH LP share is about
    ///      3.6e21 units per ETH a side at 13.2M SEND per ETH).
    uint256 internal constant MIN_DEPOSIT = 1e18;
    /// @dev One silo per farm, and the farm module holds at most 50 farms.
    uint256 internal constant MAX_SILOS = 50;
    /// @dev Keepers the owner may list at once.
    uint256 internal constant MAX_KEEPERS = 20;
    /// @dev Silo share ids are kind-LP ledger ids with this tag above the silo
    ///      id, far above any AMM pool id.
    uint256 internal constant SHARE_SUB_TAG = uint256(0xe2b86399e5341d73cc9f22e96628f7a5) << 64;

    struct Silo {
        uint256 farmId;
        uint256 lpId;
        uint256 poolId;
        bool active;
        uint64 createdAt;
        uint64 lastHarvest;
        uint256 totalShares;
        uint256 staked;
        uint256 idle;
        uint256 sendHeld;
        uint256 ethHeld;
        uint256 harvests;
        uint256 totalHarvested;
        uint256 totalFees;
        uint256 totalCallerRewards;
        uint256 totalCompounded;
        uint256 tipJar;
    }

    /// @custom:storage-location erc7201:send.frontier.harvest
    struct Storage {
        bool initialized;
        uint256 feeBps;
        uint256 callerRewardBps;
        uint256 slippageBps;
        uint256 twapPeriod;
        uint256 siloCount;
        mapping(uint256 => Silo) silos;
        mapping(uint256 => uint256) siloOfFarm;
        mapping(address => bool) keepers;
        address[] keeperList;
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

    function shareId(uint256 siloId) internal pure returns (uint256) {
        return LibLedger.makeId(LibLedger.KIND_LP, SHARE_SUB_TAG | siloId);
    }

    function silo(uint256 siloId) internal view returns (Silo storage sl) {
        Storage storage st = s();
        if (siloId == 0 || siloId > st.siloCount) revert HarvestNoSuchSilo(siloId);
        sl = st.silos[siloId];
    }

    function totalAssets(Silo storage sl) internal view returns (uint256) {
        return sl.staked + sl.idle;
    }

    function isKeeper(address account) internal view returns (bool) {
        return s().keepers[account] || account == LibDiamond.contractOwner();
    }

    // ------------------------------------------------------------------
    // the farm (run under the farm module's lock)
    // ------------------------------------------------------------------

    /// @notice Whether idle LP can be planted now: the silo and its farm are
    ///         open, the farm module is not paused, and the farm's minimum is met.
    function canPlant(Silo storage sl) internal view returns (bool) {
        if (!sl.active || sl.idle < LibSendFarm.minStake()) return false;
        if (LibGuard.s().paused[LibSendFarm.MODULE] || LibGuard.s().paused[MODULE]) return false;
        return LibSendFarm.s().farms[sl.farmId].active;
    }

    /// @notice Plants every idle LP share in the farm when it can; returns how many.
    function plant(uint256 siloId, Silo storage sl) internal returns (uint256 amount) {
        if (!canPlant(sl)) return 0;
        amount = sl.idle;
        LibGuard.enter(LibSendFarm.MODULE);
        uint256 farmId = sl.farmId;
        LibSendFarm.Storage storage fs = LibSendFarm.s();
        LibSendFarm.Farm storage f = fs.farms[farmId];
        address esc = escrow();
        LibSendFarm.accrueFull(fs, farmId);
        LibSendFarm.settle(f, esc);
        uint256 eff = LibSendFarm.setRaw(f, farmId, esc, f.stakes[esc].raw + amount);
        LibLedger.move(esc, LibSendFarm.escrow(), f.lpId, amount);
        LibGuard.exit(LibSendFarm.MODULE);
        sl.idle = 0;
        sl.staked += amount;
        emit ITgFarmEvents.FarmStaked(esc, farmId, amount, eff);
        emit IHarvestEvents.HarvestPlanted(siloId, amount);
    }

    /// @notice Takes `amount` LP out of the farm back to idle (rewards stay owed).
    function unplant(uint256 siloId, Silo storage sl, uint256 amount) internal {
        if (amount == 0) return;
        LibGuard.enter(LibSendFarm.MODULE);
        uint256 farmId = sl.farmId;
        LibSendFarm.Storage storage fs = LibSendFarm.s();
        LibSendFarm.Farm storage f = fs.farms[farmId];
        address esc = escrow();
        LibSendFarm.accrueFull(fs, farmId);
        LibSendFarm.settle(f, esc);
        LibSendFarm.setRaw(f, farmId, esc, f.stakes[esc].raw - amount);
        LibLedger.move(LibSendFarm.escrow(), esc, f.lpId, amount);
        LibGuard.exit(LibSendFarm.MODULE);
        sl.staked -= amount;
        sl.idle += amount;
        emit ITgFarmEvents.FarmWithdrawn(esc, farmId, amount);
        emit IHarvestEvents.HarvestUnplanted(siloId, amount);
    }

    /// @notice Collects the SEND the farm owes the silo into its escrow and
    ///         books it at once: the owner's fee to the treasury, the tip into
    ///         the jar, the rest held for the shares that exist now. Every
    ///         deposit, withdrawal and harvest calls it first, so the farm's
    ///         SEND always belongs to the shares that earned it.
    function collect(uint256 siloId, Silo storage sl) internal returns (uint256 paid) {
        LibGuard.enter(LibSendFarm.MODULE);
        uint256 farmId = sl.farmId;
        LibSendFarm.Storage storage fs = LibSendFarm.s();
        LibSendFarm.Farm storage f = fs.farms[farmId];
        address esc = escrow();
        LibSendFarm.accrueFull(fs, farmId);
        LibSendFarm.settle(f, esc);
        paid = LibSendFarm.pay(fs, f, farmId, esc);
        LibGuard.exit(LibSendFarm.MODULE);
        if (paid == 0) return 0;
        Storage storage st = s();
        uint256 fee = (paid * st.feeBps) / BPS;
        uint256 tip = (paid * st.callerRewardBps) / BPS;
        sl.sendHeld += paid - fee - tip;
        sl.tipJar += tip;
        sl.totalHarvested += paid;
        sl.totalFees += fee;
        if (fee != 0) LibLedger.move(esc, LibGuard.treasury(), LibLedger.SEND, fee);
        emit IHarvestEvents.HarvestCollected(siloId, paid, fee, tip);
    }

    /// @notice Rounds `a * b / d` up.
    function mulDivUp(uint256 a, uint256 b, uint256 d) internal pure returns (uint256) {
        uint256 x = a * b;
        return x == 0 ? 0 : (x - 1) / d + 1;
    }

    // ------------------------------------------------------------------
    // prices
    // ------------------------------------------------------------------

    /// @notice ETH the TWAP gives for `amountIn` SEND, if the TWAP answers.
    function twapOut(uint256 poolId, uint256 amountIn, uint256 period) internal view returns (bool ok, uint256 out) {
        if (amountIn == 0) return (false, 0);
        try IHarvestTwap(address(this)).twapTryConsult(poolId, LibLedger.SEND, amountIn, period) returns (
            uint256 amountOut, uint8 status
        ) {
            ok = status == 0 && amountOut != 0;
            out = ok ? amountOut : 0;
        } catch {
            ok = false;
        }
    }

    /// @notice Whether `spot` lies within `bps` of `twap`.
    function within(uint256 spot, uint256 twap, uint256 bps) internal pure returns (bool) {
        uint256 diff = spot > twap ? spot - twap : twap - spot;
        return diff * BPS <= twap * bps;
    }
}
