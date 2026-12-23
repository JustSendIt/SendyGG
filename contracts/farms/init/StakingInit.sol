// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../../libraries/LibDiamond.sol";
import {LibSendStaking, StakeAlreadyInitialized} from "../libraries/LibSendStaking.sol";

/// @title StakingInit
/// @notice Run once, with delegatecall, in the cut that adds the staking
///         facets. Sets the launch parameters, calibrated for Robinhood
///         Chain's $SEND: 8.243 SEND/s (the original deploy script's 0.8243 tokens/s x10), at
///         most 100,000,000 SEND per position and 2,000,000,000 in total (1%
///         and 20% of the supply). The reward pot starts empty: the owner funds it with
///         `stakeNotifyReward`.
contract StakingInit {
    address private immutable SELF = address(this);

    function initStaking() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibSendStaking.Storage storage st = LibSendStaking.s();
        if (st.initialized) revert StakeAlreadyInitialized();
        st.initialized = true;
        st.rewardRate = LibSendStaking.DEFAULT_REWARD_RATE;
        st.maxStakePerPosition = LibSendStaking.DEFAULT_MAX_STAKE_PER_POSITION;
        st.maxTotalStaked = LibSendStaking.DEFAULT_MAX_TOTAL_STAKED;
        st.lastUpdate = block.timestamp;
    }
}
