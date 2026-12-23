// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../../libraries/LibDiamond.sol";
import {LibRhAccounts, IRhAccountEvents} from "../libraries/LibRhAccounts.sol";
import {RhAccountsFacet} from "../RhAccountsFacet.sol";
import {RhAccountsProfileFacet} from "../RhAccountsProfileFacet.sol";
import {
    RhAccountsAlreadyInitialized,
    IRhAccountsModuleEvents,
    RH_TOS_VERSION,
    RH_BUYOUT_PER_DAY,
    RH_BUYOUT_PERMANENT
} from "../RhAccountsTypes.sol";

/// @title RhAccountsInit
/// @notice Run once, with delegatecall, in the cut that adds SendRH accounts.
///         Sets the site's defaults: the invite gate on (joining is by
///         ticket), the terms step off (TOS_GATE) at version 2026-10-23, the
///         buy-out prices at the reference price (122,000 SEND a day,
///         4,880,000 SEND permanent; see RhAccountsTypes). Names the owner
///         running the cut as the first operator and moderator (it can
///         retire both), and marks the module's relay-safe selectors:
///         rhSetHandle, rhSetProfile, rhSetWallStyle, rhAcceptTerms,
///         rhShareTicket and rhInviteAdd.
contract RhAccountsInit {
    address private immutable SELF = address(this);

    function initRhAccounts() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibRhAccounts.Storage storage st = LibRhAccounts.s();
        if (st.initialized) revert RhAccountsAlreadyInitialized();
        st.initialized = true;

        st.inviteGate = true;
        emit IRhAccountsModuleEvents.RhInviteGateSet(true);
        st.termsVersion = RH_TOS_VERSION;
        emit IRhAccountsModuleEvents.RhTermsGateSet(false, RH_TOS_VERSION);
        st.buyOutPerDay = RH_BUYOUT_PER_DAY;
        st.buyOutPermanent = RH_BUYOUT_PERMANENT;
        emit IRhAccountsModuleEvents.RhBuyOutPriceSet(RH_BUYOUT_PER_DAY, RH_BUYOUT_PERMANENT);

        st.operator[msg.sender] = true;
        emit IRhAccountEvents.RhOperatorSet(msg.sender, true);
        st.moderator[msg.sender] = true;
        emit IRhAccountEvents.RhModeratorSet(msg.sender, true);

        LibRhAccounts.setRelayable(RhAccountsFacet.rhSetHandle.selector, true);
        LibRhAccounts.setRelayable(RhAccountsProfileFacet.rhSetProfile.selector, true);
        LibRhAccounts.setRelayable(RhAccountsProfileFacet.rhSetWallStyle.selector, true);
        LibRhAccounts.setRelayable(RhAccountsFacet.rhAcceptTerms.selector, true);
        LibRhAccounts.setRelayable(RhAccountsFacet.rhShareTicket.selector, true);
        LibRhAccounts.setRelayable(RhAccountsFacet.rhInviteAdd.selector, true);
    }
}
