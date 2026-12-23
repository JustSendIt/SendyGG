// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibSendStaking} from "../farms/libraries/LibSendStaking.sol";
import {
    LibFrRestaking,
    IRestakingEvents,
    RestakingBlocker,
    RestakingNotPositionOwner,
    RestakingLockExpired,
    RestakingStakingEmergency,
    RestakingZeroAmount,
    RestakingRateTooHigh,
    RestakingNothingToSweep,
    RestakingZeroAddress
} from "./libraries/LibFrRestaking.sol";

/**
 * @title RestakingFacet
 * @notice The Compounding Shrine: hand in a running veSEND position and the
 *         shrine harvests its SEND for you, compounding it back into the
 *         position (or paying it out, your choice), while the position also
 *         earns a share of an ETH bonus stream. Take it back at any time.
 * @dev    Every function that touches a position runs under this module's
 *         lock AND the staking module's lock (`farms.staking`), so it never
 *         interleaves with a staking call. Pause (`frontier.restaking`) stops
 *         new deposits, bonus funding and compounding; harvests (which then
 *         bank or pay out), mode changes and withdrawals always work. Top-ups
 *         also follow the staking module's own pause and emergency.
 */
contract RestakingFacet is Guarded {
    bytes32 private constant MODULE = LibFrRestaking.MODULE;
    bytes32 private constant STAKING = LibSendStaking.MODULE;

    // ------------------------------------------------------------------
    // holders
    // ------------------------------------------------------------------

    /// @notice Hands position `positionId` (a running lock you hold on the
    ///         ledger) to the shrine. Its harvests compound by default.
    /// @dev The position leaves your veSEND while it is here (your voting
    ///      record drops it); `restakingPowerOf` reports it for you instead.
    function restakingDeposit(uint256 positionId)
        external
        whenNotPaused(MODULE)
        nonReentrant(MODULE)
        nonReentrant(STAKING)
    {
        LibSendStaking.Storage storage ss = LibSendStaking.s();
        LibSendStaking.Position storage p = LibFrRestaking.livePosition(positionId);
        uint256 lid = LibSendStaking.ledgerId(positionId);
        if (LibLedger.ownerOf(lid) != msg.sender) revert RestakingNotPositionOwner(positionId, msg.sender);
        if (ss.emergency) revert RestakingStakingEmergency();
        if (p.lockEnd <= block.timestamp) revert RestakingLockExpired(positionId);

        LibFrRestaking.Storage storage st = LibFrRestaking.s();
        LibFrRestaking.accrueFull(st);
        LibFrRestaking.record(st, positionId, msg.sender);
        LibFrRestaking.Deposit storage d = st.deposits[positionId];
        d.holder = msg.sender;
        d.depositedAt = uint64(block.timestamp);
        LibFrRestaking.setWeight(st, d, p.boosted, p.lockEnd);

        LibLedger.move(msg.sender, LibFrRestaking.escrow(), lid, 1);
        LibSendStaking.release(ss, positionId); // the holder's voting record lets it go
        emit IRestakingEvents.RestakingDeposited(msg.sender, positionId, p.boosted, p.lockEnd);
        LibSendPower.earn(msg.sender, LibSendPower.RESTAKING_DEPOSIT, LibSendPower.ref1(positionId)); // once per position
    }

    /// @notice Collects the position's SEND from the staking stream and pays
    ///         its ETH bonus to you. In compound mode the SEND (with whatever
    ///         was banked) tops the position up once it reaches the staking
    ///         module's 1,000 SEND floor; until then, or while top-ups are
    ///         blocked, it waits here. In payout mode it is paid to you.
    /// @return harvested SEND collected from staking
    /// @return compounded SEND added to the position
    /// @return paidOut SEND paid to you
    /// @return bonus ETH paid to you
    function restakingHarvest(uint256 positionId)
        external
        nonReentrant(MODULE)
        nonReentrant(STAKING)
        returns (uint256 harvested, uint256 compounded, uint256 paidOut, uint256 bonus)
    {
        LibFrRestaking.Storage storage st = LibFrRestaking.s();
        LibFrRestaking.Deposit storage d = LibFrRestaking.mine(st, positionId);
        LibSendStaking.Storage storage ss = LibSendStaking.s();
        LibSendStaking.Position storage p = ss.positions[positionId];

        LibSendStaking.accrueFull(ss);
        LibFrRestaking.accrueFull(st);
        LibFrRestaking.settleBonus(st, d);

        harvested = LibFrRestaking.claim(ss, positionId, p);
        uint256 banked = d.banked + harvested;
        d.harvested += harvested;
        st.totalHarvested += harvested;
        if (d.payout) {
            paidOut = banked;
        } else {
            (compounded,) = LibFrRestaking.compoundable(ss, p, banked);
            if (compounded != 0) {
                LibFrRestaking.topUp(ss, positionId, p, compounded);
                d.compounded += compounded;
                st.totalCompounded += compounded;
            }
        }
        d.banked = banked - compounded - paidOut;
        st.bankedTotal = st.bankedTotal + harvested - compounded - paidOut;
        if (paidOut != 0) {
            st.totalPaidOut += paidOut;
            LibLedger.move(LibFrRestaking.escrow(), msg.sender, LibLedger.SEND, paidOut);
        }

        LibFrRestaking.setWeight(st, d, p.boosted, p.lockEnd);
        bonus = LibFrRestaking.payBonus(st, positionId, d, msg.sender);
        emit IRestakingEvents.RestakingHarvested(msg.sender, positionId, harvested, compounded, paidOut);
    }

    /// @notice Chooses what harvests of `positionId` do: `payout` true pays
    ///         the SEND to you (and pays out anything banked now), false
    ///         compounds it into the position.
    function restakingSetPayout(uint256 positionId, bool payout) external nonReentrant(MODULE) {
        LibFrRestaking.Storage storage st = LibFrRestaking.s();
        LibFrRestaking.Deposit storage d = LibFrRestaking.mine(st, positionId);
        d.payout = payout;
        uint256 banked = d.banked;
        if (payout && banked != 0) {
            d.banked = 0;
            st.bankedTotal -= banked;
            st.totalPaidOut += banked;
            LibLedger.move(LibFrRestaking.escrow(), msg.sender, LibLedger.SEND, banked);
        }
        emit IRestakingEvents.RestakingPayoutSet(positionId, payout);
    }

    /// @notice Takes position `positionId` back, with its banked SEND and its
    ///         ETH bonus. Its staking reward stays on the position (claim it
    ///         with `stakeClaim`). Works while paused and in an emergency.
    function restakingWithdraw(uint256 positionId)
        external
        nonReentrant(MODULE)
        nonReentrant(STAKING)
        returns (uint256 bankedPaid, uint256 bonus)
    {
        LibFrRestaking.Storage storage st = LibFrRestaking.s();
        LibFrRestaking.Deposit storage d = LibFrRestaking.mine(st, positionId);
        LibFrRestaking.accrueFull(st);
        LibFrRestaking.settleBonus(st, d);
        LibFrRestaking.setWeight(st, d, 0, 0);
        bonus = LibFrRestaking.payBonus(st, positionId, d, msg.sender);
        bankedPaid = d.banked;
        if (bankedPaid != 0) {
            st.bankedTotal -= bankedPaid;
            st.totalPaidOut += bankedPaid;
            LibLedger.move(LibFrRestaking.escrow(), msg.sender, LibLedger.SEND, bankedPaid);
        }
        LibFrRestaking.forget(st, positionId, msg.sender);
        LibLedger.move(LibFrRestaking.escrow(), msg.sender, LibSendStaking.ledgerId(positionId), 1);
        // back in the holder's voting record at once (when it has room; else via stakeSync later)
        LibSendStaking.adopt(LibSendStaking.s(), positionId, msg.sender);
        emit IRestakingEvents.RestakingWithdrawn(msg.sender, positionId, bankedPaid, bonus);
    }

    // ------------------------------------------------------------------
    // the bonus stream
    // ------------------------------------------------------------------

    /// @notice Adds `amount` of your ledger ETH (send ETH along and it is
    ///         wrapped first) to the bonus pot. Anyone may fund it; the pot
    ///         only ever pays positions in the shrine.
    function restakingFundBonus(uint256 amount) external payable whenNotPaused(MODULE) nonReentrant(MODULE) {
        LibLedger.wrapValue();
        if (amount == 0) revert RestakingZeroAmount();
        LibFrRestaking.Storage storage st = LibFrRestaking.s();
        LibFrRestaking.accrueFull(st);
        LibLedger.move(msg.sender, LibFrRestaking.escrow(), LibLedger.ETH, amount);
        st.bonusPot += amount;
        st.totalBonusFunded += amount;
        emit IRestakingEvents.RestakingBonusFunded(msg.sender, amount);
    }

    /// @notice Processes up to `maxSteps` lock ends of a long backlog of the
    ///         bonus stream (`RestakingCatchUpNeeded`). Anyone may call it.
    /// @return done whether the stream has reached now
    function restakingCatchUp(uint256 maxSteps) external nonReentrant(MODULE) returns (bool done) {
        done = LibFrRestaking.accrue(LibFrRestaking.s(), maxSteps);
    }

    // ------------------------------------------------------------------
    // owner
    // ------------------------------------------------------------------

    /// @notice Sets the bonus stream's rate in wei of ETH per second (at most
    ///         0.01 ETH/s). The stream up to now is paid at the old rate.
    function restakingSetBonusRate(uint256 rate) external onlyOwner nonReentrant(MODULE) {
        if (rate > LibFrRestaking.MAX_BONUS_RATE) revert RestakingRateTooHigh(rate, LibFrRestaking.MAX_BONUS_RATE);
        LibFrRestaking.Storage storage st = LibFrRestaking.s();
        LibFrRestaking.accrueFull(st);
        emit IRestakingEvents.RestakingBonusRateSet(st.bonusRate, rate);
        st.bonusRate = rate;
    }

    /// @notice Sends what reached the escrow outside the shrine's books (a
    ///         plain ledger transfer) to `to`: ETH or SEND beyond the bonus pot,
    ///         the reserved bonus and banked SEND, a staking position nobody
    ///         handed in (it joins `to`'s veSEND), or anything else. Positions
    ///         handed in are never touched.
    function restakingSweepStranded(uint256 id, address to) external onlyOwner nonReentrant(MODULE) returns (uint256 amount) {
        if (to == address(0)) revert RestakingZeroAddress();
        LibFrRestaking.Storage storage st = LibFrRestaking.s();
        address esc = LibFrRestaking.escrow();
        uint256 balance = LibLedger.balanceOf(esc, id);
        uint256 tracked;
        if (id == LibLedger.ETH) tracked = st.bonusPot + st.bonusReserved;
        else if (id == LibLedger.SEND) tracked = st.bankedTotal;
        else if (LibLedger.kindOf(id) == LibLedger.KIND_STAKE && st.deposits[LibLedger.subOf(id)].holder != address(0)) tracked = balance;
        if (balance <= tracked) revert RestakingNothingToSweep(id);
        amount = balance - tracked;
        LibLedger.move(esc, to, id, amount);
        if (LibLedger.kindOf(id) == LibLedger.KIND_STAKE) {
            // into `to`'s voting record at once, as a withdrawal does
            LibGuard.enter(STAKING);
            LibSendStaking.adopt(LibSendStaking.s(), LibLedger.subOf(id), to);
            LibGuard.exit(STAKING);
        }
        emit IRestakingEvents.RestakingStrandedSwept(id, to, amount);
    }
}
