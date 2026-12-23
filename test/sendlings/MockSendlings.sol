// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import {LibRhAccounts, RH_KIND_VOUCHED} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import {ISendlingView, ISendlingHooks} from "../../contracts/sendlings/interfaces/ISendlings.sol";
import {LibSendlingIds} from "../../contracts/sendlings/libraries/LibSendlingIds.sol";
import {RhSquadMemberView} from "../../contracts/sendrh/RhSquadViewFacet.sol";

/// @dev TEST ONLY. The `sendling` module's side of ISendlings.sol as the rental and offers modules use it, built by
///      another builder in parallel: Sendlings minted to a wallet, Fuel credited to a Sendling (SEND held in the
///      module's escrow, `sendlingFuelEarnedOf` all time), the diamond-only hooks `sendlingSetRenter` and
///      `sendlingFuelPay` (refused for any caller but the diamond, refused above the Sendling's Fuel, refused
///      while the mock is paused), and the views a condition reads (level, Shine, Friendship).
contract MockSendlingFacet is ISendlingView, ISendlingHooks {
    bytes32 private constant SLOT = keccak256("test.sendlings.mock");
    bytes32 internal constant MODULE = "sendlings.sendling";

    error MockSendlingNotDiamond(address caller);
    error MockSendlingPaused();
    error MockSendlingFuelShort(uint256 id, uint256 fuel, uint256 amount);

    struct S {
        mapping(uint256 => uint256) fuel; // what the Sendling holds now
        mapping(uint256 => uint256) earned; // all time
        mapping(uint256 => uint256) renter;
        mapping(uint256 => uint64) until;
        mapping(uint256 => uint256) level;
        mapping(uint256 => uint256) shine;
        mapping(uint256 => uint256) friendship;
        uint256 setRenterCalls;
        uint256 payCalls;
        bool paused;
        mapping(uint256 => uint8) adoption; // 0 adopted (every minted Sendling), 1 sealed, 2 a bad answer (2)
        mapping(uint256 => uint256) keptShine; // the Shine of what travels with it (set apart from `shine`)
        mapping(uint256 => bool) keptSet;
        mapping(uint256 => uint8) stage; // an explicit stage (0: from `adoption`)
        mapping(uint256 => uint64) rentFrom;
    }

    function _s() private pure returns (S storage st) {
        bytes32 slot = SLOT;
        assembly ("memory-safe") {
            st.slot := slot
        }
    }

    function _escrow() private pure returns (address) {
        return LibLedger.escrow(MODULE);
    }

    function _diamondOnly() private view {
        if (msg.sender != address(this)) revert MockSendlingNotDiamond(msg.sender);
        if (_s().paused) revert MockSendlingPaused();
    }

    // test levers ------------------------------------------------------

    function mockSendlingMint(address to, uint256 serial) external returns (uint256 id) {
        id = LibSendlingIds.sendlingId(serial);
        LibLedger.mint(to, id, 1);
    }

    /// @dev Marks Sendling `id` as a sealed box (state 1), adopted (0), or answering a non-bool word (2).
    function mockSendlingSetAdoption(uint256 id, uint8 state) external {
        _s().adoption[id] = state;
    }

    /// @dev A player's own top-up: Fuel (the stake) rises, Fuel EARNED does not (ISendlings: only module credits count).
    function mockSendlingTopUp(uint256 id, uint256 amount) external {
        LibLedger.move(msg.sender, _escrow(), LibLedger.SEND, amount);
        _s().fuel[id] += amount;
    }

    /// @dev Fuel for Sendling `id`: `amount` of the caller's ledger SEND into the module's escrow, credited to it as
    ///      a module credit would be (it counts as earned).
    function mockSendlingCredit(uint256 id, uint256 amount) external {
        LibLedger.move(msg.sender, _escrow(), LibLedger.SEND, amount);
        S storage st = _s();
        st.fuel[id] += amount;
        st.earned[id] += amount;
    }

    /// @dev The Sendling's holder takes Fuel out (only while it holds it: the sendling module's own rule).
    function mockSendlingFuelOut(uint256 id, uint256 amount) external {
        require(LibLedger.ownerOf(id) == msg.sender, "not the holder");
        S storage st = _s();
        st.fuel[id] -= amount;
        LibLedger.move(_escrow(), msg.sender, LibLedger.SEND, amount);
    }

    function mockSendlingSetStats(uint256 id, uint256 level, uint256 shine, uint256 friendship) external {
        S storage st = _s();
        st.level[id] = level;
        st.shine[id] = shine;
        st.friendship[id] = friendship;
    }

    /// @dev The Shine counting only what travels with it (no borrowed copy), apart from the shown Shine.
    function mockSendlingSetKeptShine(uint256 id, uint256 shine) external {
        _s().keptShine[id] = shine;
        _s().keptSet[id] = true;
    }

    /// @dev Sets the stage `sendlingStageOf` answers (1 sealed, 2 opening, 3 opened, 4 adopted, 5 sent off).
    function mockSendlingSetStage(uint256 id, uint8 stage) external {
        _s().stage[id] = stage;
    }

    function mockSendlingSetPaused(bool on) external {
        _s().paused = on;
    }

    function mockSendlingState(uint256 id)
        external
        view
        returns (uint256 fuel, uint256 renter, uint64 until, uint256 setRenterCalls, uint256 payCalls)
    {
        S storage st = _s();
        return (st.fuel[id], st.renter[id], st.until[id], st.setRenterCalls, st.payCalls);
    }

    /// @dev A Send ID with no wallet (an email account before it links one).
    function mockSendlingOpenVouched() external returns (uint256) {
        return LibRhAccounts.create(RH_KIND_VOUCHED, address(0));
    }

    function mockSendlingLink(uint256 account, address wallet) external {
        LibRhAccounts.linkWallet(account, wallet);
    }

    function mockSendlingUnlink(uint256 account, address wallet) external {
        LibRhAccounts.unlinkWallet(account, wallet);
    }

    function mockSendlingSetReadOnly(uint256 account, uint64 until) external {
        LibRhAccounts.s().accounts[account].readOnlyUntil = until;
    }

    // ISendlingView ----------------------------------------------------

    function sendlingActiveOf(uint256) external pure returns (uint256) {
        return 0;
    }

    function sendlingPlayerOf(uint256 id) external view returns (uint256) {
        S storage st = _s();
        if (st.renter[id] != 0 && block.timestamp < st.until[id]) return st.renter[id];
        return LibRhAccounts.accountOf(LibLedger.ownerOf(id));
    }

    function sendlingTraitsOf(uint256) external pure returns (int256[6] memory traits) {}

    function sendlingShineOf(uint256 id) external view returns (uint256) {
        return _s().shine[id];
    }

    function sendlingKeptShineOf(uint256 id) external view returns (uint256) {
        S storage st = _s();
        return st.keptSet[id] ? st.keptShine[id] : st.shine[id];
    }

    function sendlingStageOf(uint256 id) external view returns (uint8) {
        S storage st = _s();
        if (st.stage[id] != 0) return st.stage[id];
        if (LibLedger.ownerOf(id) == address(0)) return 0;
        return st.adoption[id] == 1 ? 1 : 4;
    }

    /// @dev Like the real view: Fuel is beside the hash, never in it.
    function sendlingTravelHashOf(uint256 id) external view returns (bool readable, bytes32 hash, uint256 fuel) {
        S storage st = _s();
        return (true, keccak256(abi.encode(st.stage[id])), st.fuel[id]);
    }

    function sendlingFriendshipOf(uint256 id) external view returns (uint256) {
        return _s().friendship[id];
    }

    function sendlingLevelOf(uint256 id) external view returns (uint256 xp, uint256 level) {
        return (0, _s().level[id]);
    }

    function sendlingFuelEarnedOf(uint256 id) external view returns (uint256) {
        return _s().earned[id];
    }

    function sendlingAdoptedOf(uint256 id) external view returns (bool adopted) {
        uint8 state = _s().adoption[id];
        if (state == 2) {
            assembly ("memory-safe") {
                mstore(0, 2)
                return(0, 32)
            }
        }
        return state == 0;
    }

    /// @dev The sendling module's own view of a Sendling's Fuel now (outside ISendlings.sol; offers read it by selector).
    function sendlingFuelOf(uint256 id) external view returns (uint256) {
        return _s().fuel[id];
    }

    // ISendlingHooks ---------------------------------------------------

    function sendlingGrantXp(uint256, uint256, bytes32) external view {
        _diamondOnly();
    }

    function sendlingSetRenter(uint256 id, uint256 account, uint64 until) external {
        _diamondOnly();
        S storage st = _s();
        // like the real hook: a new renter starts the window, the same renter again (an extension) doesn't
        if (account != 0 && st.renter[id] != account) st.rentFrom[id] = uint64(block.timestamp);
        st.renter[id] = account;
        st.until[id] = until;
        st.setRenterCalls += 1;
    }

    function sendlingFuelCredit(uint256 id, uint256 amount) external {
        _diamondOnly();
        S storage st = _s();
        st.fuel[id] += amount;
        st.earned[id] += amount;
    }

    /// @dev Like the real hook: while a rental is in place (whatever the clock), earned outside its window
    ///      [rentFrom, until) it is Fuel but not Fuel earned.
    function sendlingFuelCreditEarned(uint256 id, uint256 amount, uint256 earnedAt) external {
        _diamondOnly();
        S storage st = _s();
        st.fuel[id] += amount;
        bool outside = st.renter[id] != 0 && (earnedAt < st.rentFrom[id] || earnedAt >= st.until[id]);
        if (!outside) st.earned[id] += amount;
    }

    function sendlingFuelPay(uint256 id, address to, uint256 amount) external {
        _diamondOnly();
        S storage st = _s();
        if (amount > st.fuel[id]) revert MockSendlingFuelShort(id, st.fuel[id], amount);
        st.fuel[id] -= amount;
        st.payCalls += 1;
        LibLedger.move(_escrow(), to, LibLedger.SEND, amount);
    }
}

/// @dev TEST ONLY. The wardrobe module's `wardrobeWornOf` read (IWardrobeView): what a Sendling wears in its ten
///      slots, set by the test.
contract MockWardrobeFacet {
    bytes32 private constant SLOT = keccak256("test.sendlings.wardrobe");

    struct S {
        mapping(uint256 => uint256[16]) worn;
        mapping(uint256 => uint256[16]) borrowed; // 1: the slot's copy is borrowed (it doesn't travel)
        mapping(uint256 => uint64) changedAt;
    }

    function _s() private pure returns (S storage st) {
        bytes32 slot = SLOT;
        assembly ("memory-safe") {
            st.slot := slot
        }
    }

    function mockWardrobeWear(uint256 sendlingId, uint256 slot, uint256 itemId) external {
        _s().worn[sendlingId][slot] = itemId;
        _s().borrowed[sendlingId][slot] = 0;
        _s().changedAt[sendlingId] = uint64(block.timestamp);
    }

    /// @dev A borrowed copy in the slot: it shows, but never travels with the Sendling.
    function mockWardrobeWearBorrowed(uint256 sendlingId, uint256 slot, uint256 itemId) external {
        _s().worn[sendlingId][slot] = itemId;
        _s().borrowed[sendlingId][slot] = 1;
        _s().changedAt[sendlingId] = uint64(block.timestamp);
    }

    function wardrobeKeptOf(uint256 sendlingId) external view returns (uint256[16] memory ids) {
        ids = _s().worn[sendlingId];
        for (uint256 i; i < 16; ++i) if (_s().borrowed[sendlingId][i] != 0) ids[i] = 0;
    }

    function wardrobeStateOf(uint256 sendlingId) external view returns (uint64 changedAt, uint256 borrowedSlots) {
        for (uint256 i; i < 16; ++i) if (_s().borrowed[sendlingId][i] != 0) ++borrowedSlots;
        return (_s().changedAt[sendlingId], borrowedSlots);
    }

    function wardrobeWornOf(uint256 sendlingId) external view returns (uint256[16] memory ids) {
        return _s().worn[sendlingId];
    }
}

/// @dev TEST ONLY. rhCommunity's `rhSquadMember` read, with the real facet's return shape (RhSquadMemberView), on
///      squads the test makes: an unknown squad reverts, as the real one does.
contract MockSquadsFacet {
    bytes32 private constant SLOT = keccak256("test.sendlings.squads");

    error MockNoSuchSquad(uint256 sid);

    struct S {
        mapping(uint256 => bool) exists;
        mapping(uint256 => mapping(uint256 => RhSquadMemberView)) members;
        mapping(uint256 => mapping(uint256 => bool)) failsGate; // a member who no longer passes the gate now
    }

    function _s() private pure returns (S storage st) {
        bytes32 slot = SLOT;
        assembly ("memory-safe") {
            st.slot := slot
        }
    }

    function mockSquadSet(uint256 sid, uint256 account, bool member, bool verified) external {
        S storage st = _s();
        st.exists[sid] = true;
        if (account != 0) {
            st.members[sid][account] =
                RhSquadMemberView({account: account, member: member, verified: verified, role: 1, joinedAt: 1, checkedAt: 1});
        }
    }

    /// @dev The member's stored "verified" bit stays set; the gate itself fails now (it sold what it held).
    function mockSquadFailGate(uint256 sid, uint256 account, bool fails) external {
        _s().failsGate[sid][account] = fails;
    }

    /// @dev Like the real view: a verified member who passes the gate now.
    function rhSquadCanCall(uint256 sid, uint256 account) external view returns (bool) {
        S storage st = _s();
        if (!st.exists[sid]) revert MockNoSuchSquad(sid);
        RhSquadMemberView storage m = st.members[sid][account];
        return m.member && m.verified && !st.failsGate[sid][account];
    }

    function rhSquadMember(uint256 sid, uint256 account) external view returns (RhSquadMemberView memory v) {
        S storage st = _s();
        if (!st.exists[sid]) revert MockNoSuchSquad(sid);
        v = st.members[sid][account];
        v.account = account;
    }
}

library MockSendlingSelectors {
    /// @dev The ISendlings selectors alone (what a removal of the module takes out).
    function module() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](17);
        s[13] = ISendlingView.sendlingKeptShineOf.selector;
        s[14] = ISendlingView.sendlingStageOf.selector;
        s[15] = ISendlingView.sendlingTravelHashOf.selector;
        s[16] = ISendlingHooks.sendlingFuelCreditEarned.selector;
        s[11] = MockSendlingFacet.sendlingFuelOf.selector;
        s[12] = ISendlingView.sendlingAdoptedOf.selector;
        s[0] = ISendlingView.sendlingActiveOf.selector;
        s[1] = ISendlingView.sendlingPlayerOf.selector;
        s[2] = ISendlingView.sendlingTraitsOf.selector;
        s[3] = ISendlingView.sendlingShineOf.selector;
        s[4] = ISendlingView.sendlingFriendshipOf.selector;
        s[5] = ISendlingView.sendlingLevelOf.selector;
        s[6] = ISendlingView.sendlingFuelEarnedOf.selector;
        s[7] = ISendlingHooks.sendlingGrantXp.selector;
        s[8] = ISendlingHooks.sendlingSetRenter.selector;
        s[9] = ISendlingHooks.sendlingFuelCredit.selector;
        s[10] = ISendlingHooks.sendlingFuelPay.selector;
    }

    function levers() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](14);
        s[12] = MockSendlingFacet.mockSendlingSetKeptShine.selector;
        s[13] = MockSendlingFacet.mockSendlingSetStage.selector;
        s[10] = MockSendlingFacet.mockSendlingSetAdoption.selector;
        s[11] = MockSendlingFacet.mockSendlingTopUp.selector;
        s[0] = MockSendlingFacet.mockSendlingMint.selector;
        s[1] = MockSendlingFacet.mockSendlingCredit.selector;
        s[2] = MockSendlingFacet.mockSendlingFuelOut.selector;
        s[3] = MockSendlingFacet.mockSendlingSetStats.selector;
        s[4] = MockSendlingFacet.mockSendlingSetPaused.selector;
        s[5] = MockSendlingFacet.mockSendlingState.selector;
        s[6] = MockSendlingFacet.mockSendlingOpenVouched.selector;
        s[7] = MockSendlingFacet.mockSendlingLink.selector;
        s[8] = MockSendlingFacet.mockSendlingUnlink.selector;
        s[9] = MockSendlingFacet.mockSendlingSetReadOnly.selector;
    }

    function wardrobe() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](5);
        s[0] = MockWardrobeFacet.mockWardrobeWear.selector;
        s[1] = MockWardrobeFacet.wardrobeWornOf.selector;
        s[2] = MockWardrobeFacet.mockWardrobeWearBorrowed.selector;
        s[3] = MockWardrobeFacet.wardrobeKeptOf.selector;
        s[4] = MockWardrobeFacet.wardrobeStateOf.selector;
    }

    function squads() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](4);
        s[0] = MockSquadsFacet.mockSquadSet.selector;
        s[1] = MockSquadsFacet.rhSquadMember.selector;
        s[2] = MockSquadsFacet.rhSquadCanCall.selector;
        s[3] = MockSquadsFacet.mockSquadFailGate.selector;
    }
}

/// @dev TEST ONLY. The sendlingPocket module's list of a Sendling's tokens (`sendlingPocketOf`), set by the test.
contract MockPocketFacet {
    bytes32 private constant SLOT = keccak256("test.sendlings.pocket");

    struct Entry {
        address token;
        uint256 amount;
    }

    struct S {
        mapping(uint256 => Entry[]) list;
    }

    function _s() private pure returns (S storage st) {
        bytes32 slot = SLOT;
        assembly ("memory-safe") {
            st.slot := slot
        }
    }

    /// @dev Sets `token`'s amount in Sendling `id`'s pocket (0 takes it out of the list).
    function mockPocketSet(uint256 id, address token, uint256 amount) external {
        Entry[] storage l = _s().list[id];
        for (uint256 i; i < l.length; ++i) {
            if (l[i].token != token) continue;
            if (amount == 0) {
                l[i] = l[l.length - 1];
                l.pop();
            } else l[i].amount = amount;
            return;
        }
        if (amount != 0) l.push(Entry(token, amount));
    }

    function sendlingPocketOf(uint256 id) external view returns (Entry[] memory) {
        return _s().list[id];
    }

    function selectors() external pure returns (bytes4[] memory s) {
        s = new bytes4[](2);
        s[0] = MockPocketFacet.mockPocketSet.selector;
        s[1] = MockPocketFacet.sendlingPocketOf.selector;
    }
}
