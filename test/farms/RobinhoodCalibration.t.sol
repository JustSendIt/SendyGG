// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {FaBase} from "./FaBase.sol";
import {FbFixture} from "./base/FbFixture.sol";
import {FcBase} from "./FcBase.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import {LibSendMath} from "../../contracts/farms/libraries/LibSendMath.sol";
import {StakeConfig} from "../../contracts/farms/libraries/LibSendStaking.sol";
import {LibSendTwap, TwapReservesBelowFloor} from "../../contracts/farms/libraries/LibSendTwap.sol";
import {LibSendGrant} from "../../contracts/farms/libraries/LibSendGrant.sol";
import {LibSendBounty} from "../../contracts/farms/libraries/LibSendBounty.sol";
import {LibSendBribe} from "../../contracts/farms/libraries/LibSendBribe.sol";
import {LibSendPremium} from "../../contracts/farms/libraries/LibSendPremium.sol";
import {LibSendFarm} from "../../contracts/farms/libraries/LibSendFarm.sol";
import {LibSendLadder} from "../../contracts/farms/libraries/LibSendLadder.sol";
import {LibSendReferral} from "../../contracts/farms/libraries/LibSendReferral.sol";
import {LibSendRevenue} from "../../contracts/farms/libraries/LibSendRevenue.sol";
import {LibSendDrop} from "../../contracts/farms/libraries/LibSendDrop.sol";
import {MockVotingPowerFacet} from "../../contracts/mocks/MockVotingPowerFacet.sol";
import {GrantFacet} from "../../contracts/farms/GrantFacet.sol";
import {BountyFacet} from "../../contracts/farms/BountyFacet.sol";

/// @dev The Send defaults fit Robinhood Chain's real $SEND (CALIBRATE.md):
///      10,000,000,000 supply, ~13.2M SEND per ETH (2026-10-24). tokens
///      amounts are x10 (same share of supply); SEND amounts that mirror an
///      ETH figure use 10,000,000 SEND per ETH.
uint256 constant SEND_PER_ETH = 10_000_000; // the calibration rate (Robinhood: ~13.2M)

/// @dev Staking: a real holder's bag fits one position.
contract RobinhoodStakingFitTest is FaBase {
    function setUp() public {
        setUpStaking();
    }

    function test_A39MillionSendHolderStakesInOnePosition() public {
        uint256 id = lockAs(alice, 39_000_000 ether, MAX_LOCK);
        assertEq(stakeView.stakePosition(id).amount, 39_000_000 ether);
        assertEq(stakeView.stakeVotingPower(alice), 156_000_000 ether, "4.0x of 39M");
    }

    function test_LaunchCapsAreOneAndTwentyPercentOfSupply() public view {
        StakeConfig memory c = stakeView.stakeConfig();
        assertEq(c.maxStakePerPosition, 100_000_000 ether, "1% of 10,000,000,000");
        assertEq(c.maxTotalStaked, 2_000_000_000 ether, "20%");
        assertEq(c.minStake, 1_000 ether, "100 tokens x10: ~0.0001 ETH");
        assertEq(c.rewardRate, 8.243 ether, "the original deploy script's 0.8243 tokens/s x10");
        assertEq(c.maxRewardRate, 10 ether);
        assertEq(c.minNotifyAmount, 10_000 ether);
    }

    function test_AWholeHolderBaseFitsUnderTheTotalCap() public {
        for (uint256 i; i < 5; ++i) {
            lockAs(makeAddr(string.concat("whale", vm.toString(i))), 100_000_000 ether, 30 days); // 1% of supply each
        }
        assertEq(stakeView.stakeStats().totalStaked, 500_000_000 ether);
    }
}

/// @dev TWAP: the √(r0·r1) floor refuses a dust pool at Robinhood's price and
///      accepts the real one.
contract RobinhoodTwapFitTest is FbFixture {
    function setUp() public {
        setUpTb(false);
        giveEth(owner, 1 ether);
    }

    function test_APoolOf0003EthFailsTheFloor() public {
        (uint256 poolId,) = seedPool(39_600 ether, 0.003 ether); // 0.003 ETH at 13.2M SEND/ETH
        (,, uint256 r0, uint256 r1) = amm.ammReserves(poolId);
        uint256 liquidity = LibSendMath.sqrt(r0 * r1);
        assertGe(liquidity, 10 ether, "the source's 10e18 floor would have accepted it");
        vm.expectRevert(abi.encodeWithSelector(TwapReservesBelowFloor.selector, liquidity, 1e21));
        twap.twapUpdate(poolId);
    }

    function test_TheRobinhoodPoolClearsTheFloor() public {
        (uint256 poolId,) = seedPool(73_400_000 ether, 5.54 ether); // the live pool on 2026-10-24
        twap.twapUpdate(poolId);
        assertEq(twap.twapOracle(poolId).minLiquidity, LibSendTwap.DEFAULT_MIN_LIQUIDITY);
    }

    function test_TheFloorIsAboutAQuarterEthASide() public pure {
        // at 13.2M SEND/ETH, sqrt(x ETH * 13.2M x SEND) = 1e21 for x ~ 0.275 ETH
        uint256 eth = 0.28 ether;
        assertGe(LibSendMath.sqrt(eth * eth * 13_200_000), LibSendTwap.DEFAULT_MIN_LIQUIDITY);
        eth = 0.27 ether;
        assertLt(LibSendMath.sqrt(eth * eth * 13_200_000), LibSendTwap.DEFAULT_MIN_LIQUIDITY);
    }
}

/// @dev Community modules: tokens bars x10, ETH-mirroring SEND amounts at 1e7.
contract RobinhoodCommunityFitTest is FcBase {
    function setUp() public {
        setUpTc();
    }

    function test_ThresholdsAreTenTimesTheSource() public pure {
        assertEq(LibSendGrant.PROPOSAL_FEE, 420_690 ether);
        assertEq(LibSendGrant.MIN_ABSOLUTE_QUORUM, 40_000e18);
        assertEq(LibSendBounty.MIN_VOTE_BALANCE, 10_000e18);
        assertEq(LibSendBounty.MIN_COMPLETION_VOTES, 30_000e18);
        assertEq(LibSendBounty.MIN_SUBMIT_BALANCE, 5_000e18);
        assertEq(LibSendBribe.MIN_BRIBE_CLAIM_QUORUM, 1_000e18);
        assertEq(LibSendFarm.MIN_STAKE, 1_000e18);
        assertEq(LibSendFarm.MIN_NOTIFY_AMOUNT, 10_000e18);
        assertEq(LibSendFarm.MAX_REWARD_RATE, 10e18);
        assertEq(LibSendLadder.MIN_STAKE, 1_000e18);
        assertEq(LibSendReferral.MIN_REFERRAL_STAKE_POWER, 10_000e18);
        assertEq(LibSendRevenue.MIN_DISTRIBUTE_STAKE, 10_000e18);
        assertEq(LibSendPremium.DEFAULT_SEND_PER_MONTH, 100_000 ether);
    }

    function test_SendAmountsBesideEthAmountsAreValueEquivalent() public pure {
        assertEq(LibSendGrant.MIN_MILESTONE_SEND, LibSendGrant.MIN_MILESTONE_ETH * SEND_PER_ETH);
        assertEq(LibSendBounty.DEFAULT_MIN_REWARD_SEND, LibSendBounty.DEFAULT_MIN_REWARD * SEND_PER_ETH);
        assertEq(LibSendBounty.MAX_MIN_REWARD_SEND, LibSendBounty.MAX_MIN_REWARD * SEND_PER_ETH);
        assertEq(LibSendBribe.DEFAULT_MIN_TOKEN_BRIBE, LibSendBribe.MIN_BRIBE_AMOUNT * SEND_PER_ETH);
        assertEq(LibSendDrop.MAX_MINT_PRICE_SEND, LibSendDrop.MAX_MINT_PRICE * SEND_PER_ETH);
    }

    /// @dev A holder of ~0.08 ETH of SEND can pay the grant fee; the 0.001-ETH
    ///      SEND bounty is ~10,000 SEND.
    function test_ARealHolderCanProposeAGrantAndPostABounty() public {
        cutVotingPower();
        cutGrant();
        cutBounty();
        address holder = makeAddr("holder");
        MockVotingPowerFacet(diamond).mockSetVotingPower(holder, 1_000e18);
        giveSend(holder, 1_000_000 ether); // ~0.076 ETH at 13.2M SEND/ETH
        giveEth(holder, 1 ether);
        vm.startPrank(holder);
        GrantFacet(diamond).grantFund(1 ether, 0);
        LibSendGrant.MilestonePlan[] memory plan = new LibSendGrant.MilestonePlan[](1);
        plan[0] = LibSendGrant.MilestonePlan(0.1 ether, 0, 0);
        GrantFacet(diamond).grantPropose(makeAddr("artist"), "a mural", plan);
        BountyFacet(diamond).bountyCreate("a meme", block.timestamp + 7 days, LibLedger.SEND, 10_000 ether);
        vm.stopPrank();
        assertEq(bal(holder, LibLedger.SEND), 1_000_000 ether - 420_690 ether - 10_000 ether);
    }
}
