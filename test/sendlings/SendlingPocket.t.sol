// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {SendlingFixture} from "./SendlingFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {NotContractOwner, NotDelegatecalled} from "../../contracts/libraries/LibDiamond.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import {LibRhAccounts, RhNoAccount} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import {RhNotRelayable} from "../../contracts/sendrh/RhAccountsTypes.sol";
import {LibSeasons} from "../../contracts/seasons/libraries/LibSeasons.sol";
import {MockSendToken} from "../../contracts/mocks/MockSendToken.sol";
import {SendlingPocketFacet} from "../../contracts/sendlings/SendlingPocketFacet.sol";
import {SendlingPocketInit} from "../../contracts/sendlings/SendlingPocketInit.sol";
import {SendlingPocket, SendlingPocketTransferFailed} from "../../contracts/sendlings/SendlingPocket.sol";
import {SendlingPocketNotEmpty} from "../../contracts/sendlings/libraries/LibSendling.sol";
import "../../contracts/sendlings/libraries/LibSendlingPocket.sol";

/// @dev TEST ONLY. An ERC-20 that can stop moving (paused, or blacklisting a holder) or take a fee on top of
///      what it sends, the cases a pocket must survive (S5, S14).
contract PocketOddToken {
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    bool public paused;
    bool public noop; // transfers answer true and move nothing
    uint256 public feeOnTop; // burned from the sender on top of what it sends

    constructor() {
        balanceOf[msg.sender] = 1_000_000 ether;
    }

    function setPaused(bool p) external {
        paused = p;
    }

    function setFeeOnTop(uint256 f) external {
        feeOnTop = f;
    }

    function setNoop(bool n) external {
        noop = n;
    }

    function approve(address spender, uint256 v) external returns (bool) {
        allowance[msg.sender][spender] = v;
        return true;
    }

    function transfer(address to, uint256 v) external returns (bool) {
        _move(msg.sender, to, v);
        return true;
    }

    function transferFrom(address from, address to, uint256 v) external returns (bool) {
        allowance[from][msg.sender] -= v;
        _move(from, to, v);
        return true;
    }

    function _move(address from, address to, uint256 v) private {
        require(!paused, "paused");
        if (noop) return;
        balanceOf[from] -= v + feeOnTop;
        balanceOf[to] += v;
    }
}

/// @dev The Sendling's pocket (contracts/sendlings/SENDLINGPOCKET.md) on the real sendling module: ERC-20s held by
///      the SendlingPocket contract, never the diamond; books per Sendling id, so a pocket goes with its Sendling;
///      only the holding Send ID's own wallet moves it (never relayed); a fee-on-transfer token credits what
///      arrived; a short withdrawal, a non-holder, a sealed Toy Box and the module's pause are refused (withdrawals
///      stay open while paused); a Send-off waits for an empty pocket; the owner's sweep takes only what no
///      Sendling owns.
contract SendlingPocketTest is SendlingFixture, ISendlingPocketEvents {
    SendlingPocketFacet internal pk;
    MockSendToken internal token;
    address internal pocket;
    uint256 internal a; // Alice's adopted Sendling

    function setUp() public {
        setUpSendling();
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](1);
        cuts[0] = IDiamond.FacetCut(address(new SendlingPocketFacet()), ADD, pocketSelectors());
        cutIn(cuts, address(new SendlingPocketInit()), abi.encodeCall(SendlingPocketInit.initSendlingPocket, ()));
        pk = SendlingPocketFacet(diamond);
        pocket = pk.sendlingPocketConfig().pocket;
        token = new MockSendToken(1_000_000 ether, 0);
        token.transfer(alice, 1_000 ether);
        token.transfer(alice2, 1_000 ether);
        token.transfer(bob, 1_000 ether);
        a = adopt(alice, 0);
        vm.prank(alice);
        token.approve(pocket, type(uint256).max);
        vm.prank(alice2);
        token.approve(pocket, type(uint256).max);
        vm.prank(bob);
        token.approve(pocket, type(uint256).max);
    }

    function pocketSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](10);
        s[9] = SendlingPocketFacet.sendlingPocketForfeit.selector;
        s[0] = SendlingPocketFacet.sendlingPocketDeposit.selector;
        s[1] = SendlingPocketFacet.sendlingPocketWithdraw.selector;
        s[2] = SendlingPocketFacet.sendlingPocketSweepStranded.selector;
        s[3] = SendlingPocketFacet.sendlingPocketOf.selector;
        s[4] = SendlingPocketFacet.sendlingPocketBalance.selector;
        s[5] = SendlingPocketFacet.sendlingPocketTokenCount.selector;
        s[6] = SendlingPocketFacet.sendlingPocketBooks.selector;
        s[7] = SendlingPocketFacet.sendlingPocketConfig.selector;
        s[8] = SendlingPocketFacet.sendlingPocketMayUse.selector;
    }

    function deposit(address wallet, uint256 id, uint256 amount) internal returns (uint256) {
        vm.prank(wallet);
        return pk.sendlingPocketDeposit(id, address(token), amount);
    }

    // ------------------------------------------------------------------
    // the pocket contract
    // ------------------------------------------------------------------

    function test_TheInitDeploysOnePocketTheDiamondAloneMayMove() public {
        assertTrue(pocket != address(0) && pocket != diamond);
        assertEq(SendlingPocket(pocket).diamond(), diamond);
        assertEq(pk.sendlingPocketConfig().maxTokens, 16);
        vm.prank(alice);
        vm.expectRevert(SendlingPocketTransferFailed.selector);
        SendlingPocket(pocket).pull(address(token), alice, 1 ether);
        vm.expectRevert(SendlingPocketTransferFailed.selector);
        SendlingPocket(pocket).push(address(token), alice, 1);
        // run once, by delegatecall only
        SendlingPocketInit init = new SendlingPocketInit();
        vm.expectRevert(NotDelegatecalled.selector);
        init.initSendlingPocket();
        vm.expectRevert(SendlingPocketAlreadyInitialized.selector);
        cutIn(new IDiamond.FacetCut[](0), address(init), abi.encodeCall(SendlingPocketInit.initSendlingPocket, ()));
    }

    // ------------------------------------------------------------------
    // deposits and withdrawals
    // ------------------------------------------------------------------

    function test_ADepositSitsInThePocketNeverTheDiamondAndComesBack() public {
        uint256 before = token.balanceOf(alice);
        vm.expectEmit(true, true, true, true, diamond);
        emit SendlingPocketDeposited(a, address(token), alice, 40 ether);
        assertEq(deposit(alice, a, 40 ether), 40 ether);
        assertEq(pk.sendlingPocketBalance(a, address(token)), 40 ether);
        assertEq(token.balanceOf(pocket), 40 ether);
        assertEq(token.balanceOf(diamond), 0, "the diamond never holds it");
        SendlingPocketBalance[] memory list = pk.sendlingPocketOf(a);
        assertEq(list.length, 1);
        assertEq(list[0].token, address(token));
        assertEq(list[0].amount, 40 ether);
        (uint256 booked, uint256 held) = pk.sendlingPocketBooks(address(token));
        assertEq(booked, 40 ether);
        assertEq(held, 40 ether);
        vm.prank(alice);
        assertEq(pk.sendlingPocketWithdraw(a, address(token), 15 ether), 15 ether);
        assertEq(pk.sendlingPocketBalance(a, address(token)), 25 ether);
        assertEq(token.balanceOf(alice), before - 25 ether);
        vm.prank(alice);
        pk.sendlingPocketWithdraw(a, address(token), 25 ether);
        assertEq(pk.sendlingPocketTokenCount(a), 0, "emptied: the token leaves the list");
        assertEq(pk.sendlingPocketOf(a).length, 0);
    }

    function test_AFeeOnTransferTokenCreditsOnlyWhatThePocketGained() public {
        token.setFees(0, 0, 1_000); // 10% on a plain transfer
        assertEq(deposit(alice, a, 50 ether), 45 ether);
        assertEq(pk.sendlingPocketBalance(a, address(token)), 45 ether);
        assertEq(token.balanceOf(pocket), 45 ether);
        // the way out pays the fee too: what left the pocket is what the books take off
        uint256 before = token.balanceOf(alice);
        vm.prank(alice);
        assertEq(pk.sendlingPocketWithdraw(a, address(token), 45 ether), 45 ether);
        assertEq(pk.sendlingPocketBalance(a, address(token)), 0);
        assertEq(token.balanceOf(alice) - before, 40.5 ether, "the token's own fee, never the pocket's");
    }

    function test_AShortWithdrawalAndNothingAreRefused() public {
        deposit(alice, a, 10 ether);
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(SendlingPocketShort.selector, address(token), 10 ether, 11 ether));
        pk.sendlingPocketWithdraw(a, address(token), 11 ether);
        vm.expectRevert(abi.encodeWithSelector(SendlingPocketShort.selector, address(0xBEEF), 0, 1));
        pk.sendlingPocketWithdraw(a, address(0xBEEF), 1);
        vm.expectRevert(abi.encodeWithSelector(SendlingPocketShort.selector, address(token), 10 ether, 0));
        pk.sendlingPocketWithdraw(a, address(token), 0);
        vm.expectRevert(SendlingPocketEmpty.selector);
        pk.sendlingPocketDeposit(a, address(token), 0);
        vm.stopPrank();
    }

    function test_ATokenThePocketMustNeverHoldIsRefused() public {
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(SendlingPocketBadToken.selector, address(0)));
        pk.sendlingPocketDeposit(a, address(0), 1);
        vm.expectRevert(abi.encodeWithSelector(SendlingPocketBadToken.selector, pocket));
        pk.sendlingPocketDeposit(a, pocket, 1);
        vm.expectRevert(abi.encodeWithSelector(SendlingPocketBadToken.selector, diamond));
        pk.sendlingPocketDeposit(a, diamond, 1);
        vm.stopPrank();
    }

    // ------------------------------------------------------------------
    // who may: the holding Send ID's own wallet
    // ------------------------------------------------------------------

    function test_OnlyTheHoldingSendIdMovesThePocket() public {
        deposit(alice, a, 10 ether);
        vm.startPrank(bob);
        vm.expectRevert(abi.encodeWithSelector(SendlingPocketNotHolder.selector, a, bobId));
        pk.sendlingPocketDeposit(a, address(token), 1 ether);
        vm.expectRevert(abi.encodeWithSelector(SendlingPocketNotHolder.selector, a, bobId));
        pk.sendlingPocketWithdraw(a, address(token), 1 ether);
        vm.stopPrank();
        // a wallet with no Send ID
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(RhNoAccount.selector, stranger));
        pk.sendlingPocketDeposit(a, address(token), 1 ether);
        // Alice's other wallet may: it deposits from itself, and a withdrawal goes to the wallet holding the Sendling
        deposit(alice2, a, 5 ether);
        uint256 before = token.balanceOf(alice);
        vm.prank(alice2);
        pk.sendlingPocketWithdraw(a, address(token), 15 ether);
        assertEq(token.balanceOf(alice) - before, 15 ether, "to the holder");
        assertTrue(pk.sendlingPocketMayUse(a, aliceId));
        assertFalse(pk.sendlingPocketMayUse(a, bobId));
    }

    function test_ASealedToyBoxHasNoPocket() public {
        uint256 box = claim(bob); // sealed, not adopted
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(SendlingPocketNotASendling.selector, box));
        pk.sendlingPocketDeposit(box, address(token), 1 ether);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(SendlingPocketNotASendling.selector, 12345));
        pk.sendlingPocketDeposit(12345, address(token), 1 ether);
        assertFalse(pk.sendlingPocketMayUse(box, bobId));
    }

    function test_ThePocketGoesWithItsSendlingAndThePreviousHolderLosesIt() public {
        deposit(alice, a, 30 ether);
        vm.prank(alice);
        ledger.transfer(bob, a, 1); // sold or given: the Sendling and everything in its pocket
        assertEq(pk.sendlingPocketBalance(a, address(token)), 30 ether);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SendlingPocketNotHolder.selector, a, aliceId));
        pk.sendlingPocketWithdraw(a, address(token), 1 ether);
        uint256 before = token.balanceOf(bob);
        vm.prank(bob);
        pk.sendlingPocketWithdraw(a, address(token), 30 ether);
        assertEq(token.balanceOf(bob) - before, 30 ether);
    }

    function test_InAnEscrowNobodyReachesThePocket() public {
        deposit(alice, a, 10 ether);
        address somewhere = LibLedger.escrow("sendlings.rental");
        vm.prank(alice);
        ledger.transfer(somewhere, a, 1); // listed or rented out: its holder is an escrow, no Send ID's
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SendlingPocketNotHolder.selector, a, aliceId));
        pk.sendlingPocketWithdraw(a, address(token), 1 ether);
    }

    function test_FromTheVaultAWithdrawalGoesToTheCallingWalletOfTheSameSendId() public {
        deposit(alice, a, 10 ether);
        vm.prank(alice);
        ledger.transfer(LibSeasons.vaultOf(aliceId), a, 1);
        uint256 before = token.balanceOf(alice2);
        vm.prank(alice2);
        pk.sendlingPocketWithdraw(a, address(token), 10 ether);
        assertEq(token.balanceOf(alice2) - before, 10 ether, "never to the keyless vault");
    }

    function test_NeitherMoveIsEverRelayed() public {
        deposit(alice, a, 10 ether);
        bytes memory dep = abi.encodeCall(SendlingPocketFacet.sendlingPocketDeposit, (a, address(token), 1 ether));
        bytes memory out = abi.encodeCall(SendlingPocketFacet.sendlingPocketWithdraw, (a, address(token), 1 ether));
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhNotRelayable.selector, SendlingPocketFacet.sendlingPocketDeposit.selector));
        acc.rhRelay(aliceId, dep);
        // and marked relayable by mistake, the wallet-only check still refuses the relay's diamond sender
        slt.slTestForceRelayable(SendlingPocketFacet.sendlingPocketWithdraw.selector, true);
        vm.prank(operator);
        vm.expectRevert(LibRhAccounts.RhWalletOnly.selector);
        acc.rhRelay(aliceId, out);
        assertEq(pk.sendlingPocketBalance(a, address(token)), 10 ether);
    }

    // ------------------------------------------------------------------
    // caps, the pause, Send Power, the Send-off and the owner's sweep
    // ------------------------------------------------------------------

    function test_APocketHoldsAtMostSixteenTokens() public {
        for (uint256 i; i < 16; ++i) {
            MockSendToken t = new MockSendToken(100 ether, 0);
            t.transfer(alice, 1 ether);
            vm.startPrank(alice);
            t.approve(pocket, 1 ether);
            pk.sendlingPocketDeposit(a, address(t), 1 ether);
            vm.stopPrank();
        }
        assertEq(pk.sendlingPocketTokenCount(a), 16);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SendlingPocketFull.selector, a, 16));
        pk.sendlingPocketDeposit(a, address(token), 1 ether);
    }

    function test_ThePauseStopsDepositsButNeverWithdrawals() public {
        deposit(alice, a, 10 ether);
        admin.adminSetPaused(LibSendlingPocket.MODULE, true);
        assertTrue(pk.sendlingPocketConfig().paused);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, LibSendlingPocket.MODULE));
        pk.sendlingPocketDeposit(a, address(token), 1 ether);
        vm.prank(alice);
        pk.sendlingPocketWithdraw(a, address(token), 10 ether);
        assertEq(pk.sendlingPocketBalance(a, address(token)), 0, "nothing trapped by a pause");
        // a read-only Send ID still takes its tokens out
        admin.adminSetPaused(LibSendlingPocket.MODULE, false);
        deposit(alice, a, 5 ether);
        slt.slTestSetReadOnly(aliceId, uint64(block.timestamp + 1 days));
        vm.prank(alice);
        pk.sendlingPocketWithdraw(a, address(token), 5 ether);
    }

    function test_ADepositEarnsSendPowerOnceADay() public {
        uint256 p = sp(aliceId);
        deposit(alice, a, 1 ether);
        assertGt(sp(aliceId), p, "the first deposit of the day earns");
        p = sp(aliceId);
        deposit(alice, a, 1 ether);
        assertEq(sp(aliceId), p, "the second earns nothing");
    }

    function test_ASendOffWaitsForAnEmptyPocket() public {
        uint256 b = adoptBought(alice, 1);
        vm.prank(alice);
        token.approve(pocket, type(uint256).max);
        deposit(alice, b, 3 ether);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SendlingPocketNotEmpty.selector, b, 1));
        fuel.sendlingSendOff(b, a);
        vm.prank(alice);
        pk.sendlingPocketWithdraw(b, address(token), 3 ether);
        vm.prank(alice);
        fuel.sendlingSendOff(b, a);
        assertEq(ledger.ledgerOwnerOf(b), address(0), "burned, its pocket empty");
    }

    /// @dev S5: before the fix a token that stopped moving (paused, or blacklisting the pocket) pinned the
    ///      Sendling's pocket for good, so it could never be sent off. The holder now forfeits that token: it leaves
    ///      the Sendling's books (stranded in the pocket, for the owner's sweep) and the Send-off goes ahead.
    function test_S5_TheHolderForfeitsAStuckTokenAndTheSendOffGoesAhead() public {
        PocketOddToken odd = new PocketOddToken();
        odd.transfer(alice, 10 ether);
        uint256 b = adoptBought(alice, 1);
        vm.startPrank(alice);
        odd.approve(pocket, type(uint256).max);
        pk.sendlingPocketDeposit(b, address(odd), 4 ether);
        vm.stopPrank();
        odd.setPaused(true);
        vm.prank(alice);
        vm.expectRevert(SendlingPocketTransferFailed.selector);
        pk.sendlingPocketWithdraw(b, address(odd), 4 ether);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SendlingPocketNotEmpty.selector, b, 1));
        fuel.sendlingSendOff(b, a);

        // only the holder, only its own wallet (never relayed), and open while the module is paused
        vm.prank(bob);
        vm.expectRevert();
        pk.sendlingPocketForfeit(b, address(odd));
        slt.slTestForceRelayable(SendlingPocketFacet.sendlingPocketForfeit.selector, true);
        vm.prank(operator);
        vm.expectRevert(LibRhAccounts.RhWalletOnly.selector);
        acc.rhRelay(aliceId, abi.encodeCall(SendlingPocketFacet.sendlingPocketForfeit, (b, address(odd))));
        admin.adminSetPaused(LibSendlingPocket.MODULE, true);
        vm.expectEmit(true, true, true, true, diamond);
        emit SendlingPocketForfeited(b, address(odd), aliceId, 4 ether);
        vm.prank(alice);
        assertEq(pk.sendlingPocketForfeit(b, address(odd)), 4 ether);
        assertEq(pk.sendlingPocketBalance(b, address(odd)), 0);
        assertEq(pk.sendlingPocketTokenCount(b), 0);
        vm.prank(alice);
        vm.expectRevert(SendlingPocketEmpty.selector);
        pk.sendlingPocketForfeit(b, address(odd));
        admin.adminSetPaused(LibSendlingPocket.MODULE, false);
        vm.prank(alice);
        fuel.sendlingSendOff(b, a);
        assertEq(ledger.ledgerOwnerOf(b), address(0), "sent off");

        // the forfeited tokens are stranded: the owner sweeps them once the token moves again
        odd.setPaused(false);
        assertEq(pk.sendlingPocketSweepStranded(address(odd), 0), 4 ether);
        assertEq(odd.balanceOf(treasury), 4 ether);
    }

    /// @dev #13 (S5's missing cases): a seller plants a token that later stops moving and passes the Sendling on (to a
    ///      wallet, and to a vault): the new holder forfeits it and sends the Sendling off.
    function test_13_ABuyerForfeitsATokenTheSellerPlanted() public {
        for (uint256 viaVault; viaVault < 2; ++viaVault) {
            PocketOddToken odd = new PocketOddToken();
            odd.transfer(alice, 10 ether);
            uint256 s = adoptBought(alice, 1);
            vm.startPrank(alice);
            odd.approve(pocket, type(uint256).max);
            pk.sendlingPocketDeposit(s, address(odd), 4 ether);
            ledger.transfer(viaVault == 0 ? bob : LibSeasons.vaultOf(bobId), s, 1);
            vm.stopPrank();
            odd.setPaused(true);
            uint256 heir = adoptBought(bob, 0);
            vm.prank(bob);
            vm.expectRevert(abi.encodeWithSelector(SendlingPocketNotEmpty.selector, s, 1));
            fuel.sendlingSendOff(s, heir);
            vm.prank(bob);
            assertEq(pk.sendlingPocketForfeit(s, address(odd)), 4 ether, "the new holder forfeits");
            vm.prank(bob);
            fuel.sendlingSendOff(s, heir);
            assertEq(ledger.ledgerOwnerOf(s), address(0), "sent off");
        }
    }

    /// @dev #13: a token that answers true and moves nothing: the withdrawal books what really left (nothing), so
    ///      the entry stays and the Send-off waits; forfeit clears it.
    function test_13_ATokenThatMovesNothingIsForfeited() public {
        PocketOddToken odd = new PocketOddToken();
        odd.transfer(alice, 10 ether);
        uint256 s = adoptBought(alice, 1);
        vm.startPrank(alice);
        odd.approve(pocket, type(uint256).max);
        pk.sendlingPocketDeposit(s, address(odd), 4 ether);
        vm.stopPrank();
        odd.setNoop(true);
        vm.prank(alice);
        assertEq(pk.sendlingPocketWithdraw(s, address(odd), 4 ether), 0, "nothing left the pocket");
        assertEq(pk.sendlingPocketBalance(s, address(odd)), 4 ether, "the books stay");
        assertEq(pk.sendlingPocketTokenCount(s), 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SendlingPocketNotEmpty.selector, s, 1));
        fuel.sendlingSendOff(s, a);
        vm.prank(alice);
        pk.sendlingPocketForfeit(s, address(odd));
        assertEq(pk.sendlingPocketTokenCount(s), 0);
        vm.prank(alice);
        fuel.sendlingSendOff(s, a);
    }

    /// @dev #57: a forfeited residue of a token that takes a fee on top of every transfer could never be swept (the
    ///      sweep always asked for the whole stranded amount, which the fee then overdrew). The owner now asks for
    ///      less (stranded minus the fee); the books stay whole either way.
    function test_57_AFeeOnTopResidueIsSweptByAskingLess() public {
        PocketOddToken odd = new PocketOddToken();
        odd.transfer(alice, 10 ether);
        vm.startPrank(alice);
        odd.approve(pocket, type(uint256).max);
        pk.sendlingPocketDeposit(a, address(odd), 5 ether); // Alice's Sendling keeps this
        vm.stopPrank();
        odd.transfer(pocket, 3 ether); // stranded
        odd.setFeeOnTop(1 ether);
        vm.expectRevert(abi.encodeWithSelector(SendlingPocketSweepTookShare.selector, address(odd), 3 ether, 4 ether));
        pk.sendlingPocketSweepStranded(address(odd), 0); // all 3: the fee would come out of Alice's share
        assertEq(pk.sendlingPocketSweepStranded(address(odd), 2 ether), 2 ether, "2 to the treasury, 1 burned as the fee");
        assertEq(odd.balanceOf(treasury), 2 ether);
        assertEq(odd.balanceOf(pocket), 5 ether, "Alice's share stays whole");
        vm.expectRevert(abi.encodeWithSelector(SendlingPocketNothingStranded.selector, address(odd)));
        pk.sendlingPocketSweepStranded(address(odd), 0);
    }

    /// @dev S14: before the fix the sweep ignored what the push really took, so a token charging a fee on top took
    ///      a Sendling's share with the stranded amount (its last withdrawal then failed and pinned the Send-off).
    function test_S14_TheSweepRefusesATokenThatTakesMoreThanTheStrandedAmount() public {
        PocketOddToken odd = new PocketOddToken();
        odd.transfer(alice, 10 ether);
        vm.startPrank(alice);
        odd.approve(pocket, type(uint256).max);
        pk.sendlingPocketDeposit(a, address(odd), 5 ether);
        vm.stopPrank();
        odd.transfer(pocket, 2 ether); // stranded
        odd.setFeeOnTop(1 ether);
        vm.expectRevert(abi.encodeWithSelector(SendlingPocketSweepTookShare.selector, address(odd), 2 ether, 3 ether));
        pk.sendlingPocketSweepStranded(address(odd), 0);
        assertEq(odd.balanceOf(pocket), 7 ether, "Alice's share stays whole");
        odd.setFeeOnTop(0);
        assertEq(pk.sendlingPocketSweepStranded(address(odd), 0), 2 ether);
        assertEq(odd.balanceOf(pocket), 5 ether);
    }

    function test_TheOwnerSweepsOnlyWhatNoSendlingOwns() public {
        deposit(alice, a, 20 ether);
        token.transfer(pocket, 7 ether); // sent to the pocket contract directly, never deposited
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        pk.sendlingPocketSweepStranded(address(token), 0);
        vm.expectEmit(true, true, true, true, diamond);
        emit SendlingPocketStrandedSwept(address(token), treasury, 7 ether);
        assertEq(pk.sendlingPocketSweepStranded(address(token), 0), 7 ether);
        assertEq(token.balanceOf(treasury), 7 ether);
        assertEq(token.balanceOf(pocket), 20 ether, "Alice's Sendling keeps its share");
        vm.expectRevert(abi.encodeWithSelector(SendlingPocketNothingStranded.selector, address(token)));
        pk.sendlingPocketSweepStranded(address(token), 0);
    }
}
