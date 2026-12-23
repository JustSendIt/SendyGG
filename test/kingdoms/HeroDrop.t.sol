// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {KaFixture} from "./KaFixture.sol";
import {NotContractOwner} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {LedgerInsufficientBalance} from "../../contracts/ledger/LibLedger.sol";
import {LibKdHero} from "../../contracts/kingdoms/libraries/LibKdHero.sol";
import {HeroBadClass, HeroNameTaken} from "../../contracts/kingdoms/libraries/LibKdHeroMint.sol";
import {LibKdHeroDrop, IKdHeroDropEvents} from "../../contracts/kingdoms/libraries/LibKdHeroDrop.sol";
import {
    HeroDropNoSuchDrop,
    HeroDropClosed,
    HeroDropAlreadyClaimed,
    HeroDropNotAllowlisted,
    HeroDropNotPaladinDrop
} from "../../contracts/kingdoms/HeroDropFacet.sol";

contract HeroDropTest is KaFixture {
    bytes32 internal constant MODULE = "kingdoms.heroDrop";

    address internal dave = makeAddr("dave");
    address internal eve = makeAddr("eve");

    bytes32 internal root;
    bytes32[4] internal leaves;

    function setUp() public {
        setUpKa();
        cutHeroDrop();
        leaves = [_leaf(alice), _leaf(bob), _leaf(carol), _leaf(dave)];
        root = _hash(_hash(leaves[0], leaves[1]), _hash(leaves[2], leaves[3]));
    }

    // ------------------------------------------------------------------
    // Merkle helpers (OpenZeppelin's sorted-pair tree)
    // ------------------------------------------------------------------

    function _leaf(address a) internal pure returns (bytes32) {
        return keccak256(abi.encodePacked(a));
    }

    function _hash(bytes32 a, bytes32 b) internal pure returns (bytes32) {
        return a < b ? keccak256(abi.encodePacked(a, b)) : keccak256(abi.encodePacked(b, a));
    }

    /// @dev Proof for leaf `i` of the 4-leaf tree.
    function _proof(uint256 i) internal view returns (bytes32[] memory p) {
        p = new bytes32[](2);
        p[0] = leaves[i ^ 1];
        p[1] = i < 2 ? _hash(leaves[2], leaves[3]) : _hash(leaves[0], leaves[1]);
    }

    function _create(string memory name, uint256 price) internal returns (uint256) {
        return heroDrop.heroDropCreate(root, name, price);
    }

    function _claim(address who, uint256 dropId, uint256 i, string memory name, uint256 heroClass, uint256 value)
        internal
        returns (uint256)
    {
        vm.deal(who, who.balance + value);
        vm.prank(who);
        return heroDrop.heroDropClaim{value: value}(dropId, _proof(i), name, true, heroClass);
    }

    // ------------------------------------------------------------------
    // tests
    // ------------------------------------------------------------------

    function test_CreateIsOwnerOnly() public {
        vm.expectEmit(diamond);
        emit IKdHeroDropEvents.HeroDropCreated(1, root, "Genesis", 0.01 ether);
        assertEq(_create("Genesis", 0.01 ether), 1);
        assertEq(heroDrop.heroDropCount(), 1);
        LibKdHeroDrop.Drop memory d = heroDrop.heroDropGet(1);
        assertEq(d.id, 1);
        assertEq(d.price, 0.01 ether);
        assertEq(d.merkleRoot, root);
        assertEq(d.name, "Genesis");
        assertEq(d.claims, 0);

        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        heroDrop.heroDropCreate(root, "Mine", 0);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        heroDrop.heroDropSetRoot(1, bytes32(0));
    }

    function test_ClaimMintsSourceStatsAndPaysTreasury() public {
        uint256 dropId = _create("Genesis", 0.01 ether);
        vm.expectEmit(diamond);
        emit IKdHeroDropEvents.HeroDropClaimed(dropId, bob, 1);
        uint256 id = _claim(bob, dropId, 1, "Bobby", 1, 0.015 ether);
        assertEq(id, 1);
        assertEq(heroView.heroOwnerOf(id), bob);
        assertEq(bal(treasury, ETH), 0.01 ether);
        assertEq(bal(bob, ETH), 0.005 ether); // overpayment stays bob's
        assertTrue(heroDrop.heroDropClaimed(dropId, bob));
        assertFalse(heroDrop.heroDropClaimed(dropId, alice));
        assertEq(heroDrop.heroDropGet(dropId).claims, 1);
        LibKdHero.Hero memory h = heroOf(id);
        assertEq(h.heroClass, 1);
        assertEq(h.strength, 11);
        assertEq(h.health, 11);
        assertEq(h.agility, 12);
        assertEq(h.defense, 10);
        assertEq(h.level, 1);
    }

    function test_ClaimOncePerAccountPerDrop() public {
        uint256 d1 = _create("Genesis", 0);
        uint256 d2 = _create("Second", 0);
        _claim(alice, d1, 0, "Arthur", 0, 0);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(HeroDropAlreadyClaimed.selector, d1, alice));
        heroDrop.heroDropClaim(d1, _proof(0), "Arthur2", true, 0);
        _claim(alice, d2, 0, "Arthur2", 0, 0); // another drop is another claim
        assertEq(heroView.heroIdsOf(alice).length, 2);
    }

    function test_ClaimNeedsTheCallersOwnProof() public {
        uint256 dropId = _create("Genesis", 0);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(HeroDropNotAllowlisted.selector, dropId, bob));
        heroDrop.heroDropClaim(dropId, _proof(0), "Bobby", true, 0); // alice's proof
        vm.prank(eve);
        vm.expectRevert(abi.encodeWithSelector(HeroDropNotAllowlisted.selector, dropId, eve));
        heroDrop.heroDropClaim(dropId, _proof(0), "Evil", true, 0);
        vm.prank(eve);
        vm.expectRevert(abi.encodeWithSelector(HeroDropNotAllowlisted.selector, dropId, eve));
        heroDrop.heroDropClaim(dropId, new bytes32[](0), "Evil", true, 0);
        assertTrue(heroDrop.heroDropVerify(dropId, carol, _proof(2)));
        assertFalse(heroDrop.heroDropVerify(dropId, eve, _proof(2)));
        assertEq(heroDrop.heroDropLeaf(carol), _leaf(carol));
    }

    /// @dev Regression for the Bridge `reMintPlayer`-style open mint: no drop
    ///      id, root or empty proof mints a hero without the allowlist, and a
    ///      claim never takes caller-chosen stats.
    function test_NoOpenMintPaths() public {
        vm.prank(eve);
        vm.expectRevert(abi.encodeWithSelector(HeroDropNoSuchDrop.selector, 1));
        heroDrop.heroDropClaim(1, new bytes32[](0), "Evil", true, 0);
        vm.prank(eve);
        vm.expectRevert(abi.encodeWithSelector(HeroDropNoSuchDrop.selector, 0));
        heroDrop.heroDropClaim(0, new bytes32[](0), "Evil", true, 0);
        uint256 closed = heroDrop.heroDropCreate(bytes32(0), "Closed", 0);
        vm.prank(eve);
        vm.expectRevert(abi.encodeWithSelector(HeroDropClosed.selector, closed));
        heroDrop.heroDropClaim(closed, new bytes32[](0), "Evil", true, 0);
        assertFalse(heroDrop.heroDropVerify(closed, eve, new bytes32[](0)));
        vm.prank(eve);
        vm.expectRevert(abi.encodeWithSelector(HeroBadClass.selector, 3));
        heroDrop.heroDropClaim(closed, new bytes32[](0), "Evil", true, 3);
        assertEq(heroView.heroCount(), 0);
    }

    function test_SetRootOpensAndClosesADrop() public {
        uint256 dropId = heroDrop.heroDropCreate(bytes32(0), "Later", 0);
        // a one-leaf tree: the root is the leaf and the proof is empty
        vm.expectEmit(diamond);
        emit IKdHeroDropEvents.HeroDropRootSet(dropId, _leaf(eve));
        heroDrop.heroDropSetRoot(dropId, _leaf(eve));
        vm.prank(eve);
        heroDrop.heroDropClaim(dropId, new bytes32[](0), "Eve", false, 2);
        heroDrop.heroDropSetRoot(dropId, bytes32(0));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(HeroDropClosed.selector, dropId));
        heroDrop.heroDropClaim(dropId, new bytes32[](0), "Arthur", true, 0);
        vm.expectRevert(abi.encodeWithSelector(HeroDropNoSuchDrop.selector, 2));
        heroDrop.heroDropSetRoot(2, root);
        vm.expectRevert(abi.encodeWithSelector(HeroDropNoSuchDrop.selector, 2));
        heroDrop.heroDropGet(2);
    }

    function test_ClaimNeedsThePrice() public {
        uint256 dropId = _create("Genesis", 0.01 ether);
        vm.deal(alice, 0.01 ether - 1);
        bytes32[] memory p = _proof(0);
        vm.prank(alice);
        vm.expectRevert(
            abi.encodeWithSelector(LedgerInsufficientBalance.selector, alice, ETH, 0.01 ether - 1, 0.01 ether)
        );
        heroDrop.heroDropClaim{value: 0.01 ether - 1}(dropId, p, "Arthur", true, 0);
    }

    function test_PaladinOnlyFromAScrollDrop() public {
        uint256 genesis = _create("Genesis", 0);
        uint256 scroll = _create("Scroll", 0.02 ether);
        bytes32[] memory p = _proof(2);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(HeroDropNotPaladinDrop.selector, genesis));
        heroDrop.heroDropClaimPaladin(genesis, p, "Galahad", true);

        vm.deal(carol, 0.02 ether);
        vm.prank(carol);
        uint256 id = heroDrop.heroDropClaimPaladin{value: 0.02 ether}(scroll, p, "Galahad", false);
        LibKdHero.Hero memory h = heroOf(id);
        assertEq(h.heroClass, 3);
        assertEq(h.strength, 13);
        assertEq(h.health, 13);
        assertEq(h.currentHealth, 13);
        assertEq(h.magic, 13);
        assertEq(h.mana, 13);
        assertEq(h.maxMana, 13);
        assertEq(h.agility, 13);
        assertEq(h.defense, 13);
        assertEq(h.luck, 1);
        assertEq(h.uri, "https://ipfs.io/ipfs/QmRidJfgfR6V9LBvYA6RKojDPykq5G2zLnNAxArLMUMnCd");
        assertEq(bal(treasury, ETH), 0.02 ether);

        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(HeroDropAlreadyClaimed.selector, scroll, carol));
        heroDrop.heroDropClaim(scroll, p, "Galahad2", true, 0);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(HeroDropNoSuchDrop.selector, 9));
        heroDrop.heroDropClaimPaladin(9, p, "Galahad2", true);
    }

    function test_ClaimSharesTheHeroNameRules() public {
        uint256 dropId = _create("Genesis", 0);
        mintHero(bob, "Taken", 0);
        bytes32[] memory p = _proof(0);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(HeroNameTaken.selector, "Taken"));
        heroDrop.heroDropClaim(dropId, p, "Taken", true, 0);
        assertFalse(heroDrop.heroDropClaimed(dropId, alice)); // the revert rolled the claim back
    }

    /// @dev As in Omni, drop mints are outside the paid mint's 8,000 cap.
    function test_DropsIgnoreThePaidMintCap() public {
        vm.store(diamond, LibKdHero.STORAGE_POSITION, bytes32(uint256(8000)));
        uint256 dropId = _create("Genesis", 0);
        assertEq(_claim(alice, dropId, 0, "Arthur", 0, 0), 8001);
    }

    function test_ClaimsPausedCreateOpen() public {
        uint256 dropId = _create("Genesis", 0);
        admin.adminSetPaused(MODULE, true);
        bytes32[] memory p = _proof(0);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        heroDrop.heroDropClaim(dropId, p, "Arthur", true, 0);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        heroDrop.heroDropClaimPaladin(dropId, p, "Arthur", true);
        _create("Another", 0);
        admin.adminSetPaused(MODULE, false);
        _claim(alice, dropId, 0, "Arthur", 0, 0);
    }

    function testFuzz_OnlyListedAccountsClaim(address who, uint8 i) public {
        vm.assume(who != alice && who != bob && who != carol && who != dave && who != address(0));
        uint256 dropId = _create("Genesis", 0);
        bytes32[] memory p = _proof(uint256(i) % 4);
        vm.prank(who);
        vm.expectRevert(abi.encodeWithSelector(HeroDropNotAllowlisted.selector, dropId, who));
        heroDrop.heroDropClaim(dropId, p, "Nobody", true, 0);
    }
}
