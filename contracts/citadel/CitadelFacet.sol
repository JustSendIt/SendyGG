// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibRhAccounts} from "../sendrh/libraries/LibRhAccounts.sol";
import "./libraries/LibCitadel.sol";

/**
 * @title CitadelFacet
 * @notice The Sendlands' moves (contracts/citadel/CITADEL.md).
 *         - `citadelBank`, `citadelRecordXp` and `citadelQuest` are the operator's (the game server's Proof of Play
 *           bridge): items, XP and quests a player earned in the land, each batch once, within the chain's caps.
 *         - `citadelDeposit` and `citadelBarter` are the Send ID's own (`activeActor`) and relayable: relayed they
 *           spend from and pay to its citadel vault, signed by a wallet they spend from the vault first, then that
 *           wallet, and pay to it. `citadelWithdraw` moves vault items to one of the Send ID's own wallets
 *           (relayable). None of them moves SEND.
 *
 *         Pause (key `universe.citadel`) stops banking, depositing, bartering, XP and quests; withdrawing to one's
 *         own wallet stays open.
 */
contract CitadelFacet is Guarded, ICitadelEvents {
    bytes32 private constant MODULE = LibCitadel.MODULE;

    /// @notice The operator banks a player's pack: `amounts[i]` of type `ids[i]` for Send ID `account`, to its first
    ///         linked wallet (else its citadel vault; a bound type always to the vault). Per type it spends the Send
    ///         ID's re-bank allowance first, then the type's daily cap per Send ID per UTC day; anything past both is
    ///         refused, never trimmed, and the whole bank reverts. `batch` (the server's own id) is taken once.
    function citadelBank(uint256 account, uint16[] calldata ids, uint256[] calldata amounts, bytes32 batch) external nonReentrant(MODULE) whenNotPaused(MODULE) {
        LibRhAccounts.requireOperator();
        uint256 n = ids.length;
        if (n == 0 || n > LibCitadel.MAX_LINES || n != amounts.length || batch == bytes32(0)) revert CitadelBadLines();
        if (!LibRhAccounts.exists(account)) revert CitadelNoAccount(account);
        LibCitadel.useBatch(batch);
        address to = LibCitadel.deliveryOf(account);
        uint256 day = LibCitadel.utcDay();
        for (uint256 i; i < n; ++i) LibCitadel.bank(account, day, ids[i], amounts[i], to);
        emit CitadelBanked(account, to, batch, ids, amounts);
        LibSendPower.earn(to, LibSendPower.CITADEL_BANK, batch); // a vault has no Send ID of its own: it earns nothing
    }

    /// @notice Takes items from the calling Send ID's Vault into its pack: burns them (relayed: from its vault;
    ///         signed: from its vault first, then the signing wallet) and adds them to its re-bank allowance, so
    ///         banking them again later is not held to the daily caps. The server credits the pack from
    ///         `CitadelDeposited`. Bound items may be deposited.
    function citadelDeposit(uint16[] calldata ids, uint256[] calldata amounts) external nonReentrant(MODULE) whenNotPaused(MODULE) {
        uint256 account = LibRhAccounts.activeActor();
        uint256 n = ids.length;
        if (n == 0 || n > LibCitadel.MAX_LINES || n != amounts.length) revert CitadelBadLines();
        address holder = LibCitadel.source(account);
        address vault = LibCitadel.vaultOf(account);
        LibCitadel.Storage storage st = LibCitadel.s();
        for (uint256 i; i < n; ++i) {
            LibCitadel.typeOf(ids[i]);
            LibCitadel.checkAmount(amounts[i]);
            LibCitadel.take(vault, holder, ids[i], amounts[i]);
            st.allowance[account][ids[i]] += amounts[i];
        }
        emit CitadelDeposited(account, ids, amounts, holder);
    }

    /// @notice Moves `amount` of type `id` from the calling Send ID's citadel vault to one of its own linked wallets.
    ///         A bound type never leaves the vault. Relayable (nothing leaves the Send ID), and open while paused.
    function citadelWithdraw(uint16 id, uint256 amount, address wallet) external nonReentrant(MODULE) {
        uint256 account = LibRhAccounts.actor();
        if (LibRhAccounts.accountOf(wallet) != account) revert CitadelNotYourWallet(wallet, account);
        if (LibCitadel.typeOf(id).bound) revert CitadelBound(id);
        LibLedger.move(LibCitadel.vaultOf(account), wallet, LibCitadel.itemId(id), amount);
        emit CitadelWithdrawn(account, wallet, id, amount);
    }

    /// @notice Barters at NPC shop `shop`: burns everything given (as a deposit does) and mints `wantAmount` of
    ///         `wantId` to the same holder, when the Sparks given (Σ value × amount) reach the Sparks taken. There is
    ///         no change. The shop must be open and stock `wantId`; nothing bound is given or taken; the Send ID's
    ///         level in the wanted type's skill, or in Trading, must reach the type's level (on-chain XP).
    function citadelBarter(uint16 shop, uint16[] calldata giveIds, uint256[] calldata giveAmounts, uint16 wantId, uint256 wantAmount)
        external
        nonReentrant(MODULE)
        whenNotPaused(MODULE)
    {
        uint256 account = LibRhAccounts.activeActor();
        uint256 taken = LibCitadel.wanted(account, shop, wantId, wantAmount);
        address holder = LibCitadel.source(account);
        uint256 given = LibCitadel.give(LibCitadel.vaultOf(account), holder, giveIds, giveAmounts, wantId);
        if (given < taken) revert CitadelTooLittle(given, taken);
        LibLedger.mint(holder, LibCitadel.itemId(wantId), wantAmount);
        emit CitadelBartered(account, shop, holder, giveIds, giveAmounts, wantId, wantAmount, given, taken);
        LibSendPower.earn(msg.sender, LibSendPower.CITADEL_BARTER, bytes32(0));
    }

    /// @notice The operator records XP a player earned in the land: `xp[i]` to skill `skills[i]` (0 to 12) for Send
    ///         ID `account`, each within the daily XP cap per skill per UTC day (past it is refused, never trimmed).
    ///         `batch` is taken once (banks and XP records share the ids). Each level crossed earns once, at most
    ///         `MAX_LEVEL_EARNS` a record.
    function citadelRecordXp(uint256 account, uint8[] calldata skills, uint256[] calldata xp, bytes32 batch) external nonReentrant(MODULE) whenNotPaused(MODULE) {
        LibRhAccounts.requireOperator();
        uint256 n = skills.length;
        if (n == 0 || n > LibCitadel.MAX_LINES || n != xp.length || batch == bytes32(0)) revert CitadelBadLines();
        if (!LibRhAccounts.exists(account)) revert CitadelNoAccount(account);
        LibCitadel.useBatch(batch);
        address to = LibCitadel.deliveryOf(account);
        uint256 day = LibCitadel.utcDay();
        uint256 earns;
        for (uint256 i; i < n; ++i) earns = _record(account, to, day, skills[i], xp[i], earns);
        emit CitadelXpRecorded(account, batch, skills, xp);
    }

    /// @dev One line of an XP record; returns the level earns paid so far this record.
    function _record(uint256 account, address to, uint256 day, uint256 skill, uint256 amount, uint256 earns) private returns (uint256) {
        (uint256 from, uint256 level) = LibCitadel.addXp(account, day, skill, amount);
        if (level == from) return earns;
        emit CitadelLeveled(account, skill, from, level);
        for (uint256 l = from + 1; l <= level && earns < LibCitadel.MAX_LEVEL_EARNS; ++l) {
            ++earns;
            LibSendPower.earn(to, LibSendPower.CITADEL_LEVEL, LibSendPower.ref2(skill, l)); // each level once
        }
        return earns;
    }

    /// @notice The operator records quest `questId` done by Send ID `account`: its bit, its points and Send Power. A
    ///         quest is recorded once, except a daily quest, once each UTC day.
    function citadelQuest(uint256 account, uint16 questId) external nonReentrant(MODULE) whenNotPaused(MODULE) {
        LibRhAccounts.requireOperator();
        if (!LibRhAccounts.exists(account)) revert CitadelNoAccount(account);
        LibCitadel.Quest storage q = LibCitadel.questOf(questId);
        LibCitadel.Storage storage st = LibCitadel.s();
        uint256 day = LibCitadel.utcDay();
        uint256 word = questId >> 8;
        uint256 bit = 1 << (questId & 0xff);
        if (q.daily) {
            if (st.questDay[account][questId] == day + 1) revert CitadelQuestRepeat(account, questId);
            st.questDay[account][questId] = day + 1;
        } else if (st.questBits[account][word] & bit != 0) {
            revert CitadelQuestRepeat(account, questId);
        }
        st.questBits[account][word] |= bit;
        st.heroes[account].questPoints += q.points;
        emit CitadelQuestDone(account, questId, q.points, day);
        LibSendPower.earn(LibCitadel.deliveryOf(account), LibSendPower.CITADEL_QUEST, q.daily ? LibSendPower.ref2(questId, day) : LibSendPower.ref1(questId));
    }
}
