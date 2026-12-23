// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {SendFixture} from "./base/SendFixture.sol";
import {IDiamond} from "../contracts/interfaces/IDiamond.sol";
import {IERC165} from "../contracts/interfaces/IERC165.sol";
import {IERC6909} from "../contracts/interfaces/IERC6909.sol";
import {
    LedgerFacet,
    LedgerEthTransferFailed,
    LedgerSendTransferFailed,
    LedgerNothingReceived,
    LedgerTransferToDiamond
} from "../contracts/ledger/LedgerFacet.sol";
import {
    LibLedger,
    LedgerInsufficientBalance,
    LedgerInsufficientAllowance,
    LedgerZeroAddress,
    LedgerUniqueAmount,
    LedgerUniqueExists
} from "../contracts/ledger/LibLedger.sol";
import {
    LedgerInit,
    LedgerAlreadyInitialized,
    LedgerSendTokenHasNoCode
} from "../contracts/upgradeInitializers/LedgerInit.sol";
import {MockSendToken} from "../contracts/mocks/MockSendToken.sol";
import {Send, SendArgs} from "../contracts/Send.sol";
import {NotContractOwner} from "../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../contracts/libraries/LibGuard.sol";

/// @dev Withdraws ledger ETH and tries to withdraw again from `receive`.
contract ReentrantWithdrawer {
    LedgerFacet internal immutable ledger;
    bool internal reentered;

    constructor(address diamond) {
        ledger = LedgerFacet(diamond);
    }

    function deposit() external payable {
        ledger.ledgerDepositEth{value: msg.value}();
    }

    function withdraw(uint256 amount) external {
        ledger.ledgerWithdrawEth(amount);
    }

    receive() external payable {
        if (!reentered) {
            reentered = true;
            ledger.ledgerWithdrawEth(msg.value);
        }
    }
}

/// @dev Test-only facet: a payable module entry point that credits
///      `msg.value` the way every module does.
contract LedgerWrapProbeFacet {
    function ledgerProbeWrap() external payable {
        LibLedger.wrapValue();
    }
}

/// @dev Test-only facet: a module's own move into and out of the diamond's account, the scratch account
///      CurveFacet, HarvestFacet and AggregatorFacet use inside a call (LibLedger.move, never `transfer`).
contract LedgerScratchProbeFacet {
    function ledgerProbeScratch(uint256 id, uint256 amount) external {
        LibLedger.move(msg.sender, address(this), id, amount);
        LibLedger.move(address(this), msg.sender, id, amount);
    }
}

contract LedgerTest is SendFixture {
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");

    uint256 internal constant SEND = LibLedger.SEND;
    uint256 internal constant ETH = LibLedger.ETH;

    function setUp() public {
        setUpSend();
    }

    function test_InitFixesTheSendTokenAndMintsNothing() public view {
        (address token, uint256 held) = ledger.ledgerSendToken();
        assertEq(token, address(sendToken));
        assertEq(held, 0);
        assertEq(ledger.totalSupply(SEND), 0, "the diamond mints no SEND");
        assertEq(ledger.name(SEND), "Send");
        assertEq(ledger.symbol(SEND), "SEND");
        assertEq(ledger.decimals(SEND), 18);
        assertEq(ledger.symbol(ETH), "ETH");
    }

    function test_InitAdvertisesERC6909() public view {
        assertTrue(IERC165(diamond).supportsInterface(0x0f632fb3));
        bytes4 id = IERC6909.balanceOf.selector ^ IERC6909.allowance.selector ^ IERC6909.isOperator.selector
            ^ IERC6909.transfer.selector ^ IERC6909.transferFrom.selector ^ IERC6909.approve.selector
            ^ IERC6909.setOperator.selector;
        assertEq(bytes32(id), bytes32(bytes4(0x0f632fb3)));
    }

    function test_InitRunsOnlyOnce() public {
        LedgerInit again = new LedgerInit();
        vm.expectRevert(LedgerAlreadyInitialized.selector);
        cutter.diamondCut(new IDiamond.FacetCut[](0), address(again), abi.encodeCall(LedgerInit.initLedger, (address(sendToken))));
    }

    function test_InitRefusesASendTokenWithoutCode() public {
        LedgerInit init = new LedgerInit();
        IDiamond.FacetCut[] memory none = new IDiamond.FacetCut[](0);
        vm.expectRevert(abi.encodeWithSelector(LedgerSendTokenHasNoCode.selector, alice));
        new Send(none, SendArgs(owner, address(init), abi.encodeCall(LedgerInit.initLedger, (alice))));
    }

    function test_SendDepositAndWithdrawAreBackedOneToOne() public {
        sendToken.transfer(alice, 100 ether);
        vm.startPrank(alice);
        sendToken.approve(diamond, 60 ether);
        vm.expectEmit(true, true, true, true, diamond);
        emit LedgerFacet.LedgerSendDeposited(alice, 60 ether);
        ledger.ledgerDepositSend(60 ether);
        assertEq(bal(alice, SEND), 60 ether);
        assertEq(sendToken.balanceOf(diamond), 60 ether);

        ledger.ledgerWithdrawSend(25 ether);
        vm.stopPrank();
        assertEq(bal(alice, SEND), 35 ether);
        assertEq(sendToken.balanceOf(alice), 65 ether);
        (, uint256 held) = ledger.ledgerSendToken();
        assertEq(held, 35 ether);
        assertEq(ledger.totalSupply(SEND), held, "every ledger SEND is backed");
    }

    function test_SendDepositCreditsWhatArrivesWhenTheTokenIsTaxed() public {
        // a 1% transfer tax, like a taxed memecoin
        MockSendToken taxed = new MockSendToken(1_000_000 ether, 100);
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](1);
        cuts[0] = IDiamond.FacetCut(address(new LedgerFacet()), ADD, ledgerSelectors());
        Send d = new Send(cuts, SendArgs(owner, address(new LedgerInit()), abi.encodeCall(LedgerInit.initLedger, (address(taxed)))));
        taxed.approve(address(d), 100 ether);
        LedgerFacet(address(d)).ledgerDepositSend(100 ether);
        assertEq(LedgerFacet(address(d)).balanceOf(owner, SEND), 99 ether, "credited the 99 that arrived, not 100");
        (, uint256 held) = LedgerFacet(address(d)).ledgerSendToken();
        assertEq(held, 99 ether);
    }

    /// @dev A diamond whose $SEND is a taxed stand-in shaped like the real
    ///      token (SEND_IT on Robinhood Chain): `bps` on every transfer type.
    function _taxedDiamond(uint256 bps) internal returns (LedgerFacet l, MockSendToken taxed) {
        taxed = new MockSendToken(1_000_000 ether, bps);
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](1);
        cuts[0] = IDiamond.FacetCut(address(new LedgerFacet()), ADD, ledgerSelectors());
        Send d = new Send(cuts, SendArgs(owner, address(new LedgerInit()), abi.encodeCall(LedgerInit.initLedger, (address(taxed)))));
        l = LedgerFacet(address(d));
    }

    /// @dev The real $SEND takes its fee out of a withdrawal too: the preview
    ///      says what arrives, the call returns it, and the ledger stays backed.
    function test_SendWithdrawalPaysTheTokenFeeAndThePreviewSaysSo() public {
        (LedgerFacet l, MockSendToken taxed) = _taxedDiamond(100);
        taxed.approve(address(l), 100 ether);
        (uint256 inFee, uint256 inArrives) = l.ledgerDepositSendPreview(owner, 100 ether);
        assertEq(inFee, 1 ether);
        assertEq(l.ledgerDepositSend(100 ether), inArrives);
        (uint256 fee, uint256 arrives) = l.ledgerWithdrawSendPreview(owner, 50 ether);
        assertEq(fee, 0.5 ether);
        uint256 before = taxed.balanceOf(owner);
        assertEq(l.ledgerWithdrawSend(50 ether), arrives);
        assertEq(taxed.balanceOf(owner) - before, 49.5 ether);
        (, uint256 held) = l.ledgerSendToken();
        assertEq(held, taxed.balanceOf(address(l)), "the ledger's SEND is what the diamond holds");
        assertEq(l.totalSupply(SEND), held);
    }

    /// @dev Once the token's owner exempts the diamond, $SEND moves in and out
    ///      at par; a transfer to an address the token flags as an AMM pays
    ///      the sell rate.
    function test_SendPreviewsFollowTheTokensExemptionsAndRates() public {
        (LedgerFacet l, MockSendToken taxed) = _taxedDiamond(100);
        taxed.setFees(0, 300, 100);
        address pool = makeAddr("pool");
        taxed.setAMM(pool, true);
        (uint256 sellFee,) = l.ledgerWithdrawSendPreview(pool, 100 ether);
        assertEq(sellFee, 3 ether, "to an AMM: the sell rate");
        taxed.excludeFromFees(address(l), true);
        (uint256 fee, uint256 arrives) = l.ledgerWithdrawSendPreview(owner, 100 ether);
        assertEq(fee, 0);
        assertEq(arrives, 100 ether);
        taxed.approve(address(l), 100 ether);
        assertEq(l.ledgerDepositSend(100 ether), 100 ether, "an exempt diamond receives in full");
    }

    /// @dev A token without the fee getters (the plain stand-in) previews no fee.
    function test_SendPreviewIsFeeFreeForAPlainToken() public view {
        (uint256 fee, uint256 arrives) = ledger.ledgerWithdrawSendPreview(alice, 10 ether);
        assertEq(fee, 0);
        assertEq(arrives, 10 ether);
    }

    /// @dev The real token's owner can blacklist an address. A blacklisted
    ///      player's withdrawal reverts, but its ledger SEND is not stuck: it
    ///      moves inside the ledger to another address and leaves from there.
    function test_ABlacklistedPlayerWithdrawsThroughAnotherAddress() public {
        (LedgerFacet l, MockSendToken taxed) = _taxedDiamond(0);
        taxed.transfer(alice, 100 ether);
        vm.startPrank(alice);
        taxed.approve(address(l), 100 ether);
        l.ledgerDepositSend(100 ether);
        vm.stopPrank();
        taxed.blacklist(alice, true);
        vm.prank(alice);
        vm.expectRevert(LedgerSendTransferFailed.selector);
        l.ledgerWithdrawSend(100 ether);
        vm.prank(alice);
        l.transfer(bob, SEND, 100 ether);
        vm.prank(bob);
        assertEq(l.ledgerWithdrawSend(100 ether), 100 ether);
        assertEq(taxed.balanceOf(bob), 100 ether);
    }

    function test_SendDepositNeedsAnApprovalAndFailsCleanly() public {
        sendToken.transfer(alice, 10 ether);
        vm.prank(alice);
        vm.expectRevert(LedgerSendTransferFailed.selector);
        ledger.ledgerDepositSend(10 ether);

        vm.prank(alice);
        vm.expectRevert(LedgerNothingReceived.selector);
        ledger.ledgerDepositSend(0);
    }

    function test_SendWithdrawCannotExceedTheBalance() public {
        giveSend(alice, 5 ether);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientBalance.selector, alice, SEND, 5 ether, 6 ether));
        ledger.ledgerWithdrawSend(6 ether);
    }

    function test_TransferMovesBalanceAndEmits() public {
        giveSend(owner, 5 ether);
        vm.expectEmit(true, true, true, true, diamond);
        emit IERC6909.Transfer(owner, owner, alice, SEND, 5 ether);
        assertTrue(ledger.transfer(alice, SEND, 5 ether));
        assertEq(bal(alice, SEND), 5 ether);

        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientBalance.selector, alice, SEND, 5 ether, 6 ether));
        ledger.transfer(bob, SEND, 6 ether);

        vm.expectRevert(LedgerZeroAddress.selector);
        ledger.transfer(address(0), SEND, 0);
    }

    /// @dev The audit of 2026-12-08 (LOW): a transfer that named the diamond itself moved the balance to an
    ///      account nobody signs for. Both ERC-6909 moves now refuse that receiver; a module's own moves
    ///      through the diamond's account (LibLedger.move) are untouched.
    function test_TransferToTheDiamondItselfIsRefused() public {
        address carol = makeAddr("carol");
        giveSend(alice, 10 ether);
        // transfer: refused whatever the amount, nothing moves, nothing is stranded
        vm.prank(alice);
        vm.expectRevert(LedgerTransferToDiamond.selector);
        ledger.transfer(diamond, SEND, 4 ether);
        vm.prank(alice);
        vm.expectRevert(LedgerTransferToDiamond.selector);
        ledger.transfer(diamond, SEND, 0);
        // transferFrom: refused before the allowance is touched, by a spender and by an operator alike
        vm.prank(alice);
        ledger.approve(bob, SEND, 3 ether);
        vm.prank(bob);
        vm.expectRevert(LedgerTransferToDiamond.selector);
        ledger.transferFrom(alice, diamond, SEND, 2 ether);
        assertEq(ledger.allowance(alice, bob, SEND), 3 ether, "a refused move spends no allowance");
        vm.prank(alice);
        ledger.setOperator(carol, true);
        vm.prank(carol);
        vm.expectRevert(LedgerTransferToDiamond.selector);
        ledger.transferFrom(alice, diamond, SEND, 2 ether);
        assertEq(bal(alice, SEND), 10 ether);
        assertEq(bal(diamond, SEND), 0);

        // the normal path: any other receiver, by both functions
        vm.prank(alice);
        assertTrue(ledger.transfer(bob, SEND, 4 ether));
        vm.prank(bob);
        assertTrue(ledger.transferFrom(alice, carol, SEND, 2 ether));
        assertEq(bal(alice, SEND), 4 ether);
        assertEq(bal(bob, SEND), 4 ether);
        assertEq(bal(carol, SEND), 2 ether);
        assertEq(ledger.allowance(alice, bob, SEND), 1 ether);

        // a module's move through the diamond's own account still works (it never goes through `transfer`)
        bytes4[] memory sel = new bytes4[](1);
        sel[0] = LedgerScratchProbeFacet.ledgerProbeScratch.selector;
        cutIn(address(new LedgerScratchProbeFacet()), sel, address(0), "");
        vm.prank(alice);
        LedgerScratchProbeFacet(diamond).ledgerProbeScratch(SEND, 4 ether);
        assertEq(bal(alice, SEND), 4 ether);
        assertEq(bal(diamond, SEND), 0);
    }

    function test_TransferFromNeedsAnAllowanceOrOperator() public {
        giveSend(alice, 10 ether);

        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientAllowance.selector, alice, bob, SEND, 0, 1 ether));
        ledger.transferFrom(alice, bob, SEND, 1 ether);

        vm.prank(alice);
        ledger.approve(bob, SEND, 3 ether);
        vm.prank(bob);
        ledger.transferFrom(alice, bob, SEND, 2 ether);
        assertEq(ledger.allowance(alice, bob, SEND), 1 ether, "allowance spent");

        vm.prank(alice);
        ledger.setOperator(bob, true);
        assertTrue(ledger.isOperator(alice, bob));
        vm.prank(bob);
        ledger.transferFrom(alice, bob, SEND, 8 ether);
        assertEq(bal(bob, SEND), 10 ether);
        assertEq(ledger.allowance(alice, bob, SEND), 1 ether, "operator transfers leave allowances alone");
    }

    function test_MaxAllowanceNeverDecreases() public {
        giveSend(alice, 10 ether);
        vm.prank(alice);
        ledger.approve(bob, SEND, type(uint256).max);
        vm.prank(bob);
        ledger.transferFrom(alice, bob, SEND, 4 ether);
        assertEq(ledger.allowance(alice, bob, SEND), type(uint256).max);
    }

    function test_UniqueIdsExistOnceAndTrackTheirHolder() public {
        uint256 hero = LibLedger.makeId(LibLedger.KIND_HERO, 7);
        assertTrue(LibLedger.isUnique(hero));
        mintTo(alice, hero, 1);
        assertEq(ledger.ledgerOwnerOf(hero), alice);
        assertEq(ledger.decimals(hero), 0);
        assertEq(ledger.name(hero), "Hero");
        assertEq(ledger.ledgerKindOf(hero), LibLedger.KIND_HERO);

        vm.expectRevert(abi.encodeWithSelector(LedgerUniqueExists.selector, hero));
        mintTo(bob, hero, 1);
        uint256 hero2 = LibLedger.makeId(LibLedger.KIND_HERO, 8);
        vm.expectRevert(abi.encodeWithSelector(LedgerUniqueAmount.selector, hero2, 2));
        mintTo(bob, hero2, 2);

        vm.prank(alice);
        ledger.transfer(bob, hero, 1);
        assertEq(ledger.ledgerOwnerOf(hero), bob);
    }

    /// @dev Regression (R4 review): a 0-amount transferFrom of someone else's
    ///      unique id needed no allowance and logged Transfer(holder -> anyone),
    ///      which ERC-721-style indexers read as a change of owner.
    function test_RegressionUniqueIdsMoveInAmountsOfExactlyOne() public {
        uint256 hero = LibLedger.makeId(LibLedger.KIND_HERO, 7);
        mintTo(alice, hero, 1);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(LedgerUniqueAmount.selector, hero, 0));
        ledger.transferFrom(alice, bob, hero, 0);
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(LedgerUniqueAmount.selector, hero, 0));
        ledger.transfer(bob, hero, 0);
        vm.expectRevert(abi.encodeWithSelector(LedgerUniqueAmount.selector, hero, 2));
        ledger.transfer(bob, hero, 2);
        ledger.transfer(alice, hero, 1); // a self-transfer of 1 is fine
        vm.stopPrank();
        assertEq(ledger.ledgerOwnerOf(hero), alice);
        // fungible ids keep 0-amount moves
        vm.prank(bob);
        ledger.transfer(alice, SEND, 0);
    }

    /// @dev Regression (R4 review): pausing the ledger stopped ledgerDepositEth
    ///      only; every payable module entry point still minted ledger ETH
    ///      through LibLedger.wrapValue().
    function test_RegressionAPausedLedgerRefusesEthThroughModules() public {
        bytes4[] memory sel = new bytes4[](1);
        sel[0] = LedgerWrapProbeFacet.ledgerProbeWrap.selector;
        cutIn(address(new LedgerWrapProbeFacet()), sel, address(0), "");
        LedgerWrapProbeFacet probe = LedgerWrapProbeFacet(diamond);
        admin.adminSetPaused("ledger", true);
        vm.deal(bob, 2 ether);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, bytes32("ledger")));
        probe.ledgerProbeWrap{value: 1 ether}();
        vm.prank(bob);
        probe.ledgerProbeWrap(); // no ETH attached: nothing to refuse
        admin.adminSetPaused("ledger", false);
        vm.prank(bob);
        probe.ledgerProbeWrap{value: 1 ether}();
        assertEq(bal(bob, ETH), 1 ether);
    }

    function test_OnlyEthAndSendAreCurrencies() public pure {
        assertTrue(LibLedger.isCurrency(LibLedger.ETH));
        assertTrue(LibLedger.isCurrency(LibLedger.SEND));
        assertFalse(LibLedger.isCurrency(3));
        assertFalse(LibLedger.isCurrency(LibLedger.makeId(LibLedger.KIND_LP, 1)));
    }

    function test_EscrowAccountsAreDistinctPerModule() public view {
        address a = ledger.ledgerEscrowOf("farms.amm");
        address b = ledger.ledgerEscrowOf("farms.staking");
        assertTrue(a != b && a != address(0) && b != address(0));
        assertEq(a, LibLedger.escrow("farms.amm"));
    }

    function test_EthDepositAndWithdraw() public {
        vm.deal(alice, 3 ether);
        vm.prank(alice);
        ledger.ledgerDepositEth{value: 2 ether}();
        assertEq(bal(alice, ETH), 2 ether);
        assertEq(diamond.balance, 2 ether);

        vm.prank(alice);
        ledger.ledgerWithdrawEth(1.5 ether);
        assertEq(bal(alice, ETH), 0.5 ether);
        assertEq(alice.balance, 2.5 ether);
        assertEq(ledger.totalSupply(ETH), 0.5 ether);
    }

    function test_WithdrawCannotBeReentered() public {
        ReentrantWithdrawer attacker = new ReentrantWithdrawer(diamond);
        attacker.deposit{value: 1 ether}();
        giveEth(alice, 5 ether);
        vm.expectRevert(LedgerEthTransferFailed.selector);
        attacker.withdraw(1 ether);
        assertEq(bal(address(attacker), ETH), 1 ether);
        assertEq(diamond.balance, 6 ether);
    }

    function test_PausingTheLedgerStopsDepositsButNotWithdrawals() public {
        giveEth(alice, 1 ether);
        giveSend(alice, 1 ether);
        admin.adminSetPaused("ledger", true);
        assertTrue(admin.adminIsPaused("ledger"));

        vm.deal(bob, 1 ether);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, bytes32("ledger")));
        ledger.ledgerDepositEth{value: 1 ether}();
        sendToken.approve(diamond, 1 ether);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, bytes32("ledger")));
        ledger.ledgerDepositSend(1 ether);

        vm.startPrank(alice);
        ledger.ledgerWithdrawEth(1 ether);
        ledger.ledgerWithdrawSend(1 ether);
        vm.stopPrank();
        assertEq(alice.balance, 1 ether);
        assertEq(sendToken.balanceOf(alice), 1 ether);
    }

    function test_AdminIsOwnerOnlyAndTreasuryDefaultsToTheOwner() public {
        assertEq(admin.adminTreasury(), owner);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        admin.adminSetPaused("ledger", true);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        admin.adminSetTreasury(alice);

        admin.adminSetTreasury(bob);
        assertEq(admin.adminTreasury(), bob);
        admin.adminSetTreasury(address(0));
        assertEq(admin.adminTreasury(), owner);
    }

    function test_RandomRollsDifferPerDraw() public {
        uint256 a = minter.mockRoll("fight");
        uint256 b = minter.mockRoll("fight");
        assertTrue(a != b);
    }
}
