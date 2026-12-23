// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {IERC6909} from "../interfaces/IERC6909.sol";
import {LibGuard} from "../libraries/LibGuard.sol";

/// @notice `owner` holds less of `id` than the operation needs.
error LedgerInsufficientBalance(address owner, uint256 id, uint256 balance, uint256 needed);
/// @notice `spender` may move less of `owner`'s `id` than it tried to.
error LedgerInsufficientAllowance(address owner, address spender, uint256 id, uint256 allowance, uint256 needed);
/// @notice Tokens cannot be minted or moved to address(0); burn them instead.
error LedgerZeroAddress();
/// @notice Unique (NFT-like) ids exist once and are minted, moved and burned
///         in amounts of exactly 1 (never 0).
error LedgerUniqueAmount(uint256 id, uint256 amount);
/// @notice A unique id that already exists cannot be minted again.
error LedgerUniqueExists(uint256 id);
/// @notice The sub-id does not fit below the kind byte.
error LedgerBadSubId(uint256 sub);

/**
 * @title LibLedger
 * @notice The one ledger of the Send diamond (ERC-6909). SEND is the only
 *         token the diamond deals in: the real $SEND ERC-20, deposited 1:1 as
 *         ledger id `SEND`. ETH, the chain's native coin, is the only other
 *         currency (ledger id `ETH`). Every price, fee, reward and payout in
 *         every module is SEND or ETH. The diamond never mints a currency.
 *         What else the ledger records are items and receipts, not currencies:
 *         LP shares, staking positions, heroes, gear, drops, crafting items,
 *         treasures and season items. Keeping them here, instead of in
 *         ERC-20/ERC-721 contracts, lets modules compose inside one address,
 *         and no two facets ever claim the same `balanceOf`/`transferFrom`
 *         selector.
 * @dev    Id layout: the top byte is the kind, the low 248 bits the sub-id.
 *         Kind 0 holds the two currencies. Unique kinds (staking positions,
 *         heroes, gear, drops) exist once, have supply 1, and record their
 *         holder in `uniqueOwner`.
 *
 *         Modules hold the tokens they custody in their own escrow account
 *         (`escrow(module)`), a keyless address derived from the module name,
 *         never in another module's. Only a module's own code moves tokens
 *         out of its escrow, so a fault in one module cannot spend another's.
 *
 *         ETH enters the ledger as id `ETH` (1:1 with the ETH the ledger
 *         holds) and SEND as id `SEND` (1:1 with the $SEND the ledger holds,
 *         counted in `sendHeld`). Only LedgerFacet's deposit and withdraw
 *         functions talk to anything outside the diamond; no module ever
 *         calls out, which keeps the reentrancy surface to those four
 *         functions.
 */
library LibLedger {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.ledger")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0x3afb45d409f15ba26b9820ee79f91ac80eaaa3ddfc790fb6725af6631fefd500;

    /// @dev Pause key (and reentrancy lock) of the ledger module.
    bytes32 internal constant MODULE = "ledger";

    // The two currencies (kind 0). No other kind-0 id is ever used.
    uint256 internal constant ETH = 1; // the chain's native coin, deposited 1:1
    uint256 internal constant SEND = 2; // the $SEND ERC-20, deposited 1:1

    uint8 internal constant KIND_FUNGIBLE = 0;
    uint8 internal constant KIND_LP = 1; // AMM pool shares, fungible, sub = pool id
    uint8 internal constant KIND_STAKE = 2; // staking positions, unique, sub = position id
    uint8 internal constant KIND_HERO = 3; // Kingdoms heroes, unique, sub = hero id
    uint8 internal constant KIND_ITEM = 4; // stackable items (potions, materials), fungible, sub = item type
    uint8 internal constant KIND_GEAR = 5; // equipment, unique, sub = gear id
    uint8 internal constant KIND_DROP = 6; // launchpad NFTs, unique, sub = collection << 64 | serial
    // 7 is retired (it was launch tokens; the diamond launches none).
    uint8 internal constant KIND_TREASURE = 8; // treasures, fungible, sub = treasure type
    uint8 internal constant KIND_SEASON = 9; // Season Hall's items, fungible (one per claim), sub = season item id

    struct Meta {
        string name;
        string symbol;
        uint8 decimals;
        bool set;
    }

    /// @custom:storage-location erc7201:send.ledger
    struct Storage {
        mapping(address => mapping(uint256 => uint256)) balanceOf;
        mapping(address => mapping(address => mapping(uint256 => uint256))) allowance;
        mapping(address => mapping(address => bool)) isOperator;
        mapping(uint256 => uint256) totalSupply;
        mapping(uint256 => address) uniqueOwner;
        mapping(uint256 => Meta) meta;
        bool initialized;
        address sendToken; // the $SEND ERC-20, fixed at install
        uint256 sendHeld; // $SEND the ledger holds as backing for id SEND
        // appended: when each unique id last changed hands (0 = never since it
        // was minted), so a module can tell a long-held item from a rented one
        mapping(uint256 => uint256) movedAt;
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    // ------------------------------------------------------------------
    // ids
    // ------------------------------------------------------------------

    function makeId(uint8 kind, uint256 sub) internal pure returns (uint256) {
        if (sub >> 248 != 0) revert LedgerBadSubId(sub);
        return (uint256(kind) << 248) | sub;
    }

    function kindOf(uint256 id) internal pure returns (uint8) {
        return uint8(id >> 248);
    }

    function subOf(uint256 id) internal pure returns (uint256) {
        return id & ((uint256(1) << 248) - 1);
    }

    function isUnique(uint256 id) internal pure returns (bool) {
        uint8 k = kindOf(id);
        return k == KIND_STAKE || k == KIND_HERO || k == KIND_GEAR || k == KIND_DROP;
    }

    /// @notice The keyless account a module keeps its custody in.
    function escrow(bytes32 module) internal pure returns (address) {
        return address(uint160(uint256(keccak256(abi.encode("send.escrow", module)))));
    }

    // ------------------------------------------------------------------
    // reads
    // ------------------------------------------------------------------

    function balanceOf(address owner, uint256 id) internal view returns (uint256) {
        return s().balanceOf[owner][id];
    }

    function totalSupply(uint256 id) internal view returns (uint256) {
        return s().totalSupply[id];
    }

    /// @notice Holder of a unique id, or address(0) if it does not exist.
    function ownerOf(uint256 id) internal view returns (address) {
        return s().uniqueOwner[id];
    }

    // ------------------------------------------------------------------
    // writes (modules call these; none of them checks allowances)
    // ------------------------------------------------------------------

    function mint(address to, uint256 id, uint256 amount) internal {
        if (to == address(0)) revert LedgerZeroAddress();
        Storage storage st = s();
        if (isUnique(id)) {
            if (amount != 1) revert LedgerUniqueAmount(id, amount);
            if (st.totalSupply[id] != 0) revert LedgerUniqueExists(id);
            st.uniqueOwner[id] = to;
        }
        st.totalSupply[id] += amount;
        st.balanceOf[to][id] += amount;
        emit IERC6909.Transfer(msg.sender, address(0), to, id, amount);
    }

    function burn(address from, uint256 id, uint256 amount) internal {
        Storage storage st = s();
        bool unique = isUnique(id);
        if (unique && amount != 1) revert LedgerUniqueAmount(id, amount);
        uint256 balance = st.balanceOf[from][id];
        if (balance < amount) revert LedgerInsufficientBalance(from, id, balance, amount);
        if (unique) delete st.uniqueOwner[id];
        unchecked {
            st.balanceOf[from][id] = balance - amount;
            st.totalSupply[id] -= amount;
        }
        emit IERC6909.Transfer(msg.sender, from, address(0), id, amount);
    }

    /// @notice Moves tokens without an allowance check. Modules use it for
    ///         their caller's own tokens and for their own escrow only.
    function move(address from, address to, uint256 id, uint256 amount) internal {
        if (to == address(0)) revert LedgerZeroAddress();
        Storage storage st = s();
        bool unique = isUnique(id);
        // A unique id moves in amounts of exactly 1: a 0-amount move of an id
        // the caller does not hold would still log Transfer(holder -> anyone).
        if (unique && amount != 1) revert LedgerUniqueAmount(id, amount);
        uint256 balance = st.balanceOf[from][id];
        if (balance < amount) revert LedgerInsufficientBalance(from, id, balance, amount);
        if (unique) {
            st.uniqueOwner[id] = to;
            if (from != to) st.movedAt[id] = block.timestamp;
        }
        unchecked {
            st.balanceOf[from][id] = balance - amount;
        }
        st.balanceOf[to][id] += amount;
        emit IERC6909.Transfer(msg.sender, from, to, id, amount);
    }

    /// @notice Spends `spender`'s allowance over `owner`'s `id`. Operators and
    ///         the owner itself spend freely; a max allowance never decreases.
    function spendAllowance(address owner, address spender, uint256 id, uint256 amount) internal {
        Storage storage st = s();
        if (owner == spender || st.isOperator[owner][spender]) return;
        uint256 allowed = st.allowance[owner][spender][id];
        if (allowed != type(uint256).max) {
            if (allowed < amount) revert LedgerInsufficientAllowance(owner, spender, id, allowed, amount);
            unchecked {
                st.allowance[owner][spender][id] = allowed - amount;
            }
        }
    }

    /// @notice Credits `msg.value` to the caller as ledger ETH. Call it once,
    ///         at the top of a payable entry point, never twice in one call.
    ///         Refused while the ledger module is paused, like
    ///         `ledgerDepositEth`: pausing the ledger stops ETH entering
    ///         through every module, not only through LedgerFacet.
    function wrapValue() internal {
        if (msg.value != 0) {
            LibGuard.enforceNotPaused(MODULE);
            mint(msg.sender, ETH, msg.value);
        }
    }

    /// @notice `wrapValue` that works even while the ledger is paused, for
    ///         payments a deadline runs against (repaying a loan): a pause
    ///         must never be what makes someone miss one.
    function wrapValueEvenIfPaused() internal {
        if (msg.value != 0) mint(msg.sender, ETH, msg.value);
    }

    function setMeta(uint256 id, string memory name, string memory symbol, uint8 decimals) internal {
        s().meta[id] = Meta({name: name, symbol: symbol, decimals: decimals, set: true});
    }

    /// @notice True for the two currencies, ETH and SEND.
    function isCurrency(uint256 id) internal pure returns (bool) {
        return id == ETH || id == SEND;
    }
}
