// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibGuard} from "../libraries/LibGuard.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibRhAccounts} from "../sendrh/libraries/LibRhAccounts.sol";
import "./libraries/LibSeasons.sol";
import {LibSeasonWardrobe} from "./libraries/LibSeasonWardrobe.sol";

/// @notice A season at a glance (seasonInfo).
struct SeasonInfoView {
    uint256 season;
    uint256 start;
    uint256 end;
    uint256 week; // the week running now (0 before it starts, 13 once it ends)
    bool started;
    bool ended;
    uint256 claimsCloseAt; // items stay claimable until then (end + 14 days)
    uint256 potClosesAt; // the pot's claims close then (end + 60 days); the owner may sweep from then
    SeasonRules rules; // the rules it plays by
    uint256 rulesFrom; // the season those rules were scheduled from
    uint256 challenges; // how many challenges it plays
    bool ownChallenges; // its own list (else the standing set)
    uint256 boardSize; // accounts on its board (at most 25)
    uint256 pot; // SEND funded into its pot
}

/// @notice One place on a season's board.
struct SeasonPlace {
    uint256 rank; // 1-based
    uint256 account;
    uint256 xp;
    uint256 reachedAt; // when it reached that XP (ties go to whoever got there first, then the older Send ID)
}

/// @notice A season's pot (seasonPot).
struct SeasonPotView {
    uint256 funded;
    uint256 claimed;
    bool swept;
    uint256 claimOpensAt; // the season's end
    uint256 claimClosesAt; // 60 days later, when the owner may sweep what is left to the treasury
    uint256 unclaimed; // funded − claimed (0 once swept)
}

/// @notice The module's fixed rules and the ones running now (seasonRules).
struct SeasonRulesView {
    uint256 genesis;
    uint256 seasonLength;
    uint256 weekCount;
    uint256 claimGrace;
    uint256 potWindow;
    uint256 boardSize;
    uint256 season; // the season the rules below are for: the one running now (season 1 before genesis)
    SeasonRules rules;
    uint256 rulesFrom;
    uint256[] scheduled; // every season a rules change applies from
    uint256[25] potWeights; // basis points by rank
    address escrow; // the ledger account the pots sit in
    address treasury; // where a swept pot goes
}

/// @notice One account's season at a glance (seasonStandingOf).
struct SeasonStanding {
    uint256 xp;
    uint256 rank; // its place on the board now (0 = not on it); final once the season ends
    uint8 crownTier; // the crown that rank earns (0 = none)
    uint256 crownLevel;
    bool crownClaimed;
    uint256 potShare; // its share of the pot as funded now
    bool potClaimed;
    uint256 items; // items it claimed this season
}

/// @notice One item of a season an account holds or claimed (seasonHoldingsOf).
struct SeasonHolding {
    uint256 itemId;
    uint256 ledgerId; // its ERC-6909 id (kind 9): what the ledger's transfer and the Bazaar take
    uint256 inVault; // held in the account's vault (claims of an account with no wallet land there)
    uint256 inWallets; // held across the account's linked wallets
    address wallet; // the first linked wallet holding one (0: none)
    bool claimed; // the account claimed it (once per item, for good, wherever the token went)
}

/// @notice A challenge read for one player, without claiming (seasonChallengeCheck).
struct SeasonChallengeState {
    bool open; // its week has come (and the season is running)
    bool done; // this account already claimed it this season
    bool answered; // the view answered (false: it reverted, returned too little or tried to write)
    uint256 value;
    uint256 min;
    bool met; // answered and value ≥ min
    uint256 opensAt;
}

/**
 * @title SeasonsViewFacet
 * @notice Reads of Season Hall: the calendar, season XP, items and their
 *         curve, who holds them and where (the ledger tokens, the vault),
 *         loadouts (one account or many, for the 3D world), the board,
 *         challenges and what one player's answer to each is, the pot and the
 *         rules.
 */
contract SeasonsViewFacet {
    /// @notice The season running now, its week, and its start and end. Before genesis: (0, 0, genesis, genesis).
    function seasonNow() external view returns (uint256 season, uint256 week, uint256 start, uint256 end) {
        season = LibSeasons.current();
        if (season == 0) {
            uint256 g = LibSeasons.s().genesis;
            return (0, 0, g, g);
        }
        return (season, LibSeasons.weekAt(season, block.timestamp), LibSeasons.startOf(season), LibSeasons.endOf(season));
    }

    function seasonInfo(uint256 season) external view returns (SeasonInfoView memory v) {
        if (season == 0) return v;
        v.season = season;
        v.start = LibSeasons.startOf(season);
        v.end = LibSeasons.endOf(season);
        v.week = LibSeasons.weekAt(season, block.timestamp);
        v.started = block.timestamp >= v.start;
        v.ended = block.timestamp >= v.end;
        v.claimsCloseAt = v.end + SEASON_CLAIM_GRACE;
        v.potClosesAt = v.end + SEASON_POT_WINDOW;
        (v.rules, v.rulesFrom) = LibSeasons.rulesFor(season);
        (SeasonChallenge[] storage list, bool own) = LibSeasons.challengesOf(season);
        v.challenges = list.length;
        v.ownChallenges = own;
        v.boardSize = LibSeasons.s().boards[season].len;
        v.pot = LibSeasons.s().pots[season].funded;
    }

    function seasonXp(uint256 season, uint256 account) external view returns (uint256) {
        return LibSeasons.s().xp[season][account];
    }

    /// @notice An item by id. A crown (idx 252-255 of week 13) has its tier's level (gold 150, silver 145,
    ///         bronze 140, laurel 135), is released at the season's end and needs no XP: rank earns it. Reverts
    ///         SeasonBadItem for an id that is not an item.
    function seasonItem(uint256 itemId)
        external
        view
        returns (uint256 season, uint256 week, uint256 idx, uint256 level, uint8 rarity, uint8 slot, uint256 releasedAt, uint256 xpNeeded)
    {
        (season, week, idx) = LibSeasons.split(itemId);
        rarity = LibSeasons.rarityOf(week);
        if (idx >= SEASON_CROWN_MIN_IDX) {
            level = LibSeasons.crownLevel(LibSeasons.crownTierOf(idx));
            releasedAt = LibSeasons.endOf(season);
        } else {
            xpNeeded = _xpNeeded(itemId, season, week, idx);
            level = 10 * week + idx;
            slot = uint8(idx);
            releasedAt = LibSeasons.weekStart(season, week);
        }
    }

    /// @dev The item's XP under its season's rules; reverts SeasonBadItem past the season's items per week.
    function _xpNeeded(uint256 itemId, uint256 season, uint256 week, uint256 idx) private view returns (uint256) {
        (SeasonRules memory r,) = LibSeasons.rulesFor(season);
        if (idx >= r.itemsPerWeek) revert SeasonBadItem(itemId);
        return LibSeasons.xpNeeded(r, week, idx);
    }

    /// @notice `season`'s wardrobe pieces week by week (weeks 1–13 at 0–12): the wardrobe type each of item idx 4–9
    ///         mints (body, eyes, left hand, right hand, pet, backdrop), 0 where none is named.
    function seasonPieces(uint256 season) external view returns (uint16[6][13] memory) {
        return LibSeasonWardrobe.weeksOf(season);
    }

    /// @notice The item ids `account` claimed from `season`, in order, its crown last (wherever the tokens are
    ///         now: seasonHoldingsOf says what it holds).
    function seasonItemsOf(uint256 account, uint256 season) external view returns (uint256[] memory) {
        return LibSeasons.itemsOf(account, season);
    }

    /// @notice Does `account` hold at least one of item `itemId`, in a linked wallet or its vault (claimed or
    ///         bought)? What equipping needs.
    function seasonOwns(uint256 account, uint256 itemId) external view returns (bool) {
        return LibSeasons.holds(account, itemId);
    }

    /// @notice Did `account` claim item `itemId` (or that crown)? A claim counts once per account, for good.
    function seasonClaimed(uint256 account, uint256 itemId) external view returns (bool) {
        return LibSeasons.claimed(account, itemId);
    }

    /// @notice Item `itemId`'s ERC-6909 ledger id (kind 9, the item id below it).
    function seasonLedgerId(uint256 itemId) external pure returns (uint256) {
        if (!LibSeasons.isItem(itemId)) revert SeasonBadItem(itemId);
        return LibSeasons.ledgerId(itemId);
    }

    /// @notice The keyless ledger account that keeps `account`'s items while it has no wallet to take them.
    function seasonVaultOf(uint256 account) external pure returns (address) {
        return LibSeasons.vaultOf(account);
    }

    /// @notice Every item of `season` that `account` holds (in its vault or its linked wallets) or claimed, in
    ///         id order with the crowns last: how many are where, and the first linked wallet holding one.
    ///         Reads up to 56 items × 6 balances.
    function seasonHoldingsOf(uint256 account, uint256 season) external view returns (SeasonHolding[] memory out) {
        if (season == 0 || season > SEASON_MAX) return out;
        address[] memory ws = LibRhAccounts.walletsOf(account);
        address vault = LibSeasons.vaultOf(account);
        LibLedger.Storage storage ls = LibLedger.s();
        SeasonHolding[] memory buf = new SeasonHolding[](SEASON_WEEKS * 4 + 4);
        uint256 k;
        for (uint256 i; i < buf.length; ++i) {
            uint256 id = i < SEASON_WEEKS * 4 ? LibSeasons.itemId(season, i / 4 + 1, i % 4) : LibSeasons.itemId(season, SEASON_WEEKS, SEASON_CROWN_MIN_IDX + i - SEASON_WEEKS * 4);
            uint256 lid = LibSeasons.ledgerId(id);
            SeasonHolding memory h = SeasonHolding({itemId: id, ledgerId: lid, inVault: ls.balanceOf[vault][lid], inWallets: 0, wallet: address(0), claimed: LibSeasons.claimed(account, id)});
            for (uint256 w; w < ws.length; ++w) {
                uint256 b = ls.balanceOf[ws[w]][lid];
                if (b != 0 && h.wallet == address(0)) h.wallet = ws[w];
                h.inWallets += b;
            }
            if (h.claimed || h.inVault != 0 || h.inWallets != 0) buf[k++] = h;
        }
        out = new SeasonHolding[](k);
        for (uint256 i; i < k; ++i) out[i] = buf[i];
    }

    /// @notice The items of `season` that `wallet` holds (any address: a wallet, a vault, an escrow), in id order
    ///         with the crowns last, and how many of each. For a wallet's own inventory, its trades and gifts.
    function seasonItemsHeldBy(address wallet, uint256 season) external view returns (uint256[] memory itemIds, uint256[] memory amounts) {
        if (season == 0 || season > SEASON_MAX) return (itemIds, amounts);
        uint256 all = SEASON_WEEKS * 4 + 4;
        itemIds = new uint256[](all);
        amounts = new uint256[](all);
        LibLedger.Storage storage ls = LibLedger.s();
        uint256 k;
        for (uint256 i; i < all; ++i) {
            uint256 id = i < SEASON_WEEKS * 4 ? LibSeasons.itemId(season, i / 4 + 1, i % 4) : LibSeasons.itemId(season, SEASON_WEEKS, SEASON_CROWN_MIN_IDX + i - SEASON_WEEKS * 4);
            uint256 b = ls.balanceOf[wallet][LibSeasons.ledgerId(id)];
            if (b == 0) continue;
            itemIds[k] = id;
            amounts[k++] = b;
        }
        assembly ("memory-safe") {
            mstore(itemIds, k)
            mstore(amounts, k)
        }
    }

    /// @notice What `account` wears: each slot's item while the account still holds one (an item it sold or
    ///         listed reads 0 here; the slot fills again if one comes back), and the tier of a crown on its head.
    function seasonLoadout(uint256 account) external view returns (SeasonLoadout memory v) {
        SeasonLoadout storage l = LibSeasons.s().loadouts[account];
        uint256[4] memory ids = LibSeasons.shown(account, [l.head, l.face, l.back, l.trail]);
        v = SeasonLoadout({head: ids[0], face: ids[1], back: ids[2], trail: ids[3], crown: ids[0] == 0 ? 0 : l.crown});
    }

    /// @notice Many accounts' loadouts in one call (at most 256), in the order asked: one row per account of
    ///         the item ids in head, face, back and trail (0 = empty, or an item the account no longer holds).
    ///         A head id with idx 252 to 255 is a crown: 255 gold, 254 silver, 253 bronze, 252 laurel. Each
    ///         account with something on reads its wallets once and at most six balances per worn item.
    function seasonLoadouts(uint256[] calldata accounts) external view returns (uint256[4][] memory out) {
        if (accounts.length > SEASON_MAX_LOADOUTS) revert SeasonTooMany(accounts.length);
        out = new uint256[4][](accounts.length);
        LibSeasons.Storage storage st = LibSeasons.s();
        for (uint256 i; i < accounts.length; ++i) {
            SeasonLoadout storage l = st.loadouts[accounts[i]];
            out[i] = LibSeasons.shown(accounts[i], [l.head, l.face, l.back, l.trail]);
        }
    }

    /// @notice A season's board, best first (at most 25), players only: a house Send ID (the game's own) still on it
    ///         is passed over, as the crowns and the pot pass over it.
    function seasonBoard(uint256 season) external view returns (SeasonPlace[] memory out) {
        LibSeasons.Storage storage st = LibSeasons.s();
        SeasonBoard storage b = st.boards[season];
        bool settled = st.boardFinal[season];
        uint256 len = b.len;
        uint256 n;
        out = new SeasonPlace[](len);
        for (uint256 i; i < len; ++i) {
            uint256 key = b.at[i];
            uint256 account = LibSeasons.keyAccount(key);
            if (!settled && LibSeasons.isHouse(account)) continue;
            ++n;
            out[n - 1] = SeasonPlace({rank: n, account: account, xp: LibSeasons.keyXp(key), reachedAt: ((1 << 64) - 1) - ((key >> 64) & ((1 << 64) - 1))});
        }
        assembly ("memory-safe") {
            mstore(out, n)
        }
    }

    /// @notice The challenges `season` plays, and whether they are its own (else the standing set).
    function seasonChallenges(uint256 season) external view returns (SeasonChallenge[] memory list, bool own) {
        SeasonChallenge[] storage l;
        (l, own) = LibSeasons.challengesOf(season);
        list = l;
    }

    function seasonChallengeDone(uint256 season, uint256 challengeId, uint256 account) external view returns (bool) {
        (SeasonChallenge[] storage list,) = LibSeasons.challengesOf(season);
        if (challengeId >= list.length) return false;
        return LibSeasons.s().done[season][LibSeasons.challengeKey(list[challengeId])][account];
    }

    /// @notice What challenge `challengeId` of `season` reads for `account` (Send ID mode) or `wallet`
    ///         (wallet mode) right now, without claiming: the progress the Hall shows.
    function seasonChallengeCheck(uint256 season, uint256 challengeId, uint256 account, address wallet)
        external
        view
        returns (SeasonChallengeState memory v)
    {
        (SeasonChallenge[] storage list,) = LibSeasons.challengesOf(season);
        if (challengeId >= list.length) revert SeasonNoSuchChallenge(season, challengeId);
        SeasonChallenge memory c = list[challengeId];
        v.min = c.min;
        v.opensAt = season == 0 ? 0 : LibSeasons.weekStart(season, c.week);
        v.open = season != 0 && LibSeasons.current() == season && LibSeasons.weekAt(season, block.timestamp) >= c.week;
        v.done = LibSeasons.s().done[season][LibSeasons.challengeKey(c)][account];
        (v.answered, v.value) = LibSeasons.read(c, account, wallet);
        v.met = v.answered && v.value >= c.min;
    }

    function seasonPot(uint256 season) external view returns (SeasonPotView memory v) {
        SeasonPotState storage p = LibSeasons.s().pots[season];
        v.funded = p.funded;
        v.claimed = p.claimed;
        v.swept = p.swept;
        if (season != 0) {
            v.claimOpensAt = LibSeasons.endOf(season);
            v.claimClosesAt = v.claimOpensAt + SEASON_POT_WINDOW;
        }
        v.unclaimed = p.swept ? 0 : p.funded - p.claimed;
    }

    /// @notice One account's standing in `season`: XP, place, the crown and pot share that place earns.
    function seasonStandingOf(uint256 season, uint256 account) external view returns (SeasonStanding memory v) {
        LibSeasons.Storage storage st = LibSeasons.s();
        v.xp = st.xp[season][account];
        v.rank = LibSeasons.rankOf(season, account);
        uint256 claimedAt = st.crownRank[season][account];
        v.crownClaimed = claimedAt != 0;
        v.crownTier = LibSeasons.crownTier(v.crownClaimed ? claimedAt : v.rank);
        v.crownLevel = LibSeasons.crownLevel(v.crownTier);
        v.potShare = (st.pots[season].funded * LibSeasons.potWeight(v.rank)) / 10_000;
        v.potClaimed = st.potClaimed[season][account];
        for (uint256 b = st.owned[account][season]; b != 0; b &= b - 1) ++v.items;
    }

    /// @notice The calendar's constants, the rules running now, the schedule of changes, the pot's weights.
    function seasonRules() external view returns (SeasonRulesView memory v) {
        LibSeasons.Storage storage st = LibSeasons.s();
        v.genesis = st.genesis;
        v.seasonLength = SEASON_LENGTH;
        v.weekCount = SEASON_WEEKS;
        v.claimGrace = SEASON_CLAIM_GRACE;
        v.potWindow = SEASON_POT_WINDOW;
        v.boardSize = SEASON_BOARD_SIZE;
        uint256 season = LibSeasons.current();
        v.season = season == 0 ? 1 : season;
        (v.rules, v.rulesFrom) = LibSeasons.rulesFor(v.season);
        v.scheduled = st.ruleStarts;
        for (uint256 i; i < SEASON_BOARD_SIZE; ++i) v.potWeights[i] = LibSeasons.potWeight(i + 1);
        v.escrow = LibSeasons.escrow();
        v.treasury = LibGuard.treasury();
    }
}
