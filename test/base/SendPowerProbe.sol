// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {SendFixture} from "./SendFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {RhPointsFacet} from "../../contracts/sendrh/RhPointsFacet.sol";
import {RhPointsGameFacet} from "../../contracts/sendrh/RhPointsGameFacet.sol";
import {RhPointsInit} from "../../contracts/sendrh/init/RhPointsInit.sol";
import {RhPointsTestFacet} from "../sendrh/RhPointsFixture.sol";

/// @dev Send Power next to any module's fixture: cuts in the points module (its writes, the game's door
///      and the init that registers every game kind) and the test facet that opens Send IDs, so a module's
///      own test can check what its actions earn. Members are prefixed `sp` so they never clash with a
///      module fixture's.
abstract contract SendPowerProbe is SendFixture {
    RhPointsTestFacet internal spTest;

    function cutSendPower() internal {
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](3);
        bytes4[] memory w = new bytes4[](8);
        w[0] = RhPointsFacet.rhCheckIn.selector;
        w[1] = RhPointsFacet.rhSettleDecay.selector;
        w[2] = RhPointsFacet.rhSettleWeek.selector;
        w[3] = RhPointsFacet.rhEggCommit.selector;
        w[4] = RhPointsFacet.rhEggReveal.selector;
        w[5] = RhPointsFacet.rhEggPayUnpaid.selector;
        w[6] = RhPointsFacet.rhEggSetHashes.selector;
        w[7] = RhPointsFacet.rhSetPointKind.selector;
        bytes4[] memory g = new bytes4[](1);
        g[0] = RhPointsGameFacet.rhAwardGame.selector;
        bytes4[] memory t = new bytes4[](2);
        t[0] = RhPointsTestFacet.rhPointsTestOpen.selector;
        t[1] = RhPointsTestFacet.rhPointsTestStored.selector;
        cuts[0] = IDiamond.FacetCut(address(new RhPointsFacet()), ADD, w);
        cuts[1] = IDiamond.FacetCut(address(new RhPointsGameFacet()), ADD, g);
        cuts[2] = IDiamond.FacetCut(address(new RhPointsTestFacet()), ADD, t);
        cutIn(cuts, address(new RhPointsInit()), abi.encodeCall(RhPointsInit.initRhPoints, ()));
        spTest = RhPointsTestFacet(diamond);
    }

    /// @dev Opens a Send ID for `wallet`.
    function spOpen(address wallet) internal returns (uint256) {
        return spTest.rhPointsTestOpen(wallet);
    }

    /// @dev `account`'s Send Power.
    function spPower(uint256 account) internal view returns (uint256) {
        return spTest.rhPointsTestStored(account);
    }
}
