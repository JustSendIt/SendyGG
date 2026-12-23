// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibRhAccounts, RH_FLAG_ADULT} from "../sendrh/libraries/LibRhAccounts.sol";
import "./libraries/LibStakes.sol";

/**
 * @title StakesFacet
 * @notice Sports stakes (contracts/sports/STAKES.md). The game server (an rhAccounts operator) opens a pot for a party
 *         on the stake its host picked; each player locks the stake in from their own wallet (never relayed); the
 *         server starts the pot with the match and posts who won. Refunds never wait on a pause: the server calls a
 *         pot off (a host who left, a match that never started), and anyone refunds one whose time ran out. Nor does
 *         a result: the server settles a started pot in a pause too, and has SETTLE_GRACE after the match's end
 *         before the refund opens to anyone, so a result that lands late is not undone by the loser.
 */
contract StakesFacet is Guarded, IStakesEvents {
    bytes32 private constant MODULE = LibStakes.MODULE;

    // ------------------------------------------------------------------
    // the game server
    // ------------------------------------------------------------------

    /// @notice Opens a pot: each of up to `seats` players stakes `amount` of `currency` (1 ETH, 2 SEND) within
    ///         `lockFor` seconds. Practice chains only.
    function stakesOpen(uint8 currency, uint128 amount, uint8 seats, uint32 lockFor)
        external
        whenNotPaused(MODULE)
        nonReentrant(MODULE)
        returns (uint256 id)
    {
        LibStakes.practiceOnly();
        LibRhAccounts.requireOperator();
        LibStakes.Storage storage st = LibStakes.s();
        StakesConfig memory c = st.config;
        uint128 cap = currency == LibLedger.ETH ? c.maxEth : currency == LibLedger.SEND ? c.maxSend : 0;
        if (amount == 0 || amount > cap || seats < LibStakes.MIN_SEATS || seats > c.maxSeats) revert StakesBadTerms();
        if (lockFor < LibStakes.MIN_WINDOW || lockFor > c.maxLock) revert StakesBadTerms();
        id = ++st.count;
        StakesPot storage p = st.pots[id];
        p.currency = currency;
        p.state = LibStakes.OPEN;
        p.seats = seats;
        p.amount = amount;
        p.lockBy = uint64(block.timestamp + lockFor);
        emit StakesOpened(id, currency, amount, seats, p.lockBy);
    }

    /// @notice Names the Send IDs that may lock into open pot `id` (the party it was opened for). Once any is
    ///         named, `stakesLock` seats only named ones; a pot with none named seats any adult Send ID, first
    ///         come. Naming more later adds to the list (a player who joined the party). A stranger already
    ///         seated is not moved by this: `stakesRelease` pays them back.
    function stakesInvite(uint256 id, uint256[] calldata accounts) external nonReentrant(MODULE) {
        LibStakes.practiceOnly();
        LibRhAccounts.requireOperator();
        StakesPot storage p = LibStakes.pot(id);
        if (p.state != LibStakes.OPEN) revert StakesNotOpen(id);
        LibStakes.Storage storage st = LibStakes.s();
        uint256 added;
        for (uint256 i; i < accounts.length; ++i) {
            if (accounts[i] == 0 || st.invited[id][accounts[i]]) continue;
            st.invited[id][accounts[i]] = true;
            ++added;
        }
        if (added == 0) revert StakesBadTerms();
        st.invitedCount[id] += added;
        emit StakesInvited(id, accounts);
    }

    /// @notice A player who left the party before the match: their stake goes back to the wallet it came from.
    function stakesRelease(uint256 id, uint256 account) external nonReentrant(MODULE) {
        LibRhAccounts.requireOperator();
        StakesPot storage p = LibStakes.pot(id);
        if (p.state != LibStakes.OPEN) revert StakesNotOpen(id);
        uint256 seat = LibStakes.s().seatOf[id][account];
        if (seat == 0) revert StakesNotIn(id, account);
        (, address wallet) = LibStakes.release(id, seat - 1);
        emit StakesReleased(id, account, wallet, p.amount);
    }

    /// @notice The match starts: locking closes, and it has `playFor` seconds (and SETTLE_GRACE after them) to be
    ///         settled before anyone may refund it.
    function stakesStart(uint256 id, uint32 playFor) external whenNotPaused(MODULE) nonReentrant(MODULE) {
        LibRhAccounts.requireOperator();
        StakesPot storage p = LibStakes.pot(id);
        if (p.state != LibStakes.OPEN) revert StakesNotOpen(id);
        if (p.accounts.length < LibStakes.MIN_SEATS) revert StakesTooFew(id, p.accounts.length);
        if (playFor < LibStakes.MIN_WINDOW || playFor > LibStakes.s().config.maxPlay) revert StakesBadTerms();
        p.state = LibStakes.STARTED;
        p.endBy = uint64(block.timestamp + playFor);
        emit StakesStarted(id, p.accounts.length, p.endBy);
    }

    /// @notice The result: the pot split evenly between `winners` (Send IDs that locked in, each once): the winner,
    ///         a winning team, or everyone in a tie. The split's remainder goes to the first of them.
    /// @dev Open while the module is paused (the audit of 2026-12-08): a pause stops new pots, locking and starts,
    ///      never the payout of a match already played; held by a pause, the result waited while `stakesRefund`
    ///      (never paused) let the loser take their stake back.
    function stakesSettle(uint256 id, uint256[] calldata winners) external nonReentrant(MODULE) {
        LibRhAccounts.requireOperator();
        LibStakes.Storage storage st = LibStakes.s();
        StakesPot storage p = LibStakes.pot(id);
        if (p.state != LibStakes.STARTED) revert StakesNotStarted(id);
        uint256 n = winners.length;
        if (n == 0 || n > p.accounts.length) revert StakesBadWinners();
        uint256 total = uint256(p.amount) * p.accounts.length;
        uint256 share = total / n;
        uint256 seen; // a bit per seat: nobody is paid twice
        address escrow = LibStakes.escrow();
        for (uint256 i; i < n; ++i) {
            uint256 seat = st.seatOf[id][winners[i]];
            if (seat == 0 || seen & (1 << seat) != 0) revert StakesBadWinners();
            seen |= 1 << seat;
            LibLedger.move(escrow, p.payers[seat - 1], p.currency, i == 0 ? share + (total - share * n) : share);
        }
        for (uint256 i; i < p.accounts.length; ++i) delete st.seatOf[id][p.accounts[i]];
        st.held[p.currency] -= total;
        p.state = LibStakes.SETTLED;
        emit StakesSettled(id, winners, share);
    }

    /// @notice The server calls a pot off before it is settled (the host left, the match never started, the
    ///         party broke up): every stake goes back.
    function stakesCancel(uint256 id) external nonReentrant(MODULE) {
        LibRhAccounts.requireOperator();
        StakesPot storage p = LibStakes.pot(id);
        if (p.state != LibStakes.OPEN && p.state != LibStakes.STARTED) revert StakesNotOpen(id);
        LibStakes.refundAll(id, 1);
    }

    // ------------------------------------------------------------------
    // players, and anyone
    // ------------------------------------------------------------------

    /// @notice Locks the caller's Send ID into pot `id` with the pot's stake, from the calling wallet: ETH sent with
    ///         the call (exactly the stake), or else the wallet's ledger ETH or SEND. Wallets only (never relayed);
    ///         the Send ID must be active and 18 or older.
    function stakesLock(uint256 id) external payable whenNotPaused(MODULE) nonReentrant(MODULE) {
        LibStakes.practiceOnly();
        uint256 account = LibRhAccounts.walletActor();
        LibRhAccounts.requireActive(account);
        if (LibRhAccounts.s().accounts[account].flags & RH_FLAG_ADULT == 0) revert StakesNotAdult(account);
        LibStakes.Storage storage st = LibStakes.s();
        StakesPot storage p = LibStakes.pot(id);
        if (p.state != LibStakes.OPEN) revert StakesNotOpen(id);
        if (block.timestamp > p.lockBy) revert StakesLockingOver(id, p.lockBy);
        if (st.seatOf[id][account] != 0) revert StakesAlreadyIn(id, account);
        if (st.invitedCount[id] != 0 && !st.invited[id][account]) revert StakesNotInvited(id, account);
        if (p.accounts.length >= p.seats) revert StakesFull(id);
        if (msg.value != 0) {
            if (p.currency != LibLedger.ETH || msg.value != p.amount) revert StakesWrongValue(msg.value, p.currency == LibLedger.ETH ? p.amount : 0);
            LibLedger.wrapValue();
        }
        LibLedger.move(msg.sender, LibStakes.escrow(), p.currency, p.amount);
        p.accounts.push(account);
        p.payers.push(msg.sender);
        st.seatOf[id][account] = p.accounts.length;
        st.held[p.currency] += p.amount;
        emit StakesLocked(id, account, msg.sender);
    }

    /// @notice Anyone may refund a pot whose time ran out: never started by its lock deadline, or never settled
    ///         SETTLE_GRACE (30 minutes) after its end. Every stake goes back to the wallet it came from.
    function stakesRefund(uint256 id) external nonReentrant(MODULE) {
        StakesPot storage p = LibStakes.pot(id);
        if (p.state == LibStakes.OPEN) {
            if (block.timestamp <= p.lockBy) revert StakesNotOver(id, p.lockBy);
        } else if (p.state == LibStakes.STARTED) {
            uint64 open = p.endBy + LibStakes.SETTLE_GRACE;
            if (block.timestamp <= open) revert StakesNotOver(id, open);
        } else revert StakesNotOpen(id);
        LibStakes.refundAll(id, 2);
    }
}
