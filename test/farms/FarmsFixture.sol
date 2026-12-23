// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {SendFixture} from "../base/SendFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import {LibKdHero} from "../../contracts/kingdoms/libraries/LibKdHero.sol";
import {MockFdKingdomsFacet} from "../../contracts/mocks/MockFdKingdomsFacet.sol";
import {NftPoolFacet} from "../../contracts/farms/NftPoolFacet.sol";
import {NftPoolManageFacet} from "../../contracts/farms/NftPoolManageFacet.sol";
import {NftPoolViewFacet} from "../../contracts/farms/NftPoolViewFacet.sol";
import {NftPoolInit} from "../../contracts/farms/init/NftPoolInit.sol";
import {NftLoanFacet} from "../../contracts/farms/NftLoanFacet.sol";
import {NftLoanAdminFacet} from "../../contracts/farms/NftLoanAdminFacet.sol";
import {NftLoanViewFacet} from "../../contracts/farms/NftLoanViewFacet.sol";
import {NftLoanInit} from "../../contracts/farms/init/NftLoanInit.sol";
import {LadderFacet} from "../../contracts/farms/LadderFacet.sol";
import {LadderViewFacet} from "../../contracts/farms/LadderViewFacet.sol";
import {LadderInit} from "../../contracts/farms/init/LadderInit.sol";
import {UriFacet} from "../../contracts/farms/UriFacet.sol";
import {UriCardFacet} from "../../contracts/farms/UriCardFacet.sol";

/// @dev Shared setup for agent FD's modules (nftPool, nftLoan, ladder, uri):
///      cuts each module in exactly as lib/world.json lists it, plus a
///      test-only facet that seeds Kingdoms hero records and treasures.
abstract contract FarmsFixture is SendFixture {
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    address internal carol = makeAddr("carol");

    uint256 internal constant ETH = LibLedger.ETH;
    uint256 internal constant SEND = LibLedger.SEND;
    uint256 internal constant HEROES = uint256(LibLedger.KIND_HERO) << 248;
    uint256 internal constant GEARS = uint256(LibLedger.KIND_GEAR) << 248;
    uint256 internal constant STAKES = uint256(LibLedger.KIND_STAKE) << 248;

    MockFdKingdomsFacet internal kd;

    function setUpTd() internal {
        setUpSend();
        cutIn(address(new MockFdKingdomsFacet()), kdSelectors(), address(0), "");
        kd = MockFdKingdomsFacet(diamond);
    }

    // ------------------------------------------------------------------
    // ids
    // ------------------------------------------------------------------

    function heroId(uint256 n) internal pure returns (uint256) {
        return LibLedger.makeId(LibLedger.KIND_HERO, n);
    }

    function gearId(uint256 n) internal pure returns (uint256) {
        return LibLedger.makeId(LibLedger.KIND_GEAR, n);
    }

    function dropId(uint256 collection, uint256 serial) internal pure returns (uint256) {
        return LibLedger.makeId(LibLedger.KIND_DROP, (collection << 64) | serial);
    }

    function dropCollection(uint256 collection) internal pure returns (uint256) {
        return LibLedger.makeId(LibLedger.KIND_DROP, collection << 64);
    }

    function mintHeroes(address to, uint256 from, uint256 count) internal returns (uint256[] memory ids) {
        ids = new uint256[](count);
        for (uint256 i = 0; i < count; ++i) {
            ids[i] = heroId(from + i);
            mintTo(to, ids[i], 1);
        }
    }

    function one(uint256 a) internal pure returns (uint256[] memory r) {
        r = new uint256[](1);
        r[0] = a;
    }

    function two(uint256 a, uint256 b) internal pure returns (uint256[] memory r) {
        r = new uint256[](2);
        r[0] = a;
        r[1] = b;
    }

    function none() internal pure returns (uint256[] memory r) {
        r = new uint256[](0);
    }

    /// @dev A Kingdoms hero record with the given name, class and level.
    function seedHero(uint256 n, string memory name, uint256 heroClass, uint256 level) internal {
        kd.mockTdSetHero(n, heroTemplate(name, heroClass, level));
    }

    /// @dev A hero with stats and two pieces of gear worn (gear[0] = 4, gear[3] = 9).
    function heroTemplate(string memory name, uint256 heroClass, uint256 level)
        internal
        pure
        returns (LibKdHero.Hero memory h)
    {
        h.name = name;
        h.heroClass = heroClass;
        h.level = level;
        h.xp = 120;
        h.strength = 11;
        h.health = 100;
        h.currentHealth = 80;
        h.magic = 12;
        h.mana = 30;
        h.maxMana = 50;
        h.agility = 13;
        h.luck = 14;
        h.wisdom = 15;
        h.haki = 16;
        h.perception = 17;
        h.defense = 18;
        h.male = true;
        h.gear[0] = 4;
        h.gear[3] = 9;
        h.bornAt = 1;
    }

    // ------------------------------------------------------------------
    // cutting the modules in
    // ------------------------------------------------------------------

    function cutNftPool() internal {
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](3);
        cuts[0] = IDiamond.FacetCut(address(new NftPoolFacet()), ADD, nftPoolSelectors());
        cuts[1] = IDiamond.FacetCut(address(new NftPoolManageFacet()), ADD, nftPoolManageSelectors());
        cuts[2] = IDiamond.FacetCut(address(new NftPoolViewFacet()), ADD, nftPoolViewSelectors());
        cutIn(cuts, address(new NftPoolInit()), abi.encodeCall(NftPoolInit.initNftPool, ()));
    }

    function cutNftLoan() internal {
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](3);
        cuts[0] = IDiamond.FacetCut(address(new NftLoanFacet()), ADD, nftLoanSelectors());
        cuts[1] = IDiamond.FacetCut(address(new NftLoanAdminFacet()), ADD, nftLoanAdminSelectors());
        cuts[2] = IDiamond.FacetCut(address(new NftLoanViewFacet()), ADD, nftLoanViewSelectors());
        cutIn(cuts, address(new NftLoanInit()), abi.encodeCall(NftLoanInit.initNftLoan, ()));
    }

    function cutLadder() internal {
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](2);
        cuts[0] = IDiamond.FacetCut(address(new LadderFacet()), ADD, ladderSelectors());
        cuts[1] = IDiamond.FacetCut(address(new LadderViewFacet()), ADD, ladderViewSelectors());
        cutIn(cuts, address(new LadderInit()), abi.encodeCall(LadderInit.initLadder, ()));
    }

    function cutUri() internal {
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](2);
        cuts[0] = IDiamond.FacetCut(address(new UriFacet()), ADD, uriSelectors());
        cuts[1] = IDiamond.FacetCut(address(new UriCardFacet()), ADD, uriCardSelectors());
        cutIn(cuts, address(0), "");
    }

    // ------------------------------------------------------------------
    // selector lists
    // ------------------------------------------------------------------

    function kdSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](3);
        s[0] = MockFdKingdomsFacet.mockTdSetHero.selector;
        s[1] = MockFdKingdomsFacet.mockTdSetHeroStatus.selector;
        s[2] = MockFdKingdomsFacet.mockTdCreateTreasure.selector;
    }

    function nftPoolSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](5);
        s[0] = NftPoolFacet.nftPoolCreate.selector;
        s[1] = NftPoolFacet.nftPoolBuy.selector;
        s[2] = NftPoolFacet.nftPoolSell.selector;
        s[3] = NftPoolFacet.nftPoolAddLiquidity.selector;
        s[4] = NftPoolFacet.nftPoolRemoveLiquidity.selector;
    }

    function nftPoolManageSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](11);
        s[0] = NftPoolManageFacet.nftPoolPropose.selector;
        s[1] = NftPoolManageFacet.nftPoolExecute.selector;
        s[2] = NftPoolManageFacet.nftPoolCancel.selector;
        s[3] = NftPoolManageFacet.nftPoolProposeOwner.selector;
        s[4] = NftPoolManageFacet.nftPoolCancelOwner.selector;
        s[5] = NftPoolManageFacet.nftPoolAcceptOwner.selector;
        s[6] = NftPoolManageFacet.nftPoolClaimLpFees.selector;
        s[7] = NftPoolManageFacet.nftPoolClaimPriorOwnerFees.selector;
        s[8] = NftPoolManageFacet.nftPoolSetPoolPaused.selector;
        s[9] = NftPoolManageFacet.nftPoolSetProtocolFee.selector;
        s[10] = NftPoolManageFacet.nftPoolSweepStranded.selector;
    }

    function nftPoolViewSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](18);
        s[0] = NftPoolViewFacet.nftPoolCount.selector;
        s[1] = NftPoolViewFacet.nftPoolGet.selector;
        s[2] = NftPoolViewFacet.nftPoolAt.selector;
        s[3] = NftPoolViewFacet.nftPoolsOf.selector;
        s[4] = NftPoolViewFacet.nftPoolsOfCollection.selector;
        s[5] = NftPoolViewFacet.nftPoolHeldIds.selector;
        s[6] = NftPoolViewFacet.nftPoolOfToken.selector;
        s[7] = NftPoolViewFacet.nftPoolBuyQuote.selector;
        s[8] = NftPoolViewFacet.nftPoolSellQuote.selector;
        s[9] = NftPoolViewFacet.nftPoolBestBuy.selector;
        s[10] = NftPoolViewFacet.nftPoolBestSell.selector;
        s[11] = NftPoolViewFacet.nftPoolMaxSellable.selector;
        s[12] = NftPoolViewFacet.nftPoolPending.selector;
        s[13] = NftPoolViewFacet.nftPoolPriorOwnerOwed.selector;
        s[14] = NftPoolViewFacet.nftPoolCreatedBy.selector;
        s[15] = NftPoolViewFacet.nftPoolEthHeld.selector;
        s[16] = NftPoolViewFacet.nftPoolConfig.selector;
        s[17] = NftPoolViewFacet.nftPoolCollectionOf.selector;
    }

    function nftLoanSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](7);
        s[0] = NftLoanFacet.nftLoanCreateOffer.selector;
        s[1] = NftLoanFacet.nftLoanCancelOffer.selector;
        s[2] = NftLoanFacet.nftLoanAccept.selector;
        s[3] = NftLoanFacet.nftLoanRepay.selector;
        s[4] = NftLoanFacet.nftLoanClaimDefault.selector;
        s[5] = NftLoanFacet.nftLoanCreateOfferPinned.selector;
        s[6] = NftLoanFacet.nftLoanOfferPin.selector;
    }

    function nftLoanAdminSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](5);
        s[0] = NftLoanAdminFacet.nftLoanSetCollection.selector;
        s[1] = NftLoanAdminFacet.nftLoanSetProtocolFee.selector;
        s[2] = NftLoanAdminFacet.nftLoanSetOriginationFee.selector;
        s[3] = NftLoanAdminFacet.nftLoanSetMinApr.selector;
        s[4] = NftLoanAdminFacet.nftLoanSweepStranded.selector;
    }

    function nftLoanViewSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](17);
        s[0] = NftLoanViewFacet.nftLoanOfferCount.selector;
        s[1] = NftLoanViewFacet.nftLoanOffer.selector;
        s[2] = NftLoanViewFacet.nftLoanOfferAt.selector;
        s[3] = NftLoanViewFacet.nftLoanCount.selector;
        s[4] = NftLoanViewFacet.nftLoanGet.selector;
        s[5] = NftLoanViewFacet.nftLoanAt.selector;
        s[6] = NftLoanViewFacet.nftLoanOffersOf.selector;
        s[7] = NftLoanViewFacet.nftLoansOfBorrower.selector;
        s[8] = NftLoanViewFacet.nftLoansOfLender.selector;
        s[9] = NftLoanViewFacet.nftLoanOfToken.selector;
        s[10] = NftLoanViewFacet.nftLoanCollections.selector;
        s[11] = NftLoanViewFacet.nftLoanIsWhitelisted.selector;
        s[12] = NftLoanViewFacet.nftLoanActiveLoansOf.selector;
        s[13] = NftLoanViewFacet.nftLoanOpenOffersOf.selector;
        s[14] = NftLoanViewFacet.nftLoanDue.selector;
        s[15] = NftLoanViewFacet.nftLoanInterest.selector;
        s[16] = NftLoanViewFacet.nftLoanConfig.selector;
    }

    function ladderSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](10);
        s[0] = LadderFacet.ladderCreatePool.selector;
        s[1] = LadderFacet.ladderSetDistributor.selector;
        s[2] = LadderFacet.ladderSweepStranded.selector;
        s[3] = LadderFacet.ladderStake.selector;
        s[4] = LadderFacet.ladderWithdraw.selector;
        s[5] = LadderFacet.ladderEarlyExit.selector;
        s[6] = LadderFacet.ladderEmergencyWithdraw.selector;
        s[7] = LadderFacet.ladderGetReward.selector;
        s[8] = LadderFacet.ladderFund.selector;
        s[9] = LadderFacet.ladderNotifyRewardAmount.selector;
    }

    function ladderViewSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](16);
        s[0] = LadderViewFacet.ladderPoolCount.selector;
        s[1] = LadderViewFacet.ladderPool.selector;
        s[2] = LadderViewFacet.ladderPoolAt.selector;
        s[3] = LadderViewFacet.ladderPositionCount.selector;
        s[4] = LadderViewFacet.ladderPosition.selector;
        s[5] = LadderViewFacet.ladderPositionsOf.selector;
        s[6] = LadderViewFacet.ladderPositionDetailsOf.selector;
        s[7] = LadderViewFacet.ladderAccount.selector;
        s[8] = LadderViewFacet.ladderEarned.selector;
        s[9] = LadderViewFacet.ladderRewardPerToken.selector;
        s[10] = LadderViewFacet.ladderLastTimeRewardApplicable.selector;
        s[11] = LadderViewFacet.ladderBoostFor.selector;
        s[12] = LadderViewFacet.ladderPenaltyFor.selector;
        s[13] = LadderViewFacet.ladderExitPreview.selector;
        s[14] = LadderViewFacet.ladderHeld.selector;
        s[15] = LadderViewFacet.ladderConfig.selector;
    }

    function uriSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](3);
        s[0] = UriFacet.uriOf.selector;
        s[1] = UriFacet.uriJsonOf.selector;
        s[2] = UriFacet.uriSvgOf.selector;
    }

    function uriCardSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](1);
        s[0] = UriCardFacet.uriCardOf.selector;
    }
}
