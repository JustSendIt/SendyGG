// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibRhAccounts} from "../sendrh/libraries/LibRhAccounts.sol";
import "./libraries/LibWardrobe.sol";

/**
 * @title WardrobeLendFacet
 * @notice Lending copies from one Send ID to another (contracts/sendlings/WARDROBE.md "Lending"). The lender's
 *         wallet moves the copies into the loan escrow (kept apart from the worn one); while the loan is live the
 *         borrower may wear them on its own Sendlings (`wardrobeEquip`, booked there, never moved), and the moment
 *         it expires they stop counting, with no transaction. Ending a loan pulls its copies off every Sendling
 *         wearing them and sends them back to the wallet they came from: the borrower returns them at any time,
 *         the lender reclaims them after the expiry (or at any time when the loan is revocable).
 *
 *         A loan may ask an upfront SEND rent, paid by the borrower's wallet straight to the lender's wallet when
 *         it takes the loan; a rented loan is never revocable, so the term the borrower paid for is the term it
 *         gets. A free loan is an offer too, taken with `wardrobeTakeFreeLoan` (relayable), so nobody fills another
 *         Send ID's sixteen live loans unasked.
 *
 *         Lending and taking a rented loan are the wallets' own calls (`walletActor`); returning and reclaiming
 *         are relayable, and stay open while the module is paused, so a pause never traps a copy.
 */
contract WardrobeLendFacet is Guarded, IWardrobeEvents {
    bytes32 private constant MODULE = LibWardrobe.MODULE;

    /// @notice Lends `amount` copies (1 to 10) of `typeId` from the calling wallet to Send ID `toAccount` until
    ///         `expiry` (an hour to 90 days from now). Every loan is an offer until the borrower takes it, so nobody
    ///         can fill another Send ID's loan list unasked: a free one (`rent` 0) with `wardrobeTakeFreeLoan`, a
    ///         rented one by paying that much SEND wei (`wardrobeAcceptLoan`; it must not be `revocable`).
    function wardrobeLend(uint256 typeId, uint256 amount, uint256 toAccount, uint64 expiry, bool revocable, uint256 rent)
        external
        nonReentrant(MODULE)
        whenNotPaused(MODULE)
        returns (uint256 loanId)
    {
        uint256 account = LibRhAccounts.walletActor();
        LibRhAccounts.requireActive(account);
        _checkTerms(account, typeId, amount, toAccount, expiry, revocable, rent);
        loanId = _record(account, typeId, amount, toAccount, expiry, revocable, rent);
        LibLedger.move(msg.sender, LibWardrobe.loanEscrow(), LibWardrobe.ledgerId(typeId), amount);
        emit WardrobeLent(loanId, account, toAccount, typeId, amount, expiry, revocable, rent);
    }

    /// @notice The borrower takes free loan `loanId` (rent 0) before it expires: from then on its Sendlings may wear
    ///         the copies. Relayable (no money moves).
    function wardrobeTakeFreeLoan(uint256 loanId) external nonReentrant(MODULE) whenNotPaused(MODULE) {
        uint256 account = LibRhAccounts.actor();
        LibRhAccounts.requireActive(account);
        WardrobeLoan storage l = LibWardrobe.loanOf(loanId);
        if (l.state != LibWardrobe.LOAN_OFFERED) revert WardrobeLoanNotOffered(loanId);
        if (account != l.borrower) revert WardrobeNotBorrower(loanId, account);
        if (l.rent != 0) revert WardrobeLoanNotFree(loanId);
        if (block.timestamp >= l.expiry) revert WardrobeLoanExpired(loanId, l.expiry);
        LibWardrobe.goLive(loanId, l);
        emit WardrobeLoanAccepted(loanId, account, 0);
        LibSendPower.earn(l.lenderWallet, LibSendPower.WARDROBE_LEND, LibSendPower.ref1(loanId));
    }

    /// @notice The borrower takes rented loan `loanId` before it expires, paying its rent (at most `maxRent` SEND
    ///         wei) from the calling wallet's ledger SEND to the lender's wallet. The wallet's own call.
    function wardrobeAcceptLoan(uint256 loanId, uint256 maxRent) external nonReentrant(MODULE) whenNotPaused(MODULE) {
        uint256 account = LibRhAccounts.walletActor();
        LibRhAccounts.requireActive(account);
        WardrobeLoan storage l = LibWardrobe.loanOf(loanId);
        if (l.state != LibWardrobe.LOAN_OFFERED) revert WardrobeLoanNotOffered(loanId);
        if (account != l.borrower) revert WardrobeNotBorrower(loanId, account);
        if (block.timestamp >= l.expiry) revert WardrobeLoanExpired(loanId, l.expiry);
        uint256 rent = l.rent;
        if (rent == 0) revert WardrobeLoanNotFree(loanId); // (a free loan: wardrobeTakeFreeLoan, relayable)
        if (rent > maxRent) revert WardrobeRentAbove(loanId, rent, maxRent);
        LibWardrobe.goLive(loanId, l);
        LibLedger.move(msg.sender, l.lenderWallet, LibLedger.SEND, rent);
        emit WardrobeLoanAccepted(loanId, account, rent);
        LibSendPower.earn(l.lenderWallet, LibSendPower.WARDROBE_LEND, LibSendPower.ref1(loanId));
    }

    /// @notice The borrower gives loan `loanId` back at any time (or turns down an offer it hasn't taken): its
    ///         copies come off every Sendling wearing them and go back to the lender's wallet. Relayable; open
    ///         while paused.
    function wardrobeReturn(uint256 loanId) external nonReentrant(MODULE) {
        uint256 account = LibRhAccounts.actor();
        WardrobeLoan storage l = LibWardrobe.loanOf(loanId);
        uint8 state = l.state;
        if (state == LibWardrobe.LOAN_ENDED) revert WardrobeLoanOver(loanId);
        if (account != l.borrower) revert WardrobeNotBorrower(loanId, account);
        LibWardrobe.end(loanId, l, account, state == LibWardrobe.LOAN_LIVE ? LibWardrobe.END_RETURNED : LibWardrobe.END_DECLINED);
    }

    /// @notice The lender takes loan `loanId`'s copies back to its wallet, pulled off every Sendling wearing them:
    ///         an offer nobody took at any time, a live loan once it has expired, or at any time when it is
    ///         revocable. Relayable; open while paused.
    function wardrobeReclaim(uint256 loanId) external nonReentrant(MODULE) {
        uint256 account = LibRhAccounts.actor();
        WardrobeLoan storage l = LibWardrobe.loanOf(loanId);
        uint8 state = l.state;
        if (state == LibWardrobe.LOAN_ENDED) revert WardrobeLoanOver(loanId);
        if (account != l.lender) revert WardrobeNotLender(loanId, account);
        if (state == LibWardrobe.LOAN_LIVE && !l.revocable && block.timestamp < l.expiry) revert WardrobeLoanRunning(loanId, l.expiry);
        LibWardrobe.end(loanId, l, account, state == LibWardrobe.LOAN_LIVE ? LibWardrobe.END_RECLAIMED : LibWardrobe.END_CANCELLED);
    }

    function _checkTerms(uint256 account, uint256 typeId, uint256 amount, uint256 toAccount, uint64 expiry, bool revocable, uint256 rent)
        private
        view
    {
        LibWardrobe.typeOf(typeId);
        if (amount == 0 || amount > LibWardrobe.MAX_LOAN_AMOUNT) revert WardrobeBadAmount(amount, LibWardrobe.MAX_LOAN_AMOUNT);
        if (!LibRhAccounts.exists(toAccount)) revert WardrobeNoSuchAccount(toAccount);
        if (toAccount == account) revert WardrobeSelfLoan(account);
        uint256 earliest = block.timestamp + LibWardrobe.MIN_LOAN;
        uint256 latest = block.timestamp + LibWardrobe.MAX_LOAN;
        if (expiry < earliest || expiry > latest) revert WardrobeBadExpiry(expiry, earliest, latest);
        if (rent > LibWardrobe.MAX_RENT) revert WardrobeBadRent(rent, LibWardrobe.MAX_RENT);
        if (rent != 0 && revocable) revert WardrobeRentNeedsFixedTerm();
        if (LibWardrobe.s().loansOut[account].length >= LibWardrobe.MAX_LOANS_OUT) revert WardrobeTooManyLoans(account, LibWardrobe.MAX_LOANS_OUT);
    }

    function _record(uint256 account, uint256 typeId, uint256 amount, uint256 toAccount, uint64 expiry, bool revocable, uint256 rent)
        private
        returns (uint256 loanId)
    {
        LibWardrobe.Storage storage st = LibWardrobe.s();
        loanId = ++st.loanCount;
        WardrobeLoan storage l = st.loans[loanId];
        l.lender = uint64(account);
        l.borrower = uint64(toAccount);
        l.typeId = uint32(typeId);
        l.amount = uint16(amount);
        l.revocable = revocable;
        l.expiry = expiry;
        l.rent = uint96(rent);
        l.lenderWallet = msg.sender;
        l.state = LibWardrobe.LOAN_OFFERED;
        uint256[] storage outs = st.loansOut[account];
        outs.push(loanId);
        st.outAt[loanId] = outs.length;
        st.lent[typeId] += amount;
    }
}
