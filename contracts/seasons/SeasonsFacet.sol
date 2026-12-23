// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibRhAccounts} from "../sendrh/libraries/LibRhAccounts.sol";
import "./libraries/LibSeasons.sol";
import {LibSeasonWardrobe, SEASON_PIECE_MIN_IDX} from "./libraries/LibSeasonWardrobe.sol";

/**
 * @title SeasonsFacet
 * @notice The player's moves in Season Hall: claim a week's item, claim a
 *         challenge, equip, move an item out of the account's vault, and after
 *         the season the crown and a share of the pot. Every move is made as
 *         the player's Send ID (`LibRhAccounts.actor()`), so the game server
 *         can relay the claims, the Send ID challenges, equipping and the
 *         vault's withdrawals (none moves SEND or ETH). The pot's share is
 *         SEND, so it is the wallet's own call, never relayed; so is a
 *         challenge read from the wallet.
 *
 *         A claimed item is one ERC-6909 ledger token (kind KIND_SEASON): it
 *         lands in the claiming wallet, in the account's first linked wallet
 *         when the claim is relayed, or in the account's vault when it has no
 *         wallet. From there it moves with the ledger's own transfer and sells
 *         at the Bazaar; whoever holds one may wear it.
 * @dev    `seasonCredit` is the diamond-only hook `LibRhPoints.award`
 *         self-calls with every Send Power award (contracts/seasons/SEASONS.md).
 */
contract SeasonsFacet is Guarded {
    bytes32 private constant MODULE = LibSeasons.MODULE;

    /// @notice Claims item `itemId` (`season << 16 | week << 8 | idx`) for the caller's Send ID: its week has
    ///         opened, the season's XP reaches the item's `xpNeeded`, and the season ended at most 14 days
    ///         ago. Each item once per account. Mints one ledger token of it to the calling wallet, or (relayed)
    ///         to the account's first linked wallet, or to its vault when it has none; an idx 4–9 item mints one copy
    ///         of the wardrobe type its week names there instead (LibSeasonWardrobe: none named, no such item).
    ///         Relayable.
    function seasonClaimItem(uint256 itemId) external nonReentrant(MODULE) whenNotPaused(MODULE) {
        uint256 account = LibRhAccounts.activeActor();
        (uint256 season, uint256 week, uint256 idx) = LibSeasons.split(itemId);
        if (idx >= SEASON_CROWN_MIN_IDX) revert SeasonCrownItem(itemId);
        (SeasonRules memory r,) = LibSeasons.rulesFor(season);
        if (idx >= r.itemsPerWeek) revert SeasonBadItem(itemId);
        uint256 releasedAt = LibSeasons.weekStart(season, week);
        if (block.timestamp < releasedAt) revert SeasonItemNotReleased(itemId, releasedAt);
        uint256 closesAt = LibSeasons.endOf(season) + SEASON_CLAIM_GRACE;
        if (block.timestamp >= closesAt) revert SeasonClaimsClosed(season, closesAt);
        LibSeasons.Storage storage st = LibSeasons.s();
        uint256 bit = LibSeasons.bitOf(week, idx);
        if (st.owned[account][season] & bit != 0) revert SeasonAlreadyOwned(itemId);
        uint256 needed = LibSeasons.xpNeeded(r, week, idx);
        uint256 xp = st.xp[season][account];
        if (xp < needed) revert SeasonNotEnoughXp(itemId, xp, needed);
        LibSeasons.give(account, season, bit);
        emit ISeasonEvents.SeasonItemClaimed(account, itemId, season, 10 * week + idx, LibSeasons.rarityOf(week));
        if (idx < SEASON_PIECE_MIN_IDX) LibSeasons.mintItem(account, itemId);
        else LibSeasonWardrobe.deliverClaim(account, itemId);
    }

    /// @notice Claims challenge `challengeId` of the season running now: reads its view and pays its season
    ///         XP once per account per season when the answer reaches its minimum. A Send ID challenge is
    ///         relayable; a wallet challenge reads the wallet that sends this, so it is the wallet's own call.
    /// @return value what the view answered
    function seasonClaimChallenge(uint256 season, uint256 challengeId) external nonReentrant(MODULE) whenNotPaused(MODULE) returns (uint256 value) {
        uint256 now_ = LibSeasons.current();
        if (season == 0 || season != now_) revert SeasonNotCurrent(season, now_);
        (SeasonChallenge[] storage list,) = LibSeasons.challengesOf(season);
        if (challengeId >= list.length) revert SeasonNoSuchChallenge(season, challengeId);
        SeasonChallenge memory c = list[challengeId];
        uint256 account;
        if (c.mode & SEASON_ARG_ACCOUNT != 0) {
            account = LibRhAccounts.activeActor();
        } else {
            account = LibRhAccounts.walletActor();
            LibRhAccounts.requireActive(account);
        }
        if (LibSeasons.weekAt(season, block.timestamp) < c.week) revert SeasonChallengeNotOpen(challengeId, LibSeasons.weekStart(season, c.week));
        LibSeasons.Storage storage st = LibSeasons.s();
        bytes32 key = LibSeasons.challengeKey(c);
        if (st.done[season][key][account]) revert SeasonChallengeAlreadyDone(season, challengeId);
        bool answered;
        (answered, value) = LibSeasons.read(c, account, msg.sender);
        if (!answered || value < c.min) revert SeasonChallengeNotMet(challengeId, answered, value, c.min);
        st.done[season][key][account] = true;
        LibSeasons.credit(season, account, c.xp);
        emit ISeasonEvents.SeasonChallengeClaimed(season, challengeId, account, c.xp, value);
    }

    /// @notice Puts item `itemId` in `slot` (0 head, 1 face, 2 back, 3 trail), or empties the slot with 0.
    ///         One item per slot, from any season; a crown goes on the head. The account must hold at least one
    ///         of it, in its vault or a linked wallet, whether it claimed or bought it; one it lets go of later
    ///         leaves its look (seasonLoadout hides it). Relayable.
    function seasonEquip(uint8 slot, uint256 itemId) external nonReentrant(MODULE) whenNotPaused(MODULE) {
        uint256 account = LibRhAccounts.activeActor();
        if (slot > 3) revert SeasonBadSlot(slot);
        SeasonLoadout storage l = LibSeasons.s().loadouts[account];
        if (itemId != 0) {
            if (!LibSeasons.holds(account, itemId)) revert SeasonNotOwned(itemId);
            uint256 itemSlot = LibSeasons.isCrown(itemId) ? 0 : itemId & 0xff;
            if (itemSlot != slot) revert SeasonWrongSlot(itemId, slot);
        }
        if (slot == 0) {
            l.head = itemId;
            l.crown = itemId != 0 && LibSeasons.isCrown(itemId) ? LibSeasons.crownTierOf(itemId & 0xff) : 0;
        } else if (slot == 1) {
            l.face = itemId;
        } else if (slot == 2) {
            l.back = itemId;
        } else {
            l.trail = itemId;
        }
        emit ISeasonEvents.SeasonEquipped(account, slot, itemId);
    }

    /// @notice After `season` ends, its top 25 each claim one of the season's crowns, the tier by final rank:
    ///         gold for #1 (idx 255), silver for #2-3 (254), bronze for #4-10 (253), laurel for #11-25 (252).
    ///         One crown per account per season, minted as a ledger token where seasonClaimItem's go. The places are
    ///         the players': a house Send ID (the game's own) has none, and the players below it move up. Relayable.
    function seasonClaimCrown(uint256 season) external nonReentrant(MODULE) whenNotPaused(MODULE) {
        uint256 account = LibRhAccounts.activeActor();
        if (season == 0) revert SeasonNotOver(season, 0);
        uint256 end = LibSeasons.endOf(season);
        if (block.timestamp < end) revert SeasonNotOver(season, end);
        LibSeasons.finish(season);
        uint256 rank = LibSeasons.rankOf(season, account);
        if (rank == 0) revert SeasonNotRanked(season, account);
        LibSeasons.Storage storage st = LibSeasons.s();
        if (st.crownRank[season][account] != 0) revert SeasonCrownAlreadyClaimed(season);
        st.crownRank[season][account] = rank;
        uint8 tier = LibSeasons.crownTier(rank);
        uint256 id = LibSeasons.crownId(season, tier);
        LibSeasons.give(account, season, LibSeasons.bitOf(SEASON_WEEKS, id & 0xff));
        emit ISeasonEvents.SeasonCrownClaimed(season, account, rank, tier, LibSeasons.crownLevel(tier));
        emit ISeasonEvents.SeasonItemClaimed(account, id, season, LibSeasons.crownLevel(tier), SEASON_LEGENDARY);
        LibSeasons.mintItem(account, id);
    }

    /// @notice Moves `amount` of item `itemId` from the caller's Send ID's vault (where a claim lands for an
    ///         account with no wallet) to `wallet`, one of the account's own linked wallets. Only the account's
    ///         actor (one of its wallets, or the relay for it) may, and never to anyone else's wallet. Like a
    ///         ledger withdrawal it stays open while the module is paused or the account is read-only: it only
    ///         moves the account's own item to the account's own wallet. Relayable.
    function seasonWithdrawItem(uint256 itemId, uint256 amount, address wallet) external nonReentrant(MODULE) {
        uint256 account = LibRhAccounts.actor();
        if (!LibSeasons.isItem(itemId)) revert SeasonBadItem(itemId);
        if (amount == 0) revert SeasonZeroAmount();
        if (wallet == address(0) || LibRhAccounts.accountOf(wallet) != account) revert SeasonNotYourWallet(wallet);
        LibLedger.move(LibSeasons.vaultOf(account), wallet, LibSeasons.ledgerId(itemId), amount);
        emit ISeasonEvents.SeasonItemWithdrawn(account, itemId, wallet, amount);
    }

    /// @notice After `season` ends, each of its top 25 claims its share of the season's pot by the fixed
    ///         rank-weight table (LibSeasons.potWeight), within 60 days, to the wallet that sends this.
    ///         Moves SEND, so never relayed. Open while the module is paused: the pot is SEND already set
    ///         aside for its winners, and the 60 days run on through a pause. Players only, as the crowns.
    /// @return amount the SEND paid into the caller's ledger balance
    function seasonClaimPot(uint256 season) external nonReentrant(MODULE) returns (uint256 amount) {
        uint256 account = LibRhAccounts.walletActor();
        LibRhAccounts.requireActive(account);
        if (season == 0) revert SeasonNotOver(season, 0);
        uint256 end = LibSeasons.endOf(season);
        if (block.timestamp < end) revert SeasonNotOver(season, end);
        LibSeasons.Storage storage st = LibSeasons.s();
        SeasonPotState storage pot = st.pots[season];
        if (pot.swept || block.timestamp >= end + SEASON_POT_WINDOW) revert SeasonPotClosed(season, end + SEASON_POT_WINDOW);
        LibSeasons.finish(season);
        uint256 rank = LibSeasons.rankOf(season, account);
        if (rank == 0) revert SeasonNotRanked(season, account);
        if (st.potClaimed[season][account]) revert SeasonPotAlreadyClaimed(season);
        st.potClaimed[season][account] = true;
        amount = (pot.funded * LibSeasons.potWeight(rank)) / 10_000;
        if (amount != 0) {
            pot.claimed += amount;
            LibLedger.move(LibSeasons.escrow(), msg.sender, LibLedger.SEND, amount);
        }
        emit ISeasonEvents.SeasonPotClaimed(season, account, msg.sender, rank, amount);
    }

    /// @notice Puts `season`'s board right: every house Send ID still on it leaves (the players below move up), then
    ///         each of `accounts` whose season XP earns a free place takes it. Season XP does this by itself as it is
    ///         earned; this is for a Send ID the owner marks (or unmarks) later, and for a player it had kept off who
    ///         isn't earning now. Anyone may call it: places go only by the XP already earned. Until the season's
    ///         first crown or pot claim, which settles its places for good.
    /// @return changed the moves it took (0: the board was right): each house Send ID that left and each player that
    ///         joined, one that a better player named after it pushed off again included
    function seasonPlace(uint256 season, uint256[] calldata accounts) external nonReentrant(MODULE) returns (uint256 changed) {
        if (accounts.length > SEASON_MAX_LOADOUTS) revert SeasonTooMany(accounts.length);
        uint256 now_ = LibSeasons.current();
        if (season == 0 || season > now_) revert SeasonNotCurrent(season, now_);
        LibSeasons.Storage storage st = LibSeasons.s();
        if (st.boardFinal[season]) revert SeasonEnded(season);
        changed = LibSeasons.clearHouse(st.boards[season]);
        for (uint256 i; i < accounts.length; ++i) {
            if (LibSeasons.rejoin(season, accounts[i])) ++changed;
        }
    }

    /// @notice Diamond only: `LibRhPoints.award` credits the Send Power it paid `account` as season XP in the
    ///         season running now (nothing before genesis). Never relayable (LibRhAccounts.diamondOnly).
    function seasonCredit(uint256 account, uint256 amount) external {
        if (msg.sender != address(this)) revert SeasonOnlyDiamond(msg.sender);
        if (account == 0 || amount == 0) return;
        uint256 season = LibSeasons.current();
        if (season == 0) return;
        LibSeasons.credit(season, account, amount);
    }
}
