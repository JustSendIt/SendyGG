// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../../libraries/LibDiamond.sol";
import {LibSendReferral} from "../libraries/LibSendReferral.sol";

/// @notice The referral module has been initialised already.
error ReferralAlreadyInitialized();

/// @title ReferralInit
/// @notice Run once, with delegatecall, in the cut that adds ReferralFacet.
///         Sets the referrer share to 2,000 bps (20%) of each ETH swap fee.
/// @dev    The source took it as a constructor argument (the original deploy script).
contract ReferralInit {
    address private immutable SELF = address(this);

    function initReferral() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibSendReferral.Storage storage st = LibSendReferral.s();
        if (st.initialized) revert ReferralAlreadyInitialized();
        st.initialized = true;
        st.referralFeeBps = LibSendReferral.DEFAULT_REFERRAL_FEE_BPS;
    }
}
