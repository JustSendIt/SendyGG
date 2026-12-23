// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibRhAccounts} from "../sendrh/libraries/LibRhAccounts.sol";
import "./libraries/LibSendling.sol";
import {LibSendlingStats, SendlingStat, ISendlingStatsEvents} from "./libraries/LibSendlingStats.sol";

/**
 * @title SendlingFacet
 * @notice Toy Boxes: buy them for SEND, claim the free starter, open one, settle its seed, adopt one of the ten
 *         Sendlings inside, and move a box or Sendling out of a Send ID's vault (contracts/sendlings/SENDLING.md).
 *         Buying moves SEND, so it is the wallet's own call (`walletActor`); the rest move no SEND and resolve
 *         the Send ID with `actor()`, so the game server may relay them for an email account (rhRelay).
 * @dev    Opening commits to the next block; from the block after it anyone settles, which fixes the box's seed
 *         from that block's hash (`blockhash(commit + 1)`, through LibRandom.fromSeed). Past 256 blocks the hash
 *         is gone: settling re-arms the commit at the current block instead of failing or rolling from nothing.
 *         The ten choices are a pure function of the seed, the batch's rule and its tint packs, which are fixed
 *         once the batch has made a box.
 */
contract SendlingFacet is Guarded {
    bytes32 private constant MODULE = LibSendling.MODULE;

    /// @notice Buys `n` (1–10) Toy Boxes of `batch` at its price, at most `maxPrice` each, from the calling
    ///         wallet's ledger SEND; the SEND goes to the treasury. The boxes land in the calling wallet. Never
    ///         relayed (it moves SEND).
    /// @return firstId the first box's ledger id (the rest follow serial by serial)
    function sendlingBuyBox(uint256 batch, uint256 n, uint256 maxPrice) external nonReentrant(MODULE) whenNotPaused(MODULE) returns (uint256 firstId) {
        uint256 account = LibRhAccounts.walletActor();
        LibRhAccounts.requireActive(account);
        SendlingBatch storage b = LibSendling.batch(batch);
        if (!b.open || b.price == 0) revert SendlingNotOnSale(batch);
        if (n == 0 || n > LibSendling.MAX_BUY) revert SendlingBadCount(n, LibSendling.MAX_BUY);
        uint256 left = b.maxSize - b.sold;
        if (n > left) revert SendlingSoldOut(batch, left);
        uint256 price = b.price;
        if (price > maxPrice) revert SendlingPriceAbove(price, maxPrice);
        b.sold += uint32(n);
        uint256 cost = price * n;
        LibLedger.move(msg.sender, LibGuard.treasury(), LibLedger.SEND, cost);
        emit ISendlingEvents.SendlingBoxesBought(account, batch, n, price, cost);
        for (uint256 i; i < n; ++i) {
            uint256 id = LibSendling.mintBox(batch, msg.sender, 1);
            if (i == 0) firstId = id;
        }
        LibSendPower.earn(msg.sender, LibSendPower.SENDLING_BUY, bytes32(0));
    }

    /// @notice The free starter Toy Box: one per Send ID, ever, from the starter batch (its cap never refuses a
    ///         claim). It lands in the calling wallet, or (relayed) the account's first linked wallet, or its vault
    ///         when it has none. Relayable.
    function sendlingClaimStarter() external nonReentrant(MODULE) whenNotPaused(MODULE) returns (uint256 id) {
        uint256 account = LibRhAccounts.activeActor();
        LibSendling.Storage storage st = LibSendling.s();
        if (st.starterClaimed[account]) revert SendlingStarterAlreadyClaimed(account);
        uint256 batch = st.starterBatch;
        if (batch == 0) revert SendlingNotInitialized();
        st.starterClaimed[account] = true;
        st.batches[batch].claimed += 1;
        id = LibSendling.mintBox(batch, LibSendling.deliveryOf(account, true), 2);
        emit ISendlingEvents.SendlingStarterClaimed(account, id);
        LibSendPower.earn(msg.sender, LibSendPower.SENDLING_CLAIM, bytes32(0));
    }

    /// @notice Opens sealed Toy Box `id`: commits to this block. From the block after next, anyone settles it.
    ///         By its holder's Send ID (not while it is in another module's escrow). Relayable.
    function sendlingOpen(uint256 id) external nonReentrant(MODULE) whenNotPaused(MODULE) {
        uint256 account = LibRhAccounts.activeActor();
        SendlingRecord storage r = LibSendling.recordIn(id, SL_SEALED);
        LibSendling.requireHolder(account, id, r);
        r.status = SL_OPENING;
        r.commitBlock = uint64(block.number);
        emit ISendlingEvents.SendlingOpened(id, account, uint64(block.number));
        LibSendPower.earn(msg.sender, LibSendPower.SENDLING_OPEN, LibSendPower.ref1(id));
    }

    /// @notice Fixes opened box `id`'s seed from the hash of the block after its commit. Anyone may (the game
    ///         server usually does), from the block after that one. Past 256 blocks the hash is gone, so the
    ///         commit re-arms at this block and this returns false; it never fails or rolls from nothing. A box whose
    ///         opening re-armed settles to ONE forced choice (the lowest-Shine of the ten its new seed shows), so
    ///         letting a roll you dislike lapse buys nothing. Open while the module is paused: it only fixes what the
    ///         box already committed to.
    /// @return settled true when the seed is fixed, false when the commit was re-armed
    function sendlingSettle(uint256 id) external nonReentrant(MODULE) returns (bool settled) {
        SendlingRecord storage r = LibSendling.recordIn(id, SL_OPENING);
        uint256 target = uint256(r.commitBlock) + 1;
        if (block.number <= target) revert SendlingNotYet(id, target + 1);
        bytes32 hash = blockhash(target);
        if (hash == 0) {
            r.commitBlock = uint64(block.number);
            r.rearms += 1;
            emit ISendlingEvents.SendlingRearmed(id, uint64(block.number), r.rearms);
            return false;
        }
        bytes32 seed = LibSendling.seedOf(id, hash);
        r.seed = seed;
        r.status = SL_OPENED;
        emit ISendlingEvents.SendlingSettled(id, seed);
        return true;
    }

    /// @notice Adopts choice `choice` (0–9) of opened box `id` (`sendlingChoices` shows all ten): its traits and
    ///         tint pack are stored, it starts at level 1 with 0 XP (born at zero: only what it earns counts), the
    ///         1–10 its choice rolled is its rarity (`sendlingStatsChoicesOf`: its base level, which sets its base
    ///         Shine), its pat points at 0, and it can be patted at once. Its stake is fixed: the batch's stake unit
    ///         times the band of the choice's base Shine (its roll's: 10, 25, 100 or 1,000), paid in now as its Fuel. With
    ///         no stake (the starter batch) adoption moves no SEND and may be relayed; with one it moves SEND, so the
    ///         holder's wallet signs it. By its holder's Send ID; it becomes the account's active Sendling when the
    ///         account has none.
    function sendlingAdopt(uint256 id, uint256 choice) external nonReentrant(MODULE) whenNotPaused(MODULE) {
        uint256 account = LibRhAccounts.activeActor();
        SendlingRecord storage r = LibSendling.recordIn(id, SL_OPENED);
        LibSendling.requireHolder(account, id, r);
        if (choice >= SL_CHOICES) revert SendlingBadChoice(choice);
        SendlingBatch storage b = LibSendling.s().batches[r.batch];
        if (r.rearms != 0) {
            uint256 forced = LibSendling.forcedChoice(r.seed, b);
            if (choice != forced) revert SendlingForcedChoice(id, forced);
        }
        (uint8[6] memory base, uint8 tint) = LibSendling.roll(r.seed, choice, b.rule, b.tints);
        uint256 stake = b.stakeUnit * LibSendling.stakeBand(LibSendling.choiceShine(r.seed, choice));
        r.base = base;
        r.tint = tint;
        r.choice = uint8(choice);
        r.status = SL_ADOPTED;
        r.friendship = uint32(LibSendling.FRIENDSHIP_START);
        r.friendAt = uint64(block.timestamp);
        r.lastPat = uint64(block.timestamp > 1 days ? block.timestamp - 1 days : 0); // "yesterday": today's first pat earns its point
        r.adoptedAt = uint64(block.timestamp);
        _start(id, r, choice);
        r.minFuel = uint128(stake);
        if (stake != 0) {
            // the stake moves SEND: the holder's own wallet pays it (a relayed adoption is refused here)
            if (LibRhAccounts.walletActor() != account) revert SendlingNotHolder(id, account);
            LibLedger.move(msg.sender, LibSendling.escrow(), LibLedger.SEND, stake);
            r.fuel = uint128(stake); // the player's own SEND: Fuel, not earnings
            LibSendling.s().fuelTotal += stake;
            emit ISendlingEvents.SendlingFuelled(id, msg.sender, stake, stake);
        }
        emit ISendlingEvents.SendlingAdopted(id, account, uint8(choice), tint, base, stake);
        if (LibSendling.activeOf(account) == 0) LibSendling.startRide(account, id);
        LibSendPower.earn(msg.sender, LibSendPower.SENDLING_ADOPT, LibSendPower.ref1(id));
    }

    /// @dev The 1–10 choice `choice` rolled: its rarity, the base level the stats keep (its base Shine's). It gives no
    ///      XP: a Sendling starts at level 1 with 0 XP (born at zero, the owner 2026-12-14: "only what they earn").
    function _start(uint256 id, SendlingRecord storage r, uint256 choice) private {
        uint256 level = LibSendlingStats.startLevelOf(r.seed, choice);
        LibSendlingStats.s().stats[id] = SendlingStat({baseLevel: uint8(level), startXp: 0});
        emit ISendlingStatsEvents.SendlingStartLevel(id, uint8(level), 0, LibSendlingStats.baseShineOf(level));
    }

    /// @notice Moves box or Sendling `id` from the caller's Send ID's vault (where a claim lands for an account
    ///         with no wallet) to `wallet`, one of the account's own linked wallets. Its Fuel stays booked to it.
    ///         Open while paused or read-only, as a withdrawal: it only moves the account's own item to the
    ///         account's own wallet. Relayable.
    function sendlingWithdraw(uint256 id, address wallet) external nonReentrant(MODULE) {
        uint256 account = LibRhAccounts.actor();
        LibSendling.record(id);
        if (wallet == address(0) || LibRhAccounts.accountOf(wallet) != account) revert SendlingNotYourWallet(wallet);
        address vault = LibSendling.vaultOf(account);
        if (LibLedger.ownerOf(id) != vault) revert SendlingNotInVault(id, account);
        LibLedger.move(vault, wallet, id, 1);
        emit ISendlingEvents.SendlingWithdrawn(id, account, wallet);
    }
}
