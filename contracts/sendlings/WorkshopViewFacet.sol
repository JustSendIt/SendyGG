// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibGuard} from "../libraries/LibGuard.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibSendlingIds} from "./libraries/LibSendlingIds.sol";
import "./libraries/LibWorkshop.sol";

/**
 * @title WorkshopViewFacet
 * @notice The Toy Workshop's reads: types and their recipes, builds, cracks, a Send ID's Tinkering, the owner's
 *         tables and the books.
 */
contract WorkshopViewFacet {
    uint256 private constant MAX_LIST = 400;

    /// @notice A wardrobe type as the workshop knows it, with its build recipe and its stock.
    function workshopType(uint256 typeId) public view returns (WorkshopTypeView memory v) {
        LibWorkshop.Storage storage st = LibWorkshop.s();
        LibWorkshop.TypeInfo memory t = st.types[typeId];
        v.typeId = typeId;
        v.set = t.set;
        if (!t.set) return v;
        v.slot = t.slot;
        v.tier = t.tier;
        v.eggPrize = t.eggPrize;
        v.stock = st.stock[typeId];
        v.pellets = LibWorkshop.pelletCost(t.tier);
        v.spark = LibWorkshop.needsSpark(t);
        v.coreId = LibSendlingIds.coreId(LibWorkshop.coreSlot(t.slot), t.tier);
        v.blueprintId = LibSendlingIds.blueprintId(typeId);
        v.soldOut = t.soldOut;
        v.restockedAt = t.restockedAt;
        v.restockSeq = t.restockSeq;
    }

    /// @notice `workshopType` for each id (at most 400).
    function workshopTypes(uint256[] calldata typeIds) external view returns (WorkshopTypeView[] memory out) {
        uint256 n = typeIds.length > MAX_LIST ? MAX_LIST : typeIds.length;
        out = new WorkshopTypeView[](n);
        for (uint256 i; i < n; ++i) out[i] = workshopType(typeIds[i]);
    }

    /// @notice The wardrobe types a Capsule Egg can hatch at prize tier `tier`. The list is only ever appended to: a
    ///         sold-out type stays in it, marked (`workshopType(id).soldOut`), and every pick skips it until it is
    ///         restocked once its supply is raised (`workshopRestock`, a re-arm, or a settle whose tier has nothing else
    ///         in stock for its crack: WORKSHOP.md step 4).
    function workshopPool(uint256 tier) external view returns (uint256[] memory types) {
        if (tier >= LibWorkshop.TIERS) revert WorkshopBadTier(tier);
        uint32[] storage pool = LibWorkshop.s().pool[tier];
        types = new uint256[](pool.length);
        for (uint256 i; i < pool.length; ++i) types[i] = pool[i];
    }

    /// @notice Build `buildId` (an empty record, id 0, when there is none).
    function workshopBuildOf(uint256 buildId) public view returns (WorkshopBuildView memory v) {
        LibWorkshop.Build storage b = LibWorkshop.s().builds[buildId];
        if (b.account == 0) return v;
        v.id = buildId;
        v.account = b.account;
        v.wallet = b.wallet;
        v.typeId = b.typeId;
        v.tier = b.tier;
        v.state = b.state;
        v.spark = b.spark;
        v.pellets = b.pellets;
        v.startedAt = b.startedAt;
        v.readyAt = b.readyAt;
        v.ready = b.state == LibWorkshop.BUILD_OPEN && block.timestamp >= b.readyAt;
        v.rushedSeconds = b.rushedSeconds;
        v.rushPaid = b.rushPaid;
        v.fromStock = b.fromStock;
    }

    /// @notice A Send ID's builds in the queue (at most eight).
    function workshopBuildsOf(uint256 account) external view returns (WorkshopBuildView[] memory out) {
        uint256[] storage ids = LibWorkshop.s().openBuilds[account];
        out = new WorkshopBuildView[](ids.length);
        for (uint256 i; i < ids.length; ++i) out[i] = workshopBuildOf(ids[i]);
    }

    /// @notice What finishing build `buildId` now would take: the seconds left and their SEND at the rush rate.
    function workshopRushQuote(uint256 buildId) external view returns (uint256 secondsLeft, uint256 cost, uint256 rate) {
        LibWorkshop.Build storage b = LibWorkshop.s().builds[buildId];
        rate = LibWorkshop.rushRateOf();
        if (b.state != LibWorkshop.BUILD_OPEN || block.timestamp >= b.readyAt) return (0, 0, rate);
        secondsLeft = b.readyAt - block.timestamp;
        cost = secondsLeft * rate;
    }

    /// @notice Crack `crackId` (an empty record, id 0, when there is none).
    function workshopCrackOf(uint256 crackId) external view returns (WorkshopCrackView memory v) {
        LibWorkshop.Crack storage c = LibWorkshop.s().cracks[crackId];
        if (c.account == 0) return v;
        v.id = crackId;
        v.account = c.account;
        v.wallet = c.wallet;
        v.eggTier = c.eggTier;
        v.state = c.state;
        v.commitBlock = c.commitBlock;
        v.rearms = c.rearms;
        v.row = c.row;
        v.prizeTier = c.prizeTier;
        v.typeId = c.typeId;
        v.returnReason = c.returnReason;
        v.lapsed = c.lapsed;
        v.pellets = c.pellets;
        v.seqAt = c.seqAt;
        if (c.state == LibWorkshop.CRACK_PENDING && block.number >= uint256(c.commitBlock) + 2) {
            if (block.number - (uint256(c.commitBlock) + 1) > 256) v.rearmDue = true;
            else v.settleable = true;
        }
    }

    /// @notice A Send ID's Tinkering skill, its Capsule Egg progress and how many builds it has queued.
    function workshopTinkerOf(uint256 account) external view returns (WorkshopTinkerView memory v) {
        LibWorkshop.Storage storage st = LibWorkshop.s();
        v.account = account;
        v.xp = st.tinkerXp[account];
        v.level = LibWorkshop.levelOf(v.xp);
        v.nextLevelXp = v.level >= 30 ? 0 : LibWorkshop.thresholds()[v.level];
        v.timeMul1000 = LibWorkshop.timeMul(v.level);
        v.eggProgress = st.eggProgress[account];
        v.openBuilds = st.openBuilds[account].length;
    }

    /// @notice Seconds a build of `typeId` would take for `account` now (0 for an unknown type).
    function workshopBuildTimeOf(uint256 account, uint256 typeId) external view returns (uint256) {
        LibWorkshop.TypeInfo memory t = LibWorkshop.s().types[typeId];
        if (!t.set) return 0;
        return LibWorkshop.buildSeconds(account, t.tier);
    }

    function workshopConfig() external view returns (WorkshopConfigView memory v) {
        LibWorkshop.Storage storage st = LibWorkshop.s();
        v.cutBps = LibWorkshop.cutOf();
        for (uint256 t; t < LibWorkshop.TIERS; ++t) {
            v.eggBps[t] = st.eggBps[t];
            v.buildTime[t] = st.buildTime[t];
            v.pelletCost[t] = LibWorkshop.pelletCost(t);
            v.pelletYield[t] = LibWorkshop.pelletYield(t);
            v.poolSize[t] = st.pool[t].length;
            v.eggBpsLimit[t] = LibWorkshop.eggBpsLimit(t, LibWorkshop.cutOf(), st.eggTable[t]);
            v.eggWorthMax[t] = LibWorkshop.eggWorthMax(t);
        }
        v.rushRate = LibWorkshop.rushRateOf();
        v.eggTable = st.eggTable;
        v.typeCount = st.typeCount;
        v.escrow = LibWorkshop.escrow();
        v.treasury = LibGuard.treasury();
        v.maxOpenBuilds = LibWorkshop.MAX_OPEN_BUILDS;
        v.maxRecycle = LibWorkshop.MAX_RECYCLE;
    }

    /// @notice All-time counts: copies recycled, builds queued and delivered, eggs cracked and hatched, SEND rushed.
    function workshopTotals()
        external
        view
        returns (uint256 recycled, uint256 builds, uint256 delivered, uint256 cracks, uint256 hatched, uint256 rushPaid)
    {
        LibWorkshop.Storage storage st = LibWorkshop.s();
        return (st.recycled, st.buildCount, st.delivered, st.crackCount, st.hatched, st.rushPaid);
    }

    /// @notice What the books hold of ledger id `id` in the escrow, and what the escrow holds (the difference is
    ///         stranded, the owner's to sweep to the treasury).
    function workshopBooked(uint256 id) external view returns (uint256 booked, uint256 held) {
        return (LibWorkshop.s().booked[id], LibLedger.balanceOf(LibWorkshop.escrow(), id));
    }

    /// @notice The ledger ids of the workshop's materials for wardrobe type `typeId` (its tier and slot from the
    ///         workshop's table): Toy Pellets, the Sendy Spark, the Spring Core, the Capsule Egg of its tier, the
    ///         Blueprint, and the wardrobe copy itself.
    function workshopIdsOf(uint256 typeId)
        external
        view
        returns (uint256 pellets, uint256 spark, uint256 core, uint256 egg, uint256 blueprint, uint256 copy)
    {
        LibWorkshop.TypeInfo memory t = LibWorkshop.s().types[typeId];
        pellets = LibWorkshop.pelletsId();
        spark = LibWorkshop.sparkId();
        core = LibSendlingIds.coreId(LibWorkshop.coreSlot(t.slot), t.tier);
        egg = LibSendlingIds.eggId(t.tier);
        blueprint = LibSendlingIds.blueprintId(typeId);
        copy = LibSendlingIds.wardrobeId(typeId);
    }
}
