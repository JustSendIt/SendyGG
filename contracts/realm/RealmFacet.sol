// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibRhAccounts} from "../sendrh/libraries/LibRhAccounts.sol";
import "./libraries/LibRealm.sol";

/**
 * @title RealmFacet
 * @notice The Kingdom Realm's moves (contracts/realm/REALM.md).
 *         - `realmJoin`, `realmEquip` and the plot leases are the Send ID's own (`activeActor`) and relayable: the
 *           3D realm sends them through the game server with no pop-up. None of them moves SEND or a ledger item.
 *         - `realmBuy` and `realmCraft` move SEND (and burn materials), so the wallet signs them (`walletActor`),
 *           never relayed. Every SEND they take goes to the treasury.
 *         - `realmGrant` is the operator's: the materials a player earned in the realm, at most each material's
 *           daily cap per Send ID, each batch once, to the Send ID's first wallet (else its realm vault);
 *           `realmWithdraw` moves vault materials to one of the Send ID's own wallets (relayable).
 *
 *         Pause (key `kingdoms.realm`) stops joining, dressing, buying, crafting, granting and new leases; leaving
 *         a plot stays open.
 */
contract RealmFacet is Guarded, IRealmEvents {
    bytes32 private constant MODULE = LibRealm.MODULE;

    /// @notice Makes (or restyles) the calling Send ID's Realm hero: class 0 knight, 1 mage, 2 ranger, 3 rogue;
    ///         skin 0..4, hair style 0 short, 1 long, 2 bald, hair colour 0..5; a name of 1 to 16 bytes.
    function realmJoin(uint8 cls, uint8 skin, uint8 hairStyle, uint8 hairColor, string calldata name) external whenNotPaused(MODULE) {
        uint256 account = LibRhAccounts.activeActor();
        if (cls >= LibRealm.CLASSES) revert RealmBadClass(cls);
        if (skin > 4 || hairStyle > 2 || hairColor > 5) revert RealmBadLook(skin, hairStyle, hairColor);
        uint256 len = bytes(name).length;
        if (len == 0 || len > LibRealm.MAX_HERO_NAME) revert RealmBadName();
        LibRealm.Storage storage st = LibRealm.s();
        LibRealm.Hero storage h = st.heroes[account];
        bool first = !h.joined;
        if (first) {
            h.joined = true;
            h.joinedAt = uint64(block.timestamp);
            ++st.heroCount;
        }
        h.cls = cls;
        h.skin = skin;
        h.hairStyle = hairStyle;
        h.hairColor = hairColor;
        h.name = name;
        emit RealmJoined(account, cls, skin, hairStyle, hairColor, name, first);
        if (first) LibSendPower.earn(msg.sender, LibSendPower.REALM_JOIN, bytes32(0));
    }

    /// @notice Dresses the calling Send ID's hero: one item id (or 0) per slot, in the order head, eyes, body, right
    ///         hand, left hand, feet, pet. A hand item fits either hand. Commons are free; any other piece must be
    ///         held by the Send ID's wallets, as many copies as it is worn (a pair of daggers takes two). Nothing
    ///         moves: a piece sold later simply stops counting (`realmLoadoutOf`).
    function realmEquip(uint16[7] calldata items) external whenNotPaused(MODULE) {
        uint256 account = LibRhAccounts.activeActor();
        LibRealm.Storage storage st = LibRealm.s();
        if (!st.heroes[account].joined) revert RealmNoHero(account);
        for (uint256 i; i < LibRealm.SLOTS; ++i) {
            uint16 id = items[i];
            if (id == 0) continue;
            LibRealm.Item storage it = LibRealm.item(id);
            if (!LibRealm.fits(it.slot, i)) revert RealmItemDoesNotFit(id, i);
            uint256 want;
            for (uint256 j; j < LibRealm.SLOTS; ++j) if (items[j] == id) ++want;
            uint256 have = LibRealm.held(account, id);
            if (have < want) revert RealmNotHeld(id, want, have);
        }
        st.worn[account] = items;
        emit RealmEquipped(account, items);
        LibSendPower.earn(msg.sender, LibSendPower.REALM_EQUIP, bytes32(0));
    }

    /// @notice Buys `amount` copies (1 to 100) of for-sale gear `itemId` at its price, at most `maxPrice` SEND wei
    ///         each, from the calling wallet's ledger SEND to the treasury. The copies are minted to the wallet,
    ///         within the item's supply.
    /// @return paid the SEND wei paid
    function realmBuy(uint256 itemId, uint256 amount, uint256 maxPrice) external nonReentrant(MODULE) whenNotPaused(MODULE) returns (uint256 paid) {
        uint256 account = LibRhAccounts.walletActor();
        LibRhAccounts.requireActive(account);
        if (amount == 0 || amount > LibRealm.MAX_BUY) revert RealmBadAmount(amount, LibRealm.MAX_BUY);
        LibRealm.Item storage it = LibRealm.item(itemId);
        if (!it.forSale) revert RealmNotForSale(itemId);
        if (it.price > maxPrice) revert RealmPriceAbove(itemId, it.price, maxPrice);
        paid = uint256(it.price) * amount;
        if (paid != 0) LibLedger.move(msg.sender, LibGuard.treasury(), LibLedger.SEND, paid);
        LibRealm.mintGear(msg.sender, itemId, amount);
        LibRealm.s().sendPaid += paid;
        emit RealmBought(account, msg.sender, itemId, amount, paid);
        LibSendPower.earn(msg.sender, LibSendPower.REALM_BUY, bytes32(0));
    }

    /// @notice Crafts one copy of recipe `recipeId`'s gear: burns its materials from the calling wallet and pays its
    ///         fee (at most `maxFee` SEND wei) to the treasury. Materials come from the Send ID's realm vault first. The copy is minted to the wallet, within the supply.
    function realmCraft(uint256 recipeId, uint256 maxFee) external nonReentrant(MODULE) whenNotPaused(MODULE) returns (uint256 itemId) {
        uint256 account = LibRhAccounts.walletActor();
        LibRhAccounts.requireActive(account);
        LibRealm.Recipe storage r = LibRealm.recipe(recipeId);
        if (!r.active) revert RealmRecipeOff(recipeId);
        if (r.fee > maxFee) revert RealmFeeAbove(recipeId, r.fee, maxFee);
        address vault = LibRealm.vaultOf(account);
        for (uint256 i; i < r.materials.length; ++i) {
            // the Send ID's realm vault first, then the calling wallet
            uint256 id = LibRealm.materialId(r.materials[i]);
            uint256 fromVault = LibLedger.balanceOf(vault, id);
            if (fromVault > r.amounts[i]) fromVault = r.amounts[i];
            if (fromVault != 0) LibLedger.burn(vault, id, fromVault);
            if (r.amounts[i] > fromVault) LibLedger.burn(msg.sender, id, r.amounts[i] - fromVault);
        }
        if (r.fee != 0) LibLedger.move(msg.sender, LibGuard.treasury(), LibLedger.SEND, r.fee);
        itemId = r.outItem;
        LibRealm.mintGear(msg.sender, itemId, 1);
        LibRealm.Storage storage st = LibRealm.s();
        st.sendPaid += r.fee;
        ++st.crafted;
        emit RealmCrafted(account, msg.sender, recipeId, itemId, r.fee);
        LibSendPower.earn(msg.sender, LibSendPower.REALM_CRAFT, bytes32(0));
    }

    /// @notice The operator (the game server) brings materials a player earned in the realm on-chain: `amounts[i]` of
    ///         `materials[i]` for Send ID `account`, to its first linked wallet (else its realm vault). Each material is
    ///         capped at its daily cap per Send ID per UTC day (an amount over what is left today is refused, never
    ///         trimmed), and `batch` (the server's own id for these drops) is taken once.
    function realmGrant(uint256 account, uint256[] calldata materials, uint256[] calldata amounts, bytes32 batch) external nonReentrant(MODULE) whenNotPaused(MODULE) {
        LibRhAccounts.requireOperator();
        uint256 n = materials.length;
        if (n == 0 || n > LibRealm.MAX_GRANT_LINES || n != amounts.length || batch == bytes32(0)) revert RealmBadGrant();
        if (!LibRhAccounts.exists(account)) revert RealmNoAccount(account);
        LibRealm.Storage storage st = LibRealm.s();
        if (st.batchUsed[batch]) revert RealmBatchUsed(batch);
        st.batchUsed[batch] = true;
        address to = LibRealm.deliveryOf(account);
        uint256 day = LibRealm.utcDay();
        for (uint256 i; i < n; ++i) LibRealm.grant(account, to, day, materials[i], amounts[i]);
        emit RealmGranted(account, to, batch, materials, amounts);
        LibSendPower.earn(to, LibSendPower.REALM_LOOT, batch); // a vault has no Send ID of its own: it earns nothing
    }

    /// @notice Moves `amount` of material `materialId` from the calling Send ID's realm vault to one of its own linked
    ///         wallets. Relayable (nothing leaves the Send ID), and open while the module is paused.
    function realmWithdraw(uint256 materialId, uint256 amount, address wallet) external nonReentrant(MODULE) {
        uint256 account = LibRhAccounts.actor();
        if (LibRhAccounts.accountOf(wallet) != account) revert RealmNotYourWallet(wallet, account);
        LibRealm.material(materialId);
        LibLedger.move(LibRealm.vaultOf(account), wallet, LibRealm.materialId(materialId), amount);
        emit RealmWithdrawn(account, wallet, materialId, amount);
    }

    /// @notice Leases farm plot `plot` (1 to the plot count) to the calling Send ID's hero for the lease length.
    ///         A plot is free when nobody holds it or its lease has ended; a Send ID leases one plot at a time.
    function realmClaimPlot(uint256 plot) external whenNotPaused(MODULE) {
        uint256 account = LibRhAccounts.activeActor();
        LibRealm.Storage storage st = LibRealm.s();
        if (!st.heroes[account].joined) revert RealmNoHero(account);
        if (plot == 0 || plot > st.plots) revert RealmBadPlot(plot);
        uint256 mine = st.plotOf[account];
        if (mine != 0 && st.plotHolder[mine] == account && st.plotUntil[mine] > block.timestamp) revert RealmHasPlot(account, mine);
        uint256 holder = st.plotHolder[plot];
        if (holder != 0 && holder != account && st.plotUntil[plot] > block.timestamp) revert RealmPlotTaken(plot, holder, st.plotUntil[plot]);
        if (holder != 0 && holder != account) delete st.plotOf[holder]; // the old lease ended
        if (mine != 0 && mine != plot && st.plotHolder[mine] == account) delete st.plotHolder[mine];
        uint64 until = uint64(block.timestamp + st.leaseSecs);
        st.plotHolder[plot] = account;
        st.plotUntil[plot] = until;
        st.plotOf[account] = plot;
        emit RealmPlotLeased(account, plot, until, false);
        LibSendPower.earn(msg.sender, LibSendPower.REALM_PLOT, LibSendPower.ref1(plot));
    }

    /// @notice Renews the calling Send ID's lease for another lease length from now, in its last two days.
    function realmRenewPlot() external whenNotPaused(MODULE) {
        uint256 account = LibRhAccounts.activeActor();
        LibRealm.Storage storage st = LibRealm.s();
        uint256 plot = st.plotOf[account];
        if (plot == 0 || st.plotHolder[plot] != account || st.plotUntil[plot] <= block.timestamp) revert RealmNoPlot(account);
        uint256 opensAt = st.plotUntil[plot] > LibRealm.RENEW_WINDOW ? st.plotUntil[plot] - LibRealm.RENEW_WINDOW : 0;
        if (block.timestamp < opensAt) revert RealmRenewTooEarly(opensAt);
        uint64 until = uint64(block.timestamp + st.leaseSecs);
        st.plotUntil[plot] = until;
        emit RealmPlotLeased(account, plot, until, true);
    }

    /// @notice Gives up the calling Send ID's plot (its farm goes with it). Open while the module is paused.
    function realmLeavePlot() external {
        uint256 account = LibRhAccounts.actor();
        LibRealm.Storage storage st = LibRealm.s();
        uint256 plot = st.plotOf[account];
        if (plot == 0 || st.plotHolder[plot] != account) revert RealmNoPlot(account);
        delete st.plotHolder[plot];
        delete st.plotUntil[plot];
        delete st.plotOf[account];
        emit RealmPlotLeft(account, plot);
    }
}
