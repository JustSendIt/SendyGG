// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibKdHero} from "./libraries/LibKdHero.sol";
import {
    LibKdEquip,
    IKdEquipEvents,
    EquipSlotTaken,
    EquipNotEquipped
} from "./libraries/LibKdEquip.sol";

/**
 * @title EquipFacet
 * @notice Heroes wear gear: putting a piece on moves it into the equip
 *         escrow and adds its stat to the hero; taking it off removes the
 *         stat and hands the piece to whoever holds the hero now. Health and
 *         mana gear raise only the maximum (current health and mana are
 *         never minted by putting gear on and off); taking it off clamps the
 *         current value to the lowered maximum.
 * @dev    Ported from Omni-Kingdoms EquipFacet.sol. The fourteen per-slot
 *         `_equipX`/`_unequipX` copies (EquipFacet.sol:231-425) collapse into
 *         one slot rule. Fixed: a hand item (slot 2 or 3) that went into the
 *         "other" hand could never come off, because `_unequip` routed by the
 *         item's own slot (EquipFacet.sol:211-229) and then required that
 *         hand to hold it; here `equipTakeOff` finds the slot that holds it.
 *         Also fixed: an unknown slot made `equip` a silent no-op that still
 *         emitted `ItemEquiped` (EquipFacet.sol:206-208); slots are now
 *         validated when a schema is created. Pause blocks putting gear on,
 *         never taking it off.
 */
contract EquipFacet is Guarded, IKdEquipEvents {
    /// @notice Puts the caller's gear piece on the caller's idle hero.
    /// @dev Ported from EquipFacet.sol:186-209 and 231-244 (and the other
    ///      `_equipX`): hero idle and owned, gear owned and not equipped,
    ///      slot empty, then `_increaseStats`. A hand item takes the left
    ///      hand when it is free, else the right (EquipFacet.sol:194-199).
    function equipPutOn(uint256 heroId, uint256 gearId) external whenNotPaused(LibKdEquip.MODULE) {
        LibKdHero.Hero storage h = LibKdHero.enforceIdleOwner(heroId);
        LibKdEquip.Gear storage g = LibKdEquip.enforceGearHolder(gearId);

        uint256 slot = g.slot;
        if (slot == LibKdHero.SLOT_LEFT_HAND || slot == LibKdHero.SLOT_RIGHT_HAND) {
            slot = h.gear[LibKdHero.SLOT_LEFT_HAND] == 0 ? LibKdHero.SLOT_LEFT_HAND : LibKdHero.SLOT_RIGHT_HAND;
        }
        if (h.gear[slot] != 0) revert EquipSlotTaken(heroId, slot, h.gear[slot]);

        h.gear[slot] = gearId;
        g.heroId = heroId;
        LibKdEquip.addStats(h, g.stat, g.value);
        LibLedger.move(msg.sender, LibKdEquip.escrow(), LibKdEquip.gearLedgerId(gearId), 1);
        emit EquipPutOn(msg.sender, heroId, gearId, slot);
        // once per gear piece: taking it off and on again earns nothing
        LibSendPower.earn(msg.sender, LibSendPower.EQUIP_PUT_ON, LibSendPower.ref1(gearId));
    }

    /// @notice Takes a gear piece off the caller's idle hero and gives it to
    ///         the caller, the hero's current holder. Open while paused.
    /// @dev Ported from EquipFacet.sol:211-229 and 245-257 (and the other
    ///      `_unequipX`), then `_decreaseStats` (EquipFacet.sol:147-184).
    function equipTakeOff(uint256 heroId, uint256 gearId) external {
        LibKdHero.Hero storage h = LibKdHero.enforceIdleOwner(heroId);
        uint256 slot = _slotOf(h, gearId);
        if (slot == type(uint256).max) revert EquipNotEquipped(heroId, gearId);

        LibKdEquip.Gear storage g = LibKdEquip.gear(gearId);
        h.gear[slot] = 0;
        g.heroId = 0;
        LibKdEquip.removeStats(h, g.stat, g.value);
        LibLedger.move(LibKdEquip.escrow(), msg.sender, LibKdEquip.gearLedgerId(gearId), 1);
        emit EquipTakenOff(msg.sender, heroId, gearId, slot);
    }

    // ------------------------------------------------------------------
    // views
    // ------------------------------------------------------------------

    /// @notice Number of gear pieces ever minted (ids 1..count).
    function equipCount() external view returns (uint256) {
        return LibKdEquip.s().gearCount;
    }

    /// @notice Gear piece number `index` (0-based: index 0 is gear id 1).
    function equipAt(uint256 index) external view returns (LibKdEquip.GearView memory) {
        return LibKdEquip.gearView(index + 1);
    }

    function equipGear(uint256 gearId) external view returns (LibKdEquip.GearView memory) {
        return LibKdEquip.gearView(gearId);
    }

    /// @notice What the hero wears, indexed by slot (head, body, left hand,
    ///         right hand, pants, feet, neck); an empty slot has id 0.
    function equipGearOn(uint256 heroId) external view returns (LibKdEquip.GearView[7] memory worn) {
        LibKdHero.Hero storage h = LibKdHero.hero(heroId);
        for (uint256 i = 0; i < 7; i++) {
            if (h.gear[i] != 0) worn[i] = LibKdEquip.gearView(h.gear[i]);
        }
    }

    /// @notice Gear pieces `account` holds right now (not equipped ones).
    /// @dev Scans every piece and asks the ledger, so it stays right after
    ///      plain ledger transfers, which do not notify modules.
    function equipGearOf(address account) external view returns (LibKdEquip.GearView[] memory list) {
        uint256 count = LibKdEquip.s().gearCount;
        uint256 n;
        for (uint256 i = 1; i <= count; i++) {
            if (LibLedger.ownerOf(LibKdEquip.gearLedgerId(i)) == account) n++;
        }
        list = new LibKdEquip.GearView[](n);
        n = 0;
        for (uint256 i = 1; i <= count; i++) {
            if (LibLedger.ownerOf(LibKdEquip.gearLedgerId(i)) == account) list[n++] = LibKdEquip.gearView(i);
        }
    }

    /// @notice The keyless account equipped gear is held in.
    function equipEscrow() external pure returns (address) {
        return LibKdEquip.escrow();
    }

    function _slotOf(LibKdHero.Hero storage h, uint256 gearId) private view returns (uint256) {
        if (gearId == 0) return type(uint256).max;
        for (uint256 i = 0; i < 7; i++) {
            if (h.gear[i] == gearId) return i;
        }
        return type(uint256).max;
    }
}
