// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../../ledger/LibLedger.sol";
import {LibDiamond} from "../../libraries/LibDiamond.sol";
import {LibSendMath} from "../../farms/libraries/LibSendMath.sol";

/// @notice One lending pool, with its interest already brought up to now.
struct LendingPoolView {
    uint256 asset; // what the pool lends: ledger ETH (1) or SEND (2)
    uint256 collateralAsset; // what its borrowers post: the other one
    uint256 cash; // the pool's asset in the escrow, not lent out (reserves included)
    uint256 totalDebt; // what borrowers owe, interest included
    uint256 totalAssets; // what the lenders own: cash + debt − reserves
    uint256 totalShares;
    uint256 reserves; // the treasury's cut of the interest
    uint256 available; // what can be borrowed or withdrawn now: cash − reserves
    uint256 borrowIndex; // 1e27 at the start; debt grows with it
    uint256 utilizationBps;
    uint256 borrowAprBps;
    uint256 supplyAprBps;
    uint256 totalCollateral; // collateral posted by this pool's borrowers
    uint256 badDebt; // debt written off after liquidations left nothing to seize
    uint256 interestEarned; // all interest ever accrued
    uint256 lastAccrual;
    uint256 ltvBps;
    uint256 liqThresholdBps;
    uint256 liqBonusBps;
    uint256 baseAprBps;
    uint256 slopeAprBps;
    uint256 reserveFactorBps;
    uint256 supplyCap;
    uint256 borrowCap;
    uint256 borrowerCount;
    uint256 minAmount;
}

/// @notice One borrower's position in one pool, valued at the oracle price.
struct LendingPositionView {
    uint256 asset;
    address account;
    uint256 collateral; // of the pool's collateral asset
    uint256 debt; // of the pool's asset, interest included
    bool priceOk; // false: the oracle cannot answer, and every value below is 0
    uint256 price; // the TWAP: wei of ETH per 1,000,000 SEND
    uint256 collateralValue; // in wei of ETH, at the TWAP
    uint256 debtValue; // in wei of ETH, at the TWAP
    uint256 healthFactor; // 1e18 is the liquidation line; type(uint256).max with no debt
    bool liquidatable;
    uint256 borrowPrice; // the price borrowing is judged at (the worse of spot and TWAP for the borrower)
    uint256 maxBorrow; // more of the pool's asset it could borrow now
    uint256 maxWithdraw; // collateral that could come out now
    uint256 liquidationPrice; // the TWAP at which it becomes liquidatable (0 with no debt)
}

/// @notice The SEND/ETH price the credit union reads (never reverts).
struct LendingPriceView {
    uint256 ammPoolId; // 0: there is no SEND/ETH pool (or no market module)
    uint256 twap; // wei of ETH per 1,000,000 SEND over the last 30 minutes (0 if unavailable)
    uint8 twapStatus; // the oracle's status: 0 ok; 253 no pool; 254 no market; 255 no oracle module
    uint256 spot; // the pool's price now, same unit (0 if empty)
    bool ok;
}

/// @notice The sequencer beacon as the credit union sees it.
struct LendingGateView {
    bool installed; // false: no beacon in the diamond, so nothing waits
    bool ok;
    uint8 reason; // 0 ok, 1 down, 2 inside the grace period
    uint256 readyAt;
}

/// @notice What liquidating a position now would do.
struct LendingLiquidationQuote {
    bool liquidatable;
    uint256 healthFactor;
    uint256 debt; // the borrower's debt now
    uint256 price; // the TWAP it is judged at
    uint256 maxRepay; // the close factor's limit
    uint256 repay; // what the liquidator pays (after any cap by the collateral)
    uint256 seize; // the collateral the liquidator receives, bonus included
    uint256 badDebt; // debt written off if the collateral runs out
}

struct LendingConfigView {
    uint256 priceUnit;
    uint256 twapPeriod;
    uint256 maxLtvBps;
    uint256 maxLiqThresholdBps;
    uint256 minLiqBonusBps;
    uint256 maxLiqBonusBps;
    uint256 maxBaseAprBps;
    uint256 maxSlopeAprBps;
    uint256 maxAprBps;
    uint256 maxReserveFactorBps;
    uint256 closeFactorBps;
    uint256 fullCloseHealth;
    uint256 minAmountEth;
    uint256 minAmountSend;
    uint256 capFloorEth;
    uint256 capCeilingEth;
    uint256 capFloorSend;
    uint256 capCeilingSend;
    address escrow;
}

error LendingAlreadyInitialized();
/// @notice Pools are keyed by what they lend: ledger ETH (1) or SEND (2).
error LendingUnknownPool(uint256 asset);
error LendingZeroAmount();
error LendingZeroAddress();
/// @notice Supplies and borrows are at least 0.001 ETH or 10,000 SEND.
error LendingBelowMinimum(uint256 amount, uint256 minimum);
error LendingSupplyCapExceeded(uint256 total, uint256 cap);
error LendingBorrowCapExceeded(uint256 total, uint256 cap);
/// @notice The pool has less of its asset free (cash − reserves) than that.
error LendingInsufficientLiquidity(uint256 available, uint256 needed);
error LendingInsufficientShares(uint256 shares, uint256 needed);
/// @notice Bad debt has wiped out the lenders' assets; the pool takes no new supply.
error LendingPoolInsolvent(uint256 asset);
error LendingInsufficientCollateral(uint256 collateral, uint256 needed);
/// @notice After this the debt would be worth more than the collateral × LTV.
error LendingExceedsLtv(uint256 debtValue, uint256 maxDebtValue);
error LendingNoDebt(address borrower);
/// @notice The position is above the liquidation line (health factor ≥ 1e18).
error LendingHealthy(uint256 healthFactor);
/// @notice A liquidation repays at most the close factor's share of the debt.
error LendingRepayTooLarge(uint256 repay, uint256 maxRepay);
/// @notice The SEND/ETH price is not available (see `LendingPriceView.twapStatus`).
error LendingOracleUnavailable(uint8 status);
/// @notice The sequencer beacon says wait: down (1) or inside its grace period (2).
error LendingSequencerNotReady(uint8 reason, uint256 readyAt);
error LendingRiskOutOfRange(uint256 ltvBps, uint256 liqThresholdBps, uint256 liqBonusBps);
error LendingRatesOutOfRange(uint256 baseAprBps, uint256 slopeAprBps, uint256 reserveFactorBps);
error LendingCapOutOfRange(uint256 cap, uint256 floor, uint256 ceiling);
error LendingReservesTooLow(uint256 reserves, uint256 cash, uint256 amount);
error LendingNothingToSweep();

/// @notice Events of the credit union.
interface ILendingEvents {
    event LendingAccrued(uint256 indexed asset, uint256 interest, uint256 toReserves, uint256 borrowIndex);
    event LendingSupplied(uint256 indexed asset, address indexed lender, uint256 amount, uint256 shares);
    event LendingWithdrawn(uint256 indexed asset, address indexed lender, uint256 amount, uint256 shares);
    event LendingCollateralDeposited(uint256 indexed asset, address indexed borrower, uint256 amount);
    event LendingCollateralWithdrawn(uint256 indexed asset, address indexed borrower, uint256 amount);
    event LendingBorrowed(uint256 indexed asset, address indexed borrower, uint256 amount, uint256 debt);
    event LendingRepaid(uint256 indexed asset, address indexed payer, address indexed borrower, uint256 amount, uint256 debt);
    event LendingLiquidated(
        uint256 indexed asset, address indexed liquidator, address indexed borrower, uint256 repaid, uint256 seized, uint256 price
    );
    event LendingBadDebt(uint256 indexed asset, address indexed borrower, uint256 amount, uint256 fromReserves);
    event LendingRiskSet(uint256 indexed asset, uint256 ltvBps, uint256 liqThresholdBps, uint256 liqBonusBps);
    event LendingRatesSet(uint256 indexed asset, uint256 baseAprBps, uint256 slopeAprBps, uint256 reserveFactorBps);
    event LendingCapsSet(uint256 indexed asset, uint256 supplyCap, uint256 borrowCap);
    event LendingReservesWithdrawn(uint256 indexed asset, address indexed to, uint256 amount);
    event LendingStrandedSwept(uint256 indexed id, address indexed to, uint256 amount);
}

/// @dev The three self-calls the credit union makes: the market's pool and
///      reserves, the oracle's averaged price, and the sequencer beacon.
interface ILendingAmm {
    function ammPoolOf(uint256 tokenA, uint256 tokenB) external view returns (uint256 poolId);
    function ammReserves(uint256 poolId)
        external
        view
        returns (uint256 token0, uint256 token1, uint256 reserve0, uint256 reserve1);
}

interface ILendingTwap {
    function twapTryConsult(uint256 poolId, uint256 tokenIn, uint256 amountIn, uint256 period)
        external
        view
        returns (uint256 amountOut, uint8 status);
}

interface ILendingSequencer {
    function sequencerIsUp() external view returns (bool ok, uint8 reason, uint256 readyAt);
}

/**
 * @title LibFrLending
 * @notice State and maths of the credit union: two pools, one lending ETH
 *         against SEND collateral and one lending SEND against ETH
 *         collateral, with interest by a borrow index, lender shares,
 *         health factors at the oracle price, liquidations with a bonus,
 *         and bad debt written off against reserves first.
 * @dev    Books, per pool `A` (collateral `C`, the other currency):
 *           - `cash`: A in the escrow, not lent out; reserves are a claim on it;
 *           - debt: `totalScaledDebt × borrowIndex / 1e27`, rounded down for
 *             the pool's total, up for each borrower, so the pool is always
 *             owed at least what it counts;
 *           - lenders own `cash + totalDebt − reserves`, in shares;
 *           - `totalCollateral`: C posted by A's borrowers.
 *         The escrow holds exactly `pools[ETH].cash + pools[SEND].totalCollateral`
 *         of ETH and `pools[SEND].cash + pools[ETH].totalCollateral` of SEND
 *         (`held`); anything above that is stranded and sweepable.
 *
 *         Every rounding goes the pool's way: debt and the index round up,
 *         shares minted and assets paid out round down, shares burned and
 *         repayments asked round up, collateral seized rounds down.
 *
 *         Prices are wei of ETH per 1,000,000 SEND (`PRICE_UNIT` = 1e24),
 *         from the oracle module's 30-minute average of the SEND/ETH pool.
 *         Liquidations use that average alone, so one trade cannot push a
 *         position over the line. Borrowing and taking collateral out use
 *         whichever of the average and the pool's spot price is worse for
 *         the borrower, so a stale average cannot be borrowed against.
 */
library LibFrLending {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.frontier.lending")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0x39797fc3c4725e7a36f18ccbba66332d922cd70ba698f3c53269618633fdf200;

    bytes32 internal constant MODULE = "frontier.lending";

    uint256 internal constant BPS = 10_000;
    uint256 internal constant RAY = 1e27;
    uint256 internal constant YEAR = 365 days;
    uint256 internal constant ONE = 1e18; // health factor 1.0

    /// @dev Prices are quoted per 1,000,000 SEND (~0.076 ETH at 13.2M SEND per ETH): 17 digits of precision.
    uint256 internal constant PRICE_UNIT = 1e24;
    uint256 internal constant TWAP_PERIOD = 30 minutes;

    // owner bounds
    uint256 internal constant MAX_LTV_BPS = 8_000;
    uint256 internal constant MAX_LIQ_THRESHOLD_BPS = 9_000;
    uint256 internal constant MIN_LIQ_BONUS_BPS = 100;
    uint256 internal constant MAX_LIQ_BONUS_BPS = 1_500;
    uint256 internal constant MAX_BASE_APR_BPS = 5_000;
    uint256 internal constant MAX_SLOPE_APR_BPS = 50_000;
    uint256 internal constant MAX_APR_BPS = 50_000; // base + slope: 500% at full use
    uint256 internal constant MAX_RESERVE_FACTOR_BPS = 1_000;

    // liquidations
    uint256 internal constant CLOSE_FACTOR_BPS = 5_000; // half the debt per liquidation…
    uint256 internal constant FULL_CLOSE_HEALTH = 0.95e18; // …or all of it below 0.95, or for a small debt

    // amounts: SEND mirrors ETH at 10,000,000 SEND per ETH
    uint256 internal constant MIN_AMOUNT_ETH = 0.001 ether;
    uint256 internal constant MIN_AMOUNT_SEND = 10_000e18;
    uint256 internal constant CAP_FLOOR_ETH = 0.01 ether;
    uint256 internal constant CAP_FLOOR_SEND = 100_000e18;
    uint256 internal constant CAP_CEILING_ETH = 100_000 ether;
    uint256 internal constant CAP_CEILING_SEND = 10_000_000_000e18; // $SEND's whole supply
    uint256 internal constant DEFAULT_CAP_ETH = 100 ether;
    uint256 internal constant DEFAULT_CAP_SEND = 1_000_000_000e18;

    // defaults: ETH lent against SEND (a volatile coin) is held tighter
    uint16 internal constant ETH_POOL_LTV_BPS = 5_000;
    uint16 internal constant ETH_POOL_LIQ_THRESHOLD_BPS = 6_500;
    uint16 internal constant ETH_POOL_LIQ_BONUS_BPS = 1_000;
    uint16 internal constant SEND_POOL_LTV_BPS = 7_000;
    uint16 internal constant SEND_POOL_LIQ_THRESHOLD_BPS = 8_000;
    uint16 internal constant SEND_POOL_LIQ_BONUS_BPS = 500;
    uint32 internal constant DEFAULT_BASE_APR_BPS = 200;
    uint32 internal constant DEFAULT_SLOPE_APR_BPS = 2_000;
    uint16 internal constant DEFAULT_RESERVE_FACTOR_BPS = 500;

    // price statuses beyond the oracle's own
    uint8 internal constant PRICE_NO_POOL = 253;
    uint8 internal constant PRICE_NO_MARKET = 254;
    uint8 internal constant PRICE_NO_ORACLE = 255;

    struct Pool {
        uint256 cash;
        uint256 totalShares;
        uint256 totalScaledDebt;
        uint256 borrowIndex;
        uint256 reserves;
        uint256 lastAccrual;
        uint256 totalCollateral;
        uint256 badDebt;
        uint256 interestEarned;
        uint256 supplyCap;
        uint256 borrowCap;
        uint16 ltvBps;
        uint16 liqThresholdBps;
        uint16 liqBonusBps;
        uint16 reserveFactorBps;
        uint32 baseAprBps;
        uint32 slopeAprBps;
    }

    struct Position {
        uint256 collateral;
        uint256 scaledDebt;
    }

    /// @custom:storage-location erc7201:send.frontier.lending
    struct Storage {
        bool initialized;
        mapping(uint256 => Pool) pools; // by the asset lent
        mapping(uint256 => mapping(address => uint256)) shares;
        mapping(uint256 => mapping(address => Position)) positions;
        mapping(uint256 => address[]) borrowers; // accounts with collateral or debt, per pool
        mapping(uint256 => mapping(address => uint256)) borrowerSlot; // index + 1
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

    function pool(uint256 asset) internal view returns (Pool storage p) {
        if (asset != LibLedger.ETH && asset != LibLedger.SEND) revert LendingUnknownPool(asset);
        p = s().pools[asset];
    }

    function other(uint256 asset) internal pure returns (uint256) {
        return asset == LibLedger.ETH ? LibLedger.SEND : LibLedger.ETH;
    }

    function minAmount(uint256 asset) internal pure returns (uint256) {
        return asset == LibLedger.ETH ? MIN_AMOUNT_ETH : MIN_AMOUNT_SEND;
    }

    /// @dev What the escrow should hold of `id`.
    function held(uint256 id) internal view returns (uint256) {
        if (id != LibLedger.ETH && id != LibLedger.SEND) return 0;
        Storage storage st = s();
        return st.pools[id].cash + st.pools[other(id)].totalCollateral;
    }

    // ------------------------------------------------------------------
    // maths
    // ------------------------------------------------------------------

    function mulDivUp(uint256 x, uint256 y, uint256 d) internal pure returns (uint256 r) {
        r = LibSendMath.mulDiv(x, y, d);
        if (mulmod(x, y, d) != 0) r += 1;
    }

    function totalDebt(Pool storage p, uint256 index) internal view returns (uint256) {
        return LibSendMath.mulDiv(p.totalScaledDebt, index, RAY);
    }

    function debtOf(Position storage pos, uint256 index) internal view returns (uint256) {
        return mulDivUp(pos.scaledDebt, index, RAY);
    }

    /// @dev What the lenders own: cash + debt − reserves (never below 0).
    function lenderAssets(Pool storage p, uint256 debt, uint256 reserves) internal view returns (uint256) {
        uint256 gross = p.cash + debt;
        return gross > reserves ? gross - reserves : 0;
    }

    function available(Pool storage p, uint256 reserves) internal view returns (uint256) {
        return p.cash > reserves ? p.cash - reserves : 0;
    }

    function utilizationBps(Pool storage p, uint256 debt, uint256 reserves) internal view returns (uint256) {
        if (debt == 0) return 0;
        uint256 base = lenderAssets(p, debt, reserves);
        if (base <= debt) return BPS;
        return (debt * BPS) / base;
    }

    /// @dev The yearly borrow rate: base + slope × utilization.
    function borrowAprBps(Pool storage p, uint256 debt, uint256 reserves) internal view returns (uint256) {
        return p.baseAprBps + (uint256(p.slopeAprBps) * utilizationBps(p, debt, reserves)) / BPS;
    }

    /// @dev The pool's index, reserves and interest as of now, without writing.
    function grown(Pool storage p) internal view returns (uint256 index, uint256 reserves, uint256 interest) {
        index = p.borrowIndex;
        reserves = p.reserves;
        uint256 dt = block.timestamp - p.lastAccrual;
        if (dt == 0 || p.totalScaledDebt == 0) return (index, reserves, 0);
        uint256 debt = totalDebt(p, index);
        uint256 apr = borrowAprBps(p, debt, reserves);
        index += mulDivUp(index, apr * dt, BPS * YEAR);
        interest = totalDebt(p, index) - debt;
        reserves += (interest * p.reserveFactorBps) / BPS;
    }

    /// @dev Brings the pool's interest up to now.
    function accrue(uint256 asset) internal returns (Pool storage p) {
        p = pool(asset);
        if (p.lastAccrual == block.timestamp) return p;
        (uint256 index, uint256 reserves, uint256 interest) = grown(p);
        p.lastAccrual = block.timestamp;
        if (index == p.borrowIndex) return p;
        emit ILendingEvents.LendingAccrued(asset, interest, reserves - p.reserves, index);
        p.borrowIndex = index;
        p.reserves = reserves;
        p.interestEarned += interest;
    }

    /// @dev Adds `scaled` to a position's debt.
    function addDebt(Pool storage p, Position storage pos, uint256 scaled) internal {
        pos.scaledDebt += scaled;
        p.totalScaledDebt += scaled;
    }

    /// @dev Takes `paid` (at most the debt) off a position's debt. Paying the
    ///      whole debt clears it; a part burns the scaled debt it covers, rounded down.
    function reduceDebt(Pool storage p, Position storage pos, uint256 paid, uint256 debt) internal {
        uint256 burn = paid >= debt ? pos.scaledDebt : LibSendMath.mulDiv(paid, RAY, p.borrowIndex);
        pos.scaledDebt -= burn;
        p.totalScaledDebt -= burn;
    }

    // ------------------------------------------------------------------
    // values
    // ------------------------------------------------------------------

    /// @dev `amount` of `asset` in wei of ETH at `price`, rounded down or up.
    function ethValue(uint256 asset, uint256 amount, uint256 price, bool up) internal pure returns (uint256) {
        if (asset == LibLedger.ETH) return amount;
        return up ? mulDivUp(amount, price, PRICE_UNIT) : LibSendMath.mulDiv(amount, price, PRICE_UNIT);
    }

    /// @dev Collateral value (rounded down) and debt value (rounded up), in wei of ETH.
    function values(uint256 asset, uint256 collateral, uint256 debt, uint256 price)
        internal
        pure
        returns (uint256 cv, uint256 dv)
    {
        cv = ethValue(other(asset), collateral, price, false);
        dv = ethValue(asset, debt, price, true);
    }

    function healthFactor(uint256 cv, uint256 dv, uint256 threshold) internal pure returns (uint256) {
        if (dv == 0) return type(uint256).max;
        return LibSendMath.mulDiv(cv * threshold, ONE, dv * BPS);
    }

    /// @notice What liquidating `pos` (pool `asset`, index and price as given)
    ///         for `repayWanted` (max = as much as allowed) would do. The
    ///         liquidator repays debt and seizes its value in collateral plus
    ///         the bonus; when the collateral cannot cover that, it seizes all
    ///         of it and repays only what it is worth, and the rest of the
    ///         debt is bad debt.
    function quote(
        uint256 asset,
        Pool storage p,
        Position storage pos,
        uint256 index,
        uint256 price,
        uint256 repayWanted
    ) internal view returns (LendingLiquidationQuote memory q) {
        q.price = price;
        q.debt = debtOf(pos, index);
        if (q.debt == 0) return q;
        (uint256 cv, uint256 dv) = values(asset, pos.collateral, q.debt, price);
        q.healthFactor = healthFactor(cv, dv, p.liqThresholdBps);
        q.liquidatable = dv * BPS > cv * p.liqThresholdBps;
        q.maxRepay = (q.healthFactor < FULL_CLOSE_HEALTH || q.debt < 2 * minAmount(asset))
            ? q.debt
            : (q.debt * CLOSE_FACTOR_BPS) / BPS;
        q.repay = repayWanted == type(uint256).max ? q.maxRepay : repayWanted;
        uint256 bonus = BPS + p.liqBonusBps;
        q.seize = asset == LibLedger.ETH
            ? LibSendMath.mulDiv(q.repay * bonus, PRICE_UNIT, price * BPS)
            : LibSendMath.mulDiv(q.repay * bonus, price, PRICE_UNIT * BPS);
        if (q.seize > pos.collateral) {
            q.seize = pos.collateral;
            q.repay = asset == LibLedger.ETH
                ? mulDivUp(q.seize, price * BPS, PRICE_UNIT * bonus)
                : mulDivUp(q.seize, PRICE_UNIT * BPS, price * bonus);
            if (q.repay > q.debt) q.repay = q.debt;
            q.badDebt = q.debt - q.repay;
        }
    }

    /// @dev Writes off what `pos` still owes once its collateral is gone:
    ///      the pool's total debt drops by it, reserves absorb it first and
    ///      the lenders the rest.
    function writeOff(uint256 asset, Pool storage p, Position storage pos, address borrower) internal {
        if (pos.collateral != 0 || pos.scaledDebt == 0) return;
        uint256 before = totalDebt(p, p.borrowIndex);
        p.totalScaledDebt -= pos.scaledDebt;
        pos.scaledDebt = 0;
        uint256 loss = before - totalDebt(p, p.borrowIndex);
        uint256 fromReserves = loss < p.reserves ? loss : p.reserves;
        p.reserves -= fromReserves;
        p.badDebt += loss;
        emit ILendingEvents.LendingBadDebt(asset, borrower, loss, fromReserves);
    }

    // ------------------------------------------------------------------
    // the other modules (self-calls)
    // ------------------------------------------------------------------

    function _installed(bytes4 selector) private view returns (bool) {
        return LibDiamond.diamondStorage().selectorToFacetAndPosition[selector].facetAddress != address(0);
    }

    /// @notice The SEND/ETH price: the oracle's 30-minute average and the
    ///         market's spot. Never reverts; `ok` is false when the average
    ///         cannot be read.
    function readPrice() internal view returns (LendingPriceView memory v) {
        if (!_installed(ILendingAmm.ammPoolOf.selector)) {
            v.twapStatus = PRICE_NO_MARKET;
            return v;
        }
        v.ammPoolId = ILendingAmm(address(this)).ammPoolOf(LibLedger.SEND, LibLedger.ETH);
        if (v.ammPoolId == 0) {
            v.twapStatus = PRICE_NO_POOL;
            return v;
        }
        (uint256 t0,, uint256 r0, uint256 r1) = ILendingAmm(address(this)).ammReserves(v.ammPoolId);
        (uint256 rs, uint256 re) = t0 == LibLedger.SEND ? (r0, r1) : (r1, r0);
        if (rs != 0) v.spot = LibSendMath.mulDiv(re, PRICE_UNIT, rs);
        if (!_installed(ILendingTwap.twapTryConsult.selector)) {
            v.twapStatus = PRICE_NO_ORACLE;
            return v;
        }
        (v.twap, v.twapStatus) =
            ILendingTwap(address(this)).twapTryConsult(v.ammPoolId, LibLedger.SEND, PRICE_UNIT, TWAP_PERIOD);
        v.ok = v.twapStatus == 0 && v.twap != 0;
        if (!v.ok) v.twap = 0;
    }

    /// @notice The average, or a revert when the oracle cannot answer.
    function twapPrice() internal view returns (uint256) {
        LendingPriceView memory v = readPrice();
        if (!v.ok) revert LendingOracleUnavailable(v.twapStatus);
        return v.twap;
    }

    /// @notice The price borrowing in pool `asset` is judged at: the worse of
    ///         the average and spot for the borrower (SEND collateral at the
    ///         lower, SEND debt at the higher).
    function borrowPrice(uint256 asset, LendingPriceView memory v) internal pure returns (uint256) {
        if (v.spot == 0) return v.twap;
        if (asset == LibLedger.ETH) return v.spot < v.twap ? v.spot : v.twap;
        return v.spot > v.twap ? v.spot : v.twap;
    }

    /// @notice The beacon's answer (installed = false when the diamond has none).
    function gate() internal view returns (LendingGateView memory g) {
        if (!_installed(ILendingSequencer.sequencerIsUp.selector)) {
            g.ok = true;
            return g;
        }
        g.installed = true;
        (g.ok, g.reason, g.readyAt) = ILendingSequencer(address(this)).sequencerIsUp();
    }

    /// @notice Reverts while the beacon says the sequencer is down or just came back.
    function requireSequencer() internal view {
        LendingGateView memory g = gate();
        if (!g.ok) revert LendingSequencerNotReady(g.reason, g.readyAt);
    }

    // ------------------------------------------------------------------
    // borrowers list
    // ------------------------------------------------------------------

    function track(uint256 asset, address account) internal {
        Storage storage st = s();
        if (st.borrowerSlot[asset][account] != 0) return;
        st.borrowers[asset].push(account);
        st.borrowerSlot[asset][account] = st.borrowers[asset].length;
    }

    /// @dev Drops `account` from the list once it has neither collateral nor debt.
    function untrackIfEmpty(uint256 asset, address account) internal {
        Storage storage st = s();
        Position storage pos = st.positions[asset][account];
        if (pos.collateral != 0 || pos.scaledDebt != 0) return;
        uint256 slot = st.borrowerSlot[asset][account];
        if (slot == 0) return;
        address[] storage list = st.borrowers[asset];
        uint256 last = list.length;
        if (slot != last) {
            address moved = list[last - 1];
            list[slot - 1] = moved;
            st.borrowerSlot[asset][moved] = slot;
        }
        list.pop();
        delete st.borrowerSlot[asset][account];
    }
}
