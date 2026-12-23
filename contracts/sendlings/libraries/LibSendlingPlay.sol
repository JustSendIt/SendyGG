// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibRhPoints} from "../../sendrh/libraries/LibRhPoints.sol";
import {IPrizeDrawHooks} from "../interfaces/ISendlings.sol";
import "./LibSendling.sol";

/// @notice A Send ID has no Sendling it plays as, or this is not it: Frenship goes to the Sendling being played.
error SendlingPlayNotActive(uint256 id, uint256 account);
/// @notice Its player has earned no game XP (Send Power from playing) today: nothing to credit.
error SendlingPlayNoXpToday(uint256 id, uint256 account);
/// @notice Today's point is in already (for this Sendling, or for this Send ID's Sendling): the next from `at`.
error SendlingPlayedToday(uint256 id, uint256 at);
error SendlingPlayAlreadyMoved();
/// @notice Patting is retired: Frenship comes from playing (`sendlingPlayCredit`), never a button.
error SendlingPatRetired();

interface ISendlingPlayEvents {
    /// @notice Sendling `id` earned a Frenship point: its player `account` played and earned game XP today.
    event SendlingPlayed(uint256 indexed id, uint256 indexed account, uint256 frenship);
    /// @notice The one-time move (SendlingPlayInit): Sendling `id` stands at `level` (`raisedXp` XP added to reach the
    ///         start level it rolled, 0 when it kept its own), base level `baseLevel`, and Frenship 0.
    event SendlingPlayMoved(uint256 indexed id, uint8 level, uint256 raisedXp, uint8 baseLevel);
    event SendlingPlayMoveDone(uint256 sendlings, uint256 raised);
}

/**
 * @title  LibSendlingPlay
 * @notice Frenship from play (the owner, 2026-12-05: "Change the term pat play, and make it instead of a button people
 *         click, if users play and earn XP within that 24 hours period they get a point towards their frenship score").
 *         Frenship is the score LibSendling keeps as `friendship` (`sendlingFriendshipOf`): a Sendling gets a point on a
 *         UTC day its player earns game XP (game Send Power, `LibRhPoints.gameBaseToday`, paid only for playing and capped
 *         by the game's day budget), credited to the Sendling it plays as, once a day for that Sendling and once a day for
 *         that Send ID. Anyone may send the credit (the game server's keeper does, as XP lands); it pays nobody anything.
 *         The points keep for a week after the last day of play, then fall one every 24 hours, never below 0
 *         (`LibSendling.patDecay`, anchored at the record's `lastPat`, the last play). Module `sendlingPlay`, storage
 *         `send.sendlings.play` (contracts/sendlings/SENDLINGSTATS.md "Frenship").
 */
library LibSendlingPlay {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.sendlings.play")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0x28e434e17667436ac79fbdc65e566d156ce6d9188ec0885a72bda9b3a211c400;

    /// @custom:storage-location erc7201:send.sendlings.play
    struct Storage {
        bool moved; // the one-time move ran (SendlingPlayInit)
        uint32 movedCount;
        uint32 raisedCount;
        mapping(uint256 => uint64) sendlingDay; // Sendling => the UTC day of its last Frenship point
        mapping(uint256 => uint64) accountDay; // Send ID => the UTC day its Sendling last got a Frenship point
        uint64 credits; // Frenship points credited, all time
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    /// @notice The game XP (base Send Power from playing) Send ID `account` earned on UTC day `day_`.
    function gameXpOn(uint256 account, uint256 day_) internal view returns (uint256) {
        return LibRhPoints.s().gameBaseToday[account][day_];
    }

    /// @notice Why Sendling `id` can't get a Frenship point now (0: it can): 1 not adopted or nobody plays it as its
    ///         active Sendling, 2 its player earned no game XP today, 3 today's point is in already.
    function refusal(uint256 id) internal view returns (uint8 why, uint256 account) {
        SendlingRecord storage r = LibSendling.s().sendlings[id];
        if (r.status != SL_ADOPTED) return (1, 0);
        account = LibSendling.playerOf(id);
        if (account == 0 || LibSendling.activeOf(account) != id) return (1, account);
        uint256 today = LibSendling.day();
        Storage storage st = s();
        if (st.sendlingDay[id] == today || st.accountDay[account] == today) return (3, account);
        if (gameXpOn(account, today) == 0) return (2, account);
        return (0, account);
    }

    /// @notice Credits Sendling `id` its Frenship point for today (refused unless `refusal` is 0), moves its play clock
    ///         (the week before points fall starts again) and extends its player's play streak (a Prize Ticket every 7th
    ///         day in a row, as the pat streak did).
    function credit(uint256 id) internal returns (uint256 frenship) {
        (uint8 why, uint256 account) = refusal(id);
        if (why == 1) revert SendlingPlayNotActive(id, account);
        if (why == 2) revert SendlingPlayNoXpToday(id, account);
        if (why == 3) revert SendlingPlayedToday(id, (uint256(LibSendling.day()) + 1) * 1 days);
        SendlingRecord storage r = LibSendling.s().sendlings[id];
        uint64 today = LibSendling.day();
        frenship = LibSendling.befriend(r, 1);
        r.lastPat = uint64(block.timestamp); // the play clock: a week from the last day of play before points fall
        Storage storage st = s();
        st.sendlingDay[id] = today;
        st.accountDay[account] = today;
        st.credits += 1;
        emit ISendlingPlayEvents.SendlingPlayed(id, account, frenship);
        streak(account, today);
    }

    /// @notice Each UTC day with a Frenship point extends Send ID `account`'s streak (a missed day starts it again);
    ///         every 7th day pays 1 Prize Ticket through the prize draw module (a bounded self-call whose failure is
    ///         ignored; refused to start without its gas, as a Send Power earn is).
    function streak(uint256 account, uint64 today) internal {
        SendlingStreak storage k = LibSendling.s().streaks[account];
        if (k.day == today) return;
        k.days_ = k.day + 1 == today ? k.days_ + 1 : 1;
        k.day = today;
        bool ticket = k.days_ % LibSendling.STREAK_DAYS == 0;
        if (ticket) {
            bytes memory data = abi.encodeCall(IPrizeDrawHooks.prizeDrawEarn, (account, 1, LibSendling.STREAK_REASON));
            uint256 left = gasleft();
            if (left < LibSendling.PRIZE_GAS_NEEDED) revert SendlingNeedsGas(left, LibSendling.PRIZE_GAS_NEEDED);
            uint256 g = LibSendling.PRIZE_GAS;
            bool ok;
            assembly ("memory-safe") {
                ok := call(g, address(), 0, add(data, 32), mload(data), 0, 0)
            }
            ticket = ok;
            if (ok) k.tickets += 1;
        }
        emit ISendlingEvents.SendlingPatStreak(account, k.days_, ticket);
    }
}
