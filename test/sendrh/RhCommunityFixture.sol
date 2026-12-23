// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {SendFixture} from "../base/SendFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {LibRhAccounts, RH_KIND_WALLET, RH_KIND_VOUCHED} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import {LibRhPoints} from "../../contracts/sendrh/libraries/LibRhPoints.sol";
import "../../contracts/sendrh/libraries/LibRhCommunity.sol";
import {IRhSpaceHooks} from "../../contracts/sendrh/interfaces/IRhSpaces.sol";
import {RhCommunityFacet} from "../../contracts/sendrh/RhCommunityFacet.sol";
import {RhCommunityHooksFacet} from "../../contracts/sendrh/RhCommunityHooksFacet.sol";
import {RhCommunityAdminFacet} from "../../contracts/sendrh/RhCommunityAdminFacet.sol";
import {RhSquadFacet} from "../../contracts/sendrh/RhSquadFacet.sol";
import {RhProposalFacet} from "../../contracts/sendrh/RhProposalFacet.sol";
import {RhCommunityViewFacet} from "../../contracts/sendrh/RhCommunityViewFacet.sol";
import {RhSquadViewFacet} from "../../contracts/sendrh/RhSquadViewFacet.sol";
import {RhCommunityInit} from "../../contracts/sendrh/init/RhCommunityInit.sol";

/// @notice The test relay refused a selector the owner did not mark relayable.
error RhCommunityTestNotRelayable(bytes4 selector);

/**
 * @dev TEST ONLY. Stands in for rhAccounts and rhPoints (built in parallel)
 *      through their shared libraries, and for rhSocial's and rhCalls' hook
 *      self-calls: opens accounts, links and unlinks wallets, sanctions,
 *      relays the way DESIGN.md describes `rhRelay`, and reads Send Power.
 */
contract RhCommunityTestFacet {
    function rhcTestOpen(address wallet) external returns (uint256) {
        return LibRhAccounts.create(RH_KIND_WALLET, wallet);
    }

    function rhcTestOpenVouched() external returns (uint256) {
        return LibRhAccounts.create(RH_KIND_VOUCHED, address(0));
    }

    function rhcTestLink(uint256 account, address wallet) external {
        LibRhAccounts.linkWallet(account, wallet);
    }

    function rhcTestUnlink(uint256 account, address wallet) external {
        LibRhAccounts.unlinkWallet(account, wallet);
    }

    function rhcTestSetReadOnly(uint256 account, uint64 until) external {
        LibRhAccounts.s().accounts[account].readOnlyUntil = until;
    }

    function rhcTestSetOperator(address who, bool allowed) external {
        LibRhAccounts.s().operator[who] = allowed;
    }

    function rhcTestRelayable(bytes4 selector) external view returns (bool) {
        return LibRhAccounts.s().relayable[selector];
    }

    /// @dev rhRelay as DESIGN.md has it: an operator, a relayable selector, one self-call for the account.
    function rhcTestRelay(uint256 account, bytes calldata data) external returns (bytes memory ret) {
        LibRhAccounts.requireOperator();
        LibRhAccounts.requireExists(account);
        bytes4 selector = bytes4(data[:4]);
        if (!LibRhAccounts.s().relayable[selector]) revert RhCommunityTestNotRelayable(selector);
        LibRhAccounts.setRelayed(account);
        bool ok;
        (ok, ret) = address(this).call(data);
        LibRhAccounts.setRelayed(0);
        if (!ok) {
            assembly ("memory-safe") {
                revert(add(ret, 32), mload(ret))
            }
        }
    }

    function rhcTestPoints(uint256 account) external view returns (uint256) {
        return LibRhPoints.s().points[account];
    }

    function rhcTestLiveCommunities(uint256 account) external view returns (uint256) {
        return LibRhPoints.s().boosts[account].liveCommunities;
    }

    function rhcTestKnown(bytes32 kind) external view returns (bool known, bool ledgerOnly, uint16 cap) {
        return (LibRhPoints.s().kinds[kind].known, LibRhPoints.s().kinds[kind].ledgerOnly, LibRhPoints.s().kinds[kind].dailyCap);
    }

    function rhcTestRefSpent(bytes32 ref) external view returns (bool) {
        return LibRhPoints.s().refSpent[ref];
    }

    /// @dev rhSocial's wall hook, as its self-call.
    function rhcTestWall(uint256 space, uint8 action, uint256 postId, uint256 item, uint256 actor, uint256 author) external {
        IRhSpaceHooks(address(this)).rhSpaceOnWall(space, action, postId, item, actor, author);
    }

    /// @dev rhCalls' community hook, as its self-call.
    function rhcTestCall(address token, uint256 caller, uint256 callId) external {
        RhCommunityHooksFacet(address(this)).rhCommunityOnCall(token, caller, callId);
    }

    /// @dev rhCalls' squad credit, as its self-call.
    function rhcTestSquadCredit(uint256 squad, uint256 account, uint256 amount, bytes32 ref) external returns (uint256) {
        return RhSquadFacet(address(this)).rhSquadCredit(squad, account, amount, ref);
    }

    function rhcTestSetSquadCount(uint256 squad, uint32 count) external {
        LibRhCommunity.s().squads[squad].memberCount = count;
    }

    function rhcTestQuorum(uint256 n, uint256 bps, uint256 qMin, uint256 qMax) external pure returns (uint256) {
        return LibRhCommunity.quorumFor(n, bps, qMin, qMax);
    }

    function rhcTestDecay(uint256 a, uint256 dt) external pure returns (uint256) {
        return LibRhCommunity.decay(a, dt);
    }
}

/// @dev TEST ONLY. A plain ERC-20 the tests mint, move and break: `broken` wallets make balanceOf revert,
///      `noDecimals` makes decimals() revert, `owner()` is settable.
contract RhCommunityTestToken {
    uint8 private dec;
    uint256 public totalSupply;
    address public owner;
    bool public noDecimals;
    bool public supplyBroken;
    mapping(address => uint256) private bal;
    mapping(address => bool) public broken;

    constructor(uint8 decimals_) {
        dec = decimals_;
    }

    function decimals() external view returns (uint8) {
        require(!noDecimals, "no decimals");
        return dec;
    }

    function balanceOf(address who) external view returns (uint256) {
        require(!broken[who], "unreadable");
        return bal[who];
    }

    function mint(address to, uint256 amount) external {
        bal[to] += amount;
        totalSupply += amount;
    }

    function burn(address from, uint256 amount) external {
        bal[from] -= amount;
        totalSupply -= amount;
    }

    function move(address from, address to, uint256 amount) external {
        bal[from] -= amount;
        bal[to] += amount;
    }

    function setOwner(address o) external {
        owner = o;
    }

    function setBroken(address who, bool b) external {
        broken[who] = b;
    }

    function setNoDecimals(bool b) external {
        noDecimals = b;
    }
}

/// @dev Builds a Send diamond with the rhCommunity module (its five facets, the admin facet and the init) and
///      the test stand-in for accounts and points.
abstract contract RhCommunityFixture is SendFixture {
    RhCommunityFacet internal comm;
    RhCommunityAdminFacet internal commAdmin;
    RhSquadFacet internal squads;
    RhProposalFacet internal props;
    RhCommunityViewFacet internal views;
    RhSquadViewFacet internal squadViews;
    RhCommunityTestFacet internal t;
    RhCommunityTestToken internal tok;

    uint256 internal constant T0 = 1_767_225_600; // 2026-01-01 00:00 UTC, a Thursday
    uint256 internal constant SANDBOX = 1;
    uint256 internal constant SEND_COMMUNITY = 2;
    address internal constant SANDBOX_TOKEN = 0x66CaB61A7AA9e3E514a35331c54f20A10813B0d4;
    bytes32 internal constant MODULE = "sendrh.community";
    address internal operator = address(0x0FE1);

    function setUpCommunity() internal {
        vm.warp(T0);
        setUpSend();
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](8);
        cuts[0] = IDiamond.FacetCut(address(new RhCommunityFacet()), ADD, communitySelectors());
        cuts[7] = IDiamond.FacetCut(address(new RhCommunityHooksFacet()), ADD, hooksSelectors());
        cuts[1] = IDiamond.FacetCut(address(new RhCommunityAdminFacet()), ADD, adminSelectors2());
        cuts[2] = IDiamond.FacetCut(address(new RhSquadFacet()), ADD, squadSelectors());
        cuts[3] = IDiamond.FacetCut(address(new RhProposalFacet()), ADD, proposalSelectors());
        cuts[4] = IDiamond.FacetCut(address(new RhCommunityViewFacet()), ADD, viewSelectors());
        cuts[5] = IDiamond.FacetCut(address(new RhSquadViewFacet()), ADD, squadViewSelectors());
        cuts[6] = IDiamond.FacetCut(address(new RhCommunityTestFacet()), ADD, testSelectors());
        cutIn(cuts, address(new RhCommunityInit()), abi.encodeCall(RhCommunityInit.initRhCommunity, ()));
        comm = RhCommunityFacet(diamond);
        commAdmin = RhCommunityAdminFacet(diamond);
        squads = RhSquadFacet(diamond);
        props = RhProposalFacet(diamond);
        views = RhCommunityViewFacet(diamond);
        squadViews = RhSquadViewFacet(diamond);
        t = RhCommunityTestFacet(diamond);
        t.rhcTestSetOperator(operator, true);
        tok = new RhCommunityTestToken(18);
        commAdmin.rhTokenSetListed(address(tok), true);
    }

    // ------------------------------------------------------------------
    // accounts and holdings
    // ------------------------------------------------------------------

    function wallet(uint256 i) internal pure returns (address) {
        return address(uint160(0xA11CE0000 + i));
    }

    /// @dev Opens an account on wallet(i) holding `amount` of `token` there.
    function holder(uint256 i, RhCommunityTestToken token, uint256 amount) internal returns (uint256 account) {
        account = t.rhcTestOpen(wallet(i));
        if (amount != 0) token.mint(wallet(i), amount);
    }

    function space(uint8 kind, uint256 id) internal pure returns (uint256) {
        return (uint256(kind) << 248) | id;
    }

    /// @dev Lists `token` (as the owner) unless it is already: calls and new communities need it.
    function list(address token) internal {
        if (!views.rhTokenIsListed(token)) commAdmin.rhTokenSetListed(token, true);
    }

    /// @dev Starts a community on `token` (listing it first) as wallet(i) with a token-amount floor.
    function start(uint256 i, address token, uint256 floor) internal returns (uint256) {
        list(token);
        vm.prank(wallet(i));
        return comm.rhCommunityStart(token, RH_GATE_TOKENS, floor);
    }

    function join(uint256 i, uint256 cid) internal returns (bool) {
        vm.prank(wallet(i));
        return comm.rhCommunityJoin(cid);
    }

    /// @dev A live community on `tok` (floor 100e18): wallet(base) founds it, wallets base+1..base+9 join.
    function liveCommunity(uint256 base) internal returns (uint256 cid) {
        holder(base, tok, 1_000e18);
        cid = start(base, address(tok), 100e18);
        for (uint256 i = 1; i < RH_LIVE_THRESHOLD; ++i) {
            holder(base + i, tok, 100e18);
            join(base + i, cid);
        }
    }

    // ------------------------------------------------------------------
    // selector lists
    // ------------------------------------------------------------------

    function communitySelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](4);
        s[0] = RhCommunityFacet.rhCommunityStart.selector;
        s[1] = RhCommunityFacet.rhCommunityJoin.selector;
        s[2] = RhCommunityFacet.rhCommunityLeave.selector;
        s[3] = RhCommunityFacet.rhRecheck.selector;
    }

    function hooksSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](3);
        s[0] = RhCommunityHooksFacet.rhSpaceOnWall.selector;
        s[1] = RhCommunityHooksFacet.rhCommunityOnCall.selector;
        s[2] = RhCommunityHooksFacet.rhSpaceCredit.selector;
    }

    function adminSelectors2() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](4);
        s[0] = RhCommunityAdminFacet.rhCommunityOwnerOpen.selector;
        s[1] = RhCommunityAdminFacet.rhCommunitySetOfficial.selector;
        s[2] = RhCommunityAdminFacet.rhCommunityOwnerReset.selector;
        s[3] = RhCommunityAdminFacet.rhTokenSetListed.selector;
    }

    function squadSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](7);
        s[0] = RhSquadFacet.rhSquadCreate.selector;
        s[1] = RhSquadFacet.rhSquadSetProfile.selector;
        s[2] = RhSquadFacet.rhSquadJoin.selector;
        s[3] = RhSquadFacet.rhSquadLeave.selector;
        s[4] = RhSquadFacet.rhSquadCredit.selector;
        s[5] = RhSquadFacet.rhSquadOwnerOpen.selector;
        s[6] = RhSquadFacet.rhSquadSetOfficial.selector;
    }

    function proposalSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](6);
        s[0] = RhProposalFacet.rhProposalCreate.selector;
        s[1] = RhProposalFacet.rhProposalWithdraw.selector;
        s[2] = RhProposalFacet.rhProposalOpen.selector;
        s[3] = RhProposalFacet.rhProposalVote.selector;
        s[4] = RhProposalFacet.rhProposalResolve.selector;
        s[5] = RhProposalFacet.rhProposalResolveDue.selector;
    }

    function viewSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](19);
        s[18] = RhCommunityViewFacet.rhTokenIsListed.selector;
        s[0] = RhCommunityViewFacet.rhSpaceCanPost.selector;
        s[1] = RhCommunityViewFacet.rhSpaceIsPrivate.selector;
        s[2] = RhCommunityViewFacet.rhSpaceCanRead.selector;
        s[3] = RhCommunityViewFacet.rhCommunityCount.selector;
        s[4] = RhCommunityViewFacet.rhCommunityOfToken.selector;
        s[5] = RhCommunityViewFacet.rhCommunity.selector;
        s[6] = RhCommunityViewFacet.rhCommunityMember.selector;
        s[7] = RhCommunityViewFacet.rhCommunityMembers.selector;
        s[8] = RhCommunityViewFacet.rhCommunitiesOf.selector;
        s[9] = RhCommunityViewFacet.rhCommunityHolds.selector;
        s[10] = RhCommunityViewFacet.rhCommunityWeekly.selector;
        s[11] = RhCommunityViewFacet.rhProposalCount.selector;
        s[12] = RhCommunityViewFacet.rhProposalsOf.selector;
        s[13] = RhCommunityViewFacet.rhProposalsRunning.selector;
        s[14] = RhCommunityViewFacet.rhProposal.selector;
        s[15] = RhCommunityViewFacet.rhProposalBallot.selector;
        s[16] = RhCommunityViewFacet.rhProposalCanVote.selector;
        s[17] = RhCommunityViewFacet.rhConvictionTitle.selector;
    }

    function squadViewSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](9);
        s[0] = RhSquadViewFacet.rhSquadCount.selector;
        s[1] = RhSquadViewFacet.rhSquad.selector;
        s[2] = RhSquadViewFacet.rhSquadOfName.selector;
        s[3] = RhSquadViewFacet.rhSquadMember.selector;
        s[4] = RhSquadViewFacet.rhSquadMembers.selector;
        s[5] = RhSquadViewFacet.rhSquadMemberOf.selector;
        s[6] = RhSquadViewFacet.rhSquadCanCall.selector;
        s[7] = RhSquadViewFacet.rhSquadHolds.selector;
        s[8] = RhSquadViewFacet.rhSquadWeekly.selector;
    }

    function testSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](18);
        s[0] = RhCommunityTestFacet.rhcTestOpen.selector;
        s[1] = RhCommunityTestFacet.rhcTestOpenVouched.selector;
        s[2] = RhCommunityTestFacet.rhcTestLink.selector;
        s[3] = RhCommunityTestFacet.rhcTestUnlink.selector;
        s[4] = RhCommunityTestFacet.rhcTestSetReadOnly.selector;
        s[5] = RhCommunityTestFacet.rhcTestSetOperator.selector;
        s[6] = RhCommunityTestFacet.rhcTestRelayable.selector;
        s[7] = RhCommunityTestFacet.rhcTestRelay.selector;
        s[8] = RhCommunityTestFacet.rhcTestPoints.selector;
        s[9] = RhCommunityTestFacet.rhcTestLiveCommunities.selector;
        s[10] = RhCommunityTestFacet.rhcTestKnown.selector;
        s[11] = RhCommunityTestFacet.rhcTestRefSpent.selector;
        s[12] = RhCommunityTestFacet.rhcTestWall.selector;
        s[13] = RhCommunityTestFacet.rhcTestCall.selector;
        s[14] = RhCommunityTestFacet.rhcTestSquadCredit.selector;
        s[15] = RhCommunityTestFacet.rhcTestSetSquadCount.selector;
        s[16] = RhCommunityTestFacet.rhcTestQuorum.selector;
        s[17] = RhCommunityTestFacet.rhcTestDecay.selector;
    }
}
