// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {KbFixture} from "./KbFixture.sol";
import {NotContractOwner} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {KdNoSuchTreasure} from "../../contracts/kingdoms/libraries/LibKdTreasure.sol";
import {
    LibKdTreasureDrop,
    IKdTreasureDropEvents,
    TreasureDropNoSuchDrop,
    TreasureDropClosed,
    TreasureDropAlreadyClaimed,
    TreasureDropNotEligible,
    TreasureDropZeroAmount,
    TreasureDropNotAList
} from "../../contracts/kingdoms/libraries/LibKdTreasureDrop.sol";

contract KbTreasureDropTest is KbFixture {
    bytes32 internal constant MODULE = "kingdoms.treasureDrop";

    address internal dave = makeAddr("dave");
    bytes32 internal root;
    bytes32[] internal none;

    function setUp() public {
        setUpKb();
        cutTreasure();
        cutTreasureDrop();
        root = _root(alice, bob, carol, dave);
    }

    // ------------------------------------------------------------------
    // a four-leaf tree as OpenZeppelin's `MerkleProof` verifies it (and as
    // Omni-Kingdoms built its roots): leaf = keccak256(abi.encodePacked(account)),
    // pairs hashed in sorted order
    // ------------------------------------------------------------------

    function _leaf(address a) internal pure returns (bytes32) {
        return keccak256(abi.encodePacked(a));
    }

    function _pair(bytes32 a, bytes32 b) internal pure returns (bytes32) {
        return a < b ? keccak256(abi.encodePacked(a, b)) : keccak256(abi.encodePacked(b, a));
    }

    function _root(address a, address b, address c, address d) internal pure returns (bytes32) {
        return _pair(_pair(_leaf(a), _leaf(b)), _pair(_leaf(c), _leaf(d)));
    }

    /// @dev Proof for leaf `i` of [alice, bob, carol, dave].
    function _proof(uint256 i) internal view returns (bytes32[] memory p) {
        address[4] memory xs = [alice, bob, carol, dave];
        p = new bytes32[](2);
        p[0] = _leaf(xs[i ^ 1]);
        p[1] = i < 2 ? _pair(_leaf(carol), _leaf(dave)) : _pair(_leaf(alice), _leaf(bob));
    }

    function _accounts(address a, address b) internal pure returns (address[] memory xs) {
        xs = new address[](2);
        xs[0] = a;
        xs[1] = b;
    }

    // ------------------------------------------------------------------
    // merkle drops
    // ------------------------------------------------------------------

    function test_MerkleDropPaysEachLeafOnce() public {
        vm.expectEmit(diamond);
        emit IKdTreasureDropEvents.TreasureDropCreated(1, LibKdTreasureDrop.MODE_MERKLE, KYBER, 2, "Launch");
        uint256 id = drops.treasureDropCreateMerkle(KYBER, 2, root, "Launch");
        assertEq(id, 1);

        for (uint256 i = 0; i < 4; i++) {
            address who = [alice, bob, carol, dave][i];
            assertTrue(drops.treasureDropCanClaim(id, who, _proof(i)));
            vm.expectEmit(diamond);
            emit IKdTreasureDropEvents.TreasureDropClaimed(id, who, KYBER, 2);
            vm.prank(who);
            drops.treasureDropClaim(id, _proof(i));
            assertEq(bal(who, treasureId(KYBER)), 2);
            assertTrue(drops.treasureDropHasClaimed(id, who));
        }
        assertEq(drops.treasureDropGet(id).claims, 4);

        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(TreasureDropAlreadyClaimed.selector, id, alice));
        drops.treasureDropClaim(id, _proof(0));
        assertFalse(drops.treasureDropCanClaim(id, alice, _proof(0)));
    }

    function test_MerkleDropRejectsWrongProofs() public {
        uint256 id = drops.treasureDropCreateMerkle(KYBER, 1, root, "Launch");
        address eve = makeAddr("eve");
        vm.prank(eve);
        vm.expectRevert(abi.encodeWithSelector(TreasureDropNotEligible.selector, id, eve));
        drops.treasureDropClaim(id, _proof(0));
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(TreasureDropNotEligible.selector, id, bob));
        drops.treasureDropClaim(id, _proof(0)); // alice's proof
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(TreasureDropNotEligible.selector, id, alice));
        drops.treasureDropClaim(id, none);
    }

    function test_SingleLeafTreeNeedsNoProof() public {
        uint256 id = drops.treasureDropCreateMerkle(ORB, 1, _leaf(alice), "Solo");
        assertEq(drops.treasureDropLeaf(alice), _leaf(alice));
        vm.prank(alice);
        drops.treasureDropClaim(id, none);
        assertEq(bal(alice, treasureId(ORB)), 1);
    }

    /// @dev Regression: the source's claim functions were hard-wired to two
    ///      treasures and ignored which one the drop was for, so any drop's
    ///      proof could claim the rank-2 Gravity Orb
    ///      (TreasureDropFacet.sol:143-171). A drop now pays only its own.
    function test_RegressionADropPaysOnlyItsOwnTreasure() public {
        uint256 kyberDrop = drops.treasureDropCreateMerkle(KYBER, 1, root, "Shards");
        vm.prank(alice);
        drops.treasureDropClaim(kyberDrop, _proof(0));
        assertEq(bal(alice, treasureId(KYBER)), 1);
        assertEq(bal(alice, treasureId(ORB)), 0);
        assertEq(ledger.totalSupply(treasureId(ORB)), 0);
    }

    // ------------------------------------------------------------------
    // list drops
    // ------------------------------------------------------------------

    function test_ListDropPaysListedAccountsOnce() public {
        uint256 id = drops.treasureDropCreateList(ORB, 3, "Founders", _accounts(alice, bob));
        LibKdTreasureDrop.Drop memory d = drops.treasureDropGet(id);
        assertEq(d.mode, LibKdTreasureDrop.MODE_LIST);
        assertEq(d.listed, 2);
        assertTrue(drops.treasureDropIsListed(id, bob));

        vm.prank(alice);
        drops.treasureDropClaim(id, none);
        assertEq(bal(alice, treasureId(ORB)), 3);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(TreasureDropNotEligible.selector, id, carol));
        drops.treasureDropClaim(id, none);

        vm.expectEmit(diamond);
        emit IKdTreasureDropEvents.TreasureDropListed(id, carol);
        drops.treasureDropAddToList(id, _accounts(carol, alice)); // alice again is a no-op
        assertEq(drops.treasureDropGet(id).listed, 3);
        vm.prank(carol);
        drops.treasureDropClaim(id, none);
        assertEq(bal(carol, treasureId(ORB)), 3);
    }

    function test_StatusViews() public {
        uint256 a = drops.treasureDropCreateList(ORB, 1, "A", _accounts(alice, bob));
        drops.treasureDropCreateMerkle(KYBER, 1, root, "B");
        vm.prank(alice);
        drops.treasureDropClaim(a, none);
        (bool[] memory claimed, bool[] memory listed) = drops.treasureDropStatusOf(alice);
        assertEq(claimed.length, 2);
        assertTrue(claimed[0]);
        assertFalse(claimed[1]);
        assertTrue(listed[0]);
        assertFalse(listed[1]);
        assertEq(drops.treasureDropCount(), 2);
        assertEq(drops.treasureDropAt(1).name, "B");
        assertEq(drops.treasureDropAll().length, 2);
        vm.expectRevert(abi.encodeWithSelector(TreasureDropNoSuchDrop.selector, 3));
        drops.treasureDropAt(2);
    }

    // ------------------------------------------------------------------
    // owner, closing, pause
    // ------------------------------------------------------------------

    /// @dev Regression: `createTreasureDrop` (TreasureDropFacet.sol:199-201)
    ///      was open, so anyone could publish a root of their own addresses.
    function test_RegressionDropsAreOwnerOnly() public {
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        drops.treasureDropCreateMerkle(ORB, 1, _leaf(alice), "Mine");
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        drops.treasureDropCreateList(ORB, 1, "Mine", _accounts(alice, bob));
        vm.stopPrank();

        uint256 id = drops.treasureDropCreateList(ORB, 1, "Real", _accounts(bob, carol));
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        drops.treasureDropAddToList(id, _accounts(alice, alice));
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        drops.treasureDropSetActive(id, false);
        vm.stopPrank();
    }

    function test_ClosedDropsCannotBeClaimed() public {
        uint256 id = drops.treasureDropCreateList(ORB, 1, "Founders", _accounts(alice, bob));
        vm.expectEmit(diamond);
        emit IKdTreasureDropEvents.TreasureDropActiveSet(id, false);
        drops.treasureDropSetActive(id, false);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(TreasureDropClosed.selector, id));
        drops.treasureDropClaim(id, none);
        assertFalse(drops.treasureDropCanClaim(id, alice, none));
        drops.treasureDropSetActive(id, true);
        vm.prank(alice);
        drops.treasureDropClaim(id, none);
    }

    function test_PauseHoldsClaimsUntilUnpaused() public {
        uint256 id = drops.treasureDropCreateList(ORB, 1, "Founders", _accounts(alice, bob));
        admin.adminSetPaused(MODULE, true);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        drops.treasureDropClaim(id, none);
        admin.adminSetPaused(MODULE, false);
        vm.prank(alice);
        drops.treasureDropClaim(id, none);
        assertEq(bal(alice, treasureId(ORB)), 1);
    }

    function test_CreateValidates() public {
        vm.expectRevert(abi.encodeWithSelector(KdNoSuchTreasure.selector, 9));
        drops.treasureDropCreateMerkle(9, 1, root, "X");
        vm.expectRevert(TreasureDropZeroAmount.selector);
        drops.treasureDropCreateList(ORB, 0, "X", _accounts(alice, bob));
        uint256 id = drops.treasureDropCreateMerkle(ORB, 1, root, "X");
        vm.expectRevert(abi.encodeWithSelector(TreasureDropNotAList.selector, id));
        drops.treasureDropAddToList(id, _accounts(alice, bob));
        vm.expectRevert(abi.encodeWithSelector(TreasureDropNoSuchDrop.selector, 0));
        drops.treasureDropClaim(0, none);
        vm.expectRevert(abi.encodeWithSelector(TreasureDropNoSuchDrop.selector, 5));
        drops.treasureDropSetActive(5, true);
    }

    // ------------------------------------------------------------------
    // fuzz
    // ------------------------------------------------------------------

    /// @dev Any two-leaf tree verifies both leaves, and nobody else.
    function testFuzz_TwoLeafTree(address a, address b, address other) public {
        vm.assume(a != b && other != a && other != b);
        vm.assume(a != address(0) && b != address(0) && other != address(0));
        bytes32 r = _pair(_leaf(a), _leaf(b));
        uint256 id = drops.treasureDropCreateMerkle(KYBER, 1, r, "Pair");
        bytes32[] memory pa = new bytes32[](1);
        pa[0] = _leaf(b);
        bytes32[] memory pb = new bytes32[](1);
        pb[0] = _leaf(a);
        assertTrue(drops.treasureDropCanClaim(id, a, pa));
        assertTrue(drops.treasureDropCanClaim(id, b, pb));
        assertFalse(drops.treasureDropCanClaim(id, other, pa));
        assertFalse(drops.treasureDropCanClaim(id, other, pb));
        vm.prank(a);
        drops.treasureDropClaim(id, pa);
        assertEq(bal(a, treasureId(KYBER)), 1);
    }
}
