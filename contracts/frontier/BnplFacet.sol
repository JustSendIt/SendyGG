// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {
    LibFrBnpl,
    IBnplEvents,
    BnplListing,
    BnplPlan,
    BnplPlanStatus,
    BnplSchedule,
    BnplNotTokenOwner,
    BnplPriceOutOfRange,
    BnplDownPaymentOutOfRange,
    BnplBadInstallments,
    BnplBadPlanDuration,
    BnplBadExpiry,
    BnplListingInactive,
    BnplListingExpired,
    BnplNotSeller,
    BnplSelfPurchase,
    BnplNotBuyer,
    BnplPlanCurrent,
    BnplFeeTooHigh,
    BnplBadMinDown,
    BnplZeroAddress,
    BnplNothingToSweep
} from "./libraries/LibFrBnpl.sol";

/**
 * @title BnplFacet
 * @notice The layaway shop. A seller lists a ledger NFT (a bare, idle hero, a
 *         gear piece or a drop NFT) for SEND or ETH with layaway terms: the
 *         price, the down payment (20% to 80%), the number of installments
 *         and how long the plan runs. The NFT waits in the shop's escrow. A
 *         buyer opens a plan with the down payment and pays the installments
 *         on their due dates; the last one hands the buyer the NFT. If an
 *         installment is still unpaid three days after its due date, anyone
 *         may forfeit the plan: the seller gets the NFT back and keeps
 *         everything paid. Each payment goes straight to the seller, less the
 *         treasury's sale fee.
 * @dev    Pause (key `frontier.bnpl`) stops new listings and new plans only;
 *         cancelling, paying, paying off, forfeiting and giving up stay open.
 *         Listing terms never change after listing, and the sale fee is fixed
 *         on each listing when it is made, so what a buyer agrees to is what
 *         they pay.
 */
contract BnplFacet is Guarded {
    bytes32 private constant MODULE = LibFrBnpl.MODULE;

    // ------------------------------------------------------------------
    // sellers
    // ------------------------------------------------------------------

    /// @notice Puts `tokenId` in the shop's escrow on layaway: `price` in
    ///         `currency` (ledger ETH 1 or SEND 2), `downPayment` to open a
    ///         plan, then `installments` equal payments (1 to 12) due evenly
    ///         over `planDuration` (at least a day apart, at most a year in
    ///         all). Buyers may open a plan until `expiry` (at most 30 days
    ///         out); the seller can take the NFT back until one does.
    function bnplList(
        uint256 tokenId,
        uint256 currency,
        uint256 price,
        uint256 downPayment,
        uint256 installments,
        uint256 planDuration,
        uint64 expiry
    ) external whenNotPaused(MODULE) nonReentrant(MODULE) returns (uint256 listingId) {
        _checkTerms(currency, price, downPayment, installments, planDuration, expiry);
        LibFrBnpl.checkNft(tokenId);
        if (LibLedger.ownerOf(tokenId) != msg.sender) revert BnplNotTokenOwner(tokenId, msg.sender);

        LibFrBnpl.Storage storage st = LibFrBnpl.s();
        listingId = ++st.listingCount;
        BnplListing storage l = st.listings[listingId];
        l.id = listingId;
        l.seller = msg.sender;
        l.tokenId = tokenId;
        l.currency = currency;
        l.price = price;
        l.downPayment = downPayment;
        l.installments = installments;
        l.planDuration = planDuration;
        l.saleFeeBps = st.saleFeeBps;
        l.expiry = expiry;
        l.active = true;
        l.createdAt = block.timestamp;
        st.listingsOf[msg.sender].push(listingId);
        st.listingOfToken[tokenId] = listingId;
        st.nftsHeld += 1;
        LibLedger.move(msg.sender, LibFrBnpl.escrow(), tokenId, 1);
        emit IBnplEvents.BnplListed(
            listingId, msg.sender, tokenId, currency, price, downPayment, installments, planDuration, expiry
        );
    }

    /// @notice The seller takes back an NFT nobody has opened a plan on.
    ///         Works after expiry and while paused.
    function bnplCancel(uint256 listingId) external nonReentrant(MODULE) {
        LibFrBnpl.Storage storage st = LibFrBnpl.s();
        BnplListing storage l = LibFrBnpl.listing(listingId);
        if (!l.active) revert BnplListingInactive(listingId);
        if (l.seller != msg.sender) revert BnplNotSeller(listingId, msg.sender);
        l.active = false;
        delete st.listingOfToken[l.tokenId];
        st.nftsHeld -= 1;
        LibLedger.move(LibFrBnpl.escrow(), msg.sender, l.tokenId, 1);
        emit IBnplEvents.BnplListingCancelled(listingId, msg.sender);
    }

    // ------------------------------------------------------------------
    // buyers
    // ------------------------------------------------------------------

    /// @notice Opens a layaway plan on a listing by paying its down payment
    ///         from the caller's ledger (for ETH listings, send it as
    ///         `msg.value` or deposit it first). The NFT stays in escrow until
    ///         the last installment.
    function bnplOpen(uint256 listingId)
        external
        payable
        whenNotPaused(MODULE)
        nonReentrant(MODULE)
        returns (uint256 planId)
    {
        LibLedger.wrapValue();
        LibFrBnpl.Storage storage st = LibFrBnpl.s();
        BnplListing storage l = LibFrBnpl.listing(listingId);
        if (!l.active) revert BnplListingInactive(listingId);
        if (block.timestamp > l.expiry) revert BnplListingExpired(listingId, l.expiry);
        if (msg.sender == l.seller) revert BnplSelfPurchase();
        l.active = false;
        delete st.listingOfToken[l.tokenId];

        planId = ++st.planCount;
        l.planId = planId;
        BnplPlan storage p = st.plans[planId];
        p.id = planId;
        p.listingId = listingId;
        p.buyer = msg.sender;
        p.seller = l.seller;
        p.tokenId = l.tokenId;
        p.currency = l.currency;
        p.price = l.price;
        p.downPayment = l.downPayment;
        p.installments = l.installments;
        p.interval = l.planDuration / l.installments;
        p.saleFeeBps = l.saleFeeBps;
        p.startedAt = uint64(block.timestamp);
        p.deadline = uint64(block.timestamp + p.interval * p.installments);
        p.status = BnplPlanStatus.ACTIVE;
        st.plansOf[msg.sender].push(planId);
        st.salesOf[l.seller].push(planId);
        st.planOfToken[l.tokenId] = planId;
        emit IBnplEvents.BnplPlanOpened(planId, listingId, msg.sender, l.downPayment, p.deadline);
        LibFrBnpl.pay(p, l.downPayment, LibGuard.treasury(), 0);
    }

    /// @notice Pays a plan's next installment from the caller's ledger (for
    ///         ETH plans, send it as `msg.value` or deposit it first). Anyone
    ///         may pay for a buyer; the NFT only ever goes to the buyer. A
    ///         late installment is still taken until someone forfeits the
    ///         plan. The last one hands the buyer the NFT.
    /// @return amount the installment paid
    function bnplPay(uint256 planId) external payable nonReentrant(MODULE) returns (uint256 amount) {
        // a due date runs against the buyer: a ledger pause must not stop them paying
        LibLedger.wrapValueEvenIfPaused();
        BnplPlan storage p = LibFrBnpl.livePlan(planId);
        uint256 number = p.installmentsPaid + 1;
        amount = LibFrBnpl.installment(p.price, p.downPayment, p.installments, number);
        p.installmentsPaid = number;
        LibFrBnpl.pay(p, amount, LibGuard.treasury(), number);
        if (number == p.installments) _complete(planId, p);
    }

    /// @notice Pays everything still owed on a plan at once and hands the
    ///         buyer the NFT. Anyone may pay it.
    /// @return amount what was paid
    function bnplPayOff(uint256 planId) external payable nonReentrant(MODULE) returns (uint256 amount) {
        LibLedger.wrapValueEvenIfPaused();
        BnplPlan storage p = LibFrBnpl.livePlan(planId);
        amount = p.price - p.paid;
        uint256 number = p.installments;
        p.installmentsPaid = number;
        LibFrBnpl.pay(p, amount, LibGuard.treasury(), number);
        _complete(planId, p);
    }

    /// @notice Once the next installment is three days past its due date,
    ///         anyone may forfeit the plan: the NFT goes back to the seller,
    ///         who keeps everything paid. Nothing calls this on a timer.
    function bnplForfeit(uint256 planId) external nonReentrant(MODULE) {
        BnplPlan storage p = LibFrBnpl.livePlan(planId);
        BnplSchedule memory sch = LibFrBnpl.schedule(p);
        if (!sch.forfeitable) revert BnplPlanCurrent(planId, sch.forfeitableAt);
        LibFrBnpl.close(p, BnplPlanStatus.FORFEITED, p.seller);
        emit IBnplEvents.BnplPlanForfeited(planId, msg.sender, p.paid);
    }

    /// @notice The buyer walks away from a plan at any time: the NFT goes back
    ///         to the seller, who keeps everything paid.
    function bnplGiveUp(uint256 planId) external nonReentrant(MODULE) {
        BnplPlan storage p = LibFrBnpl.livePlan(planId);
        if (msg.sender != p.buyer) revert BnplNotBuyer(planId, msg.sender);
        LibFrBnpl.close(p, BnplPlanStatus.GIVEN_UP, p.seller);
        emit IBnplEvents.BnplPlanGivenUp(planId, msg.sender, p.paid);
    }

    // ------------------------------------------------------------------
    // owner
    // ------------------------------------------------------------------

    /// @notice The treasury's share of every payment (≤ 1%) on listings made
    ///         from now on. Starts at zero.
    function bnplSetSaleFee(uint256 bps) external onlyOwner {
        if (bps > LibFrBnpl.MAX_SALE_FEE_BPS) revert BnplFeeTooHigh(bps);
        LibFrBnpl.s().saleFeeBps = bps;
        emit IBnplEvents.BnplSaleFeeSet(bps);
    }

    /// @notice The smallest down payment a new listing may ask, 20% to 80% of
    ///         the price.
    function bnplSetMinDown(uint256 bps) external onlyOwner {
        if (bps < LibFrBnpl.MIN_DOWN_FLOOR_BPS || bps > LibFrBnpl.MAX_DOWN_BPS) revert BnplBadMinDown(bps);
        LibFrBnpl.s().minDownBps = bps;
        emit IBnplEvents.BnplMinDownSet(bps);
    }

    /// @notice Sends what reached the escrow outside the shop to `to`: any
    ///         fungible id (the shop never holds money), or an NFT that no
    ///         listing or plan holds.
    function bnplSweepStranded(uint256 id, address to) external onlyOwner returns (uint256 amount) {
        if (to == address(0)) revert BnplZeroAddress();
        LibFrBnpl.Storage storage st = LibFrBnpl.s();
        address esc = LibFrBnpl.escrow();
        if (LibLedger.isUnique(id)) {
            if (LibLedger.ownerOf(id) != esc || st.listingOfToken[id] != 0 || st.planOfToken[id] != 0) {
                revert BnplNothingToSweep(id);
            }
            amount = 1;
        } else {
            amount = LibLedger.balanceOf(esc, id);
            if (amount == 0) revert BnplNothingToSweep(id);
        }
        LibLedger.move(esc, to, id, amount);
        emit IBnplEvents.BnplStrandedSwept(id, to, amount);
    }

    // ------------------------------------------------------------------
    // internals
    // ------------------------------------------------------------------

    function _complete(uint256 planId, BnplPlan storage p) private {
        LibFrBnpl.close(p, BnplPlanStatus.COMPLETED, p.buyer);
        emit IBnplEvents.BnplPlanCompleted(planId, p.buyer, p.tokenId);
        // the buyer, whoever paid the last of it: once per plan
        LibSendPower.earn(p.buyer, LibSendPower.BNPL_PAY_OFF, LibSendPower.ref1(planId));
    }

    function _checkTerms(
        uint256 currency,
        uint256 price,
        uint256 downPayment,
        uint256 installments,
        uint256 planDuration,
        uint64 expiry
    ) private view {
        (uint256 minPrice, uint256 maxPrice) = LibFrBnpl.priceBounds(currency);
        if (price < minPrice || price > maxPrice) revert BnplPriceOutOfRange(price, minPrice, maxPrice);
        uint256 minDown = (price * LibFrBnpl.s().minDownBps + LibFrBnpl.BPS - 1) / LibFrBnpl.BPS;
        uint256 maxDown = (price * LibFrBnpl.MAX_DOWN_BPS) / LibFrBnpl.BPS;
        if (downPayment < minDown || downPayment > maxDown) {
            revert BnplDownPaymentOutOfRange(downPayment, minDown, maxDown);
        }
        if (installments == 0 || installments > LibFrBnpl.MAX_INSTALLMENTS) revert BnplBadInstallments(installments);
        if (planDuration > LibFrBnpl.MAX_PLAN_DURATION || planDuration / installments < LibFrBnpl.MIN_INTERVAL) {
            revert BnplBadPlanDuration(planDuration);
        }
        if (expiry <= block.timestamp || expiry > block.timestamp + LibFrBnpl.MAX_LISTING_VALIDITY) {
            revert BnplBadExpiry(expiry);
        }
    }
}
