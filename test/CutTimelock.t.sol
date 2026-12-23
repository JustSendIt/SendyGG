// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {SendFixture} from "./base/SendFixture.sol";
import {IDiamond} from "../contracts/interfaces/IDiamond.sol";
import {IDiamondCut} from "../contracts/interfaces/IDiamondCut.sol";
import {NotContractOwner} from "../contracts/libraries/LibDiamond.sol";
import {DiamondCutFacet} from "../contracts/facets/DiamondCutFacet.sol";
import "../contracts/libraries/LibCutTimelock.sol";

/// @dev A facet a test cuts in: one function per instance name.
contract TimelockProbeFacet {
    function timelockProbeOne() external pure returns (uint256) {
        return 1;
    }

    function timelockProbeTwo() external pure returns (uint256) {
        return 2;
    }
}

/// @dev The cut timelock (the audit of 2026-12-08, LOW: one key could change all code through `diamondCut` in one
///      transaction). Per chain: the practice chain never waits; any other chain runs cuts at once until its
///      owner arms a delay, and from then on only a cut proposed in public that has waited it out.
contract CutTimelockTest is SendFixture {
    event DiamondCutProposed(bytes32 indexed id, IDiamond.FacetCut[] diamondCut, address init, bytes initCalldata, uint64 readyAt);
    event DiamondCutCancelled(bytes32 indexed id);
    event DiamondCutDelaySet(uint64 delay, uint64 effectiveAt);

    uint256 internal constant TESTNET = 46630;
    uint64 internal constant DELAY = 2 days;

    DiamondCutFacet internal tl;
    TimelockProbeFacet internal probe;
    address internal thief = makeAddr("thief");

    function setUp() public {
        setUpSend();
        // the fixture's core serves `diamondCut` alone: the timelock's other functions join it, as lib/world.json's
        // core (every function of DiamondCutFacet) has them
        bytes4[] memory s = new bytes4[](6);
        s[0] = DiamondCutFacet.diamondProposeCut.selector;
        s[1] = DiamondCutFacet.diamondCancelCut.selector;
        s[2] = DiamondCutFacet.diamondSetCutDelay.selector;
        s[3] = DiamondCutFacet.diamondCutDelay.selector;
        s[4] = DiamondCutFacet.diamondCutReadyAt.selector;
        s[5] = DiamondCutFacet.diamondCutId.selector;
        cutIn(loupe.facetAddress(IDiamondCut.diamondCut.selector), s, address(0), "");
        tl = DiamondCutFacet(diamond);
        probe = new TimelockProbeFacet();
    }

    function _cut(bytes4 selector) internal view returns (IDiamond.FacetCut[] memory cuts) {
        cuts = new IDiamond.FacetCut[](1);
        cuts[0] = IDiamond.FacetCut(address(probe), ADD, _one(selector));
    }

    function _served(bytes4 selector) internal view returns (bool) {
        return loupe.facetAddress(selector) == address(probe);
    }

    function _delay() internal view returns (uint64 d) {
        (d,,) = tl.diamondCutDelay();
    }

    // ------------------------------------------------------------------
    // the practice chain
    // ------------------------------------------------------------------

    function test_ThePracticeChainNeverWaits() public {
        assertEq(block.chainid, 31337);
        assertEq(_delay(), 0);
        // the server's upgrade at each deploy: one call, at once
        tl.diamondCut(_cut(TimelockProbeFacet.timelockProbeOne.selector), address(0), "");
        assertTrue(_served(TimelockProbeFacet.timelockProbeOne.selector));
        // and nobody can make it wait
        vm.expectRevert(CutDelayNotOnPracticeChain.selector);
        tl.diamondSetCutDelay(DELAY);
        tl.diamondSetCutDelay(0);
        // a delay set on another chain's state means nothing here
        vm.chainId(TESTNET);
        tl.diamondSetCutDelay(DELAY);
        vm.chainId(31337);
        assertEq(_delay(), 0);
        tl.diamondCut(_cut(TimelockProbeFacet.timelockProbeTwo.selector), address(0), "");
        assertTrue(_served(TimelockProbeFacet.timelockProbeTwo.selector));
    }

    // ------------------------------------------------------------------
    // a chain with value
    // ------------------------------------------------------------------

    function test_AChainRunsCutsAtOnceUntilItsOwnerArmsTheDelay() public {
        vm.chainId(TESTNET);
        assertEq(_delay(), 0);
        tl.diamondCut(_cut(TimelockProbeFacet.timelockProbeOne.selector), address(0), ""); // the deploy script's cuts
        assertTrue(_served(TimelockProbeFacet.timelockProbeOne.selector));
        // nothing is proposed while there is no delay: such a proposal would be ready at once and outlive the arming
        vm.expectRevert(CutDelayNotSet.selector);
        tl.diamondProposeCut(_cut(TimelockProbeFacet.timelockProbeTwo.selector), address(0), "");
        vm.prank(thief);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, thief, owner));
        tl.diamondSetCutDelay(DELAY);
        vm.expectRevert(abi.encodeWithSelector(CutDelayTooLong.selector, uint64(30 days + 1), uint64(30 days)));
        tl.diamondSetCutDelay(30 days + 1);
        vm.expectEmit(true, true, true, true, diamond);
        emit DiamondCutDelaySet(DELAY, uint64(block.timestamp));
        tl.diamondSetCutDelay(DELAY);
        assertEq(_delay(), DELAY);
    }

    /// @dev The finding's attack: whoever holds the owner key swaps code in one transaction. With the delay armed
    ///      the cut is refused until it has been proposed in public and waited; the owner can call it off.
    function test_AnArmedChainRunsOnlyACutProposedInPublicThatWaited() public {
        vm.chainId(TESTNET);
        tl.diamondSetCutDelay(DELAY);
        IDiamond.FacetCut[] memory cuts = _cut(TimelockProbeFacet.timelockProbeOne.selector);
        bytes32 id = tl.diamondCutId(cuts, address(0), "");
        assertEq(id, keccak256(abi.encode(cuts, address(0), bytes(""))));

        // the attack: a direct cut
        vm.expectRevert(abi.encodeWithSelector(CutNotProposed.selector, id));
        tl.diamondCut(cuts, address(0), "");
        assertFalse(_served(TimelockProbeFacet.timelockProbeOne.selector));

        // only the owner proposes; the proposal is public and whole
        vm.prank(thief);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, thief, owner));
        tl.diamondProposeCut(cuts, address(0), "");
        uint64 readyAt = uint64(block.timestamp) + DELAY;
        vm.expectEmit(true, true, true, true, diamond);
        emit DiamondCutProposed(id, cuts, address(0), "", readyAt);
        (bytes32 got, uint64 at) = tl.diamondProposeCut(cuts, address(0), "");
        assertEq(got, id);
        assertEq(at, readyAt);
        (uint64 r, uint64 x) = tl.diamondCutReadyAt(id);
        assertEq(r, readyAt);
        assertEq(x, readyAt + 14 days);
        vm.expectRevert(abi.encodeWithSelector(CutAlreadyProposed.selector, id, readyAt));
        tl.diamondProposeCut(cuts, address(0), "");

        // nothing changed, and nothing does before the delay is over
        assertFalse(_served(TimelockProbeFacet.timelockProbeOne.selector));
        vm.warp(readyAt - 1);
        vm.expectRevert(abi.encodeWithSelector(CutNotReady.selector, id, readyAt));
        tl.diamondCut(cuts, address(0), "");
        // a cut that differs in anything is another cut
        vm.warp(readyAt);
        IDiamond.FacetCut[] memory other = _cut(TimelockProbeFacet.timelockProbeTwo.selector);
        vm.expectRevert(abi.encodeWithSelector(CutNotProposed.selector, tl.diamondCutId(other, address(0), "")));
        tl.diamondCut(other, address(0), "");
        vm.prank(thief);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, thief, owner));
        tl.diamondCut(cuts, address(0), "");

        // the normal path: the owner runs it once it has waited
        tl.diamondCut(cuts, address(0), "");
        assertTrue(_served(TimelockProbeFacet.timelockProbeOne.selector));
        assertEq(TimelockProbeFacet(diamond).timelockProbeOne(), 1);
        (r,) = tl.diamondCutReadyAt(id);
        assertEq(r, 0, "a proposal is spent when it runs");
    }

    function test_AProposedCutIsCalledOffOrLapses() public {
        vm.chainId(TESTNET);
        tl.diamondSetCutDelay(DELAY);
        IDiamond.FacetCut[] memory cuts = _cut(TimelockProbeFacet.timelockProbeOne.selector);
        (bytes32 id, uint64 readyAt) = tl.diamondProposeCut(cuts, address(0), "");
        // called off
        vm.prank(thief);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, thief, owner));
        tl.diamondCancelCut(id);
        vm.expectEmit(true, true, true, true, diamond);
        emit DiamondCutCancelled(id);
        tl.diamondCancelCut(id);
        vm.expectRevert(abi.encodeWithSelector(CutNotProposed.selector, id));
        tl.diamondCancelCut(id);
        vm.warp(readyAt);
        vm.expectRevert(abi.encodeWithSelector(CutNotProposed.selector, id));
        tl.diamondCut(cuts, address(0), "");
        // proposed again, and left too long: it lapses, and may be proposed anew
        (, readyAt) = tl.diamondProposeCut(cuts, address(0), "");
        vm.warp(uint256(readyAt) + 14 days + 1);
        vm.expectRevert(abi.encodeWithSelector(CutExpired.selector, id, readyAt + 14 days));
        tl.diamondCut(cuts, address(0), "");
        (, readyAt) = tl.diamondProposeCut(cuts, address(0), "");
        vm.warp(readyAt);
        tl.diamondCut(cuts, address(0), "");
        assertTrue(_served(TimelockProbeFacet.timelockProbeOne.selector));
    }

    /// @dev A stolen key must not switch the wait off and cut in the same breath: a shorter delay only takes over
    ///      once the delay it replaces has passed; a longer one is in force at once.
    function test_ShorteningTheDelayWaitsOutTheDelayItReplaces() public {
        vm.chainId(TESTNET);
        tl.diamondSetCutDelay(DELAY);
        uint64 t0 = uint64(block.timestamp);
        vm.expectEmit(true, true, true, true, diamond);
        emit DiamondCutDelaySet(0, t0 + DELAY);
        tl.diamondSetCutDelay(0);
        (uint64 d, uint64 pending, uint64 pendingAt) = tl.diamondCutDelay();
        assertEq(d, DELAY);
        assertEq(pending, 0);
        assertEq(pendingAt, t0 + DELAY);
        IDiamond.FacetCut[] memory cuts = _cut(TimelockProbeFacet.timelockProbeOne.selector);
        vm.expectRevert(abi.encodeWithSelector(CutNotProposed.selector, tl.diamondCutId(cuts, address(0), "")));
        tl.diamondCut(cuts, address(0), "");
        vm.warp(t0 + DELAY - 1);
        vm.expectRevert(abi.encodeWithSelector(CutNotProposed.selector, tl.diamondCutId(cuts, address(0), "")));
        tl.diamondCut(cuts, address(0), "");
        // asking for the delay again (or longer) drops the pending cut-off at once
        tl.diamondSetCutDelay(DELAY);
        (d, pending, pendingAt) = tl.diamondCutDelay();
        assertEq(d, DELAY);
        assertEq(pendingAt, 0);
        tl.diamondSetCutDelay(7 days);
        assertEq(_delay(), 7 days);
        // a shorter one: after the seven days it replaces
        uint64 t1 = uint64(block.timestamp);
        tl.diamondSetCutDelay(1 days);
        vm.warp(t1 + 7 days - 1);
        assertEq(_delay(), 7 days);
        vm.warp(t1 + 7 days);
        assertEq(_delay(), 1 days);
        (bytes32 id, uint64 readyAt) = tl.diamondProposeCut(cuts, address(0), "");
        assertEq(readyAt, uint64(block.timestamp) + 1 days);
        vm.warp(readyAt);
        tl.diamondCut(cuts, address(0), "");
        assertTrue(_served(TimelockProbeFacet.timelockProbeOne.selector));
        (uint64 r,) = tl.diamondCutReadyAt(id);
        assertEq(r, 0);
    }
}
