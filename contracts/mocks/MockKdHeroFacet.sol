// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibKdHero} from "../kingdoms/libraries/LibKdHero.sol";

/// @dev Test-only stand-in for the Kingdoms hero module: writes and reads
///      `LibKdHero` records directly, so the equip, shop, craft and exchange
///      tests run without it. Mint the hero's ledger id separately
///      (`MockLedgerMintFacet.mockLedgerMint(owner, LibKdHero.ledgerId(n), 1)`).
///      Never cut into a real diamond: it rewrites any hero.
contract MockKdHeroFacet is Guarded {
    /// @dev Sets every field of hero `heroId` and raises `heroCount` to it.
    function mockKdHeroSet(uint256 heroId, LibKdHero.Hero memory h) external onlyOwner {
        LibKdHero.Storage storage st = LibKdHero.s();
        if (heroId > st.heroCount) st.heroCount = heroId;
        st.heroes[heroId] = h;
    }

    function mockKdHeroSetStatus(uint256 heroId, uint256 status) external onlyOwner {
        LibKdHero.s().heroes[heroId].status = status;
    }

    function mockKdHeroGet(uint256 heroId) external view returns (LibKdHero.Hero memory) {
        return LibKdHero.s().heroes[heroId];
    }
}
