// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

/**
 * @notice The cross-module surface of the Sendlings group (contracts/sendlings/SENDLINGS.md). Modules reach each
 *         other only through these self-calls. Accounts are Send IDs (rhAccounts). Every function marked
 *         "diamond only" checks `msg.sender == address(this)` and must never be relayable (rhRelay calls the
 *         diamond from itself, so a relayable hook would let anyone call it): each module's tests assert that.
 */
interface ISendlingView {
    /// @notice The Sendling a Send ID plays as (its avatar), or 0. Reads 0 once the account no longer holds it
    ///         (in a linked wallet or its vault) and no longer rents it.
    function sendlingActiveOf(uint256 account) external view returns (uint256 id);

    /// @notice Who plays a Sendling now: its renter's Send ID while a rental runs, else its holder's Send ID
    ///         (0 when the holder is no Send ID's wallet or vault, e.g. a listing escrow).
    function sendlingPlayerOf(uint256 id) external view returns (uint256 account);

    /// @notice [energy, grit, moxie, brains, eyeShape, eyeColour]: rolled base + tint pack + spent skill points,
    ///         plus what the Sendling itself wears (IWardrobeView.wardrobeBonusOf(id)).
    function sendlingTraitsOf(uint256 id) external view returns (int256[6] memory traits);

    /// @notice Its Shine Score: the rarity of its traits plus the shine of what it wears.
    function sendlingShineOf(uint256 id) external view returns (uint256 shine);

    /// @notice Its Shine Score counting only what travels with it (its own worn pieces and Season items; a borrowed
    ///         copy never counts): what a sale's condition (Bazaar Offers' minShine) and the Rally's Shine board read.
    function sendlingKeptShineOf(uint256 id) external view returns (uint256 shine);

    /// @notice A Toy Box's or Sendling's stage: 0 none, 1 sealed, 2 opening, 3 opened (its ten choices shown),
    ///         4 a Sendling, 5 sent off. An offer on a box pins the stage it was placed at.
    function sendlingStageOf(uint256 id) external view returns (uint8 stage);

    /// @notice A hash of what travels with it that only its holder can change (stage, what it wears that travels,
    ///         its pocket), for a loan that pins one exact Sendling, and its Fuel beside it (anyone may add Fuel, so a
    ///         pin holds Fuel as a floor, never in the hash); `readable` false when a module that is in doesn't answer.
    function sendlingTravelHashOf(uint256 id) external view returns (bool readable, bytes32 hash, uint256 fuel);

    function sendlingFriendshipOf(uint256 id) external view returns (uint256 friendship);

    function sendlingLevelOf(uint256 id) external view returns (uint256 xp, uint256 level);

    /// @notice Fuel the Sendling EARNED, all time: only what modules credited through `sendlingFuelCredit` (Rarity
    ///         Rally prizes and the like), never a player's own top-up (rentals split this, so a top-up made during a
    ///         rental is not shared out as income). Rises with every module credit, never falls.
    function sendlingFuelEarnedOf(uint256 id) external view returns (uint256 total);

    /// @notice True once the Toy Box was opened and a Sendling adopted (false for a sealed or opening box).
    function sendlingAdoptedOf(uint256 id) external view returns (bool);
}

interface ISendlingHooks {
    /// @notice Diamond only, never relayable: XP from another Sendlings module (a build, a rally entry).
    function sendlingGrantXp(uint256 id, uint256 xp, bytes32 reason) external;

    /// @notice Diamond only, never relayable: the rental module lends a Sendling's play to `account` until
    ///         `until` (account 0 ends the rental).
    function sendlingSetRenter(uint256 id, uint256 account, uint64 until) external;

    /// @notice Diamond only, never relayable: the calling module has just moved `amount` ledger SEND into the
    ///         sendling module's escrow; it becomes Fuel credited to `id`.
    function sendlingFuelCredit(uint256 id, uint256 amount) external;

    /// @notice Diamond only, never relayable: `sendlingFuelCredit` for something earned at `earnedAt` (a Rally
    ///         place: its season's end). Earned before a running rental began, it isn't rental income (it is Fuel,
    ///         but not Fuel earned).
    function sendlingFuelCreditEarned(uint256 id, uint256 amount, uint256 earnedAt) external;

    /// @notice Diamond only, never relayable: pays `amount` of `id`'s Fuel to `to`'s ledger SEND (the rental
    ///         module's revenue split). Reverts above the Sendling's Fuel.
    function sendlingFuelPay(uint256 id, address to, uint256 amount) external;
}

interface IWardrobeView {
    /// @notice What a SENDLING wears (owner decision 2026-11-03: worn items are escrowed and booked to the Sendling
    ///         and travel with it when it changes hands; Season Hall items count too): [energy, grit, moxie, brains]
    ///         and the shine of its items' tiers (Season items by their rarity) plus every complete outfit set.
    function wardrobeBonusOf(uint256 sendlingId) external view returns (int256[4] memory mods, uint256 shine);

    /// @notice The ledger id worn in each of the 16 slots (0 = empty): body, face, eyes, head, left hand,
    ///         right hand, back, trail, pet, backdrop, then six spare. A piece that fills several slots (a
    ///         two-handed toy) reads in each of them.
    function wardrobeWornOf(uint256 sendlingId) external view returns (uint256[16] memory ids);

    /// @notice What travels with the Sendling when it changes hands: its own escrowed pieces and Season Hall items
    ///         in every slot they fill; a borrowed copy's slots read 0 (a loan can end, or be pulled back, at any
    ///         time). Sale and loan conditions (Bazaar Offers' outfit pin, a Sendling's Shine there) read only this.
    function wardrobeKeptOf(uint256 sendlingId) external view returns (uint256[16] memory ids);

    /// @notice `wardrobeBonusOf` over only what travels (`wardrobeKeptOf`): no borrowed copy counts.
    function wardrobeKeptBonusOf(uint256 sendlingId) external view returns (int256[4] memory mods, uint256 shine);

    /// @notice When what the Sendling wears last changed (put on, taken off, a loan's copy pulled off; 0: never),
    ///         and how many of its slots hold a borrowed copy now.
    function wardrobeStateOf(uint256 sendlingId) external view returns (uint64 changedAt, uint256 borrowedSlots);
}

interface IWardrobeHooks {
    /// @notice Diamond only, never relayable: mints `amount` copies of wardrobe type `typeId` to `to`, within the
    ///         type's supply cap (reverts past it). The workshop's builds and Capsule Eggs use it.
    function wardrobeMintFor(address to, uint256 typeId, uint256 amount) external;

    /// @notice How many more copies of a type may ever be minted (cap minus minted).
    function wardrobeMintableOf(uint256 typeId) external view returns (uint256 left);

    /// @notice Diamond only, never relayable: everything a Sendling wears comes off and goes to `to`'s ledger
    ///         balance (a Send-off returns worn items to the holder); returns how many ids moved.
    function wardrobeReleaseAll(uint256 sendlingId, address to) external returns (uint256 moved);
}

interface IRallyHooks {
    /// @notice Diamond only, never relayable: what Sendling `sendlingId` keeps (its own pieces, never a borrowed copy)
    ///         just changed. Its Shine place in the running season goes and its Shine best there is forgotten: one
    ///         outfit counts toward one Sendling's place at a time, and a new outfit counts once it has stayed a week.
    function rallyOutfitChanged(uint256 sendlingId) external;

    /// @notice Diamond only, never relayable: Sendling `sendlingId` is being sent off. Its places on every board of
    ///         the running season go (a place that could never be paid), and its bests there are forgotten.
    function rallySentOff(uint256 sendlingId) external;
}

interface IPrizeDrawHooks {
    /// @notice Diamond only, never relayable: Prize Tickets a Send ID earned by playing (`reason` names how).
    ///         Tickets are only ever earned, never sold.
    function prizeDrawEarn(uint256 account, uint256 tickets, bytes32 reason) external;
}
