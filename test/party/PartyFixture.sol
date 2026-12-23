// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {RhCallsFixture} from "../sendrh/RhCallsFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import {LibSendPower} from "../../contracts/libraries/LibSendPower.sol";
import {LibRhAccounts} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import {LibRhPoints} from "../../contracts/sendrh/libraries/LibRhPoints.sol";
import {LibRhCommunity, RhCommunity} from "../../contracts/sendrh/libraries/LibRhCommunity.sol";
import {RhPointsGameFacet} from "../../contracts/sendrh/RhPointsGameFacet.sol";
import {MockV2Pair} from "../../contracts/testnet/MockV2Pair.sol";
import {PartyFacet} from "../../contracts/party/PartyFacet.sol";
import {PartyViewFacet} from "../../contracts/party/PartyViewFacet.sol";
import {PartyAdminFacet} from "../../contracts/party/PartyAdminFacet.sol";
import {PartyInit} from "../../contracts/party/PartyInit.sol";
import "../../contracts/party/libraries/LibParty.sol";

/// @dev TEST ONLY. What the party tests need of rhCommunity and rhPoints through the shared libraries: a
///      community record, moderators, and the game's Send Power kinds as RhPointsInit registers them.
contract PartyTestFacet {
    function partyTestCommunity(uint256 id, address token, uint256 founder, uint32 flags) external {
        RhCommunity storage c = LibRhCommunity.s().communities[id];
        c.token = token;
        c.founder = uint64(founder);
        c.flags = flags;
    }

    function partyTestSetModerator(address who, bool on) external {
        LibRhAccounts.s().moderator[who] = on;
    }

    function partyTestSetUpGame() external {
        LibRhPoints.setUpGame();
    }
}

/**
 * @dev Base of the AirDrop Party tests: the rhCalls fixture (test accounts alice = 1, bob = 2, carol = 3, an
 *      operator, rhCalls with a MockV2Factory) plus a SEND/WETH pool of 10 WETH against 1,000,000,000 SEND
 *      (1e-8 WETH a SEND, so the 0.0037 WETH floor is 370,000 SEND), the party module cut in with PartyInit as
 *      world.json does, and the game's Send Power door. Alice hosts with 10,000,000 ledger SEND.
 */
abstract contract PartyFixture is RhCallsFixture, IPartyEvents {
    uint256 internal constant SEND_POOL = 1_000_000_000 ether;
    uint256 internal constant SEND_POOL_WETH = 10 ether;
    uint256 internal constant HOST_SEND = 10_000_000 ether;
    uint32 internal constant DROPS = 100;
    uint256 internal constant DROP = HOST_SEND / DROPS; // 100,000 SEND: 0.001 WETH at the pool price

    PartyFacet internal party;
    PartyViewFacet internal pview;
    PartyAdminFacet internal padmin;
    PartyTestFacet internal ptest;
    MockV2Pair internal sendPair;
    address internal escrow;
    address internal alice2 = makeAddr("alice2");
    uint256 internal daveId;

    /// @dev The module as world.json cuts it in, with the start fee turned off: the tests below count SEND to the
    ///      wei (PartyStartFeeTest keeps the 1% it starts with).
    function setUpParty() internal {
        setUpPartyWithFee();
        padmin.partySetStartFeeBps(0);
    }

    function setUpPartyWithFee() internal {
        setUpCalls();
        cutIn(address(new PartyTestFacet()), _ptestSelectors(), address(0), "");
        ptest = PartyTestFacet(diamond);
        cutIn(address(new RhPointsGameFacet()), _one(RhPointsGameFacet.rhAwardGame.selector), address(0), "");
        ptest.partyTestSetUpGame();

        sendPair = MockV2Pair(factory.createPair(address(sendToken), address(weth)));
        weth.approve(address(sendPair), SEND_POOL_WETH);
        sendToken.approve(address(sendPair), SEND_POOL);
        (uint256 a0, uint256 a1) =
            sendPair.token0() == address(weth) ? (SEND_POOL_WETH, SEND_POOL) : (SEND_POOL, SEND_POOL_WETH);
        sendPair.addLiquidity(a0, a1, address(this));

        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](3);
        cuts[0] = IDiamond.FacetCut(address(new PartyFacet()), ADD, _partySelectors());
        cuts[1] = IDiamond.FacetCut(address(new PartyViewFacet()), ADD, _partyViewSelectors());
        cuts[2] = IDiamond.FacetCut(address(new PartyAdminFacet()), ADD, _partyAdminSelectors());
        cutIn(cuts, address(new PartyInit()), abi.encodeCall(PartyInit.initParty, ()));
        party = PartyFacet(diamond);
        pview = PartyViewFacet(diamond);
        padmin = PartyAdminFacet(diamond);
        escrow = ledger.ledgerEscrowOf(LibParty.MODULE);

        daveId = acct.rhCallsTestOpen(dave);
        acct.rhCallsTestLink(aliceId, alice2);
        giveSend(alice, HOST_SEND);
    }

    // ------------------------------------------------------------------
    // acting
    // ------------------------------------------------------------------

    /// @dev Alice starts the standard party now: 100 drops of 100,000 SEND, 10 a player, 10 minutes.
    function _start() internal returns (uint256 id) {
        vm.prank(alice);
        id = party.partyStart(HOST_SEND, DROPS, 10, 0, 10 minutes, 0);
    }

    /// @dev The operator credits `drops` of party `id` to `account`, one each.
    function _collect(uint256 id, uint256 account, uint32[] memory drops) internal returns (uint256) {
        uint256[] memory accounts = new uint256[](drops.length);
        for (uint256 i; i < drops.length; ++i) accounts[i] = account;
        vm.prank(operator);
        return party.partyCollect(id, accounts, drops);
    }

    function _drops(uint32 from, uint32 n) internal pure returns (uint32[] memory d) {
        d = new uint32[](n);
        for (uint32 i; i < n; ++i) d[i] = from + i;
    }

    /// @dev rhCalls observes the SEND pair for an hour, and the owner names it as the price pair.
    function _priced() internal {
        _warmUp(sendPair);
        padmin.partySetPricePair(address(sendPair));
    }

    /// @dev The escrow holds exactly what open parties hold plus what the wallets are owed.
    function _assertBooks() internal view {
        (uint256 held, uint256 owed, uint256 escrowBalance,,) = pview.partyTotals();
        assertEq(escrowBalance, held + owed, "escrow == held + owed");
    }

    // ------------------------------------------------------------------
    // selectors
    // ------------------------------------------------------------------

    function _partySelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](5);
        s[0] = PartyFacet.partyStart.selector;
        s[1] = PartyFacet.partyCancel.selector;
        s[2] = PartyFacet.partyClose.selector;
        s[3] = PartyFacet.partyRedeem.selector;
        s[4] = PartyFacet.partyCollect.selector;
    }

    function _partyViewSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](14);
        s[12] = PartyViewFacet.partyStartFee.selector;
        s[13] = PartyViewFacet.partyRedeemEscape.selector;
        s[0] = PartyViewFacet.partyCount.selector;
        s[1] = PartyViewFacet.partyGet.selector;
        s[2] = PartyViewFacet.partyOpen.selector;
        s[3] = PartyViewFacet.partyTaken.selector;
        s[4] = PartyViewFacet.partyCollectedBy.selector;
        s[5] = PartyViewFacet.partyHostedBy.selector;
        s[6] = PartyViewFacet.partyWalletOf.selector;
        s[7] = PartyViewFacet.partyPrice.selector;
        s[8] = PartyViewFacet.partyWorth.selector;
        s[9] = PartyViewFacet.partyCanHost.selector;
        s[10] = PartyViewFacet.partyTotals.selector;
        s[11] = PartyViewFacet.partyConfig.selector;
    }

    function _partyAdminSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](5);
        s[4] = PartyAdminFacet.partySetStartFeeBps.selector;
        s[0] = PartyAdminFacet.partySetConfig.selector;
        s[1] = PartyAdminFacet.partySetPricePair.selector;
        s[2] = PartyAdminFacet.partyAdminCancel.selector;
        s[3] = PartyAdminFacet.partySweepStranded.selector;
    }

    function _ptestSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](3);
        s[0] = PartyTestFacet.partyTestCommunity.selector;
        s[1] = PartyTestFacet.partyTestSetModerator.selector;
        s[2] = PartyTestFacet.partyTestSetUpGame.selector;
    }
}
