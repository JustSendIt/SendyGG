// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Test} from "forge-std/Test.sol";
import {IRhSpaces} from "../../contracts/sendrh/interfaces/IRhSpaces.sol";
import {RH_POST_CALL, RH_RATE_REACT, RH_RATE_COMMENT} from "../../contracts/sendrh/libraries/LibRhSocial.sol";
import {
    LibRhCalls,
    IRhCallsSquadHooks,
    IRhCallsCommunityHooks,
    IRhCallsSocialHooks,
    IRhCallsAccountHooks
} from "../../contracts/sendrh/libraries/LibRhCalls.sol";
import {RhModerationFacet} from "../../contracts/sendrh/RhModerationFacet.sol";
import {RhSquadFacet} from "../../contracts/sendrh/RhSquadFacet.sol";
import {RhSquadViewFacet} from "../../contracts/sendrh/RhSquadViewFacet.sol";
import {RhCommunityHooksFacet} from "../../contracts/sendrh/RhCommunityHooksFacet.sol";
import {RhCommunityViewFacet} from "../../contracts/sendrh/RhCommunityViewFacet.sol";
import {RhWallFacet} from "../../contracts/sendrh/RhWallFacet.sol";

/// @dev The hooks rhCalls calls are the ones the other SendRH modules serve:
///      a renamed or re-typed hook would otherwise just look "not served".
contract RhCallsHooksTest is Test {
    function test_HookSelectorsMatchTheModulesThatServeThem() public pure {
        assertEq(IRhCallsSquadHooks.rhSquadCanCall.selector, RhSquadViewFacet.rhSquadCanCall.selector);
        assertEq(IRhCallsSquadHooks.rhSquadCredit.selector, RhSquadFacet.rhSquadCredit.selector);
        assertEq(IRhSpaces.rhSpaceCanRead.selector, RhCommunityViewFacet.rhSpaceCanRead.selector);
        assertEq(IRhCallsCommunityHooks.rhCommunityOnCall.selector, RhCommunityHooksFacet.rhCommunityOnCall.selector);
        assertEq(IRhCallsSocialHooks.rhSocialModulePost.selector, RhWallFacet.rhSocialModulePost.selector);
        // the spam trap's strike is served (fidelity #16): rhAccounts' moderation facet
        assertEq(IRhCallsAccountHooks.rhFlagAccount.selector, RhModerationFacet.rhFlagAccount.selector);
    }

    function test_SharedConstantsMatchRhSocial() public pure {
        assertEq(LibRhCalls.SOCIAL_POST_CALL, RH_POST_CALL);
        assertEq(LibRhCalls.RATE_REACT, RH_RATE_REACT, "Sent It reactions share the post bucket");
        assertEq(LibRhCalls.RATE_COMMENT, RH_RATE_COMMENT, "and comments the comment bucket");
    }
}
