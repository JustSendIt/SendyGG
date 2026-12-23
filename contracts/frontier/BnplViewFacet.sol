// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibGuard} from "../libraries/LibGuard.sol";
import {
    LibFrBnpl, BnplListing, BnplPlan, BnplSchedule, BnplConfigView, BnplBadInstallments
} from "./libraries/LibFrBnpl.sol";

/**
 * @title BnplViewFacet
 * @notice Read side of the layaway shop: listings and plans by id and by
 *         account, where a plan stands and what its next payment is, what a
 *         set of terms costs per installment, which listing or plan holds an
 *         NFT, and the shop's settings. Ids are 1-based.
 */
contract BnplViewFacet {
    function bnplListingCount() external view returns (uint256) {
        return LibFrBnpl.s().listingCount;
    }

    function bnplListing(uint256 listingId) external view returns (BnplListing memory) {
        return LibFrBnpl.listing(listingId);
    }

    function bnplPlanCount() external view returns (uint256) {
        return LibFrBnpl.s().planCount;
    }

    function bnplPlan(uint256 planId) external view returns (BnplPlan memory) {
        return LibFrBnpl.plan(planId);
    }

    /// @notice Every listing `seller` ever made, oldest first.
    function bnplListingsOf(address seller) external view returns (uint256[] memory) {
        return LibFrBnpl.s().listingsOf[seller];
    }

    /// @notice Every plan `buyer` ever opened, oldest first.
    function bnplPlansOf(address buyer) external view returns (uint256[] memory) {
        return LibFrBnpl.s().plansOf[buyer];
    }

    /// @notice Every plan opened on `seller`'s listings, oldest first.
    function bnplSalesOf(address seller) external view returns (uint256[] memory) {
        return LibFrBnpl.s().salesOf[seller];
    }

    function bnplSchedule(uint256 planId) external view returns (BnplSchedule memory) {
        return LibFrBnpl.schedule(LibFrBnpl.plan(planId));
    }

    /// @notice The open listing and the active plan holding NFT `id` (0 for none).
    function bnplOfToken(uint256 id) external view returns (uint256 listingId, uint256 planId) {
        LibFrBnpl.Storage storage st = LibFrBnpl.s();
        return (st.listingOfToken[id], st.planOfToken[id]);
    }

    /// @notice What each installment of a set of terms comes to: equal
    ///         slices, the last carrying the remainder.
    function bnplQuote(uint256 price, uint256 downPayment, uint256 installments)
        external
        pure
        returns (uint256 perInstallment, uint256 lastInstallment)
    {
        if (installments == 0 || installments > LibFrBnpl.MAX_INSTALLMENTS) revert BnplBadInstallments(installments);
        perInstallment = LibFrBnpl.installment(price, downPayment, installments, 1);
        lastInstallment = LibFrBnpl.installment(price, downPayment, installments, installments);
    }

    function bnplConfig() external view returns (BnplConfigView memory v) {
        LibFrBnpl.Storage storage st = LibFrBnpl.s();
        v.saleFeeBps = st.saleFeeBps;
        v.minDownBps = st.minDownBps;
        v.maxSaleFeeBps = LibFrBnpl.MAX_SALE_FEE_BPS;
        v.minDownFloorBps = LibFrBnpl.MIN_DOWN_FLOOR_BPS;
        v.maxDownBps = LibFrBnpl.MAX_DOWN_BPS;
        v.maxInstallments = LibFrBnpl.MAX_INSTALLMENTS;
        v.minInterval = LibFrBnpl.MIN_INTERVAL;
        v.maxPlanDuration = LibFrBnpl.MAX_PLAN_DURATION;
        v.paymentGrace = LibFrBnpl.PAYMENT_GRACE;
        v.maxListingValidity = LibFrBnpl.MAX_LISTING_VALIDITY;
        v.minPriceEth = LibFrBnpl.MIN_PRICE_ETH;
        v.maxPriceEth = LibFrBnpl.MAX_PRICE_ETH;
        v.minPriceSend = LibFrBnpl.MIN_PRICE_SEND;
        v.maxPriceSend = LibFrBnpl.MAX_PRICE_SEND;
        v.listingCount = st.listingCount;
        v.planCount = st.planCount;
        v.nftsHeld = st.nftsHeld;
        v.escrow = LibFrBnpl.escrow();
        v.treasury = LibGuard.treasury();
    }
}
