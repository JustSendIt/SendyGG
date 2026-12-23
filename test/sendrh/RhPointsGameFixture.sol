// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import "./RhPointsFixture.sol";
import {LibSendPower} from "../../contracts/libraries/LibSendPower.sol";
import {RhPointsGameFacet} from "../../contracts/sendrh/RhPointsGameFacet.sol";
import {RhPointsSiteFacet} from "../../contracts/sendrh/RhPointsSiteFacet.sol";
import {SeasonsFacet} from "../../contracts/seasons/SeasonsFacet.sol";
import {SeasonsViewFacet} from "../../contracts/seasons/SeasonsViewFacet.sol";
import {SeasonsInit} from "../../contracts/seasons/SeasonsInit.sol";

/**
 * @dev TEST ONLY. A module of the world as far as Send Power sees it: an action
 *      that writes its own state and then earns through LibSendPower, as every
 *      module's facet does. Its storage is a slot of its own.
 */
contract MockSendPowerHostFacet {
    bytes32 private constant SLOT = keccak256("test.sendpower.host");

    function _acts() private pure returns (uint256[1] storage a) {
        bytes32 slot = SLOT;
        assembly ("memory-safe") {
            a.slot := slot
        }
    }

    /// @dev The host action: count it, then earn `kind` for the sender.
    function mockHostAct(bytes32 kind, bytes32 ref) external returns (uint256 n) {
        n = ++_acts()[0];
        LibSendPower.earn(msg.sender, kind, ref);
    }

    /// @dev An action that pays someone else (a winner, a lender), asking for `base`.
    function mockHostActFor(address player, bytes32 kind, uint256 base, bytes32 ref) external returns (uint256 n) {
        n = ++_acts()[0];
        LibSendPower.earn(player, kind, base, ref);
    }

    /// @dev Another module reaching the host through a self-call: the host sees the diamond as the sender.
    function mockHostSelfCall(bytes32 kind) external {
        MockSendPowerHostFacet(address(this)).mockHostAct(kind, 0);
    }

    function mockHostActs() external view returns (uint256) {
        return _acts()[0];
    }
}

/// @dev TEST ONLY. Account helpers the points fixture lacks: link a wallet, mark a selector relayable the
///      checked way (LibRhAccounts.setRelayable) or directly, and read game storage.
contract RhPointsGameTestFacet {
    function gameTestLink(uint256 account, address wallet) external {
        LibRhAccounts.linkWallet(account, wallet);
    }

    function gameTestSetRelayable(bytes4 selector, bool allowed) external {
        LibRhAccounts.setRelayable(selector, allowed);
    }

    function gameTestForceRelayable(bytes4 selector) external {
        LibRhAccounts.s().relayable[selector] = true;
    }

    function gameTestBase(bytes32 kind) external view returns (uint256) {
        return LibRhPoints.s().gameBase[kind];
    }
}

/// @dev Base for the game path and the site bridge: the points fixture, plus the game and site facets, the
///      host module and the extra helpers.
abstract contract RhPointsGameFixture is RhPointsFixture {
    RhPointsGameFacet internal game;
    RhPointsSiteFacet internal site;
    MockSendPowerHostFacet internal host;
    RhPointsGameTestFacet internal gt;

    function setUpGame() internal {
        setUpPoints();
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](4);
        cuts[0] = IDiamond.FacetCut(address(new RhPointsGameFacet()), ADD, gameSelectors());
        cuts[1] = IDiamond.FacetCut(address(new RhPointsSiteFacet()), ADD, siteSelectors());
        cuts[2] = IDiamond.FacetCut(address(new MockSendPowerHostFacet()), ADD, hostSelectors());
        cuts[3] = IDiamond.FacetCut(address(new RhPointsGameTestFacet()), ADD, gameTestSelectors());
        cutIn(cuts, address(0), "");
        game = RhPointsGameFacet(diamond);
        site = RhPointsSiteFacet(diamond);
        host = MockSendPowerHostFacet(diamond);
        gt = RhPointsGameTestFacet(diamond);
    }

    /// @dev Season Hall, as far as awards reach it: its credit hook and the views of season XP, season 1 from now.
    function cutSeasonHall() internal {
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](2);
        bytes4[] memory f = new bytes4[](1);
        f[0] = SeasonsFacet.seasonCredit.selector;
        bytes4[] memory v = new bytes4[](2);
        v[0] = SeasonsViewFacet.seasonNow.selector;
        v[1] = SeasonsViewFacet.seasonXp.selector;
        cuts[0] = IDiamond.FacetCut(address(new SeasonsFacet()), ADD, f);
        cuts[1] = IDiamond.FacetCut(address(new SeasonsViewFacet()), ADD, v);
        cutIn(cuts, address(new SeasonsInit()), abi.encodeCall(SeasonsInit.initSeasons, (uint64(0))));
    }

    /// @dev `account`'s season XP in the season running now.
    function seasonXpNow(uint256 account) internal view returns (uint256) {
        (uint256 season,,,) = SeasonsViewFacet(diamond).seasonNow();
        return SeasonsViewFacet(diamond).seasonXp(season, account);
    }

    /// @dev `wallet` plays the host action for `kind`; returns the Send Power its account gained.
    function act(address wallet, uint256 account, bytes32 kind, bytes32 ref) internal returns (uint256 gained) {
        uint256 before = stored(account);
        vm.prank(wallet);
        host.mockHostAct(kind, ref);
        return stored(account) - before;
    }

    function gameSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](6);
        s[0] = RhPointsGameFacet.rhAwardGame.selector;
        s[1] = RhPointsGameFacet.rhSetGameKind.selector;
        s[2] = RhPointsGameFacet.rhSetGameBudget.selector;
        s[3] = RhPointsGameFacet.rhGameKinds.selector;
        s[4] = RhPointsGameFacet.rhGameToday.selector;
        s[5] = RhPointsGameFacet.rhGameRef.selector;
    }

    function siteSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](12);
        s[0] = RhPointsSiteFacet.rhSiteAward.selector;
        s[1] = RhPointsSiteFacet.rhSiteAwardBatch.selector;
        s[2] = RhPointsSiteFacet.rhSiteImportOpen.selector;
        s[3] = RhPointsSiteFacet.rhSiteImport.selector;
        s[4] = RhPointsSiteFacet.rhSiteImportClose.selector;
        s[5] = RhPointsSiteFacet.rhSetSiteKind.selector;
        s[6] = RhPointsSiteFacet.rhSetSiteBudget.selector;
        s[7] = RhPointsSiteFacet.rhSiteKinds.selector;
        s[8] = RhPointsSiteFacet.rhSiteToday.selector;
        s[9] = RhPointsSiteFacet.rhSiteRefSeen.selector;
        s[10] = RhPointsSiteFacet.rhSiteImportState.selector;
        s[11] = RhPointsSiteFacet.rhSiteImported.selector;
    }

    function hostSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](4);
        s[0] = MockSendPowerHostFacet.mockHostAct.selector;
        s[1] = MockSendPowerHostFacet.mockHostActFor.selector;
        s[2] = MockSendPowerHostFacet.mockHostSelfCall.selector;
        s[3] = MockSendPowerHostFacet.mockHostActs.selector;
    }

    function gameTestSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](4);
        s[0] = RhPointsGameTestFacet.gameTestLink.selector;
        s[1] = RhPointsGameTestFacet.gameTestSetRelayable.selector;
        s[2] = RhPointsGameTestFacet.gameTestForceRelayable.selector;
        s[3] = RhPointsGameTestFacet.gameTestBase.selector;
    }
}
