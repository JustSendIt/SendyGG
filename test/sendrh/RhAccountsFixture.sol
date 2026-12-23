// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {SendFixture} from "../base/SendFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {LibRhAccounts, RH_FLAG_ADULT, RH_FLAG_TERMS} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import {LibRhPoints, RH_CONNECT_WALLET, RH_CUSTOMIZE} from "../../contracts/sendrh/libraries/LibRhPoints.sol";
import {RhAccountsFacet} from "../../contracts/sendrh/RhAccountsFacet.sol";
import {RhAccountsProfileFacet} from "../../contracts/sendrh/RhAccountsProfileFacet.sol";
import {RhAccountsLinkFacet} from "../../contracts/sendrh/RhAccountsLinkFacet.sol";
import {RhModerationFacet} from "../../contracts/sendrh/RhModerationFacet.sol";
import {RhAccountsAdminFacet} from "../../contracts/sendrh/RhAccountsAdminFacet.sol";
import {RhAccountsViewFacet} from "../../contracts/sendrh/RhAccountsViewFacet.sol";
import {RhAccountsInit} from "../../contracts/sendrh/init/RhAccountsInit.sol";
import {RhWalletConsent} from "../../contracts/sendrh/RhAccountsTypes.sol";

/// @dev Test-only stand-in for the points module's configuration: it sets
///      the two kinds this area pays (as the rhPoints init will: capped at
///      one a day, social, counted in the race) and reads balances.
contract MockRhPointsFacet {
    function mockRhPointsKinds() external {
        LibRhPoints.setKind(RH_CONNECT_WALLET, true, true, 1);
        LibRhPoints.setKind(RH_CUSTOMIZE, true, true, 1);
    }

    function mockRhPoints(uint256 account) external view returns (uint256) {
        return LibRhPoints.s().points[account];
    }

    function mockRhRefSpent(bytes32 ref_) external view returns (bool) {
        return LibRhPoints.s().refSpent[ref_];
    }
}

/// @dev Test-only functions for the relay: who the diamond thinks is acting,
///      a revert with data, an empty revert, a nested relay and a function
///      that insists on a wallet.
contract MockRhRelayTargetFacet {
    error MockRhBoom(uint256 account, string why);

    function mockRhWhoAmI() external view returns (uint256 account, uint256 relayedNow) {
        return (LibRhAccounts.actor(), LibRhAccounts.relayed());
    }

    function mockRhBoom() external view {
        revert MockRhBoom(LibRhAccounts.actor(), "boom");
    }

    function mockRhEmptyRevert() external pure {
        revert();
    }

    function mockRhNest(uint256 account, bytes calldata call) external returns (bytes memory) {
        return RhAccountsFacet(address(this)).rhRelay(account, call);
    }

    function mockRhWalletOnly() external view returns (uint256) {
        return LibRhAccounts.walletActor();
    }
}

/// @dev A contract wallet that answers ERC-1271 for one signer key, and
///      sends calls as itself.
contract MockRh1271Wallet {
    address public signer;

    constructor(address signer_) {
        signer = signer_;
    }

    function isValidSignature(bytes32 digest, bytes calldata sig) external view returns (bytes4) {
        if (sig.length != 65) return 0xffffffff;
        bytes32 r = bytes32(sig[0:32]);
        bytes32 s = bytes32(sig[32:64]);
        uint8 v = uint8(sig[64]);
        return ecrecover(digest, v, r, s) == signer ? bytes4(0x1626ba7e) : bytes4(0xffffffff);
    }

    function exec(address target, bytes calldata data) external returns (bytes memory) {
        (bool ok, bytes memory ret) = target.call(data);
        if (!ok) {
            assembly ("memory-safe") {
                revert(add(ret, 0x20), mload(ret))
            }
        }
        return ret;
    }
}

/// @dev Base for the rhAccounts tests: a Send diamond with the module cut in
///      as lib/world.json lists it, plus the two test-only facets above.
abstract contract RhAccountsFixture is SendFixture {
    RhAccountsFacet internal acc;
    RhAccountsProfileFacet internal prof;
    RhAccountsLinkFacet internal link;
    RhModerationFacet internal mod;
    RhAccountsAdminFacet internal adm;
    RhAccountsViewFacet internal views;
    MockRhPointsFacet internal pts;
    MockRhRelayTargetFacet internal target;

    uint256 internal constant T0 = 1_800_000_000; // 2027-01-15
    uint32 internal constant ADULT = RH_FLAG_ADULT;
    uint32 internal constant ADULT_TERMS = RH_FLAG_ADULT | RH_FLAG_TERMS;

    address internal operator = makeAddr("operator");
    address internal moderator = makeAddr("moderator");

    function setUpRh(bool inviteGate) internal {
        vm.warp(T0);
        setUpSend();
        cutRhAccounts();
        acc = RhAccountsFacet(diamond);
        prof = RhAccountsProfileFacet(diamond);
        link = RhAccountsLinkFacet(diamond);
        mod = RhModerationFacet(diamond);
        adm = RhAccountsAdminFacet(diamond);
        views = RhAccountsViewFacet(diamond);
        pts = MockRhPointsFacet(diamond);
        target = MockRhRelayTargetFacet(diamond);
        pts.mockRhPointsKinds();
        adm.rhSetOperator(operator, true);
        adm.rhSetModerator(moderator, true);
        if (!inviteGate) adm.rhSetInviteGate(false);
    }

    function cutRhAccounts() internal {
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](6);
        cuts[0] = IDiamond.FacetCut(address(new RhAccountsFacet()), ADD, rhAccountsSelectors());
        cuts[1] = IDiamond.FacetCut(address(new RhAccountsProfileFacet()), ADD, rhProfileSelectors());
        cuts[2] = IDiamond.FacetCut(address(new RhAccountsLinkFacet()), ADD, rhLinkSelectors());
        cuts[3] = IDiamond.FacetCut(address(new RhModerationFacet()), ADD, rhModerationSelectors());
        cuts[4] = IDiamond.FacetCut(address(new RhAccountsAdminFacet()), ADD, rhAdminSelectors());
        cuts[5] = IDiamond.FacetCut(address(new RhAccountsViewFacet()), ADD, rhViewSelectors());
        cutIn(cuts, address(new RhAccountsInit()), abi.encodeCall(RhAccountsInit.initRhAccounts, ()));

        IDiamond.FacetCut[] memory mocks = new IDiamond.FacetCut[](2);
        bytes4[] memory p = new bytes4[](3);
        p[0] = MockRhPointsFacet.mockRhPointsKinds.selector;
        p[1] = MockRhPointsFacet.mockRhPoints.selector;
        p[2] = MockRhPointsFacet.mockRhRefSpent.selector;
        mocks[0] = IDiamond.FacetCut(address(new MockRhPointsFacet()), ADD, p);
        bytes4[] memory t = new bytes4[](5);
        t[0] = MockRhRelayTargetFacet.mockRhWhoAmI.selector;
        t[1] = MockRhRelayTargetFacet.mockRhBoom.selector;
        t[2] = MockRhRelayTargetFacet.mockRhEmptyRevert.selector;
        t[3] = MockRhRelayTargetFacet.mockRhNest.selector;
        t[4] = MockRhRelayTargetFacet.mockRhWalletOnly.selector;
        mocks[1] = IDiamond.FacetCut(address(new MockRhRelayTargetFacet()), ADD, t);
        cutIn(mocks, address(0), "");
    }

    // ------------------------------------------------------------------
    // helpers
    // ------------------------------------------------------------------

    /// @dev The key an invite code derives, as the game does.
    function codeKey(string memory code) internal pure returns (uint256 pk, address addr) {
        pk = uint256(keccak256(abi.encodePacked("SendRH invite:", code)));
        addr = vm.addr(pk);
    }

    function sign(uint256 pk, bytes32 digest) internal pure returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, digest);
        return abi.encodePacked(r, s, v);
    }

    function inviteSig(string memory code, address redeemer) internal view returns (bytes memory) {
        (uint256 pk,) = codeKey(code);
        return sign(pk, views.rhInviteDigest(redeemer));
    }

    /// @dev A wallet's consent to join `account`, at its current nonce.
    function consent(uint256 walletPk, uint256 account, uint256 deadline) internal view returns (RhWalletConsent memory c) {
        address wallet = vm.addr(walletPk);
        c.wallet = wallet;
        c.deadline = deadline;
        c.signature = sign(walletPk, views.rhLinkDigest(account, wallet, views.rhConsentNonce(wallet), deadline));
    }

    function noConsent() internal pure returns (RhWalletConsent memory c) {}

    /// @dev Joins with the wallet of `pk` (the invite gate must be off).
    function join(uint256 pk, string memory handle) internal returns (uint256 id) {
        vm.prank(vm.addr(pk));
        id = acc.rhJoin(handle, ADULT, "");
    }

    function adminCode(string memory code) internal returns (address addr) {
        (, addr) = codeKey(code);
        address[] memory codes = new address[](1);
        codes[0] = addr;
        adm.rhInviteAdminBatch(codes);
    }

    function points(uint256 account) internal view returns (uint256) {
        return pts.mockRhPoints(account);
    }

    /// @dev The ref `connect_wallet` pays under: LibRhPoints.ref("connect", wallet, 0).
    function connectRef(address wallet) internal pure returns (bytes32) {
        return keccak256(abi.encode(bytes32("connect"), uint256(uint160(wallet)), uint256(0)));
    }

    // ------------------------------------------------------------------
    // selector lists (every function of every facet)
    // ------------------------------------------------------------------

    function rhAccountsSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](8);
        s[7] = RhAccountsFacet.rhSetRelayOptIn.selector;
        s[0] = RhAccountsFacet.rhJoin.selector;
        s[1] = RhAccountsFacet.rhVouch.selector;
        s[2] = RhAccountsFacet.rhSetHandle.selector;
        s[3] = RhAccountsFacet.rhAcceptTerms.selector;
        s[4] = RhAccountsFacet.rhShareTicket.selector;
        s[5] = RhAccountsFacet.rhInviteAdd.selector;
        s[6] = RhAccountsFacet.rhRelay.selector;
    }

    function rhProfileSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](3);
        s[0] = RhAccountsProfileFacet.rhSetProfile.selector;
        s[1] = RhAccountsProfileFacet.rhSetWallStyle.selector;
        s[2] = RhAccountsProfileFacet.rhWallStyleCheck.selector;
    }

    function rhLinkSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](9);
        s[0] = RhAccountsLinkFacet.rhLinkWallet.selector;
        s[1] = RhAccountsLinkFacet.rhLinkOffer.selector;
        s[2] = RhAccountsLinkFacet.rhLinkAccept.selector;
        s[3] = RhAccountsLinkFacet.rhUnlinkWallet.selector;
        s[4] = RhAccountsLinkFacet.rhSetPrimary.selector;
        s[5] = RhAccountsLinkFacet.rhCancelConsents.selector;
        s[6] = RhAccountsLinkFacet.rhVouchLink.selector;
        s[7] = RhAccountsLinkFacet.rhVouchOffer.selector;
        s[8] = RhAccountsLinkFacet.rhVouchUnlink.selector;
    }

    function rhModerationSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](6);
        s[0] = RhModerationFacet.rhStrike.selector;
        s[1] = RhModerationFacet.rhRestrict.selector;
        s[2] = RhModerationFacet.rhUnrestrict.selector;
        s[3] = RhModerationFacet.rhBuyOut.selector;
        s[4] = RhModerationFacet.rhProbationCheck.selector;
        s[5] = RhModerationFacet.rhFlagAccount.selector;
    }

    function rhAdminSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](9);
        s[8] = RhAccountsAdminFacet.rhAdminClearHandles.selector;
        s[7] = RhAccountsAdminFacet.rhSetConnectToken.selector;
        s[0] = RhAccountsAdminFacet.rhSetOperator.selector;
        s[1] = RhAccountsAdminFacet.rhSetModerator.selector;
        s[2] = RhAccountsAdminFacet.rhSetRelayable.selector;
        s[3] = RhAccountsAdminFacet.rhSetInviteGate.selector;
        s[4] = RhAccountsAdminFacet.rhSetTermsGate.selector;
        s[5] = RhAccountsAdminFacet.rhInviteAdminBatch.selector;
        s[6] = RhAccountsAdminFacet.rhSetBuyOutPrice.selector;
    }

    function rhViewSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](23);
        s[0] = RhAccountsViewFacet.rhAccountCount.selector;
        s[1] = RhAccountsViewFacet.rhAccount.selector;
        s[2] = RhAccountsViewFacet.rhAccountOf.selector;
        s[3] = RhAccountsViewFacet.rhAccountByHandle.selector;
        s[4] = RhAccountsViewFacet.rhHandleStatus.selector;
        s[5] = RhAccountsViewFacet.rhAccountWallets.selector;
        s[6] = RhAccountsViewFacet.rhCanVouch.selector;
        s[7] = RhAccountsViewFacet.rhIsActive.selector;
        s[8] = RhAccountsViewFacet.rhAccountStanding.selector;
        s[9] = RhAccountsViewFacet.rhSendHeld.selector;
        s[10] = RhAccountsViewFacet.rhAccountProfile.selector;
        s[11] = RhAccountsViewFacet.rhAccountTicket.selector;
        s[12] = RhAccountsViewFacet.rhInviteCode.selector;
        s[13] = RhAccountsViewFacet.rhAdminCodes.selector;
        s[14] = RhAccountsViewFacet.rhLinkOfferOf.selector;
        s[15] = RhAccountsViewFacet.rhIsOperator.selector;
        s[16] = RhAccountsViewFacet.rhIsModerator.selector;
        s[17] = RhAccountsViewFacet.rhIsRelayable.selector;
        s[18] = RhAccountsViewFacet.rhConsentNonce.selector;
        s[19] = RhAccountsViewFacet.rhDomainSeparator.selector;
        s[20] = RhAccountsViewFacet.rhLinkDigest.selector;
        s[21] = RhAccountsViewFacet.rhInviteDigest.selector;
        s[22] = RhAccountsViewFacet.rhAccountsConfig.selector;
    }
}
