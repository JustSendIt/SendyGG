// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {SendlingFixture} from "./SendlingFixture.sol";
import {SendlingFacet} from "../../contracts/sendlings/SendlingFacet.sol";
import {SendlingCareFacet} from "../../contracts/sendlings/SendlingCareFacet.sol";
import {SendlingFuelFacet} from "../../contracts/sendlings/SendlingFuelFacet.sol";
import {SendlingJobsFacet} from "../../contracts/sendlings/SendlingJobsFacet.sol";
import {SendlingAdminFacet} from "../../contracts/sendlings/SendlingAdminFacet.sol";
import {SendlingRulesViewFacet} from "../../contracts/sendlings/SendlingRulesViewFacet.sol";
import {SendlingViewFacet} from "../../contracts/sendlings/SendlingViewFacet.sol";
import {GroupSelectors} from "./GroupSelectors.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import {MockSendToken} from "../../contracts/mocks/MockSendToken.sol";
import {SeasonsViewFacet} from "../../contracts/seasons/SeasonsViewFacet.sol";
import {WardrobeFacet} from "../../contracts/sendlings/WardrobeFacet.sol";
import {WardrobeLookFacet} from "../../contracts/sendlings/WardrobeLookFacet.sol";
import {WardrobeLendFacet} from "../../contracts/sendlings/WardrobeLendFacet.sol";
import {WardrobeViewFacet} from "../../contracts/sendlings/WardrobeViewFacet.sol";
import {WardrobeAdminFacet} from "../../contracts/sendlings/WardrobeAdminFacet.sol";
import {WardrobeInit} from "../../contracts/sendlings/WardrobeInit.sol";
import {RallyFacet} from "../../contracts/sendlings/RallyFacet.sol";
import {RallyViewFacet} from "../../contracts/sendlings/RallyViewFacet.sol";
import {RallyAdminFacet} from "../../contracts/sendlings/RallyAdminFacet.sol";
import {RallyInit} from "../../contracts/sendlings/RallyInit.sol";
import {RentalFacet} from "../../contracts/sendlings/RentalFacet.sol";
import {RentalViewFacet} from "../../contracts/sendlings/RentalViewFacet.sol";
import {RentalAdminFacet} from "../../contracts/sendlings/RentalAdminFacet.sol";
import {RentalInit} from "../../contracts/sendlings/init/RentalInit.sol";
import {OffersFacet} from "../../contracts/frontier/OffersFacet.sol";
import {OffersBuyFacet} from "../../contracts/frontier/OffersBuyFacet.sol";
import {OffersViewFacet} from "../../contracts/frontier/OffersViewFacet.sol";
import {OffersAdminFacet} from "../../contracts/frontier/OffersAdminFacet.sol";
import {OffersInit} from "../../contracts/frontier/init/OffersInit.sol";
import {SendlingPocketFacet} from "../../contracts/sendlings/SendlingPocketFacet.sol";
import {SendlingPocketInit} from "../../contracts/sendlings/SendlingPocketInit.sol";
import {NftLoanFacet} from "../../contracts/farms/NftLoanFacet.sol";
import {NftLoanAdminFacet} from "../../contracts/farms/NftLoanAdminFacet.sol";
import {NftLoanViewFacet} from "../../contracts/farms/NftLoanViewFacet.sol";
import {NftLoanInit} from "../../contracts/farms/init/NftLoanInit.sol";
import {LibSendlingIds} from "../../contracts/sendlings/libraries/LibSendlingIds.sol";
import {WardrobeTypeInput} from "../../contracts/sendlings/libraries/LibWardrobe.sol";
import "../../contracts/sendlings/libraries/LibSendling.sol";

/**
 * @dev The Sendlings group as a world has it: the REAL sendling module (SendlingFixture: real rhAccounts, Send Power
 *      and Season Hall's credit and views), with the REAL wardrobe in place of the fixture's mock, and the REAL rally,
 *      rental, Bazaar Offers, pocket and NFT loan modules cut in with their inits, as lib/world.json does. For the
 *      tests a mock hid a bug from (fixverify #10, #14, #16, #18, #41 and the rental and rally rules of round 2):
 *      every cross-module self-call here is the real one.
 */
abstract contract GroupFixture is SendlingFixture {
    WardrobeFacet internal wf;
    WardrobeLookFacet internal wlook;
    WardrobeLendFacet internal wlend;
    WardrobeViewFacet internal wv;
    WardrobeAdminFacet internal wadm;
    RallyFacet internal rally;
    RallyViewFacet internal rv;
    RallyAdminFacet internal radm;
    RentalFacet internal rental;
    RentalViewFacet internal rentv;
    OffersFacet internal offers;
    OffersViewFacet internal ov;
    SendlingPocketFacet internal pk;
    NftLoanFacet internal loans;
    NftLoanAdminFacet internal loanAdm;
    NftLoanViewFacet internal loanv;
    MockSendToken internal token; // an ERC-20 for pockets
    address internal pocket;

    // the test catalogue (wardrobe types): id, its slot
    uint256 internal constant CAP = 1; // head (slot 3), common
    uint256 internal constant PANTS = 2; // body (slot 0), common
    uint256 internal constant SHADES = 3; // eyes (slot 2), uncommon
    uint256 internal constant CROWN = 4; // head (slot 3), cosmic
    uint8 internal constant BODY = 0;
    uint8 internal constant EYES = 2;
    uint8 internal constant HEAD = 3;

    function setUpGroup() internal {
        setUpSendling();
        // every function of the real sendling facets (the fixture cut only what its own tests call)
        _fill(address(new SendlingFacet()), GroupSelectors.sendlingFacet());
        _fill(address(new SendlingCareFacet()), GroupSelectors.sendlingCareFacet());
        _fill(address(new SendlingFuelFacet()), GroupSelectors.sendlingFuelFacet());
        _fill(address(new SendlingJobsFacet()), GroupSelectors.sendlingJobsFacet());
        _fill(address(new SendlingViewFacet()), GroupSelectors.sendlingViewFacet());
        _fill(address(new SendlingRulesViewFacet()), GroupSelectors.sendlingRulesViewFacet());
        _fill(address(new SendlingAdminFacet()), GroupSelectors.sendlingAdminFacet());
        // the real wardrobe takes the mock's place (its two module selectors; the mock's own levers stay unused)
        bytes4[] memory gone = new bytes4[](2);
        gone[0] = bytes4(keccak256("wardrobeBonusOf(uint256)"));
        gone[1] = bytes4(keccak256("wardrobeReleaseAll(uint256,address)"));
        IDiamond.FacetCut[] memory rm = new IDiamond.FacetCut[](1);
        rm[0] = IDiamond.FacetCut(address(0), IDiamond.FacetCutAction.Remove, gone);
        cutIn(rm, address(0), "");
        // the rest of Season Hall's views (the Rally reads seasonInfo)
        bytes4[] memory all = GroupSelectors.seasonsViewFacet();
        bytes4[] memory more = new bytes4[](all.length);
        uint256 k;
        for (uint256 i; i < all.length; ++i) {
            if (all[i] == SeasonsViewFacet.seasonNow.selector || all[i] == SeasonsViewFacet.seasonXp.selector) continue;
            more[k++] = all[i];
        }
        assembly ("memory-safe") {
            mstore(more, k)
        }
        IDiamond.FacetCut[] memory sv = new IDiamond.FacetCut[](1);
        sv[0] = IDiamond.FacetCut(address(new SeasonsViewFacet()), ADD, more);
        cutIn(sv, address(0), "");

        IDiamond.FacetCut[] memory w = new IDiamond.FacetCut[](5);
        w[0] = IDiamond.FacetCut(address(new WardrobeFacet()), ADD, GroupSelectors.wardrobeFacet());
        w[1] = IDiamond.FacetCut(address(new WardrobeLookFacet()), ADD, GroupSelectors.wardrobeLookFacet());
        w[2] = IDiamond.FacetCut(address(new WardrobeLendFacet()), ADD, GroupSelectors.wardrobeLendFacet());
        w[3] = IDiamond.FacetCut(address(new WardrobeViewFacet()), ADD, GroupSelectors.wardrobeViewFacet());
        w[4] = IDiamond.FacetCut(address(new WardrobeAdminFacet()), ADD, GroupSelectors.wardrobeAdminFacet());
        cutIn(w, address(new WardrobeInit()), abi.encodeCall(WardrobeInit.initWardrobe, ()));
        wf = WardrobeFacet(diamond);
        wlook = WardrobeLookFacet(diamond);
        wlend = WardrobeLendFacet(diamond);
        wv = WardrobeViewFacet(diamond);
        wadm = WardrobeAdminFacet(diamond);

        IDiamond.FacetCut[] memory r = new IDiamond.FacetCut[](3);
        r[0] = IDiamond.FacetCut(address(new RallyFacet()), ADD, GroupSelectors.rallyFacet());
        r[1] = IDiamond.FacetCut(address(new RallyViewFacet()), ADD, GroupSelectors.rallyViewFacet());
        r[2] = IDiamond.FacetCut(address(new RallyAdminFacet()), ADD, GroupSelectors.rallyAdminFacet());
        cutIn(r, address(new RallyInit()), abi.encodeCall(RallyInit.initRally, ()));
        rally = RallyFacet(diamond);
        rv = RallyViewFacet(diamond);
        radm = RallyAdminFacet(diamond);

        IDiamond.FacetCut[] memory re = new IDiamond.FacetCut[](3);
        re[0] = IDiamond.FacetCut(address(new RentalFacet()), ADD, GroupSelectors.rentalFacet());
        re[1] = IDiamond.FacetCut(address(new RentalViewFacet()), ADD, GroupSelectors.rentalViewFacet());
        re[2] = IDiamond.FacetCut(address(new RentalAdminFacet()), ADD, GroupSelectors.rentalAdminFacet());
        cutIn(re, address(new RentalInit()), abi.encodeCall(RentalInit.initRental, ()));
        rental = RentalFacet(diamond);
        rentv = RentalViewFacet(diamond);

        IDiamond.FacetCut[] memory o = new IDiamond.FacetCut[](4);
        o[0] = IDiamond.FacetCut(address(new OffersFacet()), ADD, GroupSelectors.offersFacet());
        o[1] = IDiamond.FacetCut(address(new OffersBuyFacet()), ADD, GroupSelectors.offersBuyFacet());
        o[2] = IDiamond.FacetCut(address(new OffersViewFacet()), ADD, GroupSelectors.offersViewFacet());
        o[3] = IDiamond.FacetCut(address(new OffersAdminFacet()), ADD, GroupSelectors.offersAdminFacet());
        cutIn(o, address(new OffersInit()), abi.encodeCall(OffersInit.initOffers, ()));
        offers = OffersFacet(diamond);
        ov = OffersViewFacet(diamond);

        IDiamond.FacetCut[] memory p = new IDiamond.FacetCut[](1);
        p[0] = IDiamond.FacetCut(address(new SendlingPocketFacet()), ADD, GroupSelectors.sendlingPocketFacet());
        cutIn(p, address(new SendlingPocketInit()), abi.encodeCall(SendlingPocketInit.initSendlingPocket, ()));
        pk = SendlingPocketFacet(diamond);
        pocket = pk.sendlingPocketConfig().pocket;

        IDiamond.FacetCut[] memory l = new IDiamond.FacetCut[](3);
        l[0] = IDiamond.FacetCut(address(new NftLoanFacet()), ADD, GroupSelectors.nftLoanFacet());
        l[1] = IDiamond.FacetCut(address(new NftLoanAdminFacet()), ADD, GroupSelectors.nftLoanAdminFacet());
        l[2] = IDiamond.FacetCut(address(new NftLoanViewFacet()), ADD, GroupSelectors.nftLoanViewFacet());
        cutIn(l, address(new NftLoanInit()), abi.encodeCall(NftLoanInit.initNftLoan, ()));
        loans = NftLoanFacet(diamond);
        loanAdm = NftLoanAdminFacet(diamond);
        loanv = NftLoanViewFacet(diamond);

        // the wardrobe's catalogue
        WardrobeTypeInput[] memory ts = new WardrobeTypeInput[](4);
        ts[0] = _type(CAP, "Toy Cap", HEAD, 0, [int8(0), 1, 0, 0]);
        ts[1] = _type(PANTS, "Toy Pants", BODY, 0, [int8(0), 1, 0, 0]);
        ts[2] = _type(SHADES, "Star Shades", EYES, 1, [int8(1), 0, 1, 0]);
        ts[3] = _type(CROWN, "Comet Crown", HEAD, 5, [int8(2), 2, 1, 1]);
        wadm.wardrobeAdminAddTypes(ts);

        // an ERC-20 for pockets
        token = new MockSendToken(1_000_000 ether, 0);
        token.transfer(alice, 1_000 ether);
        token.transfer(bob, 1_000 ether);
        vm.prank(alice);
        token.approve(pocket, type(uint256).max);
        vm.prank(bob);
        token.approve(pocket, type(uint256).max);
        giveSend(address(this), 10_000_000e18); // the owner's SEND for Rally pots
    }

    /// @dev Adds the selectors of `all` the diamond doesn't serve yet, to `facet`.
    function _fill(address facet, bytes4[] memory all) internal {
        bytes4[] memory missing = new bytes4[](all.length);
        uint256 k;
        for (uint256 i; i < all.length; ++i) if (loupe.facetAddress(all[i]) == address(0)) missing[k++] = all[i];
        if (k == 0) return;
        assembly ("memory-safe") {
            mstore(missing, k)
        }
        cutIn(facet, missing, address(0), "");
    }

    function _type(uint256 id, string memory name, uint8 slot, uint8 tier, int8[4] memory mods)
        internal
        pure
        returns (WardrobeTypeInput memory)
    {
        uint32[6] memory supply = [uint32(1_000), 500, 250, 100, 50, 5];
        return WardrobeTypeInput({id: id, name: name, slots: uint16(1) << slot, eitherHand: false, tier: tier, maxSupply: supply[tier], mods: mods, forSale: false});
    }

    // ------------------------------------------------------------------
    // acting
    // ------------------------------------------------------------------

    function piece(uint256 typeId) internal pure returns (uint256) {
        return LibSendlingIds.wardrobeId(typeId);
    }

    /// @dev The owner mints `n` copies of `typeId` to `to`.
    function give(address to, uint256 typeId, uint256 n) internal {
        wadm.wardrobeAdminMint(to, typeId, n);
    }

    function wear(address wallet, uint256 sid, uint8 slot, uint256 typeId) internal {
        vm.prank(wallet);
        wf.wardrobeEquip(sid, slot, piece(typeId));
    }

    function takeOff(address wallet, uint256 sid, uint8 slot) internal {
        vm.prank(wallet);
        wf.wardrobeUnequip(sid, slot);
    }

    /// @dev When what Sendling `sid` keeps last changed (the wardrobe's stamp).
    function changedAt(uint256 sid) internal view returns (uint64 at) {
        (at,) = wv.wardrobeStateOf(sid);
    }

    function seasonNow() internal view returns (uint256 season, uint256 end) {
        (season,,, end) = seasons.seasonNow();
    }

    /// @dev Its place on `board` of the running season (0: none).
    function rankNow(uint256 sid, uint8 board) internal view returns (uint256) {
        (uint256 season,) = seasonNow();
        return rv.rallyStandingOf(season, sid).rank[board];
    }
}
