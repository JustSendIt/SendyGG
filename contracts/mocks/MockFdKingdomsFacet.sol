// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibKdHero} from "../kingdoms/libraries/LibKdHero.sol";
import {LibKdTreasure} from "../kingdoms/libraries/LibKdTreasure.sol";

/// @dev Test-only (agent FD). Writes Kingdoms hero records and treasure
///      schemas straight into their shared storage, so the NFT pool, NFT
///      loan and URI tests can run without the Kingdoms modules that
///      normally create them. Never cut into a real diamond.
contract MockFdKingdomsFacet is Guarded {
    /// @dev Stores `h` as hero `heroId` and raises the hero count to cover it.
    function mockTdSetHero(uint256 heroId, LibKdHero.Hero calldata h) external onlyOwner {
        LibKdHero.Storage storage st = LibKdHero.s();
        st.heroes[heroId] = h;
        if (heroId > st.heroCount) st.heroCount = heroId;
    }

    function mockTdSetHeroStatus(uint256 heroId, uint256 status) external onlyOwner {
        LibKdHero.s().heroes[heroId].status = status;
    }

    function mockTdCreateTreasure(uint256 rank, string calldata name, string calldata uri)
        external
        onlyOwner
        returns (uint256)
    {
        return LibKdTreasure.create(rank, name, uri);
    }
}
