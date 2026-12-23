// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {RhCommunityFixture, RhCommunityTestToken} from "./RhCommunityFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {LibRhAccounts} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import "../../contracts/sendrh/libraries/LibRhCommunity.sol";
import {
    LibRhTokens,
    IRhTokenEvents,
    RhNotCurator,
    RhTokenNotListed,
    RhTokenIsQuote
} from "../../contracts/sendrh/libraries/LibRhTokens.sol";
import {LibRhCalls} from "../../contracts/sendrh/libraries/LibRhCalls.sol";
import {
    LibRhSocial,
    RhPostView,
    IRhSocialEvents,
    RH_POST_ANNOUNCE as POST_ANNOUNCE
} from "../../contracts/sendrh/libraries/LibRhSocial.sol";
import {RhWallFacet} from "../../contracts/sendrh/RhWallFacet.sol";
import {RhSocialViewFacet} from "../../contracts/sendrh/RhSocialViewFacet.sol";
import {RhProposalView} from "../../contracts/sendrh/RhCommunityViewFacet.sol";

/// @dev TEST ONLY: names a moderator, and plays the other modules' quote assets (rhCalls' WETH, rhSocial's quotes).
contract RhCommunityRegressionFacet {
    function rhcRegSetModerator(address who, bool on) external {
        LibRhAccounts.s().moderator[who] = on;
    }

    function rhcRegSetWeth(address weth) external {
        LibRhCalls.s().weth = weth;
    }

    function rhcRegSetQuote(address token, bool on) external {
        LibRhSocial.s().quotes[token] = on;
    }
}

/**
 * @dev Regressions for the reviews of rhCommunity (2026-10-28): listed
 *      tokens and the owner's gate reset (security #1, fidelity #1, proof:
 *      CommFidelity F1 and F4), the strict record date (fidelity #4, F2 and
 *      F2b), rhProposalCanVote (fidelity #11, F5) and the invite posts as
 *      real wall posts (fidelity #10).
 */
contract RhCommunityRegressionTest is RhCommunityFixture {
    RhCommunityRegressionFacet internal reg;
    address internal curator = makeAddr("curator");

    function setUp() public {
        setUpCommunity();
        bytes4[] memory s = new bytes4[](3);
        s[0] = RhCommunityRegressionFacet.rhcRegSetModerator.selector;
        s[1] = RhCommunityRegressionFacet.rhcRegSetWeth.selector;
        s[2] = RhCommunityRegressionFacet.rhcRegSetQuote.selector;
        cutIn(address(new RhCommunityRegressionFacet()), s, address(0), "");
        reg = RhCommunityRegressionFacet(diamond);
    }

    // ------------------------------------------------------------------
    // listed tokens (proof: CommFidelity F1)
    // ------------------------------------------------------------------

    /// @dev F1: a founder-chosen 1-wei floor on a token anyone can deploy took a community live and handed
    ///      every dust holder the 10x. Such a token is not listed, so nobody can start its community.
    function test_AFreshTokenNobodyListedCannotFoundACommunity() public {
        RhCommunityTestToken mine = new RhCommunityTestToken(18); // deployed by anyone, costs only gas
        for (uint256 i = 100; i < 110; ++i) holder(i, mine, 1);
        vm.prank(wallet(100));
        vm.expectRevert(abi.encodeWithSelector(RhTokenNotListed.selector, address(mine)));
        comm.rhCommunityStart(address(mine), RH_GATE_TOKENS, 1);
        assertFalse(views.rhTokenIsListed(address(mine)));
        assertEq(views.rhCommunityCount(), 2, "sandbox + $SEND only");
    }

    /// @dev The owner or a moderator curates; nobody else.
    function test_OnlyTheOwnerOrAModeratorListsATokenAndNeverAQuote() public {
        RhCommunityTestToken t2 = new RhCommunityTestToken(18);
        vm.prank(curator);
        vm.expectRevert(abi.encodeWithSelector(RhNotCurator.selector, curator));
        commAdmin.rhTokenSetListed(address(t2), true);
        reg.rhcRegSetModerator(curator, true);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhTokenEvents.RhTokenListed(address(t2), true, curator);
        vm.prank(curator);
        commAdmin.rhTokenSetListed(address(t2), true);
        assertTrue(views.rhTokenIsListed(address(t2)));
        // a quote asset is never a listed token: rhCalls' WETH, or a quote rhSocial prices in
        RhCommunityTestToken weth = new RhCommunityTestToken(18);
        RhCommunityTestToken usdg = new RhCommunityTestToken(6);
        reg.rhcRegSetWeth(address(weth));
        reg.rhcRegSetQuote(address(usdg), true);
        vm.expectRevert(abi.encodeWithSelector(RhTokenIsQuote.selector, address(weth)));
        commAdmin.rhTokenSetListed(address(weth), true);
        vm.expectRevert(abi.encodeWithSelector(RhTokenIsQuote.selector, address(usdg)));
        commAdmin.rhTokenSetListed(address(usdg), true);
        // a quote named after its listing stops counting, and never founds a community
        reg.rhcRegSetQuote(address(t2), true);
        assertFalse(views.rhTokenIsListed(address(t2)));
        holder(1, t2, 10e18);
        vm.prank(wallet(1));
        vm.expectRevert(abi.encodeWithSelector(RhTokenIsQuote.selector, address(t2)));
        comm.rhCommunityStart(address(t2), RH_GATE_TOKENS, 1e18);
    }

    /// @dev F4: the site seeds $SEND's and $GWC's official communities. On-chain $SEND is listed by the init;
    ///      $GWC's community can only be founded once a curator lists it (or the owner opens it officially,
    ///      which lists it), so nobody squats it with a floor of their choosing first.
    function test_TheInitListsSendAndAnUnlistedGwcCannotBeSquatted() public {
        assertTrue(views.rhTokenIsListed(views.rhCommunity(SEND_COMMUNITY).token), "the official $SEND is listed by the init");
        RhCommunityTestToken gwc = new RhCommunityTestToken(18);
        holder(1, gwc, 1_000e18);
        vm.prank(wallet(1));
        vm.expectRevert(abi.encodeWithSelector(RhTokenNotListed.selector, address(gwc)));
        comm.rhCommunityStart(address(gwc), RH_GATE_TOKENS, 1);
        uint256 cid = commAdmin.rhCommunityOwnerOpen(address(gwc), RH_GATE_PCT, 20_000, false); // the site's 2%
        assertTrue(views.rhTokenIsListed(address(gwc)), "an official community lists its token");
        assertTrue(views.rhCommunity(cid).official && views.rhCommunity(cid).live);
    }

    // ------------------------------------------------------------------
    // the owner's override: a new floor for a squatted or misconfigured community
    // ------------------------------------------------------------------

    /// @dev A listed token, a 1-wei floor, ten dust holders: live, with the 10x. The owner resets the floor;
    ///      each re-check then ends a dust slot and its 10x.
    function test_TheOwnerResetsADustFloorAndReChecksEndTheSlots() public {
        RhCommunityTestToken mine = new RhCommunityTestToken(18);
        list(address(mine));
        for (uint256 i = 100; i < 110; ++i) holder(i, mine, 1);
        uint256 cid = start(100, address(mine), 1);
        for (uint256 i = 101; i < 110; ++i) join(i, cid);
        assertTrue(views.rhCommunity(cid).live);
        assertEq(t.rhcTestLiveCommunities(1), 1);

        vm.prank(wallet(100));
        vm.expectRevert();
        commAdmin.rhCommunityOwnerReset(cid, RH_GATE_TOKENS, 100e18);
        vm.expectRevert(abi.encodeWithSelector(RhBadGate.selector, RH_GATE_TOKENS, 0));
        commAdmin.rhCommunityOwnerReset(cid, RH_GATE_TOKENS, 0);
        vm.expectRevert(abi.encodeWithSelector(RhBadGate.selector, RH_GATE_TOKENS, 1));
        commAdmin.rhCommunityOwnerReset(SANDBOX, RH_GATE_TOKENS, 1);

        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCommunityEvents.RhCommunityGateReset(cid, RH_GATE_TOKENS, 1, RH_GATE_TOKENS, 100e18);
        commAdmin.rhCommunityOwnerReset(cid, RH_GATE_TOKENS, 100e18);
        assertEq(views.rhCommunity(cid).gateNeed, 100e18);
        for (uint256 a = 1; a <= 10; ++a) {
            assertFalse(comm.rhRecheck(a, space(RH_SPACE_COMMUNITY, cid)), "a dust slot ends at its re-check");
            assertEq(t.rhcTestLiveCommunities(a), 0, "and takes its 10x with it");
        }
        // a real holder joins under the new floor
        holder(200, mine, 100e18);
        assertTrue(join(200, cid));
    }

    // ------------------------------------------------------------------
    // fidelity #4: the record date is strict (proof: CommFidelity F2, F2b)
    // ------------------------------------------------------------------

    /// @dev F2: a member who votes, leaves and re-joins in the second the vote opened is not put back in the
    ///      tally, and a later slot loss can no longer take a second ballot out with it.
    function test_ASameSecondRejoinNeverEatsAnotherVotersBallot() public {
        uint256 cid = liveCommunity(1); // at T0
        uint256 t1 = T0 + 1 hours;
        vm.warp(t1);
        vm.prank(wallet(1));
        uint256 pid = props.rhProposalCreate(cid, bytes32("h"));
        vm.prank(wallet(1));
        props.rhProposalOpen(pid);
        vm.prank(wallet(2));
        props.rhProposalVote(pid, RH_YES);
        vm.prank(wallet(3));
        props.rhProposalVote(pid, RH_YES); // the honest ballot the old tally ate
        vm.prank(wallet(2));
        comm.rhCommunityLeave(cid);
        join(2, cid); // same second as the open: a new membership that never counts
        vm.prank(wallet(2));
        vm.expectRevert(abi.encodeWithSelector(RhJoinedAfterOpen.selector, pid, 2));
        props.rhProposalVote(pid, RH_NO);
        vm.warp(t1 + 60);
        tok.move(wallet(2), address(0xdead), 100e18);
        comm.rhRecheck(2, space(RH_SPACE_COMMUNITY, cid));
        vm.warp(t1 + 3 days + 1);
        props.rhProposalResolve(pid);
        assertEq(views.rhProposal(pid).r1[0], 1, "account 3's YES stands");
    }

    /// @dev F2b: with no other YES the same path made every later removal underflow; now the member leaves
    ///      and is re-checked normally.
    function test_ASameSecondRejoinNeverBlocksALeaveOrAReCheck() public {
        uint256 cid = liveCommunity(1);
        uint256 t1 = T0 + 1 hours;
        vm.warp(t1);
        vm.prank(wallet(1));
        uint256 pid = props.rhProposalCreate(cid, bytes32("h"));
        vm.prank(wallet(1));
        props.rhProposalOpen(pid);
        vm.prank(wallet(2));
        props.rhProposalVote(pid, RH_NO);
        vm.prank(wallet(2));
        comm.rhCommunityLeave(cid);
        join(2, cid);
        vm.warp(t1 + 60);
        vm.prank(wallet(2));
        assertTrue(comm.rhCommunityLeave(cid));
        join(2, cid);
        tok.move(wallet(2), address(0xdead), 100e18);
        assertFalse(comm.rhRecheck(2, space(RH_SPACE_COMMUNITY, cid)));
        assertEq(views.rhProposal(pid).ballots, 0);
    }

    // ------------------------------------------------------------------
    // fidelity #11: rhProposalCanVote judges a due round as the ballot will (proof: CommFidelity F5)
    // ------------------------------------------------------------------

    function test_CanVoteAgreesWithTheBallotPastRoundOnesClock() public {
        uint256 cid = liveCommunity(1);
        vm.warp(T0 + 1);
        vm.prank(wallet(1));
        uint256 pid = props.rhProposalCreate(cid, bytes32("h"));
        vm.prank(wallet(1));
        props.rhProposalOpen(pid);
        for (uint256 i = 2; i <= 7; ++i) {
            vm.prank(wallet(i));
            props.rhProposalVote(pid, RH_YES);
        }
        vm.warp(block.timestamp + 3 days + 1);
        (bool can, uint8 why) = views.rhProposalCanVote(pid, 8);
        assertTrue(can, "round 1 promotes when settled, so a ballot lands in round 2");
        assertEq(why, 0);
        (can, why) = views.rhProposalCanVote(pid, 2);
        assertTrue(can, "round 2 is a fresh ballot");
        vm.prank(wallet(8));
        assertTrue(props.rhProposalVote(pid, RH_YES));
        assertEq(views.rhProposalBallot(pid, 2, 8), RH_YES);

        // a round 1 that fails when settled: not running
        uint256 cid2 = cid; // the same community: another author
        vm.prank(wallet(9));
        uint256 pid2 = props.rhProposalCreate(cid2, bytes32("h2"));
        vm.prank(wallet(9));
        props.rhProposalOpen(pid2);
        vm.warp(block.timestamp + 3 days + 1);
        (can, why) = views.rhProposalCanVote(pid2, 3);
        assertFalse(can);
        assertEq(why, 1, "no quorum: it expires when settled");
        vm.prank(wallet(3));
        vm.expectRevert(abi.encodeWithSelector(RhVotingClosed.selector, pid2, RH_PROP_EXPIRED));
        props.rhProposalVote(pid2, RH_YES);
    }

    // ------------------------------------------------------------------
    // fidelity #10: the invite posts are real wall posts
    // ------------------------------------------------------------------

    function _cutSocial() internal {
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](2);
        bytes4[] memory w = new bytes4[](1);
        w[0] = RhWallFacet.rhSocialModulePost.selector;
        bytes4[] memory v = new bytes4[](2);
        v[0] = RhSocialViewFacet.rhSocialPostView.selector;
        v[1] = RhSocialViewFacet.rhSocialCounts.selector;
        cuts[0] = IDiamond.FacetCut(address(new RhWallFacet()), ADD, w);
        cuts[1] = IDiamond.FacetCut(address(new RhSocialViewFacet()), ADD, v);
        cutIn(cuts, address(0), "");
    }

    function _assertInvite(uint256 postId, uint256 founder, uint256 cid, uint8 kind) internal view {
        RhPostView memory p = RhSocialViewFacet(diamond).rhSocialPostView(postId);
        assertEq(p.author, founder, "posted as the founder");
        assertEq(p.kind, POST_ANNOUNCE);
        assertEq(p.link, cid);
        assertEq(p.space, space(RH_SPACE_COMMUNITY, cid), "on the community's public wall");
        assertEq(p.flags, 0, "public");
        assertEq(p.len, 0, "the site's fixed sentence, rendered by the game server");
        assertEq(p.contentHash, keccak256(abi.encode(bytes32("cinvite"), cid, kind)));
    }

    function test_TheInvitePostsAreRealWallPostsAtStartAndAtGoLive() public {
        _cutSocial();
        uint256 founder = holder(1, tok, 1_000e18);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhSocialEvents.RhPostCreated(
            1,
            founder,
            space(RH_SPACE_COMMUNITY, 3),
            POST_ANNOUNCE,
            0,
            keccak256(abi.encode(bytes32("cinvite"), uint256(3), RH_INVITE_STARTED)),
            0,
            bytes32(0),
            3,
            new address[](0)
        );
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCommunityEvents.RhCommunityInvite(3, founder, RH_INVITE_STARTED);
        uint256 cid = start(1, address(tok), 100e18);
        assertEq(cid, 3);
        _assertInvite(1, founder, cid, RH_INVITE_STARTED);
        for (uint256 i = 2; i < 10; ++i) {
            holder(i, tok, 100e18);
            join(i, cid);
        }
        holder(10, tok, 100e18);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCommunityEvents.RhCommunityInvite(cid, founder, RH_INVITE_LIVE);
        join(10, cid);
        assertTrue(views.rhCommunity(cid).live);
        _assertInvite(2, founder, cid, RH_INVITE_LIVE);
    }

    /// @dev As the site's try/catch: a paused rhSocial never blocks a start; only the event is left.
    function test_APausedWallNeverBlocksAStart() public {
        _cutSocial();
        admin.adminSetPaused(LibRhSocial.MODULE, true);
        holder(1, tok, 1_000e18);
        uint256 cid = start(1, address(tok), 100e18);
        assertEq(views.rhCommunity(cid).founder, 1);
        vm.expectRevert(); // no post was written
        RhSocialViewFacet(diamond).rhSocialPostView(1);
    }
}
