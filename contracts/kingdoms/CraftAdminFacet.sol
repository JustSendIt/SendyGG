// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibKdCraft, IKdCraftEvents} from "./libraries/LibKdCraft.sol";

/**
 * @title CraftAdminFacet
 * @notice The owner writes the recipe book.
 * @dev    Ported from Omni-Kingdoms CraftFacet.sol:412-436
 *         (`createBasicCraft`, `createAdvancedCraft`), which had no access
 *         control at all: anyone could write a recipe that turned any named
 *         piece into anything for free. Recipes are owner-only here and
 *         validated against their book (see LibKdCraft).
 */
contract CraftAdminFacet is Guarded, IKdCraftEvents {
    /// @notice Adds a recipe to `book` (0 basic, 1 mana, 2 advanced).
    /// @param gear  name of the gear piece the recipe takes ("" for none)
    /// @param cost  SEND, hero mana, treasure and item costs
    /// @param result what it makes: upgrade the piece (0), mint a gear schema
    ///               (1) or mint `amount` of an item type (2)
    function craftCreate(
        uint256 book,
        string calldata gear,
        LibKdCraft.Cost calldata cost,
        LibKdCraft.Result calldata result
    ) external onlyOwner returns (uint256 recipeId) {
        recipeId = LibKdCraft.create(book, gear, cost, result);
    }

    /// @notice Opens or closes a recipe.
    function craftSetActive(uint256 recipeId, bool active) external onlyOwner {
        LibKdCraft.recipe(recipeId).active = active;
        emit CraftRecipeActiveSet(recipeId, active);
    }
}
