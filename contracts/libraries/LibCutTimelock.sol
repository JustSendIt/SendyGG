// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

/// @notice The practice chain (31337) never waits on a cut: its server upgrades the world at each deploy.
error CutDelayNotOnPracticeChain();
/// @notice The delay asked for is above the cap.
error CutDelayTooLong(uint64 delay, uint64 max);
/// @notice A delay is set: this cut must be proposed first (`diamondProposeCut`) and wait it out.
error CutNotProposed(bytes32 id);
/// @notice No delay is in force on this chain: there is nothing to wait out, `diamondCut` runs the cut at once.
error CutDelayNotSet();
/// @notice This exact cut is already proposed.
error CutAlreadyProposed(bytes32 id, uint64 readyAt);
/// @notice The proposed cut's delay is not over.
error CutNotReady(bytes32 id, uint64 readyAt);
/// @notice The proposed cut was not run inside its window: propose it again.
error CutExpired(bytes32 id, uint64 expiredAt);

/**
 * @title LibCutTimelock
 * @notice The wait between proposing a `diamondCut` and running it (the audit of 2026-12-08: one key could change
 *         all code in one transaction). The delay is per chain: 0 on the practice chain (31337), always, and 0 on
 *         any chain until its owner arms it (`diamondSetCutDelay`), which the deploy script does last, once the
 *         world is built. While a delay is set, `diamondCut` runs only a cut that was proposed in public
 *         (`DiamondCutProposed` carries all of it) and has waited the delay; a proposal not run within
 *         `EXECUTE_WINDOW` of maturing lapses. Raising the delay takes effect at once; lowering it waits out the
 *         delay it replaces, so a stolen key cannot switch the wait off and cut in the same breath.
 * @dev    Its own ERC-7201 namespace: LibDiamond's storage is untouched.
 */
library LibCutTimelock {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.diamond.cuttimelock")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0x6b4a499844ebd2f267c8ca4adb01584d8420aae833f85c960705c5d0e20a2500;

    uint256 internal constant PRACTICE_CHAIN = 31337;
    uint64 internal constant MAX_DELAY = 30 days;
    /// @dev A matured proposal may be run for this long, then it lapses (an old approval is not a standing one).
    uint64 internal constant EXECUTE_WINDOW = 14 days;

    /// @custom:storage-location erc7201:send.diamond.cuttimelock
    struct Storage {
        uint64 delay; // seconds a proposed cut waits (0: cuts run at once)
        uint64 pendingDelay; // a lower delay the owner asked for ...
        uint64 pendingAt; // ... and when it takes over (0: none pending)
        mapping(bytes32 => uint64) readyAt; // cut id → when it may run (0: not proposed)
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    /// @notice The delay in force now: 0 on the practice chain; otherwise the owner's, a pending lower one
    ///         taking over once the delay it replaces has passed.
    function delay() internal view returns (uint64) {
        if (block.chainid == PRACTICE_CHAIN) return 0;
        Storage storage st = s();
        if (st.pendingAt != 0 && block.timestamp >= st.pendingAt) return st.pendingDelay;
        return st.delay;
    }

    /// @notice Sets the delay. Longer (or the same): at once. Shorter: after the current delay.
    /// @return effectiveAt when `newDelay` is in force
    function setDelay(uint64 newDelay) internal returns (uint64 effectiveAt) {
        if (block.chainid == PRACTICE_CHAIN && newDelay != 0) revert CutDelayNotOnPracticeChain();
        if (newDelay > MAX_DELAY) revert CutDelayTooLong(newDelay, MAX_DELAY);
        Storage storage st = s();
        uint64 current = delay();
        st.delay = current; // a pending change that has taken over is now simply the delay
        if (newDelay >= current) {
            st.delay = newDelay;
            st.pendingDelay = 0;
            st.pendingAt = 0;
            return uint64(block.timestamp);
        }
        effectiveAt = uint64(block.timestamp) + current;
        st.pendingDelay = newDelay;
        st.pendingAt = effectiveAt;
    }

    /// @notice Records cut `id` as proposed now. Only while a delay is in force: a proposal made with none would
    ///         be ready at once, and would stay runnable for `EXECUTE_WINDOW` after a delay was armed over it.
    /// @return readyAt when it may run
    function propose(bytes32 id) internal returns (uint64 readyAt) {
        Storage storage st = s();
        uint64 wait = delay();
        if (wait == 0) revert CutDelayNotSet();
        uint64 at = st.readyAt[id];
        // (a lapsed proposal may be proposed again)
        if (at != 0 && block.timestamp <= uint256(at) + EXECUTE_WINDOW) revert CutAlreadyProposed(id, at);
        readyAt = uint64(block.timestamp) + wait;
        st.readyAt[id] = readyAt;
    }

    /// @notice Passes when cut `id` may run now: no delay in force, or proposed, matured and not lapsed. A
    ///         proposal that passes is spent.
    function consume(bytes32 id) internal {
        Storage storage st = s();
        uint64 at = st.readyAt[id];
        if (delay() == 0) {
            if (at != 0) delete st.readyAt[id];
            return;
        }
        if (at == 0) revert CutNotProposed(id);
        if (block.timestamp < at) revert CutNotReady(id, at);
        if (block.timestamp > uint256(at) + EXECUTE_WINDOW) revert CutExpired(id, at + EXECUTE_WINDOW);
        delete st.readyAt[id];
    }
}
