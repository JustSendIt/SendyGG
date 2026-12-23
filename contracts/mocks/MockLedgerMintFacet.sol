// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibRandom} from "../libraries/LibRandom.sol";

/// @dev Test-only. Lets module tests mint any ledger id and draw randomness
///      without going through a module. Never cut into a real diamond: it is
///      an owner-only mint of everything, heroes included, and SEND it mints
///      has no $SEND behind it (use SendFixture.giveSend for backed SEND).
contract MockLedgerMintFacet is Guarded {
    event MockRoll(uint256 value);

    function mockLedgerMint(address to, uint256 id, uint256 amount) external onlyOwner {
        LibLedger.mint(to, id, amount);
    }

    function mockLedgerSetMeta(uint256 id, string calldata name, string calldata symbol, uint8 decimals) external onlyOwner {
        LibLedger.setMeta(id, name, symbol, decimals);
    }

    function mockRoll(bytes32 salt) external returns (uint256 value) {
        value = LibRandom.next(salt);
        emit MockRoll(value);
    }
}
