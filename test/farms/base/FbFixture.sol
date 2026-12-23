// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {SendFixture} from "../../base/SendFixture.sol";
import {FbSelectors} from "./FbSelectors.sol";
import {IDiamond} from "../../../contracts/interfaces/IDiamond.sol";
import {LibLedger} from "../../../contracts/ledger/LibLedger.sol";
import {AmmFacet} from "../../../contracts/farms/AmmFacet.sol";
import {AmmViewFacet} from "../../../contracts/farms/AmmViewFacet.sol";
import {AmmAdminFacet} from "../../../contracts/farms/AmmAdminFacet.sol";
import {TwapFacet} from "../../../contracts/farms/TwapFacet.sol";
import {ReferralFacet} from "../../../contracts/farms/ReferralFacet.sol";
import {RevenueFacet} from "../../../contracts/farms/RevenueFacet.sol";
import {PolFacet} from "../../../contracts/farms/PolFacet.sol";
import {PolAdminFacet} from "../../../contracts/farms/PolAdminFacet.sol";
import {FeeRouterFacet} from "../../../contracts/farms/FeeRouterFacet.sol";
import {FeeRouterAdminFacet} from "../../../contracts/farms/FeeRouterAdminFacet.sol";
import {AmmInit} from "../../../contracts/farms/init/AmmInit.sol";
import {TwapInit} from "../../../contracts/farms/init/TwapInit.sol";
import {ReferralInit} from "../../../contracts/farms/init/ReferralInit.sol";
import {RevenueInit} from "../../../contracts/farms/init/RevenueInit.sol";
import {PolInit} from "../../../contracts/farms/init/PolInit.sol";
import {FeeRouterInit} from "../../../contracts/farms/init/FeeRouterInit.sol";
import {MockVotingPowerFacet} from "../../../contracts/mocks/MockVotingPowerFacet.sol";
import {MockFbVotingPowerFacet} from "../../../contracts/mocks/MockFbVotingPowerFacet.sol";
import {LibSendAmm} from "../../../contracts/farms/libraries/LibSendAmm.sol";
import {LibSendTwap} from "../../../contracts/farms/libraries/LibSendTwap.sol";
import {LibSendReferral} from "../../../contracts/farms/libraries/LibSendReferral.sol";
import {LibSendRevenue, RevenueStatsView} from "../../../contracts/farms/libraries/LibSendRevenue.sol";
import {LibSendPol, PolStateView} from "../../../contracts/farms/libraries/LibSendPol.sol";
import {LibSendFeeRouter, FeeRouterStatsView} from "../../../contracts/farms/libraries/LibSendFeeRouter.sol";
import {ReferralConfigView} from "../../../contracts/farms/libraries/LibSendReferral.sol";
import {TwapConfigView} from "../../../contracts/farms/libraries/LibSendTwap.sol";

/// @dev Base for agent FB's tests: a Send diamond with the six Send DEX and
///      revenue modules cut in (each with its initialiser, as world.json does)
///      plus a veSEND voting-power mock, and helpers to seed the SEND/ETH pool,
///      bootstrap its TWAP and check that every module's counters match what
///      its escrow holds.
abstract contract FbFixture is SendFixture, FbSelectors {
    uint256 internal constant ETH = LibLedger.ETH;
    uint256 internal constant SEND = LibLedger.SEND;
    uint256 internal constant START = 1_700_000_000;
    /// @dev What opening the SEND/ETH pool costs its opener (LibSendAmm.OPENING_FEE).
    uint256 internal constant OPENING_FEE = 0.006 ether;

    AmmFacet internal amm;
    AmmViewFacet internal ammView;
    AmmAdminFacet internal ammAdmin;
    TwapFacet internal twap;
    ReferralFacet internal referral;
    RevenueFacet internal revenue;
    PolFacet internal pol;
    PolAdminFacet internal polAdmin;
    FeeRouterFacet internal router;
    FeeRouterAdminFacet internal routerAdmin;
    MockVotingPowerFacet internal votes;
    MockFbVotingPowerFacet internal votesTb;

    address internal lp = makeAddr("lp");
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    address internal keeper = makeAddr("keeper");
    address internal stranger = makeAddr("stranger");

    /// @param historyVotes true cuts in MockFbVotingPowerFacet (power with
    ///        history), false the shared MockVotingPowerFacet.
    function setUpTb(bool historyVotes) internal {
        vm.warp(START);
        setUpSend();
        IDiamond.FacetCut[] memory c3 = new IDiamond.FacetCut[](3);
        c3[0] = IDiamond.FacetCut(address(new AmmFacet()), ADD, ammFacetSelectors());
        c3[1] = IDiamond.FacetCut(address(new AmmViewFacet()), ADD, ammViewFacetSelectors());
        c3[2] = IDiamond.FacetCut(address(new AmmAdminFacet()), ADD, ammAdminFacetSelectors());
        cutIn(c3, address(new AmmInit()), abi.encodeCall(AmmInit.initAmm, ()));
        cutIn(address(new TwapFacet()), twapFacetSelectors(), address(new TwapInit()), abi.encodeCall(TwapInit.initTwap, ()));
        cutIn(
            address(new ReferralFacet()),
            referralFacetSelectors(),
            address(new ReferralInit()),
            abi.encodeCall(ReferralInit.initReferral, ())
        );
        cutIn(
            address(new RevenueFacet()),
            revenueFacetSelectors(),
            address(new RevenueInit()),
            abi.encodeCall(RevenueInit.initRevenue, ())
        );
        IDiamond.FacetCut[] memory c2 = new IDiamond.FacetCut[](2);
        c2[0] = IDiamond.FacetCut(address(new PolFacet()), ADD, polFacetSelectors());
        c2[1] = IDiamond.FacetCut(address(new PolAdminFacet()), ADD, polAdminFacetSelectors());
        cutIn(c2, address(new PolInit()), abi.encodeCall(PolInit.initPol, ()));
        c2[0] = IDiamond.FacetCut(address(new FeeRouterFacet()), ADD, feeRouterFacetSelectors());
        c2[1] = IDiamond.FacetCut(address(new FeeRouterAdminFacet()), ADD, feeRouterAdminFacetSelectors());
        cutIn(c2, address(new FeeRouterInit()), abi.encodeCall(FeeRouterInit.initFeeRouter, ()));
        if (historyVotes) {
            cutIn(address(new MockFbVotingPowerFacet()), mockTbVotingPowerFacetSelectors(), address(0), "");
        } else {
            cutIn(address(new MockVotingPowerFacet()), mockVotingPowerFacetSelectors(), address(0), "");
        }

        amm = AmmFacet(diamond);
        ammView = AmmViewFacet(diamond);
        ammAdmin = AmmAdminFacet(diamond);
        twap = TwapFacet(diamond);
        referral = ReferralFacet(diamond);
        revenue = RevenueFacet(diamond);
        pol = PolFacet(diamond);
        polAdmin = PolAdminFacet(diamond);
        router = FeeRouterFacet(diamond);
        routerAdmin = FeeRouterAdminFacet(diamond);
        votes = MockVotingPowerFacet(diamond);
        votesTb = MockFbVotingPowerFacet(diamond);
    }

    // ------------------------------------------------------------------
    // helpers
    // ------------------------------------------------------------------

    function path(uint256 a, uint256 b) internal pure returns (uint256[] memory p) {
        p = new uint256[](2);
        p[0] = a;
        p[1] = b;
    }

    function ethToSend() internal pure returns (uint256[] memory) {
        return path(ETH, SEND);
    }

    function sendToEth() internal pure returns (uint256[] memory) {
        return path(SEND, ETH);
    }

    /// @dev `lp` deposits `sendAmount` SEND and `ethAmount` ETH into the SEND/ETH pool.
    function seedPool(uint256 sendAmount, uint256 ethAmount) internal returns (uint256 poolId, uint256 liquidity) {
        giveSend(lp, sendAmount);
        giveEth(lp, ethAmount);
        if (amm.ammPoolOf(SEND, ETH) == 0) giveEth(lp, OPENING_FEE); // the first add opens the pool
        vm.prank(lp);
        (,, liquidity) = amm.ammAddLiquidity(SEND, ETH, sendAmount, ethAmount, 0, 0, lp, type(uint256).max);
        poolId = amm.ammPoolOf(SEND, ETH);
    }

    /// @dev Owner writes observations 1-4 (15 minutes apart), a keeper the
    ///      5th; after this a 15-30 minute consult works.
    function bootstrapTwap(uint256 poolId) internal {
        giveEth(owner, 1 ether);
        giveEth(keeper, 1 ether);
        for (uint256 i; i < 4; ++i) {
            if (i > 0) vm.warp(block.timestamp + 15 minutes);
            touch();
            twap.twapUpdate(poolId);
        }
        vm.warp(block.timestamp + 15 minutes);
        touch();
        vm.prank(keeper);
        twap.twapUpdate(poolId);
    }

    /// @dev Keeps the pool "touched" (a tiny round-trip swap) so TWAP updates
    ///      are not forced into bypass by the 2-hour idle rule.
    function touch() internal {
        uint256 poolId = amm.ammPoolOf(SEND, ETH);
        if (poolId == 0) return;
        giveEth(stranger, 1e12);
        vm.prank(stranger);
        amm.ammSwapExactIn(ethToSend(), 1e12, 0, stranger, type(uint256).max);
    }

    /// @dev One keeper update after `dt` seconds, with a pool touch first.
    function keeperUpdate(uint256 poolId, uint256 dt) internal returns (bool bypassed) {
        vm.warp(block.timestamp + dt);
        touch();
        if (bal(keeper, ETH) < 1e16) giveEth(keeper, 1 ether);
        vm.prank(keeper);
        bypassed = twap.twapUpdate(poolId);
    }

    function setPower(address account, uint256 power) internal {
        votes.mockSetVotingPower(account, power);
    }

    function setPowerTb(address account, uint256 power) internal {
        votesTb.mockTbSetVotingPower(account, power);
    }

    /// @dev Every module's counters equal what its escrow holds.
    function assertEscrowsBalanced() internal view {
        address ammEsc = LibLedger.escrow(LibSendAmm.MODULE);
        (uint256 rEth, uint256 heldEth) = ammView.ammAccounted(ETH);
        (uint256 rSend, uint256 heldSend) = ammView.ammAccounted(SEND);
        assertEq(heldEth, rEth, "amm ETH escrow == reserves");
        assertEq(heldSend, rSend, "amm SEND escrow == reserves");
        uint256 poolId = amm.ammPoolOf(SEND, ETH);
        if (poolId != 0) {
            (,, uint256 r0, uint256 r1) = amm.ammReserves(poolId);
            assertEq(bal(ammEsc, ETH), r0, "pool ETH reserve");
            assertEq(bal(ammEsc, SEND), r1, "pool SEND reserve");
        }
        TwapConfigView memory tc = twap.twapConfig();
        assertEq(bal(LibLedger.escrow(LibSendTwap.MODULE), ETH), tc.accumulatedFees, "twap escrow == fees");
        ReferralConfigView memory rc = referral.referralConfig();
        assertEq(bal(LibLedger.escrow(LibSendReferral.MODULE), ETH), rc.totalPendingETH, "referral escrow == pending");
        RevenueStatsView memory rs = revenue.revenueStats();
        assertEq(bal(LibLedger.escrow(LibSendRevenue.MODULE), ETH), rs.inbox + rs.unclaimed, "revenue escrow");
        PolStateView memory ps = pol.polState();
        address polEsc = LibLedger.escrow(LibSendPol.MODULE);
        assertEq(bal(polEsc, ETH), ps.ethHeld, "pol ETH");
        assertEq(bal(polEsc, SEND), ps.sendHeld, "pol SEND");
        if (ps.lpTokenId != 0) assertEq(bal(polEsc, ps.lpTokenId), ps.lpHeld, "pol LP");
        FeeRouterStatsView memory fs = routerAdmin.feeRouterStats();
        address frEsc = LibLedger.escrow(LibSendFeeRouter.MODULE);
        assertEq(bal(frEsc, ETH), fs.accumulatedETHFees, "fee router ETH");
        assertEq(bal(frEsc, SEND), fs.accumulatedSendFees, "fee router SEND");
    }
}
