// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../../libraries/LibDiamond.sol";
import {LibLedger} from "../../ledger/LibLedger.sol";
import {LibSendNftLoan, INftLoanEvents, NftLoanAlreadyInitialized} from "../libraries/LibSendNftLoan.sol";

/// @title NftLoanInit
/// @notice Run once, with delegatecall, in the cut that adds the nftLoan
///         facets. Sets the protocol's share of interest to 500 bps (5%, the
///         deploy script's last-known live value, script/DeployNFTLending.s.sol:23),
///         the origination fee and minimum APR to 0 (the source's constructor
///         never sets them), and whitelists the game's own collections:
///         every hero, every gear piece and every stake position. Drop
///         collections are added by the owner as they launch.
/// @dev    Replaces the constructor's hard-coded NFT collection list
///         whitelist (the original `NFTLending`), which means nothing here.
contract NftLoanInit {
    address private immutable SELF = address(this);

    function initNftLoan() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibSendNftLoan.Storage storage st = LibSendNftLoan.s();
        if (st.initialized) revert NftLoanAlreadyInitialized();
        st.initialized = true;
        st.protocolFeeBps = LibSendNftLoan.DEFAULT_PROTOCOL_FEE_BPS;
        _allow(st, uint256(LibLedger.KIND_HERO) << 248);
        _allow(st, uint256(LibLedger.KIND_GEAR) << 248);
        _allow(st, uint256(LibLedger.KIND_STAKE) << 248);
    }

    function _allow(LibSendNftLoan.Storage storage st, uint256 collection) private {
        st.whitelisted[collection] = true;
        st.listed[collection] = true;
        st.collections.push(collection);
        emit INftLoanEvents.NftLoanCollectionSet(collection, true);
    }
}
