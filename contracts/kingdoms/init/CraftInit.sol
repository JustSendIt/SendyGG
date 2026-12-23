// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../../libraries/LibDiamond.sol";
import {LibKdHero} from "../libraries/LibKdHero.sol";
import {LibKdEquip} from "../libraries/LibKdEquip.sol";
import {LibKdTreasureSwap} from "../libraries/LibKdTreasureSwap.sol";
import {LibKdCraft, CraftAlreadyInitialized} from "../libraries/LibKdCraft.sol";
import {LibKdPot} from "../libraries/LibKdPot.sol";

/// @title CraftInit
/// @notice Run once, with delegatecall, in the cut that adds the craft
///         module. Seeds the default recipe book. It finds the armoury and
///         the treasures by name, seeding them first when their catalogues
///         are still empty (so it does not depend on the equip, shop,
///         treasure or any other Kingdoms initialiser having run), and skips
///         a recipe whose treasure or item cannot be found, so the ids below
///         hold when everything is found:
///
///         | id | book     | takes        | costs                          | makes                                  |
///         |----|----------|--------------|--------------------------------|----------------------------------------|
///         | 1  | basic    | Sword        | 15 GOLD                        | Gem Sword (strength 5)                 |
///         | 2  | basic    | Helmet       | 15 GOLD                        | Steel Helmet (defense 4)               |
///         | 3  | basic    | Armor        | 15 GOLD                        | Plate Armor (health 6)                 |
///         | 4  | mana     | Sword        | 5 mana                         | Sword Pendant (moves to the neck slot) |
///         | 5  | mana     | -            | 4 mana + 2 GOLD                | 1 Health Potion                        |
///         | 6  | advanced | Gem Sword    | 2 Kyber Shard                  | Kyber Blade (strength 8)               |
///         | 7  | advanced | Guitar       | 1 Gravity Orb                  | Gravity Staff (magic 6, right hand)    |
///         | 8  | advanced | Plate Armor  | 1 Dragon Scale + 100 GOLD      | Dragon Scale Armor (defense 8)         |
///         | 9  | advanced | -            | 1 Kyber Shard + 2 Health Pot.  | 1 Greater Health Potion                |
///         | 10 | advanced | -            | 1 Kyber Shard + 2 Mana Potion  | 1 Greater Mana Potion                  |
///         | 11 | advanced | -            | 1 Kyber Shard + 20 GOLD        | a new Amulet                           |
///
///         Costs are in GOLD of 1,000 SEND each (`LibKdPot.GOLD`): a basic
///         craft is 15,000 SEND. The 15 of a basic craft is Omni-Kingdoms' own
///         number (CraftFacet.sol:255, "deduct 15 gem"), now in SEND because
///         the diamond has no GEM; the rest is the port's, as the source
///         shipped no recipes. SEND costs go to the Kingdom reward pot.
contract CraftInit {
    address private immutable SELF = address(this);

    /// @dev 1 GOLD = 1,000 SEND (LibKdPot.GOLD); this unit was 1 SEND.
    uint256 internal constant GOLD = LibKdPot.GOLD;
    uint256 internal constant BASIC_COST = 15 * GOLD;

    function initCraft() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibKdCraft.Storage storage st = LibKdCraft.s();
        if (st.initialized) revert CraftAlreadyInitialized();
        st.initialized = true;
        LibKdEquip.ensureCatalogue();
        (uint256 kyber, uint256 orb, uint256 scale) = LibKdTreasureSwap.ensureDefaults();
        _basicAndMana();
        _upgrades(kyber, orb, scale);
        _mints(kyber);
    }

    function _basicAndMana() private {
        uint256 basic = LibKdCraft.BOOK_BASIC;
        LibKdCraft.create(basic, "Sword", _cost(BASIC_COST, 0, 0, 0, 0, 0), _up(0, 0, 5, "Gem Sword"));
        LibKdCraft.create(basic, "Helmet", _cost(BASIC_COST, 0, 0, 0, 0, 0), _up(0, 0, 4, "Steel Helmet"));
        LibKdCraft.create(basic, "Armor", _cost(BASIC_COST, 0, 0, 0, 0, 0), _up(0, 0, 6, "Plate Armor"));
        LibKdCraft.create(
            LibKdCraft.BOOK_MANA, "Sword", _cost(0, 5, 0, 0, 0, 0), _up(LibKdHero.SLOT_NECK, 0, 0, "Sword Pendant")
        );
        uint256 health = LibKdEquip.itemByName("Health Potion");
        if (health != 0) {
            LibKdCraft.create(
                LibKdCraft.BOOK_MANA, "", _cost(2 * GOLD, 4, 0, 0, 0, 0), _item(health, "Brew Health Potion")
            );
        }
    }

    function _upgrades(uint256 kyber, uint256 orb, uint256 scale) private {
        uint256 adv = LibKdCraft.BOOK_ADVANCED;
        if (kyber != 0) {
            LibKdCraft.create(
                adv,
                "Gem Sword",
                _cost(0, 0, kyber, 2, 0, 0),
                _up(LibKdHero.SLOT_LEFT_HAND, LibKdEquip.STAT_STRENGTH, 8, "Kyber Blade")
            );
        }
        if (orb != 0) {
            LibKdCraft.create(
                adv,
                "Guitar",
                _cost(0, 0, orb, 1, 0, 0),
                _up(LibKdHero.SLOT_RIGHT_HAND, LibKdEquip.STAT_MAGIC, 6, "Gravity Staff")
            );
        }
        if (scale != 0) {
            LibKdCraft.create(
                adv,
                "Plate Armor",
                _cost(100 * GOLD, 0, scale, 1, 0, 0),
                _up(LibKdHero.SLOT_BODY, LibKdEquip.STAT_DEFENSE, 8, "Dragon Scale Armor")
            );
        }
    }

    function _mints(uint256 kyber) private {
        if (kyber == 0) return;
        _potion(kyber, "Health Potion", "Greater Health Potion");
        _potion(kyber, "Mana Potion", "Greater Mana Potion");
        uint256 amulet = LibKdEquip.schemaByName("Amulet");
        if (amulet != 0) {
            LibKdCraft.create(
                LibKdCraft.BOOK_ADVANCED,
                "",
                _cost(20 * GOLD, 0, kyber, 1, 0, 0),
                LibKdCraft.Result(LibKdCraft.RESULT_GEAR, amulet, 0, 0, 0, 0, "Forge Amulet", "")
            );
        }
    }

    /// @dev 1 Kyber Shard + 2 of `input` make 1 of `output`.
    function _potion(uint256 kyber, string memory input, string memory output) private {
        uint256 inId = LibKdEquip.itemByName(input);
        uint256 outId = LibKdEquip.itemByName(output);
        if (inId == 0 || outId == 0) return;
        LibKdCraft.create(LibKdCraft.BOOK_ADVANCED, "", _cost(0, 0, kyber, 1, inId, 2), _item(outId, output));
    }

    function _cost(
        uint256 send,
        uint256 mana,
        uint256 treasureId,
        uint256 treasureAmount,
        uint256 itemId,
        uint256 itemAmount
    ) private pure returns (LibKdCraft.Cost memory) {
        return LibKdCraft.Cost(send, mana, treasureId, treasureAmount, itemId, itemAmount);
    }

    function _up(uint256 slot, uint256 stat, uint256 value, string memory name)
        private
        pure
        returns (LibKdCraft.Result memory)
    {
        return LibKdCraft.Result(LibKdCraft.RESULT_UPGRADE, 0, 0, slot, stat, value, name, "");
    }

    function _item(uint256 itemId, string memory name) private pure returns (LibKdCraft.Result memory) {
        return LibKdCraft.Result(LibKdCraft.RESULT_ITEM, itemId, 1, 0, 0, 0, name, "");
    }
}
