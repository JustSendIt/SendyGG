// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibKdMonster, IKdMonsterEvents} from "./libraries/LibKdMonster.sol";
import {LibKdPot} from "./libraries/LibKdPot.sol";

/// @notice No monster of this kind (0 basic, 1 magic, 2 treasure) has this id.
error MonsterNoSuchMonster(uint256 kind, uint256 monsterId);

/**
 * @title MonsterAdminFacet
 * @notice The owner's monster roster: create and edit basic, magic and
 *         treasure monsters. Each takes the monster's struct; its `id` field
 *         is ignored (creation assigns the next id, edits keep theirs).
 * @dev    Ported from Omni-Kingdoms MonsterFacet.sol:435-472, where a per-chain
 *         admin list kept by a hard-coded EOA (`addMonsterAdmin`) gated
 *         creation; here only the diamond owner can. Omni had no external
 *         way to create a treasure monster and no magic edit (commented out
 *         at MonsterFacet.sol:456-461); both exist here. Edits of a missing
 *         id revert instead of writing a ghost record (MonsterFacet.sol:273-290).
 */
contract MonsterAdminFacet is Guarded {
    /// @notice A basic monster: beaten when the hero's max(strength, magic) >= hp.
    function monsterCreateBasic(LibKdMonster.BasicMonster calldata m) external onlyOwner returns (uint256) {
        return LibKdMonster.createBasic(m);
    }

    function monsterEditBasic(uint256 monsterId, LibKdMonster.BasicMonster calldata m) external onlyOwner {
        LibKdMonster.Storage storage st = LibKdMonster.s();
        if (monsterId == 0 || monsterId > st.basicCount) revert MonsterNoSuchMonster(LibKdMonster.BASIC, monsterId);
        LibKdPot.checkReward(m.sendReward);
        st.basics[monsterId] = m;
        st.basics[monsterId].id = monsterId;
        emit IKdMonsterEvents.MonsterEdited(LibKdMonster.BASIC, monsterId);
    }

    /// @notice A magic monster: beaten when the hero's magic >= hp; costs `cost` mana.
    function monsterCreateMagic(LibKdMonster.MagicMonster calldata m) external onlyOwner returns (uint256) {
        return LibKdMonster.createMagic(m);
    }

    function monsterEditMagic(uint256 monsterId, LibKdMonster.MagicMonster calldata m) external onlyOwner {
        LibKdMonster.Storage storage st = LibKdMonster.s();
        if (monsterId == 0 || monsterId > st.magicCount) revert MonsterNoSuchMonster(LibKdMonster.MAGIC, monsterId);
        LibKdPot.checkReward(m.sendReward);
        st.magics[monsterId] = m;
        st.magics[monsterId].id = monsterId;
        emit IKdMonsterEvents.MonsterEdited(LibKdMonster.MAGIC, monsterId);
    }

    /// @notice A treasure monster: a basic fight that also fills the hero's
    ///         luck meter by `dropChance` percent, dropping one treasure of
    ///         `treasureSchemaId` per 100. SEND rewards are at most 10,000,000.
    function monsterCreateTreasure(LibKdMonster.TreasureMonster calldata m) external onlyOwner returns (uint256) {
        return LibKdMonster.createTreasure(m);
    }

    function monsterEditTreasure(uint256 monsterId, LibKdMonster.TreasureMonster calldata m) external onlyOwner {
        LibKdMonster.checkTreasure(m);
        LibKdMonster.Storage storage st = LibKdMonster.s();
        if (monsterId == 0 || monsterId > st.treasureCount) revert MonsterNoSuchMonster(LibKdMonster.TREASURE, monsterId);
        st.treasures[monsterId] = m;
        st.treasures[monsterId].id = monsterId;
        emit IKdMonsterEvents.MonsterEdited(LibKdMonster.TREASURE, monsterId);
    }
}
