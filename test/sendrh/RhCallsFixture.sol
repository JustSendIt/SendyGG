// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {SendFixture} from "../base/SendFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {LibRhAccounts, RH_KIND_WALLET} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import {
    LibRhPoints,
    RH_SEND_CALL,
    RH_HOP_ON,
    RH_CALL_X,
    RH_CALL_HOLD,
    RH_HOP_HOLD,
    RH_COMMENT,
    RH_REACT_GIVE,
    RH_REACT_GET
} from "../../contracts/sendrh/libraries/LibRhPoints.sol";
import {LibRhCalls, RhObservationView} from "../../contracts/sendrh/libraries/LibRhCalls.sol";
import {LibRhTokens} from "../../contracts/sendrh/libraries/LibRhTokens.sol";
import {RhCallsFacet} from "../../contracts/sendrh/RhCallsFacet.sol";
import {RhCallsHopFacet} from "../../contracts/sendrh/RhCallsHopFacet.sol";
import {RhCallsReactFacet} from "../../contracts/sendrh/RhCallsReactFacet.sol";
import {RhCallsSettleFacet} from "../../contracts/sendrh/RhCallsSettleFacet.sol";
import {RhCallsViewFacet} from "../../contracts/sendrh/RhCallsViewFacet.sol";
import {RhCallsInit} from "../../contracts/sendrh/init/RhCallsInit.sol";
import {TestMemeToken} from "../../contracts/testnet/TestMemeToken.sol";
import {MockV2Factory, MockV2Pair} from "../../contracts/testnet/MockV2Pair.sol";

/// @dev Test-only stand-in for rhAccounts and rhPoints: opens accounts, names
///      operators, sets sanctions and point kinds, and relays as DESIGN.md
///      describes rhRelay (an operator, a relayable selector, one self-call).
contract RhCallsMockAccountsFacet {
    error RhCallsTestNotRelayable(bytes4 selector);

    function rhCallsTestOpen(address wallet) external returns (uint256) {
        return LibRhAccounts.create(RH_KIND_WALLET, wallet);
    }

    function rhCallsTestLink(uint256 account, address wallet) external {
        LibRhAccounts.linkWallet(account, wallet);
    }

    function rhCallsTestSetOperator(address who, bool allowed) external {
        LibRhAccounts.s().operator[who] = allowed;
    }

    function rhCallsTestSetReadOnly(uint256 account, uint64 until) external {
        LibRhAccounts.s().accounts[account].readOnlyUntil = until;
    }

    function rhCallsTestRelayable(bytes4 selector) external view returns (bool) {
        return LibRhAccounts.s().relayable[selector];
    }

    function rhCallsTestRelay(uint256 account, bytes calldata data) external returns (bytes memory ret) {
        LibRhAccounts.requireOperator();
        LibRhAccounts.requireExists(account);
        bytes4 selector = bytes4(data[:4]);
        if (!LibRhAccounts.s().relayable[selector]) revert RhCallsTestNotRelayable(selector);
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

    function rhCallsTestSetKind(bytes32 kind, bool social, bool race, uint16 dailyCap) external {
        LibRhPoints.setKind(kind, social, race, dailyCap);
    }

    function rhCallsTestPoints(uint256 account) external view returns (uint256) {
        return LibRhPoints.s().points[account];
    }

    function rhCallsTestRefSpent(bytes32 ref) external view returns (bool) {
        return LibRhPoints.s().refSpent[ref];
    }

    function rhCallsTestDayCount(uint256 account, bytes32 kind) external view returns (uint256) {
        return LibRhPoints.s().dayCount[account][kind][LibRhPoints.day(block.timestamp)];
    }

    function rhCallsTestSetArcadeBoost(uint256 account, uint32 mult100, uint64 until) external {
        LibRhPoints.setArcadeBoost(account, mult100, until);
    }

    /// @dev Sets an earned call limit directly (the judged value, 1..5).
    function rhCallsTestSetEarned(uint256 account, uint8 earned) external {
        LibRhCalls.s().callers[account].earned = earned;
    }

    /// @dev Lists a token (rhCommunity's curator does it in the world).
    function rhCallsTestList(address token, bool listed) external {
        LibRhTokens.s().listed[token] = listed;
    }
}

/// @dev Test-only stand-in for rhCommunity's squad hooks.
contract RhCallsMockSquadsFacet {
    bytes32 private constant SLOT = keccak256("test.rhcalls.squads");

    struct S {
        mapping(uint256 => mapping(uint256 => bool)) member;
        mapping(uint256 => uint256) xp;
        mapping(bytes32 => bool) spent;
        uint256 credits;
    }

    function _s() private pure returns (S storage st) {
        bytes32 slot = SLOT;
        assembly ("memory-safe") {
            st.slot := slot
        }
    }

    function rhCallsTestSetMember(uint256 sid, uint256 account, bool member) external {
        _s().member[sid][account] = member;
    }

    function rhCallsTestSquadXp(uint256 sid) external view returns (uint256 xp, uint256 credits) {
        return (_s().xp[sid], _s().credits);
    }

    function rhSquadCanCall(uint256 sid, uint256 account) external view returns (bool) {
        return _s().member[sid][account] && !LibRhAccounts.isReadOnly(account);
    }

    function rhSpaceCanRead(uint256 space, uint256 account) external view returns (bool) {
        require(space >> 248 == 2, "not a squad space");
        return _s().member[space & ((uint256(1) << 248) - 1)][account];
    }

    function rhSquadCredit(uint256 sid, uint256 account, uint256 amount, bytes32 ref) external returns (uint256) {
        require(msg.sender == address(this), "self-calls only");
        require(account != 0, "no account");
        S storage st = _s();
        if (ref != bytes32(0)) {
            if (st.spent[ref]) return 0;
            st.spent[ref] = true;
        }
        st.xp[sid] += amount;
        st.credits++;
        return amount;
    }
}

/// @dev Test-only stand-ins for the optional hooks: rhAccounts' strike,
///      rhCommunity's call credit and rhSocial's call post. Records each call.
contract RhCallsMockHooksFacet {
    bytes32 private constant SLOT = keccak256("test.rhcalls.hooks");

    struct Seen {
        uint256 flags;
        uint256 flagged;
        bytes32 reason;
        uint256 community;
        address token;
        uint256 caller;
        uint256 callId;
        uint256 posts;
        uint256 author;
        uint8 kind;
        uint256 link;
        uint256 space;
        bytes32 hash;
        uint256 len;
    }

    function _s() private pure returns (Seen storage st) {
        bytes32 slot = SLOT;
        assembly ("memory-safe") {
            st.slot := slot
        }
    }

    function rhCallsTestSeen() external view returns (Seen memory v) {
        Seen storage st = _s();
        v.flags = st.flags;
        v.flagged = st.flagged;
        v.reason = st.reason;
        v.community = st.community;
        v.token = st.token;
        v.caller = st.caller;
        v.callId = st.callId;
        v.posts = st.posts;
        v.author = st.author;
        v.kind = st.kind;
        v.link = st.link;
        v.space = st.space;
        v.hash = st.hash;
        v.len = st.len;
    }

    function rhFlagAccount(uint256 account, bytes32 reason) external returns (bool struck) {
        require(msg.sender == address(this), "self-calls only");
        Seen storage st = _s();
        st.flags++;
        st.flagged = account;
        st.reason = reason;
        return true;
    }

    function rhCommunityOnCall(address token, uint256 caller, uint256 callId) external {
        require(msg.sender == address(this), "self-calls only");
        Seen storage st = _s();
        st.community++;
        st.token = token;
        st.caller = caller;
        st.callId = callId;
    }

    function rhSocialModulePost(uint256 author, uint8 kind, uint256 link, uint256 space, bytes32 contentHash, uint256 len)
        external
        returns (uint256 id)
    {
        require(msg.sender == address(this), "self-calls only");
        Seen storage st = _s();
        id = 100 + ++st.posts;
        st.author = author;
        st.kind = kind;
        st.link = link;
        st.space = space;
        st.hash = contentHash;
        st.len = len;
    }
}

/// @dev A look-alike pair that names a real factory without being its pair.
contract RhCallsFakePair {
    address public immutable factory;
    address public immutable token0;
    address public immutable token1;

    constructor(address factory_, address token0_, address token1_) {
        factory = factory_;
        token0 = token0_;
        token1 = token1_;
    }

    function getReserves() external pure returns (uint112, uint112, uint32) {
        return (1e30, 1, 0);
    }

    function price0CumulativeLast() external pure returns (uint256) {
        return 0;
    }

    function price1CumulativeLast() external pure returns (uint256) {
        return 0;
    }
}

/**
 * @dev Base of the rhCalls tests: a Send diamond with the test-only accounts
 *      facet (rhAccounts and rhPoints stand-in, kinds set as RhPointsInit sets
 *      them) and rhCalls' four facets cut in with RhCallsInit, as world.json
 *      does. A stand-in WETH and a meme token share a MockV2Pair from a
 *      MockV2Factory: 10 WETH against 10,000,000 MEME (1e-6 WETH a MEME, a
 *      20-WETH pool). Three wallet accounts: alice = 1, bob = 2, carol = 3;
 *      bob holds MEME.
 */
abstract contract RhCallsFixture is SendFixture {
    uint256 internal constant T0 = 1_800_000_000; // 2027-01-15
    uint256 internal constant GAP = 15 minutes;
    uint256 internal constant POOL_WETH = 10 ether;
    uint256 internal constant POOL_MEME = 10_000_000 ether;

    RhCallsFacet internal calls;
    RhCallsHopFacet internal hops;
    RhCallsReactFacet internal reacts;
    RhCallsSettleFacet internal settle;
    RhCallsViewFacet internal views;
    RhCallsMockAccountsFacet internal acct;

    TestMemeToken internal weth;
    TestMemeToken internal meme;
    MockV2Factory internal factory;
    MockV2Pair internal pair;

    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    address internal carol = makeAddr("carol");
    address internal dave = makeAddr("dave");
    address internal operator = makeAddr("operator");
    address internal stranger = makeAddr("stranger");
    address internal trader = makeAddr("trader");
    uint256 internal aliceId;
    uint256 internal bobId;
    uint256 internal carolId;

    bytes32 internal constant NOTE = keccak256("salt|Called $MEME. Just Send It.");
    uint256 internal constant NOTE_LEN = 30;

    function setUpCalls() internal {
        vm.warp(T0);
        setUpSend();
        cutIn(address(new RhCallsMockAccountsFacet()), mockAccountsSelectors(), address(0), "");
        acct = RhCallsMockAccountsFacet(diamond);
        _kinds();

        weth = new TestMemeToken("Wrapped Ether (test)", "WETH", 18, 1e40, address(this));
        meme = new TestMemeToken("Meme", "MEME", 18, 1e40, address(this));
        factory = new MockV2Factory();
        pair = _newPool(meme, POOL_WETH, POOL_MEME);
        acct.rhCallsTestList(address(meme), true);

        cutCalls(address(weth), address(factory));
        calls = RhCallsFacet(diamond);
        hops = RhCallsHopFacet(diamond);
        reacts = RhCallsReactFacet(diamond);
        settle = RhCallsSettleFacet(diamond);
        views = RhCallsViewFacet(diamond);

        aliceId = acct.rhCallsTestOpen(alice);
        bobId = acct.rhCallsTestOpen(bob);
        carolId = acct.rhCallsTestOpen(carol);
        acct.rhCallsTestSetOperator(operator, true);
        meme.transfer(bob, 1000 ether);
        weth.transfer(trader, 1e30);
        meme.transfer(trader, 1e30);
    }

    /// @dev The kinds as RhPointsInit sets them (server.js:2306-2309).
    function _kinds() internal {
        acct.rhCallsTestSetKind(RH_SEND_CALL, true, true, 20);
        acct.rhCallsTestSetKind(RH_HOP_ON, true, true, 30);
        acct.rhCallsTestSetKind(RH_COMMENT, true, true, 20);
        acct.rhCallsTestSetKind(RH_REACT_GIVE, true, true, 40);
        acct.rhCallsTestSetKind(RH_REACT_GET, true, true, 20);
        acct.rhCallsTestSetKind(RH_CALL_X, false, true, 0);
        acct.rhCallsTestSetKind(RH_CALL_HOLD, false, true, 0);
        acct.rhCallsTestSetKind(RH_HOP_HOLD, false, true, 0);
    }

    function cutCalls(address weth_, address factory_) internal {
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](5);
        cuts[0] = IDiamond.FacetCut(address(new RhCallsFacet()), ADD, callsSelectors());
        cuts[1] = IDiamond.FacetCut(address(new RhCallsHopFacet()), ADD, hopSelectors());
        cuts[2] = IDiamond.FacetCut(address(new RhCallsSettleFacet()), ADD, settleSelectors());
        cuts[3] = IDiamond.FacetCut(address(new RhCallsViewFacet()), ADD, viewSelectors());
        cuts[4] = IDiamond.FacetCut(address(new RhCallsReactFacet()), ADD, reactSelectors());
        cutIn(cuts, address(new RhCallsInit()), abi.encodeCall(RhCallsInit.initRhCalls, (weth_, factory_)));
    }

    function cutSquads() internal {
        cutIn(address(new RhCallsMockSquadsFacet()), mockSquadsSelectors(), address(0), "");
    }

    function cutHooks() internal {
        cutIn(address(new RhCallsMockHooksFacet()), mockHooksSelectors(), address(0), "");
    }

    // ------------------------------------------------------------------
    // pools and prices
    // ------------------------------------------------------------------

    /// @dev A new MEME-like token's pool with WETH, liquidity from this contract. The token is listed.
    function _newPool(TestMemeToken token, uint256 wethAmount, uint256 tokenAmount) internal returns (MockV2Pair p) {
        p = MockV2Pair(factory.createPair(address(token), address(weth)));
        if (address(acct) != address(0)) acct.rhCallsTestList(address(token), true);
        if (wethAmount == 0) return p;
        weth.approve(address(p), wethAmount);
        token.approve(address(p), tokenAmount);
        (uint256 a0, uint256 a1) = p.token0() == address(weth) ? (wethAmount, tokenAmount) : (tokenAmount, wethAmount);
        p.addLiquidity(a0, a1, address(this));
    }

    function _newToken(string memory sym) internal returns (TestMemeToken t, MockV2Pair p) {
        t = new TestMemeToken(sym, sym, 18, 1e40, address(this));
        p = _newPool(t, POOL_WETH, POOL_MEME);
    }

    /// @dev (WETH reserve, token reserve) of `p`.
    function _reserves(MockV2Pair p) internal view returns (uint256 rw, uint256 rt) {
        (uint112 r0, uint112 r1,) = p.getReserves();
        (rw, rt) = p.token0() == address(weth) ? (uint256(r0), uint256(r1)) : (uint256(r1), uint256(r0));
    }

    /// @dev The token's spot price in WETH as the pair accrues it per second (UQ112x112).
    function _spot(MockV2Pair p) internal view returns (uint256) {
        (uint256 rw, uint256 rt) = _reserves(p);
        return (rw << 112) / rt;
    }

    /// @dev Moves `p`'s price to `num/den` × its current price by donating and syncing (exact).
    function _scale(MockV2Pair p, uint256 num, uint256 den) internal {
        (uint256 rw, uint256 rt) = _reserves(p);
        address token = p.token0() == address(weth) ? p.token1() : p.token0();
        if (num >= den) {
            uint256 target = (rw * num) / den;
            if (target > rw) weth.transfer(address(p), target - rw);
        } else {
            uint256 target = (rt * den) / num;
            TestMemeToken(token).transfer(address(p), target - rt);
        }
        p.sync();
    }

    function _scale(uint256 num, uint256 den) internal {
        _scale(pair, num, den);
    }

    /// @dev Waits one observation gap and observes `p`.
    function _tick(MockV2Pair p) internal {
        vm.warp(block.timestamp + GAP);
        settle.rhObserve(address(p));
    }

    function _tick() internal {
        _tick(pair);
    }

    function _ticks(uint256 n) internal {
        for (uint256 i; i < n; ++i) _tick();
    }

    /// @dev The pair's newest observation.
    function _last(MockV2Pair p) internal view returns (RhObservationView memory) {
        return views.rhPairInfo(address(p)).latest;
    }

    /// @dev Observes now, then four more each 15 minutes: an hour of history.
    function _warmUp(MockV2Pair p) internal {
        settle.rhObserve(address(p));
        for (uint256 i; i < 4; ++i) _tick(p);
    }

    // ------------------------------------------------------------------
    // acting
    // ------------------------------------------------------------------

    function _call(address who, address token, address p) internal returns (uint256) {
        vm.prank(who);
        return calls.rhCall(token, p, NOTE, NOTE_LEN, 0, true);
    }

    function _call(address who) internal returns (uint256) {
        return _call(who, address(meme), address(pair));
    }

    function _hop(address who, uint256 id) internal returns (bool) {
        vm.prank(who);
        return hops.rhHop(id);
    }

    function _points(uint256 account) internal view returns (uint256) {
        return acct.rhCallsTestPoints(account);
    }

    // ------------------------------------------------------------------
    // selectors
    // ------------------------------------------------------------------

    function callsSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](1);
        s[0] = RhCallsFacet.rhCall.selector;
    }

    function hopSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](2);
        s[0] = RhCallsHopFacet.rhHop.selector;
        s[1] = RhCallsHopFacet.rhSettleHop.selector;
    }

    function reactSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](2);
        s[0] = RhCallsReactFacet.rhHopReact.selector;
        s[1] = RhCallsReactFacet.rhHopComment.selector;
    }

    function settleSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](6);
        s[0] = RhCallsSettleFacet.rhObserve.selector;
        s[1] = RhCallsSettleFacet.rhObserveMany.selector;
        s[2] = RhCallsSettleFacet.rhSettleCall.selector;
        s[3] = RhCallsSettleFacet.rhCallsSetHoldFloors.selector;
        s[4] = RhCallsSettleFacet.rhCallsSetFactory.selector;
        s[5] = RhCallsSettleFacet.rhCallsSetFloors.selector;
    }

    function viewSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](19);
        s[0] = RhCallsViewFacet.rhCallsConfig.selector;
        s[1] = RhCallsViewFacet.rhCallsFactoryAllowed.selector;
        s[2] = RhCallsViewFacet.rhCallInfo.selector;
        s[3] = RhCallsViewFacet.rhCallCount.selector;
        s[4] = RhCallsViewFacet.rhCallOf.selector;
        s[5] = RhCallsViewFacet.rhCallsOfCount.selector;
        s[6] = RhCallsViewFacet.rhCallsOf.selector;
        s[7] = RhCallsViewFacet.rhCallAllowance.selector;
        s[8] = RhCallsViewFacet.rhHopInfo.selector;
        s[9] = RhCallsViewFacet.rhHopCount.selector;
        s[10] = RhCallsViewFacet.rhHoppers.selector;
        s[11] = RhCallsViewFacet.rhHopPayingCall.selector;
        s[12] = RhCallsViewFacet.rhHopReactions.selector;
        s[13] = RhCallsViewFacet.rhHopCommentInfo.selector;
        s[14] = RhCallsViewFacet.rhHopCommentCount.selector;
        s[15] = RhCallsViewFacet.rhHopComments.selector;
        s[16] = RhCallsViewFacet.rhPairInfo.selector;
        s[17] = RhCallsViewFacet.rhObservation.selector;
        s[18] = RhCallsViewFacet.rhCallGrade.selector;
    }

    function mockAccountsSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](13);
        s[12] = RhCallsMockAccountsFacet.rhCallsTestList.selector;
        s[0] = RhCallsMockAccountsFacet.rhCallsTestOpen.selector;
        s[1] = RhCallsMockAccountsFacet.rhCallsTestLink.selector;
        s[2] = RhCallsMockAccountsFacet.rhCallsTestSetOperator.selector;
        s[3] = RhCallsMockAccountsFacet.rhCallsTestSetReadOnly.selector;
        s[4] = RhCallsMockAccountsFacet.rhCallsTestRelayable.selector;
        s[5] = RhCallsMockAccountsFacet.rhCallsTestRelay.selector;
        s[6] = RhCallsMockAccountsFacet.rhCallsTestSetKind.selector;
        s[7] = RhCallsMockAccountsFacet.rhCallsTestPoints.selector;
        s[8] = RhCallsMockAccountsFacet.rhCallsTestRefSpent.selector;
        s[9] = RhCallsMockAccountsFacet.rhCallsTestDayCount.selector;
        s[10] = RhCallsMockAccountsFacet.rhCallsTestSetArcadeBoost.selector;
        s[11] = RhCallsMockAccountsFacet.rhCallsTestSetEarned.selector;
    }

    function mockSquadsSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](5);
        s[0] = RhCallsMockSquadsFacet.rhCallsTestSetMember.selector;
        s[1] = RhCallsMockSquadsFacet.rhCallsTestSquadXp.selector;
        s[2] = RhCallsMockSquadsFacet.rhSquadCanCall.selector;
        s[3] = RhCallsMockSquadsFacet.rhSpaceCanRead.selector;
        s[4] = RhCallsMockSquadsFacet.rhSquadCredit.selector;
    }

    function mockHooksSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](4);
        s[0] = RhCallsMockHooksFacet.rhCallsTestSeen.selector;
        s[1] = RhCallsMockHooksFacet.rhFlagAccount.selector;
        s[2] = RhCallsMockHooksFacet.rhCommunityOnCall.selector;
        s[3] = RhCallsMockHooksFacet.rhSocialModulePost.selector;
    }

    // ------------------------------------------------------------------
    // the site's hold curve, as a reference (floating point in the site;
    // the same integer steps as LibRhCalls here, written out apart)
    // ------------------------------------------------------------------

    function refAccrue(uint256 holdX, uint256 credit, uint256 entry, uint256 depthX, uint256 dt)
        internal
        pure
        returns (uint256)
    {
        if (credit <= entry) return holdX;
        uint256 capX = depthX < 50 ? depthX : 50;
        uint256 gain = (credit * 1e18) / entry - 1e18;
        if (gain > capX * 1e18) gain = capX * 1e18;
        if (dt > 30 minutes) dt = 30 minutes;
        return holdX + (dt * gain) / 1 hours;
    }

    function refOwed(uint256 holdX, uint256 bonus100) internal pure returns (uint256 o) {
        uint256 root = _sqrt(holdX * 1e18);
        o = (2 * ((holdX * root) / 1e18) * bonus100) / (100 * 1e18);
        if (o > 750_000) o = 750_000;
    }

    function _sqrt(uint256 y) internal pure returns (uint256 z) {
        if (y > 3) {
            z = y;
            uint256 x = y / 2 + 1;
            while (x < z) {
                z = x;
                x = (y / x + x) / 2;
            }
        } else if (y != 0) {
            z = 1;
        }
    }
}
