// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {
    LibFrLendVault,
    ILendVaultEvents,
    LendVaultLoan,
    LendVaultTerms,
    LendVaultStatus,
    LendVaultCollectionClosed,
    LendVaultFloorUnset,
    LendVaultFloorStale,
    LendVaultPrincipalTooSmall,
    LendVaultPrincipalAboveMax,
    LendVaultInsufficientLiquidity,
    LendVaultNotTokenOwner,
    LendVaultTooManyActiveLoans,
    LendVaultNotBorrower,
    LendVaultNotSeizable,
    LendVaultNotInHall,
    LendVaultPriceAboveMax,
    LendVaultNothingToRepay,
    LendVaultFrozen,
    LendVaultDepositAboveMax,
    LendVaultZeroShares,
    LendVaultZeroAmount,
    LendVaultRedeemAboveMax,
    LendVaultWithdrawAboveMax,
    LendVaultSlippage
} from "./libraries/LibFrLendVault.sol";

/**
 * @title LendVaultFacet
 * @notice The pooled NFT lending vault: depositors pool ledger ETH for vault
 *         shares; borrowers pledge a ledger NFT (a bare, idle hero, a gear
 *         piece or a drop NFT) and draw ETH up to the owner's loan-to-value
 *         share of the collection's pushed floor; they repay principal plus
 *         simple interest by the deadline, or after one hour of grace anyone
 *         may hand the NFT to the vault's hall, where it is sold to make the
 *         depositors whole. Shares redeem for their pro-rata ETH while the
 *         vault holds it idle.
 * @dev    Deposits buy shares at the entry price (realized value plus unpaid
 *         interest and what the hall would recover); redemptions and
 *         withdrawals pay the exit price (realized value only). See
 *         LibFrLendVault. Pause (key `frontier.lendVault`) stops deposits and
 *         new loans only; withdrawals, repayments, seizures, surrenders and
 *         hall sales stay open. From a loan's deadline until it is repaid or
 *         seized, deposits and withdrawals are refused (`LendVaultFrozen`) so
 *         nobody trades shares at prices that still count it at par.
 */
contract LendVaultFacet is Guarded {
    bytes32 private constant MODULE = LibFrLendVault.MODULE;

    // ------------------------------------------------------------------
    // depositors
    // ------------------------------------------------------------------

    /// @notice Adds `assets` of the caller's ledger ETH (send it as
    ///         `msg.value` or deposit it first) to the vault for shares at the
    ///         entry price, rounded down: the deposit pays its part of unpaid
    ///         interest and of what the hall would recover. At most the
    ///         deposit cap minus what the vault already holds and lends.
    /// @param minShares the fewest shares the caller accepts
    function lendVaultDeposit(uint256 assets, uint256 minShares)
        external
        payable
        whenNotPaused(MODULE)
        nonReentrant(MODULE)
        returns (uint256 shares)
    {
        LibLedger.wrapValue();
        if (assets == 0) revert LendVaultZeroAmount();
        if (LibFrLendVault.hasOverdueLoan()) revert LendVaultFrozen();
        uint256 max = LibFrLendVault.maxDeposit(false);
        if (assets > max) revert LendVaultDepositAboveMax(assets, max);
        shares = LibFrLendVault.sharesIn(assets);
        if (shares == 0) revert LendVaultZeroShares();
        if (shares < minShares) revert LendVaultSlippage(shares, minShares);
        LibLedger.move(msg.sender, LibFrLendVault.escrow(), LibLedger.ETH, assets);
        LibFrLendVault.s().idle += assets;
        LibLedger.mint(msg.sender, LibFrLendVault.SHARE_ID, shares);
        emit ILendVaultEvents.LendVaultDeposited(msg.sender, assets, shares);
        // once a day: depositing and redeeming again can't be looped for points
        if (assets >= LibSendPower.DUST_ETH) LibSendPower.earn(msg.sender, LibSendPower.LEND_VAULT_DEPOSIT, 0);
    }

    /// @notice Burns `shares` of the caller's for their ETH at the exit price
    ///         (realized value only), rounded down. Only ETH sitting idle can
    ///         leave: lent-out principal comes back as borrowers repay.
    /// @param minAssets the least ETH the caller accepts
    function lendVaultRedeem(uint256 shares, uint256 minAssets)
        external
        nonReentrant(MODULE)
        returns (uint256 assets)
    {
        if (shares == 0) revert LendVaultZeroAmount();
        if (LibFrLendVault.hasOverdueLoan()) revert LendVaultFrozen();
        uint256 max = LibFrLendVault.maxRedeem(msg.sender);
        if (shares > max) revert LendVaultRedeemAboveMax(shares, max);
        assets = LibFrLendVault.assetsOut(shares);
        if (assets == 0) revert LendVaultZeroAmount();
        if (assets < minAssets) revert LendVaultSlippage(assets, minAssets);
        _payOut(shares, assets);
    }

    /// @notice Takes exactly `assets` of ETH out, burning the shares that
    ///         cost at the exit price, rounded up.
    /// @param maxShares the most shares the caller lets it burn
    function lendVaultWithdraw(uint256 assets, uint256 maxShares)
        external
        nonReentrant(MODULE)
        returns (uint256 shares)
    {
        if (assets == 0) revert LendVaultZeroAmount();
        if (LibFrLendVault.hasOverdueLoan()) revert LendVaultFrozen();
        uint256 max = LibFrLendVault.maxWithdraw(msg.sender);
        if (assets > max) revert LendVaultWithdrawAboveMax(assets, max);
        shares = LibFrLendVault.sharesOutUp(assets);
        if (shares > maxShares) revert LendVaultSlippage(shares, maxShares);
        _payOut(shares, assets);
    }

    // ------------------------------------------------------------------
    // borrowers
    // ------------------------------------------------------------------

    /// @notice Pledges `tokenId` and draws `principal` of the vault's ETH,
    ///         less the origination fee, at the collection's terms. The NFT
    ///         sits in the vault's escrow until the loan is paid off.
    /// @dev    Refused when the collection is closed, its floor was never
    ///         pushed or is older than 6 hours, the principal is below
    ///         0.01 ETH or above floor × LTV, or the vault lacks the ETH.
    function lendVaultBorrow(uint256 tokenId, uint256 principal)
        external
        whenNotPaused(MODULE)
        nonReentrant(MODULE)
        returns (uint256 loanId)
    {
        LibFrLendVault.Storage storage st = LibFrLendVault.s();
        uint256 collection = LibFrLendVault.collateralOf(tokenId);
        LendVaultTerms storage t = st.terms[collection];
        if (!t.enabled) revert LendVaultCollectionClosed(collection);
        if (t.floorUpdatedAt == 0 || t.floorWei == 0) revert LendVaultFloorUnset(collection);
        if (block.timestamp > t.floorUpdatedAt + LibFrLendVault.FLOOR_MAX_AGE) {
            revert LendVaultFloorStale(collection, t.floorUpdatedAt);
        }
        uint256 ceiling = (t.floorWei * t.ltvBps) / LibFrLendVault.BPS;
        if (principal > ceiling) revert LendVaultPrincipalAboveMax(principal, ceiling);
        if (principal < LibFrLendVault.MIN_PRINCIPAL) revert LendVaultPrincipalTooSmall(principal);
        if (principal > st.idle) revert LendVaultInsufficientLiquidity(principal, st.idle);
        if (LibLedger.ownerOf(tokenId) != msg.sender) revert LendVaultNotTokenOwner(tokenId, msg.sender);
        if (st.active.length >= LibFrLendVault.MAX_ACTIVE_LOANS) revert LendVaultTooManyActiveLoans();

        loanId = ++st.loanCount;
        LendVaultLoan storage l = st.loans[loanId];
        l.id = loanId;
        l.borrower = msg.sender;
        l.tokenId = tokenId;
        l.collection = collection;
        l.borrowed = principal;
        l.principal = principal;
        l.aprBps = t.aprBps;
        l.startedAt = uint64(block.timestamp);
        l.lastAccrualAt = uint64(block.timestamp);
        l.deadline = uint64(block.timestamp + t.duration);
        l.status = LendVaultStatus.ACTIVE;
        uint256 fee = (principal * st.originationFeeBps) / LibFrLendVault.BPS;
        l.originationFee = fee;
        l.interestFeeBps = st.interestFeeBps;
        LibFrLendVault.track(l);

        st.loanOfToken[tokenId] = loanId;
        st.loansOf[msg.sender].push(loanId);
        st.activeLoansOf[collection] += 1;
        LibFrLendVault.addActive(loanId);
        st.principalOutstanding += principal;
        st.idle -= principal;
        st.totalBorrowed += principal;

        address esc = LibFrLendVault.escrow();
        LibLedger.move(msg.sender, esc, tokenId, 1);
        if (fee != 0) LibLedger.move(esc, LibGuard.treasury(), LibLedger.ETH, fee);
        LibLedger.move(esc, msg.sender, LibLedger.ETH, principal - fee);
        emit ILendVaultEvents.LendVaultBorrowed(loanId, msg.sender, tokenId, principal, fee, l.deadline);
    }

    /// @notice Pays down a loan from the caller's ledger ETH (send it as
    ///         `msg.value` or deposit it first): interest first, then
    ///         principal. `amount` above the debt is trimmed to the debt and
    ///         only that is taken (the return value says how much). Anyone may
    ///         pay; the NFT only ever goes back to the borrower, once the debt
    ///         is cleared. Open while paused, and after the deadline until
    ///         someone seizes the loan. The treasury's share of the interest is
    ///         the one fixed when the loan was drawn.
    /// @return paid what was actually applied
    function lendVaultRepay(uint256 loanId, uint256 amount)
        external
        payable
        nonReentrant(MODULE)
        returns (uint256 paid)
    {
        // a deadline runs against the borrower: a ledger pause must not stop them paying
        LibLedger.wrapValueEvenIfPaused();
        LibFrLendVault.Storage storage st = LibFrLendVault.s();
        LendVaultLoan storage l = LibFrLendVault.activeLoan(loanId);
        if (amount == 0) revert LendVaultNothingToRepay();
        LibFrLendVault.untrack(l);
        LibFrLendVault.accrue(l);

        uint256 owed = l.accruedInterest + l.principal;
        paid = amount > owed ? owed : amount;
        uint256 interestPaid = paid > l.accruedInterest ? l.accruedInterest : paid;
        uint256 principalPaid = paid - interestPaid;
        l.accruedInterest -= interestPaid;
        l.principal -= principalPaid;
        l.interestPaid += interestPaid;
        st.principalOutstanding -= principalPaid;
        uint256 fee = (interestPaid * l.interestFeeBps) / LibFrLendVault.BPS;
        st.idle += paid - fee;
        st.totalInterestEarned += interestPaid - fee;

        LibLedger.move(msg.sender, LibFrLendVault.escrow(), LibLedger.ETH, paid - fee);
        if (fee != 0) LibLedger.move(msg.sender, LibGuard.treasury(), LibLedger.ETH, fee);
        emit ILendVaultEvents.LendVaultRepaid(loanId, msg.sender, interestPaid, principalPaid, fee);

        if (l.principal == 0 && l.accruedInterest == 0) {
            l.status = LendVaultStatus.REPAID;
            l.closedAt = block.timestamp;
            st.activeLoansOf[l.collection] -= 1;
            LibFrLendVault.removeActive(loanId);
            delete st.loanOfToken[l.tokenId];
            LibLedger.move(LibFrLendVault.escrow(), l.borrower, l.tokenId, 1);
            emit ILendVaultEvents.LendVaultLoanClosed(loanId, l.borrower, l.tokenId);
            // the borrower, for a loan that ran its course (a day, or to its deadline if sooner)
            uint256 ran = uint256(l.startedAt) + 1 days < l.deadline ? uint256(l.startedAt) + 1 days : l.deadline;
            if (block.timestamp >= ran) LibSendPower.earn(l.borrower, LibSendPower.LEND_VAULT_REPAY, LibSendPower.ref1(loanId));
        } else {
            LibFrLendVault.track(l);
        }
    }

    /// @notice After the deadline plus one hour, anyone hands the loan's NFT
    ///         to the vault's hall. Its principal leaves the exit price at
    ///         once (the entry price keeps what the sale would recover) and
    ///         this lifts the deposit and withdrawal freeze. Nothing calls
    ///         this on a timer.
    function lendVaultSeize(uint256 loanId) external nonReentrant(MODULE) {
        LendVaultLoan storage l = LibFrLendVault.activeLoan(loanId);
        uint256 seizableAt = uint256(l.deadline) + LibFrLendVault.SEIZE_GRACE + 1;
        if (block.timestamp < seizableAt) revert LendVaultNotSeizable(loanId, seizableAt);
        LibFrLendVault.seize(loanId, l, false);
    }

    /// @notice The borrower hands the NFT to the vault instead of repaying,
    ///         at any time. Anything the hall sale brings above the debt still
    ///         goes to them.
    function lendVaultSurrender(uint256 loanId) external nonReentrant(MODULE) {
        LendVaultLoan storage l = LibFrLendVault.activeLoan(loanId);
        if (msg.sender != l.borrower) revert LendVaultNotBorrower(loanId, msg.sender);
        LibFrLendVault.seize(loanId, l, true);
    }

    /// @notice Buys an NFT from the hall at its asking price, from the
    ///         caller's ledger ETH (send it as `msg.value` or deposit it
    ///         first). The vault is made whole first, up to the debt it wrote
    ///         off; every wei above the debt goes to the borrower, whose NFT
    ///         it was. A shortfall is a loss the depositors already took.
    /// @param maxPrice the most the caller pays (the owner may reprice)
    function lendVaultBuyDefaulted(uint256 loanId, uint256 maxPrice)
        external
        payable
        nonReentrant(MODULE)
        returns (uint256 price)
    {
        LibLedger.wrapValue();
        LibFrLendVault.Storage storage st = LibFrLendVault.s();
        LendVaultLoan storage l = LibFrLendVault.loan(loanId);
        if (l.status != LendVaultStatus.IN_HALL) revert LendVaultNotInHall(loanId);
        price = l.hallPrice;
        if (price > maxPrice) revert LendVaultPriceAboveMax(price, maxPrice);

        uint256 recovered = price > l.hallDebt ? l.hallDebt : price;
        uint256 surplus = price - recovered;
        st.seizedPrincipal -= l.principal;
        st.hallRecoverable -= recovered; // recovered = min(hallPrice, hallDebt), what the entry price counted
        st.idle += recovered;
        st.totalRecovered += recovered;
        l.principal = 0;
        l.accruedInterest = 0;
        l.status = LendVaultStatus.SOLD;
        l.hallProceeds = price;
        l.hallBuyer = msg.sender;
        l.closedAt = block.timestamp;
        LibFrLendVault.removeHall(loanId);
        delete st.loanOfToken[l.tokenId];

        address esc = LibFrLendVault.escrow();
        LibLedger.move(msg.sender, esc, LibLedger.ETH, recovered);
        if (surplus != 0) LibLedger.move(msg.sender, l.borrower, LibLedger.ETH, surplus);
        LibLedger.move(esc, msg.sender, l.tokenId, 1);
        emit ILendVaultEvents.LendVaultHallSold(loanId, msg.sender, price, recovered, surplus);
    }

    // ------------------------------------------------------------------
    // internals
    // ------------------------------------------------------------------

    function _payOut(uint256 shares, uint256 assets) private {
        LibLedger.burn(msg.sender, LibFrLendVault.SHARE_ID, shares);
        LibFrLendVault.s().idle -= assets;
        LibLedger.move(LibFrLendVault.escrow(), msg.sender, LibLedger.ETH, assets);
        emit ILendVaultEvents.LendVaultWithdrawn(msg.sender, assets, shares);
    }
}
