// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../ledger/LibLedger.sol";
import {LibKdHero} from "./libraries/LibKdHero.sol";
import {LibKdHeroMint} from "./libraries/LibKdHeroMint.sol";
import {LibKdHeroUri} from "./libraries/LibKdHeroUri.sol";
import {LibKdPot} from "./libraries/LibKdPot.sol";

/**
 * @title HeroViewFacet
 * @notice Read-only views of the hero module for the game UI: heroes by id,
 *         the heroes an account holds, name availability, metadata, the mint
 *         configuration and the Kingdom reward pot.
 * @dev    Ported from PlayerFacet.sol:285-344 (`playerCount`, `getPlayer`,
 *         `nameAvailable`, `ownerOfPlayer`, `getPlayers`, `getBlocktime`) and
 *         ERC721Facet.sol:148-167 (`tokenURI`).
 */
contract HeroViewFacet {
    /// @notice The mint rules, for the UI.
    struct HeroConfig {
        uint256 mintPrice; // ledger ETH (wei) per paid mint
        uint256 mintCap; // heroes that may exist before the paid mint closes
        uint256 xpPerLevel; // level N -> N+1 costs N * xpPerLevel xp
        uint256 nameMin; // bytes, at mint
        uint256 nameMax;
        uint256 renameMin; // bytes, when renaming
        uint256 renameMax;
    }

    /// @notice The Kingdom reward pot (LibKdPot), for the UI.
    struct HeroPotView {
        uint256 balance; // SEND available for rewards
        uint256 totalFunded; // all SEND ever paid in (owner and fees)
        uint256 totalPaid; // all SEND ever paid out as rewards
    }

    /// @notice Heroes minted so far; ids run 1..heroCount().
    function heroCount() external view returns (uint256) {
        return LibKdHero.s().heroCount;
    }

    /// @notice The hero record (reverts `KdNoSuchHero` for an unknown id).
    function heroGet(uint256 heroId) external view returns (LibKdHero.Hero memory) {
        return LibKdHero.hero(heroId);
    }

    /// @notice Several heroes at once (reverts on any unknown id).
    function heroGetMany(uint256[] calldata heroIds) external view returns (LibKdHero.Hero[] memory heroes) {
        heroes = new LibKdHero.Hero[](heroIds.length);
        for (uint256 i; i < heroIds.length; ++i) {
            heroes[i] = LibKdHero.hero(heroIds[i]);
        }
    }

    /// @notice The account holding the hero, address(0) if it does not exist.
    ///         A hero held by a module (e.g. listed for sale) reports that
    ///         module's escrow account.
    function heroOwnerOf(uint256 heroId) external view returns (address) {
        return LibKdHero.ownerOf(heroId);
    }

    /// @notice The hero's ERC-6909 token id on the ledger.
    function heroLedgerId(uint256 heroId) external pure returns (uint256) {
        return LibKdHero.ledgerId(heroId);
    }

    /// @notice Every hero `account` holds right now.
    /// @dev    Ledger transfers do not notify modules, so a stored per-account
    ///         list (Omni's `addressToPlayers`) would go stale the moment a hero
    ///         moves through `LedgerFacet.transfer`. This view scans ids
    ///         1..heroCount() against `LibLedger.ownerOf` instead: always right,
    ///         about 2,700 gas per hero read cold (21.4M measured for 8,000).
    ///         Use `heroIdsOfRange` to page through a large world.
    function heroIdsOf(address account) external view returns (uint256[] memory) {
        return _scan(account, 1, LibKdHero.s().heroCount);
    }

    /// @notice The heroes `account` holds among ids `fromId..toId` (inclusive,
    ///         clamped to the minted range).
    function heroIdsOfRange(address account, uint256 fromId, uint256 toId) external view returns (uint256[] memory) {
        uint256 count = LibKdHero.s().heroCount;
        if (fromId == 0) fromId = 1;
        if (toId > count) toId = count;
        return _scan(account, fromId, toId);
    }

    /// @notice The Kingdom reward pot: SEND available for rewards, and all
    ///         SEND ever paid in and out.
    function heroPot() external view returns (HeroPotView memory) {
        LibKdPot.Storage storage p = LibKdPot.s();
        return HeroPotView({balance: p.balance, totalFunded: p.totalFunded, totalPaid: p.totalPaid});
    }

    /// @notice SEND one hero may draw from the pot per UTC day through gold
    ///         quests and monster rewards.
    function heroDailyCap() external view returns (uint256) {
        return LibKdPot.heroDailyCap();
    }

    /// @notice What is left of the hero's daily cap today, and when the
    ///         next UTC day (a full cap) starts; while a hero that changed
    ///         hands settles in, `left` is 0 and `resetsAt` is when it may earn.
    function heroDailyCapLeft(uint256 heroId) external view returns (uint256 left, uint256 resetsAt) {
        LibKdHero.hero(heroId);
        left = LibKdPot.heroCapLeft(heroId);
        resetsAt = (LibKdPot.day(block.timestamp) + 1) * 1 days;
        uint256 settled = LibKdPot.settledAt(heroId);
        if (settled > block.timestamp) resetsAt = settled; // a hero that changed hands earns again then
    }

    /// @notice When `heroId` may earn pot SEND again after changing hands (0 or
    ///         a past time: now). Quests and monsters pay it nothing until
    ///         then, and the arena's daily reward refuses it.
    function heroSettledAt(uint256 heroId) external view returns (uint256) {
        LibKdHero.hero(heroId);
        return LibKdPot.settledAt(heroId);
    }

    /// @notice The pot's escrow account on the ledger.
    function heroPotEscrow() external pure returns (address) {
        return LibKdPot.escrow();
    }

    /// @notice True when no hero carries `name` (names are case-sensitive).
    /// @dev    Omni's `nameAvailable` returned the opposite (true when taken,
    ///         PlayerFacet.sol:184-187).
    function heroNameAvailable(string calldata name) external view returns (bool) {
        return !LibKdHero.s().usedNames[keccak256(bytes(name))];
    }

    /// @notice xp the hero needs for its next level (`level * 10`).
    function heroXpToLevel(uint256 heroId) external view returns (uint256) {
        return LibKdHero.hero(heroId).level * LibKdHeroMint.XP_PER_LEVEL;
    }

    /// @notice ERC-721-style metadata JSON (base64 data URI).
    function heroTokenUri(uint256 heroId) external view returns (string memory) {
        return LibKdHeroUri.tokenUri(LibKdHero.hero(heroId));
    }

    function heroConfig() external pure returns (HeroConfig memory) {
        return HeroConfig({
            mintPrice: LibKdHeroMint.MINT_PRICE,
            mintCap: LibKdHeroMint.MINT_CAP,
            xpPerLevel: LibKdHeroMint.XP_PER_LEVEL,
            nameMin: LibKdHeroMint.NAME_MIN,
            nameMax: LibKdHeroMint.NAME_MAX,
            renameMin: LibKdHeroMint.RENAME_MIN,
            renameMax: LibKdHeroMint.RENAME_MAX
        });
    }

    /// @notice The current block timestamp (Omni's `getBlocktime`), for the
    ///         UI's timers under the game's time machine.
    function heroBlockTime() external view returns (uint256) {
        return block.timestamp;
    }

    function _scan(address account, uint256 fromId, uint256 toId) private view returns (uint256[] memory ids) {
        if (fromId > toId) return new uint256[](0);
        ids = new uint256[](toId - fromId + 1);
        uint256 n;
        for (uint256 id = fromId; id <= toId; ++id) {
            if (LibLedger.ownerOf(LibKdHero.ledgerId(id)) == account) ids[n++] = id;
        }
        assembly ("memory-safe") {
            mstore(ids, n)
        }
    }
}
