// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../../libraries/LibDiamond.sol";
import {LibLedger} from "../../ledger/LibLedger.sol";
import {LibRhAccounts} from "../libraries/LibRhAccounts.sol";
import {LibRhPoints, RH_COMMUNITY_FOUNDER, RH_COMMXP, RH_CONVXP, RH_COMMACT, RH_SQUADXP} from "../libraries/LibRhPoints.sol";
import "../libraries/LibRhCommunity.sol";
import {RhCommunityFacet} from "../RhCommunityFacet.sol";
import {RhSquadFacet} from "../RhSquadFacet.sol";
import {RhProposalFacet} from "../RhProposalFacet.sol";
import {LibRhTokens} from "../libraries/LibRhTokens.sol";

/// @title RhCommunityInit
/// @notice Run once, with delegatecall, in the cut that adds communities,
///         squads and proposals. Marks the social actions relayable (joins,
///         leaves, starts, squad settings, drafts, openings and ballots: none
///         moves SEND or ETH), configures the point kinds this module pays
///         when rhPoints has not (it configures the same ones), and seeds the
///         site's two house communities (seedDemoCommunity,
///         seedOfficialCommunities): the open sandbox, and the official
///         $SEND community, live, with its floor at 489,000 SEND (the site's
///         $100 at 13.2M SEND per ETH and $2,700 per ETH, the inventory's
///         conversion). Lists the official $SEND (LibRhTokens): calls, Sent Its
///         and new communities take listed tokens only.
contract RhCommunityInit {
    address private immutable SELF = address(this);

    /// @notice The sandbox's synthetic address, the site's own: sha256("justsendit:sandbox:HOOD")[0..20]. No
    ///         contract lives there, so no real token attaches to it.
    address internal constant SANDBOX_TOKEN = 0x66CaB61A7AA9e3E514a35331c54f20A10813B0d4;

    /// @notice The official $SEND community's floor, in whole SEND.
    uint256 internal constant SEND_FLOOR_WHOLE = 489_000;

    function initRhCommunity() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibRhCommunity.Storage storage st = LibRhCommunity.s();
        if (st.initialized) revert RhCommunityAlreadyInitialized();
        st.initialized = true;

        bytes4[11] memory relayable = [
            RhCommunityFacet.rhCommunityStart.selector,
            RhCommunityFacet.rhCommunityJoin.selector,
            RhCommunityFacet.rhCommunityLeave.selector,
            RhSquadFacet.rhSquadCreate.selector,
            RhSquadFacet.rhSquadSetProfile.selector,
            RhSquadFacet.rhSquadJoin.selector,
            RhSquadFacet.rhSquadLeave.selector,
            RhProposalFacet.rhProposalCreate.selector,
            RhProposalFacet.rhProposalWithdraw.selector,
            RhProposalFacet.rhProposalOpen.selector,
            RhProposalFacet.rhProposalVote.selector
        ];
        for (uint256 i; i < relayable.length; ++i) {
            LibRhAccounts.setRelayable(relayable[i], true);
        }

        // the kinds this module pays through award, unless rhPoints configured them already
        LibRhPoints.Storage storage pts = LibRhPoints.s();
        if (!pts.kinds[RH_COMMUNITY_FOUNDER].known) LibRhPoints.setKind(RH_COMMUNITY_FOUNDER, true, true, 1, false);
        if (!pts.kinds[RH_COMMXP].known) LibRhPoints.setKind(RH_COMMXP, false, false, 0, true);
        if (!pts.kinds[RH_CONVXP].known) LibRhPoints.setKind(RH_CONVXP, false, false, 0, true);
        if (!pts.kinds[RH_COMMACT].known) LibRhPoints.setKind(RH_COMMACT, false, false, 0, true);
        if (!pts.kinds[RH_SQUADXP].known) LibRhPoints.setKind(RH_SQUADXP, false, false, 0, true);

        uint32 house = RH_COMM_LIVE | RH_COMM_FOUNDER_PAID;
        LibRhCommunity.open(SANDBOX_TOKEN, 0, RH_GATE_NONE, 0, 0, house | RH_COMM_SANDBOX);
        address send = LibLedger.s().sendToken;
        if (send != address(0)) {
            (bool ok, uint8 dec) = LibRhCommunity.decimals(send);
            if (!ok || dec > RH_MAX_DECIMALS) dec = 18;
            LibRhCommunity.open(send, 0, RH_GATE_TOKENS, SEND_FLOOR_WHOLE * 10 ** dec, dec, house | RH_COMM_OFFICIAL);
            // the official $SEND is the first listed token: calls and Sent Its on it need no curator
            LibRhTokens.list(send);
        }
    }
}
