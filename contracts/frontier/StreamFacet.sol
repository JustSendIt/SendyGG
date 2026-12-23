// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {
    LibFrStream,
    IStreamEvents,
    StreamZeroAmount,
    StreamNotifyTooSmall,
    StreamNotifyCooldown,
    StreamDurationOutOfRange,
    StreamPeriodActive,
    StreamNothingToClaim,
    StreamNotClaimer,
    StreamBatchTooLarge
} from "./libraries/LibFrStream.sol";

/**
 * @title StreamFacet
 * @notice The Revenue Stream: protocol ETH flows to veSEND second by second,
 *         to each staking position in proportion to its synced weight. Anyone
 *         pays ETH in; once a day anyone may start a new period that spreads it
 *         over the rewards duration; anyone syncs positions; each position's
 *         holder claims what it earned.
 * @dev    Pause (`frontier.stream`) stops funding and new periods. Syncs and
 *         claims always work. Nothing but a holder's own claim takes ETH out.
 */
contract StreamFacet is Guarded {
    bytes32 private constant MODULE = LibFrStream.MODULE;

    /// @notice Pays `amount` of your ledger ETH into the stream (send ETH
    ///         along and it is wrapped first). It flows from the next period on.
    function streamFund(uint256 amount) external payable whenNotPaused(MODULE) nonReentrant(MODULE) {
        LibLedger.wrapValue();
        if (amount == 0) revert StreamZeroAmount();
        LibFrStream.Storage storage st = LibFrStream.s();
        LibLedger.move(msg.sender, LibFrStream.escrow(), LibLedger.ETH, amount);
        st.inbox += amount;
        st.totalFunded += amount;
        emit IStreamEvents.StreamFunded(msg.sender, amount);
    }

    /// @notice Starts a new period: everything the escrow holds beyond what
    ///         was already streamed or promised (the fresh ETH, at least 1 ETH)
    ///         joins the rest of the running period, spread evenly over a full
    ///         rewards duration from now. At most once a day; anyone may.
    function streamNotify() external whenNotPaused(MODULE) nonReentrant(MODULE) returns (uint256 rate) {
        LibFrStream.Storage storage st = LibFrStream.s();
        uint256 last = st.lastNotify;
        if (last != 0 && block.timestamp < last + LibFrStream.NOTIFY_COOLDOWN) {
            revert StreamNotifyCooldown(last + LibFrStream.NOTIFY_COOLDOWN);
        }
        LibFrStream.accrueFull(st);
        uint256 held = LibLedger.balanceOf(LibFrStream.escrow(), LibLedger.ETH);
        uint256 booked = st.pot + st.reserved;
        uint256 fresh = held > booked ? held - booked : 0;
        if (fresh < LibFrStream.MIN_NOTIFY_AMOUNT) revert StreamNotifyTooSmall(fresh, LibFrStream.MIN_NOTIFY_AMOUNT);
        uint256 duration = st.rewardsDuration;
        st.pot += fresh;
        st.inbox = 0;
        rate = st.pot / duration;
        st.rewardRate = rate;
        st.periodFinish = block.timestamp + duration;
        st.lastNotify = block.timestamp;
        emit IStreamEvents.StreamNotified(msg.sender, fresh, rate, block.timestamp + duration);
    }

    /// @notice Re-counts staking position `positionId` for the stream. Anyone
    ///         may sync any position: what it earned under its old count is
    ///         kept first, and its new count earns from now on.
    function streamSync(uint256 positionId) external nonReentrant(MODULE) {
        LibFrStream.Storage storage st = LibFrStream.s();
        LibFrStream.accrueFull(st);
        LibFrStream.sync(st, positionId);
    }

    /// @notice `streamSync` for up to 100 positions.
    function streamSyncMany(uint256[] calldata positionIds) external nonReentrant(MODULE) {
        if (positionIds.length > LibFrStream.MAX_BATCH) {
            revert StreamBatchTooLarge(positionIds.length, LibFrStream.MAX_BATCH);
        }
        LibFrStream.Storage storage st = LibFrStream.s();
        LibFrStream.accrueFull(st);
        for (uint256 i; i < positionIds.length; ++i) {
            LibFrStream.sync(st, positionIds[i]);
        }
    }

    /// @notice Syncs each of `positionIds` (up to 100), then pays you
    ///         everything they earned. You must be each position's holder, or
    ///         the one who handed it to the Compounding Shrine.
    function streamClaim(uint256[] calldata positionIds) external nonReentrant(MODULE) returns (uint256 paid) {
        if (positionIds.length > LibFrStream.MAX_BATCH) {
            revert StreamBatchTooLarge(positionIds.length, LibFrStream.MAX_BATCH);
        }
        LibFrStream.Storage storage st = LibFrStream.s();
        LibFrStream.accrueFull(st);
        uint256 owed;
        for (uint256 i; i < positionIds.length; ++i) {
            uint256 id = positionIds[i];
            (, address owner) = LibFrStream.sync(st, id);
            if (LibFrStream.claimerOf(id, owner) != msg.sender) revert StreamNotClaimer(id, msg.sender);
            LibFrStream.Count storage c = st.counts[id];
            owed += c.rewards;
            c.rewards = 0;
        }
        if (owed == 0) revert StreamNothingToClaim();
        paid = owed < st.reserved ? owed : st.reserved; // rounding guard
        st.reserved -= paid;
        st.totalClaimed += paid;
        LibLedger.move(LibFrStream.escrow(), msg.sender, LibLedger.ETH, paid);
        emit IStreamEvents.StreamClaimed(msg.sender, paid, positionIds.length);
        LibSendPower.earn(msg.sender, LibSendPower.STREAM_CLAIM, 0); // ETH that locked SEND earned over time
    }

    /// @notice Processes up to `maxSteps` lock ends of a long backlog
    ///         (`StreamCatchUpNeeded`). Anyone may call it.
    function streamCatchUp(uint256 maxSteps) external nonReentrant(MODULE) returns (bool done) {
        done = LibFrStream.accrue(LibFrStream.s(), maxSteps);
    }

    /// @notice Owner: the length of the next periods (1 to 90 days), only
    ///         between periods.
    function streamSetDuration(uint256 duration) external onlyOwner {
        if (duration < LibFrStream.MIN_DURATION || duration > LibFrStream.MAX_DURATION) {
            revert StreamDurationOutOfRange(duration);
        }
        LibFrStream.Storage storage st = LibFrStream.s();
        if (block.timestamp < st.periodFinish) revert StreamPeriodActive(st.periodFinish);
        emit IStreamEvents.StreamDurationSet(st.rewardsDuration, duration);
        st.rewardsDuration = duration;
    }
}
