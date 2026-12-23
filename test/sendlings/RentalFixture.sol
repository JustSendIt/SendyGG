// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {RhAccountsFixture} from "../sendrh/RhAccountsFixture.sol";
import {SendPowerProbe} from "../base/SendPowerProbe.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import {RentalFacet} from "../../contracts/sendlings/RentalFacet.sol";
import {RentalViewFacet} from "../../contracts/sendlings/RentalViewFacet.sol";
import {RentalAdminFacet} from "../../contracts/sendlings/RentalAdminFacet.sol";
import {RentalInit} from "../../contracts/sendlings/init/RentalInit.sol";
import "../../contracts/sendlings/libraries/LibRental.sol";
import {MockSendlingFacet, MockSquadsFacet, MockSendlingSelectors} from "./MockSendlings.sol";

/**
 * @dev Base of the Borrow a Buddy tests: a Send diamond with the REAL rhAccounts (so the real `rhRelay` and
 *      `rhSetRelayable`), the REAL rhPoints (Send Power, SendPowerProbe), a mock of the `sendling` module's
 *      ISendlings.sol side (MockSendlingFacet: Sendlings, Fuel, the diamond-only hooks) and of rhCommunity's
 *      `rhSquadMember`, and the rental module cut in with RentalInit as lib/world.json lists it. The owner then
 *      marks the module's relayable moves, as lib/seeds/rental.ts does.
 *
 *      Send IDs: alice (A, wallets alice and alice2) lists, bob (B) and frank (F) rent, carol (C) is a partner,
 *      dave (D) a payout Send ID, erin (E) an email account with no wallet. `stranger` has no Send ID.
 */
abstract contract RentalFixture is RhAccountsFixture, SendPowerProbe, IRentalEvents {
    bytes32 internal constant MODULE = "sendlings.rental";
    uint256 internal constant SEND = LibLedger.SEND;
    uint256 internal constant UPFRONT = 1_000 ether;
    uint32 internal constant PERIOD = 7 days;

    RentalFacet internal rental;
    RentalViewFacet internal rview;
    RentalAdminFacet internal radmin;
    MockSendlingFacet internal sl;
    MockSquadsFacet internal squads;

    address internal alice = makeAddr("alice");
    address internal alice2 = makeAddr("alice2");
    address internal bob = makeAddr("bob");
    address internal carol = makeAddr("carol");
    address internal dave = makeAddr("dave");
    address internal frank = makeAddr("frank");
    address internal stranger = makeAddr("stranger");

    uint256 internal A;
    uint256 internal B;
    uint256 internal C;
    uint256 internal D;
    uint256 internal E;
    uint256 internal F;
    uint256 internal buddy; // alice's Sendling #1
    uint256 internal buddy2; // alice's Sendling #2

    function setUpRental() internal {
        setUpRh(false);
        cutSendPower();
        IDiamond.FacetCut[] memory mocks = new IDiamond.FacetCut[](2);
        bytes4[] memory m = MockSendlingSelectors.module();
        bytes4[] memory l = MockSendlingSelectors.levers();
        bytes4[] memory both = new bytes4[](m.length + l.length);
        for (uint256 i; i < m.length; ++i) both[i] = m[i];
        for (uint256 i; i < l.length; ++i) both[m.length + i] = l[i];
        mocks[0] = IDiamond.FacetCut(address(new MockSendlingFacet()), ADD, both);
        mocks[1] = IDiamond.FacetCut(address(new MockSquadsFacet()), ADD, MockSendlingSelectors.squads());
        cutIn(mocks, address(0), "");
        sl = MockSendlingFacet(diamond);
        squads = MockSquadsFacet(diamond);

        cutRental();
        rental = RentalFacet(diamond);
        rview = RentalViewFacet(diamond);
        radmin = RentalAdminFacet(diamond);
        adm.rhSetRelayable(relayable(), true);

        A = spOpen(alice);
        sl.mockSendlingLink(A, alice2);
        B = spOpen(bob);
        C = spOpen(carol);
        D = spOpen(dave);
        E = sl.mockSendlingOpenVouched();
        F = spOpen(frank);
        buddy = sl.mockSendlingMint(alice, 1);
        buddy2 = sl.mockSendlingMint(alice, 2);
        giveSend(bob, 100 * UPFRONT);
        giveSend(frank, 100 * UPFRONT);
        giveSend(address(this), 1_000_000 ether); // the Fuel the tests credit
    }

    function cutRental() internal {
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](3);
        cuts[0] = IDiamond.FacetCut(address(new RentalFacet()), ADD, rentalSelectors());
        cuts[1] = IDiamond.FacetCut(address(new RentalViewFacet()), ADD, rentalViewSelectors());
        cuts[2] = IDiamond.FacetCut(address(new RentalAdminFacet()), ADD, rentalAdminSelectors());
        cutIn(cuts, address(new RentalInit()), abi.encodeCall(RentalInit.initRental, ()));
    }

    // ------------------------------------------------------------------
    // acting
    // ------------------------------------------------------------------

    /// @dev The standard terms: 1,000 SEND upfront, a week, Fuel 60/30/10 with carol as partner and dave's Send
    ///      ID as payout, open to anyone, no relist.
    function terms() internal view returns (RentalTerms memory t) {
        t.upfront = UPFRONT;
        t.period = PERIOD;
        t.split = [uint8(60), 30, 10];
        t.partner = C;
        t.payout = D;
    }

    function list(RentalTerms memory t) internal returns (uint256 id) {
        vm.prank(alice);
        id = rental.rentalList(buddy, t);
    }

    function take(address who, uint256 id, RentalTerms memory t) internal {
        vm.prank(who);
        rental.rentalTake(id, t);
    }

    /// @dev Alice lists buddy on the standard terms and bob takes it.
    function running() internal returns (uint256 id) {
        id = list(terms());
        take(bob, id, terms());
    }

    /// @dev `amount` of Fuel credited to Sendling `id` (from the test's own ledger SEND).
    function credit(uint256 id, uint256 amount) internal {
        sl.mockSendlingCredit(id, amount);
    }

    function relay(uint256 account, bytes memory call) internal returns (bytes memory) {
        vm.prank(operator);
        return acc.rhRelay(account, call);
    }

    function fuelOf(uint256 id) internal view returns (uint256 fuel) {
        (fuel,,,,) = sl.mockSendlingState(id);
    }

    function renterOf(uint256 id) internal view returns (uint256 renter, uint64 until) {
        (, renter, until,,) = sl.mockSendlingState(id);
    }

    function esc() internal pure returns (address) {
        return LibLedger.escrow(MODULE);
    }

    // ------------------------------------------------------------------
    // selectors
    // ------------------------------------------------------------------

    /// @dev The moves lib/seeds/rental.ts marks relayable.
    function relayable() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](4);
        s[0] = RentalFacet.rentalCancel.selector;
        s[1] = RentalFacet.rentalClaim.selector;
        s[2] = RentalFacet.rentalExtendOffer.selector;
        s[3] = RentalFacet.rentalSetAutoRelist.selector;
    }

    function rentalSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](9);
        s[0] = RentalFacet.rentalList.selector;
        s[1] = RentalFacet.rentalCancel.selector;
        s[2] = RentalFacet.rentalExtendOffer.selector;
        s[3] = RentalFacet.rentalTake.selector;
        s[4] = RentalFacet.rentalExtendAccept.selector;
        s[5] = RentalFacet.rentalClaim.selector;
        s[6] = RentalFacet.rentalEnd.selector;
        s[7] = RentalFacet.rentalCollect.selector;
        s[8] = RentalFacet.rentalSetAutoRelist.selector;
    }

    function rentalViewSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](11);
        s[0] = RentalViewFacet.rentalCount.selector;
        s[1] = RentalViewFacet.rentalGet.selector;
        s[2] = RentalViewFacet.rentalOfSendling.selector;
        s[3] = RentalViewFacet.rentalActiveCount.selector;
        s[4] = RentalViewFacet.rentalActive.selector;
        s[5] = RentalViewFacet.rentalsOf.selector;
        s[6] = RentalViewFacet.rentalLiveOf.selector;
        s[7] = RentalViewFacet.rentalOwedOf.selector;
        s[8] = RentalViewFacet.rentalCanTake.selector;
        s[9] = RentalViewFacet.rentalPending.selector;
        s[10] = RentalViewFacet.rentalConfig.selector;
    }

    function rentalAdminSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](3);
        s[0] = RentalAdminFacet.rentalSetConfig.selector;
        s[1] = RentalAdminFacet.rentalAdminCancel.selector;
        s[2] = RentalAdminFacet.rentalSweepStranded.selector;
    }
}
