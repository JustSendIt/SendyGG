// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {IDiamondCut} from "../interfaces/IDiamondCut.sol";
import {LibDiamond} from "../libraries/LibDiamond.sol";
import {LibCutTimelock, CutNotProposed} from "../libraries/LibCutTimelock.sol";

/// @title DiamondCutFacet
/// @notice Owner-only upgrade entry point of the Send diamond (ERC-2535 `diamondCut`), behind a per-chain
///         timelock (LibCutTimelock, GOVERNANCE.md). While the chain's delay is 0 (the practice chain always;
///         any chain until its owner arms it) `diamondCut` runs at once, as ERC-2535 describes. Once a delay is
///         set, a cut is first proposed in public (`diamondProposeCut`, event `DiamondCutProposed` with the
///         whole cut), waits the delay, and only then runs through the same `diamondCut` call: everyone who
///         holds value here sees every code change before it can take effect, and the owner can call it off.
contract DiamondCutFacet is IDiamondCut {
    /// @notice A cut was proposed: it may run from `readyAt` (for LibCutTimelock.EXECUTE_WINDOW), by the owner
    ///         calling `diamondCut` with exactly these arguments.
    event DiamondCutProposed(bytes32 indexed id, FacetCut[] diamondCut, address init, bytes initCalldata, uint64 readyAt);
    /// @notice The owner called a proposed cut off.
    event DiamondCutCancelled(bytes32 indexed id);
    /// @notice The delay between proposing a cut and running it is `delay` seconds from `effectiveAt`.
    event DiamondCutDelaySet(uint64 delay, uint64 effectiveAt);

    /// @inheritdoc IDiamondCut
    /// @dev With a delay in force, only a cut proposed with these exact arguments, matured and not lapsed.
    function diamondCut(FacetCut[] calldata _diamondCut, address _init, bytes calldata _calldata)
        external
        override
    {
        LibDiamond.enforceIsContractOwner();
        LibCutTimelock.consume(keccak256(abi.encode(_diamondCut, _init, _calldata)));
        LibDiamond.diamondCut(_diamondCut, _init, _calldata);
    }

    /// @notice Proposes a cut in public: it may run after the chain's delay, through `diamondCut` with the
    ///         same arguments. Nothing changes until then. Only while a delay is in force (`CutDelayNotSet`).
    /// @return id the cut's id (the hash of its arguments)
    /// @return readyAt when it may run
    function diamondProposeCut(FacetCut[] calldata _diamondCut, address _init, bytes calldata _calldata)
        external
        returns (bytes32 id, uint64 readyAt)
    {
        LibDiamond.enforceIsContractOwner();
        id = keccak256(abi.encode(_diamondCut, _init, _calldata));
        readyAt = LibCutTimelock.propose(id);
        emit DiamondCutProposed(id, _diamondCut, _init, _calldata, readyAt);
    }

    /// @notice Calls a proposed cut off.
    function diamondCancelCut(bytes32 id) external {
        LibDiamond.enforceIsContractOwner();
        LibCutTimelock.Storage storage st = LibCutTimelock.s();
        if (st.readyAt[id] == 0) revert CutNotProposed(id);
        delete st.readyAt[id];
        emit DiamondCutCancelled(id);
    }

    /// @notice Sets the delay between proposing a cut and running it (at most 30 days; never on the practice
    ///         chain). A longer delay is in force at once; a shorter one only after the delay it replaces.
    function diamondSetCutDelay(uint64 delay) external {
        LibDiamond.enforceIsContractOwner();
        emit DiamondCutDelaySet(delay, LibCutTimelock.setDelay(delay));
    }

    /// @notice The delay in force now, and a shorter one waiting to take over (`pendingAt` 0: none).
    function diamondCutDelay() external view returns (uint64 delay, uint64 pendingDelay, uint64 pendingAt) {
        LibCutTimelock.Storage storage st = LibCutTimelock.s();
        delay = LibCutTimelock.delay();
        if (st.pendingAt != 0 && block.timestamp < st.pendingAt) (pendingDelay, pendingAt) = (st.pendingDelay, st.pendingAt);
    }

    /// @notice When proposed cut `id` may run (0: not proposed, run or called off), and until when.
    function diamondCutReadyAt(bytes32 id) external view returns (uint64 readyAt, uint64 expiresAt) {
        readyAt = LibCutTimelock.s().readyAt[id];
        if (readyAt != 0) expiresAt = readyAt + LibCutTimelock.EXECUTE_WINDOW;
    }

    /// @notice The id of a cut with these arguments.
    function diamondCutId(FacetCut[] calldata _diamondCut, address _init, bytes calldata _calldata)
        external
        pure
        returns (bytes32)
    {
        return keccak256(abi.encode(_diamondCut, _init, _calldata));
    }
}
