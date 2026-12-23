// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {RhAccountsFixture} from "./RhAccountsFixture.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import "../../contracts/sendrh/RhAccountsTypes.sol";

contract RhAccountsProfileTest is RhAccountsFixture, IRhAccountsModuleEvents {
    uint256 internal constant ALICE = 0xA11CE;
    address internal alice = vm.addr(ALICE);

    /// @dev Cases from the site's own JavaScript (wallBgReadable and
    ///      wallAccentReadable, JustSendIt server.js:1878-1883), 7 bytes each:
    ///      flags (1 accent given, 2 background given, 4 background readable,
    ///      8 accent readable), the accent, the background. Random pairs plus,
    ///      along grey and tinted ramps, the last colour that passes each line
    ///      (7:1, 4.5:1, 4.49:1) and the first that fails.
    bytes internal constant SITE_CASES =
        hex"0f91b8ec0b4a610313b0cc04637407a0800844235f03da8d081b741d03969006427e3507d9001471094b034c290a554f1a0f24c42a651d58"
        hex"07be9bfa05494e07d19c182f367203695a186f7a5a0fbef8183b0f230fb39d4e5d02780f0ffafe5d433507f352846b2a3607ae0b44104761"
        hex"03a9b602215d7c031a28a268781a031cb66810716903ca5bb66f5a5003b1759633673303204d764f620e03c2547c2365200ffb95ea642226"
        hex"0312a5a013643e0bfbee1c3c537f0300c85c445c1607655d68782f2807c44196471e40037700ac73367a0fc273ec521918075502633f2828"
        hex"0f46f47c4d014c032c970c247f0a030c04987b3962030682e47f6a0d033db4746e6b3b07b95480531b77079b583664282903d5ba165b716d"
        hex"078459f6033870076233e64234180726a0c63a367b03b7198876717a07813e882206060b2bdabf06593a0ff687be232f0d07a85a1e1d0501"
        hex"0f0dc817320b410fd9d9601e1d610340984c58487b0f1de58c79186b03737f286d4574072e5e282f1c1d0f08e5854b112a0783a01a770e56"
        hex"0f27c3700d006f030d8cce7f6f2b070031540a485a071aa9dc214b64059d1142000000052e757a0000000def3152000000052e2380000000"
        hex"05761de000000005881ff60000000df6901e000000051881260000000d2c918e000000050a650d0000000e00000011211c0c000000000000"
        hex"0a000000ffffff072e68ec4b4b4b034294dc4c4c4c07bf91429c00000bdef57a9d00000715b15200590003af7c4a005a0007b59f180000fe"
        hex"035e0d980000ff07c01a184e4e00034e6c984f4f00070a8d18005555030b63980056560fa4df4f890089035727048a008a0716d514763b00"
        hex"0b1cd1e4783c000f73fdab00582c03ef1c2f005a2d0d7f7f7f000000057e7e7e0000000dfe000000000005fd00000000000d009400000000"
        hex"05009300000000050000ff0000000d838300000000058282000000000de000e000000005df00df0000000f7f7f7f000000077e7e7e000000"
        hex"0ffe000000000007fd00000000000f00940000000007009300000000070000ff0000000f838300000000078282000000000fe000e0000000"
        hex"07df00df0000000f7f7f7f050604077e7e7e0506040ffe000005060407fd00000506040f00940005060407009300050604070000ff050604"
        hex"0f838300050604078282000506040fe000e005060407df00df0506040f7f7f7f101010077e7e7e1010100ffe000010101007fd0000101010"
        hex"0f00940010101007009300101010070000ff1010100f838300101010078282001010100fe000e010101007df00df1010100f7f7f7f1a1020"
        hex"077e7e7e1a10200ffe00001a102007fd00001a10200f0094001a1020070093001a1020070000ff1a10200f8383001a1020078282001a1020"
        hex"0fe000e01a102007df00df1a10200f8383830020200782828200202007ff00000020200f00990000202007009800002020070000ff002020"
        hex"0f888800002020078787000020200fe700e700202007e600e6002020";

    function setUp() public {
        setUpRh(false);
        join(ALICE, "alice"); // 1
    }

    function _profile(uint256 n) internal pure returns (LibRhAccounts.Profile memory p) {
        p.avatar = keccak256(abi.encode("avatar", n));
        p.bio = keccak256(abi.encode("bio", n));
        p.twitter = keccak256(abi.encode("x", n));
        p.instagram = keccak256(abi.encode("ig", n));
        p.avatarImg = keccak256(abi.encode("pic", n));
        p.headerImg = keccak256(abi.encode("banner", n));
        p.bgImg = keccak256(abi.encode("bg", n));
    }

    // ------------------------------------------------------------------
    // the profile's hashes
    // ------------------------------------------------------------------

    function test_TheProfileIsContentHashes() public {
        LibRhAccounts.Profile memory p = _profile(1);
        vm.expectEmit(true, true, true, true, diamond);
        emit RhProfileSet(1, p);
        vm.prank(alice);
        prof.rhSetProfile(p);
        (LibRhAccounts.Profile memory got,) = views.rhAccountProfile(1);
        assertEq(got.avatar, p.avatar);
        assertEq(got.bio, p.bio);
        assertEq(got.twitter, p.twitter);
        assertEq(got.instagram, p.instagram);
        assertEq(got.avatarImg, p.avatarImg);
        assertEq(got.headerImg, p.headerImg);
        assertEq(got.bgImg, p.bgImg);
        RhTicketView memory t = views.rhAccountTicket(1);
        assertEq(t.avatar, p.avatar, "the ticket shows the avatar");
        assertEq(t.avatarImg, p.avatarImg);
        // a zero hash clears a field
        p.bio = 0;
        p.bgImg = 0;
        vm.prank(alice);
        prof.rhSetProfile(p);
        (got,) = views.rhAccountProfile(1);
        assertEq(got.bio, 0);
        assertEq(got.bgImg, 0);
        assertEq(got.avatar, p.avatar);
    }

    function test_CustomizePaysOnceAUtcDay() public {
        uint256 start = points(1);
        vm.prank(alice);
        prof.rhSetProfile(_profile(1));
        assertEq(points(1), start + 30);
        vm.prank(alice);
        prof.rhSetWallStyle(0, 0);
        assertEq(points(1), start + 30, "once a day, across the profile, the Wall Style and the handle");
        vm.warp(T0 + 1 days);
        vm.prank(alice);
        prof.rhSetWallStyle(0, 0);
        assertEq(points(1), start + 60);
    }

    function test_PicturesChangeTwentyTimesAnHour() public {
        vm.warp(T0 - (T0 % 1 hours)); // the start of an hour
        uint256 hourStart = block.timestamp;
        LibRhAccounts.Profile memory p;
        for (uint256 i = 1; i <= 6; ++i) {
            p = _profile(i); // three pictures change each time: 18
            vm.prank(alice);
            prof.rhSetProfile(p);
        }
        // words alone never count
        p.bio = keccak256("another bio");
        vm.prank(alice);
        prof.rhSetProfile(p);
        // two more pictures: 20
        p.avatarImg = keccak256("pic 19");
        p.headerImg = keccak256("banner 20");
        vm.prank(alice);
        prof.rhSetProfile(p);
        p.bgImg = keccak256("bg 21");
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(LibRhAccounts.RhRateLimited.selector, 1, bytes32("pictures"), hourStart + 1 hours));
        prof.rhSetProfile(p);
        vm.warp(hourStart + 1 hours);
        vm.prank(alice);
        prof.rhSetProfile(p);
    }

    function test_ProfileAndWallStyleWaitOutAReadOnlySanction() public {
        vm.prank(moderator);
        mod.rhStrike(1, keccak256("spam"), false);
        bytes memory ro = abi.encodeWithSelector(RhReadOnly.selector, 1, uint64(T0 + 1 days));
        LibRhAccounts.Profile memory p = _profile(1);
        vm.prank(alice);
        vm.expectRevert(ro);
        prof.rhSetProfile(p);
        vm.prank(alice);
        vm.expectRevert(ro);
        prof.rhSetWallStyle(0, 0);
        vm.warp(T0 + 1 days);
        vm.prank(alice);
        prof.rhSetProfile(p);
    }

    function test_ProfileNeedsAnAccountAndAnOpenModule() public {
        LibRhAccounts.Profile memory p = _profile(1);
        vm.prank(makeAddr("stranger"));
        vm.expectRevert(abi.encodeWithSelector(RhNoAccount.selector, makeAddr("stranger")));
        prof.rhSetProfile(p);
        admin.adminSetPaused("sendrh.accounts", true);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, bytes32("sendrh.accounts")));
        prof.rhSetProfile(p);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, bytes32("sendrh.accounts")));
        prof.rhSetWallStyle(0, 0);
    }

    // ------------------------------------------------------------------
    // the Wall Style colours
    // ------------------------------------------------------------------

    function test_WallStyleReadabilityMatchesTheSite() public view {
        bytes memory cases = SITE_CASES;
        uint256 n = cases.length / 7;
        assertGt(n, 150);
        uint256 bgPass;
        uint256 accentPass;
        for (uint256 i; i < n; ++i) {
            uint8 flags = uint8(cases[i * 7]);
            uint32 accent = flags & 1 != 0 ? RH_COLOUR_SET | _rgb(cases, i * 7 + 1) : 0;
            uint32 bg = flags & 2 != 0 ? RH_COLOUR_SET | _rgb(cases, i * 7 + 4) : 0;
            (bool bgOk, bool accentOk) = prof.rhWallStyleCheck(accent, bg);
            assertEq(bgOk, flags & 4 != 0, string(abi.encodePacked("background, case ", vm.toString(i))));
            assertEq(accentOk, flags & 8 != 0, string(abi.encodePacked("accent, case ", vm.toString(i))));
            if (bgOk) ++bgPass;
            if (accentOk) ++accentPass;
        }
        assertGt(bgPass, 0);
        assertLt(bgPass, n);
        assertGt(accentPass, 0);
        assertLt(accentPass, n);
    }

    function _rgb(bytes memory b, uint256 at) internal pure returns (uint32) {
        return (uint32(uint8(b[at])) << 16) | (uint32(uint8(b[at + 1])) << 8) | uint32(uint8(b[at + 2]));
    }

    function test_SetTheWallStyle() public {
        vm.expectEmit(true, true, true, true, diamond);
        emit RhWallStyleSet(1, RH_COLOUR_SET | 0xc6f000, RH_COLOUR_SET | 0x0b0d08);
        vm.prank(alice);
        prof.rhSetWallStyle(RH_COLOUR_SET | 0xc6f000, RH_COLOUR_SET | 0x0b0d08);
        (, LibRhAccounts.WallStyle memory w) = views.rhAccountProfile(1);
        assertEq(w.accent, RH_COLOUR_SET | 0xc6f000);
        assertEq(w.wallBg, RH_COLOUR_SET | 0x0b0d08);
        // black is a colour, not "none"
        vm.prank(alice);
        prof.rhSetWallStyle(RH_COLOUR_SET | 0xffffff, RH_COLOUR_SET);
        (, w) = views.rhAccountProfile(1);
        assertEq(w.wallBg, RH_COLOUR_SET);
        vm.prank(alice);
        prof.rhSetWallStyle(0, 0);
        (, w) = views.rhAccountProfile(1);
        assertEq(w.accent, 0);
        assertEq(w.wallBg, 0);
    }

    function test_WallStyleRefusals() public {
        // a light background, and a dark accent: the background is judged first
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhWallTooLight.selector, RH_COLOUR_SET | 0x808080));
        prof.rhSetWallStyle(RH_COLOUR_SET | 0x101010, RH_COLOUR_SET | 0x808080);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhAccentTooDark.selector, RH_COLOUR_SET | 0x303030));
        prof.rhSetWallStyle(RH_COLOUR_SET | 0x303030, 0);
        // not colours
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhBadColour.selector, uint32(0xc6f000)));
        prof.rhSetWallStyle(0xc6f000, 0);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhBadColour.selector, uint32(0x3c6f000)));
        prof.rhSetWallStyle(0, 0x3c6f000);
        vm.expectRevert(abi.encodeWithSelector(RhBadColour.selector, uint32(0x80000000)));
        prof.rhWallStyleCheck(0x80000000, 0);
    }
}
