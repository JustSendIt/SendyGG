// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../../ledger/LibLedger.sol";
import {LibSendMath} from "../../farms/libraries/LibSendMath.sol";
import {LibRhCalls} from "../../sendrh/libraries/LibRhCalls.sol";

/// @notice One AirDrop Party as the game shows it.
struct PartyView {
    uint256 id;
    uint256 host; // the host's Send ID
    uint256 community; // the community it is thrown in the name of (0 = the host's own)
    address funder; // the wallet that paid: what is left goes back here
    uint256 total; // SEND put in
    uint256 dropAmount; // SEND in each drop (total / drops, rounded down)
    uint32 drops;
    uint32 taken; // drops collected so far
    uint32 perPlayer; // the most drops one Send ID may collect
    uint64 startsAt;
    uint64 endsAt; // drops fall from startsAt to endsAt
    uint64 closesAt; // endsAt + the grace for drops still on the ground; closable from then on
    uint8 state; // PARTY_OPEN, PARTY_CANCELLED or PARTY_CLOSED
    uint256 refunded; // what went back to the funder (cancelled or closed)
    bool running; // collections are taken now (open, started, before closesAt)
}

/// @notice A Send ID's in-game wallet: what it collected and has not redeemed, and what that is worth.
struct PartyWalletView {
    uint256 account;
    uint256 amount; // SEND collected, held for the account in the module's escrow
    uint256 valueWeth; // its worth at the price pair's credited average (0 when there is no price)
    uint256 floorWeth; // what it must be worth before it can be redeemed
    bool priced; // a fresh, credited price exists
    uint8 priceReason; // PRICE_* (PRICE_OK when priced)
    bool canRedeem; // priced and worth at least the floor; or no usable price and it has waited REDEEM_ESCAPE
    uint256 priceAt; // when the price was observed
}

/// @notice The price the redeem floor is checked against.
struct PartyPriceView {
    address pair; // the SEND/WETH v2 pair (rhCalls observes it)
    bool ok;
    uint8 reason; // PRICE_*
    uint256 price; // WETH per SEND, UQ112x112: the newest observation's credited average
    uint256 at; // when that observation was recorded
    uint256 poolValue; // wei of WETH, both sides, at that observation
    uint256 maxAge; // the oldest an observation may be
}

struct PartyConfigView {
    uint32 minDrops;
    uint32 maxDrops;
    uint32 minDuration;
    uint32 maxDuration;
    uint32 grace;
    uint32 maxLead;
    uint32 maxOpen;
    uint32 batchMax;
    uint256 minDrop; // the smallest drop, in SEND wei
    uint256 redeemFloor; // wei of WETH a wallet must be worth before it redeems
    uint32 maxPriceAge;
    address pricePair;
    address escrow;
    uint256 openCount;
}

error PartyAlreadyInitialized();
error PartyZeroAddress();
/// @notice A party splits into between `min` and `max` drops.
error PartyBadDrops(uint256 drops, uint256 min, uint256 max);
/// @notice Drops fall for between `min` and `max` seconds.
error PartyBadDuration(uint256 duration, uint256 min, uint256 max);
/// @notice A party starts now or within the owner's lead time.
error PartyBadStart(uint64 startsAt, uint64 earliest, uint64 latest);
/// @notice Each drop must hold at least the owner's minimum.
error PartyDropTooSmall(uint256 dropAmount, uint256 minDrop);
/// @notice The per-player cap is between 1 and the number of drops.
error PartyBadPerPlayer(uint256 perPlayer, uint256 drops);
/// @notice A host throws one party at a time: this one is still open.
error PartyHostBusy(uint256 account, uint256 openParty);
/// @notice Only a community's founder (or, for the site's own communities, a moderator) hosts in its name.
error PartyNotFounder(uint256 account, uint256 community);
/// @notice A community hosts once it is live (or official).
error PartyCommunityNotLive(uint256 community);
error PartyNoSuchParty(uint256 id);
error PartyNotOpen(uint256 id);
error PartyNotHost(uint256 id, uint256 account);
/// @notice A party that has started can no longer be cancelled: its drops are falling.
error PartyAlreadyStarted(uint256 id, uint64 startsAt);
/// @notice A party closes once its drops have had their grace on the ground (or all were collected).
error PartyNotOver(uint256 id, uint64 closesAt);
/// @notice Collections are taken from the start until the grace after the end.
error PartyNotRunning(uint256 id, uint64 startsAt, uint64 closesAt);
error PartyBatchTooLarge(uint256 size, uint256 max);
error PartyLengthMismatch(uint256 accounts, uint256 drops);
error PartyNothingToRedeem(uint256 account);
/// @notice The wallet is worth less than the owner's floor: keep collecting.
error PartyBelowFloor(uint256 account, uint256 valueWeth, uint256 floorWeth);
/// @notice There is no fresh, credited price to check the floor against (PRICE_* reason).
error PartyNoPrice(uint8 reason);
error PartyBadConfig();
/// @notice The price pair must be an rhCalls-registered v2 pair of $SEND against WETH.
error PartyBadPricePair(address pair);
/// @notice At most this many parties are open at once (and none of them can make room: see LibParty.closable).
error PartyTooManyOpen(uint256 max);
/// @notice At most this many open parties may be waiting to start. A party that starts now still gets a slot.
error PartyTooManyScheduled(uint256 max);
error PartyNothingToSweep();
/// @notice The start fee rate the owner asked for is above the cap (basis points).
error PartyFeeTooHigh(uint256 bps, uint256 max);

/// @notice Events of the AirDrop Party module.
interface IPartyEvents {
    event PartyStarted(
        uint256 indexed id,
        uint256 indexed host,
        uint256 indexed community,
        address funder,
        uint256 total,
        uint32 drops,
        uint256 dropAmount,
        uint32 perPlayer,
        uint64 startsAt,
        uint64 endsAt
    );
    event PartyCollected(uint256 indexed id, uint256 indexed account, uint32 drop, uint256 amount);
    /// @notice A collection the operator sent that was not credited (COLLECT_* reason): the batch went on.
    event PartyCollectSkipped(uint256 indexed id, uint256 indexed account, uint32 drop, uint8 reason);
    event PartyCancelled(uint256 indexed id, uint256 refund);
    event PartyClosed(uint256 indexed id, uint32 taken, uint256 refund);
    event PartyRedeemed(uint256 indexed account, address indexed wallet, uint256 amount, uint256 valueWeth);
    event PartyConfigSet(uint32 maxDrops, uint32 maxDuration, uint256 minDrop, uint256 redeemFloor, uint32 maxPriceAge);
    event PartyPricePairSet(address indexed pair);
    event PartyStrandedSwept(address indexed to, uint256 amount);
    /// @notice The owner set the start fee rate, in basis points of a party's SEND.
    event PartyStartFeeSet(uint256 bps);
    /// @notice What the host paid to start party `id`: `fee` SEND, `bps` basis points of the party's total, taken
    ///         once, at the start, through LibFees (`FeeCollected` names where it went). Never refunded, whatever
    ///         becomes of the party.
    event PartyStartFeePaid(uint256 indexed id, address indexed payer, uint256 fee, uint256 bps);
}

/**
 * @title LibParty
 * @notice State of the AirDrop Party module (`party`, contracts/party/PARTY.md). A host puts ledger SEND into
 *         a party; it splits into equal drops that the game server lets fall into Sendy's Universe over the
 *         party's time. A drop a player reaches is credited by the server (an rhAccounts operator) to that
 *         player's Send ID here: its in-game wallet, which no key holds. Once the wallet is worth the
 *         owner's floor in WETH, at the credited average of the SEND/WETH pair rhCalls observes, any wallet
 *         linked to the Send ID redeems it as ledger SEND. Whatever is not collected goes back to the funder.
 * @dev    The escrow (`escrow()`) holds `held + owed`: `held` is Σ (total − dropAmount·taken) over open
 *         parties, `owed` is Σ of the Send IDs' wallets. Nothing here calls out of the diamond: the price is
 *         read from rhCalls' observation ring (shared storage, read only), and every move is a ledger move.
 */
library LibParty {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.party")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0x927f638e1efcf4ba7045ebfe3d305b777031da3dc5a7009ef7ee8876cf319c00;

    /// @dev Pause key (and reentrancy lock) of the module.
    bytes32 internal constant MODULE = "party";

    uint8 internal constant PARTY_OPEN = 1;
    uint8 internal constant PARTY_CANCELLED = 2;
    uint8 internal constant PARTY_CLOSED = 3;

    // why a collection was skipped
    uint8 internal constant COLLECT_TAKEN = 1; // the drop was already collected, or is out of range
    uint8 internal constant COLLECT_CAP = 2; // the Send ID has its per-player share of this party
    uint8 internal constant COLLECT_HOST = 3; // the host's own party
    uint8 internal constant COLLECT_NO_ACCOUNT = 4; // no such Send ID
    uint8 internal constant COLLECT_READ_ONLY = 5; // the Send ID is under a read-only sanction

    // why there is no price
    uint8 internal constant PRICE_OK = 0;
    uint8 internal constant PRICE_NO_PAIR = 1; // the owner has not named the price pair
    uint8 internal constant PRICE_UNOBSERVED = 2; // rhCalls has not observed it twice yet
    uint8 internal constant PRICE_NOT_CREDITED = 3; // its newest interval is not creditable (no hour of prices, a spike, a long gap)
    uint8 internal constant PRICE_STALE = 4; // its newest observation is older than maxPriceAge
    uint8 internal constant PRICE_THIN = 5; // the pool is below rhCalls' liquidity floor

    uint32 internal constant MIN_DROPS = 5;
    uint32 internal constant MAX_DROPS_CAP = 1000;
    uint32 internal constant MIN_DURATION = 5 minutes;
    uint32 internal constant MAX_DURATION_CAP = 1 days;
    /// @dev Drops that landed may still be collected this long after the party's end.
    uint32 internal constant GRACE = 15 minutes;
    /// @dev A party may be set to start at most this far ahead.
    uint32 internal constant MAX_LEAD = 1 days;
    /// @dev Open parties at once: the game server reads them all every few seconds.
    uint32 internal constant MAX_OPEN = 64;
    /// @dev Collections in one operator call.
    uint32 internal constant BATCH_MAX = 64;
    uint32 internal constant MAX_PRICE_AGE_CAP = 1 days;
    /// @dev The way out with no price (the audit of 2026-12-08): a wallet whose SEND has waited this long redeems
    ///      without the price and the floor while there is no usable price (no pair named, a keeper that stopped,
    ///      a thin pool), so a price that never comes back cannot hold collected SEND for good. With a usable
    ///      price the floor stands, however long the wallet waited.
    uint32 internal constant REDEEM_ESCAPE = 14 days;
    /// @dev Starting a party costs a share of the SEND the host puts into it (the owner, 2026-12-08: 1%), on top
    ///      of that SEND, taken once at the start through LibFees and never refunded. The owner sets the rate in
    ///      basis points; it starts at DEFAULT_START_FEE_BPS and can never pass MAX_START_FEE_BPS (5%), since a
    ///      host signs `partyStart` without naming the fee.
    uint16 internal constant DEFAULT_START_FEE_BPS = 100;
    uint16 internal constant MAX_START_FEE_BPS = 500;
    uint256 internal constant BPS = 10_000;
    /// @dev The fee's tag in LibFees' `FeeCollected`.
    bytes32 internal constant FEE_START = "party.start";
    /// @dev The open list is full and a host wants in (the audit of 2026-12-08: 64 throwaway hosts held every
    ///      slot for nothing): a party that started this long ago with not one drop collected makes room. It
    ///      closes, all of it back to its funder, as any close pays. Only then: while the list has room nobody's
    ///      quiet party is touched, and a party set for later, or one with a single drop collected, never is.
    uint32 internal constant IDLE_CLOSE = 30 minutes;
    /// @dev Open parties that have not started yet, at most. A party set for later holds its slot for up to
    ///      MAX_LEAD with nothing to collect and is never displaced, so such parties may take half the list;
    ///      the other half is for parties whose drops are falling.
    uint32 internal constant MAX_SCHEDULED = MAX_OPEN / 2;

    uint32 internal constant DEFAULT_MAX_DROPS = 500;
    uint32 internal constant DEFAULT_MAX_DURATION = 2 hours;
    uint96 internal constant DEFAULT_MIN_DROP = 1e18; // 1 SEND
    uint96 internal constant DEFAULT_REDEEM_FLOOR = 0.0037 ether; // $10 at $2,700 per ETH, as rhCalls' $1 and $20 floors
    uint32 internal constant DEFAULT_MAX_PRICE_AGE = 3 hours;

    struct Party {
        // slot 0
        uint64 host;
        uint64 community;
        uint32 drops;
        uint32 taken;
        uint32 perPlayer;
        uint8 state;
        // slot 1
        address funder;
        uint64 startsAt;
        // slot 2
        uint64 endsAt;
        // slots 3-5
        uint256 total;
        uint256 dropAmount;
        uint256 refunded;
        mapping(uint256 => uint256) takenBits; // word => a bit per drop
        mapping(uint256 => uint32) collectedBy; // account => drops it collected
    }

    /// @custom:storage-location erc7201:send.party
    struct Storage {
        bool initialized;
        uint32 maxDrops;
        uint32 maxDuration;
        uint32 maxPriceAge;
        uint96 minDrop;
        uint96 redeemFloor;
        address pricePair;
        uint256 count;
        uint256 held; // Σ (total − dropAmount·taken) over open parties
        uint256 owed; // Σ balance
        uint256 redeemed; // all time
        uint256 collected; // all time, SEND credited to wallets
        mapping(uint256 => Party) parties;
        uint256[] open; // ids of open parties
        mapping(uint256 => uint256) openSlot; // id => index in `open` + 1
        mapping(uint256 => uint256) hostOpen; // host account => its open party
        mapping(uint256 => uint256) balance; // account => SEND collected and not redeemed
        // appended 2026-12 (the audit of 2026-12-08); nothing above moved
        mapping(uint256 => uint64) waitingSince; // account => when its unredeemed balance began (0: before this field)
        bool startFeeChosen; // the owner set `startFeeBps` (a 0 is then a real 0, not "the default")
        uint16 startFeeBps; // what starting a party costs, in basis points of its SEND
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    /// @notice The keyless account the module keeps its SEND in.
    function escrow() internal pure returns (address) {
        return LibLedger.escrow(MODULE);
    }

    function party(uint256 id) internal view returns (Party storage p) {
        p = s().parties[id];
        if (p.state == 0) revert PartyNoSuchParty(id);
    }

    function closesAt(Party storage p) internal view returns (uint64) {
        return p.endsAt + GRACE;
    }

    /// @notice Whether the open list holds all it may.
    function listFull() internal view returns (bool) {
        return s().open.length >= MAX_OPEN;
    }

    /// @notice Whether open party `p` may be closed now: its drops have had their grace on the ground, or every
    ///         drop was collected; or, while the open list is full (`whileFull`), it started IDLE_CLOSE ago and
    ///         not one drop has been collected.
    function closable(Party storage p, bool whileFull) internal view returns (bool) {
        if (block.timestamp >= closesAt(p) || p.taken >= p.drops) return true;
        return whileFull && p.taken == 0 && block.timestamp >= uint256(p.startsAt) + IDLE_CLOSE;
    }

    function isTaken(Party storage p, uint256 drop) internal view returns (bool) {
        return p.takenBits[drop >> 8] & (uint256(1) << (drop & 0xff)) != 0;
    }

    function markTaken(Party storage p, uint256 drop) internal {
        p.takenBits[drop >> 8] |= uint256(1) << (drop & 0xff);
    }

    /// @notice What the funder gets back now: everything not credited to a wallet.
    function unpaid(Party storage p) internal view returns (uint256) {
        return p.total - p.dropAmount * p.taken - p.refunded;
    }

    function addOpen(uint256 id) internal {
        Storage storage st = s();
        if (st.open.length >= MAX_OPEN) revert PartyTooManyOpen(MAX_OPEN);
        st.open.push(id);
        st.openSlot[id] = st.open.length;
    }

    /// @notice Ends party `id` (cancelled or closed): what it still holds goes back to its funder.
    function finish(uint256 id, uint8 state) internal returns (uint256 refund) {
        Storage storage st = s();
        Party storage p = st.parties[id];
        refund = unpaid(p);
        p.state = state;
        p.refunded += refund;
        st.held -= refund;
        if (st.hostOpen[p.host] == id) delete st.hostOpen[p.host];
        uint256 slot = st.openSlot[id];
        uint256 last = st.open.length;
        if (slot != last) {
            uint256 moved = st.open[last - 1];
            st.open[slot - 1] = moved;
            st.openSlot[moved] = slot;
        }
        st.open.pop();
        delete st.openSlot[id];
        if (refund != 0) LibLedger.move(escrow(), p.funder, LibLedger.SEND, refund);
    }

    function info(uint256 id) internal view returns (PartyView memory v) {
        Party storage p = s().parties[id];
        if (p.state == 0) return v;
        v.id = id;
        v.host = p.host;
        v.community = p.community;
        v.funder = p.funder;
        v.total = p.total;
        v.dropAmount = p.dropAmount;
        v.drops = p.drops;
        v.taken = p.taken;
        v.perPlayer = p.perPlayer;
        v.startsAt = p.startsAt;
        v.endsAt = p.endsAt;
        v.closesAt = closesAt(p);
        v.state = p.state;
        v.refunded = p.refunded;
        v.running = p.state == PARTY_OPEN && block.timestamp >= p.startsAt && block.timestamp < v.closesAt;
    }

    // ------------------------------------------------------------------
    // the price
    // ------------------------------------------------------------------

    function maxPriceAge() internal view returns (uint256 v) {
        v = s().maxPriceAge;
        if (v == 0) v = DEFAULT_MAX_PRICE_AGE;
    }

    function redeemFloor() internal view returns (uint256 v) {
        v = s().redeemFloor;
        if (v == 0) v = DEFAULT_REDEEM_FLOOR;
    }

    /// @notice The start fee rate in basis points: the owner's, or DEFAULT_START_FEE_BPS (1%) until they set one.
    function startFeeBps() internal view returns (uint256) {
        Storage storage st = s();
        return st.startFeeChosen ? st.startFeeBps : DEFAULT_START_FEE_BPS;
    }

    /// @notice What starting a party of `total` SEND costs at rate `bps`, on top of `total` (rounded down).
    function startFeeOf(uint256 total, uint256 bps) internal pure returns (uint256) {
        return (total * bps) / BPS;
    }

    /// @notice When Send ID `account`'s wallet may be redeemed without a price: REDEEM_ESCAPE after its unredeemed
    ///         balance began. A balance from before this was recorded (0) has waited long enough.
    function escapeAt(uint256 account) internal view returns (uint256) {
        return uint256(s().waitingSince[account]) + REDEEM_ESCAPE;
    }

    /// @notice The price the floor is checked against: the newest observation rhCalls made of the price pair,
    ///         credited (min of its interval and hour averages, so one block cannot move it), fresh, and of a
    ///         pool past rhCalls' liquidity floor.
    function price() internal view returns (PartyPriceView memory v) {
        v.pair = s().pricePair;
        v.maxAge = maxPriceAge();
        if (v.pair == address(0)) {
            v.reason = PRICE_NO_PAIR;
            return v;
        }
        LibRhCalls.Storage storage cs = LibRhCalls.s();
        LibRhCalls.Pair storage pr = cs.pairs[v.pair];
        uint256 n = pr.count;
        if (!pr.registered || n < 2) {
            v.reason = PRICE_UNOBSERVED;
            return v;
        }
        LibRhCalls.Obs storage o = pr.ring[(n - 1) % LibRhCalls.OBS_RING];
        v.price = o.credit;
        v.at = o.t;
        v.poolValue = o.poolValue;
        if (o.flags & LibRhCalls.OBS_CREDITABLE == 0 || o.credit == 0) v.reason = PRICE_NOT_CREDITED;
        else if (block.timestamp > uint256(o.t) + v.maxAge) v.reason = PRICE_STALE;
        else if (o.poolValue < cs.minLiquidity) v.reason = PRICE_THIN;
        else v.ok = true;
    }

    /// @notice `amount` of SEND in wei of WETH at `priceX112` (WETH per SEND, UQ112x112).
    function worth(uint256 amount, uint256 priceX112) internal pure returns (uint256) {
        if (amount == 0 || priceX112 == 0) return 0;
        return LibSendMath.mulDiv(amount, priceX112, uint256(1) << 112);
    }

    function wallet(uint256 account) internal view returns (PartyWalletView memory w) {
        w.account = account;
        w.amount = s().balance[account];
        w.floorWeth = redeemFloor();
        PartyPriceView memory pv = price();
        w.priced = pv.ok;
        w.priceReason = pv.reason;
        w.priceAt = pv.at;
        if (pv.ok) {
            w.valueWeth = worth(w.amount, pv.price);
            w.canRedeem = w.amount != 0 && w.valueWeth >= w.floorWeth;
        } else {
            w.canRedeem = w.amount != 0 && block.timestamp >= escapeAt(account);
        }
    }
}
