// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../../libraries/LibDiamond.sol";
import {LibRhAccounts} from "../libraries/LibRhAccounts.sol";
import {LibRhSocial, RhSocialAlreadyInitialized} from "../libraries/LibRhSocial.sol";
import {RhWallFacet} from "../RhWallFacet.sol";
import {RhGraphFacet} from "../RhGraphFacet.sol";

/// @title RhSocialInit
/// @notice Run once, with delegatecall, in the cut that adds rhSocial (after
///         rhAccounts and rhPoints). Marks every account action of the module
///         relayable: the game server's operator may send them for an
///         account, and none of them moves SEND or ETH. The point kinds the
///         module pays are rhPoints' to configure (its init sets them with the
///         site's DAILY_CAP).
/// @dev    `rhSocialModulePost` (the self-call other modules post through),
///         moderation and the owner's settings are never relayable.
contract RhSocialInit {
    address private immutable SELF = address(this);

    function initRhSocial() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibRhSocial.Storage storage st = LibRhSocial.s();
        if (st.initialized) revert RhSocialAlreadyInitialized();
        st.initialized = true;
        bytes4[10] memory relayable = relayableSelectors();
        for (uint256 i; i < relayable.length; ++i) {
            LibRhAccounts.setRelayable(relayable[i], true);
        }
    }

    /// @notice The module's account actions, each relayable.
    function relayableSelectors() public pure returns (bytes4[10] memory s) {
        s[0] = RhWallFacet.rhSocialPost.selector;
        s[1] = RhWallFacet.rhSocialDeletePost.selector;
        s[2] = RhWallFacet.rhSocialReact.selector;
        s[3] = RhWallFacet.rhSocialVote.selector;
        s[4] = RhWallFacet.rhSocialComment.selector;
        s[5] = RhGraphFacet.rhSocialFollow.selector;
        s[6] = RhGraphFacet.rhSocialPin.selector;
        s[7] = RhGraphFacet.rhSocialUnpin.selector;
        s[8] = RhGraphFacet.rhSocialWatch.selector;
        s[9] = RhGraphFacet.rhSocialUnwatch.selector;
    }
}
