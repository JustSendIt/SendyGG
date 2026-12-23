// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {RhAccountsFixture} from "./RhAccountsFixture.sol";
import {NotContractOwner} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {LibLedger, LedgerInsufficientBalance} from "../../contracts/ledger/LibLedger.sol";
import "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import "../../contracts/sendrh/RhAccountsTypes.sol";
import {RhModerationFacet} from "../../contracts/sendrh/RhModerationFacet.sol";

/// @dev A $SEND whose balances can't be read.
contract MockRhUnreadableToken {
    function balanceOf(address) external pure returns (uint256) {
        revert("node down");
    }
}

/// @dev Test-only stand-in for rhPoints' `rhSettleDecay`: it records every
///      call with the account's `readOnlyUntil` at that moment, and can be
///      told to revert.
contract MockRhDecayFacet {
    bytes32 private constant SLOT = keccak256("test.sendrh.accounts.decay");

    struct Log {
        uint256[] accounts;
        uint64[] readOnlyUntil;
        bool fail;
    }

    function _log() private pure returns (Log storage l) {
        bytes32 slot = SLOT;
        assembly ("memory-safe") {
            l.slot := slot
        }
    }

    function rhSettleDecay(uint256 account) external {
        Log storage l = _log();
        if (l.fail) revert("decay says no");
        l.accounts.push(account);
        l.readOnlyUntil.push(LibRhAccounts.s().accounts[account].readOnlyUntil);
    }

    function mockRhDecayLog() external view returns (uint256[] memory, uint64[] memory) {
        return (_log().accounts, _log().readOnlyUntil);
    }

    function mockRhDecayReset(bool fail) external {
        Log storage l = _log();
        delete l.accounts;
        delete l.readOnlyUntil;
        l.fail = fail;
    }
}

contract RhAccountsModerationTest is RhAccountsFixture, IRhAccountsModuleEvents {
    uint256 internal constant ALICE = 0xA11CE;
    uint256 internal constant BOB = 0xB0B;
    uint256 internal constant CAROL = 0xCA201;
    address internal alice = vm.addr(ALICE);
    address internal bob = vm.addr(BOB);
    address internal carol = vm.addr(CAROL);
    address internal treasury = makeAddr("treasury");
    uint256 internal constant DAY_PRICE = 122_000 ether;
    uint256 internal constant PERM_PRICE = 4_880_000 ether;
    uint256 internal constant SEND = 2; // LibLedger.SEND

    function setUp() public {
        setUpRh(false);
        join(ALICE, "alice"); // 1
        join(BOB, "bob"); // 2
        admin.adminSetTreasury(treasury);
    }

    function _strike(uint256 account, bool sybil) internal {
        vm.prank(moderator);
        mod.rhStrike(account, keccak256("too fast"), sybil);
    }

    function _restrict(uint256 account, uint256 days_) internal {
        vm.prank(moderator);
        mod.rhRestrict(account, days_, keccak256("moderation"));
    }

    function _buyOut(address payer) internal returns (uint256) {
        vm.prank(payer);
        return mod.rhBuyOut(type(uint256).max);
    }

    function _check(uint256 account) internal returns (uint8) {
        vm.prank(makeAddr("anyone"));
        return mod.rhProbationCheck(account);
    }

    // ------------------------------------------------------------------
    // the ladder
    // ------------------------------------------------------------------

    function test_TheStrikeLadder() public {
        vm.expectEmit(true, true, true, true, diamond);
        emit RhStruck(1, 1, 1, uint64(T0 + 1 days), keccak256("too fast"), false, moderator);
        _strike(1, false);
        RhStandingView memory s = views.rhAccountStanding(1);
        assertTrue(s.readOnly);
        assertFalse(s.permanent);
        assertEq(s.until, T0 + 1 days);
        assertEq(s.level, 1);
        assertEq(s.strikes, 1);
        assertEq(s.mult, 1);
        assertEq(s.reason, keccak256("too fast"));
        assertEq(s.flaggedAt, T0);
        assertEq(s.buyOutCost, DAY_PRICE);
        assertEq(s.holdSeconds, 1 days);
        assertFalse(views.rhIsActive(1));

        // no new strike while a sanction runs
        vm.prank(moderator);
        vm.expectRevert(abi.encodeWithSelector(RhAlreadyReadOnly.selector, 1, uint64(T0 + 1 days)));
        mod.rhStrike(1, 0, false);

        vm.warp(T0 + 1 days);
        assertTrue(views.rhIsActive(1), "a timed sanction ends by itself");
        _strike(1, false);
        s = views.rhAccountStanding(1);
        assertEq(s.until, T0 + 8 days, "the second strike is a week");
        assertEq(s.level, 2);
        assertEq(s.buyOutCost, 7 * DAY_PRICE);
        assertEq(s.holdSeconds, 7 days);

        vm.warp(T0 + 8 days);
        _strike(1, false);
        s = views.rhAccountStanding(1);
        assertEq(s.until, RH_PERMANENT, "the third is permanent");
        assertTrue(s.permanent);
        assertEq(s.level, 3);
        assertEq(s.strikes, 3);
        assertEq(s.buyOutCost, PERM_PRICE);
        assertEq(s.holdSeconds, 40 days);
        vm.warp(T0 + 3650 days);
        assertFalse(views.rhIsActive(1), "permanent means year 3000");
    }

    /// rhCalls' spam trap self-calls rhFlagAccount: the strike ladder, run
    /// by the diamond only, never reverting on an account already read-only.
    function test_AModuleFlagStrikesOnTheSameLadder() public {
        vm.expectRevert(abi.encodeWithSelector(RhOnlyDiamond.selector, moderator));
        vm.prank(moderator);
        mod.rhFlagAccount(1, "spam");

        vm.prank(diamond);
        mod.rhFlagAccount(1, "spam");
        RhStandingView memory s = views.rhAccountStanding(1);
        assertEq(s.strikes, 1);
        assertEq(s.until, T0 + 1 days);
        assertEq(s.mult, 1, "an automatic flag is never the sybil double");

        vm.prank(diamond);
        mod.rhFlagAccount(1, "spam again"); // already read-only: no strike, no revert
        s = views.rhAccountStanding(1);
        assertEq(s.strikes, 1);
        assertEq(s.until, T0 + 1 days);

        vm.warp(T0 + 1 days);
        vm.prank(diamond);
        mod.rhFlagAccount(1, "spam");
        assertEq(views.rhAccountStanding(1).until, T0 + 1 days + 7 days, "the second rung");
    }

    function test_StrikesNeverExpire() public {
        _strike(1, false);
        vm.warp(T0 + 365 days);
        _strike(1, false);
        assertEq(views.rhAccountStanding(1).until, T0 + 372 days, "a year later the second strike is still a week");
    }

    function test_ASybilRingPaysDouble() public {
        _strike(1, true);
        RhStandingView memory s = views.rhAccountStanding(1);
        assertEq(s.mult, 2);
        assertEq(s.until, T0 + 1 days, "the ladder is the same for every offence");
        assertEq(s.buyOutCost, 2 * DAY_PRICE);
    }

    function test_StrikeRefusals() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhNotModerator.selector, alice));
        mod.rhStrike(2, 0, false);
        vm.prank(moderator);
        vm.expectRevert(abi.encodeWithSelector(RhUnknownAccount.selector, 3));
        mod.rhStrike(3, 0, false);
    }

    // ------------------------------------------------------------------
    // a moderator's restriction
    // ------------------------------------------------------------------

    function test_ModeratorRestrictAndLift() public {
        vm.expectEmit(true, true, true, true, diamond);
        emit RhRestricted(1, 3, uint64(T0 + 3 days), keccak256("moderation"), moderator);
        _restrict(1, 3);
        RhStandingView memory s = views.rhAccountStanding(1);
        assertEq(s.until, T0 + 3 days);
        assertEq(s.level, 1);
        assertEq(s.strikes, 0, "a restriction is not a strike");
        assertEq(s.buyOutCost, 3 * DAY_PRICE);
        assertEq(s.holdSeconds, 3 days);

        _restrict(1, 0); // replaces it: permanent
        s = views.rhAccountStanding(1);
        assertTrue(s.permanent);
        assertEq(s.level, 3);
        assertEq(s.buyOutCost, PERM_PRICE);

        vm.expectEmit(true, true, true, true, diamond);
        emit RhUnrestricted(1, moderator);
        vm.prank(moderator);
        mod.rhUnrestrict(1);
        s = views.rhAccountStanding(1);
        assertFalse(s.readOnly);
        assertEq(s.level, 0);
        assertEq(s.reason, 0);
        assertTrue(views.rhIsActive(1));

        _restrict(1, 365);
        assertEq(views.rhAccountStanding(1).until, T0 + 365 days);
        vm.prank(moderator);
        vm.expectRevert(abi.encodeWithSelector(RhDaysOutOfRange.selector, 366));
        mod.rhRestrict(1, 366, 0);
    }

    function test_NeverOnAModeratorOrTheOwner() public {
        uint256 m = join(0x30D, "mod_account");
        adm.rhSetModerator(vm.addr(0x30D), true);
        vm.prank(moderator);
        vm.expectRevert(abi.encodeWithSelector(RhProtectedAccount.selector, m));
        mod.rhRestrict(m, 1, 0);
        vm.prank(moderator);
        vm.expectRevert(abi.encodeWithSelector(RhProtectedAccount.selector, m));
        mod.rhUnrestrict(m);
        uint256 o = acc.rhJoin("the_owner", ADULT, ""); // the owner's own wallet
        vm.prank(moderator);
        vm.expectRevert(abi.encodeWithSelector(RhProtectedAccount.selector, o));
        mod.rhRestrict(o, 0, 0);
        // a strike is refused on them too (the lead's decision: the same check as a restriction)
        vm.prank(moderator);
        vm.expectRevert(abi.encodeWithSelector(RhProtectedAccount.selector, m));
        mod.rhStrike(m, keccak256("x"), false);
        vm.prank(moderator);
        vm.expectRevert(abi.encodeWithSelector(RhProtectedAccount.selector, o));
        mod.rhStrike(o, keccak256("x"), true);
        assertFalse(views.rhAccountStanding(m).readOnly);
    }

    function test_RestrictRefusals() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhNotModerator.selector, alice));
        mod.rhRestrict(2, 1, 0);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhNotModerator.selector, alice));
        mod.rhUnrestrict(2);
        vm.prank(moderator);
        vm.expectRevert(abi.encodeWithSelector(RhUnknownAccount.selector, 7));
        mod.rhRestrict(7, 1, 0);
    }

    // ------------------------------------------------------------------
    // the buy-out
    // ------------------------------------------------------------------

    function test_BuyOutMovesLedgerSendToTheTreasury() public {
        giveSend(alice, 500_000 ether);
        _strike(1, false);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhBuyOutAboveMax.selector, DAY_PRICE, DAY_PRICE - 1));
        mod.rhBuyOut(DAY_PRICE - 1);

        vm.expectEmit(true, true, true, true, diamond);
        emit RhBoughtOut(1, alice, DAY_PRICE, uint64(T0 + 1 days), 500_000 ether - DAY_PRICE);
        vm.prank(alice);
        uint256 cost = mod.rhBuyOut(DAY_PRICE);
        assertEq(cost, DAY_PRICE);
        assertEq(bal(treasury, SEND), DAY_PRICE, "the payment is real ledger SEND, to the treasury");
        assertEq(bal(alice, SEND), 500_000 ether - DAY_PRICE);
        assertTrue(views.rhIsActive(1), "lifted at once");
        RhStandingView memory s = views.rhAccountStanding(1);
        assertTrue(s.probation);
        assertEq(s.holdUntil, T0 + 1 days);
        assertEq(s.floor, 500_000 ether - DAY_PRICE, "hold what you hold now");
        assertEq(s.level, 1, "the level stays, as on the site");

        // not read-only any more
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhNotReadOnly.selector, 1));
        mod.rhBuyOut(type(uint256).max);
    }

    function test_AnyWalletOfTheAccountMayPay() public {
        RhWalletConsent memory c = consent(CAROL, 1, T0 + 10 minutes);
        vm.prank(alice);
        link.rhLinkWallet(c);
        giveSend(carol, 300_000 ether);
        _restrict(1, 2);
        _buyOut(carol);
        assertEq(bal(treasury, SEND), 2 * DAY_PRICE);
        assertEq(bal(carol, SEND), 300_000 ether - 2 * DAY_PRICE);
    }

    function test_TheBuyOutsPriceFollowsTheSanction() public {
        giveSend(alice, 20_000_000 ether);
        _restrict(1, 30);
        _buyOut(alice);
        assertEq(bal(treasury, SEND), 30 * DAY_PRICE, "$25 a day, restated");
        assertEq(views.rhAccountStanding(1).holdUntil, T0 + 30 days);
        _strike(1, true); // a strike during probation replaces it
        RhStandingView memory s = views.rhAccountStanding(1);
        assertFalse(s.probation);
        assertEq(s.floor, 0);
        _buyOut(alice);
        assertEq(bal(treasury, SEND), 30 * DAY_PRICE + 2 * DAY_PRICE, "a sybil ring pays double");
        vm.warp(T0 + 1 days);
        _strike(1, false); // the second strike
        vm.warp(T0 + 8 days);
        _strike(1, false); // the third: permanent
        _buyOut(alice);
        assertEq(bal(treasury, SEND), 32 * DAY_PRICE + PERM_PRICE, "a permanent sanction costs the flat price");
        assertEq(views.rhAccountStanding(1).holdUntil, T0 + 8 days + 40 days);
    }

    function test_BuyOutRefusals() public {
        _strike(1, false);
        // no SEND
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientBalance.selector, alice, SEND, 0, DAY_PRICE));
        mod.rhBuyOut(type(uint256).max);
        // never relayed, never a self-call
        vm.prank(diamond);
        vm.expectRevert(LibRhAccounts.RhWalletOnly.selector);
        mod.rhBuyOut(type(uint256).max);
        bytes memory call = abi.encodeCall(RhModerationFacet.rhBuyOut, (type(uint256).max));
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhNotRelayable.selector, RhModerationFacet.rhBuyOut.selector));
        acc.rhRelay(1, call);
        // a stranger has no account
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(RhNoAccount.selector, carol));
        mod.rhBuyOut(type(uint256).max);
        // paused
        giveSend(alice, DAY_PRICE);
        admin.adminSetPaused("sendrh.accounts", true);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, bytes32("sendrh.accounts")));
        mod.rhBuyOut(type(uint256).max);
        // moderators work while paused
        _restrict(2, 1);
        vm.prank(moderator);
        mod.rhUnrestrict(2);
    }

    function test_TheOwnerSetsThePrices() public {
        vm.expectEmit(true, true, true, true, diamond);
        emit RhBuyOutPriceSet(1 ether, 40 ether);
        adm.rhSetBuyOutPrice(1 ether, 40 ether);
        _restrict(1, 3);
        assertEq(views.rhAccountStanding(1).buyOutCost, 3 ether);
        RhAccountsConfigView memory c = views.rhAccountsConfig();
        assertEq(c.buyOutPerDay, 1 ether);
        assertEq(c.buyOutPermanent, 40 ether);

        vm.expectRevert(abi.encodeWithSelector(RhBadBuyOutPrice.selector, 0, 40 ether));
        adm.rhSetBuyOutPrice(0, 40 ether);
        vm.expectRevert(abi.encodeWithSelector(RhBadBuyOutPrice.selector, 1 ether, 0));
        adm.rhSetBuyOutPrice(1 ether, 0);
        vm.expectRevert(abi.encodeWithSelector(RhBadBuyOutPrice.selector, 10_000_000_001 ether, 1));
        adm.rhSetBuyOutPrice(10_000_000_001 ether, 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        adm.rhSetBuyOutPrice(1, 1);

        // the payer's cap protects against a price raised in between
        giveSend(alice, 10 ether);
        adm.rhSetBuyOutPrice(2 ether, 40 ether);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhBuyOutAboveMax.selector, 6 ether, 3 ether));
        mod.rhBuyOut(3 ether);
    }

    // ------------------------------------------------------------------
    // probation
    // ------------------------------------------------------------------

    function test_HeldToTermProbationClears() public {
        giveSend(alice, 200_000 ether);
        _strike(1, false);
        _buyOut(alice);
        assertEq(_check(1), RH_PROBATION_HOLDING);
        vm.warp(T0 + 1 days);
        vm.expectEmit(true, true, true, true, diamond);
        emit RhProbationCleared(1);
        assertEq(_check(1), RH_PROBATION_CLEARED);
        RhStandingView memory s = views.rhAccountStanding(1);
        assertFalse(s.probation);
        assertEq(s.holdUntil, 0);
        assertEq(s.floor, 0);
        assertEq(_check(1), RH_PROBATION_NONE);
        // once cleared, SEND may go anywhere
        vm.prank(alice);
        ledger.transfer(bob, SEND, 50_000 ether);
        assertEq(_check(1), RH_PROBATION_NONE);
        assertTrue(views.rhIsActive(1));
    }

    function test_SellingDuringProbationBringsItBackDoubled() public {
        giveSend(alice, 1_000_000 ether);
        vm.warp(T0);
        _strike(1, false);
        vm.warp(T0 + 1 days);
        _strike(1, false); // a week
        _buyOut(alice);
        uint256 floor = 1_000_000 ether - 7 * DAY_PRICE;
        assertEq(views.rhAccountStanding(1).floor, floor);

        // exactly 2% gone: still holding
        vm.prank(alice);
        ledger.transfer(bob, SEND, (floor * 2) / 100);
        assertEq(_check(1), RH_PROBATION_HOLDING);
        // one wei more: broken
        vm.prank(alice);
        ledger.transfer(bob, SEND, 1);
        uint256 held = floor - (floor * 2) / 100 - 1;
        vm.warp(T0 + 2 days);
        vm.expectEmit(true, true, true, true, diamond);
        emit RhProbationBroken(1, uint64(T0 + 2 days + 14 days), held, floor);
        assertEq(_check(1), RH_PROBATION_BROKEN);
        RhStandingView memory s = views.rhAccountStanding(1);
        assertTrue(s.readOnly);
        assertEq(s.until, T0 + 16 days, "a week, doubled");
        assertEq(s.level, 2);
        assertEq(s.strikes, 2, "probation is not a strike");
        assertEq(s.reason, RH_REASON_PROBATION);
        assertFalse(s.probation);
        assertEq(s.buyOutCost, 14 * DAY_PRICE, "and it costs double to buy out again");
        assertEq(s.holdSeconds, 14 days);
    }

    function test_BreakingAPermanentBuyOutIsPermanentAgain() public {
        giveSend(alice, 6_000_000 ether);
        _restrict(1, 0);
        _buyOut(alice);
        assertEq(views.rhAccountStanding(1).holdUntil, T0 + 40 days);
        vm.warp(T0 + 39 days);
        vm.prank(alice);
        ledger.transfer(bob, SEND, 1_000_000 ether);
        assertEq(_check(1), RH_PROBATION_BROKEN);
        RhStandingView memory s = views.rhAccountStanding(1);
        assertTrue(s.permanent);
        assertEq(s.buyOutCost, PERM_PRICE);
    }

    function test_ProbationCountsTheWalletsErc20Too() public {
        giveSend(alice, 200_000 ether);
        sendToken.transfer(alice, 100_000 ether);
        _strike(1, false);
        _buyOut(alice);
        assertEq(views.rhAccountStanding(1).floor, 200_000 ether - DAY_PRICE + 100_000 ether);
        assertEq(views.rhSendHeld(1), 200_000 ether - DAY_PRICE + 100_000 ether);
        // taking ledger SEND out to the wallet is not a sale
        vm.prank(alice);
        ledger.ledgerWithdrawSend(50_000 ether);
        assertEq(_check(1), RH_PROBATION_HOLDING);
        // sending the ERC-20 away is
        vm.prank(alice);
        sendToken.transfer(bob, 100_000 ether);
        assertEq(_check(1), RH_PROBATION_BROKEN);
    }

    function test_LinkingDuringProbationRaisesTheFloor() public {
        giveSend(alice, 200_000 ether);
        _strike(1, false);
        _buyOut(alice);
        uint256 floor = views.rhAccountStanding(1).floor;
        giveSend(carol, 30_000 ether);
        RhWalletConsent memory c = consent(CAROL, 1, T0 + 10 minutes);
        vm.expectEmit(true, true, true, true, diamond);
        emit RhProbationFloorRaised(1, carol, 30_000 ether);
        vm.prank(alice);
        link.rhLinkWallet(c);
        assertEq(views.rhAccountStanding(1).floor, floor + 30_000 ether, "a linked bag must be held too");
        // spending that bag breaks probation
        vm.prank(carol);
        ledger.transfer(bob, SEND, 30_000 ether);
        assertEq(_check(1), RH_PROBATION_BROKEN);
    }

    function test_UnlinkingDuringProbationSettlesIt() public {
        RhWalletConsent memory c = consent(CAROL, 1, T0 + 10 minutes);
        vm.prank(alice);
        link.rhLinkWallet(c);
        giveSend(carol, 100_000 ether);
        giveSend(alice, 150_000 ether);
        _strike(1, false);
        _buyOut(alice);
        vm.prank(alice);
        link.rhUnlinkWallet(carol);
        RhStandingView memory s = views.rhAccountStanding(1);
        assertTrue(s.readOnly, "the unlinked bag no longer counts: read-only returns");
        assertEq(s.until, T0 + 2 days);
    }

    function test_AnUnreadBalanceNeverLiftsNorBreaks() public {
        giveSend(alice, 200_000 ether);
        _strike(1, false);
        address token = address(sendToken);
        bytes memory real = token.code;
        vm.etch(token, address(new MockRhUnreadableToken()).code);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(LibRhAccounts.RhSendUnreadable.selector, alice));
        mod.rhBuyOut(type(uint256).max);
        assertEq(bal(treasury, SEND), 0, "nothing paid");
        vm.etch(token, real);
        _buyOut(alice);
        vm.etch(token, address(new MockRhUnreadableToken()).code);
        vm.prank(makeAddr("anyone"));
        vm.expectRevert(abi.encodeWithSelector(LibRhAccounts.RhSendUnreadable.selector, alice));
        mod.rhProbationCheck(1);
    }

    // ------------------------------------------------------------------
    // decay is settled around every change of standing
    // ------------------------------------------------------------------

    function _cutDecay() internal returns (MockRhDecayFacet d) {
        bytes4[] memory s = new bytes4[](3);
        s[0] = MockRhDecayFacet.rhSettleDecay.selector;
        s[1] = MockRhDecayFacet.mockRhDecayLog.selector;
        s[2] = MockRhDecayFacet.mockRhDecayReset.selector;
        cutIn(address(new MockRhDecayFacet()), s, address(0), "");
        d = MockRhDecayFacet(diamond);
    }

    /// @dev The last action settled decay exactly twice: with `before` and then `afterwards`.
    function _assertSettled(MockRhDecayFacet d, uint256 account, uint64 before, uint64 afterwards) internal {
        (uint256[] memory accounts, uint64[] memory until) = d.mockRhDecayLog();
        assertEq(accounts.length, 2, "settled just before and just after");
        assertEq(accounts[0], account);
        assertEq(accounts[1], account);
        assertEq(until[0], before, "before the change");
        assertEq(until[1], afterwards, "after the change");
        d.mockRhDecayReset(false);
    }

    function test_EveryChangeOfStandingSettlesDecayBeforeAndAfter() public {
        MockRhDecayFacet d = _cutDecay();
        RhWalletConsent memory c = consent(CAROL, 1, T0 + 10 minutes);
        vm.prank(alice);
        link.rhLinkWallet(c);
        giveSend(alice, 1_000_000 ether);
        giveSend(carol, 100_000 ether);
        d.mockRhDecayReset(false);

        _strike(1, false);
        _assertSettled(d, 1, 0, uint64(T0 + 1 days));
        _restrict(1, 3);
        _assertSettled(d, 1, uint64(T0 + 1 days), uint64(T0 + 3 days));
        vm.prank(moderator);
        mod.rhUnrestrict(1);
        _assertSettled(d, 1, uint64(T0 + 3 days), 0);
        _restrict(1, 2);
        d.mockRhDecayReset(false);
        _buyOut(alice);
        _assertSettled(d, 1, uint64(T0 + 2 days), 0);
        // probation broken by unlinking a bag
        vm.prank(alice);
        link.rhUnlinkWallet(carol);
        _assertSettled(d, 1, 0, uint64(T0 + 4 days));
        // and by a sale, found by anyone's check (4 days doubled)
        _buyOut(alice);
        d.mockRhDecayReset(false);
        vm.prank(alice);
        ledger.transfer(bob, SEND, 200_000 ether);
        assertEq(_check(1), RH_PROBATION_BROKEN);
        _assertSettled(d, 1, 0, uint64(T0 + 8 days));
        // a check that changes nothing settles nothing
        assertEq(_check(2), RH_PROBATION_NONE);
        (uint256[] memory none,) = d.mockRhDecayLog();
        assertEq(none.length, 0);
    }

    function test_ARefusedSettlementRefusesTheChange() public {
        MockRhDecayFacet d = _cutDecay();
        d.mockRhDecayReset(true);
        vm.prank(moderator);
        vm.expectRevert(bytes("decay says no"));
        mod.rhStrike(1, 0, false);
        assertFalse(views.rhAccountStanding(1).readOnly);
    }

    function test_ProbationCheckRefusals() public {
        vm.expectRevert(abi.encodeWithSelector(RhUnknownAccount.selector, 9));
        mod.rhProbationCheck(9);
        assertEq(_check(2), RH_PROBATION_NONE);
    }
}
