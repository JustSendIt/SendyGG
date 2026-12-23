// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

// Generated from the artifacts (every external function of each facet, so a fixture cuts a facet whole); regenerate
// when a facet gains or loses a function.
import {WardrobeFacet} from "../../contracts/sendlings/WardrobeFacet.sol";
import {WardrobeLookFacet} from "../../contracts/sendlings/WardrobeLookFacet.sol";
import {WardrobeLendFacet} from "../../contracts/sendlings/WardrobeLendFacet.sol";
import {WardrobeViewFacet} from "../../contracts/sendlings/WardrobeViewFacet.sol";
import {WardrobeAdminFacet} from "../../contracts/sendlings/WardrobeAdminFacet.sol";
import {RallyFacet} from "../../contracts/sendlings/RallyFacet.sol";
import {RallyViewFacet} from "../../contracts/sendlings/RallyViewFacet.sol";
import {RallyAdminFacet} from "../../contracts/sendlings/RallyAdminFacet.sol";
import {RentalFacet} from "../../contracts/sendlings/RentalFacet.sol";
import {RentalViewFacet} from "../../contracts/sendlings/RentalViewFacet.sol";
import {RentalAdminFacet} from "../../contracts/sendlings/RentalAdminFacet.sol";
import {OffersFacet} from "../../contracts/frontier/OffersFacet.sol";
import {OffersBuyFacet} from "../../contracts/frontier/OffersBuyFacet.sol";
import {OffersViewFacet} from "../../contracts/frontier/OffersViewFacet.sol";
import {OffersAdminFacet} from "../../contracts/frontier/OffersAdminFacet.sol";
import {SendlingPocketFacet} from "../../contracts/sendlings/SendlingPocketFacet.sol";
import {NftLoanFacet} from "../../contracts/farms/NftLoanFacet.sol";
import {NftLoanAdminFacet} from "../../contracts/farms/NftLoanAdminFacet.sol";
import {NftLoanViewFacet} from "../../contracts/farms/NftLoanViewFacet.sol";
import {SeasonsViewFacet} from "../../contracts/seasons/SeasonsViewFacet.sol";
import {RhCommunityFacet} from "../../contracts/sendrh/RhCommunityFacet.sol";
import {RhCommunityHooksFacet} from "../../contracts/sendrh/RhCommunityHooksFacet.sol";
import {RhCommunityAdminFacet} from "../../contracts/sendrh/RhCommunityAdminFacet.sol";
import {RhSquadFacet} from "../../contracts/sendrh/RhSquadFacet.sol";
import {RhSquadViewFacet} from "../../contracts/sendrh/RhSquadViewFacet.sol";
import {RhCommunityViewFacet} from "../../contracts/sendrh/RhCommunityViewFacet.sol";
import {SendlingFacet} from "../../contracts/sendlings/SendlingFacet.sol";
import {SendlingCareFacet} from "../../contracts/sendlings/SendlingCareFacet.sol";
import {SendlingFuelFacet} from "../../contracts/sendlings/SendlingFuelFacet.sol";
import {SendlingJobsFacet} from "../../contracts/sendlings/SendlingJobsFacet.sol";
import {SendlingViewFacet} from "../../contracts/sendlings/SendlingViewFacet.sol";
import {SendlingRulesViewFacet} from "../../contracts/sendlings/SendlingRulesViewFacet.sol";
import {SendlingAdminFacet} from "../../contracts/sendlings/SendlingAdminFacet.sol";

library GroupSelectors {
    function wardrobeFacet() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](7);
        s[0] = WardrobeFacet.wardrobeBuy.selector;
        s[1] = WardrobeFacet.wardrobeEquip.selector;
        s[2] = WardrobeFacet.wardrobeMintFor.selector;
        s[3] = WardrobeFacet.wardrobeMintableOf.selector;
        s[4] = WardrobeFacet.wardrobeReleaseAll.selector;
        s[5] = WardrobeFacet.wardrobeUnequip.selector;
        s[6] = WardrobeFacet.wardrobeWithdraw.selector;
    }

    function wardrobeLookFacet() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](5);
        s[0] = WardrobeLookFacet.wardrobeBuyLookRoom.selector;
        s[1] = WardrobeLookFacet.wardrobeDeleteLook.selector;
        s[2] = WardrobeLookFacet.wardrobeRenameLook.selector;
        s[3] = WardrobeLookFacet.wardrobeSaveLook.selector;
        s[4] = WardrobeLookFacet.wardrobeWearLook.selector;
    }

    function wardrobeLendFacet() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](5);
        s[0] = WardrobeLendFacet.wardrobeAcceptLoan.selector;
        s[1] = WardrobeLendFacet.wardrobeLend.selector;
        s[2] = WardrobeLendFacet.wardrobeReclaim.selector;
        s[3] = WardrobeLendFacet.wardrobeReturn.selector;
        s[4] = WardrobeLendFacet.wardrobeTakeFreeLoan.selector;
    }

    function wardrobeViewFacet() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](26);
        s[0] = WardrobeViewFacet.wardrobeBonusOf.selector;
        s[1] = WardrobeViewFacet.wardrobeConfig.selector;
        s[2] = WardrobeViewFacet.wardrobeEscrowBooks.selector;
        s[3] = WardrobeViewFacet.wardrobeHeldOf.selector;
        s[4] = WardrobeViewFacet.wardrobeHoldingsOf.selector;
        s[5] = WardrobeViewFacet.wardrobeKeptBonusOf.selector;
        s[6] = WardrobeViewFacet.wardrobeKeptOf.selector;
        s[7] = WardrobeViewFacet.wardrobeLedgerId.selector;
        s[8] = WardrobeViewFacet.wardrobeLentOf.selector;
        s[9] = WardrobeViewFacet.wardrobeLoadoutOf.selector;
        s[10] = WardrobeViewFacet.wardrobeLoadoutsOf.selector;
        s[11] = WardrobeViewFacet.wardrobeLoan.selector;
        s[12] = WardrobeViewFacet.wardrobeLoanWornAt.selector;
        s[13] = WardrobeViewFacet.wardrobeLoansOf.selector;
        s[14] = WardrobeViewFacet.wardrobeLook.selector;
        s[15] = WardrobeViewFacet.wardrobeLooksOf.selector;
        s[16] = WardrobeViewFacet.wardrobeSeasonPiece.selector;
        s[17] = WardrobeViewFacet.wardrobeSet.selector;
        s[18] = WardrobeViewFacet.wardrobeSets.selector;
        s[19] = WardrobeViewFacet.wardrobeSetsDoneOf.selector;
        s[20] = WardrobeViewFacet.wardrobeSetsWornOf.selector;
        s[21] = WardrobeViewFacet.wardrobeStateOf.selector;
        s[22] = WardrobeViewFacet.wardrobeType.selector;
        s[23] = WardrobeViewFacet.wardrobeTypes.selector;
        s[24] = WardrobeViewFacet.wardrobeVaultOf.selector;
        s[25] = WardrobeViewFacet.wardrobeWornOf.selector;
    }

    function wardrobeAdminFacet() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](10);
        s[0] = WardrobeAdminFacet.wardrobeAdminAddSets.selector;
        s[1] = WardrobeAdminFacet.wardrobeAdminAddTypes.selector;
        s[2] = WardrobeAdminFacet.wardrobeAdminMint.selector;
        s[3] = WardrobeAdminFacet.wardrobeAdminSetArt.selector;
        s[4] = WardrobeAdminFacet.wardrobeAdminSetForSale.selector;
        s[5] = WardrobeAdminFacet.wardrobeAdminSetLookFee.selector;
        s[6] = WardrobeAdminFacet.wardrobeAdminSetMaxSupply.selector;
        s[7] = WardrobeAdminFacet.wardrobeAdminSetTierPrice.selector;
        s[8] = WardrobeAdminFacet.wardrobeAdminSetTypePrice.selector;
        s[9] = WardrobeAdminFacet.wardrobeAdminSweepStranded.selector;
    }

    function rallyFacet() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](6);
        s[0] = RallyFacet.rallyClaim.selector;
        s[1] = RallyFacet.rallyDropSentOff.selector;
        s[2] = RallyFacet.rallyOutfitChanged.selector;
        s[3] = RallyFacet.rallySentOff.selector;
        s[4] = RallyFacet.rallySubmit.selector;
        s[5] = RallyFacet.rallySweep.selector;
    }

    function rallyViewFacet() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](8);
        s[0] = RallyViewFacet.rallyBoard.selector;
        s[1] = RallyViewFacet.rallyCanSubmit.selector;
        s[2] = RallyViewFacet.rallyConfig.selector;
        s[3] = RallyViewFacet.rallyNow.selector;
        s[4] = RallyViewFacet.rallySeason.selector;
        s[5] = RallyViewFacet.rallyShare.selector;
        s[6] = RallyViewFacet.rallyShineCountsFrom.selector;
        s[7] = RallyViewFacet.rallyStandingOf.selector;
    }

    function rallyAdminFacet() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](2);
        s[0] = RallyAdminFacet.rallyFund.selector;
        s[1] = RallyAdminFacet.rallySweepStranded.selector;
    }

    function rentalFacet() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](9);
        s[0] = RentalFacet.rentalCancel.selector;
        s[1] = RentalFacet.rentalClaim.selector;
        s[2] = RentalFacet.rentalCollect.selector;
        s[3] = RentalFacet.rentalEnd.selector;
        s[4] = RentalFacet.rentalExtendAccept.selector;
        s[5] = RentalFacet.rentalExtendOffer.selector;
        s[6] = RentalFacet.rentalList.selector;
        s[7] = RentalFacet.rentalSetAutoRelist.selector;
        s[8] = RentalFacet.rentalTake.selector;
    }

    function rentalViewFacet() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](11);
        s[0] = RentalViewFacet.rentalActive.selector;
        s[1] = RentalViewFacet.rentalActiveCount.selector;
        s[2] = RentalViewFacet.rentalCanTake.selector;
        s[3] = RentalViewFacet.rentalConfig.selector;
        s[4] = RentalViewFacet.rentalCount.selector;
        s[5] = RentalViewFacet.rentalGet.selector;
        s[6] = RentalViewFacet.rentalLiveOf.selector;
        s[7] = RentalViewFacet.rentalOfSendling.selector;
        s[8] = RentalViewFacet.rentalOwedOf.selector;
        s[9] = RentalViewFacet.rentalPending.selector;
        s[10] = RentalViewFacet.rentalsOf.selector;
    }

    function rentalAdminFacet() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](3);
        s[0] = RentalAdminFacet.rentalAdminCancel.selector;
        s[1] = RentalAdminFacet.rentalSetConfig.selector;
        s[2] = RentalAdminFacet.rentalSweepStranded.selector;
    }

    function offersFacet() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](6);
        s[0] = OffersFacet.offersAccept.selector;
        s[1] = OffersFacet.offersAcceptStack.selector;
        s[2] = OffersFacet.offersCancel.selector;
        s[3] = OffersFacet.offersPlaceItem.selector;
        s[4] = OffersFacet.offersPlaceStack.selector;
        s[5] = OffersFacet.offersRefund.selector;
    }

    function offersBuyFacet() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](3);
        s[0] = OffersBuyFacet.offersBuyFor.selector;
        s[1] = OffersBuyFacet.offersBuyMany.selector;
        s[2] = OffersBuyFacet.offersBuyPart.selector;
    }

    function offersViewFacet() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](14);
        s[0] = OffersViewFacet.offersConditionMet.selector;
        s[1] = OffersViewFacet.offersConfig.selector;
        s[2] = OffersViewFacet.offersCount.selector;
        s[3] = OffersViewFacet.offersGearHash.selector;
        s[4] = OffersViewFacet.offersGet.selector;
        s[5] = OffersViewFacet.offersLiveItemOffer.selector;
        s[6] = OffersViewFacet.offersOpenCount.selector;
        s[7] = OffersViewFacet.offersOpenOfBidder.selector;
        s[8] = OffersViewFacet.offersOpenOfToken.selector;
        s[9] = OffersViewFacet.offersOpenOfTokenCount.selector;
        s[10] = OffersViewFacet.offersOutfitHash.selector;
        s[11] = OffersViewFacet.offersPocketHash.selector;
        s[12] = OffersViewFacet.offersQuoteAccept.selector;
        s[13] = OffersViewFacet.offersQuotePart.selector;
    }

    function offersAdminFacet() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](2);
        s[0] = OffersAdminFacet.offersAdminCancel.selector;
        s[1] = OffersAdminFacet.offersSweepStranded.selector;
    }

    function sendlingPocketFacet() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](10);
        s[0] = SendlingPocketFacet.sendlingPocketBalance.selector;
        s[1] = SendlingPocketFacet.sendlingPocketBooks.selector;
        s[2] = SendlingPocketFacet.sendlingPocketConfig.selector;
        s[3] = SendlingPocketFacet.sendlingPocketDeposit.selector;
        s[4] = SendlingPocketFacet.sendlingPocketForfeit.selector;
        s[5] = SendlingPocketFacet.sendlingPocketMayUse.selector;
        s[6] = SendlingPocketFacet.sendlingPocketOf.selector;
        s[7] = SendlingPocketFacet.sendlingPocketSweepStranded.selector;
        s[8] = SendlingPocketFacet.sendlingPocketTokenCount.selector;
        s[9] = SendlingPocketFacet.sendlingPocketWithdraw.selector;
    }

    function nftLoanFacet() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](7);
        s[0] = NftLoanFacet.nftLoanAccept.selector;
        s[1] = NftLoanFacet.nftLoanCancelOffer.selector;
        s[2] = NftLoanFacet.nftLoanClaimDefault.selector;
        s[3] = NftLoanFacet.nftLoanCreateOffer.selector;
        s[4] = NftLoanFacet.nftLoanCreateOfferPinned.selector;
        s[5] = NftLoanFacet.nftLoanOfferPin.selector;
        s[6] = NftLoanFacet.nftLoanRepay.selector;
    }

    function nftLoanAdminFacet() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](5);
        s[0] = NftLoanAdminFacet.nftLoanSetCollection.selector;
        s[1] = NftLoanAdminFacet.nftLoanSetMinApr.selector;
        s[2] = NftLoanAdminFacet.nftLoanSetOriginationFee.selector;
        s[3] = NftLoanAdminFacet.nftLoanSetProtocolFee.selector;
        s[4] = NftLoanAdminFacet.nftLoanSweepStranded.selector;
    }

    function nftLoanViewFacet() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](17);
        s[0] = NftLoanViewFacet.nftLoanActiveLoansOf.selector;
        s[1] = NftLoanViewFacet.nftLoanAt.selector;
        s[2] = NftLoanViewFacet.nftLoanCollections.selector;
        s[3] = NftLoanViewFacet.nftLoanConfig.selector;
        s[4] = NftLoanViewFacet.nftLoanCount.selector;
        s[5] = NftLoanViewFacet.nftLoanDue.selector;
        s[6] = NftLoanViewFacet.nftLoanGet.selector;
        s[7] = NftLoanViewFacet.nftLoanInterest.selector;
        s[8] = NftLoanViewFacet.nftLoanIsWhitelisted.selector;
        s[9] = NftLoanViewFacet.nftLoanOfToken.selector;
        s[10] = NftLoanViewFacet.nftLoanOffer.selector;
        s[11] = NftLoanViewFacet.nftLoanOfferAt.selector;
        s[12] = NftLoanViewFacet.nftLoanOfferCount.selector;
        s[13] = NftLoanViewFacet.nftLoanOffersOf.selector;
        s[14] = NftLoanViewFacet.nftLoanOpenOffersOf.selector;
        s[15] = NftLoanViewFacet.nftLoansOfBorrower.selector;
        s[16] = NftLoanViewFacet.nftLoansOfLender.selector;
    }

    function seasonsViewFacet() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](20);
        s[0] = SeasonsViewFacet.seasonBoard.selector;
        s[1] = SeasonsViewFacet.seasonChallengeCheck.selector;
        s[2] = SeasonsViewFacet.seasonChallengeDone.selector;
        s[3] = SeasonsViewFacet.seasonChallenges.selector;
        s[4] = SeasonsViewFacet.seasonClaimed.selector;
        s[5] = SeasonsViewFacet.seasonHoldingsOf.selector;
        s[6] = SeasonsViewFacet.seasonInfo.selector;
        s[7] = SeasonsViewFacet.seasonItem.selector;
        s[8] = SeasonsViewFacet.seasonItemsHeldBy.selector;
        s[9] = SeasonsViewFacet.seasonItemsOf.selector;
        s[10] = SeasonsViewFacet.seasonLedgerId.selector;
        s[11] = SeasonsViewFacet.seasonLoadout.selector;
        s[12] = SeasonsViewFacet.seasonLoadouts.selector;
        s[13] = SeasonsViewFacet.seasonNow.selector;
        s[14] = SeasonsViewFacet.seasonOwns.selector;
        s[15] = SeasonsViewFacet.seasonPot.selector;
        s[16] = SeasonsViewFacet.seasonRules.selector;
        s[17] = SeasonsViewFacet.seasonStandingOf.selector;
        s[18] = SeasonsViewFacet.seasonVaultOf.selector;
        s[19] = SeasonsViewFacet.seasonXp.selector;
    }

    function rhCommunityFacet() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](4);
        s[0] = RhCommunityFacet.rhCommunityJoin.selector;
        s[1] = RhCommunityFacet.rhCommunityLeave.selector;
        s[2] = RhCommunityFacet.rhCommunityStart.selector;
        s[3] = RhCommunityFacet.rhRecheck.selector;
    }

    function rhCommunityHooksFacet() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](3);
        s[0] = RhCommunityHooksFacet.rhCommunityOnCall.selector;
        s[1] = RhCommunityHooksFacet.rhSpaceCredit.selector;
        s[2] = RhCommunityHooksFacet.rhSpaceOnWall.selector;
    }

    function rhCommunityAdminFacet() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](4);
        s[0] = RhCommunityAdminFacet.rhCommunityOwnerOpen.selector;
        s[1] = RhCommunityAdminFacet.rhCommunityOwnerReset.selector;
        s[2] = RhCommunityAdminFacet.rhCommunitySetOfficial.selector;
        s[3] = RhCommunityAdminFacet.rhTokenSetListed.selector;
    }

    function rhSquadFacet() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](7);
        s[0] = RhSquadFacet.rhSquadCreate.selector;
        s[1] = RhSquadFacet.rhSquadCredit.selector;
        s[2] = RhSquadFacet.rhSquadJoin.selector;
        s[3] = RhSquadFacet.rhSquadLeave.selector;
        s[4] = RhSquadFacet.rhSquadOwnerOpen.selector;
        s[5] = RhSquadFacet.rhSquadSetOfficial.selector;
        s[6] = RhSquadFacet.rhSquadSetProfile.selector;
    }

    function rhSquadViewFacet() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](9);
        s[0] = RhSquadViewFacet.rhSquad.selector;
        s[1] = RhSquadViewFacet.rhSquadCanCall.selector;
        s[2] = RhSquadViewFacet.rhSquadCount.selector;
        s[3] = RhSquadViewFacet.rhSquadHolds.selector;
        s[4] = RhSquadViewFacet.rhSquadMember.selector;
        s[5] = RhSquadViewFacet.rhSquadMemberOf.selector;
        s[6] = RhSquadViewFacet.rhSquadMembers.selector;
        s[7] = RhSquadViewFacet.rhSquadOfName.selector;
        s[8] = RhSquadViewFacet.rhSquadWeekly.selector;
    }

    function rhCommunityViewFacet() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](19);
        s[0] = RhCommunityViewFacet.rhCommunitiesOf.selector;
        s[1] = RhCommunityViewFacet.rhCommunity.selector;
        s[2] = RhCommunityViewFacet.rhCommunityCount.selector;
        s[3] = RhCommunityViewFacet.rhCommunityHolds.selector;
        s[4] = RhCommunityViewFacet.rhCommunityMember.selector;
        s[5] = RhCommunityViewFacet.rhCommunityMembers.selector;
        s[6] = RhCommunityViewFacet.rhCommunityOfToken.selector;
        s[7] = RhCommunityViewFacet.rhCommunityWeekly.selector;
        s[8] = RhCommunityViewFacet.rhConvictionTitle.selector;
        s[9] = RhCommunityViewFacet.rhProposal.selector;
        s[10] = RhCommunityViewFacet.rhProposalBallot.selector;
        s[11] = RhCommunityViewFacet.rhProposalCanVote.selector;
        s[12] = RhCommunityViewFacet.rhProposalCount.selector;
        s[13] = RhCommunityViewFacet.rhProposalsOf.selector;
        s[14] = RhCommunityViewFacet.rhProposalsRunning.selector;
        s[15] = RhCommunityViewFacet.rhSpaceCanPost.selector;
        s[16] = RhCommunityViewFacet.rhSpaceCanRead.selector;
        s[17] = RhCommunityViewFacet.rhSpaceIsPrivate.selector;
        s[18] = RhCommunityViewFacet.rhTokenIsListed.selector;
    }

    function sendlingFacet() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](6);
        s[0] = SendlingFacet.sendlingAdopt.selector;
        s[1] = SendlingFacet.sendlingBuyBox.selector;
        s[2] = SendlingFacet.sendlingClaimStarter.selector;
        s[3] = SendlingFacet.sendlingOpen.selector;
        s[4] = SendlingFacet.sendlingSettle.selector;
        s[5] = SendlingFacet.sendlingWithdraw.selector;
    }

    function sendlingCareFacet() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](7);
        s[0] = SendlingCareFacet.sendlingClaimXpDrop.selector;
        s[1] = SendlingCareFacet.sendlingName.selector;
        s[2] = SendlingCareFacet.sendlingPat.selector;
        s[3] = SendlingCareFacet.sendlingRespec.selector;
        s[4] = SendlingCareFacet.sendlingSetActive.selector;
        s[5] = SendlingCareFacet.sendlingSettleXp.selector;
        s[6] = SendlingCareFacet.sendlingSpendPoints.selector;
    }

    function sendlingFuelFacet() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](8);
        s[0] = SendlingFuelFacet.sendlingFuel.selector;
        s[1] = SendlingFuelFacet.sendlingFuelCredit.selector;
        s[2] = SendlingFuelFacet.sendlingFuelCreditEarned.selector;
        s[3] = SendlingFuelFacet.sendlingFuelPay.selector;
        s[4] = SendlingFuelFacet.sendlingGrantXp.selector;
        s[5] = SendlingFuelFacet.sendlingSendOff.selector;
        s[6] = SendlingFuelFacet.sendlingSetRenter.selector;
        s[7] = SendlingFuelFacet.sendlingUnfuel.selector;
    }

    function sendlingJobsFacet() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](2);
        s[0] = SendlingJobsFacet.sendlingFeedTreat.selector;
        s[1] = SendlingJobsFacet.sendlingSetJobs.selector;
    }

    function sendlingViewFacet() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](19);
        s[0] = SendlingViewFacet.sendlingAccount.selector;
        s[1] = SendlingViewFacet.sendlingActiveOf.selector;
        s[2] = SendlingViewFacet.sendlingAdoptedOf.selector;
        s[3] = SendlingViewFacet.sendlingChoices.selector;
        s[4] = SendlingViewFacet.sendlingFriendshipOf.selector;
        s[5] = SendlingViewFacet.sendlingFuelEarnedOf.selector;
        s[6] = SendlingViewFacet.sendlingFuelOf.selector;
        s[7] = SendlingViewFacet.sendlingIdsOf.selector;
        s[8] = SendlingViewFacet.sendlingInfo.selector;
        s[9] = SendlingViewFacet.sendlingJobsOf.selector;
        s[10] = SendlingViewFacet.sendlingKeptShineOf.selector;
        s[11] = SendlingViewFacet.sendlingLevelOf.selector;
        s[12] = SendlingViewFacet.sendlingPlayerOf.selector;
        s[13] = SendlingViewFacet.sendlingRideAlongOf.selector;
        s[14] = SendlingViewFacet.sendlingShineOf.selector;
        s[15] = SendlingViewFacet.sendlingSkillPointsOf.selector;
        s[16] = SendlingViewFacet.sendlingStageOf.selector;
        s[17] = SendlingViewFacet.sendlingTraitsOf.selector;
        s[18] = SendlingViewFacet.sendlingTravelHashOf.selector;
    }

    function sendlingRulesViewFacet() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](17);
        s[0] = SendlingRulesViewFacet.sendlingBatch.selector;
        s[1] = SendlingRulesViewFacet.sendlingBatches.selector;
        s[2] = SendlingRulesViewFacet.sendlingConfig.selector;
        s[3] = SendlingRulesViewFacet.sendlingIdOfName.selector;
        s[4] = SendlingRulesViewFacet.sendlingLevelForXp.selector;
        s[5] = SendlingRulesViewFacet.sendlingNameAvailable.selector;
        s[6] = SendlingRulesViewFacet.sendlingNameAvailableFor.selector;
        s[7] = SendlingRulesViewFacet.sendlingNameBlocked.selector;
        s[8] = SendlingRulesViewFacet.sendlingNameBlockedBy.selector;
        s[9] = SendlingRulesViewFacet.sendlingNameHeldFor.selector;
        s[10] = SendlingRulesViewFacet.sendlingRarityOf.selector;
        s[11] = SendlingRulesViewFacet.sendlingTintPacks.selector;
        s[12] = SendlingRulesViewFacet.sendlingTreats.selector;
        s[13] = SendlingRulesViewFacet.sendlingXpDrop.selector;
        s[14] = SendlingRulesViewFacet.sendlingXpDropClaimed.selector;
        s[15] = SendlingRulesViewFacet.sendlingXpDropLeaf.selector;
        s[16] = SendlingRulesViewFacet.sendlingXpForLevel.selector;
    }

    function sendlingAdminFacet() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](11);
        s[0] = SendlingAdminFacet.sendlingAdminClearName.selector;
        s[1] = SendlingAdminFacet.sendlingAdminLiftName.selector;
        s[2] = SendlingAdminFacet.sendlingAdminReleaseName.selector;
        s[3] = SendlingAdminFacet.sendlingBatchCreate.selector;
        s[4] = SendlingAdminFacet.sendlingBatchSet.selector;
        s[5] = SendlingAdminFacet.sendlingGrantBoxes.selector;
        s[6] = SendlingAdminFacet.sendlingMintTreats.selector;
        s[7] = SendlingAdminFacet.sendlingSetConfig.selector;
        s[8] = SendlingAdminFacet.sendlingSetStarterBatch.selector;
        s[9] = SendlingAdminFacet.sendlingXpDropClose.selector;
        s[10] = SendlingAdminFacet.sendlingXpDropCreate.selector;
    }
}
