// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../ledger/LibLedger.sol";
import {LibKdHero} from "../kingdoms/libraries/LibKdHero.sol";
import {LibKdTreasure} from "../kingdoms/libraries/LibKdTreasure.sol";
import {LibSeasons, SEASON_CROWN_MIN_IDX} from "../seasons/libraries/LibSeasons.sol";
import {LibSendUriCard, UriCard, UriRow} from "./libraries/LibSendUriCard.sol";

/// @notice Nothing of ledger id `id` exists (its total supply is 0).
error UriNoSuchToken(uint256 id);

/**
 * @title UriCardFacet
 * @notice The data behind every ledger id's metadata card: heroes show their
 *         Kingdoms record (name, class, level, status, stats, gear),
 *         treasures their catalogue entry, season items their season,
 *         week, slot, level and rarity (the accent by rarity), and every
 *         other id a card built from the ledger: kind, sub-id, supply,
 *         metadata and, for unique ids, the holder. The SEND card also shows the $SEND the ledger
 *         holds as its 1:1 backing and the ERC-20's address. UriFacet renders
 *         these cards as SVG and JSON.
 * @dev    Split from UriFacet to keep both under EIP-170 in the unoptimised
 *         build. Views only; no storage, no init, no admin.
 */
contract UriCardFacet {
    /// @notice The card of `id` as a struct (accent colour, heading, title,
    ///         description, rows), for UriFacet and for a UI that draws its own.
    function uriCardOf(uint256 id) external view returns (UriCard memory) {
        return _card(id);
    }

    // ------------------------------------------------------------------
    // cards
    // ------------------------------------------------------------------

    function _card(uint256 id) private view returns (UriCard memory) {
        if (LibLedger.totalSupply(id) == 0) revert UriNoSuchToken(id);
        uint8 kind = LibLedger.kindOf(id);
        uint256 sub = LibLedger.subOf(id);
        if (kind == LibLedger.KIND_HERO && LibKdHero.exists(sub)) return _hero(id, sub);
        if (kind == LibLedger.KIND_TREASURE && LibKdTreasure.s().schemas[sub].exists) return _treasure(id, sub);
        if (kind == LibLedger.KIND_SEASON && LibSeasons.isItem(sub)) return _season(id, sub);
        return _generic(id, kind, sub);
    }

    function _hero(uint256 id, uint256 heroId) private view returns (UriCard memory c) {
        LibKdHero.Hero storage h = LibKdHero.s().heroes[heroId];
        string memory number = LibSendUriCard.toString(heroId);
        c.accent = "#f2b134";
        c.kicker = string.concat("HERO #", number);
        c.title = bytes(h.name).length == 0 ? string.concat("Hero #", number) : h.name;
        c.description = string.concat("Kingdoms hero #", number, " of the Send world.");
        uint256 equipped;
        for (uint256 i = 0; i < 7; ++i) {
            if (h.gear[i] != 0) ++equipped;
        }
        UriRow[] memory r = new UriRow[](17);
        r[0] = LibSendUriCard.text("Class", _className(h.heroClass));
        r[1] = LibSendUriCard.number("Level", h.level);
        r[2] = LibSendUriCard.number("XP", h.xp);
        r[3] = LibSendUriCard.text("Status", _statusName(h.status));
        r[4] = LibSendUriCard.text("Gender", h.male ? "Male" : "Female");
        r[5] = LibSendUriCard.text("Health", _ratio(h.currentHealth, h.health));
        r[6] = LibSendUriCard.text("Mana", _ratio(h.mana, h.maxMana));
        r[7] = LibSendUriCard.number("Strength", h.strength);
        r[8] = LibSendUriCard.number("Magic", h.magic);
        r[9] = LibSendUriCard.number("Agility", h.agility);
        r[10] = LibSendUriCard.number("Luck", h.luck);
        r[11] = LibSendUriCard.number("Wisdom", h.wisdom);
        r[12] = LibSendUriCard.number("Haki", h.haki);
        r[13] = LibSendUriCard.number("Perception", h.perception);
        r[14] = LibSendUriCard.number("Defense", h.defense);
        r[15] = LibSendUriCard.text("Gear", _ratio(equipped, 7));
        r[16] = LibSendUriCard.text("Holder", LibSendUriCard.shortAddress(LibLedger.ownerOf(id)));
        c.rows = r;
    }

    function _treasure(uint256 id, uint256 schemaId) private view returns (UriCard memory c) {
        LibKdTreasure.Schema storage t = LibKdTreasure.s().schemas[schemaId];
        string memory number = LibSendUriCard.toString(schemaId);
        c.accent = "#b06cf0";
        c.kicker = string.concat("TREASURE #", number);
        c.title = bytes(t.name).length == 0 ? string.concat("Treasure #", number) : t.name;
        c.description = string.concat("Kingdoms treasure of schema #", number, " of the Send world.");
        UriRow[] memory r = new UriRow[](4);
        r[0] = LibSendUriCard.text("Kind", "Treasure");
        r[1] = LibSendUriCard.number("Rank", t.rank);
        r[2] = LibSendUriCard.number("Supply", LibLedger.totalSupply(id));
        uint256 n = 3;
        if (bytes(t.uri).length != 0) r[n++] = LibSendUriCard.text("Source", t.uri);
        c.rows = _shrink(r, n);
    }

    /// @dev A season item: its numbers come from its id (season, week, idx), its name from the ledger (the first
    ///      claim named it), the accent from its rarity. Names and art of the catalogue live off-chain.
    function _season(uint256 id, uint256 itemId) private view returns (UriCard memory c) {
        (uint256 season, uint256 week, uint256 idx) = LibSeasons.split(itemId);
        bool crown = idx >= SEASON_CROWN_MIN_IDX;
        uint8 rarity = LibSeasons.rarityOf(week);
        uint256 level = crown ? LibSeasons.crownLevel(LibSeasons.crownTierOf(idx)) : 10 * week + idx;
        string memory slot = crown || idx == 0 ? "Head" : idx == 1 ? "Face" : idx == 2 ? "Back" : "Trail";
        string memory rarityName = _rarityName(rarity);
        LibLedger.Meta storage m = LibLedger.s().meta[id];
        c.accent = _rarityAccent(rarity);
        c.kicker = string.concat("SEASON ", LibSendUriCard.toString(season), crown ? " CROWN" : string.concat(" WEEK ", LibSendUriCard.toString(week)));
        c.title = m.set && bytes(m.name).length != 0 ? m.name : LibSeasons.itemName(itemId);
        c.description = string.concat(
            "A ", rarityName, " season item of Season Hall: level ", LibSendUriCard.toString(level), ", worn on the ", slot,
            crown ? ", for a final rank in the top 25." : ". Claimed with season XP, once per Send ID; it trades like any ledger item."
        );
        UriRow[] memory r = new UriRow[](7);
        r[0] = LibSendUriCard.number("Season", season);
        r[1] = crown ? LibSendUriCard.text("Week", "Crown") : LibSendUriCard.number("Week", week);
        r[2] = LibSendUriCard.text("Slot", slot);
        r[3] = LibSendUriCard.number("Level", level);
        r[4] = LibSendUriCard.text("Rarity", rarityName);
        r[5] = LibSendUriCard.number("Supply", LibLedger.totalSupply(id));
        r[6] = LibSendUriCard.number("Item id", itemId);
        c.rows = r;
    }

    function _generic(uint256 id, uint8 kind, uint256 sub) private view returns (UriCard memory c) {
        LibLedger.Meta storage m = LibLedger.s().meta[id];
        bool unique = LibLedger.isUnique(id);
        string memory kindName = _kindName(kind);
        // a drop reads "<collection> #<serial>", everything else "#<sub-id>"
        string memory subText = kind == LibLedger.KIND_DROP
            ? string.concat(LibSendUriCard.toString(sub >> 64), " #", LibSendUriCard.toString(sub & type(uint64).max))
            : string.concat("#", LibSendUriCard.toString(sub));
        c.accent = _accent(kind);
        c.kicker = string.concat(_upper(kindName), " ", subText);
        c.title = m.set && bytes(m.name).length != 0 ? m.name : string.concat(kindName, " ", subText);
        c.description =
            string.concat(kindName, " ", subText, " in the Send ledger (ledger id ", LibSendUriCard.toString(id), ").");

        uint8 decimals = m.set ? m.decimals : (unique ? 0 : 18);
        UriRow[] memory r = new UriRow[](8);
        uint256 n;
        r[n++] = LibSendUriCard.text("Kind", kindName);
        if (kind == LibLedger.KIND_DROP) {
            r[n++] = LibSendUriCard.text("Collection", LibSendUriCard.toString(sub >> 64));
            r[n++] = LibSendUriCard.text("Serial", LibSendUriCard.toString(sub & type(uint64).max));
        } else {
            r[n++] = LibSendUriCard.text("Sub-id", LibSendUriCard.toString(sub));
        }
        if (m.set && bytes(m.symbol).length != 0) r[n++] = LibSendUriCard.text("Symbol", m.symbol);
        r[n++] = LibSendUriCard.text("Supply", LibSendUriCard.formatUnits(LibLedger.totalSupply(id), decimals));
        r[n++] = LibSendUriCard.number("Decimals", decimals);
        if (unique) r[n++] = LibSendUriCard.text("Holder", LibSendUriCard.shortAddress(LibLedger.ownerOf(id)));
        if (id == LibLedger.SEND) {
            LibLedger.Storage storage ls = LibLedger.s();
            r[n++] = LibSendUriCard.text("Backed by", LibSendUriCard.formatUnits(ls.sendHeld, decimals));
            r[n++] = LibSendUriCard.text("ERC-20", LibSendUriCard.shortAddress(ls.sendToken));
        }
        c.rows = _shrink(r, n);
    }

    // ------------------------------------------------------------------
    // names
    // ------------------------------------------------------------------

    function _kindName(uint8 kind) private pure returns (string memory) {
        if (kind == LibLedger.KIND_LP) return "LP share";
        if (kind == LibLedger.KIND_STAKE) return "Stake position";
        if (kind == LibLedger.KIND_HERO) return "Hero";
        if (kind == LibLedger.KIND_ITEM) return "Item";
        if (kind == LibLedger.KIND_GEAR) return "Gear";
        if (kind == LibLedger.KIND_DROP) return "Drop";
        if (kind == LibLedger.KIND_TREASURE) return "Treasure";
        if (kind == LibLedger.KIND_SEASON) return "Season item";
        if (kind == LibLedger.KIND_FUNGIBLE) return "Currency";
        return string.concat("Kind ", LibSendUriCard.toString(kind));
    }

    function _accent(uint8 kind) private pure returns (string memory) {
        if (kind == LibLedger.KIND_LP) return "#3aa0f0";
        if (kind == LibLedger.KIND_STAKE) return "#38c172";
        if (kind == LibLedger.KIND_HERO) return "#f2b134";
        if (kind == LibLedger.KIND_GEAR) return "#e8663d";
        if (kind == LibLedger.KIND_DROP) return "#f06292";
        if (kind == LibLedger.KIND_TREASURE) return "#b06cf0";
        if (kind == LibLedger.KIND_FUNGIBLE) return "#ffd166";
        return "#9aa5b1";
    }

    function _rarityName(uint8 rarity) private pure returns (string memory) {
        if (rarity == 1) return "common";
        if (rarity == 2) return "uncommon";
        if (rarity == 3) return "rare";
        if (rarity == 4) return "epic";
        return "legendary";
    }

    /// @dev The season items' colours by rarity: grey, green, blue, purple, then the realm's reward gold.
    function _rarityAccent(uint8 rarity) private pure returns (string memory) {
        if (rarity == 1) return "#a7b4c2";
        if (rarity == 2) return "#38c172";
        if (rarity == 3) return "#3aa0f0";
        if (rarity == 4) return "#b06cf0";
        return "#ffb340";
    }

    function _className(uint256 heroClass) private pure returns (string memory) {
        if (heroClass == LibKdHero.WARRIOR) return "Warrior";
        if (heroClass == LibKdHero.ASSASSIN) return "Assassin";
        if (heroClass == LibKdHero.MAGE) return "Mage";
        return string.concat("Class ", LibSendUriCard.toString(heroClass));
    }

    function _statusName(uint256 status) private pure returns (string memory) {
        if (status == LibKdHero.IDLE) return "Idle";
        if (status == LibKdHero.HEALTH_TRAIN) return "Training health";
        if (status == LibKdHero.GOLD_QUEST) return "Gold quest";
        if (status == LibKdHero.MANA_TRAIN) return "Training mana";
        if (status == LibKdHero.ARENA) return "In the arena";
        if (status == LibKdHero.GEM_QUEST) return "Gem quest";
        if (status == LibKdHero.LISTED) return "Listed";
        return string.concat("Status ", LibSendUriCard.toString(status));
    }

    function _ratio(uint256 a, uint256 b) private pure returns (string memory) {
        return string.concat(LibSendUriCard.toString(a), " / ", LibSendUriCard.toString(b));
    }

    function _upper(string memory s) private pure returns (string memory) {
        bytes memory b = bytes(s);
        bytes memory out = new bytes(b.length);
        for (uint256 i = 0; i < b.length; ++i) {
            bytes1 c = b[i];
            out[i] = c >= "a" && c <= "z" ? bytes1(uint8(c) - 32) : c;
        }
        return string(out);
    }

    function _shrink(UriRow[] memory rows, uint256 n) private pure returns (UriRow[] memory) {
        assembly ("memory-safe") {
            mstore(rows, n)
        }
        return rows;
    }
}
