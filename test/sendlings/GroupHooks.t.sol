// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {GroupFixture} from "./GroupFixture.sol";
import {ISendlingHooks, IWardrobeHooks, IRallyHooks, IPrizeDrawHooks} from "../../contracts/sendlings/interfaces/ISendlings.sol";
import {LibRhAccounts} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import {RhNotRelayable} from "../../contracts/sendrh/RhAccountsTypes.sol";
import {RallyFacet} from "../../contracts/sendlings/RallyFacet.sol";
import "../../contracts/sendlings/libraries/LibRally.sol";

/// @dev Round-3 R27, on the real rhAccounts, sendling, wardrobe and rally modules: every diamond-only hook of the
///      Sendlings group (ISendlings.sol: they trust `msg.sender == address(this)`, and inside `rhRelay` the sender is
///      the diamond) is one `rhSetRelayable` refuses to mark, as SendRH's own hooks are (LibRhAccounts.diamondOnly),
///      so the operator's `rhRelay` never reaches one. Should a mark ever be forced past that check, the hook refuses
///      the relayed call itself.
contract GroupHooksTest is GroupFixture {
    uint256 internal a; // Alice's Sendling

    function setUp() public {
        setUpGroup();
        a = adopt(alice, 0);
    }

    /// @dev The group's ten hooks, and the selector LibRhAccounts names for each.
    function hooks() internal pure returns (bytes4[10] memory h, bytes4[10] memory listed) {
        h = [
            ISendlingHooks.sendlingGrantXp.selector,
            ISendlingHooks.sendlingSetRenter.selector,
            ISendlingHooks.sendlingFuelCredit.selector,
            ISendlingHooks.sendlingFuelCreditEarned.selector,
            ISendlingHooks.sendlingFuelPay.selector,
            IWardrobeHooks.wardrobeMintFor.selector,
            IWardrobeHooks.wardrobeReleaseAll.selector,
            IRallyHooks.rallyOutfitChanged.selector,
            IRallyHooks.rallySentOff.selector,
            IPrizeDrawHooks.prizeDrawEarn.selector
        ];
        listed = [
            LibRhAccounts.SENDLING_GRANT_XP_SELECTOR,
            LibRhAccounts.SENDLING_SET_RENTER_SELECTOR,
            LibRhAccounts.SENDLING_FUEL_CREDIT_SELECTOR,
            LibRhAccounts.SENDLING_FUEL_CREDIT_EARNED_SELECTOR,
            LibRhAccounts.SENDLING_FUEL_PAY_SELECTOR,
            LibRhAccounts.WARDROBE_MINT_FOR_SELECTOR,
            LibRhAccounts.WARDROBE_RELEASE_ALL_SELECTOR,
            LibRhAccounts.RALLY_OUTFIT_CHANGED_SELECTOR,
            LibRhAccounts.RALLY_SENT_OFF_SELECTOR,
            LibRhAccounts.PRIZE_DRAW_EARN_SELECTOR
        ];
    }

    function test_R27_TheOwnerCanNeverMarkAHookOfTheGroupRelayable() public {
        (bytes4[10] memory h, bytes4[10] memory listed) = hooks();
        bytes4[] memory one = new bytes4[](1);
        for (uint256 i; i < h.length; ++i) {
            assertEq(listed[i], h[i], "LibRhAccounts names the hook's own selector");
            assertTrue(LibRhAccounts.diamondOnly(h[i]), "diamond only");
            one[0] = h[i];
            vm.expectRevert(abi.encodeWithSelector(LibRhAccounts.RhBadRelayable.selector, h[i]));
            adm.rhSetRelayable(one, true);
            assertFalse(views.rhIsRelayable(h[i]), "never marked");
            // so the relay refuses it at its own door, before the hook runs
            vm.prank(operator);
            vm.expectRevert(abi.encodeWithSelector(RhNotRelayable.selector, h[i]));
            acc.rhRelay(aliceId, abi.encodePacked(h[i], abi.encode(a, uint256(1), uint256(1))));
        }
        // unmarking stays allowed (an owner clearing an old mistake), and the group's moves can still be marked
        one[0] = IRallyHooks.rallySentOff.selector;
        adm.rhSetRelayable(one, false);
        one[0] = RallyFacet.rallySubmit.selector;
        adm.rhSetRelayable(one, true);
        assertTrue(views.rhIsRelayable(RallyFacet.rallySubmit.selector));
    }

    function test_R27_TheRallyHooksRefuseARelayEvenIfAMarkWereForced() public {
        bytes memory sentOff = abi.encodeCall(IRallyHooks.rallySentOff, (a));
        bytes memory outfit = abi.encodeCall(IRallyHooks.rallyOutfitChanged, (a));
        // the mark is refused, so the operator's relay is refused at its own door
        bytes4[] memory one = new bytes4[](1);
        one[0] = IRallyHooks.rallySentOff.selector;
        vm.expectRevert(abi.encodeWithSelector(LibRhAccounts.RhBadRelayable.selector, one[0]));
        adm.rhSetRelayable(one, true);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhNotRelayable.selector, IRallyHooks.rallySentOff.selector));
        acc.rhRelay(aliceId, sentOff);
        // a mark forced past setRelayable (a storage mistake, a loosened check): the relayed call reaches the hook with
        // the diamond as its sender, and the hook still refuses it
        slt.slTestForceRelayable(IRallyHooks.rallySentOff.selector, true);
        slt.slTestForceRelayable(IRallyHooks.rallyOutfitChanged.selector, true);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RallyOnlyDiamond.selector, diamond));
        acc.rhRelay(aliceId, sentOff);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RallyOnlyDiamond.selector, diamond));
        acc.rhRelay(aliceId, outfit);
    }
}
