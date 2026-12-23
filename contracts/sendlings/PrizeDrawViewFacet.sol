// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../ledger/LibLedger.sol";
import "./libraries/LibPrizeDraw.sol";

/**
 * @title PrizeDrawViewFacet
 * @notice The Prize Draw's reads: draws, their prizes and entries, who won what, a Send ID's tickets, the limits.
 */
contract PrizeDrawViewFacet {
    uint256 private constant MAX_PAGE = 200;

    function prizeDrawCount() external view returns (uint256) {
        return LibPrizeDraw.s().count;
    }

    /// @notice Draw `drawId` at a glance (state 0 when there is none).
    function prizeDrawGet(uint256 drawId) external view returns (PrizeDrawView memory v) {
        LibPrizeDraw.Draw storage d = LibPrizeDraw.s().draws[drawId];
        if (d.state == 0) return v;
        v.id = drawId;
        v.state = d.state;
        v.startsAt = d.startsAt;
        v.endsAt = d.endsAt;
        v.claimDeadline = d.claimDeadline;
        v.claimsCloseAt = LibPrizeDraw.claimsCloseAt(d);
        v.totalEntered = d.totalEntered;
        v.entrants = d.entrants;
        v.prizeLines = d.prizes.length;
        v.totalUnits = d.totalUnits;
        v.commitBlock = d.commitBlock;
        v.rearms = d.rearms;
        v.settledAt = d.settledAt;
        v.seed = d.seed;
        uint256 t = block.timestamp;
        v.entering = d.state == LibPrizeDraw.DRAW_OPEN && t >= d.startsAt && t < d.endsAt;
        v.committable = d.state == LibPrizeDraw.DRAW_OPEN && t >= d.endsAt && d.totalEntered != 0;
        v.settleable = d.state == LibPrizeDraw.DRAW_COMMITTED && block.number >= uint256(d.commitBlock) + 2;
        v.reclaimable = (d.state == LibPrizeDraw.DRAW_OPEN && d.totalEntered == 0 && t >= d.endsAt)
            || (d.state == LibPrizeDraw.DRAW_SETTLED && t >= v.claimsCloseAt);
    }

    /// @notice Draw `drawId`'s committed-secret roll: the keeper's `commitment` (0: none, the draw rolls from the
    ///         block hash alone), the block hash kept for it (`anchor`, 0: not kept) and when it may settle
    ///         without the secret (`revealBy`, 0 without a commitment).
    function prizeDrawSecretOf(uint256 drawId) external view returns (bytes32 commitment, bytes32 anchor, uint64 revealBy) {
        LibPrizeDraw.Draw storage d = LibPrizeDraw.draw(drawId);
        LibPrizeDraw.Storage storage st = LibPrizeDraw.s();
        commitment = st.secretHash[drawId];
        anchor = st.anchor[drawId];
        if (commitment != bytes32(0)) revealBy = LibPrizeDraw.revealBy(d);
    }

    /// @notice Draw `drawId`'s prize lines.
    function prizeDrawPrizes(uint256 drawId) external view returns (PrizeDrawPrizeView[] memory out) {
        LibPrizeDraw.Prize[] storage ps = LibPrizeDraw.s().draws[drawId].prizes;
        out = new PrizeDrawPrizeView[](ps.length);
        for (uint256 i; i < ps.length; ++i) {
            out[i] = PrizeDrawPrizeView({
                index: i,
                id: ps[i].id,
                amountEach: ps[i].amountEach,
                units: ps[i].units,
                claimed: ps[i].claimed,
                currency: LibLedger.isCurrency(ps[i].id)
            });
        }
    }

    /// @notice A Send ID's Prize Tickets: held, earned today against the cap, and all time.
    function prizeDrawTicketsOf(uint256 account) external view returns (PrizeDrawTicketsView memory v) {
        LibPrizeDraw.Storage storage st = LibPrizeDraw.s();
        v.account = account;
        v.balance = st.tickets[account];
        v.earnedToday = st.earnedOn[account][LibPrizeDraw.day(block.timestamp)];
        v.dailyCap = LibPrizeDraw.dailyCap();
        v.earned = st.earned[account];
        v.granted = st.granted[account];
        v.entered = st.enteredAll[account];
    }

    /// @notice Tickets `account` entered into draw `drawId`.
    function prizeDrawEnteredBy(uint256 drawId, uint256 account) external view returns (uint256) {
        return LibPrizeDraw.s().draws[drawId].entered[account];
    }

    /// @notice The winning ticket and Send ID of unit `unit` of line `prize`, and whether it is claimed (0s before
    ///         the settle).
    function prizeDrawWinnerOf(uint256 drawId, uint256 prize, uint256 unit)
        external
        view
        returns (uint256 ticket, uint256 account, bool claimed)
    {
        LibPrizeDraw.Draw storage d = LibPrizeDraw.s().draws[drawId];
        if (prize >= d.prizes.length || unit >= d.prizes[prize].units) return (0, 0, false);
        account = LibPrizeDraw.winnerOf(d, drawId, prize, unit);
        if (account != 0) ticket = LibPrizeDraw.winningTicket(d, drawId, prize, unit);
        claimed = LibPrizeDraw.isClaimed(d, prize, unit);
    }

    /// @notice Every prize unit `account` won in draw `drawId` (empty before the settle).
    function prizeDrawWinsOf(uint256 drawId, uint256 account) external view returns (PrizeDrawWin[] memory wins) {
        LibPrizeDraw.Draw storage d = LibPrizeDraw.s().draws[drawId];
        if (account == 0 || (d.state != LibPrizeDraw.DRAW_SETTLED && d.state != LibPrizeDraw.DRAW_CLOSED)) return wins;
        PrizeDrawWin[] memory all = new PrizeDrawWin[](d.totalUnits);
        uint256 n;
        for (uint256 p; p < d.prizes.length; ++p) {
            LibPrizeDraw.Prize storage pr = d.prizes[p];
            for (uint256 u; u < pr.units; ++u) {
                if (LibPrizeDraw.winnerOf(d, drawId, p, u) != account) continue;
                all[n++] = PrizeDrawWin({
                    prize: p,
                    unit: u,
                    id: pr.id,
                    amount: pr.amountEach,
                    claimed: LibPrizeDraw.isClaimed(d, p, u),
                    currency: LibLedger.isCurrency(pr.id)
                });
            }
        }
        wins = new PrizeDrawWin[](n);
        for (uint256 i; i < n; ++i) wins[i] = all[i];
    }

    /// @notice Draw `drawId`'s entries from `from` (at most 200): each Send ID and its first ticket; an entry runs
    ///         to the next one's first ticket (the last to `totalEntered`).
    function prizeDrawEntries(uint256 drawId, uint256 from, uint256 count)
        external
        view
        returns (uint256[] memory accounts, uint256[] memory starts, uint256 total)
    {
        LibPrizeDraw.Entry[] storage es = LibPrizeDraw.s().draws[drawId].entries;
        total = es.length;
        if (from >= total) return (accounts, starts, total);
        uint256 n = total - from;
        if (n > count) n = count;
        if (n > MAX_PAGE) n = MAX_PAGE;
        accounts = new uint256[](n);
        starts = new uint256[](n);
        for (uint256 i; i < n; ++i) {
            accounts[i] = es[from + i].account;
            starts[i] = es[from + i].start;
        }
    }

    function prizeDrawConfig() external view returns (PrizeDrawConfigView memory v) {
        LibPrizeDraw.Storage storage st = LibPrizeDraw.s();
        v.dailyEarnCap = LibPrizeDraw.dailyCap();
        v.maxEarnPerCall = LibPrizeDraw.MAX_EARN_PER_CALL;
        v.maxGrantEach = LibPrizeDraw.MAX_GRANT_EACH;
        v.maxGrantBatch = LibPrizeDraw.MAX_GRANT_BATCH;
        v.grantDayBudget = LibPrizeDraw.GRANT_DAY_BUDGET;
        v.grantedToday = st.grantedOn[LibPrizeDraw.day(block.timestamp)];
        v.maxPrizeLines = LibPrizeDraw.MAX_PRIZE_LINES;
        v.maxUnitsPerLine = LibPrizeDraw.MAX_UNITS_PER_LINE;
        v.maxUnits = LibPrizeDraw.MAX_UNITS;
        v.minWindow = LibPrizeDraw.MIN_WINDOW;
        v.maxWindow = LibPrizeDraw.MAX_WINDOW;
        v.maxLead = LibPrizeDraw.MAX_LEAD;
        v.minClaimWindow = LibPrizeDraw.MIN_CLAIM_WINDOW;
        v.maxClaimWindow = LibPrizeDraw.MAX_CLAIM_WINDOW;
        v.maxClaimBatch = LibPrizeDraw.MAX_CLAIM_BATCH;
        v.count = st.count;
        v.escrow = LibPrizeDraw.escrow();
    }

    /// @notice What the open draws owe of ledger id `id` from the escrow, and what the escrow holds.
    function prizeDrawBooked(uint256 id) external view returns (uint256 booked, uint256 held) {
        return (LibPrizeDraw.s().booked[id], LibLedger.balanceOf(LibPrizeDraw.escrow(), id));
    }
}
