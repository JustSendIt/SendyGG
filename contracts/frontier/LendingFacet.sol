// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibSendMath} from "../farms/libraries/LibSendMath.sol";
import {
    LibFrLending,
    ILendingEvents,
    LendingPriceView,
    LendingZeroAmount,
    LendingBelowMinimum,
    LendingSupplyCapExceeded,
    LendingBorrowCapExceeded,
    LendingInsufficientLiquidity,
    LendingInsufficientShares,
    LendingPoolInsolvent,
    LendingInsufficientCollateral,
    LendingExceedsLtv,
    LendingNoDebt,
    LendingOracleUnavailable
} from "./libraries/LibFrLending.sol";

/**
 * @title LendingFacet
 * @notice The credit union's counter: lenders supply ETH or SEND into its
 *         pool for a share of the interest; borrowers post the other
 *         currency as collateral and borrow up to the pool's LTV at the
 *         oracle price; interest accrues every second; debt is repaid by
 *         anyone. Liquidations are in `LendingLiquidateFacet`.
 * @dev    Pools are keyed by the asset they lend (ledger ETH 1, SEND 2);
 *         a position in the ETH pool posts SEND, one in the SEND pool posts
 *         ETH, and the two are separate. Every value moves inside the
 *         ledger, through the module's escrow (`frontier.lending`).
 *
 *         Pause (key `frontier.lending`) stops what adds risk: supplying,
 *         borrowing and taking collateral out. Withdrawing supply (as far as
 *         the cash allows), posting collateral, repaying and liquidating
 *         always work, and interest keeps running.
 *
 *         Borrowing and taking collateral out of an indebted position wait
 *         for the sequencer beacon when it is installed: after an outage the
 *         pool's prices are stale until the grace period has passed.
 */
contract LendingFacet is Guarded {
    bytes32 private constant MODULE = LibFrLending.MODULE;

    // ------------------------------------------------------------------
    // lenders
    // ------------------------------------------------------------------

    /// @notice Supplies `amount` of the caller's ledger `asset` (ETH 1 or
    ///         SEND 2; send ETH as `msg.value` or deposit it first) to that
    ///         pool, for shares of everything the pool owns.
    /// @return shares The shares minted (rounded down).
    function lendingSupply(uint256 asset, uint256 amount)
        external
        payable
        whenNotPaused(MODULE)
        nonReentrant(MODULE)
        returns (uint256 shares)
    {
        LibLedger.wrapValue();
        LibFrLending.Pool storage p = LibFrLending.accrue(asset);
        uint256 minimum = LibFrLending.minAmount(asset);
        if (amount < minimum) revert LendingBelowMinimum(amount, minimum);
        uint256 assets = LibFrLending.lenderAssets(p, LibFrLending.totalDebt(p, p.borrowIndex), p.reserves);
        if (assets + amount > p.supplyCap) revert LendingSupplyCapExceeded(assets + amount, p.supplyCap);
        if (p.totalShares == 0) {
            shares = amount;
        } else {
            if (assets == 0) revert LendingPoolInsolvent(asset);
            shares = LibSendMath.mulDiv(amount, p.totalShares, assets);
        }
        if (shares == 0) revert LendingZeroAmount();
        LibLedger.move(msg.sender, LibFrLending.escrow(), asset, amount);
        p.cash += amount;
        p.totalShares += shares;
        LibFrLending.s().shares[asset][msg.sender] += shares;
        emit ILendingEvents.LendingSupplied(asset, msg.sender, amount, shares);
        // at least the pool's minimum; once a day, so supplying and withdrawing again can't be looped
        LibSendPower.earn(msg.sender, LibSendPower.LENDING_SUPPLY, 0);
    }

    /// @notice Takes `amount` of `asset` out of the caller's supply
    ///         (`type(uint256).max` for all of it), as far as the pool's free
    ///         cash allows.
    /// @return out    What the caller received.
    /// @return burned The shares burned (rounded up for a set amount).
    function lendingWithdraw(uint256 asset, uint256 amount)
        external
        nonReentrant(MODULE)
        returns (uint256 out, uint256 burned)
    {
        LibFrLending.Pool storage p = LibFrLending.accrue(asset);
        mapping(address => uint256) storage book = LibFrLending.s().shares[asset];
        uint256 mine = book[msg.sender];
        uint256 assets = LibFrLending.lenderAssets(p, LibFrLending.totalDebt(p, p.borrowIndex), p.reserves);
        if (amount == type(uint256).max) {
            burned = mine;
            out = p.totalShares == 0 ? 0 : LibSendMath.mulDiv(mine, assets, p.totalShares);
        } else {
            if (amount == 0 || assets == 0) revert LendingZeroAmount();
            burned = LibFrLending.mulDivUp(amount, p.totalShares, assets);
            out = amount;
            if (burned > mine) revert LendingInsufficientShares(mine, burned);
        }
        if (out == 0) revert LendingZeroAmount();
        uint256 free = LibFrLending.available(p, p.reserves);
        if (out > free) revert LendingInsufficientLiquidity(free, out);
        book[msg.sender] = mine - burned;
        p.totalShares -= burned;
        p.cash -= out;
        LibLedger.move(LibFrLending.escrow(), msg.sender, asset, out);
        emit ILendingEvents.LendingWithdrawn(asset, msg.sender, out, burned);
    }

    // ------------------------------------------------------------------
    // borrowers
    // ------------------------------------------------------------------

    /// @notice Posts `amount` of collateral to the caller's position in pool
    ///         `asset`: SEND for the ETH pool, ETH for the SEND pool.
    function lendingDepositCollateral(uint256 asset, uint256 amount) external payable nonReentrant(MODULE) {
        LibLedger.wrapValue();
        LibFrLending.Pool storage p = LibFrLending.pool(asset);
        if (amount == 0) revert LendingZeroAmount();
        LibLedger.move(msg.sender, LibFrLending.escrow(), LibFrLending.other(asset), amount);
        LibFrLending.s().positions[asset][msg.sender].collateral += amount;
        p.totalCollateral += amount;
        LibFrLending.track(asset, msg.sender);
        emit ILendingEvents.LendingCollateralDeposited(asset, msg.sender, amount);
    }

    /// @notice Takes `amount` of collateral back (`type(uint256).max` for all
    ///         of it). With debt left, what stays must still cover it at the
    ///         pool's LTV, priced the borrower's worse way.
    /// @dev A position with no debt leaves even while the module is paused: a
    ///      pause stops new risk (borrowing, and taking collateral out from
    ///      under a debt), never an exit that owes nothing. Liquidations stay
    ///      open in a pause, so the collateral's owner must have a way out too:
    ///      repay (never paused), then withdraw.
    function lendingWithdrawCollateral(uint256 asset, uint256 amount) external nonReentrant(MODULE) returns (uint256 out) {
        LibFrLending.Pool storage p = LibFrLending.accrue(asset);
        LibFrLending.Position storage pos = LibFrLending.s().positions[asset][msg.sender];
        out = amount == type(uint256).max ? pos.collateral : amount;
        if (out == 0) revert LendingZeroAmount();
        if (out > pos.collateral) revert LendingInsufficientCollateral(pos.collateral, out);
        pos.collateral -= out;
        p.totalCollateral -= out;
        if (pos.scaledDebt != 0) {
            LibGuard.enforceNotPaused(MODULE);
            _requireWithinLtv(asset, p, pos);
        }
        LibLedger.move(LibFrLending.escrow(), msg.sender, LibFrLending.other(asset), out);
        LibFrLending.untrackIfEmpty(asset, msg.sender);
        emit ILendingEvents.LendingCollateralWithdrawn(asset, msg.sender, out);
    }

    /// @notice Borrows `amount` of the pool's asset against the caller's
    ///         collateral, up to the pool's LTV (the debt, interest included,
    ///         priced the borrower's worse way).
    /// @return debt The caller's whole debt in that pool afterwards.
    function lendingBorrow(uint256 asset, uint256 amount)
        external
        whenNotPaused(MODULE)
        nonReentrant(MODULE)
        returns (uint256 debt)
    {
        LibFrLending.Pool storage p = LibFrLending.accrue(asset);
        uint256 minimum = LibFrLending.minAmount(asset);
        if (amount < minimum) revert LendingBelowMinimum(amount, minimum);
        uint256 free = LibFrLending.available(p, p.reserves);
        if (amount > free) revert LendingInsufficientLiquidity(free, amount);
        uint256 total = LibFrLending.totalDebt(p, p.borrowIndex) + amount;
        if (total > p.borrowCap) revert LendingBorrowCapExceeded(total, p.borrowCap);
        LibFrLending.Position storage pos = LibFrLending.s().positions[asset][msg.sender];
        LibFrLending.addDebt(p, pos, LibFrLending.mulDivUp(amount, LibFrLending.RAY, p.borrowIndex));
        debt = _requireWithinLtv(asset, p, pos);
        p.cash -= amount;
        LibLedger.move(LibFrLending.escrow(), msg.sender, asset, amount);
        LibFrLending.track(asset, msg.sender);
        emit ILendingEvents.LendingBorrowed(asset, msg.sender, amount, debt);
    }

    /// @notice Repays up to `amount` of `borrower`'s debt in pool `asset`
    ///         from the caller's ledger (`type(uint256).max`, or anything at
    ///         or above the debt, repays it all). Works while paused.
    /// @return paid What was taken.
    function lendingRepay(uint256 asset, address borrower, uint256 amount)
        external
        payable
        nonReentrant(MODULE)
        returns (uint256 paid)
    {
        LibLedger.wrapValueEvenIfPaused();
        LibFrLending.Pool storage p = LibFrLending.accrue(asset);
        LibFrLending.Position storage pos = LibFrLending.s().positions[asset][borrower];
        uint256 debt = LibFrLending.debtOf(pos, p.borrowIndex);
        if (debt == 0) revert LendingNoDebt(borrower);
        paid = amount >= debt ? debt : amount;
        if (paid == 0) revert LendingZeroAmount();
        LibLedger.move(msg.sender, LibFrLending.escrow(), asset, paid);
        p.cash += paid;
        LibFrLending.reduceDebt(p, pos, paid, debt);
        LibFrLending.untrackIfEmpty(asset, borrower);
        uint256 left = LibFrLending.debtOf(pos, p.borrowIndex);
        emit ILendingEvents.LendingRepaid(asset, msg.sender, borrower, paid, left);
        // the borrower, when the debt is cleared (whoever paid it): once a day
        if (left == 0) LibSendPower.earn(borrower, LibSendPower.LENDING_REPAY, 0);
    }

    /// @notice Brings a pool's interest up to now (every action does this
    ///         itself; this is for keepers and readers).
    function lendingAccrue(uint256 asset) external nonReentrant(MODULE) returns (uint256 borrowIndex) {
        return LibFrLending.accrue(asset).borrowIndex;
    }

    // ------------------------------------------------------------------
    // internals
    // ------------------------------------------------------------------

    /// @dev Reverts unless the position's debt is within LTV of its
    ///      collateral, priced the borrower's worse way, and the beacon
    ///      says prices are fresh. Returns the debt.
    function _requireWithinLtv(uint256 asset, LibFrLending.Pool storage p, LibFrLending.Position storage pos)
        private
        view
        returns (uint256 debt)
    {
        LibFrLending.requireSequencer();
        LendingPriceView memory v = LibFrLending.readPrice();
        if (!v.ok) revert LendingOracleUnavailable(v.twapStatus);
        debt = LibFrLending.debtOf(pos, p.borrowIndex);
        (uint256 cv, uint256 dv) =
            LibFrLending.values(asset, pos.collateral, debt, LibFrLending.borrowPrice(asset, v));
        uint256 maxValue = (cv * p.ltvBps) / LibFrLending.BPS;
        if (dv > maxValue) revert LendingExceedsLtv(dv, maxValue);
    }
}
