// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {GroupFixture} from "./GroupFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {SendlingZeroStartFacet} from "../../contracts/sendlings/SendlingZeroStartFacet.sol";
import {SendlingZeroStartInit} from "../../contracts/sendlings/SendlingZeroStartInit.sol";
import {SendlingInfo} from "../../contracts/sendlings/SendlingViewFacet.sol";
import "../../contracts/sendlings/libraries/LibSendlingZeroStart.sol";

/// @dev TEST ONLY. Stands a Sendling where the old rules left it: at the level its box rolled, that level's XP given at
///      adoption as start XP; and marks a pat or a treat as the old pat and the treats would.
contract ZeroStartTestFacet {
    function zsTestOldBirth(uint256 id) external {
        uint256 xp = LibSendling.xpForLevel(LibSendlingStats.s().stats[id].baseLevel);
        LibSendling.s().sendlings[id].xp = uint64(xp);
        LibSendlingStats.s().stats[id].startXp = uint64(xp);
    }

    function zsTestPatted(uint256 id) external {
        LibSendling.s().sendlings[id].lastPat = uint64(block.timestamp);
    }

    function zsTestFed(uint256 id) external {
        LibSendling.s().sendlings[id].treatDay = uint64(block.timestamp / 1 days);
    }
}

/// @dev Born at zero (contracts/sendlings/SENDLINGSTATS.md "Born at zero"): a new Sendling starts at level 1 with 0 XP,
///      the 1–10 its box rolls being its rarity (base level, base Shine, stake band); and the one-time move puts every
///      Sendling never played with back to 0 XP, leaving every other Sendling exactly as it is.
contract SendlingZeroStartTest is GroupFixture, ISendlingZeroStartEvents {
    ZeroStartTestFacet internal zst;
    SendlingZeroStartFacet internal zs;

    function setUp() public {
        setUpGroup();
        giveSend(carol, 10_000_000e18); // (the fixture funds alice and bob only)
        vm.warp(20_000 days + 1 hours);
        IDiamond.FacetCut[] memory t = new IDiamond.FacetCut[](1);
        bytes4[] memory ts = new bytes4[](3);
        ts[0] = ZeroStartTestFacet.zsTestOldBirth.selector;
        ts[1] = ZeroStartTestFacet.zsTestPatted.selector;
        ts[2] = ZeroStartTestFacet.zsTestFed.selector;
        t[0] = IDiamond.FacetCut(address(new ZeroStartTestFacet()), ADD, ts);
        cutIn(t, address(0), "");
        zst = ZeroStartTestFacet(diamond);
        zs = SendlingZeroStartFacet(diamond);
    }

    /// @dev The module, cut in as world.json does (its init is the one-time move).
    function cutZeroStart() internal {
        IDiamond.FacetCut[] memory c = new IDiamond.FacetCut[](1);
        bytes4[] memory v = new bytes4[](1);
        v[0] = SendlingZeroStartFacet.sendlingZeroStart.selector;
        c[0] = IDiamond.FacetCut(address(new SendlingZeroStartFacet()), ADD, v);
        cutIn(c, address(new SendlingZeroStartInit()), abi.encodeCall(SendlingZeroStartInit.initSendlingZeroStart, ()));
    }

    /// @dev A new Sendling starts at level 1 with 0 XP; its roll is its rarity: base level, base Shine and stake.
    function test_ANewSendlingStartsAtLevelOneWithZeroXp() public {
        uint256 id = adoptBought(alice, 3);
        SendlingInfo memory v = info(id);
        assertEq(v.xp, 0, "0 XP");
        assertEq(v.level, 1, "level 1");
        uint256 roll = LibSendlingStats.startLevelOf(v.seed, 3);
        assertEq(v.baseShine, 300 + 30 * roll, "its roll still sets its base Shine");
        assertEq(v.minFuel, STAKE_UNIT * LibSendling.stakeBand(300 + 30 * roll), "and its stake band");
        assertEq(v.skillPoints, 0, "no skill points from a level it never earned");
    }

    /// @dev The move: a Sendling never played with goes back to level 1 and 0 XP (its base Shine, stake and Fuel stay);
    ///      one that earned XP, had a Frenship point, a pat or a treat, or has ride-along XP waiting is left exactly
    ///      as it is. Once only.
    function test_Move_PutsOnlyNeverPlayedSendlingsBackToZero() public {
        uint256 quiet = adoptBought(alice, 0);
        uint256 earned = adoptBought(alice, 1);
        uint256 friend = adoptBought(bob, 2);
        uint256 patted = adoptBought(bob, 3);
        uint256 fed = adoptBought(carol, 4);
        uint256 riding = adopt(carol, 5); // carol has none active before it: it becomes her active Sendling and rides
        uint256[6] memory ids = [quiet, earned, friend, patted, fed, riding];
        for (uint256 i; i < 6; ++i) zst.zsTestOldBirth(ids[i]);
        slt.slTestSetXp(earned, uint64(info(earned).xp + 17)); // it earned 17
        play(bobId, friend); // bob's active Sendling: a Frenship point
        zst.zsTestPatted(patted);
        zst.zsTestFed(fed);
        vm.prank(carol);
        care.sendlingSetActive(riding);
        slt.slTestSeasonXp(carolId, 400); // carol played: ride-along XP waits for `riding`
        assertGt(info(riding).rideXp, 0, "ride-along XP waiting");
        SendlingInfo[6] memory was;
        for (uint256 i; i < 6; ++i) was[i] = info(ids[i]);
        uint256 quietXp = was[0].xp;
        vm.expectEmit(true, false, false, true, diamond);
        emit SendlingBornAtZero(quiet, quietXp, uint8(was[0].level));
        vm.expectEmit(false, false, false, true, diamond);
        emit SendlingZeroStartDone(1, quietXp);
        cutZeroStart();
        SendlingInfo memory q = info(quiet);
        assertEq(q.xp, 0, "never played: 0 XP");
        assertEq(q.level, 1, "level 1");
        assertEq(q.baseShine, was[0].baseShine, "its base Shine stays");
        assertEq(q.minFuel, was[0].minFuel, "its stake stays");
        assertEq(q.fuel, was[0].fuel, "its Fuel stays");
        assertEq(keccak256(abi.encode(q.traits, q.tint, q.name, q.holder)), keccak256(abi.encode(was[0].traits, was[0].tint, was[0].name, was[0].holder)));
        for (uint256 i = 1; i < 6; ++i) assertEq(keccak256(abi.encode(info(ids[i]))), keccak256(abi.encode(was[i])), "played with: left exactly as it was");
        (bool done, uint256 n, uint256 xp) = zs.sendlingZeroStart();
        assertTrue(done);
        assertEq(n, 1);
        assertEq(xp, quietXp);
        address again = address(new SendlingZeroStartInit());
        vm.expectRevert(SendlingZeroStartAlreadyRun.selector);
        cutter.diamondCut(new IDiamond.FacetCut[](0), again, abi.encodeCall(SendlingZeroStartInit.initSendlingZeroStart, ()));
    }
}
