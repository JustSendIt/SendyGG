// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {SendFixture} from "../base/SendFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import {VestingFacet} from "../../contracts/frontier/VestingFacet.sol";
import {VestingViewFacet} from "../../contracts/frontier/VestingViewFacet.sol";
import {VestingInit} from "../../contracts/frontier/init/VestingInit.sol";
import {AirdropFacet} from "../../contracts/frontier/AirdropFacet.sol";
import {AirdropViewFacet} from "../../contracts/frontier/AirdropViewFacet.sol";
import {AirdropInit} from "../../contracts/frontier/init/AirdropInit.sol";
import {LockVaultFacet} from "../../contracts/frontier/LockVaultFacet.sol";
import {LockVaultViewFacet} from "../../contracts/frontier/LockVaultViewFacet.sol";
import {LockVaultInit} from "../../contracts/frontier/init/LockVaultInit.sol";

/// @dev Shared setup for the vesting, airdrop and lock vault modules: cuts
///      each one in exactly as lib/world.json lists it (its facets in one
///      cut, then its initialiser), plus accounts and a small merkle builder.
abstract contract FrontierF1Fixture is SendFixture {
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    address internal carol = makeAddr("carol");
    address internal dave = makeAddr("dave");

    uint256 internal constant ETH = LibLedger.ETH;
    uint256 internal constant SEND = LibLedger.SEND;
    uint256 internal constant T0 = 1_700_000_000;

    // ------------------------------------------------------------------
    // cutting the modules in
    // ------------------------------------------------------------------

    function cutVesting() internal {
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](2);
        cuts[0] = IDiamond.FacetCut(address(new VestingFacet()), ADD, vestingSelectors());
        cuts[1] = IDiamond.FacetCut(address(new VestingViewFacet()), ADD, vestingViewSelectors());
        cutIn(cuts, address(new VestingInit()), abi.encodeCall(VestingInit.initVesting, ()));
    }

    function cutAirdrop() internal {
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](2);
        cuts[0] = IDiamond.FacetCut(address(new AirdropFacet()), ADD, airdropSelectors());
        cuts[1] = IDiamond.FacetCut(address(new AirdropViewFacet()), ADD, airdropViewSelectors());
        cutIn(cuts, address(new AirdropInit()), abi.encodeCall(AirdropInit.initAirdrop, ()));
    }

    function cutLockVault() internal {
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](2);
        cuts[0] = IDiamond.FacetCut(address(new LockVaultFacet()), ADD, lockVaultSelectors());
        cuts[1] = IDiamond.FacetCut(address(new LockVaultViewFacet()), ADD, lockVaultViewSelectors());
        cutIn(cuts, address(new LockVaultInit()), abi.encodeCall(LockVaultInit.initLockVault, ()));
    }

    function vestingSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](7);
        s[0] = VestingFacet.vestingCreate.selector;
        s[1] = VestingFacet.vestingRelease.selector;
        s[2] = VestingFacet.vestingReleaseAll.selector;
        s[3] = VestingFacet.vestingTransfer.selector;
        s[4] = VestingFacet.vestingSetLimits.selector;
        s[5] = VestingFacet.vestingSetCreateFee.selector;
        s[6] = VestingFacet.vestingSweepStranded.selector;
    }

    function vestingViewSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](8);
        s[0] = VestingViewFacet.vestingCount.selector;
        s[1] = VestingViewFacet.vestingSchedule.selector;
        s[2] = VestingViewFacet.vestingSchedulesOf.selector;
        s[3] = VestingViewFacet.vestingScheduleDetailsOf.selector;
        s[4] = VestingViewFacet.vestingCreatedBy.selector;
        s[5] = VestingViewFacet.vestingVestedAt.selector;
        s[6] = VestingViewFacet.vestingTotals.selector;
        s[7] = VestingViewFacet.vestingConfig.selector;
    }

    function airdropSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](6);
        s[0] = AirdropFacet.airdropCreate.selector;
        s[1] = AirdropFacet.airdropTopUp.selector;
        s[2] = AirdropFacet.airdropReclaim.selector;
        s[3] = AirdropFacet.airdropClaim.selector;
        s[4] = AirdropFacet.airdropSetMaxClaimWindow.selector;
        s[5] = AirdropFacet.airdropSweepStranded.selector;
    }

    function airdropViewSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](8);
        s[0] = AirdropViewFacet.airdropCount.selector;
        s[1] = AirdropViewFacet.airdropGet.selector;
        s[2] = AirdropViewFacet.airdropHasClaimed.selector;
        s[3] = AirdropViewFacet.airdropVerify.selector;
        s[4] = AirdropViewFacet.airdropLeaf.selector;
        s[5] = AirdropViewFacet.airdropsByFunder.selector;
        s[6] = AirdropViewFacet.airdropHeld.selector;
        s[7] = AirdropViewFacet.airdropConfig.selector;
    }

    function lockVaultSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](10);
        s[0] = LockVaultFacet.lockVaultLock.selector;
        s[1] = LockVaultFacet.lockVaultIncrease.selector;
        s[2] = LockVaultFacet.lockVaultExtend.selector;
        s[3] = LockVaultFacet.lockVaultWithdraw.selector;
        s[4] = LockVaultFacet.lockVaultProposeOwner.selector;
        s[5] = LockVaultFacet.lockVaultCancelOwner.selector;
        s[6] = LockVaultFacet.lockVaultAcceptOwner.selector;
        s[7] = LockVaultFacet.lockVaultSetMaxDuration.selector;
        s[8] = LockVaultFacet.lockVaultSetFee.selector;
        s[9] = LockVaultFacet.lockVaultSweepStranded.selector;
    }

    function lockVaultViewSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](9);
        s[0] = LockVaultViewFacet.lockVaultCount.selector;
        s[1] = LockVaultViewFacet.lockVaultGet.selector;
        s[2] = LockVaultViewFacet.lockVaultLocksOf.selector;
        s[3] = LockVaultViewFacet.lockVaultLockDetailsOf.selector;
        s[4] = LockVaultViewFacet.lockVaultLocksOfItem.selector;
        s[5] = LockVaultViewFacet.lockVaultItemSummary.selector;
        s[6] = LockVaultViewFacet.lockVaultTotalLocked.selector;
        s[7] = LockVaultViewFacet.lockVaultLockable.selector;
        s[8] = LockVaultViewFacet.lockVaultConfig.selector;
    }

    // ------------------------------------------------------------------
    // merkle trees (sorted-pair keccak256; an unpaired node moves up as is)
    // ------------------------------------------------------------------

    function hashPair(bytes32 a, bytes32 b) internal pure returns (bytes32) {
        return a < b ? keccak256(abi.encodePacked(a, b)) : keccak256(abi.encodePacked(b, a));
    }

    function merkleRoot(bytes32[] memory leaves) internal pure returns (bytes32) {
        bytes32[] memory level = leaves;
        while (level.length > 1) level = _up(level);
        return level[0];
    }

    function merkleProof(bytes32[] memory leaves, uint256 index) internal pure returns (bytes32[] memory proof) {
        bytes32[] memory tmp = new bytes32[](32);
        uint256 n;
        bytes32[] memory level = leaves;
        while (level.length > 1) {
            uint256 sib = index ^ 1;
            if (sib < level.length) tmp[n++] = level[sib];
            level = _up(level);
            index >>= 1;
        }
        proof = new bytes32[](n);
        for (uint256 i = 0; i < n; ++i) proof[i] = tmp[i];
    }

    function _up(bytes32[] memory level) private pure returns (bytes32[] memory next) {
        next = new bytes32[]((level.length + 1) / 2);
        for (uint256 i = 0; i < level.length; i += 2) {
            next[i / 2] = i + 1 < level.length ? hashPair(level[i], level[i + 1]) : level[i];
        }
    }
}
