// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {FbFixture} from "./base/FbFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {IERC165} from "../../contracts/interfaces/IERC165.sol";
import {ISendAmm} from "../../contracts/interfaces/ISendAmm.sol";
import {NotContractOwner, NotDelegatecalled} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {LibLedger, LedgerInsufficientBalance} from "../../contracts/ledger/LibLedger.sol";
import {LibSendMath} from "../../contracts/farms/libraries/LibSendMath.sol";
import {AmmInit, AmmAlreadyInitialized} from "../../contracts/farms/init/AmmInit.sol";
import {
    LibSendAmm,
    ITgAmmEvents,
    AmmPoolView,
    AmmPosition,
    AmmConfigView,
    AmmIdenticalTokens,
    AmmNotCurrency,
    AmmTokenBlocked,
    AmmPoolExists,
    AmmPoolNotFound,
    AmmNoPool,
    AmmPoolDisabled,
    AmmInvalidPath,
    AmmPathTooLong,
    AmmCyclicPath,
    AmmZeroAmount,
    AmmInsufficientLiquidity,
    AmmInsufficientOutputAmount,
    AmmExcessiveInputAmount,
    AmmInsufficientAAmount,
    AmmInsufficientBAmount,
    AmmMinInitialTokens,
    AmmInsufficientInitialLiquidity,
    AmmInsufficientLiquidityBurned,
    AmmInvalidRecipient,
    AmmHarvestTooSoon,
    AmmNothingToHarvest,
    AmmNothingToSkim,
    AmmEthPathRequired,
    AmmExpired
} from "../../contracts/farms/libraries/LibSendAmm.sol";

contract AmmTest is FbFixture {
    uint256 internal constant S = 1_000_000 ether; // seed SEND
    uint256 internal constant E = 100 ether; // seed ETH
    bytes32 internal constant AMM = "farms.amm";

    function setUp() public {
        setUpTb(false);
    }

    // ------------------------------------------------------------------
    // pools
    // ------------------------------------------------------------------

    function test_CreatesTheOneSendEthPoolForAnyone() public {
        giveEth(stranger, OPENING_FEE);
        vm.expectEmit(true, true, true, true, diamond);
        emit ITgAmmEvents.AmmPoolCreated(1, ETH, SEND, 1);
        vm.prank(stranger);
        uint256 id = amm.ammCreatePool(SEND, ETH);
        assertEq(id, 1);
        assertEq(amm.ammPoolOf(ETH, SEND), 1, "order does not matter");
        assertEq(amm.ammPoolOf(SEND, ETH), 1);
        assertEq(ammView.ammPoolCount(), 1);
        AmmPoolView memory v = ammView.ammPoolAt(0);
        assertEq(v.poolId, 1);
        assertEq(v.token0, ETH, "lower id first");
        assertEq(v.token1, SEND);
        assertEq(v.createdAt, START);
        assertEq(v.lpTokenId, LibLedger.makeId(LibLedger.KIND_LP, 1));
        assertEq(amm.ammLpTokenId(1), v.lpTokenId);
        assertEq(ledger.name(v.lpTokenId), "Send LP ETH/SEND", "each market is named");
        assertEq(ledger.symbol(v.lpTokenId), "SLP");
        uint256[] memory ofSend = ammView.ammPoolsOfToken(SEND);
        assertEq(ofSend.length, 1);
        assertEq(ofSend[0], 1);

        vm.expectRevert(abi.encodeWithSelector(AmmPoolExists.selector, 1));
        amm.ammCreatePool(ETH, SEND);
    }

    function test_RefusesEveryPairButSendEth() public {
        uint256 lpId = LibLedger.makeId(LibLedger.KIND_LP, 1);
        uint256 hero = LibLedger.makeId(LibLedger.KIND_HERO, 7);
        vm.expectRevert(abi.encodeWithSelector(AmmIdenticalTokens.selector, SEND));
        amm.ammCreatePool(SEND, SEND);
        vm.expectRevert(abi.encodeWithSelector(AmmNotCurrency.selector, 3));
        amm.ammCreatePool(SEND, 3);
        vm.expectRevert(abi.encodeWithSelector(AmmNotCurrency.selector, lpId));
        amm.ammCreatePool(ETH, lpId);
        vm.expectRevert(abi.encodeWithSelector(AmmNotCurrency.selector, hero));
        amm.ammCreatePool(hero, ETH);
        vm.expectRevert(abi.encodeWithSelector(AmmNotCurrency.selector, 0));
        amm.ammCreatePool(0, SEND);
    }

    /// @dev Regression, factory issue 1: the source capped pairs at 10,000 and
    ///      anyone could fill the cap with throwaway tokens, blocking every
    ///      later pair. Here nobody can fill anything: every pair but SEND/ETH
    ///      is refused, the SEND/ETH pool can always be created, and there is
    ///      no cap to reach.
    function test_RegressionNoPairCapStrangersCanExhaust() public {
        for (uint256 id = 3; id < 60; ++id) {
            vm.prank(stranger);
            vm.expectRevert(abi.encodeWithSelector(AmmNotCurrency.selector, id));
            amm.ammCreatePool(ETH, id);
        }
        assertEq(ammView.ammPoolCount(), 0, "nothing was created");
        vm.deal(alice, OPENING_FEE);
        vm.prank(alice);
        assertEq(amm.ammCreatePool{value: OPENING_FEE}(SEND, ETH), 1, "the real market still opens");
    }

    function test_ReservesOfAMissingPoolRevert() public {
        vm.expectRevert(abi.encodeWithSelector(AmmPoolNotFound.selector, 1));
        amm.ammReserves(1);
        vm.expectRevert(abi.encodeWithSelector(AmmPoolNotFound.selector, 1));
        ammView.ammPoolAt(0);
        assertEq(amm.ammPoolOf(SEND, SEND), 0);
    }

    // ------------------------------------------------------------------
    // liquidity
    // ------------------------------------------------------------------

    function test_FirstDepositMintsSqrtLessTheLockedMinimum() public {
        giveSend(lp, S);
        giveEth(lp, E + OPENING_FEE);
        vm.prank(lp);
        (uint256 a, uint256 b, uint256 liquidity) = amm.ammAddLiquidity(SEND, ETH, S, E, S, E, lp, type(uint256).max);
        assertEq(a, S);
        assertEq(b, E);
        assertEq(liquidity, 9_999_999_999_999_999_999_000, "sqrt(1e24 * 1e20) - 1000");
        uint256 lpId = amm.ammLpTokenId(1);
        assertEq(bal(lp, lpId), liquidity);
        assertEq(bal(LibLedger.escrow("farms.amm.dead"), lpId), 1000, "MINIMUM_LIQUIDITY locked for good");
        assertEq(ledger.totalSupply(lpId), 1e22);
        (uint256 t0, uint256 t1, uint256 r0, uint256 r1) = amm.ammReserves(1);
        assertEq(t0, ETH);
        assertEq(t1, SEND);
        assertEq(r0, E);
        assertEq(r1, S);
        assertEq(bal(lp, SEND), 0);
        assertEq(bal(lp, ETH), 0);
        assertEq(ammView.ammPool(1).kLast, E * S, "protocol fee armed from the first deposit");
        assertEscrowsBalanced();
    }

    function test_FirstDepositMinimums() public {
        giveSend(lp, 1 ether);
        giveEth(lp, 1 ether + OPENING_FEE);
        vm.startPrank(lp);
        vm.expectRevert(AmmMinInitialTokens.selector);
        amm.ammAddLiquidity(SEND, ETH, 999, 1 ether, 0, 0, lp, type(uint256).max);
        vm.expectRevert(abi.encodeWithSelector(AmmInsufficientInitialLiquidity.selector, 1_000_000));
        amm.ammAddLiquidity(SEND, ETH, 1000, 1_000_000_000, 0, 0, lp, type(uint256).max);
        vm.stopPrank();
    }

    function test_LaterDepositsFollowTheReserveRatio() public {
        seedPool(S, E);
        giveSend(alice, 20_000 ether);
        giveEth(alice, 5 ether);
        (uint256 qa, uint256 qb, uint256 ql) = ammView.ammQuoteAddLiquidity(SEND, ETH, 20_000 ether, 5 ether);
        assertEq(qa, 20_000 ether);
        assertEq(qb, 2 ether, "ETH sized to the reserves");
        vm.prank(alice);
        (uint256 a, uint256 b, uint256 liquidity) = amm.ammAddLiquidity(SEND, ETH, 20_000 ether, 5 ether, 0, 0, alice, type(uint256).max);
        assertEq(a, qa);
        assertEq(b, qb);
        assertEq(liquidity, ql);
        assertEq(liquidity, 2e20, "2% of the supply");
        assertEq(bal(alice, ETH), 3 ether, "unused ETH stays with alice");

        // the SEND-optimal branch
        giveSend(bob, 100_000 ether);
        giveEth(bob, 1 ether);
        vm.prank(bob);
        (a, b,) = amm.ammAddLiquidity(ETH, SEND, 1 ether, 100_000 ether, 0, 0, bob, type(uint256).max);
        assertEq(a, 1 ether);
        assertEq(b, 10_000 ether);
    }

    function test_DepositMinimumsRevert() public {
        seedPool(S, E);
        giveSend(alice, 20_000 ether);
        giveEth(alice, 5 ether);
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(AmmInsufficientBAmount.selector, 2 ether, 3 ether));
        amm.ammAddLiquidity(SEND, ETH, 20_000 ether, 5 ether, 0, 3 ether, alice, type(uint256).max);
        vm.expectRevert(abi.encodeWithSelector(AmmInsufficientAAmount.selector, 10_000 ether, 15_000 ether));
        amm.ammAddLiquidity(SEND, ETH, 20_000 ether, 1 ether, 15_000 ether, 0, alice, type(uint256).max);
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientBalance.selector, alice, SEND, 20_000 ether, 40_000 ether));
        amm.ammAddLiquidity(SEND, ETH, 40_000 ether, 5 ether, 0, 0, alice, type(uint256).max);
        vm.stopPrank();
    }

    function test_RemoveLiquidityPaysProRata() public {
        (, uint256 liquidity) = seedPool(S, E);
        (uint256 qa, uint256 qb) = ammView.ammQuoteRemoveLiquidity(SEND, ETH, liquidity / 2);
        vm.prank(lp);
        (uint256 a, uint256 b) = amm.ammRemoveLiquidity(SEND, ETH, liquidity / 2, qa, qb, alice, type(uint256).max);
        assertEq(a, qa);
        assertEq(b, qb);
        assertEq(a, (liquidity / 2) * S / 1e22);
        assertEq(b, (liquidity / 2) * E / 1e22);
        assertEq(bal(alice, SEND), a);
        assertEq(bal(alice, ETH), b);
        assertEscrowsBalanced();

        (uint256 qa2,) = ammView.ammQuoteRemoveLiquidity(SEND, ETH, liquidity / 2);
        uint256 lpId = amm.ammLpTokenId(1);
        vm.prank(lp);
        vm.expectRevert(abi.encodeWithSelector(AmmInsufficientAAmount.selector, qa2, qa2 + 1));
        amm.ammRemoveLiquidity(SEND, ETH, liquidity / 2, qa2 + 1, 0, lp, type(uint256).max);
        vm.prank(lp);
        vm.expectRevert(AmmInsufficientLiquidityBurned.selector);
        amm.ammRemoveLiquidity(SEND, ETH, 1, 0, 0, lp, type(uint256).max);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientBalance.selector, alice, lpId, 0, 1e18));
        amm.ammRemoveLiquidity(SEND, ETH, 1e18, 0, 0, alice, type(uint256).max);
        vm.expectRevert(abi.encodeWithSelector(AmmNoPool.selector, SEND, 7));
        amm.ammRemoveLiquidity(SEND, 7, 1, 0, 0, alice, type(uint256).max);
    }

    function test_AddLiquidityEthWrapsValueAndKeepsTheChange() public {
        seedPool(S, E);
        giveSend(alice, 10_000 ether);
        vm.deal(alice, 5 ether);
        vm.prank(alice);
        (uint256 t, uint256 e, uint256 liquidity) = amm.ammAddLiquidityEth{value: 5 ether}(SEND, 10_000 ether, 0, 0, alice, type(uint256).max);
        assertEq(t, 10_000 ether);
        assertEq(e, 1 ether);
        assertEq(liquidity, 1e20);
        assertEq(bal(alice, ETH), 4 ether, "the unused 4 ETH is alice's ledger ETH");
        assertEq(alice.balance, 0);
    }

    // ------------------------------------------------------------------
    // swaps
    // ------------------------------------------------------------------

    function test_SwapExactInMatchesTheV2Formula() public {
        seedPool(S, E);
        giveEth(alice, 1 ether);
        assertEq(amm.ammQuoteExactIn(ethToSend(), 1 ether), 9_871_580_343_970_612_988_504);
        vm.expectEmit(true, true, true, true, diamond);
        emit ITgAmmEvents.AmmSwap(1, alice, bob, 1 ether, 0, 0, 9_871_580_343_970_612_988_504);
        vm.prank(alice);
        uint256 out = amm.ammSwapExactIn(ethToSend(), 1 ether, 9_871_580_343_970_612_988_504, bob, type(uint256).max);
        assertEq(out, 9_871_580_343_970_612_988_504);
        assertEq(bal(bob, SEND), out);
        (,, uint256 r0, uint256 r1) = amm.ammReserves(1);
        assertEq(r0, E + 1 ether);
        assertEq(r1, S - out);
        assertGt(r0 * r1, E * S, "the 0.3% fee stays in the pool");
        assertEscrowsBalanced();
    }

    function test_SwapExactOutMatchesTheV2Formula() public {
        seedPool(S, E);
        giveEth(alice, 2 ether);
        assertEq(amm.ammQuoteExactOut(ethToSend(), 10_000 ether), 1_013_140_431_395_195_689);
        vm.prank(alice);
        uint256 cost = amm.ammSwapExactOut(ethToSend(), 10_000 ether, 2 ether, alice, type(uint256).max);
        assertEq(cost, 1_013_140_431_395_195_689);
        assertEq(bal(alice, SEND), 10_000 ether);
        assertEq(bal(alice, ETH), 2 ether - cost);
        uint256 cost2 = amm.ammQuoteExactOut(ethToSend(), 1_000 ether);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(AmmExcessiveInputAmount.selector, cost2, 1));
        amm.ammSwapExactOut(ethToSend(), 1_000 ether, 1, alice, type(uint256).max);
        vm.expectRevert(AmmInsufficientLiquidity.selector);
        amm.ammQuoteExactOut(ethToSend(), S * 2);
    }

    function test_SwapSlippageAndInputErrors() public {
        seedPool(S, E);
        giveSend(alice, 10_000 ether);
        uint256 quoted = amm.ammQuoteExactIn(sendToEth(), 10_000 ether);
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(AmmInsufficientOutputAmount.selector, quoted, quoted + 1));
        amm.ammSwapExactIn(sendToEth(), 10_000 ether, quoted + 1, alice, type(uint256).max);
        vm.expectRevert(AmmZeroAmount.selector);
        amm.ammSwapExactIn(sendToEth(), 0, 0, alice, type(uint256).max);
        vm.expectRevert(abi.encodeWithSelector(AmmInvalidRecipient.selector, LibLedger.escrow(AMM)));
        amm.ammSwapExactIn(sendToEth(), 1 ether, 0, LibLedger.escrow(AMM), type(uint256).max);
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientBalance.selector, alice, SEND, 10_000 ether, 20_000 ether));
        amm.ammSwapExactIn(sendToEth(), 20_000 ether, 0, alice, type(uint256).max);
        vm.stopPrank();
    }

    function test_PathRules() public {
        uint256[] memory one = new uint256[](1);
        one[0] = ETH;
        vm.expectRevert(abi.encodeWithSelector(AmmNoPool.selector, ETH, SEND));
        amm.ammQuoteExactIn(ethToSend(), 1 ether);
        seedPool(S, E);
        vm.expectRevert(AmmInvalidPath.selector);
        amm.ammQuoteExactIn(one, 1 ether);
        uint256[] memory round = new uint256[](3);
        (round[0], round[1], round[2]) = (ETH, SEND, ETH);
        vm.expectRevert(abi.encodeWithSelector(AmmCyclicPath.selector, 1));
        amm.ammQuoteExactIn(round, 1 ether);
        vm.expectRevert(abi.encodeWithSelector(AmmIdenticalTokens.selector, ETH));
        amm.ammQuoteExactIn(path(ETH, ETH), 1 ether);
        uint256[] memory long = new uint256[](11);
        vm.expectRevert(abi.encodeWithSelector(AmmPathTooLong.selector, 11));
        amm.ammQuoteExactIn(long, 1 ether);
    }

    function test_EthSwapEntryPoints() public {
        seedPool(S, E);
        vm.deal(alice, 3 ether);
        vm.startPrank(alice);
        uint256 out = amm.ammSwapExactEthIn{value: 1 ether}(ethToSend(), 0, alice, type(uint256).max);
        assertEq(out, 9_871_580_343_970_612_988_504);
        assertEq(bal(alice, ETH), 0, "the whole msg.value was swapped");
        uint256 cost = amm.ammQuoteExactOut(ethToSend(), 1_000 ether);
        uint256 paid = amm.ammSwapEthForExactOut{value: 1 ether}(ethToSend(), 1_000 ether, alice, type(uint256).max);
        assertEq(paid, cost);
        assertEq(bal(alice, ETH), 1 ether - cost, "the change stays as ledger ETH");
        vm.expectRevert(AmmEthPathRequired.selector);
        amm.ammSwapExactEthIn{value: 1 ether}(sendToEth(), 0, alice, type(uint256).max);
        vm.expectRevert(AmmEthPathRequired.selector);
        amm.ammSwapEthForExactOut{value: 1 ether}(sendToEth(), 1, alice, type(uint256).max);
        vm.expectRevert(AmmZeroAmount.selector);
        amm.ammSwapExactEthIn(ethToSend(), 0, alice, type(uint256).max);
        vm.stopPrank();
        assertEq(alice.balance, 1 ether);
    }

    /// @dev The audit of 2026-12-08 (LOW): a signed swap that sat unmined could land much later at its old
    ///      minimum. Every swap and liquidity call now carries a deadline: one second past it, each of the
    ///      seven reverts and nothing moves; at the deadline's own second each still goes through.
    function test_ACallPastItsDeadlineReverts() public {
        (, uint256 liquidity) = seedPool(S, E);
        giveSend(alice, 100_000 ether);
        giveEth(alice, 10 ether);
        vm.deal(alice, 10 ether);
        uint256 t = block.timestamp;
        uint256 sendBefore = bal(alice, SEND);
        uint256 ethBefore = bal(alice, ETH);

        // the attack: alice signs at time t with a deadline of t + 20 minutes; it lands a day later
        uint256 deadline = t + 20 minutes;
        vm.warp(t + 1 days);
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(AmmExpired.selector, deadline));
        amm.ammSwapExactIn(sendToEth(), 1_000 ether, 0, alice, deadline);
        vm.expectRevert(abi.encodeWithSelector(AmmExpired.selector, deadline));
        amm.ammSwapExactOut(ethToSend(), 1_000 ether, 1 ether, alice, deadline);
        vm.expectRevert(abi.encodeWithSelector(AmmExpired.selector, deadline));
        amm.ammSwapExactEthIn{value: 1 ether}(ethToSend(), 0, alice, deadline);
        vm.expectRevert(abi.encodeWithSelector(AmmExpired.selector, deadline));
        amm.ammSwapEthForExactOut{value: 1 ether}(ethToSend(), 1_000 ether, alice, deadline);
        vm.expectRevert(abi.encodeWithSelector(AmmExpired.selector, deadline));
        amm.ammAddLiquidity(SEND, ETH, 10_000 ether, 1 ether, 0, 0, alice, deadline);
        vm.expectRevert(abi.encodeWithSelector(AmmExpired.selector, deadline));
        amm.ammAddLiquidityEth{value: 1 ether}(SEND, 10_000 ether, 0, 0, alice, deadline);
        vm.stopPrank();
        vm.prank(lp);
        vm.expectRevert(abi.encodeWithSelector(AmmExpired.selector, deadline));
        amm.ammRemoveLiquidity(SEND, ETH, liquidity / 10, 0, 0, lp, deadline);
        assertEq(bal(alice, SEND), sendBefore, "nothing moved");
        assertEq(bal(alice, ETH), ethBefore, "no ETH was wrapped by a refused call");
        assertEq(alice.balance, 10 ether);

        // one second past the deadline is too late; the deadline's own second is in time
        vm.warp(deadline + 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(AmmExpired.selector, deadline));
        amm.ammSwapExactIn(sendToEth(), 1_000 ether, 0, alice, deadline);
        vm.warp(deadline);
        vm.startPrank(alice);
        assertGt(amm.ammSwapExactIn(sendToEth(), 1_000 ether, 0, alice, deadline), 0);
        assertGt(amm.ammSwapExactOut(ethToSend(), 1_000 ether, 1 ether, alice, deadline), 0);
        assertGt(amm.ammSwapExactEthIn{value: 1 ether}(ethToSend(), 0, alice, deadline), 0);
        assertGt(amm.ammSwapEthForExactOut{value: 1 ether}(ethToSend(), 1_000 ether, alice, deadline), 0);
        (,, uint256 minted) = amm.ammAddLiquidity(SEND, ETH, 10_000 ether, 1 ether, 0, 0, alice, deadline);
        assertGt(minted, 0);
        (,, minted) = amm.ammAddLiquidityEth{value: 1 ether}(SEND, 10_000 ether, 0, 0, alice, deadline);
        assertGt(minted, 0);
        vm.stopPrank();
        vm.prank(lp);
        (uint256 a,) = amm.ammRemoveLiquidity(SEND, ETH, liquidity / 10, 0, 0, lp, deadline);
        assertGt(a, 0);
    }

    /// @dev Other modules trade through the AMM with an external self-call
    ///      from the diamond's own ledger account.
    function test_TheDiamondItselfCanTradeItsOwnBalance() public {
        seedPool(S, E);
        giveEth(diamond, 1 ether);
        vm.prank(diamond);
        uint256 out = ISendAmm(diamond).ammSwapExactIn(ethToSend(), 1 ether, 0, diamond, type(uint256).max);
        assertEq(bal(diamond, SEND), out);
        assertTrue(IERC165(diamond).supportsInterface(type(ISendAmm).interfaceId), "ISendAmm advertised");
    }

    // ------------------------------------------------------------------
    // protocol fee
    // ------------------------------------------------------------------

    /// @dev Regression, pair issue 1: the source minted no protocol fee
    ///      until feeToSetter bootstrapped kLast through `harvest()`. Here
    ///      the first withdrawal after trading already pays the treasury its
    ///      1/6 of the fee growth.
    function test_RegressionProtocolFeeIsOnFromTheFirstDeposit() public {
        seedPool(S, E);
        _churn(10);
        AmmPoolView memory v = ammView.ammPool(1);
        uint256 rootK = LibSendMath.sqrt(v.reserve0 * v.reserve1);
        uint256 rootKLast = LibSendMath.sqrt(E * S);
        uint256 expected = (1e22 * (rootK - rootKLast)) / (rootK * 5 + rootKLast);
        assertGt(expected, 0);
        assertEq(v.pendingProtocolFeeLp, expected);
        uint256 lpId = amm.ammLpTokenId(1);
        vm.expectEmit(true, true, true, true, diamond);
        emit ITgAmmEvents.AmmProtocolFeeMinted(1, owner, expected);
        vm.prank(lp);
        amm.ammRemoveLiquidity(SEND, ETH, 1e18, 0, 0, lp, type(uint256).max);
        assertEq(bal(owner, lpId), expected, "treasury (the owner while none is set) got LP");
        assertEq(ammView.ammPool(1).pendingProtocolFeeLp, 0);
    }

    /// @dev The fee split is 0.25% to LPs, 0.05% to the treasury: the
    ///      treasury's LP is worth about 1/6 of the fees.
    function test_ProtocolFeeIsOneSixthOfTheFeeGrowth() public {
        seedPool(S, E);
        uint256 ethIn = _churn(20);
        uint256 feesInEth = (ethIn * 3) / 1000; // 0.3% of the ETH legs only, about half the volume
        ammAdmin.ammHarvest(1);
        uint256 lpId = amm.ammLpTokenId(1);
        uint256 treasuryLp = bal(owner, lpId);
        (,, uint256 r0,) = amm.ammReserves(1);
        uint256 treasuryEthSide = (treasuryLp * r0) / ledger.totalSupply(lpId);
        // the treasury's ETH side is ~1/6 of half the fees (the other half is in SEND)
        assertApproxEqRel(treasuryEthSide * 2, feesInEth / 6 * 2, 0.05e18);
    }

    function test_HarvestMintsToTheTreasuryAtMostEveryFiveMinutes() public {
        address treasury = makeAddr("treasury");
        admin.adminSetTreasury(treasury);
        seedPool(S, E);
        vm.expectRevert(abi.encodeWithSelector(AmmNothingToHarvest.selector, 1));
        ammAdmin.ammHarvest(1);
        _churn(4);
        uint256 pending = ammView.ammPool(1).pendingProtocolFeeLp;
        vm.prank(stranger);
        assertEq(ammAdmin.ammHarvest(1), pending);
        assertEq(bal(treasury, amm.ammLpTokenId(1)), pending);
        AmmPoolView memory v = ammView.ammPool(1);
        assertEq(v.lastHarvestAt, block.timestamp);
        assertEq(v.kLast, v.reserve0 * v.reserve1);
        _churn(2);
        vm.expectRevert(abi.encodeWithSelector(AmmHarvestTooSoon.selector, block.timestamp + 5 minutes));
        ammAdmin.ammHarvest(1);
        vm.warp(block.timestamp + 5 minutes);
        ammAdmin.ammHarvest(1);
        vm.expectRevert(abi.encodeWithSelector(AmmPoolNotFound.selector, 9));
        ammAdmin.ammHarvest(9);
    }

    // ------------------------------------------------------------------
    // breakers, pause, access
    // ------------------------------------------------------------------

    function test_OnlyTheOwnerFlipsTheBreakers() public {
        seedPool(S, E);
        vm.startPrank(stranger);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        ammAdmin.ammSetPoolDisabled(1, true);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        ammAdmin.ammSetTokenBlocked(SEND, true);
        vm.stopPrank();
        vm.expectRevert(abi.encodeWithSelector(AmmPoolNotFound.selector, 2));
        ammAdmin.ammSetPoolDisabled(2, true);
    }

    function test_DisabledPoolTradesNothingButLetsLpsOut() public {
        (, uint256 liquidity) = seedPool(S, E);
        vm.expectEmit(true, true, true, true, diamond);
        emit ITgAmmEvents.AmmPoolDisabledSet(1, true);
        ammAdmin.ammSetPoolDisabled(1, true);
        assertTrue(ammView.ammPool(1).disabled);
        giveEth(alice, 1 ether);
        giveSend(alice, 1 ether);
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(AmmPoolDisabled.selector, 1));
        amm.ammSwapExactIn(ethToSend(), 1 ether, 0, alice, type(uint256).max);
        vm.expectRevert(abi.encodeWithSelector(AmmPoolDisabled.selector, 1));
        amm.ammAddLiquidity(SEND, ETH, 1 ether, 1 ether, 0, 0, alice, type(uint256).max);
        vm.expectRevert(abi.encodeWithSelector(AmmPoolDisabled.selector, 1));
        amm.ammQuoteExactIn(ethToSend(), 1 ether);
        vm.stopPrank();
        vm.prank(lp);
        amm.ammRemoveLiquidity(SEND, ETH, liquidity, 0, 0, lp, type(uint256).max);
        assertEq(bal(lp, amm.ammLpTokenId(1)), 0, "the LP got out");
        ammAdmin.ammSetPoolDisabled(1, false);
        giveSend(lp, 1000 ether);
        giveEth(lp, 1 ether);
        vm.prank(lp);
        amm.ammAddLiquidity(SEND, ETH, 1000 ether, 1 ether, 0, 0, lp, type(uint256).max);
    }

    function test_BlockedTokenStopsTradesAndNewPools() public {
        ammAdmin.ammSetTokenBlocked(SEND, true);
        assertTrue(ammView.ammIsTokenBlocked(SEND));
        vm.expectRevert(abi.encodeWithSelector(AmmTokenBlocked.selector, SEND));
        amm.ammCreatePool(ETH, SEND);
        ammAdmin.ammSetTokenBlocked(SEND, false);
        (, uint256 liquidity) = seedPool(S, E);
        ammAdmin.ammSetTokenBlocked(ETH, true);
        giveEth(alice, 1 ether);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(AmmTokenBlocked.selector, ETH));
        amm.ammSwapExactIn(ethToSend(), 1 ether, 0, alice, type(uint256).max);
        vm.prank(lp);
        amm.ammRemoveLiquidity(SEND, ETH, liquidity, 0, 0, lp, type(uint256).max);
    }

    function test_PauseBlocksEntriesNotExits() public {
        (, uint256 liquidity) = seedPool(S, E);
        admin.adminSetPaused(AMM, true);
        giveEth(alice, 1 ether);
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, AMM));
        amm.ammSwapExactIn(ethToSend(), 1 ether, 0, alice, type(uint256).max);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, AMM));
        amm.ammAddLiquidity(SEND, ETH, 1 ether, 1 ether, 0, 0, alice, type(uint256).max);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, AMM));
        ammAdmin.ammHarvest(1);
        vm.stopPrank();
        assertGt(amm.ammQuoteExactIn(ethToSend(), 1 ether), 0, "quotes still answer");
        assertTrue(ammView.ammConfig().paused);
        vm.prank(lp);
        amm.ammRemoveLiquidity(SEND, ETH, liquidity, 0, 0, lp, type(uint256).max);
        admin.adminSetPaused(AMM, false);
        giveSend(alice, 10_000 ether);
        vm.prank(alice);
        amm.ammAddLiquidity(SEND, ETH, 10_000 ether, 1 ether, 0, 0, alice, type(uint256).max);
    }

    function test_SkimReturnsDonationsOnly() public {
        seedPool(S, E);
        vm.expectRevert(abi.encodeWithSelector(AmmNothingToSkim.selector, SEND));
        ammAdmin.ammSkim(SEND, alice);
        giveSend(bob, 500 ether);
        vm.prank(bob);
        ledger.transfer(LibLedger.escrow(AMM), SEND, 500 ether);
        (uint256 reserves, uint256 held) = ammView.ammAccounted(SEND);
        assertEq(held - reserves, 500 ether);
        vm.expectRevert(abi.encodeWithSelector(AmmInvalidRecipient.selector, LibLedger.escrow("farms.amm.dead")));
        ammAdmin.ammSkim(SEND, LibLedger.escrow("farms.amm.dead"));
        vm.prank(stranger);
        assertEq(ammAdmin.ammSkim(SEND, stranger), 500 ether);
        assertEq(bal(stranger, SEND), 500 ether);
        assertEscrowsBalanced();
    }

    // ------------------------------------------------------------------
    // views
    // ------------------------------------------------------------------

    function test_ViewsForTheUi() public {
        (, uint256 liquidity) = seedPool(S, E);
        uint256 lpId = amm.ammLpTokenId(1);
        vm.prank(lp);
        ledger.transfer(alice, lpId, liquidity / 4);
        AmmPosition[] memory ps = ammView.ammPositionsOf(alice);
        assertEq(ps.length, 1, "LP moved by a plain ledger transfer still shows");
        assertEq(ps[0].poolId, 1);
        assertEq(ps[0].liquidity, liquidity / 4);
        assertEq(ps[0].amount0, (liquidity / 4) * E / 1e22);
        assertEq(ps[0].amount1, (liquidity / 4) * S / 1e22);
        assertEq(ammView.ammPositionsOf(bob).length, 0);

        assertEq(ammView.ammSpotPrice(ETH, SEND), 10_000 ether, "1 ETH = 10,000 SEND");
        assertEq(ammView.ammSpotPrice(SEND, ETH), 0.0001 ether);
        vm.expectRevert(abi.encodeWithSelector(AmmNoPool.selector, SEND, 9));
        ammView.ammSpotPrice(SEND, 9);

        vm.warp(block.timestamp + 100);
        (uint256 c0, uint256 c1, uint32 ts) = ammView.ammCumulativePrices(1);
        assertEq(ts, uint32(block.timestamp));
        assertEq(c0, ((S << 112) / E) * 100, "price0 = SEND per ETH, UQ112x112 * seconds");
        assertEq(c1, ((E << 112) / S) * 100);

        AmmConfigView memory c = ammView.ammConfig();
        assertEq(c.feeBps, 30);
        assertEq(c.lpFeeBps, 25);
        assertEq(c.protocolFeeBps, 5);
        assertEq(c.minimumLiquidity, 1000);
        assertEq(c.harvestInterval, 5 minutes);
        assertEq(c.maxPathLength, 10);
        assertEq(c.treasury, owner);
        assertEq(c.escrow, LibLedger.escrow(AMM));
        (uint256 qa, uint256 qb, uint256 ql) = ammView.ammQuoteAddLiquidity(SEND, ETH, 2_000 ether, 1 ether);
        assertEq(qa, 2_000 ether);
        assertEq(qb, 0.2 ether);
        assertEq(ql, 2e19);
        (qa, qb, ql) = ammView.ammQuoteAddLiquidity(SEND, ETH, 1e24, 1e20); // as if the pool did not exist
        assertEq(ql, 1e22);
    }

    function test_InitRunsOnceAndOnlyByDelegatecall() public {
        AmmInit again = new AmmInit();
        vm.expectRevert(AmmAlreadyInitialized.selector);
        cutter.diamondCut(new IDiamond.FacetCut[](0), address(again), abi.encodeCall(AmmInit.initAmm, ()));
        vm.expectRevert(NotDelegatecalled.selector);
        again.initAmm();
    }

    // ------------------------------------------------------------------
    // fuzz
    // ------------------------------------------------------------------

    /// @dev x*y=k never decreases over any swap sequence, and the escrow
    ///      always holds exactly the reserves.
    function testFuzz_SwapsNeverDecreaseK(uint256 seed, uint8 steps) public {
        seedPool(S, E);
        giveEth(alice, 1_000 ether);
        giveSend(alice, 10_000_000 ether);
        uint256 n = bound(steps, 1, 24);
        for (uint256 i; i < n; ++i) {
            seed = uint256(keccak256(abi.encode(seed, i)));
            (,, uint256 r0, uint256 r1) = amm.ammReserves(1);
            uint256 kBefore = r0 * r1;
            vm.prank(alice);
            if (seed % 2 == 0) {
                amm.ammSwapExactIn(ethToSend(), bound(seed >> 8, 1e9, 50 ether), 0, alice, type(uint256).max);
            } else {
                amm.ammSwapExactIn(sendToEth(), bound(seed >> 8, 1e9, 500_000 ether), 0, alice, type(uint256).max);
            }
            (,, r0, r1) = amm.ammReserves(1);
            assertGe(r0 * r1, kBefore, "k decreased");
            assertEscrowsBalanced();
        }
    }

    function testFuzz_QuotesMatchExecution(uint96 amountIn, bool ethIn) public {
        seedPool(S, E);
        uint256 a = bound(amountIn, 1e6, ethIn ? 1_000 ether : 10_000_000 ether);
        if (ethIn) giveEth(alice, a);
        else giveSend(alice, a);
        uint256[] memory p = ethIn ? ethToSend() : sendToEth();
        uint256 quoted = amm.ammQuoteExactIn(p, a);
        vm.assume(quoted > 0);
        vm.prank(alice);
        assertEq(amm.ammSwapExactIn(p, a, quoted, alice, type(uint256).max), quoted);
    }

    function testFuzz_ExactOutCostsNoMoreThanQuoted(uint96 amountOut) public {
        seedPool(S, E);
        uint256 o = bound(amountOut, 1e6, S / 2);
        uint256 cost = amm.ammQuoteExactOut(ethToSend(), o);
        giveEth(alice, cost);
        vm.prank(alice);
        amm.ammSwapExactOut(ethToSend(), o, cost, alice, type(uint256).max);
        assertEq(bal(alice, SEND), o);
        assertEq(bal(alice, ETH), 0);
        assertEscrowsBalanced();
    }

    function testFuzz_SqrtIsTheFloorRoot(uint256 x) public pure {
        uint256 z = LibSendMath.sqrt(x);
        assertLe(z, x == 0 ? 0 : type(uint128).max);
        assertTrue(z * z <= x, "z^2 <= x");
        if (z < type(uint128).max) assertTrue((z + 1) * (z + 1) > x, "(z+1)^2 > x");
    }

    function testFuzz_MulDivIsExact(uint128 a, uint128 b, uint128 d) public pure {
        vm.assume(d != 0);
        assertEq(LibSendMath.mulDiv(a, b, d), (uint256(a) * b) / d);
        assertEq(LibSendMath.mulDiv(type(uint256).max, type(uint256).max, type(uint256).max), type(uint256).max);
    }

    /// @dev Round-trip swaps by alice; returns the ETH swapped in.
    function _churn(uint256 rounds) internal returns (uint256 ethIn) {
        giveEth(alice, rounds * 5 ether);
        for (uint256 i; i < rounds; ++i) {
            vm.startPrank(alice);
            uint256 got = amm.ammSwapExactIn(ethToSend(), 5 ether, 0, alice, type(uint256).max);
            amm.ammSwapExactIn(sendToEth(), got, 0, alice, type(uint256).max);
            vm.stopPrank();
            ethIn += 5 ether;
        }
    }
}
