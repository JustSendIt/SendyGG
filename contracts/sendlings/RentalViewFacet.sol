// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibGuard} from "../libraries/LibGuard.sol";
import {LibRhAccounts} from "../sendrh/libraries/LibRhAccounts.sol";
import "./libraries/LibRental.sol";

/**
 * @title RentalViewFacet
 * @notice Reads of Borrow a Buddy for the game: a listing or rental, the one a Sendling is in, the open and running
 *         ones page by page, a Send ID's, whether a Send ID may take one now (and why not), the Fuel a running
 *         rental would share out now, what the escrow owes a Send ID, and the settings and totals.
 */
contract RentalViewFacet {
    /// @dev The most active rentals one filtered page looks at.
    uint256 private constant SCAN_MAX = 1_000;

    // why a Send ID may not take a listing now (rentalCanTake)
    uint8 internal constant TAKE_OK = 0;
    uint8 internal constant TAKE_NOT_OPEN = 1;
    uint8 internal constant TAKE_OWN = 2;
    uint8 internal constant TAKE_RESERVED = 3;
    uint8 internal constant TAKE_TOO_MANY = 4;
    uint8 internal constant TAKE_NO_MODULE = 5;
    uint8 internal constant TAKE_READ_ONLY = 6;
    uint8 internal constant TAKE_PAUSED = 7;
    uint8 internal constant TAKE_NO_ACCOUNT = 8;
    uint8 internal constant TAKE_RETAKE = 9; // the renter of the rental that put it up again (another renter may take it)

    function rentalCount() external view returns (uint256) {
        return LibRental.s().count;
    }

    /// @notice Listing `id` (ids run from 1); an id never issued reads as status 0.
    function rentalGet(uint256 id) external view returns (RentalView memory) {
        return LibRental.info(id);
    }

    /// @notice The open or running rental Sendling `sendlingId` is in (0 = none).
    function rentalOfSendling(uint256 sendlingId) external view returns (uint256) {
        return LibRental.s().ofSendling[sendlingId];
    }

    function rentalActiveCount() external view returns (uint256) {
        return LibRental.s().active.length;
    }

    /// @notice Up to `limit` open and running rentals from position `offset` (at most 200 a page).
    function rentalActive(uint256 offset, uint256 limit) external view returns (RentalView[] memory page) {
        uint256[] storage active = LibRental.s().active;
        uint256 n = active.length;
        if (offset >= n) return page;
        if (limit > 200) limit = 200;
        uint256 end = offset + limit < n ? offset + limit : n;
        page = new RentalView[](end - offset);
        for (uint256 i = offset; i < end; ++i) page[i - offset] = LibRental.info(active[i]);
    }

    /// @notice Ids of the open and running rentals Send ID `account` lists or rents, looking at the active set
    ///         from `offset`, at most 1,000 of them a call. Go on from `next`; done when `next` is rentalActiveCount().
    function rentalsOf(uint256 account, uint256 offset) external view returns (uint256[] memory ids, uint256 next) {
        LibRental.Storage storage st = LibRental.s();
        uint256 n = st.active.length;
        if (offset >= n) return (ids, n);
        uint256 end = n - offset > SCAN_MAX ? offset + SCAN_MAX : n;
        uint256[] memory buf = new uint256[](end - offset);
        uint256 k;
        for (next = offset; next < end; ++next) {
            uint256 id = st.active[next];
            LibRental.Rental storage r = st.rentals[id];
            if (r.lister == account || r.renter == account) buf[k++] = id;
        }
        ids = new uint256[](k);
        for (uint256 i; i < k; ++i) ids[i] = buf[i];
    }

    /// @notice How many rentals Send ID `account` runs as renter now.
    function rentalLiveOf(uint256 account) external view returns (uint256) {
        return LibRental.s().live[account];
    }

    /// @notice SEND the escrow holds for Send ID `account` (shares paid while it had no wallet).
    function rentalOwedOf(uint256 account) external view returns (uint256) {
        return LibRental.s().owed[account];
    }

    /// @notice May Send ID `account` take listing `id` now? `reason` says why not (TAKE_*: 1 not open, 2 its own,
    ///         3 reserved for someone else, 4 at its cap, 5 no Sendlings module, 6 read-only, 7 paused, 8 no such
    ///         Send ID). A squad reservation that can't be read answers 3.
    function rentalCanTake(uint256 id, uint256 account) external view returns (bool ok, uint8 reason) {
        LibRental.Storage storage st = LibRental.s();
        LibRental.Rental storage r = st.rentals[id];
        if (r.status != RENTAL_OPEN) return (false, TAKE_NOT_OPEN);
        if (!LibRhAccounts.exists(account)) return (false, TAKE_NO_ACCOUNT);
        if (account == r.lister) return (false, TAKE_OWN);
        if (LibGuard.s().paused[LibRental.MODULE]) return (false, TAKE_PAUSED);
        if (LibRhAccounts.isReadOnly(account)) return (false, TAKE_READ_ONLY);
        if (!LibRental.sendlingsLive()) return (false, TAKE_NO_MODULE);
        if (r.terms.reservedFor != 0 && account != r.terms.reservedFor) return (false, TAKE_RESERVED);
        if (r.terms.reservedFor == 0 && r.terms.reservedSquad != 0) {
            // the squad's gate as it reads now (rhSquadCanCall), as rentalTake asks it
            (bool readable, bool member) = LibRental.squadMemberNow(r.terms.reservedSquad, account);
            if (!readable || !member) return (false, TAKE_RESERVED);
        }
        if (r.previous != 0 && st.rentals[r.previous].renter == account) return (false, TAKE_RETAKE);
        if (st.live[account] >= LibRental.maxLive()) return (false, TAKE_TOO_MANY);
        return (true, TAKE_OK);
    }

    /// @notice What a claim of running rental `id` would share out now: the Fuel earned since the last claim
    ///         and each party's part of it (all 0 when the Sendlings module can't say).
    function rentalPending(uint256 id)
        external
        view
        returns (uint256 earned, uint256 toLister, uint256 toRenter, uint256 toPartner)
    {
        LibRental.Rental storage r = LibRental.rental(id);
        earned = LibRental.pending(r);
        toRenter = (earned * r.terms.split[1]) / 100;
        toPartner = (earned * r.terms.split[2]) / 100;
        toLister = earned - toRenter - toPartner;
    }

    function rentalConfig() external view returns (RentalConfigView memory c) {
        LibRental.Storage storage st = LibRental.s();
        c.maxLive = uint16(LibRental.maxLive());
        c.maxLiveCap = LibRental.MAX_LIVE_CAP;
        c.grace = LibRental.grace();
        c.minGrace = LibRental.MIN_GRACE;
        c.maxGrace = LibRental.MAX_GRACE;
        c.minPeriod = LibRental.MIN_PERIOD;
        c.maxPeriod = LibRental.MAX_PERIOD;
        c.maxUpfront = LibRental.MAX_UPFRONT;
        c.escrow = LibRental.escrow();
        c.sendlingsLive = LibRental.sendlingsLive();
        c.count = st.count;
        c.activeCount = st.active.length;
        c.owedTotal = st.owedTotal;
        c.taken = st.taken;
        c.upfrontPaid = st.upfrontPaid;
        c.fuelSplit = st.fuelSplit;
    }
}
