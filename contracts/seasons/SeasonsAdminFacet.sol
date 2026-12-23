// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import "./libraries/LibSeasons.sol";
import {LibSeasonWardrobe} from "./libraries/LibSeasonWardrobe.sol";

/**
 * @title SeasonsAdminFacet
 * @notice The owner's levers of Season Hall: the calendar (only before season
 *         1 starts), the item curve, each season's challenges and the standing
 *         set, and the season pots: funding one from the owner's ledger SEND,
 *         and sweeping what its top 25 left unclaimed to the treasury after 60
 *         days.
 */
contract SeasonsAdminFacet is Guarded {
    bytes32 private constant MODULE = LibSeasons.MODULE;

    /// @notice Moves season 1's start to `genesis` (not in the past), only while season 1 has not started.
    ///         From season 1's start on the calendar is fixed for good, and seasons roll every 90 days.
    function seasonSetGenesis(uint64 genesis) external onlyOwner {
        LibSeasons.Storage storage st = LibSeasons.s();
        uint256 old = st.genesis;
        if (block.timestamp >= old) revert SeasonGenesisLocked(old);
        if (genesis < block.timestamp) revert SeasonGenesisInPast(genesis, block.timestamp);
        st.genesis = genesis;
        emit ISeasonEvents.SeasonGenesisSet(old, genesis);
    }

    /// @notice Schedules the item curve and items per week from season `fromSeason` on: the season running
    ///         now (re-tuning it at once) or a later one, never before the latest change already scheduled.
    function seasonSetRules(uint256 fromSeason, SeasonRules calldata rules) external onlyOwner {
        uint256 now_ = LibSeasons.current();
        if (fromSeason < now_) revert SeasonRulesTooEarly(fromSeason, now_);
        LibSeasons.setRules(fromSeason, rules);
    }

    /// @notice Names `season`'s wardrobe pieces for weeks `firstWeek`, `firstWeek + 1`, …: per week, the wardrobe type
    ///         item idx 4–9 mints (body, eyes, left hand, right hand, pet, backdrop; 0: none that week), each one
    ///         that goes in that slot. For a season whose claims haven't closed; a claim already made stays made.
    function seasonSetPieces(uint256 season, uint256 firstWeek, uint16[6][] calldata byWeek) external onlyOwner {
        if (season == 0 || season > SEASON_MAX) revert SeasonBadItem(season << 16);
        uint256 closesAt = LibSeasons.endOf(season) + SEASON_CLAIM_GRACE;
        if (block.timestamp >= closesAt) revert SeasonClaimsClosed(season, closesAt);
        LibSeasonWardrobe.set(season, firstWeek, byWeek);
    }

    /// @notice Sets `season`'s own challenges (at most 32), for a season that has not ended. An empty list
    ///         clears them, so the standing set applies again. Claims already made stay made: a challenge is
    ///         known by all its fields, so one kept as it was keeps its claims.
    function seasonSetChallenges(uint256 season, SeasonChallenge[] calldata list) external onlyOwner {
        if (season == 0 || season < LibSeasons.current()) revert SeasonEnded(season);
        LibSeasons.Storage storage st = LibSeasons.s();
        LibSeasons.setList(st.challenges[season], list);
        st.hasOwn[season] = list.length != 0;
        emit ISeasonEvents.SeasonChallengesSet(season, list.length);
    }

    /// @notice Sets the standing challenges (at most 32): every season without its own plays them.
    function seasonSetStandingChallenges(SeasonChallenge[] calldata list) external onlyOwner {
        LibSeasons.setList(LibSeasons.s().standing, list);
        emit ISeasonEvents.SeasonChallengesSet(0, list.length);
    }

    /// @notice Adds `amount` of the owner's ledger SEND to `season`'s pot, before that season ends.
    function seasonFundPot(uint256 season, uint256 amount) external onlyOwner nonReentrant(MODULE) {
        if (amount == 0) revert SeasonZeroAmount();
        if (season == 0) revert SeasonPotFundClosed(season, 0);
        uint256 end = LibSeasons.endOf(season);
        if (block.timestamp >= end) revert SeasonPotFundClosed(season, end);
        SeasonPotState storage pot = LibSeasons.s().pots[season];
        LibLedger.move(msg.sender, LibSeasons.escrow(), LibLedger.SEND, amount);
        pot.funded += amount;
        emit ISeasonEvents.SeasonPotFunded(season, msg.sender, amount, pot.funded);
    }

    /// @notice Sixty days after `season` ends, sends what its top 25 did not claim to the treasury. Its
    ///         claims close for good.
    function seasonSweepPot(uint256 season) external onlyOwner nonReentrant(MODULE) returns (uint256 amount) {
        if (season == 0) revert SeasonNothingToSweep(season);
        uint256 at = LibSeasons.endOf(season) + SEASON_POT_WINDOW;
        if (block.timestamp < at) revert SeasonPotSweepTooSoon(season, at);
        SeasonPotState storage pot = LibSeasons.s().pots[season];
        if (pot.swept) revert SeasonPotAlreadySwept(season);
        amount = pot.funded - pot.claimed;
        if (amount == 0) revert SeasonNothingToSweep(season);
        pot.swept = true;
        address to = LibGuard.treasury();
        LibLedger.move(LibSeasons.escrow(), to, LibLedger.SEND, amount);
        emit ISeasonEvents.SeasonPotSwept(season, to, amount);
    }
}
