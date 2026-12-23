// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibRhAccounts} from "../sendrh/libraries/LibRhAccounts.sol";
import {LibSendlingIds} from "./libraries/LibSendlingIds.sol";
import {IWardrobeHooks, IRallyHooks} from "./interfaces/ISendlings.sol";
import "./libraries/LibSendling.sol";
import {LibSendlingStats} from "./libraries/LibSendlingStats.sol";

/**
 * @title SendlingFuelFacet
 * @notice Fuel (SEND credited to a Sendling itself), the Send-off, and the hooks the other Sendlings modules reach
 *         by self-call (contracts/sendlings/interfaces/ISendlings.sol): XP grants, the renter, Fuel credits and
 *         Fuel payouts. Fuel, unfuel and the Send-off move SEND, so they are the wallet's own calls.
 * @dev    Fuel sits in this module's escrow (`LibLedger.escrow("sendlings.sendling")`), booked to the Sendling's
 *         ledger id: it changes hands with the Sendling through any sale, listing or loan, and nothing is left
 *         with a seller. Only the holder's Send ID takes it out, never while the Sendling sits in another module's
 *         escrow (no Send ID holds it there) or is rented out. The hooks check `msg.sender == address(this)` and
 *         refuse any selector the owner marked relayable, so the relay can never reach them.
 */
contract SendlingFuelFacet is Guarded {
    bytes32 private constant MODULE = LibSendling.MODULE;

    /// @notice Puts `amount` of the calling wallet's ledger SEND into Sendling `id` as Fuel. Anyone may fuel any
    ///         adopted Sendling; only its holder takes Fuel out. A top-up is Fuel, not earnings: it never counts in
    ///         `sendlingFuelEarnedOf` (rentals split earnings). Never relayed (it moves SEND).
    function sendlingFuel(uint256 id, uint256 amount) external nonReentrant(MODULE) whenNotPaused(MODULE) {
        uint256 account = LibRhAccounts.walletActor();
        LibRhAccounts.requireActive(account);
        if (amount == 0) revert SendlingZeroAmount();
        SendlingRecord storage r = LibSendling.recordIn(id, SL_ADOPTED);
        LibLedger.move(msg.sender, LibSendling.escrow(), LibLedger.SEND, amount);
        uint256 fuel = _credit(r, amount, false);
        emit ISendlingEvents.SendlingFuelled(id, msg.sender, amount, fuel);
        if (amount >= LibSendPower.DUST_SEND) LibSendPower.earn(msg.sender, LibSendPower.SENDLING_FUEL, bytes32(0));
    }

    /// @notice Takes `amount` of Sendling `id`'s Fuel back to the calling wallet's ledger SEND, down to its stake
    ///         (the minimum fixed at adoption; all of it comes back at a Send-off). By its holder's Send ID only (a
    ///         linked wallet or its vault holds it), never while it sits in another module's escrow or is rented out.
    ///         Open while the module is paused: a pause never traps SEND. Never relayed.
    function sendlingUnfuel(uint256 id, uint256 amount) external nonReentrant(MODULE) {
        uint256 account = LibRhAccounts.walletActor();
        SendlingRecord storage r = LibSendling.recordIn(id, SL_ADOPTED);
        LibSendling.requireHolder(account, id, r);
        if (amount == 0) revert SendlingZeroAmount();
        uint256 fuel = _debit(id, r, amount);
        LibLedger.move(LibSendling.escrow(), msg.sender, LibLedger.SEND, amount);
        emit ISendlingEvents.SendlingUnfuelled(id, msg.sender, amount, fuel);
    }

    /// @notice Sends Sendling `id` off: its ride-along XP is settled, everything it wears comes off to the calling
    ///         wallet (the wardrobe module's `wardrobeReleaseAll`, when the diamond has one), the XP it earned passes to
    ///         `toId` (another live Sendling the same Send ID holds; never the XP of the level it started at,
    ///         SENDLINGSTATS.md, so boxes can't be farmed for XP), all its Fuel (stake included) returns to the calling
    ///         wallet, its name, jobs, rider and active pointer are cleared, it is burned, and the wallet gets one
    ///         Sendy Spark (a workshop material). By its holder's Send ID, not while rented out or in another
    ///         module's escrow, and not while its pocket (the sendlingPocket module) holds anything: the holder takes
    ///         every token out first. Its places on the running season's Rarity Rally boards go at once
    ///         (`rallySentOff`, when the rally module is in). Never relayed (it moves SEND).
    function sendlingSendOff(uint256 id, uint256 toId) external nonReentrant(MODULE) whenNotPaused(MODULE) {
        uint256 account = LibRhAccounts.walletActor();
        LibRhAccounts.requireActive(account);
        SendlingRecord storage r = LibSendling.recordIn(id, SL_ADOPTED);
        LibSendling.requireHolder(account, id, r);
        if (toId == id) revert SendlingBadHeir(id, toId);
        SendlingRecord storage heir = LibSendling.recordIn(toId, SL_ADOPTED);
        if (!LibSendling.holds(account, toId)) revert SendlingBadHeir(id, toId);
        uint256 inPocket = LibSendling.pocketTokens(id);
        if (inPocket != 0) revert SendlingPocketNotEmpty(id, inPocket);

        LibSendling.settleRide(id);
        uint256 worn = LibSendling.hasWardrobe() ? IWardrobeHooks(address(this)).wardrobeReleaseAll(id, msg.sender) : 0;
        // its Rarity Rally places in the running season go now (a place it could never be paid), so its heir's
        // place is never a second one beside it
        if (LibSendling.served(IRallyHooks.rallySentOff.selector)) IRallyHooks(address(this)).rallySentOff(id);
        uint256 startXp = LibSendlingStats.s().stats[id].startXp;
        uint256 xp = r.xp > startXp ? r.xp - startXp : 0;
        LibSendling.addXp(toId, heir, xp, LibSendling.XP_SEND_OFF);
        uint256 fuel = _retire(account, id, r);
        _yield(fuel);
        emit ISendlingEvents.SendlingSentOff(id, toId, account, xp, fuel, worn);
        LibSendPower.earn(msg.sender, LibSendPower.SENDLING_SEND_OFF, LibSendPower.ref1(id));
    }

    /// @dev Clears everything a sent-off Sendling had (name, active pointer, rider, jobs, renter, Fuel, XP), books
    ///      its Fuel out of the escrow's total and burns it where it is held. Returns the Fuel to hand back.
    function _retire(uint256 account, uint256 id, SendlingRecord storage r) private returns (uint256 fuel) {
        LibSendling.Storage storage st = LibSendling.s();
        fuel = r.fuel;
        if (r.nameKey != 0) delete st.nameOf[r.nameKey];
        if (st.active[account] == id) delete st.active[account];
        delete st.riderOf[id];
        if (fuel != 0) st.fuelTotal -= fuel;
        r.fuel = 0;
        r.minFuel = 0;
        r.xp = 0;
        r.nameKey = 0;
        r.renter = 0;
        r.rentUntil = 0;
        delete r.jobs;
        r.status = SL_SENT_OFF;
        LibLedger.burn(LibLedger.ownerOf(id), id, 1);
    }

    /// @dev The Send-off's yield to the calling wallet: the Fuel back and one Sendy Spark.
    function _yield(uint256 fuel) private {
        if (fuel != 0) LibLedger.move(LibSendling.escrow(), msg.sender, LibLedger.SEND, fuel);
        uint256 spark = LibSendlingIds.workshopId(LibSendlingIds.SPARK);
        if (!LibLedger.s().meta[spark].set) LibLedger.setMeta(spark, "Sendy Spark", "SPARK", 0);
        LibLedger.mint(msg.sender, spark, 1);
    }

    // ------------------------------------------------------------------
    // the hooks (diamond only, never relayable)
    // ------------------------------------------------------------------

    /// @notice Diamond only, never relayable: `xp` XP for adopted Sendling `id` from another Sendlings module (a
    ///         build, a rally entry), at most 1,000 a call and 5,000 a Sendling a UTC day (beyond that it adds
    ///         what is left of the day). Refused while the module is paused: callers should treat it as optional.
    function sendlingGrantXp(uint256 id, uint256 xp, bytes32 reason) external nonReentrant(MODULE) whenNotPaused(MODULE) {
        LibSendling.requireDiamond();
        SendlingRecord storage r = LibSendling.recordIn(id, SL_ADOPTED);
        if (xp == 0 || xp > LibSendling.GRANT_MAX) revert SendlingBadCount(xp, LibSendling.GRANT_MAX);
        uint64 today = LibSendling.day();
        if (r.grantDay != today) {
            r.grantDay = today;
            r.grantToday = 0;
        }
        uint256 room = LibSendling.GRANT_DAY_CAP - r.grantToday;
        if (xp > room) xp = room;
        r.grantToday += uint64(xp);
        LibSendling.addXp(id, r, xp, reason);
    }

    /// @notice Diamond only, never relayable: the rental module lends Sendling `id`'s play to Send ID `account`
    ///         until `until` (account 0 ends the rental). While it runs the renter is its player: pats, the active
    ///         Sendling and XP claims are the renter's, and the holder can't unfuel, send off, rename or respec it.
    ///         A new renter starts the rental's window (`rentFrom`, now); the same renter again is an extension,
    ///         which moves only `rentUntil`, so what was earned inside the window stays the rental's.
    function sendlingSetRenter(uint256 id, uint256 account, uint64 until) external nonReentrant(MODULE) {
        LibSendling.requireDiamond();
        SendlingRecord storage r = LibSendling.recordIn(id, SL_ADOPTED);
        if (account == 0) {
            r.renter = 0;
            r.rentUntil = 0;
            until = 0;
        } else {
            LibRhAccounts.requireExists(account);
            if (until <= block.timestamp) revert SendlingBadUntil(until);
            // a new rental starts its window; an extension (the same renter, the rental's own later end) doesn't
            if (r.renter != uint64(account)) r.rentFrom = uint64(block.timestamp);
            r.renter = uint64(account);
            r.rentUntil = until;
        }
        emit ISendlingEvents.SendlingRenterSet(id, account, until);
    }

    /// @notice Diamond only, never relayable: the calling module has just moved `amount` ledger SEND into this
    ///         module's escrow; it becomes Fuel credited to adopted Sendling `id`, and counts as Fuel it earned
    ///         (`sendlingFuelEarnedOf`). Refused when the escrow does not hold it (Fuel is always backed). Open while
    ///         paused: the SEND has already arrived.
    function sendlingFuelCredit(uint256 id, uint256 amount) external nonReentrant(MODULE) {
        LibSendling.requireDiamond();
        _creditEarned(id, amount, block.timestamp);
    }

    /// @notice Diamond only, never relayable: `sendlingFuelCredit` for something earned at `earnedAt` (a Rally place:
    ///         the last second its board could change). While a rental is in place (from its take until the rental
    ///         module ends it, whatever the clock says), only what was earned inside its window [rentFrom, rentUntil)
    ///         is rental income; anything earned before the window or after its period is the holder's: it becomes
    ///         Fuel but not Fuel earned (`sendlingFuelEarnedOf`, what a rental splits).
    function sendlingFuelCreditEarned(uint256 id, uint256 amount, uint256 earnedAt) external nonReentrant(MODULE) {
        LibSendling.requireDiamond();
        _creditEarned(id, amount, earnedAt);
    }

    /// @dev The credit itself: callers check requireDiamond() first.
    function _creditEarned(uint256 id, uint256 amount, uint256 earnedAt) private {
        if (amount == 0) revert SendlingZeroAmount();
        SendlingRecord storage r = LibSendling.recordIn(id, SL_ADOPTED);
        uint256 needed = LibSendling.s().fuelTotal + amount;
        uint256 balance = LibLedger.balanceOf(LibSendling.escrow(), LibLedger.SEND);
        if (balance < needed) revert SendlingFuelUnbacked(balance, needed);
        // judged by the rental's own window, not by the clock: a rental still in place after its period (before the
        // rental module ends it) never shares what was earned outside [rentFrom, rentUntil)
        bool outside = r.renter != 0 && (earnedAt < r.rentFrom || earnedAt >= r.rentUntil);
        uint256 fuel = _credit(r, amount, !outside);
        emit ISendlingEvents.SendlingFuelCredited(id, amount, fuel);
    }

    /// @notice Diamond only, never relayable: pays `amount` of Sendling `id`'s Fuel to `to`'s ledger SEND (the
    ///         rental module's revenue split). Reverts above the Sendling's Fuel, and never dips into its stake
    ///         (only Fuel above the minimum fixed at adoption is paid). Open while paused, as a payout.
    function sendlingFuelPay(uint256 id, address to, uint256 amount) external nonReentrant(MODULE) {
        LibSendling.requireDiamond();
        if (to == address(0)) revert SendlingZeroAddress();
        if (amount == 0) revert SendlingZeroAmount();
        SendlingRecord storage r = LibSendling.recordIn(id, SL_ADOPTED);
        uint256 fuel = _debit(id, r, amount);
        LibLedger.move(LibSendling.escrow(), to, LibLedger.SEND, amount);
        emit ISendlingEvents.SendlingFuelPaid(id, to, amount, fuel);
    }

    /// @dev Books `amount` more Fuel to the Sendling; `earned` (a module's credit through the hook, never a
    ///      player's own top-up) also raises what `sendlingFuelEarnedOf` counts.
    function _credit(SendlingRecord storage r, uint256 amount, bool earned) private returns (uint256 fuel) {
        fuel = r.fuel + amount;
        r.fuel = uint128(fuel);
        if (earned) r.fuelEarned += uint128(amount);
        LibSendling.s().fuelTotal += amount;
    }

    function _debit(uint256 id, SendlingRecord storage r, uint256 amount) private returns (uint256 fuel) {
        uint256 have = r.fuel;
        uint256 free = have > r.minFuel ? have - r.minFuel : 0;
        if (amount > free) revert SendlingNotEnoughFuel(id, free, amount);
        fuel = have - amount;
        r.fuel = uint128(fuel);
        LibSendling.s().fuelTotal -= amount;
    }
}
