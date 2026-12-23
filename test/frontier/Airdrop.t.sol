// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {FrontierF1Fixture} from "./FrontierF1Fixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {LibLedger, LedgerInsufficientBalance} from "../../contracts/ledger/LibLedger.sol";
import {NotContractOwner, NotDelegatecalled} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {AirdropFacet} from "../../contracts/frontier/AirdropFacet.sol";
import {AirdropViewFacet} from "../../contracts/frontier/AirdropViewFacet.sol";
import {AirdropInit} from "../../contracts/frontier/init/AirdropInit.sol";
import "../../contracts/frontier/libraries/LibFrAirdrop.sol";

contract AirdropTest is FrontierF1Fixture {
    AirdropFacet internal air;
    AirdropViewFacet internal views;
    bytes32 internal constant MODULE = "frontier.airdrop";

    uint256 internal constant DAY = 1 days;
    uint256 internal constant TOTAL = 1_000_000 ether;

    // the list: alice 100k, bob 200k, carol 300k, dave 400k (sums to TOTAL)
    address[] internal who;
    uint256[] internal amt;
    bytes32[] internal leaves;
    bytes32 internal root;

    function setUp() public {
        setUpSend();
        cutAirdrop();
        air = AirdropFacet(diamond);
        views = AirdropViewFacet(diamond);
        vm.warp(T0);
        giveSendTo(address(this), 50_000_000 ether); // the funder (also the diamond's owner)
        giveSendTo(bob, 10_000_000 ether);
        address[4] memory w = [alice, bob, carol, dave];
        for (uint256 i = 0; i < 4; ++i) {
            who.push(w[i]);
            amt.push((i + 1) * 100_000 ether);
            leaves.push(leafOf(w[i], amt[i]));
        }
        root = merkleRoot(leaves);
    }

    function giveSendTo(address to, uint256 amount) internal {
        if (to == address(this)) {
            sendToken.approve(diamond, amount);
            ledger.ledgerDepositSend(amount);
        } else {
            giveSend(to, amount);
        }
    }

    function esc() internal pure returns (address) {
        return LibLedger.escrow(MODULE);
    }

    /// @dev The leaf as the module builds it: bound to this diamond, hashed twice.
    function leafOf(address account, uint256 amount) internal view returns (bytes32) {
        return keccak256(bytes.concat(keccak256(abi.encode(diamond, account, amount))));
    }

    function proofOf(uint256 i) internal view returns (bytes32[] memory) {
        return merkleProof(leaves, i);
    }

    function newDrop(uint256 total) internal returns (uint256 id) {
        id = air.airdropCreate(root, total, uint64(block.timestamp + 30 * DAY));
    }

    function claim(uint256 id, uint256 i) internal {
        bytes32[] memory p = proofOf(i);
        vm.prank(who[i]);
        air.airdropClaim(id, amt[i], p);
    }

    function assertBooks() internal view {
        assertEq(bal(esc(), SEND), views.airdropHeld(), "escrow = books");
    }

    // ------------------------------------------------------------------
    // init and config
    // ------------------------------------------------------------------

    function test_InitSetsTheDefaults() public view {
        AirdropConfigView memory c = views.airdropConfig();
        assertEq(c.minClaimWindow, 1 days);
        assertEq(c.maxClaimWindow, 180 days);
        assertEq(c.maxClaimWindowCap, 3 * 365 days);
        assertEq(c.minTotal, 100_000 ether);
        assertEq(c.escrow, esc());
        assertEq(views.airdropCount(), 0);
        assertEq(views.airdropHeld(), 0);
    }

    function test_InitRunsOnceAndOnlyByDelegatecall() public {
        AirdropInit again = new AirdropInit();
        vm.expectRevert(AirdropAlreadyInitialized.selector);
        cutIn(new IDiamond.FacetCut[](0), address(again), abi.encodeCall(AirdropInit.initAirdrop, ()));
        vm.expectRevert(NotDelegatecalled.selector);
        again.initAirdrop();
    }

    // ------------------------------------------------------------------
    // the happy path
    // ------------------------------------------------------------------

    function test_CreateHoldsTheSendForTheList() public {
        uint256 before = bal(address(this), SEND);
        vm.expectEmit(true, true, true, true, diamond);
        emit IAirdropEvents.AirdropCreated(1, address(this), root, TOTAL, uint64(T0 + 30 * DAY));
        uint256 id = newDrop(TOTAL);
        assertEq(id, 1);
        AirdropView memory d = views.airdropGet(id);
        assertEq(d.id, 1);
        assertEq(d.funder, address(this));
        assertEq(d.root, root);
        assertEq(d.createdAt, T0);
        assertEq(d.deadline, T0 + 30 * DAY);
        assertEq(d.total, TOTAL);
        assertEq(d.claimed, 0);
        assertEq(d.claims, 0);
        assertEq(d.left, TOTAL);
        assertTrue(d.open);
        assertFalse(d.reclaimed);
        assertEq(bal(address(this), SEND), before - TOTAL);
        (uint256[] memory page, uint256 total) = views.airdropsByFunder(address(this), 0, 10);
        assertEq(total, 1);
        assertEq(page[0], 1);
        assertBooks();
    }

    function test_EveryoneOnTheListClaimsTheirAmountOnce() public {
        uint256 id = newDrop(TOTAL);
        for (uint256 i = 0; i < 4; ++i) {
            assertTrue(views.airdropVerify(id, who[i], amt[i], proofOf(i)));
            assertFalse(views.airdropHasClaimed(id, who[i]));
            vm.expectEmit(true, true, true, true, diamond);
            emit IAirdropEvents.AirdropClaimed(id, who[i], amt[i]);
            claim(id, i);
            assertTrue(views.airdropHasClaimed(id, who[i]));
            assertBooks();
        }
        assertEq(bal(alice, SEND), 100_000 ether);
        assertEq(bal(carol, SEND), 300_000 ether);
        assertEq(bal(dave, SEND), 400_000 ether);
        AirdropView memory d = views.airdropGet(id);
        assertEq(d.claimed, TOTAL);
        assertEq(d.claims, 4);
        assertEq(d.left, 0);
        assertEq(bal(esc(), SEND), 0);
        bytes32[] memory p = proofOf(1);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(AirdropAlreadyClaimed.selector, id, bob));
        air.airdropClaim(id, amt[1], p);
    }

    function test_TheLeafIsBoundToThisDiamondAndHashedTwice() public view {
        assertEq(views.airdropLeaf(alice, 5 ether), leafOf(alice, 5 ether));
        assertTrue(views.airdropLeaf(alice, 5 ether) != keccak256(abi.encode(diamond, alice, 5 ether)));
        assertTrue(views.airdropLeaf(alice, 5 ether) != keccak256(bytes.concat(keccak256(abi.encode(address(1), alice, 5 ether)))));
    }

    // ------------------------------------------------------------------
    // claim refusals
    // ------------------------------------------------------------------

    function test_ClaimRefusals() public {
        uint256 id = newDrop(TOTAL);
        bytes32[] memory p = proofOf(0);
        vm.startPrank(alice);
        // a bigger amount than the list gives
        vm.expectRevert(abi.encodeWithSelector(AirdropInvalidProof.selector, id, alice, 100_001 ether));
        air.airdropClaim(id, 100_001 ether, p);
        vm.expectRevert(AirdropZeroAmount.selector);
        air.airdropClaim(id, 0, p);
        vm.expectRevert(abi.encodeWithSelector(AirdropNoSuchDrop.selector, 2));
        air.airdropClaim(2, 100_000 ether, p);
        vm.stopPrank();
        // someone else's proof
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(AirdropInvalidProof.selector, id, bob, 100_000 ether));
        air.airdropClaim(id, 100_000 ether, p);
        // an outsider
        bytes32[] memory p3 = proofOf(3);
        vm.prank(makeAddr("rugger"));
        vm.expectRevert(abi.encodeWithSelector(AirdropInvalidProof.selector, id, makeAddr("rugger"), 400_000 ether));
        air.airdropClaim(id, 400_000 ether, p3);
        // an inner node passed off as a leaf, with the rest of the path
        bytes32[] memory full = proofOf(0);
        bytes32[] memory tail = new bytes32[](1);
        tail[0] = full[1];
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(AirdropInvalidProof.selector, id, alice, uint256(hashPair(leaves[0], leaves[1]))));
        air.airdropClaim(id, uint256(hashPair(leaves[0], leaves[1])), tail);
        // after the deadline
        vm.warp(T0 + 30 * DAY);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(AirdropClosed.selector, id, uint64(T0 + 30 * DAY)));
        air.airdropClaim(id, 100_000 ether, p);
        assertBooks();
    }

    function test_AListThatPromisesTooMuchRunsShortUntilToppedUp() public {
        uint256 id = newDrop(500_000 ether); // half of what the list promises
        claim(id, 3); // dave 400k
        bytes32[] memory p = proofOf(2);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(AirdropFundsShort.selector, id, 100_000 ether, 300_000 ether));
        air.airdropClaim(id, 300_000 ether, p);
        // anyone may top it up while it is open
        vm.prank(bob);
        vm.expectEmit(true, true, true, true, diamond);
        emit IAirdropEvents.AirdropToppedUp(id, bob, 500_000 ether, 1_000_000 ether);
        air.airdropTopUp(id, 500_000 ether);
        claim(id, 2);
        assertEq(bal(carol, SEND), 300_000 ether);
        assertBooks();
        vm.prank(bob);
        vm.expectRevert(AirdropZeroAmount.selector);
        air.airdropTopUp(id, 0);
        vm.warp(T0 + 30 * DAY);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(AirdropClosed.selector, id, uint64(T0 + 30 * DAY)));
        air.airdropTopUp(id, 1 ether);
        // what is left goes back to the funder, not to whoever topped up
        assertEq(air.airdropReclaim(id), 300_000 ether);
    }

    // ------------------------------------------------------------------
    // the funder takes back what is left
    // ------------------------------------------------------------------

    function test_AfterTheDeadlineTheFunderReclaimsTheRest() public {
        uint256 id = newDrop(TOTAL);
        claim(id, 0);
        claim(id, 1);
        vm.expectRevert(abi.encodeWithSelector(AirdropStillOpen.selector, id, uint64(T0 + 30 * DAY)));
        air.airdropReclaim(id);
        vm.warp(T0 + 30 * DAY);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(AirdropNotFunder.selector, id, alice));
        air.airdropReclaim(id);
        uint256 before = bal(address(this), SEND);
        vm.expectEmit(true, true, true, true, diamond);
        emit IAirdropEvents.AirdropReclaimed(id, address(this), 700_000 ether);
        assertEq(air.airdropReclaim(id), 700_000 ether);
        assertEq(bal(address(this), SEND), before + 700_000 ether);
        AirdropView memory d = views.airdropGet(id);
        assertTrue(d.reclaimed);
        assertFalse(d.open);
        assertEq(d.left, 0);
        assertEq(d.reclaimedAmount, 700_000 ether);
        vm.expectRevert(abi.encodeWithSelector(AirdropNothingToReclaim.selector, id));
        air.airdropReclaim(id);
        assertEq(bal(esc(), SEND), 0);
        assertBooks();
    }

    function test_AFullyClaimedDropHasNothingToReclaim() public {
        uint256 id = newDrop(TOTAL);
        for (uint256 i = 0; i < 4; ++i) claim(id, i);
        vm.warp(T0 + 30 * DAY);
        vm.expectRevert(abi.encodeWithSelector(AirdropNothingToReclaim.selector, id));
        air.airdropReclaim(id);
    }

    function test_DropsAreSeparate() public {
        uint256 a = newDrop(TOTAL);
        uint256 b = newDrop(TOTAL); // the same list again: each pays once per drop
        claim(a, 3);
        claim(b, 3);
        assertEq(bal(dave, SEND), 800_000 ether);
        vm.warp(T0 + 30 * DAY);
        assertEq(air.airdropReclaim(a), 600_000 ether);
        assertEq(air.airdropReclaim(b), 600_000 ether);
        assertEq(bal(esc(), SEND), 0);
        assertBooks();
    }

    // ------------------------------------------------------------------
    // create refusals
    // ------------------------------------------------------------------

    function test_CreateRefusals() public {
        vm.expectRevert(AirdropZeroRoot.selector);
        air.airdropCreate(bytes32(0), TOTAL, uint64(T0 + 30 * DAY));
        vm.expectRevert(abi.encodeWithSelector(AirdropTotalTooSmall.selector, 100_000 ether - 1, 100_000 ether));
        air.airdropCreate(root, 100_000 ether - 1, uint64(T0 + 30 * DAY));
        vm.expectRevert(
            abi.encodeWithSelector(
                AirdropInvalidDeadline.selector, uint64(T0 + DAY - 1), uint64(T0 + DAY), uint64(T0 + 180 days)
            )
        );
        air.airdropCreate(root, TOTAL, uint64(T0 + DAY - 1));
        vm.expectRevert(
            abi.encodeWithSelector(
                AirdropInvalidDeadline.selector, uint64(T0 + 180 days + 1), uint64(T0 + DAY), uint64(T0 + 180 days)
            )
        );
        air.airdropCreate(root, TOTAL, uint64(T0 + 180 days + 1));
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientBalance.selector, carol, SEND, 0, TOTAL));
        air.airdropCreate(root, TOTAL, uint64(T0 + 30 * DAY));
        // the boundaries themselves are fine
        air.airdropCreate(root, 100_000 ether, uint64(T0 + DAY));
        air.airdropCreate(root, TOTAL, uint64(T0 + 180 days));
        assertEq(views.airdropCount(), 2);
    }

    // ------------------------------------------------------------------
    // owner and pause
    // ------------------------------------------------------------------

    function test_OwnerSettersAreOwnerOnlyAndBounded() public {
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        air.airdropSetMaxClaimWindow(10 days);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        air.airdropSweepStranded(alice);
        vm.stopPrank();
        vm.expectRevert(abi.encodeWithSelector(AirdropWindowOutOfRange.selector, uint64(DAY - 1), uint64(DAY), uint64(3 * 365 days)));
        air.airdropSetMaxClaimWindow(uint64(DAY - 1));
        vm.expectRevert(
            abi.encodeWithSelector(AirdropWindowOutOfRange.selector, uint64(3 * 365 days + 1), uint64(DAY), uint64(3 * 365 days))
        );
        air.airdropSetMaxClaimWindow(uint64(3 * 365 days + 1));
        vm.expectRevert(AirdropZeroAddress.selector);
        air.airdropSweepStranded(address(0));
        uint256 id = newDrop(TOTAL); // 30 days
        air.airdropSetMaxClaimWindow(uint64(10 * DAY));
        assertEq(views.airdropConfig().maxClaimWindow, 10 * DAY);
        vm.expectRevert(
            abi.encodeWithSelector(AirdropInvalidDeadline.selector, uint64(T0 + 30 * DAY), uint64(T0 + DAY), uint64(T0 + 10 * DAY))
        );
        newDrop(TOTAL);
        assertEq(views.airdropGet(id).deadline, T0 + 30 * DAY, "existing drops keep their deadline");
    }

    function test_PauseStopsNewDropsAndTopUpsButNeverClaims() public {
        uint256 id = newDrop(TOTAL);
        admin.adminSetPaused(MODULE, true);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        newDrop(TOTAL);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        air.airdropTopUp(id, 1 ether);
        claim(id, 0);
        vm.warp(T0 + 30 * DAY);
        assertEq(air.airdropReclaim(id), 900_000 ether);
    }

    function test_StraySendCanBeSweptAndNothingElse() public {
        newDrop(TOTAL);
        vm.expectRevert(AirdropNothingToSweep.selector);
        air.airdropSweepStranded(dave);
        vm.prank(bob);
        ledger.transfer(esc(), SEND, 9 ether);
        assertEq(air.airdropSweepStranded(dave), 9 ether);
        assertEq(bal(dave, SEND), 9 ether);
        assertBooks();
    }

    function test_ViewsOfUnknownThings() public {
        vm.expectRevert(abi.encodeWithSelector(AirdropNoSuchDrop.selector, 0));
        views.airdropGet(0);
        vm.expectRevert(abi.encodeWithSelector(AirdropNoSuchDrop.selector, 1));
        views.airdropHasClaimed(1, alice);
        bytes32[] memory p = proofOf(0);
        vm.expectRevert(abi.encodeWithSelector(AirdropNoSuchDrop.selector, 1));
        views.airdropVerify(1, alice, 1, p);
        vm.expectRevert(abi.encodeWithSelector(AirdropNoSuchDrop.selector, 1));
        air.airdropReclaim(1);
        vm.expectRevert(abi.encodeWithSelector(AirdropNoSuchDrop.selector, 1));
        air.airdropTopUp(1, 1);
        (uint256[] memory page, uint256 total) = views.airdropsByFunder(alice, 0, 5);
        assertEq(page.length, 0);
        assertEq(total, 0);
        for (uint256 i = 0; i < 3; ++i) newDrop(TOTAL);
        (page, total) = views.airdropsByFunder(address(this), 1, 5);
        assertEq(total, 3);
        assertEq(page.length, 2);
        assertEq(page[0], 2);
        assertEq(page[1], 3);
    }

    // ------------------------------------------------------------------
    // value conservation
    // ------------------------------------------------------------------

    /// @dev Any subset of the list claims; the funder gets exactly the rest back.
    function testFuzz_ClaimsPlusReclaimEqualTheTotal(uint8 mask, uint96 extra) public {
        uint256 total = TOTAL + bound(uint256(extra), 0, 5_000_000 ether);
        uint256 id = newDrop(total);
        uint256 paid;
        for (uint256 i = 0; i < 4; ++i) {
            if (mask & (1 << i) == 0) continue;
            claim(id, i);
            paid += amt[i];
            assertBooks();
        }
        vm.warp(T0 + 30 * DAY);
        if (total == paid) return;
        assertEq(air.airdropReclaim(id), total - paid);
        assertEq(bal(esc(), SEND), 0);
        assertEq(views.airdropHeld(), 0);
    }
}
