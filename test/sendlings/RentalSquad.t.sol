// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {RhCommunityFixture} from "../sendrh/RhCommunityFixture.sol";
import {GroupSelectors} from "./GroupSelectors.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {RentalFacet} from "../../contracts/sendlings/RentalFacet.sol";
import {RentalViewFacet} from "../../contracts/sendlings/RentalViewFacet.sol";
import {RentalAdminFacet} from "../../contracts/sendlings/RentalAdminFacet.sol";
import {RentalInit} from "../../contracts/sendlings/init/RentalInit.sol";
import "../../contracts/sendlings/libraries/LibRental.sol";
import "../../contracts/sendrh/libraries/LibRhCommunity.sol";
import {MockSendlingFacet, MockSendlingSelectors} from "./MockSendlings.sol";

/// @dev #30: a Send Squad reservation on a rental, checked against the REAL rhCommunity squad gate (the rental's
///      earlier test answered `rhSquadCanCall` from a mock). A member who joined holding the gate token and then fell
///      below it can't take a listing reserved for the squad, and the view says why.
contract RentalSquadTest is RhCommunityFixture {
    RentalFacet internal rental;
    RentalViewFacet internal rentv;
    MockSendlingFacet internal sl;

    function setUp() public {
        setUpCommunity();
        bytes4[] memory m = MockSendlingSelectors.module();
        bytes4[] memory l = MockSendlingSelectors.levers();
        bytes4[] memory both = new bytes4[](m.length + l.length);
        for (uint256 i; i < m.length; ++i) both[i] = m[i];
        for (uint256 i; i < l.length; ++i) both[m.length + i] = l[i];
        cutIn(address(new MockSendlingFacet()), both, address(0), "");
        sl = MockSendlingFacet(diamond);
        IDiamond.FacetCut[] memory r = new IDiamond.FacetCut[](3);
        r[0] = IDiamond.FacetCut(address(new RentalFacet()), ADD, GroupSelectors.rentalFacet());
        r[1] = IDiamond.FacetCut(address(new RentalViewFacet()), ADD, GroupSelectors.rentalViewFacet());
        r[2] = IDiamond.FacetCut(address(new RentalAdminFacet()), ADD, GroupSelectors.rentalAdminFacet());
        cutIn(r, address(new RentalInit()), abi.encodeCall(RentalInit.initRental, ()));
        rental = RentalFacet(diamond);
        rentv = RentalViewFacet(diamond);
    }

    function test_30_TheRealSquadGateDecidesWhoTakesAReservedRental() public {
        uint256 lister = holder(1, tok, 100e18);
        vm.prank(wallet(1));
        uint256 sid = squads.rhSquadCreate("Rentals", bytes32("bio"), bytes32(0), bytes32(0), address(tok), RH_GATE_TOKENS, 50e18);
        uint256 member = holder(2, tok, 50e18);
        vm.prank(wallet(2));
        squads.rhSquadJoin(sid);
        holder(3, tok, 0); // not in the squad
        assertTrue(squadViews.rhSquadCanCall(sid, member));

        uint256 buddy = sl.mockSendlingMint(wallet(1), 1);
        RentalTerms memory t;
        t.period = 1 days;
        t.split = [uint8(100), 0, 0];
        t.reservedSquad = sid;
        vm.prank(wallet(1));
        uint256 id = rental.rentalList(buddy, t);
        assertGt(lister, 0);

        (bool ok, uint8 why) = rentv.rentalCanTake(id, member);
        assertTrue(ok, "a verified member may");
        vm.prank(wallet(3));
        vm.expectRevert();
        rental.rentalTake(id, t);

        // the member falls below the gate: the real gate reads it at once
        tok.burn(wallet(2), 1);
        assertFalse(squadViews.rhSquadCanCall(sid, member));
        (ok, why) = rentv.rentalCanTake(id, member);
        assertFalse(ok);
        assertEq(why, 3, "reserved");
        vm.prank(wallet(2));
        vm.expectRevert(abi.encodeWithSelector(RentalReserved.selector, id, member));
        rental.rentalTake(id, t);
        // back at the gate, it takes it
        tok.mint(wallet(2), 1);
        vm.prank(wallet(2));
        rental.rentalTake(id, t);
        assertEq(rentv.rentalGet(id).renter, member);
    }

    /// @dev R25 (#42's squad branch): a listing reserved for a squad, with auto-relist, goes back to the lister at the
    ///      end of a full period and is never relisted: its last renter would hit RentalRetake and everyone outside the
    ///      squad RentalReserved, so the Sendling would sit in escrow. A relist rule that checked only `reservedFor`
    ///      (dropping `|| reservedSquad != 0`) relisted it.
    function test_R25_ASquadReservedListingIsNeverRelisted() public {
        holder(1, tok, 100e18);
        vm.prank(wallet(1));
        uint256 sid = squads.rhSquadCreate("Rentals", bytes32("bio"), bytes32(0), bytes32(0), address(tok), RH_GATE_TOKENS, 50e18);
        uint256 member = holder(2, tok, 50e18);
        vm.prank(wallet(2));
        squads.rhSquadJoin(sid);
        uint256 buddy = sl.mockSendlingMint(wallet(1), 1);
        RentalTerms memory t;
        t.period = 1 days;
        t.split = [uint8(100), 0, 0];
        t.reservedSquad = sid;
        t.autoRelist = true;
        vm.prank(wallet(1));
        uint256 id = rental.rentalList(buddy, t);
        vm.prank(wallet(2));
        rental.rentalTake(id, t);
        assertEq(rentv.rentalGet(id).renter, member);
        vm.warp(block.timestamp + 1 days);
        vm.prank(wallet(2));
        rental.rentalEnd(id); // a full period
        assertEq(rentv.rentalGet(id).next, 0, "no relisting");
        assertEq(ledger.balanceOf(wallet(1), buddy), 1, "back to the lister");
    }
}
