// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibSeasons} from "../seasons/libraries/LibSeasons.sol";
import {LibRhAccounts} from "../sendrh/libraries/LibRhAccounts.sol";
import {LibSendlingIds} from "./libraries/LibSendlingIds.sol";
import "./libraries/LibWorkshop.sol";

/**
 * @title WorkshopFacet
 * @notice The Toy Workshop's bench (contracts/sendlings/WORKSHOP.md): recycle wardrobe copies into materials,
 *         build a copy from materials over time, claim it, and rush it with SEND.
 *
 *         - **Recycle** puts copies into the workshop's escrow as stock and mints the recycler Toy Pellets (the
 *           tier's build cost minus the owner's cut), a Blueprint of the type and a Spring Core (slot, tier) per
 *           copy, and Capsule Egg progress by the owner's table: every 10,000 basis points hatch one egg.
 *         - **Build** escrows the Pellets, the Core and the Blueprint (and a Sendy Spark for pets and the top two
 *           tiers) and queues the build for the tier's time less the Send ID's Tinkering discount.
 *         - **Claim** delivers a copy from stock, or minted by the wardrobe within the type's cap; when neither
 *           can be had, every material goes back. Build ids start at 1.
 *         - **Rush** pays SEND per second skipped, to the treasury.
 *
 *         Recycling, building and rushing move the calling wallet's own items or SEND, so they are signed by the
 *         wallet itself (`walletActor`). Claiming is relayable: the copy goes to the wallet that built it while
 *         it is still linked to the Send ID. The pause (key `sendlings.workshop`) stops recycling, building and
 *         rushing for everyone; claiming stays open, so a pause never traps a build's materials.
 */
contract WorkshopFacet is Guarded, IWorkshopEvents {
    bytes32 private constant MODULE = LibWorkshop.MODULE;

    /// @notice Recycles `amount` (1 to 25) copies of wardrobe type `typeId` from the calling wallet into the
    ///         workshop's stock. Mints the wallet the Toy Pellets, the Blueprints, the Spring Cores and any
    ///         Capsule Eggs the copies' progress completes, and adds Tinkering XP to the Send ID.
    function workshopRecycle(uint256 typeId, uint256 amount)
        external
        nonReentrant(MODULE)
        whenNotPaused(MODULE)
        returns (uint256 pellets, uint256 eggs)
    {
        uint256 account = LibRhAccounts.walletActor();
        LibRhAccounts.requireActive(account);
        if (amount == 0 || amount > LibWorkshop.MAX_RECYCLE) revert WorkshopBadAmount(amount, LibWorkshop.MAX_RECYCLE);
        LibWorkshop.TypeInfo memory t = LibWorkshop.typeOf(typeId);
        LibWorkshop.Storage storage st = LibWorkshop.s();
        LibWorkshop.hold(msg.sender, LibSendlingIds.wardrobeId(typeId), amount);
        st.stock[typeId] += amount;
        st.recycled += amount;

        pellets = LibWorkshop.pelletYield(t.tier) * amount;
        LibWorkshop.mintMaterial(msg.sender, LibWorkshop.pelletsId(), pellets, "Toy Pellets", "PELLET");
        LibWorkshop.mintMaterial(
            msg.sender, LibSendlingIds.blueprintId(typeId), amount, LibWorkshop.blueprintName(typeId), "BLUEPRINT"
        );
        _mintCores(t, amount);
        // every copy recycled earns the tier's egg progress, whoever recycles it and wherever it came from: the owner's
        // levers are bounded so the progress is always worth less than the Pellets the cut keeps
        // (LibWorkshop.eggBpsLimit), so recycle → build → recycle costs more than it pays
        eggs = _eggs(account, t.tier, amount);
        LibWorkshop.addTinkerXp(account, LibWorkshop.recycleXp(t.tier) * amount);
        emit WorkshopRecycled(account, msg.sender, typeId, amount, pellets, eggs);
        LibSendPower.earn(msg.sender, LibSendPower.WORKSHOP_RECYCLE, bytes32(0));
    }

    /// @notice Queues a build of wardrobe type `typeId`: the calling wallet's Toy Pellets (the tier's cost), the
    ///         type's Spring Core and Blueprint (and a Sendy Spark for a pet or a legendary or cosmic item) go
    ///         into the escrow, and the build is ready after the tier's time less the Send ID's Tinkering
    ///         discount. A Send ID has at most eight builds in the queue.
    function workshopBuild(uint256 typeId) external nonReentrant(MODULE) whenNotPaused(MODULE) returns (uint256 buildId) {
        uint256 account = LibRhAccounts.walletActor();
        LibRhAccounts.requireActive(account);
        LibWorkshop.TypeInfo memory t = LibWorkshop.typeOf(typeId);
        LibWorkshop.Storage storage st = LibWorkshop.s();
        if (st.openBuilds[account].length >= LibWorkshop.MAX_OPEN_BUILDS) {
            revert WorkshopTooManyBuilds(account, LibWorkshop.MAX_OPEN_BUILDS);
        }
        uint256 pellets = LibWorkshop.pelletCost(t.tier);
        bool spark = LibWorkshop.needsSpark(t);
        LibWorkshop.hold(msg.sender, LibWorkshop.pelletsId(), pellets);
        LibWorkshop.hold(msg.sender, LibSendlingIds.coreId(LibWorkshop.coreSlot(t.slot), t.tier), 1);
        LibWorkshop.hold(msg.sender, LibSendlingIds.blueprintId(typeId), 1);
        if (spark) LibWorkshop.hold(msg.sender, LibWorkshop.sparkId(), 1);

        uint64 readyAt = uint64(block.timestamp + LibWorkshop.buildSeconds(account, t.tier));
        buildId = ++st.buildCount;
        LibWorkshop.Build storage b = st.builds[buildId];
        b.account = uint64(account);
        b.wallet = msg.sender;
        b.typeId = uint32(typeId);
        b.tier = t.tier;
        b.state = LibWorkshop.BUILD_OPEN;
        b.spark = spark;
        b.pellets = uint128(pellets);
        b.startedAt = uint64(block.timestamp);
        b.readyAt = readyAt;
        st.openBuilds[account].push(buildId);
        emit WorkshopBuildQueued(buildId, account, typeId, msg.sender, readyAt, spark);
    }

    /// @notice Claims build `buildId` once it is ready (the builder's Send ID; relayable). The copy comes from the
    ///         workshop's stock when it holds one, else the wardrobe mints it within the type's cap. When neither
    ///         is possible every material goes back instead. Delivery adds Tinkering XP and a little XP for the
    ///         builder's active Sendling (when the sendling module takes it; a failure there never blocks this).
    ///         The copy or the refund goes to the wallet that built it, or the Send ID's first linked wallet once
    ///         that one is unlinked, or its vault when it has no wallet left (`workshopWithdraw` takes it out).
    ///         Open while the module is paused.
    function workshopClaim(uint256 buildId) external nonReentrant(MODULE) returns (bool delivered) {
        LibWorkshop.Storage storage st = LibWorkshop.s();
        LibWorkshop.Build storage b = st.builds[buildId];
        if (b.account == 0) revert WorkshopNoSuchBuild(buildId);
        if (b.state != LibWorkshop.BUILD_OPEN) revert WorkshopBuildNotOpen(buildId);
        uint256 account = LibRhAccounts.actor();
        if (account != b.account) revert WorkshopNotYourBuild(buildId, account);
        if (block.timestamp < b.readyAt) revert WorkshopNotReady(buildId, b.readyAt);
        address to = LibWorkshop.deliveryWallet(account, b.wallet);
        uint256 typeId = b.typeId;
        LibWorkshop.removeOpenBuild(account, buildId);

        if (st.stock[typeId] != 0) {
            st.stock[typeId] -= 1;
            LibWorkshop.release(to, LibSendlingIds.wardrobeId(typeId), 1);
            b.fromStock = true;
            delivered = true;
        } else {
            delivered = LibWorkshop.mintCopy(to, typeId);
        }

        if (delivered) {
            b.state = LibWorkshop.BUILD_DELIVERED;
            st.delivered += 1;
            _materials(b, address(0));
            LibWorkshop.addTinkerXp(account, LibWorkshop.buildXp(b.tier));
            emit WorkshopBuildDelivered(buildId, account, to, typeId, b.fromStock);
            LibWorkshop.grantSendlingXp(account, LibWorkshop.sendlingXp(b.tier));
            LibSendPower.earn(msg.sender, LibSendPower.WORKSHOP_BUILD, LibSendPower.ref1(buildId));
        } else {
            b.state = LibWorkshop.BUILD_REFUNDED;
            _materials(b, to);
            emit WorkshopBuildRefunded(buildId, account, to, typeId);
        }
    }

    /// @notice Skips up to `maxSend / rate` seconds of build `buildId` (at most what is left) for SEND at the
    ///         owner's rate per second, paid from the calling wallet's ledger SEND to the treasury. The builder's
    ///         Send ID only; `maxSend` caps what it pays, whatever the rate is when it lands.
    /// @return secs the seconds skipped
    /// @return cost the SEND paid
    function workshopRush(uint256 buildId, uint256 maxSend)
        external
        nonReentrant(MODULE)
        whenNotPaused(MODULE)
        returns (uint256 secs, uint256 cost)
    {
        LibWorkshop.Storage storage st = LibWorkshop.s();
        LibWorkshop.Build storage b = st.builds[buildId];
        if (b.account == 0) revert WorkshopNoSuchBuild(buildId);
        uint256 account = LibRhAccounts.walletActor();
        LibRhAccounts.requireActive(account);
        if (account != b.account) revert WorkshopNotYourBuild(buildId, account);
        if (b.state != LibWorkshop.BUILD_OPEN) revert WorkshopBuildNotOpen(buildId);
        if (block.timestamp >= b.readyAt) revert WorkshopNothingToRush(buildId);
        uint256 left = b.readyAt - block.timestamp;
        uint256 rate = LibWorkshop.rushRateOf();
        secs = maxSend / rate;
        if (secs == 0) revert WorkshopRushTooSmall(maxSend, rate);
        if (secs > left) secs = left;
        cost = secs * rate;
        b.readyAt -= uint64(secs);
        b.rushedSeconds += uint64(secs);
        b.rushPaid += cost;
        st.rushPaid += cost;
        LibLedger.move(msg.sender, LibGuard.treasury(), LibLedger.SEND, cost);
        emit WorkshopBuildRushed(buildId, account, secs, cost, b.readyAt);
    }

    /// @notice Moves `amount` of workshop item `id` (Toy Pellets, a Blueprint, a Spring Core, a Capsule Egg, a
    ///         Sendy Spark: what a delivery or refund leaves in the Send ID's vault when it had no wallet) from the
    ///         caller's Send ID's vault to `wallet`, one of its own linked wallets. Relayable; open while paused.
    function workshopWithdraw(uint256 id, uint256 amount, address wallet) external nonReentrant(MODULE) {
        uint256 account = LibRhAccounts.actor();
        if (!LibSendlingIds.isWorkshop(id)) revert WorkshopNotWorkshopItem(id);
        if (wallet == address(0) || LibRhAccounts.accountOf(wallet) != account) revert WorkshopNotYourWallet(wallet);
        if (amount == 0) revert WorkshopBadAmount(amount, type(uint256).max);
        LibLedger.move(LibSeasons.vaultOf(account), wallet, id, amount);
        emit WorkshopWithdrawn(account, id, wallet, amount);
    }

    // ------------------------------------------------------------------
    // internals
    // ------------------------------------------------------------------

    /// @dev One Spring Core per copy, named in the ledger at its first mint.
    function _mintCores(LibWorkshop.TypeInfo memory t, uint256 amount) private {
        uint8 slot = LibWorkshop.coreSlot(t.slot);
        uint256 id = LibSendlingIds.coreId(slot, t.tier);
        string memory name = string.concat("Spring Core (", LibWorkshop.slotName(slot), ", ", LibWorkshop.tierName(t.tier), ")");
        LibWorkshop.mintMaterial(msg.sender, id, amount, name, "CORE");
    }

    /// @dev Capsule Egg progress: the tier's basis points per copy; each 10,000 hatches one egg of the tier. None while
    ///      the lowest prize tier of the tier's egg row has nothing in stock, until a restock (fixverify R3): an egg
    ///      earned then could only roll down below its row (or pay Pellets) on a roll of that tier, and a lapse of it
    ///      would wait, since a lapse takes only its row's lowest tier and waits while that tier has no stock (U24).
    ///      (Before U24 a lapse could climb to a dearer tier of its row, so such an egg could be worth more than its row.)
    function _eggs(uint256 account, uint8 tier, uint256 amount) private returns (uint256 eggs) {
        LibWorkshop.Storage storage st = LibWorkshop.s();
        if (st.eggBps[tier] == 0) return 0;
        uint8 low = LibWorkshop.rowLow(st.eggTable[tier]);
        if (!_inStock(low)) {
            emit WorkshopEggsHeld(account, tier, low);
            return 0;
        }
        LibWorkshop.noteEggRatio(tier); // progress earned at this yield and cut bounds every later egg row (R41)
        uint256 progress = st.eggProgress[account][tier] + uint256(st.eggBps[tier]) * amount;
        eggs = progress / 10_000;
        st.eggProgress[account][tier] = progress % 10_000;
        string memory name = string.concat("Capsule Egg (", LibWorkshop.tierName(tier), ")");
        LibWorkshop.mintMaterial(msg.sender, LibSendlingIds.eggId(tier), eggs, name, "EGG");
    }

    /// @dev Whether prize tier `t` has a type in stock: types marked sold out are skipped, and one the wardrobe now says
    ///      is sold out is marked. A wardrobe that can't answer counts as none (no progress this time).
    function _inStock(uint8 t) private returns (bool) {
        LibWorkshop.Storage storage st = LibWorkshop.s();
        uint32[] storage pool = st.pool[t];
        for (uint256 i; i < pool.length; ++i) {
            LibWorkshop.TypeInfo storage ti = st.types[pool[i]];
            if (ti.soldOut) continue;
            (bool ok, uint256 left) = LibWorkshop.mintable(pool[i]);
            if (!ok) return false;
            if (left != 0) return true;
            ti.soldOut = true;
            emit WorkshopPoolSoldOut(t, pool[i]);
        }
        return false;
    }

    /// @dev A finished build's materials: burned (`to` 0, delivered) or sent back to `to` (refunded).
    function _materials(LibWorkshop.Build storage b, address to) private {
        uint8 slot = LibWorkshop.coreSlot(LibWorkshop.s().types[b.typeId].slot);
        uint256[4] memory ids = [
            LibWorkshop.pelletsId(),
            LibSendlingIds.coreId(slot, b.tier),
            LibSendlingIds.blueprintId(b.typeId),
            LibWorkshop.sparkId()
        ];
        uint256[4] memory amounts = [uint256(b.pellets), 1, 1, b.spark ? 1 : 0];
        for (uint256 i; i < 4; ++i) {
            if (to == address(0)) LibWorkshop.consume(ids[i], amounts[i]);
            else LibWorkshop.release(to, ids[i], amounts[i]);
        }
    }
}
