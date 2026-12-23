// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {ISendAmm} from "../interfaces/ISendAmm.sol";
import {
    LibFrHarvest,
    IHarvestEvents,
    HarvestSiloInactive,
    HarvestZeroAmount,
    HarvestDepositTooSmall,
    HarvestZeroShares,
    HarvestInsufficientShares,
    HarvestTooSmall,
    HarvestKeeperOnly,
    HarvestPriceOff,
    HarvestLpBelowMinimum,
    HarvestNoPool,
    HarvestNothingToMove
} from "./libraries/LibFrHarvest.sol";

/**
 * @title HarvestFacet
 * @notice The Harvest Silo: put SEND/ETH LP shares in, get silo shares; the
 *         silo plants the LP in its farm and anyone can run its harvest,
 *         which turns the farm's SEND back into LP and plants that as well.
 * @dev    A share is a pro-rata claim on the silo's LP and on the SEND and
 *         ETH it holds waiting to be pooled; each call first collects what
 *         the farm owes (see LibFrHarvest). Pause (`frontier.harvest`) stops
 *         deposits, planting and harvests; withdrawals always work.
 */
contract HarvestFacet is Guarded {
    bytes32 private constant MODULE = LibFrHarvest.MODULE;

    /// @notice Deposits `lp` SEND/ETH LP shares into silo `siloId` for silo
    ///         shares at the current LP-per-share, and plants what it can. The
    ///         new shares also take their part of the SEND and ETH the silo
    ///         already holds for its shareholders, so the deposit pays that
    ///         part in, at par, from your ledger (`harvestPreviewDeposit`
    ///         says how much): the farm's SEND is collected first and stays
    ///         with the shares that earned it.
    function harvestDeposit(uint256 siloId, uint256 lp)
        external
        whenNotPaused(MODULE)
        nonReentrant(MODULE)
        returns (uint256 shares, uint256 sendIn, uint256 ethIn)
    {
        LibFrHarvest.Silo storage sl = LibFrHarvest.silo(siloId);
        if (!sl.active) revert HarvestSiloInactive(siloId);
        if (lp < LibFrHarvest.MIN_DEPOSIT) revert HarvestDepositTooSmall(lp, LibFrHarvest.MIN_DEPOSIT);
        LibFrHarvest.collect(siloId, sl);
        uint256 supply = sl.totalShares;
        if (supply == 0) {
            shares = lp;
        } else {
            shares = (lp * supply) / LibFrHarvest.totalAssets(sl);
            sendIn = LibFrHarvest.mulDivUp(shares, sl.sendHeld, supply);
            ethIn = LibFrHarvest.mulDivUp(shares, sl.ethHeld, supply);
        }
        if (shares == 0) revert HarvestZeroShares();
        address esc = LibFrHarvest.escrow();
        LibLedger.move(msg.sender, esc, sl.lpId, lp);
        if (sendIn != 0) LibLedger.move(msg.sender, esc, LibLedger.SEND, sendIn);
        if (ethIn != 0) LibLedger.move(msg.sender, esc, LibLedger.ETH, ethIn);
        sl.idle += lp;
        sl.sendHeld += sendIn;
        sl.ethHeld += ethIn;
        sl.totalShares = supply + shares;
        LibLedger.mint(msg.sender, LibFrHarvest.shareId(siloId), shares);
        emit IHarvestEvents.HarvestDeposited(msg.sender, siloId, lp, sendIn, ethIn, shares);
        LibFrHarvest.plant(siloId, sl);
        // once a day: depositing and withdrawing again can't be looped for points
        LibSendPower.earn(msg.sender, LibSendPower.HARVEST_DEPOSIT, 0);
    }

    /// @notice Redeems `shares` of silo `siloId` for their part of everything
    ///         the silo holds for its shareholders: LP (idle first, then out of
    ///         the farm) and the SEND and ETH waiting to be pooled, the farm's
    ///         owed SEND collected first. Always open.
    function harvestWithdraw(uint256 siloId, uint256 shares)
        external
        nonReentrant(MODULE)
        returns (uint256 lp, uint256 sendOut, uint256 ethOut)
    {
        LibFrHarvest.Silo storage sl = LibFrHarvest.silo(siloId);
        if (shares == 0) revert HarvestZeroAmount();
        uint256 sid = LibFrHarvest.shareId(siloId);
        uint256 held = LibLedger.balanceOf(msg.sender, sid);
        if (held < shares) revert HarvestInsufficientShares(held, shares);
        LibFrHarvest.collect(siloId, sl);
        uint256 supply = sl.totalShares;
        lp = (shares * LibFrHarvest.totalAssets(sl)) / supply;
        sendOut = (shares * sl.sendHeld) / supply;
        ethOut = (shares * sl.ethHeld) / supply;
        LibLedger.burn(msg.sender, sid, shares);
        sl.totalShares = supply - shares;
        if (lp > sl.idle) LibFrHarvest.unplant(siloId, sl, lp - sl.idle);
        sl.idle -= lp;
        sl.sendHeld -= sendOut;
        sl.ethHeld -= ethOut;
        address esc = LibFrHarvest.escrow();
        if (lp != 0) LibLedger.move(esc, msg.sender, sl.lpId, lp);
        if (sendOut != 0) LibLedger.move(esc, msg.sender, LibLedger.SEND, sendOut);
        if (ethOut != 0) LibLedger.move(esc, msg.sender, LibLedger.ETH, ethOut);
        emit IHarvestEvents.HarvestWithdrawn(msg.sender, siloId, shares, lp, sendOut, ethOut);
    }

    /// @notice Plants the silo's idle LP in its farm (deposits do this by
    ///         themselves; this is for LP that waited for the farm's minimum
    ///         or for the farm to reopen). Anyone may.
    function harvestPlant(uint256 siloId) external whenNotPaused(MODULE) nonReentrant(MODULE) returns (uint256 planted) {
        planted = LibFrHarvest.plant(siloId, LibFrHarvest.silo(siloId));
        if (planted == 0) revert HarvestNothingToMove(siloId);
    }

    /// @notice Runs silo `siloId`'s harvest: collects the farm's SEND (the
    ///         owner's fee to the treasury, the tip into the jar), pays you the
    ///         tip jar, swaps about half of the SEND the shares hold to ETH,
    ///         re-pools both into LP and plants it. The swap must land within the slippage band of the
    ///         TWAP, and the pool's spot price within that band too, so a
    ///         moved pool makes it revert. With no TWAP available only the
    ///         owner and its keepers may run it, priced from the pool. You
    ///         may add your own floors (`minEthOut`, `minLpOut`).
    /// @return lpMinted LP the harvest added to the silo
    function harvestRun(uint256 siloId, uint256 minEthOut, uint256 minLpOut)
        external
        whenNotPaused(MODULE)
        nonReentrant(MODULE)
        returns (uint256 lpMinted)
    {
        LibFrHarvest.Silo storage sl = LibFrHarvest.silo(siloId);
        Run memory r = _collect(siloId, sl);
        (r.swapSend, r.twapOk, r.twapOut) = _price(sl, r.toPool, r.period, r.slip);
        if (r.swapSend != 0) r.ethOut = _swap(r, minEthOut);
        lpMinted = _repool(sl, r.toPool - r.swapSend, sl.ethHeld + r.ethOut);
        if (lpMinted < minLpOut) revert HarvestLpBelowMinimum(lpMinted, minLpOut);

        sl.idle += lpMinted;
        sl.harvests += 1;
        sl.lastHarvest = uint64(block.timestamp);
        sl.totalCallerRewards += r.reward;
        sl.totalCompounded += lpMinted;
        emit IHarvestEvents.HarvestRun(
            msg.sender, siloId, r.paid, r.fee, r.reward, r.swapSend, r.ethOut, lpMinted, r.twapOk
        );
        LibFrHarvest.plant(siloId, sl);
    }

    // ------------------------------------------------------------------
    // internals
    // ------------------------------------------------------------------

    struct Run {
        uint256 paid;
        uint256 fee;
        uint256 reward;
        uint256 toPool;
        uint256 period;
        uint256 slip;
        uint256 swapSend;
        bool twapOk;
        uint256 twapOut;
        uint256 ethOut;
    }

    /// @dev Collects the farm's SEND, pays the tip jar to the caller and
    ///      takes the SEND the shares hold to pool.
    function _collect(uint256 siloId, LibFrHarvest.Silo storage sl) private returns (Run memory r) {
        LibFrHarvest.Storage storage st = LibFrHarvest.s();
        r.paid = LibFrHarvest.collect(siloId, sl);
        r.fee = (r.paid * st.feeBps) / LibFrHarvest.BPS;
        r.toPool = sl.sendHeld;
        if (r.toPool < LibFrHarvest.MIN_HARVEST) revert HarvestTooSmall(r.toPool, LibFrHarvest.MIN_HARVEST);
        sl.sendHeld = 0; // pooled now; what the pool's ratio leaves over comes back in _repool
        r.reward = sl.tipJar;
        sl.tipJar = 0;
        r.period = st.twapPeriod;
        r.slip = st.slippageBps;
        if (r.reward != 0) LibLedger.move(LibFrHarvest.escrow(), msg.sender, LibLedger.SEND, r.reward);
    }

    /// @dev Sizes the swap (half the SEND, less what the held ETH already
    ///      pairs with) and checks the pool against its TWAP.
    function _price(LibFrHarvest.Silo storage sl, uint256 toPool, uint256 period, uint256 slip)
        private
        view
        returns (uint256 swapSend, bool ok, uint256 twapOut)
    {
        (uint256 rEth, uint256 rSend) = _reserves(sl.poolId);
        uint256 sendForEth = (sl.ethHeld * rSend) / rEth;
        swapSend = sendForEth >= toPool ? 0 : (toPool - sendForEth) / 2;
        uint256 probe = swapSend != 0 ? swapSend : toPool;
        (ok, twapOut) = LibFrHarvest.twapOut(sl.poolId, probe, period);
        if (ok) {
            uint256 spotOut = (probe * rEth) / rSend;
            if (!LibFrHarvest.within(spotOut, twapOut, slip)) revert HarvestPriceOff(spotOut, twapOut);
        } else if (!LibFrHarvest.isKeeper(msg.sender)) {
            revert HarvestKeeperOnly(msg.sender);
        }
    }

    /// @dev Swaps `r.swapSend` SEND to ETH through the AMM, at least the TWAP
    ///      (or, keepers without a TWAP, the pool's quote) less the slippage.
    function _swap(Run memory r, uint256 minEthOut) private returns (uint256 out) {
        ISendAmm amm = ISendAmm(address(this));
        uint256[] memory path = new uint256[](2);
        path[0] = LibLedger.SEND;
        path[1] = LibLedger.ETH;
        uint256 expected = r.twapOk ? r.twapOut : amm.ammQuoteExactIn(path, r.swapSend);
        uint256 floor = (expected * (LibFrHarvest.BPS - r.slip)) / LibFrHarvest.BPS;
        if (minEthOut > floor) floor = minEthOut;
        address esc = LibFrHarvest.escrow();
        LibLedger.move(esc, address(this), LibLedger.SEND, r.swapSend);
        out = amm.ammSwapExactIn(path, r.swapSend, floor, esc, block.timestamp);
    }

    /// @dev Adds the SEND and ETH to the pool for LP (minted to the escrow);
    ///      whatever the pool's ratio leaves over stays held for the shares.
    function _repool(LibFrHarvest.Silo storage sl, uint256 sendSide, uint256 ethSide) private returns (uint256 lp) {
        address esc = LibFrHarvest.escrow();
        LibLedger.move(esc, address(this), LibLedger.SEND, sendSide);
        LibLedger.move(esc, address(this), LibLedger.ETH, ethSide);
        (uint256 usedSend, uint256 usedEth, uint256 minted) =
            ISendAmm(address(this)).ammAddLiquidity(LibLedger.SEND, LibLedger.ETH, sendSide, ethSide, 0, 0, esc, block.timestamp);
        sl.sendHeld = sendSide - usedSend;
        sl.ethHeld = ethSide - usedEth;
        if (sl.sendHeld != 0) LibLedger.move(address(this), esc, LibLedger.SEND, sl.sendHeld);
        if (sl.ethHeld != 0) LibLedger.move(address(this), esc, LibLedger.ETH, sl.ethHeld);
        lp = minted;
    }

    /// @dev The SEND/ETH pool's reserves as (ETH, SEND).
    function _reserves(uint256 poolId) private view returns (uint256 rEth, uint256 rSend) {
        (uint256 t0,, uint256 r0, uint256 r1) = ISendAmm(address(this)).ammReserves(poolId);
        (rEth, rSend) = t0 == LibLedger.ETH ? (r0, r1) : (r1, r0);
        if (rEth == 0 || rSend == 0) revert HarvestNoPool();
    }
}
