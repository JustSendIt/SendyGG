// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {ISendAmm} from "../../interfaces/ISendAmm.sol";
import {LibLedger} from "../../ledger/LibLedger.sol";
import {LibGuard} from "../../libraries/LibGuard.sol";
import {LibSendMath} from "../../farms/libraries/LibSendMath.sol";
import {LibSendCurve} from "../../farms/libraries/LibSendCurve.sol";

/// @notice Which venue a trade goes through. None: no venue can fill it.
enum AggregatorRoute {
    None,
    Amm,
    Curve,
    Split
}

/// @notice Both venues' quotes for one trade, and the plan the route finder
///         would fill now. Amounts out are after every venue fee.
struct AggregatorQuote {
    bool buy; // true: ETH in, SEND out; false: SEND in, ETH out
    uint256 amountIn; // what the trader pays
    uint256 feeBps;
    uint256 fee; // the route finder's fee, in the input currency, to the treasury
    uint256 net; // amountIn - fee: what is routed
    bool ammOpen; // the SEND/ETH pool can take this side now
    uint256 ammPoolId;
    bool curveOpen; // the latest sale curve can take this side now
    uint256 saleId; // that sale's id (meaningful when curveOpen)
    uint256 ammOnlyOut; // everything through the pool (0: it cannot fill it)
    uint256 curveOnlyOut; // everything through the curve (0: it cannot fill it)
    uint256 splitAmmIn; // the split: this much to the pool ...
    uint256 splitCurveIn; // ... and this much to the curve
    uint256 splitOut; // what the split pays (0: no split better than 0)
    AggregatorRoute route; // the winner
    uint256 ammIn; // the winner's legs
    uint256 curveIn;
    uint256 amountOut; // what the winner pays out
}

/// @notice The module's settings and totals.
struct AggregatorConfigView {
    uint256 feeBps;
    uint256 maxFeeBps;
    uint256 ammKeepBps; // the share of an input the pool trades on after its 0.3% fee
    address escrow;
    address treasury;
    uint256 swaps;
    uint256 viaAmm;
    uint256 viaCurve;
    uint256 viaSplit;
    uint256 ethIn; // gross ETH routed into SEND
    uint256 sendOut;
    uint256 sendIn; // gross SEND routed into ETH
    uint256 ethOut;
    uint256 feesEth;
    uint256 feesSend;
}

error AggregatorAlreadyInitialized();
error AggregatorZeroAmount();
/// @notice The fee is above what the trader accepted.
error AggregatorFeeAboveMax(uint256 feeBps, uint256 maxFeeBps);
/// @notice Neither the pool nor the curve can fill this trade now.
error AggregatorNoRoute();
/// @notice The trade would pay out less than the trader's floor.
error AggregatorSlippage(uint256 amountOut, uint256 minOut);
/// @notice The route finder's fee is at most 1%.
error AggregatorFeeTooHigh(uint256 feeBps, uint256 max);
error AggregatorZeroAddress();
error AggregatorNothingToSweep(uint256 id);

/// @notice Events of the route finder.
interface IAggregatorEvents {
    event AggregatorSwapped(
        address indexed trader,
        bool indexed buy,
        AggregatorRoute route,
        uint256 amountIn,
        uint256 fee,
        uint256 ammIn,
        uint256 curveIn,
        uint256 saleId,
        uint256 amountOut
    );
    event AggregatorFeeSet(uint256 oldFeeBps, uint256 newFeeBps);
    event AggregatorSwept(uint256 indexed id, uint256 amount, address indexed to);
}

/// @dev The sale curve's functions the route finder calls, as self-calls.
interface IAggregatorCurve {
    function curveCount() external view returns (uint256);
    function curveAt(uint256 id) external view returns (LibSendCurve.Sale memory);
    function curveQuoteBuy(uint256 id, uint256 ethIn)
        external
        view
        returns (uint256 sendOut, uint256 fee, bool wouldGraduate);
    function curveQuoteSell(uint256 id, uint256 sendIn)
        external
        view
        returns (uint256 ethOut, uint256 fee, bool payable_);
    function curveBuy(uint256 id, uint256 ethIn, uint256 minSendOut) external payable returns (uint256 sendOut);
    function curveSell(uint256 id, uint256 sendIn, uint256 minEthOut) external returns (uint256 ethOut);
}

/**
 * @title LibFrAggregator
 * @notice State and planner of the route finder: it buys SEND with ETH (or
 *         sells SEND for ETH) through whichever venue of the diamond pays
 *         more right now, the SEND/ETH pool of the AMM module or the latest
 *         sale curve of the curve module, or splits one trade across both.
 * @dev    The planner reads both venues with external self-calls (pool
 *         reserves, the sale's virtual and real reserves) and works out the
 *         split where both venues' marginal prices meet: both are constant
 *         products, so each leg pays `c·Y·x / (X + g·x)` (c, g: the share an
 *         input keeps after the venue fee; for a curve sell the fee comes off
 *         the output, so g = 1), and the marginal prices are equal at
 *             a = (K1·(X2·BPS + G2·E) − K2·X1·BPS) / (K2·G1 + K1·G2),
 *             K = sqrt(C·X·Y), C and G in bps,
 *         clamped to [0, E] and, for a sell, to the most SEND the curve can
 *         pay ETH for (it pays out only ETH it raised). It then asks both
 *         venues for real quotes of three plans (all to the pool, all to the
 *         curve, the split) and fills the best, so the split is never worse
 *         than the better single venue by the venues' own numbers. Every
 *         leg is filled in the same call it was quoted in, so it pays what
 *         was quoted; the trader's `minOut` is checked on the total.
 *
 *         Filling: the routed input moves to the diamond's own ledger
 *         account, as every module that trades on the AMM or the curve does,
 *         and each venue is called as a self-call (`ammSwapExactIn`,
 *         `curveBuy`, `curveSell`). The route finder keeps nothing: its fee
 *         goes straight to the treasury and the output to the trader.
 */
library LibFrAggregator {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.frontier.aggregator")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0xd114ba392ee30e90910dd1f562261c33665e33fb516fe85b28f961028bb05600;

    bytes32 internal constant MODULE = "frontier.aggregator";
    /// @dev The venues' pause keys, read from the shared guard as the curve reads the AMM's.
    bytes32 internal constant AMM_MODULE = "farms.amm";
    bytes32 internal constant CURVE_MODULE = "farms.curve";

    uint256 internal constant BPS = 10_000;
    /// @dev The route finder's fee ceiling: 1%.
    uint256 internal constant MAX_FEE_BPS = 100;
    /// @dev The fee a new route finder starts with: 0.25%.
    uint256 internal constant DEFAULT_FEE_BPS = 25;
    /// @dev The pool trades on 99.7% of an input (its 0.3% fee). Only the
    ///      split estimate uses it; every plan is checked with the pool's quote.
    uint256 internal constant AMM_KEEP_BPS = 9_970;
    /// @dev Reserves or amounts above this skip the split estimate (its
    ///      products stay far inside 256 bits below it); single venues still quote.
    uint256 internal constant MAX_SPLIT_AMOUNT = type(uint112).max;

    /// @custom:storage-location erc7201:send.frontier.aggregator
    struct Storage {
        bool initialized;
        uint16 feeBps;
        uint256 swaps;
        uint256 viaAmm;
        uint256 viaCurve;
        uint256 viaSplit;
        uint256 ethIn;
        uint256 sendOut;
        uint256 sendIn;
        uint256 ethOut;
        uint256 feesEth;
        uint256 feesSend;
    }

    /// @dev One venue as the planner sees it: reserves of the input (x) and
    ///      output (y), the share an input keeps (keep, C) and the input's
    ///      weight in the denominator (gain, G), in bps, and the most input
    ///      it can take (cap).
    struct Venue {
        bool open;
        uint256 id;
        uint256 x;
        uint256 y;
        uint256 keep;
        uint256 gain;
        uint256 cap;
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

    function path(bool buy) internal pure returns (uint256[] memory p) {
        p = new uint256[](2);
        (p[0], p[1]) = buy ? (LibLedger.ETH, LibLedger.SEND) : (LibLedger.SEND, LibLedger.ETH);
    }

    // ------------------------------------------------------------------
    // the planner
    // ------------------------------------------------------------------

    /// @notice Both venues' quotes for `amountIn` (gross) and the best plan.
    function plan(bool buy, uint256 amountIn, uint256 feeBps) internal view returns (AggregatorQuote memory q) {
        q.buy = buy;
        q.amountIn = amountIn;
        q.feeBps = feeBps;
        q.fee = (amountIn * feeBps) / BPS;
        q.net = amountIn - q.fee;
        Venue memory a = ammVenue(buy);
        Venue memory c = curveVenue(buy);
        q.ammOpen = a.open;
        q.ammPoolId = a.id;
        q.curveOpen = c.open;
        q.saleId = c.id;
        if (q.net == 0) return q;

        q.ammOnlyOut = ammOut(a, buy, q.net);
        q.curveOnlyOut = curveOut(c, buy, q.net);
        if (a.open && c.open) {
            uint256 toAmm = splitPoint(a, c, q.net);
            if (toAmm != 0 && toAmm != q.net) {
                uint256 oa = ammOut(a, buy, toAmm);
                uint256 oc = curveOut(c, buy, q.net - toAmm);
                if (oa != 0 && oc != 0) {
                    q.splitAmmIn = toAmm;
                    q.splitCurveIn = q.net - toAmm;
                    q.splitOut = oa + oc;
                }
            }
        }
        // the best plan wins; a tie goes to the simpler one
        if (q.ammOnlyOut != 0) (q.route, q.ammIn, q.amountOut) = (AggregatorRoute.Amm, q.net, q.ammOnlyOut);
        if (q.curveOnlyOut > q.amountOut) {
            (q.route, q.ammIn, q.curveIn, q.amountOut) = (AggregatorRoute.Curve, 0, q.net, q.curveOnlyOut);
        }
        if (q.splitOut > q.amountOut) {
            (q.route, q.ammIn, q.curveIn, q.amountOut) =
                (AggregatorRoute.Split, q.splitAmmIn, q.splitCurveIn, q.splitOut);
        }
    }

    /// @notice The SEND/ETH pool, if it exists, is unpaused and has liquidity.
    function ammVenue(bool buy) internal view returns (Venue memory v) {
        if (LibGuard.s().paused[AMM_MODULE]) return v;
        ISendAmm amm = ISendAmm(address(this));
        try amm.ammPoolOf(LibLedger.SEND, LibLedger.ETH) returns (uint256 poolId) {
            if (poolId == 0) return v;
            v.id = poolId;
        } catch {
            return v;
        }
        try amm.ammReserves(v.id) returns (uint256 token0, uint256, uint256 r0, uint256 r1) {
            uint256 tokenIn = buy ? LibLedger.ETH : LibLedger.SEND;
            (v.x, v.y) = tokenIn == token0 ? (r0, r1) : (r1, r0);
        } catch {
            return v;
        }
        if (v.x == 0 || v.y == 0) return v;
        v.keep = AMM_KEEP_BPS;
        v.gain = AMM_KEEP_BPS;
        v.cap = type(uint256).max;
        v.open = true;
    }

    /// @notice The latest sale of the curve module, if it can take this side:
    ///         not graduated; for a buy, also unpaused and short of its target.
    function curveVenue(bool buy) internal view returns (Venue memory v) {
        IAggregatorCurve curve = IAggregatorCurve(address(this));
        uint256 n;
        try curve.curveCount() returns (uint256 count) {
            n = count;
        } catch {
            return v;
        }
        if (n == 0) return v;
        v.id = n - 1;
        LibSendCurve.Sale memory l;
        try curve.curveAt(v.id) returns (LibSendCurve.Sale memory sale) {
            l = sale;
        } catch {
            return v;
        }
        if (l.graduated) return v;
        uint256 virt = uint256(l.virtualEth) + l.ethReserve;
        uint256 keep = BPS - l.feeBps;
        if (buy) {
            if (LibGuard.s().paused[CURVE_MODULE] || l.ethReserve >= l.graduationEth) return v;
            (v.x, v.y, v.keep, v.gain, v.cap) = (virt, l.sendReserve, keep, keep, type(uint256).max);
        } else {
            if (l.ethReserve == 0 || l.virtualEth == 0) return v;
            // the most SEND whose ETH the curve can pay: (V+R)·x/(S+x) ≤ R  ⇔  x ≤ R·S/V
            uint256 cap = LibSendMath.mulDiv(l.ethReserve, l.sendReserve, l.virtualEth);
            (v.x, v.y, v.keep, v.gain, v.cap) = (l.sendReserve, virt, keep, BPS, cap);
        }
        v.open = v.x != 0 && v.y != 0 && v.cap != 0;
    }

    /// @notice What the pool pays for `amount` now (0 if it cannot).
    function ammOut(Venue memory a, bool buy, uint256 amount) internal view returns (uint256) {
        if (!a.open || amount == 0) return 0;
        try ISendAmm(address(this)).ammQuoteExactIn(path(buy), amount) returns (uint256 out) {
            return out;
        } catch {
            return 0;
        }
    }

    /// @notice What the curve pays for `amount` now, after its fee (0 if it cannot).
    function curveOut(Venue memory c, bool buy, uint256 amount) internal view returns (uint256) {
        if (!c.open || amount == 0 || amount > c.cap) return 0;
        IAggregatorCurve curve = IAggregatorCurve(address(this));
        if (buy) {
            try curve.curveQuoteBuy(c.id, amount) returns (uint256 out, uint256, bool) {
                return out;
            } catch {
                return 0;
            }
        }
        try curve.curveQuoteSell(c.id, amount) returns (uint256 out, uint256, bool payable_) {
            return payable_ ? out : 0;
        } catch {
            return 0;
        }
    }

    /// @notice How much of `e` to send to the pool so both venues' marginal
    ///         prices meet (the rest goes to the curve, at most its cap).
    function splitPoint(Venue memory a, Venue memory c, uint256 e) internal pure returns (uint256 toAmm) {
        uint256 m = MAX_SPLIT_AMOUNT;
        if (e > m || a.x > m || a.y > m || c.x > m || c.y > m) return 0;
        uint256 k1 = LibSendMath.sqrt(a.keep * a.x * a.y);
        uint256 k2 = LibSendMath.sqrt(c.keep * c.x * c.y);
        uint256 lhs = k1 * (c.x * BPS + c.gain * e);
        uint256 rhs = k2 * a.x * BPS;
        if (lhs > rhs) toAmm = (lhs - rhs) / (k2 * a.gain + k1 * c.gain);
        if (toAmm > e) toAmm = e;
        if (e - toAmm > c.cap) toAmm = e - c.cap;
    }
}
