// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../../libraries/LibDiamond.sol";
import {LibFrSequencer, SequencerAlreadyInitialized} from "../libraries/LibFrSequencer.sol";

/// @title SequencerInit
/// @notice Run once, with delegatecall, in the cut that adds the sequencer
///         beacon. Lights it "up as of now" (round 1) with a one-hour grace
///         period, and names the owner running the cut as its first
///         attester. Readers therefore wait out one grace period after the
///         beacon is built, as they would after a real outage: the safe way
///         to start.
contract SequencerInit {
    address private immutable SELF = address(this);

    function initSequencer() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibFrSequencer.Storage storage st = LibFrSequencer.s();
        if (st.initialized) revert SequencerAlreadyInitialized();
        st.initialized = true;
        LibFrSequencer.setGracePeriod(LibFrSequencer.DEFAULT_GRACE_PERIOD);
        LibFrSequencer.setAttester(msg.sender, true);
        LibFrSequencer.post(false, msg.sender);
    }
}
