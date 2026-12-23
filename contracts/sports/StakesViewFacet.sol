// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../ledger/LibLedger.sol";
import "./libraries/LibStakes.sol";

/// @title StakesViewFacet
/// @notice Reads of the sports stakes (contracts/sports/STAKES.md).
contract StakesViewFacet {
    /// @notice Pot `id`: its terms, its state and who locked in (with the wallet each paid from).
    function stakesPot(uint256 id) external view returns (StakesPot memory) {
        return LibStakes.pot(id);
    }

    /// @notice How many pots have been opened (ids run 1 to this).
    function stakesCount() external view returns (uint256) {
        return LibStakes.s().count;
    }

    /// @notice Whether Send ID `account` locked into pot `id` (its seat, 1-based; 0: not in).
    function stakesSeatOf(uint256 id, uint256 account) external view returns (uint256) {
        return LibStakes.s().seatOf[id][account];
    }

    /// @notice The owner's limits for new pots.
    function stakesConfig() external view returns (StakesConfig memory) {
        return LibStakes.s().config;
    }

    /// @notice The books: what open and started pots hold, against the escrow's ledger balances (always equal).
    function stakesTotals() external view returns (uint256 heldEth, uint256 heldSend, uint256 escrowEth, uint256 escrowSend) {
        LibStakes.Storage storage st = LibStakes.s();
        address e = LibStakes.escrow();
        return (st.held[uint8(LibLedger.ETH)], st.held[uint8(LibLedger.SEND)], LibLedger.balanceOf(e, LibLedger.ETH), LibLedger.balanceOf(e, LibLedger.SEND));
    }

    /// @notice Whether new pots may be opened on this chain (practice chains only).
    function stakesOnThisChain() external view returns (bool) {
        return block.chainid == LibStakes.PRACTICE_CHAIN || block.chainid == LibStakes.TESTNET_CHAIN;
    }
}
