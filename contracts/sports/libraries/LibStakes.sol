// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../../ledger/LibLedger.sol";

error StakesAlreadyInitialized();
error StakesPracticeOnly(uint256 chainId);
error StakesBadConfig();
error StakesBadTerms();
error StakesNoPot(uint256 id);
error StakesNotOpen(uint256 id);
error StakesNotStarted(uint256 id);
error StakesLockingOver(uint256 id, uint64 lockBy);
error StakesFull(uint256 id);
error StakesAlreadyIn(uint256 id, uint256 account);
error StakesNotIn(uint256 id, uint256 account);
error StakesNotAdult(uint256 account);
error StakesWrongValue(uint256 sent, uint256 wanted);
error StakesTooFew(uint256 id, uint256 locked);
error StakesNotOver(uint256 id, uint64 at);
error StakesBadWinners();
/// @notice The game server named who may lock into this pot (its party), and this Send ID is not one of them.
error StakesNotInvited(uint256 id, uint256 account);

/// @notice One pot: the stake a party's players lock before their match, held in the module's keyless escrow.
struct StakesPot {
    uint8 currency; // the ledger's id: 1 ETH, 2 SEND
    uint8 state; // LibStakes.OPEN, STARTED, SETTLED, REFUNDED
    uint8 seats; // at most this many players lock in
    uint64 lockBy; // locking closes then; a pot not started by then may be refunded by anyone
    uint64 endBy; // set at the start: a match not settled SETTLE_GRACE after it may be refunded by anyone
    uint128 amount; // each player's stake
    uint256[] accounts; // the Send IDs that locked in, in order
    address[] payers; // the wallet each one paid from: its refund or winnings go back to it
}

/// @notice The owner's limits for new pots.
struct StakesConfig {
    uint128 maxSend; // the most SEND (wei) one player may stake
    uint128 maxEth; // the most ETH (wei) one player may stake
    uint8 maxSeats; // the most players in one pot
    uint32 maxLock; // the longest a pot stays open for locking (seconds)
    uint32 maxPlay; // the longest a started match may run before anyone can refund it (seconds)
}

interface IStakesEvents {
    event StakesConfigSet(uint128 maxSend, uint128 maxEth, uint8 maxSeats, uint32 maxLock, uint32 maxPlay);
    event StakesOpened(uint256 indexed id, uint8 currency, uint128 amount, uint8 seats, uint64 lockBy);
    event StakesLocked(uint256 indexed id, uint256 indexed account, address wallet);
    event StakesReleased(uint256 indexed id, uint256 indexed account, address wallet, uint256 amount);
    event StakesStarted(uint256 indexed id, uint256 players, uint64 endBy);
    event StakesSettled(uint256 indexed id, uint256[] winners, uint256 share);
    /// @param why 1: the game server called it off (a host who left, a match that never started); 2: it timed out
    event StakesRefunded(uint256 indexed id, uint8 why);
    event StakesInvited(uint256 indexed id, uint256[] accounts);
}

/**
 * @title LibStakes
 * @notice Sports stakes (contracts/sports/STAKES.md): the players of a Send Sports party each lock the same stake in
 *         ETH or SEND before their match; the game server, which runs the match, posts who won and the pot goes to
 *         them (a tie splits it, a team splits its share). Everything is in the module's keyless escrow on the
 *         ledger, never in a wallet anyone holds. Practice chains only: on any other chain every new pot is refused.
 */
library LibStakes {
    bytes32 internal constant STORAGE_POSITION = 0x2af82b51b547fff5d1ce73836bda964cb7889fa92b48dde04107fa3c6c168b00;
    bytes32 internal constant MODULE = "sports.stakes";

    uint8 internal constant OPEN = 1;
    uint8 internal constant STARTED = 2;
    uint8 internal constant SETTLED = 3;
    uint8 internal constant REFUNDED = 4;

    uint8 internal constant MIN_SEATS = 2;
    uint8 internal constant MAX_SEATS_CAP = 32;
    uint32 internal constant MIN_WINDOW = 1 minutes;
    uint32 internal constant MAX_WINDOW_CAP = 1 days;
    /// @dev How long after a started match's `endBy` the game server may still post its result before anyone may
    ///      refund the pot (the audit of 2026-12-08): a settle that lands a little late (a restart, a busy server)
    ///      must not hand the loser a refund. The server can still call the pot off at any time.
    uint32 internal constant SETTLE_GRACE = 30 minutes;

    uint128 internal constant DEFAULT_MAX_SEND = 10_000 ether;
    uint128 internal constant DEFAULT_MAX_ETH = 0.05 ether;
    uint8 internal constant DEFAULT_MAX_SEATS = 22;
    uint32 internal constant DEFAULT_MAX_LOCK = 1 hours;
    uint32 internal constant DEFAULT_MAX_PLAY = 2 hours;

    /// @dev The chains stakes run on: the practice chain (play money) and Robinhood Chain Testnet. Real money is
    ///      never staked here: Robinhood Chain (4663) or any other chain needs a code change, which needs the
    ///      owner's explicit OK after a legal check.
    uint256 internal constant PRACTICE_CHAIN = 31337;
    uint256 internal constant TESTNET_CHAIN = 46630;

    /// @custom:storage-location erc7201:send.sports.stakes
    struct Storage {
        bool initialized;
        StakesConfig config;
        uint256 count;
        mapping(uint256 => StakesPot) pots;
        mapping(uint256 => mapping(uint256 => uint256)) seatOf; // pot => account => its index + 1 (0: not in)
        mapping(uint8 => uint256) held; // currency => what open and started pots hold
        // appended 2026-12 (the audit of 2026-12-08): the party the game server named for a pot. While a pot has
        // none (invitedCount 0), any adult Send ID may lock in, as before.
        mapping(uint256 => uint256) invitedCount; // pot => how many Send IDs the server named
        mapping(uint256 => mapping(uint256 => bool)) invited; // pot => account => named
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    function practiceOnly() internal view {
        if (block.chainid != PRACTICE_CHAIN && block.chainid != TESTNET_CHAIN) revert StakesPracticeOnly(block.chainid);
    }

    function escrow() internal pure returns (address) {
        return LibLedger.escrow(MODULE);
    }

    function pot(uint256 id) internal view returns (StakesPot storage p) {
        Storage storage st = s();
        if (id == 0 || id > st.count) revert StakesNoPot(id);
        p = st.pots[id];
    }

    /// @notice Takes seat `i` out of pot `id` (the last seat moves into its place) and pays its stake back.
    function release(uint256 id, uint256 i) internal returns (uint256 account, address wallet) {
        Storage storage st = s();
        StakesPot storage p = st.pots[id];
        uint256 last = p.accounts.length - 1;
        account = p.accounts[i];
        wallet = p.payers[i];
        delete st.seatOf[id][account];
        if (i != last) {
            p.accounts[i] = p.accounts[last];
            p.payers[i] = p.payers[last];
            st.seatOf[id][p.accounts[i]] = i + 1;
        }
        p.accounts.pop();
        p.payers.pop();
        st.held[p.currency] -= p.amount;
        LibLedger.move(escrow(), wallet, p.currency, p.amount);
    }

    /// @notice Every seat's stake back to the wallet it came from; the pot is over.
    function refundAll(uint256 id, uint8 why) internal {
        Storage storage st = s();
        StakesPot storage p = st.pots[id];
        uint256 n = p.accounts.length;
        for (uint256 i; i < n; ++i) {
            delete st.seatOf[id][p.accounts[i]];
            LibLedger.move(escrow(), p.payers[i], p.currency, p.amount);
        }
        st.held[p.currency] -= uint256(p.amount) * n;
        p.state = REFUNDED;
        emit IStakesEvents.StakesRefunded(id, why);
    }
}
