// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibRhAccounts} from "../sendrh/libraries/LibRhAccounts.sol";
import {ISendlingHooks} from "./interfaces/ISendlings.sol";
import {LibSendlingIds} from "./libraries/LibSendlingIds.sol";
import "./libraries/LibRental.sol";

/**
 * @title RentalFacet
 * @notice Borrow a Buddy (contracts/sendlings/RENTAL.md): rent out the PLAY of a Sendling, never its ownership.
 *         The holder lists it (it waits in the module's escrow) with an upfront price in SEND (0 allowed), a period
 *         of up to 30 days, a split of the Fuel it earns during the rental between lister, renter and an optional
 *         partner, an optional reservation (one Send ID, or the verified members of a Send Squad) and a payout
 *         Send ID. A renter restates every term, pays the upfront straight to the lister (person to person: no
 *         platform fee), and plays the Sendling until the period ends. Any party claims the Fuel shares at any
 *         time; the renter ends it whenever they like, the lister once the period is over, and anyone once the
 *         grace after it is over too. The end shares out the rest and gives the Sendling back (or lists it again
 *         on the same terms, when the lister chose that).
 *
 *         Money is signed by a wallet (`walletActor`): listing, taking, accepting an extension and collecting.
 *         Cancelling an open listing, claiming and offering an extension are relayable (`actor`): they move no
 *         SEND of the caller's and pay everyone only what the terms already say.
 *
 *         Pause (key `sendlings.rental`) stops new listings, takes and extensions. Cancelling, claiming, ending
 *         and collecting always work.
 */
contract RentalFacet is Guarded, IRentalEvents {
    bytes32 private constant MODULE = LibRental.MODULE;

    // ------------------------------------------------------------------
    // listers
    // ------------------------------------------------------------------

    /// @notice Lists adopted Sendling `sendlingId` (held by the calling wallet) for rent on `terms`. It moves into the
    ///         rental escrow until the listing is cancelled or the rental ends. Earns Send Power once per Sendling
    ///         (`game.rental.list`).
    function rentalList(uint256 sendlingId, RentalTerms calldata terms)
        external
        whenNotPaused(MODULE)
        nonReentrant(MODULE)
        returns (uint256 id)
    {
        uint256 lister = LibRhAccounts.walletActor();
        LibRhAccounts.requireActive(lister);
        if (!LibSendlingIds.isSendling(sendlingId)) revert RentalNotASendling(sendlingId);
        if (LibLedger.ownerOf(sendlingId) != msg.sender) revert RentalNotHolder(sendlingId, msg.sender);
        LibRental.requireSendlings();
        LibRental.requireAdopted(sendlingId);
        uint256 borrowed = LibRental.borrowedSlots(sendlingId);
        if (borrowed != 0) revert RentalWearsBorrowed(sendlingId, borrowed);
        _checkTerms(lister, terms);
        id = _open(sendlingId, lister, msg.sender, terms, 0);
        LibLedger.move(msg.sender, LibRental.escrow(), sendlingId, 1);
        LibSendPower.earn(msg.sender, LibSendPower.RENTAL_LIST, LibSendPower.ref1(sendlingId));
    }

    /// @notice The lister takes back a listing nobody has taken: the Sendling goes back to the wallet it came
    ///         from. Relayable; works while paused.
    function rentalCancel(uint256 id) external nonReentrant(MODULE) {
        LibRental.Rental storage r = LibRental.rental(id);
        if (r.status != RENTAL_OPEN) revert RentalNotOpen(id);
        uint256 account = LibRhAccounts.actor();
        if (account != r.lister) revert RentalNotLister(id, account);
        LibRental.cancel(id, r, account, false);
    }

    /// @notice The lister turns listing or rental `id`'s auto-relist on or off, also while it runs (an open
    ///         listing's terms change with it, so a taker restating the old ones is refused). Off, the next end gives
    ///         the Sendling back; on, it stays in the rental escrow between renters. Relayable.
    function rentalSetAutoRelist(uint256 id, bool on) external nonReentrant(MODULE) {
        LibRental.Rental storage r = LibRental.rental(id);
        if (r.status != RENTAL_OPEN && r.status != RENTAL_RUNNING) revert RentalNotRunning(id);
        uint256 account = LibRhAccounts.actor();
        if (account != r.lister) revert RentalNotLister(id, account);
        r.terms.autoRelist = on;
        emit RentalAutoRelistSet(id, on);
    }

    /// @notice The lister offers the renter `extraPeriod` more seconds for `price` SEND (0 allowed), open until
    ///         `expiresAt`. `extraPeriod` 0 withdraws the offer. A new offer replaces the old one. Relayable.
    function rentalExtendOffer(uint256 id, uint32 extraPeriod, uint256 price, uint64 expiresAt) external nonReentrant(MODULE) {
        LibRental.Rental storage r = LibRental.rental(id);
        if (r.status != RENTAL_RUNNING) revert RentalNotRunning(id);
        uint256 account = LibRhAccounts.actor();
        if (account != r.lister) revert RentalNotLister(id, account);
        if (extraPeriod == 0) {
            r.extPeriod = 0;
            r.extPrice = 0;
            r.extExpiresAt = 0;
            emit RentalExtendOffered(id, 0, 0, 0);
            return;
        }
        LibGuard.enforceNotPaused(MODULE);
        if (extraPeriod > LibRental.MAX_PERIOD || price > LibRental.MAX_UPFRONT) revert RentalBadExtension();
        if (expiresAt <= block.timestamp || expiresAt > block.timestamp + LibRental.MAX_PERIOD) revert RentalBadExtension();
        if (uint256(r.until) + extraPeriod > block.timestamp + LibRental.MAX_PERIOD) revert RentalBadExtension();
        r.extPeriod = extraPeriod;
        r.extPrice = price;
        r.extExpiresAt = expiresAt;
        emit RentalExtendOffered(id, extraPeriod, price, expiresAt);
    }

    // ------------------------------------------------------------------
    // renters
    // ------------------------------------------------------------------

    /// @notice Takes listing `id`, restating its `terms` exactly (a guard against a relisting under other terms).
    ///         Pays the upfront SEND from the calling wallet straight to the lister's wallet; the Sendlings module
    ///         then lets the caller's Send ID play it until the period ends. Earns Send Power (`game.rental.take`).
    function rentalTake(uint256 id, RentalTerms calldata terms) external whenNotPaused(MODULE) nonReentrant(MODULE) {
        uint256 renter = LibRhAccounts.walletActor();
        LibRhAccounts.requireActive(renter);
        LibRental.Rental storage r = LibRental.rental(id);
        if (r.status != RENTAL_OPEN) revert RentalNotOpen(id);
        if (renter == r.lister) revert RentalOwnListing(id);
        if (LibRental.hashTerms(r.terms) != LibRental.hashTerms(terms)) revert RentalTermsChanged(id);
        if (!LibRental.mayTake(r, renter)) revert RentalReserved(id, renter);
        if (r.previous != 0 && LibRental.s().rentals[r.previous].renter == renter) revert RentalRetake(id, renter);
        LibRental.requireSendlings();
        LibRental.Storage storage st = LibRental.s();
        uint256 cap = LibRental.maxLive();
        if (st.live[renter] >= cap) revert RentalTooMany(renter, cap);

        uint64 until = uint64(block.timestamp) + r.terms.period;
        uint256 sendlingId = r.sendlingId;
        r.status = RENTAL_RUNNING;
        r.renter = uint64(renter);
        r.startedAt = uint64(block.timestamp);
        r.until = until;
        st.live[renter] += 1;
        st.taken += 1;
        st.upfrontPaid += r.terms.upfront;
        uint256 fuelStart = LibRental.fuelEarned(sendlingId);
        r.fuelStart = fuelStart;
        r.fuelSettled = fuelStart;
        ISendlingHooks(address(this)).sendlingSetRenter(sendlingId, renter, until);
        if (r.terms.upfront != 0) LibLedger.move(msg.sender, r.holder, LibLedger.SEND, r.terms.upfront);
        emit RentalTaken(id, sendlingId, renter, r.terms.upfront, until, fuelStart);
        LibSendPower.earn(msg.sender, LibSendPower.RENTAL_TAKE, LibSendPower.ref1(id));
    }

    /// @notice The renter accepts the lister's open offer to extend, restating it: pays `price` SEND to the
    ///         lister's wallet, and the rental runs `extraPeriod` longer.
    function rentalExtendAccept(uint256 id, uint32 extraPeriod, uint256 price) external whenNotPaused(MODULE) nonReentrant(MODULE) {
        uint256 renter = LibRhAccounts.walletActor();
        LibRental.Rental storage r = LibRental.rental(id);
        if (r.status != RENTAL_RUNNING) revert RentalNotRunning(id);
        if (renter != r.renter) revert RentalNotRenter(id, renter);
        if (r.extPeriod == 0 || r.extPeriod != extraPeriod || r.extPrice != price || block.timestamp >= r.extExpiresAt) {
            revert RentalNoExtension(id);
        }
        uint256 newUntil = uint256(r.until) + extraPeriod;
        if (newUntil <= block.timestamp || newUntil > block.timestamp + LibRental.MAX_PERIOD) revert RentalBadExtension();
        LibRental.requireSendlings();
        r.until = uint64(newUntil);
        r.extPeriod = 0;
        r.extPrice = 0;
        r.extExpiresAt = 0;
        ISendlingHooks(address(this)).sendlingSetRenter(r.sendlingId, renter, uint64(newUntil));
        if (price != 0) LibLedger.move(msg.sender, r.holder, LibLedger.SEND, price);
        emit RentalExtended(id, extraPeriod, price, uint64(newUntil));
    }

    // ------------------------------------------------------------------
    // everyone in it
    // ------------------------------------------------------------------

    /// @notice Shares out the Fuel the Sendling earned since the last claim (only what it earned during this
    ///         rental): the lister's share to the payout Send ID, the renter's and the partner's to theirs. The
    ///         lister, the renter, the partner or the payout Send ID may claim, at any time. Relayable.
    /// @return earned the Fuel shared out
    function rentalClaim(uint256 id) external nonReentrant(MODULE) returns (uint256 earned) {
        LibRental.Rental storage r = LibRental.rental(id);
        if (r.status != RENTAL_RUNNING) revert RentalNotRunning(id);
        uint256 account = LibRhAccounts.actor();
        if (account != r.lister && account != r.renter && account != r.terms.partner && account != LibRental.payoutOf(r)) {
            revert RentalNotParty(id, account);
        }
        LibRental.requireSendlings();
        earned = _settle(id, r);
    }

    /// @notice Ends rental `id`: the renter may at any time (the upfront is not refunded), the lister once the
    ///         period is over, anyone once the grace after it is over too. Shares out the Fuel earned since the last
    ///         claim, ends the renter's play, and gives the Sendling back to the wallet it came from, or lists it
    ///         again on the same terms when the lister chose that, the period was full, the listing isn't reserved
    ///         and the module is not paused. Works while paused.
    function rentalEnd(uint256 id) external nonReentrant(MODULE) {
        LibRental.Rental storage r = LibRental.rental(id);
        if (r.status != RENTAL_RUNNING) revert RentalNotRunning(id);
        uint256 who = msg.sender == address(this) ? 0 : LibRhAccounts.accountOf(msg.sender);
        uint64 endable = LibRental.endableBy(r);
        bool allowed = (who != 0 && who == r.renter) || (who != 0 && who == r.lister && block.timestamp >= r.until)
            || block.timestamp >= endable;
        if (!allowed) revert RentalNotEndable(id, r.until, endable);
        _end(id, r, who);
    }

    /// @notice Pays the calling wallet what its Send ID's shares left in the escrow (paid while it had no wallet).
    function rentalCollect() external nonReentrant(MODULE) returns (uint256 amount) {
        uint256 account = LibRhAccounts.walletActor();
        LibRental.Storage storage st = LibRental.s();
        amount = st.owed[account];
        if (amount == 0) revert RentalNothingOwed(account);
        st.owed[account] = 0;
        st.owedTotal -= amount;
        LibLedger.move(LibRental.escrow(), msg.sender, LibLedger.SEND, amount);
        emit RentalCollected(account, msg.sender, amount);
    }

    // ------------------------------------------------------------------
    // internals
    // ------------------------------------------------------------------

    function _checkTerms(uint256 lister, RentalTerms calldata t) private view {
        if (t.period < LibRental.MIN_PERIOD || t.period > LibRental.MAX_PERIOD) {
            revert RentalBadPeriod(t.period, LibRental.MIN_PERIOD, LibRental.MAX_PERIOD);
        }
        if (uint256(t.split[0]) + t.split[1] + t.split[2] != 100) revert RentalBadSplit();
        if (t.partner == 0 && t.split[2] != 0) revert RentalBadSplit();
        if (t.partner != 0) LibRhAccounts.requireExists(t.partner);
        if (t.payout != 0) LibRhAccounts.requireExists(t.payout);
        if (t.upfront > LibRental.MAX_UPFRONT) revert RentalUpfrontTooHigh(t.upfront, LibRental.MAX_UPFRONT);
        if (t.reservedFor != 0) {
            if (t.reservedSquad != 0 || t.reservedFor == lister) revert RentalBadReservation();
            LibRhAccounts.requireExists(t.reservedFor);
        } else if (t.reservedSquad != 0) {
            (bool ok,) = LibRental.squadMember(t.reservedSquad, lister);
            if (!ok) revert RentalSquadUnreadable(t.reservedSquad);
        }
    }

    /// @dev A new open listing (the Sendling is already in the escrow, or moves in right after).
    function _open(uint256 sendlingId, uint256 lister, address holder, RentalTerms memory terms, uint256 previous)
        private
        returns (uint256 id)
    {
        LibRental.Storage storage st = LibRental.s();
        id = ++st.count;
        LibRental.Rental storage r = st.rentals[id];
        r.lister = uint64(lister);
        r.listedAt = uint64(block.timestamp);
        r.status = RENTAL_OPEN;
        r.holder = holder;
        r.sendlingId = sendlingId;
        r.previous = previous;
        r.terms = terms;
        st.ofSendling[sendlingId] = id;
        LibRental.addActive(id);
        emit RentalListed(id, sendlingId, lister, holder, terms, previous);
    }

    /// @dev Shares out what the Sendling earned since the last settlement: [lister, renter, partner] of it, the
    ///      lister's share to the payout Send ID; rounding goes to the lister.
    function _settle(uint256 id, LibRental.Rental storage r) private returns (uint256 earned) {
        uint256 total = LibRental.fuelEarned(r.sendlingId);
        if (total <= r.fuelSettled) return 0;
        earned = total - r.fuelSettled;
        r.fuelSettled = total;
        uint256 toRenter = (earned * r.terms.split[1]) / 100;
        uint256 toPartner = (earned * r.terms.split[2]) / 100;
        uint256 toLister = earned - toRenter - toPartner;
        r.toLister += toLister;
        r.toRenter += toRenter;
        r.toPartner += toPartner;
        LibRental.s().fuelSplit += earned;
        _pay(id, r.sendlingId, LibRental.payoutOf(r), toLister);
        _pay(id, r.sendlingId, r.renter, toRenter);
        _pay(id, r.sendlingId, r.terms.partner, toPartner);
        emit RentalClaimed(id, earned, toLister, toRenter, toPartner);
    }

    /// @dev One share: to the Send ID's primary wallet, or (it has none) into the escrow, owed to it.
    function _pay(uint256 id, uint256 sendlingId, uint256 account, uint256 amount) private {
        if (amount == 0) return;
        address wallet = LibRental.walletOf(account);
        if (wallet != address(0)) {
            ISendlingHooks(address(this)).sendlingFuelPay(sendlingId, wallet, amount);
            return;
        }
        ISendlingHooks(address(this)).sendlingFuelPay(sendlingId, LibRental.escrow(), amount);
        LibRental.Storage storage st = LibRental.s();
        st.owed[account] += amount;
        st.owedTotal += amount;
        emit RentalOwed(account, id, amount);
    }

    /// @dev Closes the records, settles the Fuel and ends the play (when the Sendlings module is there), then
    ///      gives the Sendling back last (or relists it).
    function _end(uint256 id, LibRental.Rental storage r, uint256 who) private {
        LibRental.Storage storage st = LibRental.s();
        uint256 sendlingId = r.sendlingId;
        r.status = RENTAL_ENDED;
        r.endedAt = uint64(block.timestamp);
        r.extPeriod = 0;
        r.extPrice = 0;
        r.extExpiresAt = 0;
        st.live[r.renter] -= 1;
        LibRental.removeActive(id);
        bool live = LibRental.sendlingsLive();
        if (live) {
            _settle(id, r);
            ISendlingHooks(address(this)).sendlingSetRenter(sendlingId, 0, 0);
        }
        uint256 next;
        // relisted only after a full period, never on a renter's early end or the lister's own end (or the renter
        // could end and retake for ever, and the lister would never get its Sendling back), and never a listing
        // reserved for a Send ID or a squad (its one renter couldn't take it again: the Sendling goes back instead)
        bool full = block.timestamp >= r.until && who != r.lister;
        bool reserved = r.terms.reservedFor != 0 || r.terms.reservedSquad != 0;
        if (r.terms.autoRelist && full && !reserved && live && !LibGuard.s().paused[MODULE]) {
            next = _open(sendlingId, r.lister, r.holder, r.terms, id);
            r.next = next;
        } else {
            delete st.ofSendling[sendlingId];
            LibLedger.move(LibRental.escrow(), r.holder, sendlingId, 1);
        }
        emit RentalEnded(id, who, live, next);
    }
}
