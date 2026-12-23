// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../../ledger/LibLedger.sol";
import {LibKdHero} from "./LibKdHero.sol";

/// @notice The name is too short, too long, or holds a control character, `"` or `\`.
error HeroBadName(string name);
/// @notice Another hero already carries this name (names are case-sensitive).
error HeroNameTaken(string name);
/// @notice Classes are 0 warrior, 1 assassin, 2 mage (3 paladin through the Scroll drop only).
error HeroBadClass(uint256 heroClass);
/// @notice Heroes cannot be minted to address(0).
error HeroZeroRecipient();

/// @notice Events of the hero module, emitted qualified (`IKdHeroEvents.X`)
///         from the facets and from this library, so each lands in the ABI once.
interface IKdHeroEvents {
    event HeroMinted(uint256 indexed heroId, address indexed owner, string name, uint256 heroClass);
    event HeroNameChanged(address indexed owner, uint256 indexed heroId, string newName);
    event HeroLeveledUp(uint256 indexed heroId, uint256 indexed stat, uint256 newLevel);
}

/**
 * @title LibKdHeroMint
 * @notice The one code path that creates a hero, shared by the paid mint
 *         (HeroFacet) and the allowlist drops (HeroDropFacet), and the hero
 *         module's rules. No storage: the hero record lives in `LibKdHero`.
 * @dev    Ported from Omni-Kingdoms PlayerFacet.sol:81-177 (`_mint`) and
 *         PlayerDropFacet.sol:69-203 (`_mint`, `_mintPaladin`), which were three
 *         pasted copies of the same code over three pasted storage structs.
 */
library LibKdHeroMint {
    /// @dev Omni-Kingdoms' fourth class, only minted by a drop named "Scroll".
    uint256 internal constant PALADIN = 3;

    /// @dev PlayerFacet.sol:295 `cost = 16000000000000000` (0.016 ETH; the
    ///      source priced heroes in ETH, so they still are).
    uint256 internal constant MINT_PRICE = 0.016 ether;
    /// @dev PlayerFacet.sol:83 `require(s.playerCount <= 8000)`, which let an
    ///      8001st hero through; the port stops at 8000.
    uint256 internal constant MINT_CAP = 8000;
    /// @dev PlayerFacet.sol:86-87: 3 to 10 bytes at mint.
    uint256 internal constant NAME_MIN = 3;
    uint256 internal constant NAME_MAX = 10;
    /// @dev PlayerFacet.sol:196-197: a new name is longer than 3 and shorter than 10 bytes.
    uint256 internal constant RENAME_MIN = 4;
    uint256 internal constant RENAME_MAX = 9;
    /// @dev PlayerFacet.sol:245: the next level costs `level * 10` xp.
    uint256 internal constant XP_PER_LEVEL = 10;

    /// @notice Reverts unless `name` is `min..max` bytes with no control
    ///         character, `"` or `\`, and is not taken. Returns its key.
    /// @dev    The character rule is new: Omni pasted names raw into its
    ///         tokenURI JSON (ERC721Facet.sol:160), so a quote in a name
    ///         rewrote the hero's attributes.
    function checkName(string memory name, uint256 min, uint256 max) internal view returns (bytes32 key) {
        bytes memory b = bytes(name);
        if (b.length < min || b.length > max) revert HeroBadName(name);
        for (uint256 i; i < b.length; ++i) {
            bytes1 c = b[i];
            if (c < 0x20 || c == 0x7f || c == '"' || c == "\\") revert HeroBadName(name);
        }
        key = keccak256(b);
        if (LibKdHero.s().usedNames[key]) revert HeroNameTaken(name);
    }

    /// @notice Creates hero `heroCount + 1` with its class's starting stats
    ///         and mints its ledger id to `to`.
    /// @dev    Ported from PlayerFacet.sol:81-177 and PlayerDropFacet.sol:166-203.
    ///         Stats per class (level 1, 0 xp, idle, luck/wisdom/haki/perception 1):
    ///         warrior  str 11, health 12, magic 10, mana 10, agility 10, defense 11;
    ///         assassin str 11, health 11, magic 10, mana 10, agility 12, defense 10;
    ///         mage     str 10, health 10, magic 12, mana 12, agility 10, defense 10;
    ///         paladin  13 in all six.
    function mint(address to, string memory name, bool male, uint256 heroClass) internal returns (uint256 heroId) {
        if (to == address(0)) revert HeroZeroRecipient();
        if (heroClass > PALADIN) revert HeroBadClass(heroClass);
        bytes32 key = checkName(name, NAME_MIN, NAME_MAX);

        LibKdHero.Storage storage hs = LibKdHero.s();
        heroId = ++hs.heroCount;
        hs.usedNames[key] = true;
        LibKdHero.Hero storage h = hs.heroes[heroId];
        h.level = 1;
        h.luck = 1;
        h.wisdom = 1;
        h.haki = 1;
        h.perception = 1;
        h.name = name;
        h.male = male;
        h.heroClass = heroClass;
        h.bornAt = block.timestamp;
        if (heroClass == LibKdHero.WARRIOR) {
            _stats(h, 11, 12, 10, 10, 10, 11);
            h.uri = male
                ? "https://ipfs.io/ipfs/QmV5pSsMGGMLW3Y9yQ8qSLSMDQakdnjhjS4k5he6mJyPeH"
                : "https://ipfs.io/ipfs/QmfBNHpxpwUNgtw6iXBxKXLbVxom8mpdBsgqZZy59pRM5C";
        } else if (heroClass == LibKdHero.ASSASSIN) {
            _stats(h, 11, 11, 10, 10, 12, 10);
            h.uri = male
                ? "https://ipfs.io/ipfs/QmQXeYe9rxRkkqfEB7DrZRSG2S1yrNgj64V8m6v7KetzQd"
                : "https://ipfs.io/ipfs/QmUqZKRudnang1GXbD2nHHwmJfNNBFQVdmoH8WAneaii5h";
        } else if (heroClass == LibKdHero.MAGE) {
            _stats(h, 10, 10, 12, 12, 10, 10);
            h.uri = male
                ? "https://ipfs.io/ipfs/QmUbWxUd8sX4MZojKERUPmPu9YtAYfYroBS4Te1HJEKucy"
                : "https://ipfs.io/ipfs/QmbVABt9sKpNUa8DgMJde3DBCQyorSCT9V1Dzd6cJ8ZUmP";
        } else {
            _stats(h, 13, 13, 13, 13, 13, 13);
            h.uri = male
                ? "https://ipfs.io/ipfs/QmWQQL6N9Afcq2pdbGvja1TViiCWk4k6vB5VMC9tcMKce9"
                : "https://ipfs.io/ipfs/QmRidJfgfR6V9LBvYA6RKojDPykq5G2zLnNAxArLMUMnCd";
        }

        uint256 id = LibKdHero.ledgerId(heroId);
        LibLedger.mint(to, id, 1);
        LibLedger.setMeta(id, name, "HERO", 0);
        emit IKdHeroEvents.HeroMinted(heroId, to, name, heroClass);
    }

    function _stats(
        LibKdHero.Hero storage h,
        uint256 strength,
        uint256 health,
        uint256 magic,
        uint256 mana,
        uint256 agility,
        uint256 defense
    ) private {
        h.strength = strength;
        h.health = health;
        h.currentHealth = health;
        h.magic = magic;
        h.mana = mana;
        h.maxMana = mana;
        h.agility = agility;
        h.defense = defense;
    }
}
