// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {FbWorldFixture} from "../farms/base/FbWorldFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import {LibKdHero} from "../../contracts/kingdoms/libraries/LibKdHero.sol";
import {MockFdKingdomsFacet} from "../../contracts/mocks/MockFdKingdomsFacet.sol";
import {StakingAdminFacet} from "../../contracts/farms/StakingAdminFacet.sol";
import {PositionMarketFacet} from "../../contracts/frontier/PositionMarketFacet.sol";
import {PositionMarketViewFacet} from "../../contracts/frontier/PositionMarketViewFacet.sol";
import {PositionMarketInit} from "../../contracts/frontier/init/PositionMarketInit.sol";
import {BazaarFacet} from "../../contracts/frontier/BazaarFacet.sol";
import {BazaarViewFacet} from "../../contracts/frontier/BazaarViewFacet.sol";
import {BazaarInit} from "../../contracts/frontier/init/BazaarInit.sol";
import {AggregatorFacet} from "../../contracts/frontier/AggregatorFacet.sol";
import {AggregatorViewFacet} from "../../contracts/frontier/AggregatorViewFacet.sol";
import {AggregatorInit} from "../../contracts/frontier/init/AggregatorInit.sol";

/// @dev Shared setup for the relic exchange, NFT bazaar and route finder
///      tests: the REAL amm, twap, referral, revenue, pol, fee router, curve
///      and staking modules (FbWorldFixture), a test-only facet that writes
///      Kingdoms hero records, and each of the three modules cut in exactly
///      as lib/world.json lists it, with its initialiser.
abstract contract FrTradeFixture is FbWorldFixture {
    PositionMarketFacet internal market;
    PositionMarketViewFacet internal marketView;
    BazaarFacet internal bazaar;
    BazaarViewFacet internal bazaarView;
    AggregatorFacet internal agg;
    AggregatorViewFacet internal aggView;
    StakingAdminFacet internal stakeAdmin;
    MockFdKingdomsFacet internal kd;

    address internal carol = makeAddr("carol");
    address internal treasury = makeAddr("treasury");

    uint256 internal constant DAY = 1 days;
    uint256 internal constant YEAR = 365 days;
    uint256 internal constant MAX_LOCK = 4 * 365 days;

    function setUpTrade() internal {
        setUpWorldWithStaking();
        stakeAdmin = StakingAdminFacet(diamond);
        bytes4[] memory k = new bytes4[](2);
        k[0] = MockFdKingdomsFacet.mockTdSetHero.selector;
        k[1] = MockFdKingdomsFacet.mockTdSetHeroStatus.selector;
        cutIn(address(new MockFdKingdomsFacet()), k, address(0), "");
        kd = MockFdKingdomsFacet(diamond);

        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](2);
        cuts[0] = IDiamond.FacetCut(address(new PositionMarketFacet()), ADD, positionMarketSelectors());
        cuts[1] = IDiamond.FacetCut(address(new PositionMarketViewFacet()), ADD, positionMarketViewSelectors());
        cutIn(cuts, address(new PositionMarketInit()), abi.encodeCall(PositionMarketInit.initPositionMarket, ()));
        cuts[0] = IDiamond.FacetCut(address(new BazaarFacet()), ADD, bazaarSelectors());
        cuts[1] = IDiamond.FacetCut(address(new BazaarViewFacet()), ADD, bazaarViewSelectors());
        cutIn(cuts, address(new BazaarInit()), abi.encodeCall(BazaarInit.initBazaar, ()));
        cuts[0] = IDiamond.FacetCut(address(new AggregatorFacet()), ADD, aggregatorSelectors());
        cuts[1] = IDiamond.FacetCut(address(new AggregatorViewFacet()), ADD, aggregatorViewSelectors());
        cutIn(cuts, address(new AggregatorInit()), abi.encodeCall(AggregatorInit.initAggregator, ()));

        market = PositionMarketFacet(diamond);
        marketView = PositionMarketViewFacet(diamond);
        bazaar = BazaarFacet(diamond);
        bazaarView = BazaarViewFacet(diamond);
        agg = AggregatorFacet(diamond);
        aggView = AggregatorViewFacet(diamond);
        admin.adminSetTreasury(treasury);
    }

    // ------------------------------------------------------------------
    // helpers
    // ------------------------------------------------------------------

    function stakeId(uint256 positionId) internal pure returns (uint256) {
        return LibLedger.makeId(LibLedger.KIND_STAKE, positionId);
    }

    function heroId(uint256 n) internal pure returns (uint256) {
        return LibLedger.makeId(LibLedger.KIND_HERO, n);
    }

    function gearId(uint256 n) internal pure returns (uint256) {
        return LibLedger.makeId(LibLedger.KIND_GEAR, n);
    }

    function dropId(uint256 collection, uint256 serial) internal pure returns (uint256) {
        return LibLedger.makeId(LibLedger.KIND_DROP, (collection << 64) | serial);
    }

    function lockAs(address who, uint256 amount, uint256 duration) internal returns (uint256 id) {
        giveSend(who, amount);
        vm.prank(who);
        id = stake.stakeLock(amount, duration);
    }

    /// @dev The owner funds the staking reward pot from deposited stand-in $SEND.
    function fundStaking(uint256 amount) internal {
        giveSend(owner, amount);
        stakeAdmin.stakeNotifyReward(amount);
    }

    /// @dev Kingdoms hero `n`, held by `to`, with a record whose status is `status`.
    function hero(address to, uint256 n, uint256 status) internal returns (uint256 id) {
        LibKdHero.Hero memory h;
        h.name = "Test hero";
        h.level = 1;
        h.status = status;
        kd.mockTdSetHero(n, h);
        id = heroId(n);
        mintTo(to, id, 1);
    }

    // ------------------------------------------------------------------
    // selector lists (every external function of each facet)
    // ------------------------------------------------------------------

    function positionMarketSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](6);
        s[0] = PositionMarketFacet.positionMarketList.selector;
        s[1] = PositionMarketFacet.positionMarketCancel.selector;
        s[2] = PositionMarketFacet.positionMarketUpdatePrice.selector;
        s[3] = PositionMarketFacet.positionMarketBuy.selector;
        s[4] = PositionMarketFacet.positionMarketSetFee.selector;
        s[5] = PositionMarketFacet.positionMarketSweepStranded.selector;
    }

    function positionMarketViewSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](8);
        s[0] = PositionMarketViewFacet.positionMarketOrderCount.selector;
        s[1] = PositionMarketViewFacet.positionMarketOpenCount.selector;
        s[2] = PositionMarketViewFacet.positionMarketOrder.selector;
        s[3] = PositionMarketViewFacet.positionMarketOpenOrders.selector;
        s[4] = PositionMarketViewFacet.positionMarketOrderOfPosition.selector;
        s[5] = PositionMarketViewFacet.positionMarketOrdersOf.selector;
        s[6] = PositionMarketViewFacet.positionMarketQuote.selector;
        s[7] = PositionMarketViewFacet.positionMarketConfig.selector;
    }

    function bazaarSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](7);
        s[0] = BazaarFacet.bazaarList.selector;
        s[1] = BazaarFacet.bazaarCancel.selector;
        s[2] = BazaarFacet.bazaarUpdatePrice.selector;
        s[3] = BazaarFacet.bazaarBuy.selector;
        s[4] = BazaarFacet.bazaarSetFee.selector;
        s[5] = BazaarFacet.bazaarSweepStranded.selector;
        s[6] = BazaarFacet.bazaarListLot.selector;
    }

    function bazaarViewSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](11);
        s[0] = BazaarViewFacet.bazaarListingCount.selector;
        s[1] = BazaarViewFacet.bazaarOpenCount.selector;
        s[2] = BazaarViewFacet.bazaarListing.selector;
        s[3] = BazaarViewFacet.bazaarOpenListings.selector;
        s[4] = BazaarViewFacet.bazaarListingOfToken.selector;
        s[5] = BazaarViewFacet.bazaarListingsOf.selector;
        s[6] = BazaarViewFacet.bazaarQuote.selector;
        s[7] = BazaarViewFacet.bazaarConfig.selector;
        s[8] = BazaarViewFacet.bazaarOpenListingsOfKind.selector;
        s[9] = BazaarViewFacet.bazaarOpenListingsOfToken.selector;
        s[10] = BazaarViewFacet.bazaarEscrowed.selector;
    }

    function aggregatorSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](4);
        s[0] = AggregatorFacet.aggregatorBuySend.selector;
        s[1] = AggregatorFacet.aggregatorSellSend.selector;
        s[2] = AggregatorFacet.aggregatorSetFee.selector;
        s[3] = AggregatorFacet.aggregatorSweepStranded.selector;
    }

    function aggregatorViewSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](3);
        s[0] = AggregatorViewFacet.aggregatorQuoteBuy.selector;
        s[1] = AggregatorViewFacet.aggregatorQuoteSell.selector;
        s[2] = AggregatorViewFacet.aggregatorConfig.selector;
    }
}
