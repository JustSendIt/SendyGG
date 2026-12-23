// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {FarmsFixture} from "../farms/FarmsFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {Guarded} from "../../contracts/libraries/Guarded.sol";
import {LibLedger, LedgerInsufficientBalance} from "../../contracts/ledger/LibLedger.sol";
import {LibKdHero, KdHeroBusy} from "../../contracts/kingdoms/libraries/LibKdHero.sol";
import {LibKdMonster} from "../../contracts/kingdoms/libraries/LibKdMonster.sol";
import {NotContractOwner, NotDelegatecalled} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {LendVaultFacet} from "../../contracts/frontier/LendVaultFacet.sol";
import {LendVaultAdminFacet} from "../../contracts/frontier/LendVaultAdminFacet.sol";
import {LendVaultViewFacet} from "../../contracts/frontier/LendVaultViewFacet.sol";
import {LendVaultInit} from "../../contracts/frontier/init/LendVaultInit.sol";
import "../../contracts/frontier/libraries/LibFrLendVault.sol";
import {LibSendlingIds} from "../../contracts/sendlings/libraries/LibSendlingIds.sol";

/// @dev Test-only: gives a Kingdoms hero a monster stake.
contract MockFrVaultMonsterFacet is Guarded {
    function mockFrVaultSetStake(uint256 heroId, uint256 units) external onlyOwner {
        LibKdMonster.s().stake[heroId] = units;
    }
}

contract LendVaultTest is FarmsFixture {
    LendVaultFacet internal vault;
    LendVaultAdminFacet internal vaultAdmin;
    LendVaultViewFacet internal views;
    address internal treasury = makeAddr("treasury");
    address internal dave = makeAddr("dave");
    bytes32 internal constant MODULE = "frontier.lendVault";

    uint256 internal constant T0 = 1_700_000_000;
    uint256 internal constant V = 1e6; // virtual shares
    uint256 internal SHARE;

    function setUp() public {
        setUpTd();
        cutLendVault();
        cutIn(address(new MockFrVaultMonsterFacet()), _one(MockFrVaultMonsterFacet.mockFrVaultSetStake.selector), address(0), "");
        vault = LendVaultFacet(diamond);
        vaultAdmin = LendVaultAdminFacet(diamond);
        views = LendVaultViewFacet(diamond);
        SHARE = views.lendVaultSummary().shareId;
        admin.adminSetTreasury(treasury);
        vm.warp(T0);
        mintTo(bob, heroId(1), 1);
        mintTo(bob, heroId(2), 1);
        mintTo(carol, gearId(1), 1);
        giveEth(alice, 100 ether);
        giveEth(bob, 10 ether);
        giveEth(carol, 10 ether);
        giveEth(dave, 100 ether);
    }

    /// @dev S26: collection-wide terms can't pin a Sendling's Fuel, pocket or outfit, so a borrower could pledge a
    ///      stripped one at the collection's floor. The owner can't open terms for the Sendlings, and a Sendling is
    ///      never pledged.
    function test_S26_ASendlingIsNeverCollateral() public {
        uint256 sendlings = LibSendlingIds.sendlingId(0);
        vm.expectRevert(abi.encodeWithSelector(LendVaultSendlingRefused.selector, sendlings));
        vaultAdmin.lendVaultSetTerms(sendlings, true, 3_000, 1_500, 30 days);
        uint256 sid = LibSendlingIds.sendlingId(3);
        mintTo(bob, sid, 1);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(LendVaultSendlingRefused.selector, sid));
        vault.lendVaultBorrow(sid, 0.1 ether);
    }

    // ------------------------------------------------------------------
    // helpers
    // ------------------------------------------------------------------

    function cutLendVault() internal {
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](3);
        cuts[0] = IDiamond.FacetCut(address(new LendVaultFacet()), ADD, vaultSelectors());
        cuts[1] = IDiamond.FacetCut(address(new LendVaultAdminFacet()), ADD, adminVaultSelectors());
        cuts[2] = IDiamond.FacetCut(address(new LendVaultViewFacet()), ADD, viewSelectors());
        cutIn(cuts, address(new LendVaultInit()), abi.encodeCall(LendVaultInit.initLendVault, ()));
    }

    function vaultSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](8);
        s[0] = LendVaultFacet.lendVaultDeposit.selector;
        s[1] = LendVaultFacet.lendVaultRedeem.selector;
        s[2] = LendVaultFacet.lendVaultWithdraw.selector;
        s[3] = LendVaultFacet.lendVaultBorrow.selector;
        s[4] = LendVaultFacet.lendVaultRepay.selector;
        s[5] = LendVaultFacet.lendVaultSeize.selector;
        s[6] = LendVaultFacet.lendVaultSurrender.selector;
        s[7] = LendVaultFacet.lendVaultBuyDefaulted.selector;
    }

    function adminVaultSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](6);
        s[0] = LendVaultAdminFacet.lendVaultSetTerms.selector;
        s[1] = LendVaultAdminFacet.lendVaultPushFloor.selector;
        s[2] = LendVaultAdminFacet.lendVaultSetFees.selector;
        s[3] = LendVaultAdminFacet.lendVaultSetDepositCap.selector;
        s[4] = LendVaultAdminFacet.lendVaultSetHallPrice.selector;
        s[5] = LendVaultAdminFacet.lendVaultSweepStranded.selector;
    }

    function viewSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](16);
        s[0] = LendVaultViewFacet.lendVaultSummary.selector;
        s[1] = LendVaultViewFacet.lendVaultLimits.selector;
        s[2] = LendVaultViewFacet.lendVaultCollections.selector;
        s[3] = LendVaultViewFacet.lendVaultTerms.selector;
        s[4] = LendVaultViewFacet.lendVaultLoanCount.selector;
        s[5] = LendVaultViewFacet.lendVaultLoan.selector;
        s[6] = LendVaultViewFacet.lendVaultLoansOf.selector;
        s[7] = LendVaultViewFacet.lendVaultActiveLoans.selector;
        s[8] = LendVaultViewFacet.lendVaultHall.selector;
        s[9] = LendVaultViewFacet.lendVaultLoanOfToken.selector;
        s[10] = LendVaultViewFacet.lendVaultDue.selector;
        s[11] = LendVaultViewFacet.lendVaultHasOverdueLoan.selector;
        s[12] = LendVaultViewFacet.lendVaultAccount.selector;
        s[13] = LendVaultViewFacet.lendVaultPreviewDeposit.selector;
        s[14] = LendVaultViewFacet.lendVaultPreviewRedeem.selector;
        s[15] = LendVaultViewFacet.lendVaultPreviewWithdraw.selector;
    }

    function esc() internal pure returns (address) {
        return LibLedger.escrow("frontier.lendVault");
    }

    function deposit(address who, uint256 assets) internal returns (uint256 shares) {
        vm.prank(who);
        shares = vault.lendVaultDeposit(assets, 0);
    }

    function pushHeroFloor(uint256 floorWei) internal {
        vaultAdmin.lendVaultPushFloor(HEROES, floorWei);
    }

    /// @dev alice deposits 10 ETH, the hero floor is 1 ETH (ceiling 0.3 ETH),
    ///      bob borrows 0.3 ETH against hero 1.
    function openLoan() internal returns (uint256 loanId) {
        deposit(alice, 10 ether);
        pushHeroFloor(1 ether);
        vm.prank(bob);
        loanId = vault.lendVaultBorrow(heroId(1), 0.3 ether);
    }

    function interestFor(uint256 principal, uint256 apr, uint256 elapsed) internal pure returns (uint256) {
        return (principal * apr * elapsed) / (365 days * 10_000);
    }

    /// @dev Escrow = books: its ETH is `idle`; running principal and hall
    ///      principal match the counters; every escrowed NFT is a loan's.
    function checkBooks() internal view {
        LendVaultSummary memory v = views.lendVaultSummary();
        assertEq(bal(esc(), ETH), v.idle, "escrow ETH = idle");
        assertEq(v.totalAssets, v.idle + v.principalOutstanding, "totalAssets");
        uint256 running;
        uint256[] memory act = views.lendVaultActiveLoans();
        for (uint256 i; i < act.length; ++i) {
            LendVaultLoan memory l = views.lendVaultLoan(act[i]);
            assertEq(uint256(l.status), uint256(LendVaultStatus.ACTIVE));
            assertEq(ledger.ledgerOwnerOf(l.tokenId), esc(), "pledged NFT in escrow");
            assertEq(views.lendVaultLoanOfToken(l.tokenId), act[i]);
            running += l.principal;
        }
        assertEq(running, v.principalOutstanding, "principalOutstanding");
        uint256 written;
        uint256[] memory hall = views.lendVaultHall();
        for (uint256 i; i < hall.length; ++i) {
            LendVaultLoan memory l = views.lendVaultLoan(hall[i]);
            assertEq(uint256(l.status), uint256(LendVaultStatus.IN_HALL));
            assertEq(ledger.ledgerOwnerOf(l.tokenId), esc(), "hall NFT in escrow");
            written += l.principal;
        }
        assertEq(written, v.seizedPrincipal, "seizedPrincipal");
        assertEq(v.totalShares, ledger.totalSupply(SHARE), "shares");
        // the entry price's pending value: hall recovery exactly, unpaid
        // interest within a couple of wei of the loans' own figures
        uint256 recoverable;
        for (uint256 i; i < hall.length; ++i) {
            LendVaultLoan memory l = views.lendVaultLoan(hall[i]);
            recoverable += l.hallPrice < l.hallDebt ? l.hallPrice : l.hallDebt;
        }
        assertEq(v.hallRecoverable, recoverable, "hallRecoverable");
        uint256 unpaid;
        for (uint256 i; i < act.length; ++i) {
            LendVaultLoan memory l = views.lendVaultLoan(act[i]);
            unpaid += (views.lendVaultDue(act[i]).interest * (10_000 - l.interestFeeBps)) / 10_000;
        }
        assertGe(v.unpaidInterest, unpaid, "unpaid interest is never under-counted");
        assertLe(v.unpaidInterest, unpaid + 2 * act.length + 1, "unpaid interest");
        assertEq(v.entryAssets, v.totalAssets + v.unpaidInterest + v.hallRecoverable, "entryAssets");
    }

    // ------------------------------------------------------------------
    // init
    // ------------------------------------------------------------------

    function test_InitOpensHeroesAndGearAndNamesTheShare() public view {
        LendVaultSummary memory v = views.lendVaultSummary();
        assertEq(v.depositCap, 100 ether);
        assertEq(v.originationFeeBps, 0);
        assertEq(v.interestFeeBps, 0);
        assertEq(v.totalAssets, 0);
        assertEq(v.escrow, esc());
        assertEq(v.treasury, treasury);
        assertEq(SHARE, (uint256(LibLedger.KIND_LP) << 248) | (uint256(keccak256("send.frontier.lendVault.shares")) >> 8));
        assertEq(ledger.ledgerKindOf(SHARE), LibLedger.KIND_LP);
        assertEq(ledger.name(SHARE), "Pooled Vault share");
        assertEq(ledger.symbol(SHARE), "PVS");
        assertEq(ledger.decimals(SHARE), 24);
        uint256[] memory cols = views.lendVaultCollections();
        assertEq(cols.length, 2);
        assertEq(cols[0], HEROES);
        assertEq(cols[1], GEARS);
        LendVaultTermsView memory t = views.lendVaultTerms(HEROES);
        assertTrue(t.enabled);
        assertEq(t.ltvBps, 3_000);
        assertEq(t.aprBps, 1_500);
        assertEq(t.duration, 30 days);
        assertFalse(t.hasFloor);
        assertEq(t.maxPrincipal, 0);
        assertFalse(views.lendVaultTerms(dropCollection(1)).enabled);
        LendVaultLimits memory lim = views.lendVaultLimits();
        assertEq(lim.maxLtvBps, 5_000);
        assertEq(lim.maxAprBps, 20_000);
        assertEq(lim.maxOriginationFeeBps, 100);
        assertEq(lim.maxInterestFeeBps, 2_000);
        assertEq(lim.minLoanDuration, 1 days);
        assertEq(lim.maxLoanDuration, 365 days);
        assertEq(lim.minPrincipal, 0.01 ether);
        assertEq(lim.floorMaxAge, 6 hours);
        assertEq(lim.seizeGrace, 1 hours);
        assertEq(lim.maxActiveLoans, 256);
        assertEq(lim.virtualShares, V);
        assertEq(lim.shareDecimals, 24);
        assertEq(lim.maxDepositCap, 100_000 ether);
        assertEq(lim.maxFloorWei, 10_000 ether);
    }

    function test_InitRunsOnceAndOnlyByDelegatecall() public {
        LendVaultInit again = new LendVaultInit();
        vm.expectRevert(LendVaultAlreadyInitialized.selector);
        cutIn(new IDiamond.FacetCut[](0), address(again), abi.encodeCall(LendVaultInit.initLendVault, ()));
        vm.expectRevert(NotDelegatecalled.selector);
        again.initLendVault();
    }

    // ------------------------------------------------------------------
    // depositors
    // ------------------------------------------------------------------

    function test_DepositMintsSharesWithVirtualOffset() public {
        uint256 shares = deposit(alice, 10 ether);
        assertEq(shares, 10 ether * V);
        assertEq(bal(alice, SHARE), 10 ether * V);
        assertEq(bal(alice, ETH), 90 ether);
        assertEq(bal(esc(), ETH), 10 ether);
        // a second depositor at the same price
        vm.deal(dave, 1 ether);
        vm.prank(dave);
        uint256 s2 = vault.lendVaultDeposit{value: 1 ether}(1 ether, 0);
        assertEq(s2, (1 ether * (10 ether * V + V)) / (10 ether + 1));
        assertEq(bal(dave, ETH), 100 ether, "msg.value was wrapped then spent");
        LendVaultAccount memory a = views.lendVaultAccount(alice);
        assertEq(a.shares, 10 ether * V);
        assertEq(a.assets, (10 ether * V * (11 ether + 1)) / (10 ether * V + s2 + V)); // rounded down
        assertLe(a.assets, 10 ether);
        LendVaultSummary memory v = views.lendVaultSummary();
        assertEq(views.lendVaultPreviewDeposit(1 ether), (1 ether * (v.totalShares + V)) / (v.totalAssets + 1));
        assertEq(views.lendVaultPreviewRedeem(1 ether * V), (1 ether * V * (v.totalAssets + 1)) / (v.totalShares + V));
        checkBooks();
    }

    function test_DepositRefusals() public {
        vm.prank(alice);
        vm.expectRevert(LendVaultZeroAmount.selector);
        vault.lendVaultDeposit(0, 0);

        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(LendVaultDepositAboveMax.selector, 100 ether + 1, 100 ether));
        vault.lendVaultDeposit(100 ether + 1, 0);

        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(LendVaultSlippage.selector, 1 ether * V, 1 ether * V + 1));
        vault.lendVaultDeposit(1 ether, 1 ether * V + 1);

        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientBalance.selector, bob, ETH, 10 ether, 11 ether));
        vault.lendVaultDeposit(11 ether, 0);
    }

    function test_DepositCapCountsLentPrincipal() public {
        vaultAdmin.lendVaultSetDepositCap(10 ether);
        openLoan(); // 10 ETH in, 0.3 out: assets still 10
        assertEq(views.lendVaultSummary().maxDeposit, 0);
        vm.prank(dave);
        vm.expectRevert(abi.encodeWithSelector(LendVaultDepositAboveMax.selector, 1, 0));
        vault.lendVaultDeposit(1, 0);
    }

    function test_PauseStopsDepositsAndBorrowsOnly() public {
        uint256 loanId = openLoan();
        admin.adminSetPaused(MODULE, true);
        assertTrue(views.lendVaultSummary().paused);
        assertEq(views.lendVaultSummary().maxDeposit, 0);
        vm.prank(dave);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        vault.lendVaultDeposit(1 ether, 0);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        vault.lendVaultBorrow(heroId(2), 0.1 ether);
        // the exits stay open
        vm.prank(alice);
        vault.lendVaultRedeem(1 ether * V, 0);
        vm.warp(T0 + 1 days);
        vm.prank(bob);
        vault.lendVaultRepay(loanId, type(uint256).max);
        assertEq(ledger.ledgerOwnerOf(heroId(1)), bob);
        checkBooks();
    }

    function test_RedeemAndWithdrawAreBoundedByIdleEth() public {
        deposit(alice, 1 ether);
        pushHeroFloor(1 ether);
        vm.prank(bob);
        vault.lendVaultBorrow(heroId(1), 0.3 ether);
        LendVaultAccount memory a = views.lendVaultAccount(alice);
        assertEq(a.maxWithdraw, 0.7 ether);
        assertEq(a.maxRedeem, (0.7 ether * (1 ether * V + V)) / (1 ether + 1));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(LendVaultWithdrawAboveMax.selector, 0.7 ether + 1, 0.7 ether));
        vault.lendVaultWithdraw(0.7 ether + 1, type(uint256).max);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(LendVaultRedeemAboveMax.selector, a.maxRedeem + 1, a.maxRedeem));
        vault.lendVaultRedeem(a.maxRedeem + 1, 0);

        uint256 burnt = views.lendVaultPreviewWithdraw(0.7 ether);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(LendVaultSlippage.selector, burnt, burnt - 1));
        vault.lendVaultWithdraw(0.7 ether, burnt - 1);
        vm.prank(alice);
        assertEq(vault.lendVaultWithdraw(0.7 ether, burnt), burnt);
        assertEq(bal(alice, ETH), 99.7 ether);
        assertEq(views.lendVaultSummary().idle, 0);
        checkBooks();
    }

    function test_RedeemRefusals() public {
        deposit(alice, 1 ether);
        vm.prank(alice);
        vm.expectRevert(LendVaultZeroAmount.selector);
        vault.lendVaultRedeem(0, 0);
        vm.prank(alice);
        vm.expectRevert(LendVaultZeroAmount.selector);
        vault.lendVaultRedeem(1, 0); // worth 0 wei
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(LendVaultSlippage.selector, 1 ether, 1 ether + 1));
        vault.lendVaultRedeem(1 ether * V, 1 ether + 1);
        vm.prank(alice);
        vm.expectRevert(LendVaultZeroAmount.selector);
        vault.lendVaultWithdraw(0, 0);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(LendVaultRedeemAboveMax.selector, 1, 0));
        vault.lendVaultRedeem(1, 0);
    }

    // ------------------------------------------------------------------
    // borrowing
    // ------------------------------------------------------------------

    function test_BorrowEscrowsTheNftAndPaysTheDraw() public {
        vaultAdmin.lendVaultSetFees(100, 0); // 1% origination
        uint256 loanId = openLoan();
        assertEq(loanId, 1);
        LendVaultLoan memory l = views.lendVaultLoan(1);
        assertEq(l.id, 1);
        assertEq(l.borrower, bob);
        assertEq(l.tokenId, heroId(1));
        assertEq(l.collection, HEROES);
        assertEq(l.borrowed, 0.3 ether);
        assertEq(l.principal, 0.3 ether);
        assertEq(l.aprBps, 1_500);
        assertEq(l.originationFee, 0.003 ether);
        assertEq(l.startedAt, T0);
        assertEq(l.deadline, T0 + 30 days);
        assertEq(uint256(l.status), uint256(LendVaultStatus.ACTIVE));
        assertEq(ledger.ledgerOwnerOf(heroId(1)), esc());
        assertEq(bal(bob, ETH), 10 ether + 0.297 ether);
        assertEq(bal(treasury, ETH), 0.003 ether);
        LendVaultSummary memory v = views.lendVaultSummary();
        assertEq(v.idle, 9.7 ether);
        assertEq(v.principalOutstanding, 0.3 ether);
        assertEq(v.totalAssets, 10 ether);
        assertEq(v.utilisationBps, 300);
        assertEq(v.activeLoans, 1);
        assertEq(v.totalBorrowed, 0.3 ether);
        assertEq(views.lendVaultLoansOf(bob), one(1));
        assertEq(views.lendVaultActiveLoans(), one(1));
        assertEq(views.lendVaultLoanOfToken(heroId(1)), 1);
        assertEq(views.lendVaultTerms(HEROES).activeLoans, 1);
        assertEq(views.lendVaultLoanCount(), 1);
        checkBooks();
    }

    function test_BorrowRefusals() public {
        deposit(alice, 0.2 ether);
        // floor never pushed
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(LendVaultFloorUnset.selector, HEROES));
        vault.lendVaultBorrow(heroId(1), 0.1 ether);
        pushHeroFloor(1 ether);
        // above the ceiling (30% of 1 ETH)
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(LendVaultPrincipalAboveMax.selector, 0.3 ether + 1, 0.3 ether));
        vault.lendVaultBorrow(heroId(1), 0.3 ether + 1);
        // below the minimum
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(LendVaultPrincipalTooSmall.selector, 0.01 ether - 1));
        vault.lendVaultBorrow(heroId(1), 0.01 ether - 1);
        // more than the vault holds
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(LendVaultInsufficientLiquidity.selector, 0.3 ether, 0.2 ether));
        vault.lendVaultBorrow(heroId(1), 0.3 ether);
        // someone else's NFT
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(LendVaultNotTokenOwner.selector, heroId(1), carol));
        vault.lendVaultBorrow(heroId(1), 0.1 ether);
        // a collection without terms (a drop)
        mintTo(bob, dropId(1, 1), 1);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(LendVaultCollectionClosed.selector, dropCollection(1)));
        vault.lendVaultBorrow(dropId(1, 1), 0.1 ether);
        // a staking position
        mintTo(bob, LibLedger.makeId(LibLedger.KIND_STAKE, 1), 1);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(LendVaultStakeRefused.selector, LibLedger.makeId(LibLedger.KIND_STAKE, 1)));
        vault.lendVaultBorrow(LibLedger.makeId(LibLedger.KIND_STAKE, 1), 0.1 ether);
        // not an NFT
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(LendVaultBadCollection.selector, ETH));
        vault.lendVaultBorrow(ETH, 0.1 ether);
        // the floor goes stale after 6 hours
        vm.warp(T0 + 6 hours + 1);
        assertFalse(views.lendVaultTerms(HEROES).fresh);
        assertEq(views.lendVaultTerms(HEROES).maxPrincipal, 0);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(LendVaultFloorStale.selector, HEROES, T0));
        vault.lendVaultBorrow(heroId(1), 0.1 ether);
        // a closed collection
        pushHeroFloor(1 ether);
        vaultAdmin.lendVaultSetTerms(HEROES, false, 3_000, 1_500, 30 days);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(LendVaultCollectionClosed.selector, HEROES));
        vault.lendVaultBorrow(heroId(1), 0.1 ether);
    }

    function test_BorrowAtExactlyTheFloorAge() public {
        deposit(alice, 1 ether);
        pushHeroFloor(1 ether);
        vm.warp(T0 + 6 hours);
        assertTrue(views.lendVaultTerms(HEROES).fresh);
        vm.prank(bob);
        vault.lendVaultBorrow(heroId(1), 0.3 ether);
    }

    function test_HeroesMustBeIdleAndBare() public {
        deposit(alice, 1 ether);
        pushHeroFloor(1 ether);
        // a hero wearing gear
        seedHero(5, "Geared", 0, 3);
        mintTo(bob, heroId(5), 1);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(LendVaultHeroNotBare.selector, 5));
        vault.lendVaultBorrow(heroId(5), 0.1 ether);
        // a busy hero
        kd.mockTdSetHeroStatus(5, LibKdHero.GOLD_QUEST);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(KdHeroBusy.selector, 5, LibKdHero.GOLD_QUEST));
        vault.lendVaultBorrow(heroId(5), 0.1 ether);
        // a bare hero with a monster stake
        LibKdHero.Hero memory h = heroTemplate("Bare", 0, 3);
        h.gear[0] = 0;
        h.gear[3] = 0;
        kd.mockTdSetHero(6, h);
        mintTo(bob, heroId(6), 1);
        MockFrVaultMonsterFacet(diamond).mockFrVaultSetStake(6, 2);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(LendVaultHeroNotBare.selector, 6));
        vault.lendVaultBorrow(heroId(6), 0.1 ether);
        // bare and idle: accepted
        MockFrVaultMonsterFacet(diamond).mockFrVaultSetStake(6, 0);
        vm.prank(bob);
        vault.lendVaultBorrow(heroId(6), 0.1 ether);
        checkBooks();
    }

    function test_GearAndDropsBorrowAtTheirOwnTerms() public {
        deposit(alice, 5 ether);
        vaultAdmin.lendVaultPushFloor(GEARS, 0.5 ether);
        vaultAdmin.lendVaultSetTerms(dropCollection(1), true, 5_000, 20_000, 1 days);
        vaultAdmin.lendVaultPushFloor(dropCollection(1), 2 ether);
        mintTo(carol, dropId(1, 7), 1);
        vm.startPrank(carol);
        uint256 g = vault.lendVaultBorrow(gearId(1), 0.15 ether);
        uint256 d = vault.lendVaultBorrow(dropId(1, 7), 1 ether);
        vm.stopPrank();
        assertEq(views.lendVaultLoan(g).deadline, T0 + 30 days);
        assertEq(views.lendVaultLoan(d).aprBps, 20_000);
        assertEq(views.lendVaultLoan(d).deadline, T0 + 1 days);
        assertEq(views.lendVaultCollections().length, 3);
        assertEq(views.lendVaultLoansOf(carol), two(1, 2));
        checkBooks();
    }

    function test_TooManyActiveLoans() public {
        deposit(alice, 3 ether);
        vaultAdmin.lendVaultPushFloor(GEARS, 1 ether);
        for (uint256 i = 2; i <= 257; ++i) {
            mintTo(dave, gearId(i), 1);
            vm.prank(dave);
            vault.lendVaultBorrow(gearId(i), 0.01 ether);
        }
        assertEq(views.lendVaultSummary().activeLoans, 256);
        mintTo(dave, gearId(300), 1);
        vm.prank(dave);
        vm.expectRevert(LendVaultTooManyActiveLoans.selector);
        vault.lendVaultBorrow(gearId(300), 0.01 ether);
    }

    // ------------------------------------------------------------------
    // repaying
    // ------------------------------------------------------------------

    function test_RepayInterestFirstThenPrincipalThenReturnsTheNft() public {
        vaultAdmin.lendVaultSetFees(0, 1_000); // 10% of interest
        uint256 loanId = openLoan();
        vm.warp(T0 + 10 days);
        uint256 i10 = interestFor(0.3 ether, 1_500, 10 days);
        LendVaultDue memory d = views.lendVaultDue(loanId);
        assertEq(d.principal, 0.3 ether);
        assertEq(d.interest, i10);
        assertEq(d.total, 0.3 ether + i10);
        assertEq(d.deadline, T0 + 30 days);
        assertEq(d.seizableAt, T0 + 30 days + 1 hours + 1);
        assertFalse(d.seizable);

        // a partial payment smaller than the interest
        vm.prank(bob);
        assertEq(vault.lendVaultRepay(loanId, i10 / 2), i10 / 2);
        LendVaultLoan memory l = views.lendVaultLoan(loanId);
        assertEq(l.accruedInterest, i10 - i10 / 2);
        assertEq(l.principal, 0.3 ether);
        assertEq(bal(treasury, ETH), (i10 / 2) / 10);

        // a partial payment into the principal
        vm.prank(bob);
        vault.lendVaultRepay(loanId, (i10 - i10 / 2) + 0.1 ether);
        l = views.lendVaultLoan(loanId);
        assertEq(l.accruedInterest, 0);
        assertEq(l.principal, 0.2 ether);
        assertEq(views.lendVaultSummary().principalOutstanding, 0.2 ether);
        checkBooks();

        // interest now runs on 0.2 ETH; overpaying is trimmed
        vm.warp(T0 + 20 days);
        uint256 i20 = interestFor(0.2 ether, 1_500, 10 days);
        uint256 before = bal(bob, ETH);
        vm.prank(bob);
        uint256 paid = vault.lendVaultRepay(loanId, 5 ether);
        assertEq(paid, 0.2 ether + i20);
        assertEq(bal(bob, ETH), before - paid);
        l = views.lendVaultLoan(loanId);
        assertEq(uint256(l.status), uint256(LendVaultStatus.REPAID));
        assertEq(l.interestPaid, i10 + i20);
        assertEq(l.closedAt, T0 + 20 days);
        assertEq(ledger.ledgerOwnerOf(heroId(1)), bob);
        assertEq(views.lendVaultLoanOfToken(heroId(1)), 0);
        assertEq(views.lendVaultActiveLoans().length, 0);
        uint256 fees = (i10 / 2) / 10 + ((i10 - i10 / 2) / 10) + i20 / 10;
        assertEq(bal(treasury, ETH), fees);
        LendVaultSummary memory v = views.lendVaultSummary();
        assertEq(v.idle, 10 ether + i10 + i20 - fees);
        assertEq(v.totalInterestEarned, i10 + i20 - fees);
        checkBooks();
    }

    function test_InterestIsSimpleAndAYearIsFifteenPercent() public {
        uint256 loanId = openLoan();
        vm.warp(T0 + 365 days); // past this loan's 30-day deadline, not yet seized
        assertEq(views.lendVaultDue(loanId).interest, 0.045 ether);
    }

    function test_AnyoneMayRepayButTheNftGoesToTheBorrower() public {
        uint256 loanId = openLoan();
        vm.warp(T0 + 1 days);
        vm.deal(dave, 1 ether);
        vm.prank(dave);
        vault.lendVaultRepay{value: 1 ether}(loanId, type(uint256).max);
        assertEq(ledger.ledgerOwnerOf(heroId(1)), bob);
        assertGt(bal(dave, ETH), 100 ether, "the unused msg.value stays in dave's ledger");
    }

    function test_RepayRefusals() public {
        uint256 loanId = openLoan();
        vm.prank(bob);
        vm.expectRevert(LendVaultNothingToRepay.selector);
        vault.lendVaultRepay(loanId, 0);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(LendVaultNoSuchLoan.selector, 2));
        vault.lendVaultRepay(2, 1);
        vm.prank(bob);
        vault.lendVaultRepay(loanId, type(uint256).max); // same second: no interest
        assertEq(views.lendVaultLoan(loanId).interestPaid, 0);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(LendVaultLoanNotActive.selector, loanId));
        vault.lendVaultRepay(loanId, 1);
    }

    function test_RepayAfterTheDeadlineUntilSeized() public {
        uint256 loanId = openLoan();
        vm.warp(T0 + 40 days);
        assertTrue(views.lendVaultDue(loanId).seizable);
        vm.prank(bob);
        vault.lendVaultRepay(loanId, type(uint256).max);
        assertEq(ledger.ledgerOwnerOf(heroId(1)), bob);
        assertFalse(views.lendVaultHasOverdueLoan());
    }

    function test_InterestRaisesTheSharePrice() public {
        uint256 loanId = openLoan();
        vm.warp(T0 + 30 days);
        vm.prank(bob);
        uint256 paid = vault.lendVaultRepay(loanId, type(uint256).max);
        uint256 interest = paid - 0.3 ether;
        vm.prank(alice);
        uint256 out = vault.lendVaultRedeem(10 ether * V, 0);
        // alice gets her 10 ETH and the interest, less the rounding the virtual wei keeps
        assertApproxEqAbs(out, 10 ether + interest, 1);
        assertLe(out, 10 ether + interest);
        checkBooks();
    }

    // ------------------------------------------------------------------
    // default: freeze, seize, surrender, hall
    // ------------------------------------------------------------------

    function test_OverdueLoanFreezesDepositsAndWithdrawalsUntilSeized() public {
        uint256 loanId = openLoan();
        vm.warp(T0 + 30 days); // the deadline itself: not yet overdue
        assertFalse(views.lendVaultHasOverdueLoan());
        assertFalse(views.lendVaultDue(loanId).overdue);
        vm.warp(T0 + 30 days + 1 hours); // overdue, inside the grace hour
        assertTrue(views.lendVaultHasOverdueLoan());
        assertTrue(views.lendVaultDue(loanId).overdue);
        assertFalse(views.lendVaultDue(loanId).seizable);
        vm.prank(dave);
        vm.expectRevert(abi.encodeWithSelector(LendVaultNotSeizable.selector, loanId, T0 + 30 days + 1 hours + 1));
        vault.lendVaultSeize(loanId);

        vm.warp(T0 + 30 days + 1 hours + 1);
        assertTrue(views.lendVaultHasOverdueLoan());
        assertTrue(views.lendVaultSummary().frozen);
        assertEq(views.lendVaultSummary().maxDeposit, 0);
        assertEq(views.lendVaultAccount(alice).maxRedeem, 0);
        assertEq(views.lendVaultAccount(alice).maxWithdraw, 0);
        vm.prank(dave);
        vm.expectRevert(LendVaultFrozen.selector);
        vault.lendVaultDeposit(1 ether, 0);
        vm.prank(alice);
        vm.expectRevert(LendVaultFrozen.selector);
        vault.lendVaultRedeem(1 ether, 0);
        vm.prank(alice);
        vm.expectRevert(LendVaultFrozen.selector);
        vault.lendVaultWithdraw(1 ether, type(uint256).max);

        // anyone seizes; the loss is recognised and the freeze lifts
        uint256 debt = 0.3 ether + interestFor(0.3 ether, 1_500, 30 days + 1 hours + 1);
        vm.prank(dave);
        vault.lendVaultSeize(loanId);
        LendVaultLoan memory l = views.lendVaultLoan(loanId);
        assertEq(uint256(l.status), uint256(LendVaultStatus.IN_HALL));
        assertEq(l.hallDebt, debt);
        assertEq(l.hallPrice, debt);
        assertFalse(views.lendVaultHasOverdueLoan());
        LendVaultSummary memory v = views.lendVaultSummary();
        assertEq(v.principalOutstanding, 0);
        assertEq(v.seizedPrincipal, 0.3 ether);
        assertEq(v.totalAssets, 9.7 ether);
        assertEq(v.totalWrittenOff, 0.3 ether);
        assertEq(v.hallCount, 1);
        assertEq(views.lendVaultHall(), one(loanId));
        assertEq(ledger.ledgerOwnerOf(heroId(1)), esc());
        checkBooks();
        // depositors leave at the written-down price; with every wei idle and
        // the share price below one wei per virtual share, a dust of shares
        // worth less than a wei stays behind
        uint256 max = views.lendVaultAccount(alice).maxRedeem;
        assertLt(max, 10 ether * V);
        assertGt(max, 10 ether * V - V);
        vm.prank(alice);
        uint256 out = vault.lendVaultRedeem(max, 0);
        assertApproxEqAbs(out, 9.7 ether, 1);
        checkBooks();
    }

    function test_SurrenderIsTheBorrowersAnytimeExit() public {
        uint256 loanId = openLoan();
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(LendVaultNotBorrower.selector, loanId, carol));
        vault.lendVaultSurrender(loanId);
        vm.warp(T0 + 1 days);
        vm.prank(bob);
        vault.lendVaultSurrender(loanId);
        LendVaultLoan memory l = views.lendVaultLoan(loanId);
        assertEq(uint256(l.status), uint256(LendVaultStatus.IN_HALL));
        assertEq(l.hallDebt, 0.3 ether + interestFor(0.3 ether, 1_500, 1 days));
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(LendVaultLoanNotActive.selector, loanId));
        vault.lendVaultSurrender(loanId);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(LendVaultLoanNotActive.selector, loanId));
        vault.lendVaultRepay(loanId, 1 ether);
        checkBooks();
    }

    function test_HallSaleAtTheDebtMakesTheVaultWhole() public {
        uint256 loanId = openLoan();
        vm.warp(T0 + 31 days);
        vault.lendVaultSeize(loanId);
        uint256 debt = views.lendVaultLoan(loanId).hallDebt;
        vm.prank(dave);
        vm.expectRevert(abi.encodeWithSelector(LendVaultPriceAboveMax.selector, debt, debt - 1));
        vault.lendVaultBuyDefaulted(loanId, debt - 1);
        vm.prank(dave);
        assertEq(vault.lendVaultBuyDefaulted(loanId, debt), debt);
        assertEq(ledger.ledgerOwnerOf(heroId(1)), dave);
        LendVaultLoan memory l = views.lendVaultLoan(loanId);
        assertEq(uint256(l.status), uint256(LendVaultStatus.SOLD));
        assertEq(l.hallProceeds, debt);
        assertEq(l.hallBuyer, dave);
        LendVaultSummary memory v = views.lendVaultSummary();
        assertEq(v.seizedPrincipal, 0);
        assertEq(v.idle, 9.7 ether + debt);
        assertEq(v.totalRecovered, debt);
        assertEq(v.hallCount, 0);
        assertEq(views.lendVaultLoanOfToken(heroId(1)), 0);
        vm.prank(dave);
        vm.expectRevert(abi.encodeWithSelector(LendVaultNotInHall.selector, loanId));
        vault.lendVaultBuyDefaulted(loanId, 10 ether);
        checkBooks();
    }

    function test_HallSurplusGoesToTheBorrowerAndAShortfallStaysALoss() public {
        // two defaults: one repriced above its debt, one below
        deposit(alice, 10 ether);
        pushHeroFloor(1 ether);
        vm.startPrank(bob);
        uint256 a = vault.lendVaultBorrow(heroId(1), 0.3 ether);
        uint256 b = vault.lendVaultBorrow(heroId(2), 0.3 ether);
        vault.lendVaultSurrender(a);
        vault.lendVaultSurrender(b);
        vm.stopPrank();
        uint256 debt = views.lendVaultLoan(a).hallDebt;
        assertEq(debt, 0.3 ether, "surrendered in the same second: no interest");
        vaultAdmin.lendVaultSetHallPrice(a, 0.5 ether);
        vaultAdmin.lendVaultSetHallPrice(b, 0.1 ether);
        uint256 bobBefore = bal(bob, ETH);
        vm.startPrank(dave);
        vault.lendVaultBuyDefaulted(a, 0.5 ether);
        vault.lendVaultBuyDefaulted(b, 0.1 ether);
        vm.stopPrank();
        assertEq(bal(bob, ETH), bobBefore + 0.2 ether, "surplus to the borrower");
        assertEq(bal(dave, ETH), 100 ether - 0.6 ether);
        LendVaultSummary memory v = views.lendVaultSummary();
        assertEq(v.idle, 9.4 ether + 0.3 ether + 0.1 ether);
        assertEq(v.totalAssets, 9.8 ether, "the shortfall of 0.2 ETH is the depositors' loss");
        checkBooks();
    }

    // ------------------------------------------------------------------
    // owner
    // ------------------------------------------------------------------

    function test_OwnerSettersAreBoundedAndOwnerOnly() public {
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        vaultAdmin.lendVaultSetTerms(HEROES, true, 1, 1, 1 days);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        vaultAdmin.lendVaultPushFloor(HEROES, 1);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        vaultAdmin.lendVaultSetFees(0, 0);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        vaultAdmin.lendVaultSetDepositCap(1);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        vaultAdmin.lendVaultSetHallPrice(1, 1 ether);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        vaultAdmin.lendVaultSweepStranded(ETH, alice);
        vm.stopPrank();

        vm.expectRevert(abi.encodeWithSelector(LendVaultLtvTooHigh.selector, 5_001));
        vaultAdmin.lendVaultSetTerms(HEROES, true, 5_001, 1_500, 30 days);
        vm.expectRevert(abi.encodeWithSelector(LendVaultAprTooHigh.selector, 20_001));
        vaultAdmin.lendVaultSetTerms(HEROES, true, 3_000, 20_001, 30 days);
        vm.expectRevert(abi.encodeWithSelector(LendVaultBadDuration.selector, 1 days - 1));
        vaultAdmin.lendVaultSetTerms(HEROES, true, 3_000, 1_500, 1 days - 1);
        vm.expectRevert(abi.encodeWithSelector(LendVaultBadDuration.selector, 365 days + 1));
        vaultAdmin.lendVaultSetTerms(HEROES, true, 3_000, 1_500, 365 days + 1);
        vm.expectRevert(abi.encodeWithSelector(LendVaultStakeRefused.selector, STAKES));
        vaultAdmin.lendVaultSetTerms(STAKES, true, 3_000, 1_500, 30 days);
        vm.expectRevert(abi.encodeWithSelector(LendVaultBadCollection.selector, heroId(1)));
        vaultAdmin.lendVaultSetTerms(heroId(1), true, 3_000, 1_500, 30 days);
        vm.expectRevert(abi.encodeWithSelector(LendVaultFloorTooHigh.selector, 10_000 ether + 1));
        vaultAdmin.lendVaultPushFloor(HEROES, 10_000 ether + 1);
        vm.expectRevert(abi.encodeWithSelector(LendVaultStakeRefused.selector, STAKES));
        vaultAdmin.lendVaultPushFloor(STAKES, 1 ether);
        vm.expectRevert(abi.encodeWithSelector(LendVaultFeeTooHigh.selector, 101));
        vaultAdmin.lendVaultSetFees(101, 0);
        vm.expectRevert(abi.encodeWithSelector(LendVaultFeeTooHigh.selector, 2_001));
        vaultAdmin.lendVaultSetFees(0, 2_001);
        vm.expectRevert(abi.encodeWithSelector(LendVaultCapTooHigh.selector, 100_000 ether + 1));
        vaultAdmin.lendVaultSetDepositCap(100_000 ether + 1);

        // the limits themselves are accepted and take effect at once
        vaultAdmin.lendVaultSetTerms(HEROES, true, 5_000, 20_000, 365 days);
        vaultAdmin.lendVaultPushFloor(HEROES, 10_000 ether);
        vaultAdmin.lendVaultSetFees(100, 2_000);
        vaultAdmin.lendVaultSetDepositCap(100_000 ether);
        LendVaultTermsView memory t = views.lendVaultTerms(HEROES);
        assertEq(t.ltvBps, 5_000);
        assertEq(t.floorWei, 10_000 ether);
        assertEq(t.staleAt, T0 + 6 hours);
        assertEq(views.lendVaultSummary().interestFeeBps, 2_000);
        assertEq(views.lendVaultCollections().length, 2, "re-setting a listed collection adds no entry");
    }

    function test_HallPriceBounds() public {
        uint256 loanId = openLoan();
        vm.expectRevert(abi.encodeWithSelector(LendVaultNotInHall.selector, loanId));
        vaultAdmin.lendVaultSetHallPrice(loanId, 1 ether);
        vm.prank(bob);
        vault.lendVaultSurrender(loanId);
        vm.expectRevert(abi.encodeWithSelector(LendVaultBadHallPrice.selector, 0.01 ether - 1));
        vaultAdmin.lendVaultSetHallPrice(loanId, 0.01 ether - 1);
        vm.expectRevert(abi.encodeWithSelector(LendVaultBadHallPrice.selector, 10_000 ether + 1));
        vaultAdmin.lendVaultSetHallPrice(loanId, 10_000 ether + 1);
        vaultAdmin.lendVaultSetHallPrice(loanId, 0.01 ether);
        assertEq(views.lendVaultLoan(loanId).hallPrice, 0.01 ether);
        vm.expectRevert(abi.encodeWithSelector(LendVaultNoSuchLoan.selector, 9));
        vaultAdmin.lendVaultSetHallPrice(9, 1 ether);
    }

    function test_SweepReturnsOnlyWhatTheBooksDoNotHold() public {
        uint256 loanId = openLoan();
        vm.expectRevert(abi.encodeWithSelector(LendVaultNothingToSweep.selector, ETH));
        vaultAdmin.lendVaultSweepStranded(ETH, owner);
        vm.expectRevert(abi.encodeWithSelector(LendVaultNothingToSweep.selector, heroId(1)));
        vaultAdmin.lendVaultSweepStranded(heroId(1), owner);
        vm.expectRevert(LendVaultZeroAddress.selector);
        vaultAdmin.lendVaultSweepStranded(ETH, address(0));
        // strays: ETH, an NFT and some shares sent to the escrow by hand
        vm.startPrank(dave);
        ledger.transfer(esc(), ETH, 1 ether);
        vm.stopPrank();
        vm.prank(bob);
        ledger.transfer(esc(), heroId(2), 1);
        vm.prank(alice);
        ledger.transfer(esc(), SHARE, 5);
        assertEq(vaultAdmin.lendVaultSweepStranded(ETH, dave), 1 ether);
        assertEq(vaultAdmin.lendVaultSweepStranded(heroId(2), bob), 1);
        assertEq(vaultAdmin.lendVaultSweepStranded(SHARE, alice), 5);
        assertEq(ledger.ledgerOwnerOf(heroId(2)), bob);
        // a hall NFT is the depositors', never a stray
        vm.prank(bob);
        vault.lendVaultSurrender(loanId);
        vm.expectRevert(abi.encodeWithSelector(LendVaultNothingToSweep.selector, heroId(1)));
        vaultAdmin.lendVaultSweepStranded(heroId(1), owner);
        checkBooks();
    }

    // ------------------------------------------------------------------
    // regressions (independent review): nobody captures value by timing
    // ------------------------------------------------------------------

    /// @dev The review's proof, now failing to profit. Bob borrows, surrenders
    ///      at once (the exit price drops by the principal), deposits the room
    ///      under the cap, buys his hero back and redeems, all in one go.
    ///      Before the fix he walked away 2.79 ETH up and Alice's 10 ETH was
    ///      worth 7.21. The deposit now pays the entry price, which still
    ///      counts what the hall sale recovers.
    function test_Regression_SurrenderDepositBuybackCannotDrainDepositors() public {
        deposit(alice, 10 ether);
        pushHeroFloor(10 ether); // ceiling 3 ETH at the default 30% LTV
        giveEth(bob, 100 ether);
        uint256 bobStart = bal(bob, ETH);
        uint256 aliceStart = views.lendVaultAccount(alice).assets;

        vm.startPrank(bob);
        uint256 loanId = vault.lendVaultBorrow(heroId(1), 3 ether);
        vault.lendVaultSurrender(loanId);
        LendVaultSummary memory mid = views.lendVaultSummary();
        assertEq(mid.totalAssets, 7 ether, "the exit price wrote the principal off");
        assertEq(mid.entryAssets, 10 ether, "the entry price still counts the recovery");
        uint256 room = mid.maxDeposit;
        uint256 shares = vault.lendVaultDeposit(room, 0);
        vault.lendVaultBuyDefaulted(loanId, type(uint256).max);
        vault.lendVaultRedeem(shares, 0);
        vm.stopPrank();

        assertEq(ledger.ledgerOwnerOf(heroId(1)), bob);
        assertLe(int256(bal(bob, ETH)) - int256(bobStart), 0, "bob gains nothing");
        assertGe(views.lendVaultAccount(alice).assets, aliceStart - 1, "alice loses nothing");
        checkBooks();
    }

    /// @dev Someone who sees a hall purchase coming deposits just before it and
    ///      redeems just after: they paid for the recovery, so they get nothing.
    function test_Regression_FrontRunningAHallSaleCapturesNothing() public {
        uint256 loanId = openLoan();
        vm.warp(T0 + 31 days);
        vault.lendVaultSeize(loanId);
        uint256 aliceStart = views.lendVaultAccount(alice).assets;
        uint256 daveStart = bal(dave, ETH);
        uint256 shares = deposit(dave, 50 ether);
        vm.prank(carol);
        vault.lendVaultBuyDefaulted(loanId, 1 ether);
        vm.prank(dave);
        vault.lendVaultRedeem(shares, 0);
        assertLe(bal(dave, ETH), daveStart, "dave gains nothing");
        assertGt(views.lendVaultAccount(alice).assets, aliceStart, "the recovery is alice's");
        checkBooks();
    }

    /// @dev Someone who sees a big repayment coming deposits just before it
    ///      and redeems just after: the entry price already counted the
    ///      depositors' part of the unpaid interest.
    function test_Regression_FrontRunningARepaymentCapturesNothing() public {
        vaultAdmin.lendVaultSetFees(0, 1_000);
        deposit(alice, 10 ether);
        pushHeroFloor(10 ether);
        vm.prank(bob);
        uint256 loanId = vault.lendVaultBorrow(heroId(1), 3 ether);
        vm.warp(T0 + 29 days);
        uint256 net = (views.lendVaultDue(loanId).interest * 9_000) / 10_000;
        assertApproxEqAbs(views.lendVaultSummary().unpaidInterest, net, 2);
        uint256 aliceStart = views.lendVaultAccount(alice).assets;
        uint256 daveStart = bal(dave, ETH);
        uint256 shares = deposit(dave, 80 ether);
        vm.prank(bob);
        vault.lendVaultRepay(loanId, type(uint256).max);
        vm.prank(dave);
        vault.lendVaultRedeem(shares, 0);
        assertLe(bal(dave, ETH), daveStart, "dave gains nothing");
        assertApproxEqAbs(views.lendVaultAccount(alice).assets, aliceStart + net, 3, "the interest is alice's");
        checkBooks();
    }

    /// @dev Inside the grace hour a loan is visibly overdue but counted at
    ///      par: deposits and withdrawals already wait, and a repayment
    ///      inside the hour lifts the freeze.
    function test_Regression_TheFreezeStartsAtTheDeadline() public {
        uint256 loanId = openLoan();
        vm.warp(T0 + 30 days + 1);
        assertTrue(views.lendVaultSummary().frozen);
        vm.prank(alice);
        vm.expectRevert(LendVaultFrozen.selector);
        vault.lendVaultRedeem(1 ether * V, 0);
        vm.prank(alice);
        vm.expectRevert(LendVaultFrozen.selector);
        vault.lendVaultWithdraw(1 ether, type(uint256).max);
        vm.prank(dave);
        vm.expectRevert(LendVaultFrozen.selector);
        vault.lendVaultDeposit(1 ether, 0);
        vm.prank(bob);
        vault.lendVaultRepay(loanId, type(uint256).max);
        assertFalse(views.lendVaultSummary().frozen);
        vm.prank(alice);
        vault.lendVaultRedeem(1 ether * V, 0);
        checkBooks();
    }

    /// @dev Raising the interest fee reaches only loans drawn afterwards.
    function test_Regression_InterestFeeIsFixedWhenTheLoanIsDrawn() public {
        vaultAdmin.lendVaultSetFees(0, 1_000);
        uint256 loanId = openLoan();
        assertEq(views.lendVaultLoan(loanId).interestFeeBps, 1_000);
        vaultAdmin.lendVaultSetFees(0, 2_000);
        vm.warp(T0 + 10 days);
        uint256 interest = views.lendVaultDue(loanId).interest;
        vm.prank(bob);
        vault.lendVaultRepay(loanId, type(uint256).max);
        assertEq(bal(treasury, ETH), interest / 10, "10%, the fee when it was drawn");
        pushHeroFloor(1 ether);
        vm.prank(bob);
        uint256 second = vault.lendVaultBorrow(heroId(2), 0.3 ether);
        assertEq(views.lendVaultLoan(second).interestFeeBps, 2_000);
        checkBooks();
    }

    function test_RepricingTheHallMovesTheEntryPrice() public {
        uint256 loanId = openLoan();
        vm.prank(bob);
        vault.lendVaultSurrender(loanId);
        assertEq(views.lendVaultSummary().hallRecoverable, 0.3 ether);
        vaultAdmin.lendVaultSetHallPrice(loanId, 0.1 ether);
        assertEq(views.lendVaultSummary().hallRecoverable, 0.1 ether);
        vaultAdmin.lendVaultSetHallPrice(loanId, 2 ether); // above the debt: only the debt is recovered
        assertEq(views.lendVaultSummary().hallRecoverable, 0.3 ether);
        checkBooks();
        vm.prank(dave);
        vault.lendVaultBuyDefaulted(loanId, 2 ether);
        assertEq(views.lendVaultSummary().hallRecoverable, 0);
        checkBooks();
    }

    function testFuzz_DepositingAroundARepaymentNeverGains(uint96 rawDeposit, uint32 rawWait, uint16 rawFee) public {
        uint256 fee = bound(uint256(rawFee), 0, 2_000);
        vaultAdmin.lendVaultSetFees(0, fee);
        deposit(alice, 5 ether);
        pushHeroFloor(1 ether);
        vm.prank(bob);
        uint256 loanId = vault.lendVaultBorrow(heroId(1), 0.3 ether);
        vm.warp(T0 + bound(uint256(rawWait), 0, 30 days));
        uint256 d = bound(uint256(rawDeposit), 1 ether / 1000, 90 ether);
        uint256 daveStart = bal(dave, ETH);
        uint256 shares = deposit(dave, d);
        vm.prank(bob);
        vault.lendVaultRepay(loanId, type(uint256).max);
        uint256 max = views.lendVaultAccount(dave).maxRedeem;
        vm.prank(dave);
        vault.lendVaultRedeem(shares < max ? shares : max, 0);
        assertLe(bal(dave, ETH), daveStart);
        checkBooks();
    }

    // ------------------------------------------------------------------
    // value conservation
    // ------------------------------------------------------------------

    function test_ConservationThroughAWholeStory() public {
        vaultAdmin.lendVaultSetFees(50, 1_000);
        deposit(alice, 4 ether);
        deposit(dave, 2 ether);
        pushHeroFloor(1 ether);
        vaultAdmin.lendVaultPushFloor(GEARS, 0.4 ether);
        vm.prank(bob);
        uint256 a = vault.lendVaultBorrow(heroId(1), 0.25 ether);
        vm.prank(carol);
        uint256 b = vault.lendVaultBorrow(gearId(1), 0.12 ether);
        checkBooks();
        vm.warp(T0 + 3 days);
        vm.prank(bob);
        vault.lendVaultRepay(a, 0.1 ether);
        checkBooks();
        vm.warp(T0 + 31 days);
        vault.lendVaultSeize(b);
        checkBooks();
        vm.prank(bob);
        vault.lendVaultRepay(a, type(uint256).max);
        checkBooks();
        vm.prank(alice);
        vault.lendVaultBuyDefaulted(b, 1 ether);
        checkBooks();
        // everyone leaves; only rounding dust may stay behind
        uint256 aliceShares = bal(alice, SHARE);
        uint256 daveShares = bal(dave, SHARE);
        vm.prank(alice);
        vault.lendVaultRedeem(aliceShares, 0);
        vm.prank(dave);
        vault.lendVaultRedeem(daveShares, 0);
        checkBooks();
        assertEq(ledger.totalSupply(SHARE), 0);
        assertLe(views.lendVaultSummary().idle, 2, "at most a wei of dust per depositor");
        // ETH in = ETH out: nothing was created or lost by the module
        uint256 total = bal(alice, ETH) + bal(bob, ETH) + bal(carol, ETH) + bal(dave, ETH) + bal(treasury, ETH)
            + bal(esc(), ETH);
        assertEq(total, 220 ether);
    }

    function testFuzz_DepositThenRedeemNeverGains(uint96 first, uint96 second) public {
        uint256 x = bound(uint256(first), 1, 50 ether);
        uint256 y = bound(uint256(second), 1, 50 ether);
        deposit(alice, x);
        uint256 shares = deposit(dave, y);
        uint256 max = views.lendVaultAccount(dave).maxRedeem;
        assertEq(max, shares);
        vm.prank(dave);
        uint256 out = vault.lendVaultRedeem(shares, 0);
        assertLe(out, y);
        checkBooks();
    }
}
