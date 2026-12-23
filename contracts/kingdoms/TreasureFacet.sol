// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibKdTreasure} from "./libraries/LibKdTreasure.sol";
import {
    LibKdTreasureSwap,
    IKdTreasureEvents,
    TreasureZeroAmount,
    TreasureSwapClosed
} from "./libraries/LibKdTreasureSwap.sol";

/**
 * @title TreasureFacet
 * @notice The treasure catalogue (owner-defined schemas), owner mints, and
 *         treasure swaps: burn N of one treasure for 1 of another.
 * @dev    Ported from Omni-Kingdoms TreasureFacet.sol and
 *         libraries/TreasureLib.sol. Treasures are fungible ledger ids held
 *         by the account (see LibKdTreasure for why they are no longer bound
 *         to a hero), so the per-player counters and the
 *         `playerToTreasure` arrays are gone and `getTreasurePlayer` became
 *         an account balance.
 *
 *         Fixed: `createTreasureSchema` and `mintTreasure` were open to
 *         anyone (TreasureFacet.sol:99-107), an unlimited mint of any
 *         treasure to any player; both are owner-only now. Swap recipes
 *         existed in the source only as an internal constructor that was
 *         never exposed or executed (TreasureFacet.sol:54-63); they are
 *         owner-defined here and players run them.
 */
contract TreasureFacet is Guarded, IKdTreasureEvents {
    // ------------------------------------------------------------------
    // owner
    // ------------------------------------------------------------------

    /// @dev Ported from TreasureFacet.sol:99-102, now owner-only.
    function treasureCreateSchema(uint256 rank, string calldata name, string calldata uri)
        external
        onlyOwner
        returns (uint256 schemaId)
    {
        schemaId = LibKdTreasureSwap.createSchema(rank, name, uri);
    }

    /// @notice Mints `amount` of a treasure to `to`.
    /// @dev Ported from TreasureFacet.sol:104-107, which anyone could call;
    ///      gated to the owner and blocked while the module is paused.
    function treasureMint(address to, uint256 schemaId, uint256 amount)
        external
        onlyOwner
        whenNotPaused(LibKdTreasureSwap.MODULE)
    {
        if (amount == 0) revert TreasureZeroAmount();
        LibKdTreasure.mint(to, schemaId, amount);
        emit TreasureMinted(to, schemaId, amount);
    }

    /// @notice Adds a swap: burn `quantity` of `fromId` for 1 of `toId`.
    function treasureCreateSwap(uint256 fromId, uint256 toId, uint256 quantity)
        external
        onlyOwner
        returns (uint256 swapId)
    {
        swapId = LibKdTreasureSwap.createSwap(fromId, toId, quantity);
    }

    function treasureSetSwapActive(uint256 swapId, bool active) external onlyOwner {
        LibKdTreasureSwap.swap(swapId).active = active;
        emit TreasureSwapActiveSet(swapId, active);
    }

    // ------------------------------------------------------------------
    // players
    // ------------------------------------------------------------------

    /// @notice Runs swap `swapId` `times` times: burns `quantity * times` of
    ///         its input treasure from the caller and mints `times` of its
    ///         output.
    function treasureSwap(uint256 swapId, uint256 times) external whenNotPaused(LibKdTreasureSwap.MODULE) {
        LibKdTreasureSwap.Swap storage sw = LibKdTreasureSwap.swap(swapId);
        if (!sw.active) revert TreasureSwapClosed(swapId);
        if (times == 0) revert TreasureZeroAmount();
        LibKdTreasure.burn(msg.sender, sw.fromId, sw.quantity * times);
        LibKdTreasure.mint(msg.sender, sw.toId, times);
        sw.swapped += times;
        emit TreasureSwapped(msg.sender, swapId, times);
        LibSendPower.earn(msg.sender, LibSendPower.TREASURE_SWAP, 0);
    }

    // ------------------------------------------------------------------
    // views
    // ------------------------------------------------------------------

    /// @notice Number of treasure schemas (ids 1..count).
    function treasureCount() external view returns (uint256) {
        return LibKdTreasure.s().schemaCount;
    }

    /// @notice Schema number `index` (0-based: index 0 is schema id 1).
    function treasureAt(uint256 index) external view returns (LibKdTreasureSwap.SchemaView memory) {
        return LibKdTreasureSwap.schemaView(index + 1);
    }

    function treasureSchema(uint256 schemaId) external view returns (LibKdTreasureSwap.SchemaView memory) {
        return LibKdTreasureSwap.schemaView(schemaId);
    }

    function treasureSchemas() external view returns (LibKdTreasureSwap.SchemaView[] memory list) {
        list = new LibKdTreasureSwap.SchemaView[](LibKdTreasure.s().schemaCount);
        for (uint256 i = 0; i < list.length; i++) {
            list[i] = LibKdTreasureSwap.schemaView(i + 1);
        }
    }

    /// @notice Id of the schema named `name` (case and spaces ignored), or 0.
    function treasureFind(string calldata name) external view returns (uint256) {
        return LibKdTreasureSwap.findByKey(LibKdTreasureSwap.nameKey(name));
    }

    /// @notice How many of each treasure `account` holds; entry i is schema id i + 1.
    function treasureBalancesOf(address account) external view returns (uint256[] memory balances) {
        balances = new uint256[](LibKdTreasure.s().schemaCount);
        for (uint256 i = 0; i < balances.length; i++) {
            balances[i] = LibLedger.balanceOf(account, LibKdTreasure.ledgerId(i + 1));
        }
    }

    function treasureSwapCount() external view returns (uint256) {
        return LibKdTreasureSwap.s().swapCount;
    }

    /// @notice Swap number `index` (0-based: index 0 is swap id 1).
    function treasureSwapAt(uint256 index) external view returns (LibKdTreasureSwap.Swap memory) {
        return LibKdTreasureSwap.swap(index + 1);
    }

    function treasureSwaps() external view returns (LibKdTreasureSwap.Swap[] memory list) {
        LibKdTreasureSwap.Storage storage st = LibKdTreasureSwap.s();
        list = new LibKdTreasureSwap.Swap[](st.swapCount);
        for (uint256 i = 0; i < list.length; i++) {
            list[i] = st.swaps[i + 1];
        }
    }
}
