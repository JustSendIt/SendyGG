// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import "./libraries/LibWorkshop.sol";

/**
 * @title WorkshopAdminFacet
 * @notice The owner's levers on the Toy Workshop, each bounded and none able to take a player's item or SEND:
 *         - the wardrobe types it works with (slot, tier, whether a Capsule Egg may hatch it), from the wardrobe
 *           catalogue, each set once and never changed;
 *         - the cut of a recycle's Toy Pellets never minted (5 % to 50 %);
 *         - Capsule Egg progress per copy recycled, by tier (0 to half an egg);
 *         - each egg tier's tier table (rows of 10,000, nothing more than one tier above the egg); a crack keeps
 *           the row it was cracked with;
 *         - the last three always together under the loop rule: a recycle's Pellets plus its egg progress (an egg
 *           valued at the Pellets building what it hatches would take) stay below the build cost that returns the
 *           copy, so recycle → build → recycle never pays in Capsule Eggs (`LibWorkshop.eggBpsLimit`);
 *         - the base build times (10 minutes to 400 days; a queued build keeps its time);
 *         - the rush rate (0.001 to 1,000 SEND a second; a rush pays at most what its caller allows);
 *         - anything that reached the escrow outside the books, to the treasury.
 */
contract WorkshopAdminFacet is Guarded, IWorkshopEvents {
    bytes32 private constant MODULE = LibWorkshop.MODULE;

    /// @notice Registers wardrobe types (at most 100 a call): `slots` 0..7 (head, eyes, face, body, hand,
    ///         left hand, pet, backdrop), `tiers` 0..5, and whether a Capsule Egg may hatch each. A type is set
    ///         once: its recycle yields and build recipe can never be changed under anyone's materials.
    function workshopSetTypes(
        uint256[] calldata typeIds,
        uint8[] calldata slots,
        uint8[] calldata tiers,
        bool[] calldata eggPrize
    ) external onlyOwner {
        uint256 n = typeIds.length;
        if (slots.length != n || tiers.length != n || eggPrize.length != n) revert WorkshopLengthMismatch();
        if (n == 0 || n > LibWorkshop.MAX_TYPES_BATCH) revert WorkshopBatchTooLarge(n, LibWorkshop.MAX_TYPES_BATCH);
        LibWorkshop.Storage storage st = LibWorkshop.s();
        for (uint256 i; i < n; ++i) {
            uint256 id = typeIds[i];
            if (id == 0 || id > LibWorkshop.MAX_TYPE_ID || slots[i] >= LibWorkshop.SLOTS || tiers[i] >= LibWorkshop.TIERS) {
                revert WorkshopBadType(id, slots[i], tiers[i]);
            }
            LibWorkshop.TypeInfo storage t = st.types[id];
            if (t.set) revert WorkshopTypeAlreadySet(id);
            t.set = true;
            t.slot = slots[i];
            t.tier = tiers[i];
            t.eggPrize = eggPrize[i];
            st.typeCount += 1;
            if (eggPrize[i]) {
                uint32[] storage pool = st.pool[tiers[i]];
                if (pool.length >= LibWorkshop.POOL_MAX) revert WorkshopPoolFull(tiers[i]);
                pool.push(uint32(id));
            }
            emit WorkshopTypeSet(id, slots[i], tiers[i], eggPrize[i]);
        }
    }

    /// @notice The share of a recycle's Toy Pellets that is never minted, in basis points (500 to 5,000), so a
    ///         recycle never pays back a whole build. Refused when it would make recycle → build → recycle pay in
    ///         Capsule Eggs at the egg yields now set (lower them first: `workshopConfig().eggBpsLimit`).
    function workshopSetCut(uint256 bps) external onlyOwner {
        if (bps < LibWorkshop.MIN_CUT || bps > LibWorkshop.MAX_CUT) revert WorkshopBadConfig();
        LibWorkshop.s().cutBps = uint16(bps);
        LibWorkshop.requireLoopCostsMore();
        emit WorkshopCutSet(bps);
    }

    /// @notice Capsule Egg progress per copy of `tier` recycled, in basis points (10,000 hatch one egg): at most
    ///         5,000, and below the loop rule's limit at this cut and egg table (`workshopConfig().eggBpsLimit`), so
    ///         a recycle's Pellets plus its egg progress are always worth less than the build that returns the copy.
    function workshopSetEggYield(uint8 tier, uint256 bps) external onlyOwner {
        if (tier >= LibWorkshop.TIERS) revert WorkshopBadTier(tier);
        if (bps > LibWorkshop.MAX_EGG_BPS) revert WorkshopBadConfig();
        LibWorkshop.s().eggBps[tier] = uint16(bps);
        LibWorkshop.requireLoopCostsMore();
        emit WorkshopEggYieldSet(tier, bps);
    }

    /// @notice The tier table of Capsule Eggs of `eggTier`: the chance of each prize tier in basis points, summing
    ///         to 10,000, none above `eggTier + 1`. Applies to eggs cracked from now on. Refused when the eggs it makes
    ///         would be worth so much that recycling that tier would pay at its egg yield (the loop rule), or at any
    ///         yield and cut that tier's eggs were ever earned under (`WorkshopEggTableTooRich`: eggs are one ledger id
    ///         and crack with the row in force, so a richer row would revalue eggs already earned;
    ///         `workshopConfig().eggWorthMax`).
    function workshopSetEggTable(uint8 eggTier, uint16[6] calldata row) external onlyOwner {
        if (eggTier >= LibWorkshop.TIERS) revert WorkshopBadTier(eggTier);
        if (!LibWorkshop.validRow(eggTier, row)) revert WorkshopBadConfig();
        LibWorkshop.s().eggTable[eggTier] = row;
        LibWorkshop.requireLoopCostsMore();
        LibWorkshop.requireRowKeepsPastEggs(eggTier, row); // never revalues eggs already earned (R41)
        emit WorkshopEggTableSet(eggTier, row);
    }

    /// @notice The base build time of each tier in seconds (10 minutes to 400 days), before the Tinkering discount.
    ///         Applies to builds queued from now on.
    function workshopSetBuildTimes(uint32[6] calldata secs) external onlyOwner {
        for (uint256 t; t < LibWorkshop.TIERS; ++t) {
            if (secs[t] < LibWorkshop.MIN_BUILD_TIME || secs[t] > LibWorkshop.MAX_BUILD_TIME) revert WorkshopBadConfig();
        }
        LibWorkshop.s().buildTime = secs;
        emit WorkshopBuildTimesSet(secs);
    }

    /// @notice SEND wei per second a rush skips (0.001 to 1,000 SEND).
    function workshopSetRushRate(uint256 sendPerSecond) external onlyOwner {
        if (sendPerSecond < LibWorkshop.MIN_RUSH_RATE || sendPerSecond > LibWorkshop.MAX_RUSH_RATE) revert WorkshopBadConfig();
        LibWorkshop.s().rushRate = sendPerSecond;
        emit WorkshopRushRateSet(sendPerSecond);
    }

    /// @notice Sends what of ledger id `id` reached the escrow outside the books (a plain transfer) to the
    ///         treasury. The stock, open builds' materials and eggs being cracked are never touched.
    function workshopSweepStranded(uint256 id) external onlyOwner nonReentrant(MODULE) returns (uint256 amount) {
        address esc = LibWorkshop.escrow();
        uint256 balance = LibLedger.balanceOf(esc, id);
        uint256 booked = LibWorkshop.s().booked[id];
        if (balance <= booked) revert WorkshopNothingToSweep(id);
        amount = balance - booked;
        address to = LibGuard.treasury();
        LibLedger.move(esc, to, id, amount);
        emit WorkshopStrandedSwept(id, to, amount);
    }
}
