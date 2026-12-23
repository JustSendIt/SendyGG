// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {RhAccountsFixture} from "./RhAccountsFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import "../../contracts/sendrh/RhAccountsTypes.sol";
import {RhPointsFacet} from "../../contracts/sendrh/RhPointsFacet.sol";
import {RhPointsViewFacet} from "../../contracts/sendrh/RhPointsViewFacet.sol";
import {RhPointsInit} from "../../contracts/sendrh/init/RhPointsInit.sol";

/// @dev rhAccounts with the real points module cut in after it, as
///      lib/world.json orders them: the awards this area pays, and the decay
///      settlements around every change of standing, run through rhPoints.
contract RhAccountsWithPointsTest is RhAccountsFixture {
    uint256 internal constant ALICE = 0xA11CE;
    address internal alice = vm.addr(ALICE);
    RhPointsViewFacet internal pv;

    function setUp() public {
        setUpRh(false); // its test-only kinds are overwritten by rhPoints' own init below

        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](2);
        bytes4[] memory p = new bytes4[](5);
        p[0] = RhPointsFacet.rhSettleDecay.selector;
        p[1] = RhPointsFacet.rhCheckIn.selector;
        p[2] = RhPointsFacet.rhEggCommit.selector;
        p[3] = RhPointsFacet.rhEggReveal.selector;
        p[4] = RhPointsFacet.rhEggPayUnpaid.selector;
        cuts[0] = IDiamond.FacetCut(address(new RhPointsFacet()), ADD, p);
        bytes4[] memory v = new bytes4[](1);
        v[0] = RhPointsViewFacet.rhPointsOf.selector;
        cuts[1] = IDiamond.FacetCut(address(new RhPointsViewFacet()), ADD, v);
        cutIn(cuts, address(new RhPointsInit()), abi.encodeCall(RhPointsInit.initRhPoints, ()));
        pv = RhPointsViewFacet(diamond);
    }

    function test_ThisAreasPointsAndSanctionsRunThroughRhPoints() public {
        uint256 id = join(ALICE, "alice");
        assertEq(pv.rhPointsOf(id), 150, "connect_wallet, as rhPoints configures it");
        LibRhAccounts.Profile memory p;
        p.bio = keccak256("salt|gm");
        vm.prank(alice);
        prof.rhSetProfile(p);
        assertEq(pv.rhPointsOf(id), 180, "customize");

        // every change of standing settles decay through the real module
        vm.prank(moderator);
        mod.rhStrike(id, keccak256("spam"), false);
        vm.warp(T0 + 3 days);
        vm.prank(moderator);
        mod.rhRestrict(id, 2, 0);
        giveSend(alice, 1_000_000 ether);
        vm.prank(alice);
        mod.rhBuyOut(type(uint256).max);
        vm.prank(moderator);
        mod.rhUnrestrict(id);
        assertTrue(views.rhIsActive(id));
        assertEq(pv.rhPointsOf(id), 180, "a balance at or under 5,000 never decays");
    }
}
