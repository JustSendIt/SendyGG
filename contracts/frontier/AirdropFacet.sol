// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {
    LibFrAirdrop,
    IAirdropEvents,
    AirdropZeroAddress,
    AirdropZeroRoot,
    AirdropZeroAmount,
    AirdropTotalTooSmall,
    AirdropInvalidDeadline,
    AirdropClosed,
    AirdropStillOpen,
    AirdropAlreadyClaimed,
    AirdropInvalidProof,
    AirdropFundsShort,
    AirdropNotFunder,
    AirdropNothingToReclaim,
    AirdropWindowOutOfRange,
    AirdropNothingToSweep
} from "./libraries/LibFrAirdrop.sol";

/**
 * @title AirdropFacet
 * @notice SEND airdrops to a list. A funder puts SEND into a drop together
 *         with the merkle root of its (account, amount) list and a deadline.
 *         Until the deadline every listed account claims its amount once,
 *         with its proof; from the deadline on the funder takes back
 *         whatever is left. Anyone may top a drop up while it is open.
 *
 *         Pause (key `frontier.airdrop`) stops new drops and top-ups only:
 *         claims run against a deadline, and a pause must never be what
 *         makes someone miss it, so claims and reclaims stay open.
 */
contract AirdropFacet is Guarded {
    bytes32 private constant MODULE = LibFrAirdrop.MODULE;

    // ------------------------------------------------------------------
    // funders
    // ------------------------------------------------------------------

    /// @notice Puts `total` of the caller's ledger SEND into a new drop for
    ///         the list whose merkle root is `root`, claimable until
    ///         `deadline` (at least a day away, at most the owner's window).
    function airdropCreate(bytes32 root, uint256 total, uint64 deadline)
        external
        whenNotPaused(MODULE)
        nonReentrant(MODULE)
        returns (uint256 id)
    {
        if (root == bytes32(0)) revert AirdropZeroRoot();
        if (total < LibFrAirdrop.MIN_TOTAL) revert AirdropTotalTooSmall(total, LibFrAirdrop.MIN_TOTAL);
        LibFrAirdrop.Storage storage st = LibFrAirdrop.s();
        uint64 earliest = uint64(block.timestamp) + LibFrAirdrop.MIN_CLAIM_WINDOW;
        uint64 latest = uint64(block.timestamp) + st.maxClaimWindow;
        if (deadline < earliest || deadline > latest) revert AirdropInvalidDeadline(deadline, earliest, latest);

        id = ++st.count;
        LibFrAirdrop.Drop storage d = st.drops[id];
        d.funder = msg.sender;
        d.createdAt = uint64(block.timestamp);
        d.deadline = deadline;
        d.root = root;
        d.total = total;
        st.byFunder[msg.sender].push(id);
        st.held += total;
        LibLedger.move(msg.sender, LibFrAirdrop.escrow(), LibLedger.SEND, total);
        emit IAirdropEvents.AirdropCreated(id, msg.sender, root, total, deadline);
    }

    /// @notice Adds `amount` of the caller's ledger SEND to drop `id` while
    ///         it is open (for a list that promises more than was put in).
    ///         Anyone may; what is left still goes back to the funder.
    function airdropTopUp(uint256 id, uint256 amount) external whenNotPaused(MODULE) nonReentrant(MODULE) {
        if (amount == 0) revert AirdropZeroAmount();
        LibFrAirdrop.Drop storage d = LibFrAirdrop.drop(id);
        if (block.timestamp >= d.deadline) revert AirdropClosed(id, d.deadline);
        d.total += amount;
        LibFrAirdrop.s().held += amount;
        LibLedger.move(msg.sender, LibFrAirdrop.escrow(), LibLedger.SEND, amount);
        emit IAirdropEvents.AirdropToppedUp(id, msg.sender, amount, d.total);
    }

    /// @notice From the deadline on, the funder takes back what was not claimed.
    function airdropReclaim(uint256 id) external nonReentrant(MODULE) returns (uint256 amount) {
        LibFrAirdrop.Drop storage d = LibFrAirdrop.drop(id);
        if (msg.sender != d.funder) revert AirdropNotFunder(id, msg.sender);
        if (block.timestamp < d.deadline) revert AirdropStillOpen(id, d.deadline);
        amount = d.reclaimed ? 0 : d.total - d.claimed;
        if (amount == 0) revert AirdropNothingToReclaim(id);
        d.reclaimed = true;
        d.reclaimedAmount = amount;
        LibFrAirdrop.s().held -= amount;
        LibLedger.move(LibFrAirdrop.escrow(), msg.sender, LibLedger.SEND, amount);
        emit IAirdropEvents.AirdropReclaimed(id, msg.sender, amount);
    }

    // ------------------------------------------------------------------
    // claimers
    // ------------------------------------------------------------------

    /// @notice The caller claims `amount` from drop `id`, once, before the
    ///         deadline, proving with `proof` that (caller, amount) is on its list.
    function airdropClaim(uint256 id, uint256 amount, bytes32[] calldata proof) external nonReentrant(MODULE) {
        LibFrAirdrop.Drop storage d = LibFrAirdrop.drop(id);
        if (block.timestamp >= d.deadline) revert AirdropClosed(id, d.deadline);
        LibFrAirdrop.Storage storage st = LibFrAirdrop.s();
        if (st.hasClaimed[id][msg.sender]) revert AirdropAlreadyClaimed(id, msg.sender);
        if (amount == 0) revert AirdropZeroAmount();
        if (!LibFrAirdrop.verify(proof, d.root, LibFrAirdrop.leaf(msg.sender, amount))) {
            revert AirdropInvalidProof(id, msg.sender, amount);
        }
        uint256 left = d.total - d.claimed;
        if (amount > left) revert AirdropFundsShort(id, left, amount);
        st.hasClaimed[id][msg.sender] = true;
        d.claimed += amount;
        d.claims += 1;
        st.held -= amount;
        LibLedger.move(LibFrAirdrop.escrow(), msg.sender, LibLedger.SEND, amount);
        emit IAirdropEvents.AirdropClaimed(id, msg.sender, amount);
        // someone else's drop, of at least 1,000 SEND: once per drop
        if (msg.sender != d.funder && amount >= LibSendPower.DUST_SEND) {
            LibSendPower.earn(msg.sender, LibSendPower.AIRDROP_CLAIM, LibSendPower.ref1(id));
        }
    }

    // ------------------------------------------------------------------
    // owner
    // ------------------------------------------------------------------

    /// @notice The longest claim window a new drop may set (1 day to 3
    ///         years). Drops already made keep their deadline.
    function airdropSetMaxClaimWindow(uint64 window) external onlyOwner {
        if (window < LibFrAirdrop.MIN_CLAIM_WINDOW || window > LibFrAirdrop.MAX_CLAIM_WINDOW_CAP) {
            revert AirdropWindowOutOfRange(window, LibFrAirdrop.MIN_CLAIM_WINDOW, LibFrAirdrop.MAX_CLAIM_WINDOW_CAP);
        }
        LibFrAirdrop.s().maxClaimWindow = window;
        emit IAirdropEvents.AirdropMaxClaimWindowSet(window);
    }

    /// @notice Sends SEND that reached the escrow outside any drop (a plain
    ///         ledger transfer) to `to`. What drops hold is never touched.
    function airdropSweepStranded(address to) external onlyOwner returns (uint256 amount) {
        if (to == address(0)) revert AirdropZeroAddress();
        address esc = LibFrAirdrop.escrow();
        uint256 balance = LibLedger.balanceOf(esc, LibLedger.SEND);
        uint256 held = LibFrAirdrop.s().held;
        if (balance <= held) revert AirdropNothingToSweep();
        amount = balance - held;
        LibLedger.move(esc, to, LibLedger.SEND, amount);
        emit IAirdropEvents.AirdropStrandedSwept(to, amount);
    }
}
