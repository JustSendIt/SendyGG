// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibRhAccounts} from "../sendrh/libraries/LibRhAccounts.sol";
import "./libraries/LibSeasons.sol";
import "./libraries/LibSeasonServerCredit.sol";

/// @title SeasonServerCreditFacet
/// @notice Season XP the game server posts (LibSeasonServerCredit): the operator's alone. Never relayable: it checks
///         `msg.sender` itself (LibRhAccounts.requireOperator), and inside the player relay `msg.sender` is the diamond,
///         which can never be an operator; the server's NEVER_RELAY list refuses it before that.
contract SeasonServerCreditFacet is Guarded, ISeasonServerCreditEvents {
    bytes32 private constant MODULE = LibSeasonServerCredit.MODULE;

    /// @notice Posts season XP for up to 100 Send IDs in `season`, which must be the season running now (a late post
    ///         never lands in the next one). Each `ref` counts once (a ref posted before is skipped, so a retry is safe);
    ///         each Send ID takes at most the day cap a UTC day (the rest of a row is dropped, not kept); a house
    ///         account takes nothing.
    /// @return paid the season XP credited in all
    function seasonServerCredit(uint256 season, SeasonServerCreditIn[] calldata rows) external whenNotPaused(MODULE) returns (uint256 paid) {
        LibRhAccounts.requireOperator();
        if (rows.length > LibSeasonServerCredit.MAX_BATCH) revert SeasonServerCreditBatchTooLong(rows.length, LibSeasonServerCredit.MAX_BATCH);
        uint256 cur = LibSeasons.current();
        if (season == 0 || season != cur) revert SeasonNotCurrent(season, cur);
        LibSeasonServerCredit.Storage storage st = LibSeasonServerCredit.s();
        uint256 today = LibSeasonServerCredit.day(block.timestamp);
        uint256 cap = st.dayCap;
        for (uint256 i; i < rows.length; ++i) {
            SeasonServerCreditIn calldata r = rows[i];
            if (r.ref == bytes32(0)) revert SeasonServerCreditNoRef();
            LibRhAccounts.requireExists(r.account);
            if (st.refSeen[r.ref]) continue;
            st.refSeen[r.ref] = true;
            uint256 amount;
            if (!LibSeasons.isHouse(r.account)) {
                uint256 posted = st.paid[r.account][today];
                uint256 room = posted < cap ? cap - posted : 0;
                amount = r.amount < room ? r.amount : room;
                if (amount != 0) {
                    st.paid[r.account][today] = posted + amount;
                    LibSeasons.credit(season, r.account, amount);
                }
            }
            paid += amount;
            emit SeasonServerCredited(season, r.account, r.ref, r.amount, amount);
        }
        st.total += paid;
    }

    /// @notice The owner sets the most season XP the server may post for one Send ID in one UTC day (1..73,762).
    function seasonSetServerCreditCap(uint256 cap) external onlyOwner {
        if (cap == 0 || cap > LibSeasonServerCredit.MAX_DAY_CAP) revert SeasonServerCreditBadCap(cap, LibSeasonServerCredit.MAX_DAY_CAP);
        LibSeasonServerCredit.s().dayCap = cap;
        emit SeasonServerCreditCapSet(cap);
    }

    /// @notice What the server posted for `account` this UTC day, the day cap, and the season XP it posted in all.
    function seasonServerCreditToday(uint256 account) external view returns (uint256 paid, uint256 cap, uint256 total) {
        LibSeasonServerCredit.Storage storage st = LibSeasonServerCredit.s();
        return (st.paid[account][LibSeasonServerCredit.day(block.timestamp)], st.dayCap, st.total);
    }

    /// @notice Whether `ref` was posted (then a post of it again is skipped).
    function seasonServerCreditRefSeen(bytes32 ref) external view returns (bool) {
        return LibSeasonServerCredit.s().refSeen[ref];
    }
}
