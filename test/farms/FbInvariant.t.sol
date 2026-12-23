// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Test} from "forge-std/Test.sol";
import {FbFixture} from "./base/FbFixture.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import {LedgerFacet} from "../../contracts/ledger/LedgerFacet.sol";
import {LibSendMath} from "../../contracts/farms/libraries/LibSendMath.sol";
import {AmmPoolView} from "../../contracts/farms/libraries/LibSendAmm.sol";
import {AmmFacet} from "../../contracts/farms/AmmFacet.sol";
import {AmmViewFacet} from "../../contracts/farms/AmmViewFacet.sol";
import {AmmAdminFacet} from "../../contracts/farms/AmmAdminFacet.sol";
import {TwapFacet} from "../../contracts/farms/TwapFacet.sol";
import {ReferralFacet} from "../../contracts/farms/ReferralFacet.sol";
import {RevenueFacet} from "../../contracts/farms/RevenueFacet.sol";
import {PolFacet} from "../../contracts/farms/PolFacet.sol";
import {PolAdminFacet} from "../../contracts/farms/PolAdminFacet.sol";
import {FeeRouterFacet} from "../../contracts/farms/FeeRouterFacet.sol";
import {FeeRouterAdminFacet} from "../../contracts/farms/FeeRouterAdminFacet.sol";

/// @dev Random actions across all six modules. Every call may revert (the
///      invariant runner ignores reverts); what matters is the state after.
contract FbHandler is Test {
    uint256 internal constant ETH = LibLedger.ETH;
    uint256 internal constant SEND = LibLedger.SEND;

    address internal immutable diamond;
    address internal immutable owner;
    address[4] internal actors;

    uint256 public kViolations; // a swap that lowered reserve0 * reserve1
    uint256 public shareValueViolations; // sqrt(k) per effective LP share went down
    uint256 public lastShareValue;
    uint256 public calls;

    constructor(address diamond_, address owner_, address[4] memory actors_) {
        diamond = diamond_;
        owner = owner_;
        actors = actors_;
        lastShareValue = _shareValue();
    }

    function _actor(uint256 seed) internal view returns (address) {
        return actors[seed % 4];
    }

    function _path(uint256 a, uint256 b) internal pure returns (uint256[] memory p) {
        p = new uint256[](2);
        (p[0], p[1]) = (a, b);
    }

    function _k() internal view returns (uint256) {
        (,, uint256 r0, uint256 r1) = AmmFacet(diamond).ammReserves(1);
        return r0 * r1;
    }

    /// @dev sqrt(k) * 1e36 / (LP supply + the protocol fee it would mint now).
    function _shareValue() internal view returns (uint256) {
        AmmPoolView memory p = AmmViewFacet(diamond).ammPool(1);
        uint256 supply = p.totalSupply + p.pendingProtocolFeeLp;
        if (supply == 0) return 0;
        return LibSendMath.mulDiv(LibSendMath.sqrt(uint256(p.reserve0) * uint256(p.reserve1)), 1e36, supply);
    }

    function _after() internal {
        calls++;
        uint256 v = _shareValue();
        // floor rounding of sqrt and of the fee mint can cost a few units in 1e36
        if (v + v / 1e15 < lastShareValue) shareValueViolations++;
        lastShareValue = v;
    }

    // ------------------------------------------------------------------
    // AMM
    // ------------------------------------------------------------------

    function swapEthForSend(uint256 seed, uint256 amount) external {
        address a = _actor(seed);
        amount = bound(amount, 1e6, 20 ether);
        uint256 k = _k();
        vm.prank(a);
        try AmmFacet(diamond).ammSwapExactIn(_path(ETH, SEND), amount, 0, a, type(uint256).max) {
            if (_k() < k) kViolations++;
        } catch {}
        _after();
    }

    function swapSendForEth(uint256 seed, uint256 amount) external {
        address a = _actor(seed);
        amount = bound(amount, 1e6, 200_000 ether);
        uint256 k = _k();
        vm.prank(a);
        try AmmFacet(diamond).ammSwapExactIn(_path(SEND, ETH), amount, 0, a, type(uint256).max) {
            if (_k() < k) kViolations++;
        } catch {}
        _after();
    }

    function buyExactSend(uint256 seed, uint256 amountOut) external {
        address a = _actor(seed);
        amountOut = bound(amountOut, 1e6, 50_000 ether);
        uint256 k = _k();
        vm.prank(a);
        try AmmFacet(diamond).ammSwapExactOut(_path(ETH, SEND), amountOut, 50 ether, a, type(uint256).max) {
            if (_k() < k) kViolations++;
        } catch {}
        _after();
    }

    function addLiquidity(uint256 seed, uint256 amount) external {
        address a = _actor(seed);
        amount = bound(amount, 1e9, 10 ether);
        vm.prank(a);
        try AmmFacet(diamond).ammAddLiquidity(ETH, SEND, amount, type(uint128).max, 0, 0, a, type(uint256).max) {} catch {}
        _after();
    }

    function removeLiquidity(uint256 seed, uint256 fraction) external {
        address a = _actor(seed);
        uint256 lpId = AmmFacet(diamond).ammLpTokenId(1);
        uint256 held = LedgerFacet(diamond).balanceOf(a, lpId);
        uint256 amount = (held * bound(fraction, 1, 100)) / 100;
        vm.prank(a);
        try AmmFacet(diamond).ammRemoveLiquidity(ETH, SEND, amount, 0, 0, a, type(uint256).max) {} catch {}
        _after();
    }

    function harvest() external {
        try AmmAdminFacet(diamond).ammHarvest(1) {} catch {}
        _after();
    }

    // ------------------------------------------------------------------
    // fee router, referral, revenue, POL, TWAP
    // ------------------------------------------------------------------

    function routedSwap(uint256 seed, uint256 amount, bool ethIn) external {
        address a = _actor(seed);
        amount = ethIn ? bound(amount, 1e6, 10 ether) : bound(amount, 1e6, 100_000 ether);
        uint256 k = _k();
        vm.prank(a);
        try FeeRouterFacet(diamond).feeRouterSwap(ethIn ? _path(ETH, SEND) : _path(SEND, ETH), amount, 0, a, 100) {
            if (_k() < k) kViolations++;
        } catch {}
        _after();
    }

    function depositSendFees(uint256 seed, uint256 amount) external {
        address a = _actor(seed);
        amount = bound(amount, 1, 10_000 ether);
        vm.prank(a);
        try FeeRouterFacet(diamond).feeRouterDepositFees(SEND, amount) {} catch {}
        _after();
    }

    function convertSendFees(bool asOwner) external {
        vm.prank(asOwner ? owner : actors[0]);
        try FeeRouterFacet(diamond).feeRouterConvertSendFees(0) {} catch {}
        _after();
    }

    function distributeFees() external {
        try FeeRouterFacet(diamond).feeRouterDistribute() {} catch {}
        _after();
    }

    function setSplit(uint256 pol) external {
        vm.prank(owner);
        try FeeRouterAdminFacet(diamond).feeRouterSetSplit(7_500, bound(pol, 0, 2_500)) {} catch {}
        _after();
    }

    function distributeRevenue() external {
        try RevenueFacet(diamond).revenueDistribute() {} catch {}
        _after();
    }

    function claimRevenue(uint256 seed) external {
        vm.prank(_actor(seed));
        try RevenueFacet(diamond).revenueClaim() {} catch {}
        _after();
    }

    function claimReferral(uint256 seed) external {
        vm.prank(_actor(seed));
        try ReferralFacet(diamond).referralClaim() {} catch {}
        _after();
    }

    function updateTwap(uint256 seed) external {
        address a = _actor(seed);
        vm.prank(a == actors[0] ? owner : a);
        try TwapFacet(diamond).twapUpdate(1) {} catch {}
        _after();
    }

    function accumulatePol() external {
        vm.prank(owner);
        try PolFacet(diamond).polAccumulate(0, 0, 0) {} catch {}
        _after();
    }

    function warp(uint256 dt) external {
        vm.warp(block.timestamp + bound(dt, 0, 6 hours));
        _after();
    }
}

/// @dev Invariants over the whole DEX and revenue stack: swaps never lower
///      x*y=k, LP shares never lose value except to rounding, and every
///      module's counters equal what its escrow holds.
contract FbInvariantTest is FbFixture {
    FbHandler internal handler;

    function setUp() public {
        setUpTb(false);
        seedPool(1_000_000 ether, 100 ether);
        address[4] memory actors = [alice, bob, keeper, stranger];
        for (uint256 i; i < 4; ++i) {
            giveEth(actors[i], 1_000 ether);
            giveSend(actors[i], 10_000_000 ether);
            setPower(actors[i], (i + 1) * 10_000 ether); // from the 10,000e18 referral minimum
        }
        giveEth(owner, 100 ether);
        vm.prank(alice);
        referral.referralSet(bob);
        vm.prank(keeper);
        referral.referralSet(alice);
        handler = new FbHandler(diamond, owner, actors);
        targetContract(address(handler));
    }

    /// @dev The handler's actions really land (the invariants are not vacuous).
    function test_HandlerActionsLand() public {
        uint256 k0 = ammView.ammPool(1).reserve0 * ammView.ammPool(1).reserve1;
        handler.routedSwap(0, 5 ether, true); // alice, referred by bob
        handler.swapSendForEth(1, 50_000 ether);
        assertGt(ammView.ammPool(1).reserve0 * ammView.ammPool(1).reserve1, k0);
        assertGt(referral.referralInfo(bob).pending, 0);
        handler.setSplit(2_500);
        handler.distributeFees();
        assertGt(pol.polState().ethHeld, 0);
        handler.depositSendFees(2, 1_000 ether);
        handler.convertSendFees(true);
        assertEq(routerAdmin.feeRouterStats().accumulatedSendFees, 0);
        handler.addLiquidity(3, 1 ether);
        assertGt(bal(stranger, amm.ammLpTokenId(1)), 0);
        handler.removeLiquidity(3, 50);
        handler.harvest();
        assertGt(bal(owner, amm.ammLpTokenId(1)), 0, "protocol fee minted");
        for (uint256 i; i < 6; ++i) {
            handler.updateTwap(0); // seed 0 writes as the owner (bootstrap)
            handler.warp(15 minutes);
        }
        assertGe(twap.twapOracle(1).count, 5);
        assertEq(handler.kViolations(), 0);
        assertEq(handler.shareValueViolations(), 0);
        assertEscrowsBalanced();
    }

    /// forge-config: default.invariant.runs = 48
    /// forge-config: default.invariant.depth = 80
    function invariant_SwapsNeverDecreaseK() public view {
        assertEq(handler.kViolations(), 0);
    }

    /// forge-config: default.invariant.runs = 48
    /// forge-config: default.invariant.depth = 80
    function invariant_LpShareValueNeverDecreases() public view {
        assertEq(handler.shareValueViolations(), 0);
    }

    /// forge-config: default.invariant.runs = 48
    /// forge-config: default.invariant.depth = 80
    function invariant_EscrowsMatchCounters() public view {
        assertEscrowsBalanced();
    }
}
