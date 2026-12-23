// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {SendFixture} from "../base/SendFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import {LibRhAccounts, RH_KIND_WALLET, RH_KIND_VOUCHED} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import {LibRhPoints} from "../../contracts/sendrh/libraries/LibRhPoints.sol";
import {RH_FLAG_HOUSE} from "../../contracts/sendrh/RhPointsFacet.sol";
import "../../contracts/seasons/libraries/LibSeasons.sol";
import {SeasonsFacet} from "../../contracts/seasons/SeasonsFacet.sol";
import {SeasonsViewFacet} from "../../contracts/seasons/SeasonsViewFacet.sol";
import {SeasonsAdminFacet} from "../../contracts/seasons/SeasonsAdminFacet.sol";
import {SeasonsInit} from "../../contracts/seasons/SeasonsInit.sol";

/// @notice The test relay refused a selector the owner did not mark relayable.
error SeasonsTestNotRelayable(bytes4 selector);

/**
 * @dev TEST ONLY. Stands in for the rhAccounts and rhPoints modules through
 *      the shared libraries: opens accounts, sanctions, relays as DESIGN.md
 *      describes `rhRelay`, configures and pays Send Power through
 *      `LibRhPoints.award` exactly as a SendRH facet does (so the season hook
 *      runs for real), and credits season XP through the real self-call.
 */
contract SeasonsTestFacet {
    function seasonsTestOpen(address wallet) external returns (uint256) {
        return LibRhAccounts.create(RH_KIND_WALLET, wallet);
    }

    /// @dev An email account the operator vouched for, with no wallet yet.
    function seasonsTestOpenEmail() external returns (uint256) {
        return LibRhAccounts.create(RH_KIND_VOUCHED, address(0));
    }

    function seasonsTestLink(uint256 account, address wallet) external {
        LibRhAccounts.linkWallet(account, wallet);
    }

    function seasonsTestUnlink(uint256 account, address wallet) external {
        LibRhAccounts.unlinkWallet(account, wallet);
    }

    function seasonsTestSetOperator(address who, bool allowed) external {
        LibRhAccounts.s().operator[who] = allowed;
    }

    function seasonsTestSetReadOnly(uint256 account, uint64 until) external {
        LibRhAccounts.s().accounts[account].readOnlyUntil = until;
    }

    function seasonsTestSetRelayable(bytes4 selector, bool allowed) external {
        LibRhAccounts.setRelayable(selector, allowed);
    }

    /// @dev The owner's house mark, as RhPointsFacet.rhSetHouse sets it in the account's flags.
    function seasonsTestSetHouse(uint256 account, bool house) external {
        if (house) LibRhAccounts.s().accounts[account].flags |= RH_FLAG_HOUSE;
        else LibRhAccounts.s().accounts[account].flags &= ~RH_FLAG_HOUSE;
    }

    /// @dev A mark forced past setRelayable's checks (which refuse every diamond-only hook): for the hooks' own
    ///      refusal while marked, the second line of defence.
    function seasonsTestForceRelayable(bytes4 selector, bool on) external {
        LibRhAccounts.s().relayable[selector] = on;
    }

    /// @dev rhRelay as DESIGN.md has it: an operator, a relayable selector, one self-call for the account.
    function seasonsTestRelay(uint256 account, bytes calldata data) external returns (bytes memory ret) {
        LibRhAccounts.requireOperator();
        LibRhAccounts.requireExists(account);
        bytes4 selector = bytes4(data[:4]);
        if (!LibRhAccounts.s().relayable[selector]) revert SeasonsTestNotRelayable(selector);
        LibRhAccounts.setRelayed(account);
        bool ok;
        (ok, ret) = address(this).call(data);
        LibRhAccounts.setRelayed(0);
        if (!ok) {
            assembly ("memory-safe") {
                revert(add(ret, 32), mload(ret))
            }
        }
    }

    function seasonsTestSetKind(bytes32 kind, bool social, bool race, uint16 cap, bool ledgerOnly) external {
        LibRhPoints.setKind(kind, social, race, cap, ledgerOnly);
    }

    function seasonsTestAward(uint256 account, bytes32 kind, uint256 base, bytes32 ref) external returns (uint256) {
        return LibRhPoints.award(account, kind, base, ref);
    }

    function seasonsTestArcade(uint256 account, uint32 mult100, uint64 until) external {
        LibRhPoints.setArcadeBoost(account, mult100, until);
    }

    function seasonsTestPoints(uint256 account) external view returns (uint256) {
        return LibRhPoints.s().points[account];
    }

    /// @dev Credits season XP through the hook's own self-call, as `award` does (msg.sender is the diamond).
    function seasonsTestCredit(uint256 account, uint256 amount) external {
        SeasonsFacet(address(this)).seasonCredit(account, amount);
    }
}

/// @dev TEST ONLY. Views for challenges to point at: every shape a world view may have, plus the ones that
///      must read as "not met" (a revert, too little data, nothing, a write, an offset past the end).
contract SeasonsProbeFacet {
    /// @dev keccak256("send.seasons.test.probe"), a test-only slot.
    bytes32 private constant SLOT = keccak256("send.seasons.test.probe");

    struct Store {
        mapping(address => uint256) wallet;
        mapping(uint256 => uint256) account;
        uint256 writes;
    }

    struct ProbeView {
        string label;
        uint256 first;
        uint256 score;
    }

    function _s() private pure returns (Store storage st) {
        bytes32 position = SLOT;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    function probeSetWallet(address wallet, uint256 v) external {
        _s().wallet[wallet] = v;
    }

    function probeSetAccount(uint256 account, uint256 v) external {
        _s().account[account] = v;
    }

    function probeWallet(address wallet) external view returns (uint256) {
        return _s().wallet[wallet];
    }

    function probeAccount(uint256 account) external view returns (uint256) {
        return _s().account[account];
    }

    function probeFlag(uint256 account) external view returns (bool) {
        return _s().account[account] != 0;
    }

    /// @dev Two arguments: the wallet's score times `k`.
    function probePair(address wallet, uint256 k) external view returns (uint256) {
        return _s().wallet[wallet] * k;
    }

    /// @dev A dynamic array as long as the account's score.
    function probeList(uint256 account) external view returns (uint256[] memory out) {
        out = new uint256[](_s().account[account]);
        for (uint256 i; i < out.length; ++i) out[i] = 100 + i;
    }

    /// @dev A struct with a dynamic field: the result starts with an offset; `score` is its third word.
    function probeTuple(uint256 account) external view returns (ProbeView memory) {
        return ProbeView({label: "a probe with a dynamic field", first: 7, score: _s().account[account]});
    }

    /// @dev Several static words: the score is the third.
    function probeStatic(uint256 account) external view returns (uint256 x, uint256 y, uint256 z) {
        return (1, 2, _s().account[account]);
    }

    function probeRevert(uint256) external pure returns (uint256) {
        revert("probe says no");
    }

    /// @dev Sixteen bytes back: less than a word.
    function probeShort(uint256) external pure {
        assembly {
            mstore(0, 7)
            return(0, 16)
        }
    }

    function probeNothing(uint256) external pure {}

    /// @dev Not a view: it writes, then would answer a huge number. A staticcall refuses the write.
    function probeWrite(uint256) external returns (uint256) {
        _s().writes++;
        return 1e30;
    }

    /// @dev A first word that points far past the end of the data.
    function probeBadOffset(uint256) external pure returns (uint256) {
        assembly {
            mstore(0, not(0))
            mstore(32, 5)
            return(0, 64)
        }
    }

    function probeWrites() external view returns (uint256) {
        return _s().writes;
    }
}

/// @dev Base for Season Hall's tests: a Send diamond with the test accounts facet and the probe, then the
///      module cut in with its initialiser.
abstract contract SeasonsFixture is SendFixture {
    // 2024-10-07 12:00 UTC (a Monday): genesis of season 1 in most tests.
    uint256 internal constant T0 = 20_003 * 1 days + 12 hours;
    uint256 internal constant E18 = 1e18;

    SeasonsFacet internal seasons;
    SeasonsViewFacet internal views;
    SeasonsAdminFacet internal sadmin;
    SeasonsTestFacet internal t;
    SeasonsProbeFacet internal probe;

    address internal operator = makeAddr("operator");
    address internal stranger = makeAddr("stranger");
    address internal treasury = makeAddr("treasury");

    bytes32 internal constant POST = "post";
    bytes32 internal constant DAILY = "daily";
    bytes32 internal constant CX = "commxp";

    function setUpSeasons() internal {
        setUpSeasons(uint64(T0));
    }

    /// @dev `genesis` 0 = the cut's own block.
    function setUpSeasons(uint64 genesis) internal {
        vm.warp(T0);
        vm.roll(100);
        setUpSend();
        cutIn(address(new SeasonsTestFacet()), testSelectors(), address(0), "");
        cutIn(address(new SeasonsProbeFacet()), probeSelectors(), address(0), "");
        t = SeasonsTestFacet(diamond);
        probe = SeasonsProbeFacet(diamond);
        t.seasonsTestSetOperator(operator, true);
        admin.adminSetTreasury(treasury);
        // Send Power kinds as RhPointsInit sets them: post is social (40 a day), daily social, commxp ledger-only
        t.seasonsTestSetKind(POST, true, true, 40, false);
        t.seasonsTestSetKind(DAILY, true, true, 0, false);
        t.seasonsTestSetKind(CX, false, false, 0, true);
        cutSeasons(genesis);
    }

    function cutSeasons(uint64 genesis) internal {
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](3);
        cuts[0] = IDiamond.FacetCut(address(new SeasonsFacet()), ADD, seasonsSelectors());
        cuts[1] = IDiamond.FacetCut(address(new SeasonsViewFacet()), ADD, viewSelectors());
        cuts[2] = IDiamond.FacetCut(address(new SeasonsAdminFacet()), ADD, adminSeasonSelectors());
        cutIn(cuts, address(new SeasonsInit()), abi.encodeCall(SeasonsInit.initSeasons, (genesis)));
        seasons = SeasonsFacet(diamond);
        views = SeasonsViewFacet(diamond);
        sadmin = SeasonsAdminFacet(diamond);
    }

    // ------------------------------------------------------------------
    // helpers
    // ------------------------------------------------------------------

    function open(string memory name) internal returns (uint256 id, address wallet) {
        wallet = makeAddr(name);
        id = t.seasonsTestOpen(wallet);
    }

    /// @dev `amount` season XP for `account` in the season running now, through the real hook.
    function credit(uint256 account, uint256 amount) internal {
        t.seasonsTestCredit(account, amount);
    }

    function item(uint256 season, uint256 week, uint256 idx) internal pure returns (uint256) {
        return (season << 16) | (week << 8) | idx;
    }

    /// @dev Item `id`'s ERC-6909 ledger id (kind 9).
    function lid(uint256 id) internal pure returns (uint256) {
        return LibLedger.makeId(LibLedger.KIND_SEASON, id);
    }

    /// @dev A season's crown for `tier` (1 gold .. 4 laurel): idx 256 − tier of week 13.
    function crown(uint256 season, uint256 tier) internal pure returns (uint256) {
        return item(season, 13, 256 - tier);
    }

    function startOf(uint256 season) internal pure returns (uint256) {
        return T0 + (season - 1) * 90 days;
    }

    function endOf(uint256 season) internal pure returns (uint256) {
        return startOf(season) + 90 days;
    }

    /// @dev The first second of week `week` of `season`.
    function warpWeek(uint256 season, uint256 week) internal {
        vm.warp(startOf(season) + (week - 1) * 7 days);
    }

    function needed(uint256 season, uint256 week, uint256 idx) internal view returns (uint256 xp) {
        (,,,,,,, xp) = views.seasonItem(item(season, week, idx));
    }

    function nowSeason() internal view returns (uint256 season) {
        (season,,,) = views.seasonNow();
    }

    function claimItem(address wallet, uint256 id) internal {
        vm.prank(wallet);
        seasons.seasonClaimItem(id);
    }

    /// @dev The default curve: 600 XP a day of daily play, 0.5 + 5.5·(w−1) + 0.14·(w−1)² + 0.5·idx days.
    function curve(uint256 week, uint256 idx) internal pure returns (uint256) {
        uint256 w = week - 1;
        return (600 * (50 + 550 * w + 14 * w * w + 50 * idx)) / 100;
    }

    function rules(uint8 perWeek, uint32 dayXp) internal pure returns (SeasonRules memory) {
        return SeasonRules({itemsPerWeek: perWeek, dayXp: dayXp, firstDays100: 50, weekDays100: 550, weekSqDays100: 14, idxDays100: 50});
    }

    function challenge(bytes4 selector, uint8 mode, uint8 word, uint8 week, uint32 xp, uint256 arg, uint256 min)
        internal
        pure
        returns (SeasonChallenge memory)
    {
        return SeasonChallenge({selector: selector, mode: mode, word: word, week: week, xp: xp, arg: arg, min: min});
    }

    function one(SeasonChallenge memory c) internal pure returns (SeasonChallenge[] memory list) {
        list = new SeasonChallenge[](1);
        list[0] = c;
    }

    /// @dev Ledger SEND for the owner (the test contract).
    function ownerSend(uint256 amount) internal {
        sendToken.approve(diamond, amount);
        ledger.ledgerDepositSend(amount);
    }

    // ------------------------------------------------------------------
    // selector lists
    // ------------------------------------------------------------------

    function testSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](15);
        s[14] = SeasonsTestFacet.seasonsTestSetHouse.selector;
        s[0] = SeasonsTestFacet.seasonsTestOpen.selector;
        s[1] = SeasonsTestFacet.seasonsTestSetOperator.selector;
        s[2] = SeasonsTestFacet.seasonsTestSetReadOnly.selector;
        s[3] = SeasonsTestFacet.seasonsTestSetRelayable.selector;
        s[4] = SeasonsTestFacet.seasonsTestRelay.selector;
        s[5] = SeasonsTestFacet.seasonsTestSetKind.selector;
        s[6] = SeasonsTestFacet.seasonsTestAward.selector;
        s[7] = SeasonsTestFacet.seasonsTestArcade.selector;
        s[8] = SeasonsTestFacet.seasonsTestPoints.selector;
        s[9] = SeasonsTestFacet.seasonsTestCredit.selector;
        s[10] = SeasonsTestFacet.seasonsTestOpenEmail.selector;
        s[11] = SeasonsTestFacet.seasonsTestLink.selector;
        s[12] = SeasonsTestFacet.seasonsTestUnlink.selector;
        s[13] = SeasonsTestFacet.seasonsTestForceRelayable.selector;
    }

    function probeSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](15);
        s[0] = SeasonsProbeFacet.probeSetWallet.selector;
        s[1] = SeasonsProbeFacet.probeSetAccount.selector;
        s[2] = SeasonsProbeFacet.probeWallet.selector;
        s[3] = SeasonsProbeFacet.probeAccount.selector;
        s[4] = SeasonsProbeFacet.probeFlag.selector;
        s[5] = SeasonsProbeFacet.probePair.selector;
        s[6] = SeasonsProbeFacet.probeList.selector;
        s[7] = SeasonsProbeFacet.probeTuple.selector;
        s[8] = SeasonsProbeFacet.probeStatic.selector;
        s[9] = SeasonsProbeFacet.probeRevert.selector;
        s[10] = SeasonsProbeFacet.probeShort.selector;
        s[11] = SeasonsProbeFacet.probeNothing.selector;
        s[12] = SeasonsProbeFacet.probeWrite.selector;
        s[13] = SeasonsProbeFacet.probeBadOffset.selector;
        s[14] = SeasonsProbeFacet.probeWrites.selector;
    }

    function seasonsSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](8);
        s[7] = SeasonsFacet.seasonPlace.selector;
        s[0] = SeasonsFacet.seasonClaimItem.selector;
        s[1] = SeasonsFacet.seasonClaimChallenge.selector;
        s[2] = SeasonsFacet.seasonEquip.selector;
        s[3] = SeasonsFacet.seasonClaimCrown.selector;
        s[4] = SeasonsFacet.seasonClaimPot.selector;
        s[5] = SeasonsFacet.seasonCredit.selector;
        s[6] = SeasonsFacet.seasonWithdrawItem.selector;
    }

    function viewSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](20);
        s[0] = SeasonsViewFacet.seasonNow.selector;
        s[1] = SeasonsViewFacet.seasonInfo.selector;
        s[2] = SeasonsViewFacet.seasonXp.selector;
        s[3] = SeasonsViewFacet.seasonItem.selector;
        s[4] = SeasonsViewFacet.seasonItemsOf.selector;
        s[5] = SeasonsViewFacet.seasonOwns.selector;
        s[6] = SeasonsViewFacet.seasonLoadout.selector;
        s[7] = SeasonsViewFacet.seasonLoadouts.selector;
        s[8] = SeasonsViewFacet.seasonBoard.selector;
        s[9] = SeasonsViewFacet.seasonChallenges.selector;
        s[10] = SeasonsViewFacet.seasonChallengeDone.selector;
        s[11] = SeasonsViewFacet.seasonChallengeCheck.selector;
        s[12] = SeasonsViewFacet.seasonPot.selector;
        s[13] = SeasonsViewFacet.seasonStandingOf.selector;
        s[14] = SeasonsViewFacet.seasonRules.selector;
        s[15] = SeasonsViewFacet.seasonClaimed.selector;
        s[16] = SeasonsViewFacet.seasonLedgerId.selector;
        s[17] = SeasonsViewFacet.seasonVaultOf.selector;
        s[18] = SeasonsViewFacet.seasonHoldingsOf.selector;
        s[19] = SeasonsViewFacet.seasonItemsHeldBy.selector;
    }

    function adminSeasonSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](6);
        s[0] = SeasonsAdminFacet.seasonSetGenesis.selector;
        s[1] = SeasonsAdminFacet.seasonSetRules.selector;
        s[2] = SeasonsAdminFacet.seasonSetChallenges.selector;
        s[3] = SeasonsAdminFacet.seasonSetStandingChallenges.selector;
        s[4] = SeasonsAdminFacet.seasonFundPot.selector;
        s[5] = SeasonsAdminFacet.seasonSweepPot.selector;
    }
}
