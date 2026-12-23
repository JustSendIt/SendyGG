// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibRhAccounts} from "../../sendrh/libraries/LibRhAccounts.sol";
import {LibWardrobe} from "./LibWardrobe.sol";

error SunkenAlreadyInitialized();
error SunkenBadConfig();
error SunkenBadChest(uint256 chest, uint256 chests);
error SunkenAlreadyFound(uint256 account, uint256 chest);
error SunkenNotInPool(uint256 typeId);
error SunkenNoAccount(uint256 account);

/// @notice The sunken treasure as the game reads it.
struct SunkenView {
    uint8 chests; // chests on the sea floor (numbered 0 to chests - 1)
    uint256[] pool; // the wardrobe types a chest may hold
    uint32 opened; // chests opened, by everyone
    uint32 finders; // Send IDs that opened at least one
}

interface ISunkenEvents {
    event SunkenSet(uint8 chests, uint256[] pool);
    event SunkenFound(uint256 indexed account, uint256 indexed chest, uint256 typeId, address to);
}

/**
 * @title LibSunken
 * @notice Sunken Treasure (contracts/sendlings/SUNKEN.md): chests on the floor of the deep sea in the 3D world. The
 *         game server sees who swims down to one and, as the operator, opens it for their Send ID: one wardrobe copy
 *         of a type from the Sunken Treasure's pool (water, ocean, pirate and gold pieces), minted where Season Hall's pieces
 *         land (the Send ID's first linked wallet, else its vault). Each Send ID opens each chest once; every chest
 *         stays for everyone else.
 * @dev    The copies are the wardrobe's own (`LibWardrobe.mint`, within each type's supply cap, refused while the
 *         wardrobe is paused). Where the chests lie and which piece a chest holds are the game server's; the chain
 *         holds how many chests there are, which types may come out and who opened which chest.
 */
library LibSunken {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.sendlings.sunken")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0xda4efe3384090fab1532cf4ea691c4fff85c152e5681ba60c5de9a266e52f000;
    /// @dev Pause key (and reentrancy lock) of the module.
    bytes32 internal constant MODULE = "sendlings.sunken";
    uint256 internal constant MAX_CHESTS = 64;
    uint256 internal constant MAX_POOL = 32;

    struct Storage {
        bool initialized;
        uint8 chests;
        uint32 opened;
        uint32 finders;
        uint256[] pool;
        mapping(uint256 => bool) inPool;
        mapping(uint256 => uint64) foundBy; // account => a bit per chest (bit 0: chest 0)
        mapping(uint256 => mapping(uint256 => uint256)) got; // account => chest => the type it held
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    /// @notice How many chests lie on the floor (1 to MAX_CHESTS; never fewer than before: an opened chest stays
    ///         opened) and the types they may hold (1 to MAX_POOL wardrobe types, none twice). What was opened keeps
    ///         what it held.
    function set(uint8 chests, uint256[] calldata pool) internal {
        Storage storage st = s();
        uint256 n = pool.length;
        if (chests == 0 || chests > MAX_CHESTS || chests < st.chests || n == 0 || n > MAX_POOL) revert SunkenBadConfig();
        for (uint256 i; i < st.pool.length; ++i) delete st.inPool[st.pool[i]];
        delete st.pool;
        for (uint256 i; i < n; ++i) {
            uint256 t = pool[i];
            LibWardrobe.typeOf(t); // (an unknown type is refused by the wardrobe)
            if (st.inPool[t]) revert SunkenBadConfig();
            st.inPool[t] = true;
            st.pool.push(t);
        }
        st.chests = chests;
        emit ISunkenEvents.SunkenSet(chests, pool);
    }

    /// @notice Where a chest's piece for `account` lands: its first linked wallet, else its vault.
    function deliveryOf(uint256 account) internal view returns (address) {
        address[] storage ws = LibRhAccounts.walletsOf(account);
        return ws.length != 0 ? ws[0] : LibWardrobe.vaultOf(account);
    }
}
