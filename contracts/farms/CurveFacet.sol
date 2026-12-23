// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {ISendAmm} from "../interfaces/ISendAmm.sol";
import {Guarded} from "../libraries/Guarded.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {
    LibSendCurve,
    ITgCurveEvents,
    CurveGraduationStatus,
    CurveGraduationView,
    CurveEmptySale,
    CurveZeroTrade,
    CurveSlippage,
    CurveInsufficientEth,
    CurveComplete,
    CurveNotComplete,
    CurveGraduationBlocked,
    CurveNotOpener,
    CurveNothingToClaim,
    CurveZeroAddress
} from "./libraries/LibSendCurve.sol";

/**
 * @title CurveFacet
 * @notice SEND sale curves (the original `CurveLauncher`, launching no
 *         token): the owner puts treasury SEND on a constant-product curve
 *         over virtual ETH; anyone buys SEND with ETH and sells it back; the
 *         buy that lifts the raised ETH to the target graduates the sale into
 *         the SEND/ETH AMM pool with burned LP.
 * @dev    The 1% trade fee splits as the live launcher did (40/25/35): the
 *         creator's 40% goes to the sale's opener, and the treasury 25% and
 *         protocol 35% go to the venue, `LibGuard.treasury()`. The opener is
 *         the owner, and the treasury is the owner until one is set, so the
 *         two coincide unless the treasury is changed. Pausing the module
 *         stops new sales and buys; sells, claims, sweeps and graduation
 *         never pause.
 */
contract CurveFacet is Guarded {
    bytes32 private constant MODULE = LibSendCurve.MODULE;

    /// @notice Owner: opens a sale of `sendAmount` of the caller's ledger SEND
    ///         with the current config. The reserve share (3.69% by default)
    ///         is held back until graduation; the rest goes on the curve.
    /// @dev    Ported from create (the original `CurveLauncher`). There is
    ///         no token to deploy and no opening buy: the SEND is escrowed
    ///         from the owner, who could buy like anyone else.
    function curveOpenSale(uint256 sendAmount) external onlyOwner whenNotPaused(MODULE) nonReentrant(MODULE) returns (uint256 id) {
        LibSendCurve.Storage storage st = LibSendCurve.s();
        LibSendCurve.SaleConfig memory cfg = st.config;
        uint256 reserveAmount = (sendAmount * cfg.reserveBps) / LibSendCurve.BPS;
        uint256 saleSupply = sendAmount - reserveAmount;
        if (saleSupply == 0) revert CurveEmptySale();

        LibLedger.move(msg.sender, LibSendCurve.escrow(), LibLedger.SEND, sendAmount);
        st.escrowSend += sendAmount;

        id = st.sales.length;
        LibSendCurve.Sale storage l = st.sales.push();
        l.opener = msg.sender;
        l.virtualEth = cfg.virtualEth;
        l.graduationEth = cfg.graduationEth;
        l.feeBps = cfg.feeBps;
        l.openerFeeShareBps = cfg.openerFeeShareBps;
        l.treasuryFeeShareBps = cfg.treasuryFeeShareBps;
        l.reserveRecipient = cfg.reserveRecipient;
        l.sendAmount = sendAmount;
        l.saleSupply = saleSupply;
        l.reserveAmount = reserveAmount;
        l.sendReserve = saleSupply;
        l.openedAt = uint64(block.timestamp);
        st.salesOf[msg.sender].push(id);
        emit ITgCurveEvents.CurveSaleOpened(id, msg.sender, sendAmount, saleSupply, reserveAmount);
    }

    /// @notice Buys SEND from sale `id` with `ethIn` of the caller's ledger ETH
    ///         (ETH sent with the call is credited first), for at least
    ///         `minSendOut`. The buy that reaches the target graduates the sale.
    /// @dev    Ported from buy/_buy (the original `CurveLauncher`).
    function curveBuy(uint256 id, uint256 ethIn, uint256 minSendOut)
        external
        payable
        whenNotPaused(MODULE)
        nonReentrant(MODULE)
        returns (uint256 sendOut)
    {
        LibLedger.wrapValue();
        LibSendCurve.Sale storage l = LibSendCurve.live(id);
        if (ethIn == 0) revert CurveZeroTrade();
        if (l.ethReserve >= l.graduationEth) revert CurveComplete(id);
        uint256 fee;
        (sendOut, fee) = LibSendCurve.quoteBuy(l, ethIn);
        if (sendOut < minSendOut) revert CurveSlippage(sendOut, minSendOut);
        if (sendOut == 0) revert CurveZeroTrade();

        LibSendCurve.Storage storage st = LibSendCurve.s();
        address esc = LibSendCurve.escrow();
        LibLedger.move(msg.sender, esc, LibLedger.ETH, ethIn);
        st.escrowEth += ethIn;
        st.escrowSend -= sendOut;
        l.ethReserve += ethIn - fee;
        l.sendReserve -= sendOut;
        l.volumeEth += ethIn;
        l.trades++;
        LibSendCurve.Position storage pos = _position(st, id);
        pos.bought += sendOut;
        pos.ethSpent += ethIn;
        _accrueFee(st, l, fee);
        LibLedger.move(esc, msg.sender, LibLedger.SEND, sendOut);
        emit ITgCurveEvents.CurveBought(id, msg.sender, ethIn - fee, fee, sendOut, l.ethReserve, l.sendReserve);
        // a buy pays the curve's fee (selling back pays it again), so a few a day count
        LibSendPower.earn(msg.sender, LibSendPower.CURVE_BUY, 0);

        // The completing buy graduates in the same transaction, or defers.
        if (l.ethReserve >= l.graduationEth && !_graduate(id, l)) {
            emit ITgCurveEvents.CurveGraduationDeferred(id, l.ethReserve);
        }
    }

    /// @notice Sells `sendIn` of the caller's ledger SEND back to sale `id`
    ///         for at least `minEthOut` ETH after the fee. Never paused.
    /// @dev    Ported from sell (the original `CurveLauncher`). The curve
    ///         can only pay out the ETH it raised (k only grows), so it buys
    ///         back at most what it sold.
    function curveSell(uint256 id, uint256 sendIn, uint256 minEthOut) external nonReentrant(MODULE) returns (uint256 ethOut) {
        LibSendCurve.Sale storage l = LibSendCurve.live(id);
        if (sendIn == 0) revert CurveZeroTrade();
        (uint256 grossOut, uint256 fee) = LibSendCurve.quoteSell(l, sendIn);
        if (grossOut > l.ethReserve) revert CurveInsufficientEth(grossOut, l.ethReserve);
        ethOut = grossOut - fee;
        if (ethOut < minEthOut) revert CurveSlippage(ethOut, minEthOut);
        if (ethOut == 0) revert CurveZeroTrade();

        LibSendCurve.Storage storage st = LibSendCurve.s();
        address esc = LibSendCurve.escrow();
        LibLedger.move(msg.sender, esc, LibLedger.SEND, sendIn);
        st.escrowSend += sendIn;
        st.escrowEth -= ethOut;
        l.ethReserve -= grossOut;
        l.sendReserve += sendIn;
        l.volumeEth += grossOut;
        l.trades++;
        LibSendCurve.Position storage pos = _position(st, id);
        pos.sold += sendIn;
        pos.ethReceived += ethOut;
        _accrueFee(st, l, fee);
        LibLedger.move(esc, msg.sender, LibLedger.ETH, ethOut);
        emit ITgCurveEvents.CurveSold(id, msg.sender, sendIn, fee, ethOut, l.ethReserve, l.sendReserve);
    }

    /// @notice Anyone: retries a graduation that was deferred (the AMM was
    ///         missing, paused or refused the liquidity).
    /// @dev    Ported from finalizeGraduation (the original `CurveLauncher`).
    function curveFinalizeGraduation(uint256 id) external nonReentrant(MODULE) {
        LibSendCurve.Sale storage l = LibSendCurve.live(id);
        if (l.ethReserve < l.graduationEth) revert CurveNotComplete(id);
        if (!_graduate(id, l)) revert CurveGraduationBlocked(id);
    }

    /// @notice The sale's opener takes its accrued share of trade fees.
    /// @dev    Ported from claimCreatorFees (the original `CurveLauncher`).
    function curveClaimOpenerFees(uint256 id) external nonReentrant(MODULE) returns (uint256 amount) {
        LibSendCurve.Sale storage l = LibSendCurve.sale(id);
        if (msg.sender != l.opener) revert CurveNotOpener(msg.sender);
        amount = l.openerFees;
        if (amount == 0) revert CurveNothingToClaim();
        l.openerFees = 0;
        LibSendCurve.s().escrowEth -= amount;
        emit ITgCurveEvents.CurveOpenerFeesClaimed(id, msg.sender, amount);
        LibLedger.move(LibSendCurve.escrow(), msg.sender, LibLedger.ETH, amount);
    }

    /// @notice The opener hands the sale's fee stream to `to`.
    /// @dev    The source paid only the original creator, with no way to move
    ///         the right (the original `CurveLauncher`).
    function curveTransferOpener(uint256 id, address to) external {
        LibSendCurve.Sale storage l = LibSendCurve.sale(id);
        if (msg.sender != l.opener) revert CurveNotOpener(msg.sender);
        if (to == address(0)) revert CurveZeroAddress();
        l.opener = to;
        LibSendCurve.s().salesOf[to].push(id);
        emit ITgCurveEvents.CurveOpenerTransferred(id, msg.sender, to);
    }

    /// @notice Anyone: pays the venue's accrued fee shares (treasury and
    ///         protocol) to `LibGuard.treasury()`, the only place they can go.
    /// @dev    Ported from sweepTreasuryFees (:506-513) and
    ///         withdrawProtocolFees (:492-499), merged: both shares are the venue's.
    function curveSweepVenueFees() external nonReentrant(MODULE) returns (uint256 amount) {
        LibSendCurve.Storage storage st = LibSendCurve.s();
        uint256 treasuryShare = st.treasuryFees;
        uint256 protocolShare = st.protocolFees;
        amount = treasuryShare + protocolShare;
        if (amount == 0) revert CurveNothingToClaim();
        st.treasuryFees = 0;
        st.protocolFees = 0;
        st.escrowEth -= amount;
        address treasury = LibGuard.treasury();
        emit ITgCurveEvents.CurveVenueFeesSwept(treasury, treasuryShare, protocolShare);
        LibLedger.move(LibSendCurve.escrow(), treasury, LibLedger.ETH, amount);
    }

    /// @notice Owner: economics for sales opened from now on. Open sales keep
    ///         their snapshot, so no timelock is needed.
    /// @dev    Ported from setLaunchConfig (the original `CurveLauncher`).
    ///         A zero `reserveRecipient` sends the reserve to the treasury.
    function curveSetConfig(LibSendCurve.SaleConfig calldata config) external onlyOwner {
        LibSendCurve.checkConfig(config);
        LibSendCurve.s().config = config;
        emit ITgCurveEvents.CurveConfigSet(config);
    }

    // ------------------------------------------------------------------
    // internals
    // ------------------------------------------------------------------

    function _position(LibSendCurve.Storage storage st, uint256 id) private returns (LibSendCurve.Position storage pos) {
        pos = st.positions[id][msg.sender];
        if (pos.bought == 0 && pos.sold == 0) st.tradedBy[msg.sender].push(id);
    }

    /// @dev Opener and treasury round down; the protocol keeps the rest (:469-475).
    function _accrueFee(LibSendCurve.Storage storage st, LibSendCurve.Sale storage l, uint256 fee) private {
        uint256 openerCut = (fee * l.openerFeeShareBps) / LibSendCurve.BPS;
        uint256 treasuryCut = (fee * l.treasuryFeeShareBps) / LibSendCurve.BPS;
        l.openerFees += openerCut;
        st.treasuryFees += treasuryCut;
        st.protocolFees += fee - openerCut - treasuryCut;
    }

    /// @dev Ported from _graduate (the original `CurveLauncher`). Moves the
    ///      raised ETH and the unsold SEND to the diamond's own ledger account,
    ///      adds them to the SEND/ETH pool with a self-call, burns the LP to a
    ///      keyless account and pays the reserve. Returns false, changing
    ///      nothing, when the AMM is absent or refuses, or when the pool fails
    ///      the guard of `LibSendCurve.graduationPlan` (R3 review): a missing or
    ///      LP-less pool is seeded at the curve's ratio, as the source's
    ///      pristine pair was; a live pool must have a 30-minute TWAP with
    ///      spot within 1% of it, and the add carries TWAP-priced minimums.
    ///      The AMM takes the amounts at its ratio and what is left over goes
    ///      to the reserve recipient with the reserve.
    function _graduate(uint256 id, LibSendCurve.Sale storage l) private returns (bool) {
        uint256 ethToPool = l.ethReserve;
        uint256 sendToPool = l.sendReserve;
        (bool ok, uint256 usedSend, uint256 usedEth, uint256 poolId) = _seed(l, ethToPool, sendToPool);
        if (!ok) return false;

        LibSendCurve.Storage storage st = LibSendCurve.s();
        st.escrowEth -= ethToPool;
        st.escrowSend -= sendToPool + l.reserveAmount;
        l.graduated = true;
        l.graduatedAt = uint64(block.timestamp);
        l.poolId = poolId;
        l.ethToPool = usedEth;
        l.sendToPool = usedSend;
        l.leftoverEth = ethToPool - usedEth;
        l.leftoverSend = sendToPool - usedSend;
        l.ethReserve = 0;
        l.sendReserve = 0;

        address recipient = l.reserveRecipient == address(0) ? LibGuard.treasury() : l.reserveRecipient;
        if (l.leftoverEth != 0) LibLedger.move(address(this), recipient, LibLedger.ETH, l.leftoverEth);
        if (l.leftoverSend != 0) LibLedger.move(address(this), recipient, LibLedger.SEND, l.leftoverSend);
        // The reserve leaves only for sales that graduate (:593-597).
        if (l.reserveAmount != 0) LibLedger.move(LibSendCurve.escrow(), recipient, LibLedger.SEND, l.reserveAmount);
        _emitGraduated(id, l, recipient);
        return true;
    }

    /// @dev Checks the pool (`graduationPlan`), moves the curve's ETH and SEND
    ///      to the diamond's own account, adds them to the pool and burns the
    ///      LP; on a failed check or a refusal, changes nothing.
    function _seed(LibSendCurve.Sale storage l, uint256 ethToPool, uint256 sendToPool)
        private
        returns (bool ok, uint256 usedSend, uint256 usedEth, uint256 poolId)
    {
        CurveGraduationView memory g = LibSendCurve.graduationPlan(ethToPool, sendToPool);
        if (g.status != CurveGraduationStatus.Ready) return (false, 0, 0, 0);
        address esc = LibSendCurve.escrow();
        LibLedger.move(esc, address(this), LibLedger.ETH, ethToPool);
        LibLedger.move(esc, address(this), LibLedger.SEND, sendToPool);
        ISendAmm amm = ISendAmm(address(this));
        uint256 liquidity;
        try amm.ammAddLiquidity(
            LibLedger.SEND, LibLedger.ETH, sendToPool, ethToPool, g.minSendToPool, g.minEthToPool, address(this), block.timestamp
        ) returns (
            uint256 a, uint256 b, uint256 minted
        ) {
            (usedSend, usedEth, liquidity) = (a, b, minted);
        } catch {
            LibLedger.move(address(this), esc, LibLedger.ETH, ethToPool);
            LibLedger.move(address(this), esc, LibLedger.SEND, sendToPool);
            return (false, 0, 0, 0);
        }
        poolId = amm.ammPoolOf(LibLedger.SEND, LibLedger.ETH);
        LibLedger.move(address(this), LibSendCurve.dead(), amm.ammLpTokenId(poolId), liquidity);
        l.lpBurned = liquidity;
        ok = true;
    }

    function _emitGraduated(uint256 id, LibSendCurve.Sale storage l, address recipient) private {
        emit ITgCurveEvents.CurveGraduated(
            id, l.poolId, l.ethToPool, l.sendToPool, l.lpBurned, l.reserveAmount, l.leftoverEth, l.leftoverSend, recipient
        );
    }
}
