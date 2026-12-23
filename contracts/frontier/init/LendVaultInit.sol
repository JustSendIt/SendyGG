// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../../libraries/LibDiamond.sol";
import {LibLedger} from "../../ledger/LibLedger.sol";
import {
    LibFrLendVault, ILendVaultEvents, LendVaultTerms, LendVaultAlreadyInitialized
} from "../libraries/LibFrLendVault.sol";

/// @title LendVaultInit
/// @notice Run once, with delegatecall, in the cut that adds the lendVault
///         facets. Names the vault share in the ledger (24 decimals), caps
///         deposits at 100 ETH, and opens heroes and gear for loans at 30% of
///         the floor, 15% APR, 30 days. No floor is pushed: borrowing opens
///         once the owner publishes one. Fees start at zero. Drop collections
///         are opened by the owner as they launch.
contract LendVaultInit {
    address private immutable SELF = address(this);

    function initLendVault() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibFrLendVault.Storage storage st = LibFrLendVault.s();
        if (st.initialized) revert LendVaultAlreadyInitialized();
        st.initialized = true;
        st.depositCap = LibFrLendVault.DEFAULT_DEPOSIT_CAP;
        LibLedger.setMeta(LibFrLendVault.SHARE_ID, "Pooled Vault share", "PVS", LibFrLendVault.SHARE_DECIMALS);
        emit ILendVaultEvents.LendVaultDepositCapSet(st.depositCap);
        _open(st, uint256(LibLedger.KIND_HERO) << 248);
        _open(st, uint256(LibLedger.KIND_GEAR) << 248);
    }

    function _open(LibFrLendVault.Storage storage st, uint256 collection) private {
        LendVaultTerms storage t = st.terms[collection];
        t.enabled = true;
        t.ltvBps = LibFrLendVault.DEFAULT_LTV_BPS;
        t.aprBps = LibFrLendVault.DEFAULT_APR_BPS;
        t.duration = LibFrLendVault.DEFAULT_DURATION;
        st.listed[collection] = true;
        st.collections.push(collection);
        emit ILendVaultEvents.LendVaultTermsSet(collection, true, t.ltvBps, t.aprBps, t.duration);
    }
}
