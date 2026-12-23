// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibWardrobe} from "./libraries/LibWardrobe.sol";
import "./libraries/LibSendlingStats.sol";

/// @title SendlingStatsAdminFacet
/// @notice The owner names the skill each wardrobe type raises (contracts/sendlings/SENDLINGSTATS.md "Wearables"): the
///         seed sets every type of the catalogue (lib/seeds/wardrobe-skills.json), the live upgrade each type added
///         since. Set once, fixed for good, as a type's slots, tier and modifiers are.
contract SendlingStatsAdminFacet is Guarded {
    /// @notice Wardrobe type `typeIds[i]` raises skill `skills[i]` (0–12), for good. 1 to 200 types a call, each one the
    ///         diamond has and whose skill isn't set yet.
    function sendlingStatsSetTypeSkills(uint256[] calldata typeIds, uint8[] calldata skills) external onlyOwner {
        uint256 n = typeIds.length;
        if (n == 0 || n > LibSendlingStats.SET_MAX || skills.length != n) revert SendlingStatsBadList();
        LibSendlingStats.Storage storage st = LibSendlingStats.s();
        for (uint256 i; i < n; ++i) {
            uint256 t = typeIds[i];
            uint8 skill = skills[i];
            if (!LibWardrobe.exists(t)) revert SendlingStatsNoSuchType(t);
            if (skill >= LibSendlingStats.SKILLS) revert SendlingStatsBadSkill(skill);
            uint8 was = st.typeSkill[t];
            if (was != 0) revert SendlingStatsSkillFixed(t, was - 1);
            st.typeSkill[t] = skill + 1;
            emit ISendlingStatsEvents.SendlingStatsTypeSkill(t, skill);
        }
        st.typesSet += uint32(n);
    }
}
