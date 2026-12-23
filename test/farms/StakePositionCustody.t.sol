// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {FaBase} from "./FaBase.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import {LedgerInsufficientBalance} from "../../contracts/ledger/LibLedger.sol";
import {StakeNotPositionOwner} from "../../contracts/farms/libraries/LibSendStaking.sol";
import {NftPoolFacet} from "../../contracts/farms/NftPoolFacet.sol";
import {NftPoolInit} from "../../contracts/farms/init/NftPoolInit.sol";
import {NftLoanFacet} from "../../contracts/farms/NftLoanFacet.sol";
import {NftLoanInit} from "../../contracts/farms/init/NftLoanInit.sol";
import "../../contracts/farms/libraries/LibSendNftPool.sol";

/// @dev Staking positions in the NFT-finance escrows (R4 review, F1).
///
///      A position's unclaimed SEND reward, its voting record (`stakeSync`)
///      and the right to re-rate it (auto-max-lock, extend, top-up) all go
///      with whoever holds its ledger id, and the ledger has no transfer hook
///      to settle the seller. In a TRADE pool anyone could hold a position for
///      one transaction for the swap fees: claim the pool owner's reward,
///      adopt the position's revenue record (revenue reads history only, so
///      it then paid the renter every epoch), take a farm boost that lasts the
///      whole lock, or switch auto-max-lock on. The NFT pool therefore refuses
///      positions on every entry path. Loans keep them: a pledged position
///      sits in the loan escrow, where nobody can act on it, and goes to the
///      lender with everything it accrued if the loan defaults.
contract StakePositionCustodyTest is FaBase {
    NftPoolFacet internal pools;
    NftLoanFacet internal loans;
    address internal mallory = makeAddr("mallory");

    uint256 internal constant HEROES = uint256(LibLedger.KIND_HERO) << 248;
    uint256 internal constant GEARS = uint256(LibLedger.KIND_GEAR) << 248;
    uint256 internal constant STAKES = uint256(LibLedger.KIND_STAKE) << 248;

    function setUp() public {
        setUpStaking();
        bytes4[] memory s = new bytes4[](4);
        s[0] = NftPoolFacet.nftPoolCreate.selector;
        s[1] = NftPoolFacet.nftPoolBuy.selector;
        s[2] = NftPoolFacet.nftPoolSell.selector;
        s[3] = NftPoolFacet.nftPoolAddLiquidity.selector;
        cutIn(address(new NftPoolFacet()), s, address(new NftPoolInit()), abi.encodeCall(NftPoolInit.initNftPool, ()));
        bytes4[] memory l = new bytes4[](4);
        l[0] = NftLoanFacet.nftLoanCreateOffer.selector;
        l[1] = NftLoanFacet.nftLoanAccept.selector;
        l[2] = NftLoanFacet.nftLoanRepay.selector;
        l[3] = NftLoanFacet.nftLoanClaimDefault.selector;
        cutIn(address(new NftLoanFacet()), l, address(new NftLoanInit()), abi.encodeCall(NftLoanInit.initNftLoan, ()));
        pools = NftPoolFacet(diamond);
        loans = NftLoanFacet(diamond);
        fundStaking(1_000_000 ether);
    }

    function _spec(uint256 collection, NftPoolType t) internal pure returns (NftPoolSpec memory) {
        return NftPoolSpec(collection, t, NftPoolCurve.LINEAR, 1 ether, 0, t == NftPoolType.TRADE ? 100 : 0);
    }

    function _ids(uint256 a) internal pure returns (uint256[] memory x) {
        x = new uint256[](1);
        x[0] = a;
    }

    function _hero(uint256 n) internal pure returns (uint256) {
        return LibLedger.makeId(LibLedger.KIND_HERO, n);
    }

    // ------------------------------------------------------------------
    // the pool refuses positions (each test is one rental the review found)
    // ------------------------------------------------------------------

    /// @dev Was: buy the pooled position, `stakeClaim` the owner's week of
    ///      reward (~498,537 SEND), sell it back for the fees.
    function test_RegressionAPositionCannotBeListedSoItsRewardCannotBeStripped() public {
        uint256 pos = lockAs(alice, 50_000 ether, MAX_LOCK);
        giveEth(alice, 2 ether);
        giveEth(alice, 2 * 0.006 ether); // the opening fees
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(NftPoolStakeNotPoolable.selector, STAKES));
        pools.nftPoolCreate(_spec(STAKES, NftPoolType.TRADE), _ids(stakeId(pos)), 2 ether);
        vm.expectRevert(abi.encodeWithSelector(NftPoolStakeNotPoolable.selector, STAKES));
        pools.nftPoolCreate(_spec(STAKES, NftPoolType.BUY), new uint256[](0), 2 ether); // an ETH-only bid too
        vm.stopPrank();
        vm.warp(block.timestamp + 7 days);
        uint256 accrued = stakeView.stakePending(pos);
        assertGt(accrued, 400_000 ether);
        vm.prank(alice);
        assertEq(stake.stakeClaim(pos), accrued, "the reward stays the holder's");
    }

    /// @dev Was: buy, `stakeToggleAutoMaxLock` (a fresh 4-year commitment of
    ///      the owner's principal), sell back. Adding a position to a pool of
    ///      another collection is refused for what it is, not as a mismatch.
    function test_RegressionAPositionCannotBeAddedToAPoolSoItCannotBeRelocked() public {
        uint256 pos = lockAs(alice, 50_000 ether, 30 days);
        mintTo(alice, _hero(1), 1);
        giveEth(alice, 2 ether);
        giveEth(alice, 1 * 0.006 ether); // the opening fees
        vm.startPrank(alice);
        uint256 poolId = pools.nftPoolCreate(_spec(HEROES, NftPoolType.TRADE), _ids(_hero(1)), 2 ether);
        vm.expectRevert(abi.encodeWithSelector(NftPoolStakeNotPoolable.selector, stakeId(pos)));
        pools.nftPoolAddLiquidity(poolId, _ids(stakeId(pos)), 0);
        vm.stopPrank();
        assertEq(ledger.ledgerOwnerOf(stakeId(pos)), alice);
        assertFalse(stakeView.stakePosition(pos).autoMaxLock);
    }

    /// @dev Was: buy, `stakeSync` and sell back in one transaction; revenue
    ///      then paid the renter the position's share every epoch. Selling a
    ///      position into any pool is refused, so no pool ever holds one.
    function test_RegressionAPositionCannotBeSoldIntoAPoolSoItsRecordCannotBeRented() public {
        uint256 pos = lockAs(mallory, 50_000 ether, MAX_LOCK);
        giveEth(alice, 5 ether);
        giveEth(alice, 0.006 ether); // the opening fee
        vm.prank(alice);
        uint256 poolId = pools.nftPoolCreate(_spec(HEROES, NftPoolType.BUY), new uint256[](0), 5 ether);
        vm.prank(mallory);
        vm.expectRevert(abi.encodeWithSelector(NftPoolStakeNotPoolable.selector, stakeId(pos)));
        pools.nftPoolSell(poolId, _ids(stakeId(pos)), 0, block.timestamp);
        assertEq(ledger.ledgerOwnerOf(stakeId(pos)), mallory);
    }

    /// @dev Was: buy, adopt, `farmStake` at 4x (kept for the whole lock),
    ///      sell back. Seeding a pool of another collection with a position
    ///      is refused too.
    function test_RegressionAPositionCannotSeedAPoolSoItCannotLendAFarmBoost() public {
        uint256 pos = lockAs(alice, 50_000 ether, MAX_LOCK);
        mintTo(alice, _hero(1), 1);
        uint256[] memory ids = new uint256[](2);
        ids[0] = _hero(1);
        ids[1] = stakeId(pos);
        giveEth(alice, 0.006 ether); // the opening fee
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NftPoolStakeNotPoolable.selector, stakeId(pos)));
        pools.nftPoolCreate(_spec(HEROES, NftPoolType.SELL), ids, 0);
        assertEq(ledger.ledgerOwnerOf(stakeId(pos)), alice);
    }

    /// @dev Heroes, gear and drops stay poolable.
    function test_HeroesGearAndDropsStayPoolable() public {
        uint256 gear = LibLedger.makeId(LibLedger.KIND_GEAR, 3);
        uint256 drop = LibLedger.makeId(LibLedger.KIND_DROP, (uint256(5) << 64) | 1);
        uint256 dropKey = LibLedger.makeId(LibLedger.KIND_DROP, uint256(5) << 64);
        mintTo(alice, _hero(1), 1);
        mintTo(alice, gear, 1);
        mintTo(alice, drop, 1);
        giveEth(alice, 3 * 0.006 ether); // the opening fees
        vm.startPrank(alice);
        pools.nftPoolCreate(_spec(HEROES, NftPoolType.SELL), _ids(_hero(1)), 0);
        pools.nftPoolCreate(_spec(GEARS, NftPoolType.SELL), _ids(gear), 0);
        uint256 dropPool = pools.nftPoolCreate(_spec(dropKey, NftPoolType.SELL), _ids(drop), 0);
        vm.stopPrank();
        address esc = LibLedger.escrow("farms.nftPool");
        assertEq(ledger.ledgerOwnerOf(_hero(1)), esc);
        assertEq(ledger.ledgerOwnerOf(gear), esc);
        assertEq(ledger.ledgerOwnerOf(drop), esc);
        giveEth(bob, 2 ether);
        vm.prank(bob);
        pools.nftPoolBuy(dropPool, _ids(drop), 2 ether, block.timestamp);
        assertEq(ledger.ledgerOwnerOf(drop), bob);
    }

    // ------------------------------------------------------------------
    // loans keep positions
    // ------------------------------------------------------------------

    /// @dev Pledges Alice's position (50,000 SEND, 4 years) against Bob's
    ///      any-position offer of 1 ETH for 30 days.
    function _pledge() internal returns (uint256 pos, uint256 loanId) {
        pos = lockAs(alice, 50_000 ether, MAX_LOCK);
        giveEth(bob, 1 ether);
        vm.prank(bob);
        uint256 offerId = loans.nftLoanCreateOffer(STAKES, 0, 1 ether, 1000, 30 days, uint64(block.timestamp + 1 days));
        vm.prank(alice);
        loanId = loans.nftLoanAccept(offerId, stakeId(pos));
        assertEq(ledger.ledgerOwnerOf(stakeId(pos)), LibLedger.escrow("farms.nftLoan"));
    }

    function _expectNoAction(address who, uint256 pos) internal {
        vm.startPrank(who);
        bytes memory notOwner = abi.encodeWithSelector(StakeNotPositionOwner.selector, pos, who);
        vm.expectRevert(notOwner);
        stake.stakeClaim(pos);
        vm.expectRevert(notOwner);
        stake.stakeToggleAutoMaxLock(pos);
        vm.expectRevert(notOwner);
        stake.stakeExtendLock(pos, MAX_LOCK);
        vm.expectRevert(notOwner);
        stake.stakeIncreaseAmount(pos, 100 ether);
        vm.expectRevert(notOwner);
        stakeExit.stakeWithdraw(pos);
        vm.expectRevert(notOwner);
        stakeExit.stakeEarlyWithdraw(pos);
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientBalance.selector, who, stakeId(pos), 0, 1));
        ledger.transfer(who, stakeId(pos), 1);
        stake.stakeSync(pos); // may drop a stale record, never adopts for a non-holder
        vm.stopPrank();
        assertTrue(stakeView.stakePosition(pos).votingHolder != who, "nobody adopts a pledged position");
    }

    /// @dev Nobody (borrower, lender or stranger) can claim, re-rate, close,
    ///      move or adopt a pledged position; on default the lender gets it
    ///      with every SEND it accrued while pledged.
    function test_APledgedPositionCannotBeActedOnAndDefaultsWithItsReward() public {
        (uint256 pos, uint256 loanId) = _pledge();
        giveSend(alice, 100 ether);
        giveSend(bob, 100 ether);
        giveSend(mallory, 100 ether);
        vm.warp(block.timestamp + 7 days);
        _expectNoAction(alice, pos);
        _expectNoAction(bob, pos);
        _expectNoAction(mallory, pos);
        assertEq(stakeView.stakeVotingPower(alice), 0, "a pledged position votes for nobody");

        vm.warp(block.timestamp + 30 days); // past deadline + 1 h grace
        vm.prank(bob);
        loans.nftLoanClaimDefault(loanId);
        assertEq(ledger.ledgerOwnerOf(stakeId(pos)), bob);
        uint256 accrued = stakeView.stakePending(pos);
        assertGt(accrued, 900_000 ether, "37 days of the whole stream, capped by the pot");
        uint256 before = bal(bob, SEND);
        vm.prank(bob);
        assertEq(stake.stakeClaim(pos), accrued);
        assertEq(bal(bob, SEND) - before, accrued, "the lender takes the reward accrued while pledged");
    }

    /// @dev Repaid, the borrower gets the position back with its whole reward.
    function test_ARepaidPositionComesBackWithItsReward() public {
        (uint256 pos, uint256 loanId) = _pledge();
        vm.warp(block.timestamp + 7 days);
        giveEth(alice, 1 ether);
        vm.prank(alice);
        loans.nftLoanRepay(loanId);
        assertEq(ledger.ledgerOwnerOf(stakeId(pos)), alice);
        uint256 accrued = stakeView.stakePending(pos);
        assertGt(accrued, 400_000 ether);
        vm.prank(alice);
        assertEq(stake.stakeClaim(pos), accrued);
    }
}
