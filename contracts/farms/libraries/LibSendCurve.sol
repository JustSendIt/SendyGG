// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {ISendAmm} from "../../interfaces/ISendAmm.sol";
import {LibLedger} from "../../ledger/LibLedger.sol";
import {LibGuard} from "../../libraries/LibGuard.sol";
import {LibSendMath} from "./LibSendMath.sol";
import {TwapStatus} from "./LibSendTwap.sol";

/// @notice `id` is not a sale.
error CurveUnknownSale(uint256 id);
/// @notice The sale graduated; trade on the AMM pool instead.
error CurveAlreadyGraduated(uint256 id);
/// @notice A sale needs SEND on its curve (the amount after the reserve is 0).
error CurveEmptySale();
/// @notice A trade of 0, or one that prices to 0 out.
error CurveZeroTrade();
/// @notice The trade would pay out less than the caller's floor.
error CurveSlippage(uint256 actual, uint256 minOut);
/// @notice The curve cannot pay that much ETH (more SEND sold back than it ever sold).
error CurveInsufficientEth(uint256 wanted, uint256 available);
/// @notice The sale reached its target; buys stop until graduation completes.
error CurveComplete(uint256 id);
/// @notice The sale has not reached its graduation target.
error CurveNotComplete(uint256 id);
/// @notice Graduation could not finalize (the AMM is missing, paused or refused).
error CurveGraduationBlocked(uint256 id);
/// @notice The caller is not the sale's opener.
error CurveNotOpener(address caller);
/// @notice Nothing to claim.
error CurveNothingToClaim();
/// @notice Config out of bounds (floors, fee cap, reserve cap, price continuity).
error CurveConfigOutOfBounds();
/// @notice Opener + treasury shares exceed the whole fee.
error CurveFeeSharesExceedFee();
/// @notice An address argument may not be address(0).
error CurveZeroAddress();

/// @notice What would stop a completed sale from graduating now.
/// @dev Ready: it graduates (a missing or LP-less pool is seeded at the
///      curve's ratio; a live pool takes the add at its TWAP-checked spot).
///      NotComplete: the raised ETH is under the target (the pool side is
///      ready). Graduated: done. AmmUnavailable: no AMM module, or it is
///      paused. NoTwap: the live pool's 30-minute TWAP cannot answer (not
///      bootstrapped yet, stale, bypassed, disabled). PoolTooThin: the live
///      pool is under the TWAP's liquidity floor. SpotOffTwap: the live
///      pool's spot is more than 1% away from its TWAP.
enum CurveGraduationStatus {
    Ready,
    NotComplete,
    Graduated,
    AmmUnavailable,
    NoTwap,
    PoolTooThin,
    SpotOffTwap
}

/// @notice `curveGraduationStatus`: why a sale would (not) graduate now, and
///         the minimums its add would pass.
struct CurveGraduationView {
    CurveGraduationStatus status;
    bool complete; // the raised ETH reached the target
    bool pristine; // no pool, or a pool with no LP: seeded at the curve's ratio
    uint256 poolId;
    uint256 spotEthPerSend; // the live pool's spot, wei of ETH per 1e18 SEND (0 if pristine)
    uint256 twapEthPerSend; // its 30-minute TWAP, same unit (0 if none)
    uint8 twapStatus; // TwapStatus of that consult (255: no TWAP module)
    uint256 minSendToPool; // the minimums the add passes (0 for a pristine pool)
    uint256 minEthToPool;
}

/// @dev The one TWAP read the curve makes, as a self-call (TwapFacet).
interface ITgCurveTwap {
    function twapTryConsult(uint256 poolId, uint256 tokenIn, uint256 amountIn, uint256 period)
        external
        view
        returns (uint256 amountOut, uint8 status);
}

/// @notice Events of the curve module.
interface ITgCurveEvents {
    event CurveSaleOpened(uint256 indexed id, address indexed opener, uint256 sendAmount, uint256 saleSupply, uint256 reserveAmount);
    event CurveBought(uint256 indexed id, address indexed buyer, uint256 ethIn, uint256 fee, uint256 sendOut, uint256 ethReserve, uint256 sendReserve);
    event CurveSold(uint256 indexed id, address indexed seller, uint256 sendIn, uint256 fee, uint256 ethOut, uint256 ethReserve, uint256 sendReserve);
    event CurveGraduated(
        uint256 indexed id,
        uint256 indexed poolId,
        uint256 ethToPool,
        uint256 sendToPool,
        uint256 lpBurned,
        uint256 reserveOut,
        uint256 leftoverEth,
        uint256 leftoverSend,
        address recipient
    );
    event CurveGraduationDeferred(uint256 indexed id, uint256 ethReserve);
    event CurveOpenerFeesClaimed(uint256 indexed id, address indexed opener, uint256 amount);
    event CurveOpenerTransferred(uint256 indexed id, address indexed from, address indexed to);
    event CurveVenueFeesSwept(address indexed treasury, uint256 treasuryShare, uint256 protocolShare);
    event CurveConfigSet(LibSendCurve.SaleConfig config);
}

/**
 * @title LibSendCurve
 * @notice Storage and shared rules of the curve module, the port of
 *         the original `CurveLauncher` as a SEND sale curve: the owner puts
 *         treasury SEND on the launcher's constant-product curve over virtual
 *         ETH, buyers pay ETH, and at the graduation target the raised ETH and
 *         the unsold SEND seed the SEND/ETH AMM pool with burned LP.
 * @dev    Ported from the original `CurveLauncher`. The diamond launches no
 *         tokens (SEND is its only one), so a "launch" is a sale of SEND the
 *         opener escrowed, not a freshly minted 1B-supply token, and the
 *         creator's fee share goes to the sale's opener. Every amount is
 *         counted here; the module's SEND and ETH sit in its own escrow.
 */
library LibSendCurve {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.farms.curve")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0xabe3c00c9548931ac38b10f53cea5b2c27e03e1129875e313d2aa855e9c2d000;

    bytes32 internal constant MODULE = "farms.curve";
    /// @dev Name of the keyless account graduation LP is burned to (the source's 0xdead).
    bytes32 internal constant DEAD = "farms.curve.dead";

    // the original `CurveLauncher`
    uint256 internal constant BPS = 10_000;
    uint16 internal constant MAX_FEE_BPS = 300;
    uint16 internal constant MAX_RESERVE_BPS = 1_000;
    uint256 internal constant PRICE_CONTINUITY_BAND_BPS = 500;
    uint256 internal constant MIN_VIRTUAL_ETH = 0.005 ether;
    uint256 internal constant MIN_GRADUATION_ETH = 0.1 ether;
    /// @dev R3 review: a sane ceiling for a treasury sale's target.
    uint256 internal constant MAX_GRADUATION_ETH = 100 ether;
    /// @dev R3 review: graduation into a live pool reads its 30-minute TWAP
    ///      and needs spot within 1% of it; the add's minimums allow 1%.
    uint256 internal constant GRADUATION_TWAP_PERIOD = 30 minutes;
    uint256 internal constant GRADUATION_SPOT_BAND_BPS = 100;
    /// @dev The AMM module's pause key (LibSendAmm.MODULE), read like revenue reads staking's.
    bytes32 internal constant AMM_MODULE = "farms.amm";

    // The Robinhood Chain launcher's config, read on-chain 2026-08-26.
    uint128 internal constant DEFAULT_GRADUATION_ETH = 1.5 ether;
    uint128 internal constant DEFAULT_VIRTUAL_ETH = 78_947_368_421_052_631; // 1.5 ETH / 19: lists at 95% of the final curve price
    uint16 internal constant DEFAULT_FEE_BPS = 100;
    // The fee splits half to the sale's opener and half to the treasury (the
    // owner's choice, 2026-10-24). The live launcher split 40% creator / 25%
    // treasury / 35% protocol; here both venue shares go to the treasury, so
    // the protocol remainder is only rounding dust.
    uint16 internal constant DEFAULT_OPENER_SHARE_BPS = 5000;
    uint16 internal constant DEFAULT_TREASURY_SHARE_BPS = 5000;
    uint16 internal constant DEFAULT_RESERVE_BPS = 369;

    /// @notice Owner-tunable economics for sales opened from now on (snapshotted per sale).
    /// @dev `reserveRecipient == address(0)` means the diamond treasury at graduation.
    struct SaleConfig {
        uint128 virtualEth;
        uint128 graduationEth;
        uint16 feeBps;
        uint16 openerFeeShareBps;
        uint16 treasuryFeeShareBps;
        uint16 reserveBps;
        address reserveRecipient;
    }

    struct Sale {
        address opener;
        uint128 virtualEth;
        uint128 graduationEth;
        uint16 feeBps;
        uint16 openerFeeShareBps;
        uint16 treasuryFeeShareBps;
        address reserveRecipient;
        uint256 sendAmount; // SEND escrowed from the opener
        uint256 saleSupply; // SEND placed on the curve
        uint256 reserveAmount; // SEND held back until graduation
        uint256 ethReserve; // real ETH backing the curve (fees excluded)
        uint256 sendReserve; // SEND left on the curve
        uint256 openerFees; // accrued, unclaimed
        uint256 volumeEth;
        uint256 trades;
        uint64 openedAt;
        uint64 graduatedAt;
        bool graduated;
        uint256 poolId;
        uint256 ethToPool;
        uint256 sendToPool;
        uint256 lpBurned;
        uint256 leftoverEth; // what the pool ratio left over, paid with the reserve
        uint256 leftoverSend;
    }

    /// @notice One account's trading on one sale.
    struct Position {
        uint256 bought; // SEND bought
        uint256 sold; // SEND sold back
        uint256 ethSpent; // gross ETH paid
        uint256 ethReceived; // net ETH received
    }

    /// @custom:storage-location erc7201:send.farms.curve
    struct Storage {
        bool initialized;
        SaleConfig config;
        Sale[] sales;
        mapping(uint256 => mapping(address => Position)) positions;
        mapping(address => uint256[]) salesOf; // opened or taken over
        mapping(address => uint256[]) tradedBy;
        uint256 protocolFees; // venue share (the source's protocol remainder)
        uint256 treasuryFees; // venue share (the source's treasury share)
        uint256 escrowEth; // curve reserves + every unclaimed fee
        uint256 escrowSend; // SEND on curves + held reserves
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

    function dead() internal pure returns (address) {
        return LibLedger.escrow(DEAD);
    }

    function sale(uint256 id) internal view returns (Sale storage l) {
        Storage storage st = s();
        if (id >= st.sales.length) revert CurveUnknownSale(id);
        l = st.sales[id];
    }

    function live(uint256 id) internal view returns (Sale storage l) {
        l = sale(id);
        if (l.graduated) revert CurveAlreadyGraduated(id);
    }

    /// @dev SEND out for `ethGross` in (the original `CurveLauncher`).
    function quoteBuy(Sale storage l, uint256 ethGross) internal view returns (uint256 sendOut, uint256 fee) {
        fee = (ethGross * l.feeBps) / BPS;
        uint256 ethIn = ethGross - fee;
        uint256 x = uint256(l.virtualEth) + l.ethReserve;
        sendOut = (l.sendReserve * ethIn) / (x + ethIn);
    }

    /// @dev Gross ETH out and fee for `sendIn` (the original `CurveLauncher`).
    function quoteSell(Sale storage l, uint256 sendIn) internal view returns (uint256 grossOut, uint256 fee) {
        uint256 x = uint256(l.virtualEth) + l.ethReserve;
        grossOut = (x * sendIn) / (l.sendReserve + sendIn);
        fee = (grossOut * l.feeBps) / BPS;
    }

    /// @dev Bounds of the original `CurveLauncher`._setLaunchConfig (:666-693).
    function checkConfig(SaleConfig memory c) internal pure {
        if (c.virtualEth < MIN_VIRTUAL_ETH) revert CurveConfigOutOfBounds();
        if (c.graduationEth < MIN_GRADUATION_ETH || c.graduationEth > MAX_GRADUATION_ETH) revert CurveConfigOutOfBounds();
        if (
            (uint256(c.graduationEth) * BPS) / (uint256(c.virtualEth) + uint256(c.graduationEth))
                < BPS - PRICE_CONTINUITY_BAND_BPS
        ) revert CurveConfigOutOfBounds();
        if (c.feeBps > MAX_FEE_BPS) revert CurveConfigOutOfBounds();
        if (uint256(c.openerFeeShareBps) + c.treasuryFeeShareBps > BPS) revert CurveFeeSharesExceedFee();
        if (c.reserveBps > MAX_RESERVE_BPS) revert CurveConfigOutOfBounds();
    }

    // ------------------------------------------------------------------
    // graduation guard (R3 review)
    // ------------------------------------------------------------------

    /// @notice Whether `ethToPool` and `sendToPool` can be added to the
    ///         SEND/ETH pool now, and with what minimums.
    /// @dev R3 review, critical: the source only seeded a PRISTINE pair
    ///      (the original `CurveLauncher`, "the 08-22 review's
    ///      CRITICAL"), and the first port added at whatever ratio the pool
    ///      had, with zero minimums: anyone could seed SEND/ETH with dust at
    ///      an absurd price, or move a thin pool, and take the graduation
    ///      ETH. Now a missing or LP-less pool is seeded at the curve's
    ///      ratio, and a live pool must have a 30-minute TWAP with spot within
    ///      1% of it; the add's minimums are the TWAP-priced amounts less 1%.
    ///      Anything else defers (sells stay open; anyone retries).
    function graduationPlan(uint256 ethToPool, uint256 sendToPool) internal view returns (CurveGraduationView memory g) {
        if (LibGuard.s().paused[AMM_MODULE]) {
            g.status = CurveGraduationStatus.AmmUnavailable;
            return g;
        }
        ISendAmm amm = ISendAmm(address(this));
        try amm.ammPoolOf(LibLedger.SEND, LibLedger.ETH) returns (uint256 poolId) {
            g.poolId = poolId;
        } catch {
            g.status = CurveGraduationStatus.AmmUnavailable;
            return g;
        }
        if (g.poolId == 0 || LibLedger.totalSupply(amm.ammLpTokenId(g.poolId)) == 0) {
            g.pristine = true;
            return g;
        }
        _livePool(amm, g, ethToPool, sendToPool);
    }

    function _livePool(ISendAmm amm, CurveGraduationView memory g, uint256 ethToPool, uint256 sendToPool) private view {
        (uint256 t0,, uint256 r0, uint256 r1) = amm.ammReserves(g.poolId);
        (uint256 rS, uint256 rE) = t0 == LibLedger.SEND ? (r0, r1) : (r1, r0);
        if (rS != 0) g.spotEthPerSend = LibSendMath.mulDiv(rE, 1e18, rS);
        try ITgCurveTwap(address(this)).twapTryConsult(g.poolId, LibLedger.SEND, 1e18, GRADUATION_TWAP_PERIOD) returns (
            uint256 out, uint8 st
        ) {
            (g.twapEthPerSend, g.twapStatus) = (out, st);
        } catch {
            g.twapStatus = type(uint8).max;
        }
        if (g.twapStatus != uint8(TwapStatus.Ok) || g.twapEthPerSend == 0) {
            g.status = g.twapStatus == uint8(TwapStatus.BelowFloor)
                ? CurveGraduationStatus.PoolTooThin
                : CurveGraduationStatus.NoTwap;
            return;
        }
        uint256 twap = g.twapEthPerSend;
        uint256 spot = g.spotEthPerSend;
        uint256 diff = spot > twap ? spot - twap : twap - spot;
        if (diff * BPS > twap * GRADUATION_SPOT_BAND_BPS) {
            g.status = CurveGraduationStatus.SpotOffTwap;
            return;
        }
        // The amounts the add takes at the TWAP price, less the 1% band.
        uint256 ethAtTwap = LibSendMath.mulDiv(sendToPool, twap, 1e18);
        (uint256 expSend, uint256 expEth) =
            ethAtTwap <= ethToPool ? (sendToPool, ethAtTwap) : (LibSendMath.mulDiv(ethToPool, 1e18, twap), ethToPool);
        g.minSendToPool = (expSend * (BPS - GRADUATION_SPOT_BAND_BPS)) / BPS;
        g.minEthToPool = (expEth * (BPS - GRADUATION_SPOT_BAND_BPS)) / BPS;
    }
}
