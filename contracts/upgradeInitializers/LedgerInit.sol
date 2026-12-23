// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibDiamond, NotDelegatecalled} from "../libraries/LibDiamond.sol";
import {LibLedger} from "../ledger/LibLedger.sol";

/// @notice The ledger has been initialised already.
error LedgerAlreadyInitialized();
/// @notice The $SEND address has no code.
error LedgerSendTokenHasNoCode(address token);

/// @dev The metadata the init reads from $SEND.
interface ISendTokenMetadata {
    function decimals() external view returns (uint8);
}

/// @title LedgerInit
/// @notice Run once, with delegatecall, in the cut that adds LedgerFacet.
///         Fixes the $SEND ERC-20 the diamond deals in (it can never be
///         changed), names the two currencies and registers the ERC-6909
///         interface id. It mints nothing: SEND only enters the ledger as real
///         $SEND deposited through `ledgerDepositSend`.
/// @dev    On Robinhood Chain (4663) $SEND is
///         0xa40a9C0e2E9bf7a3b9deb9ebed2b59E77d01e105. Tests and the local
///         game pass a stand-in (contracts/mocks/MockSendToken.sol).
contract LedgerInit {
    address private immutable SELF = address(this);

    bytes4 internal constant ERC6909_INTERFACE_ID = 0x0f632fb3;

    function initLedger(address sendToken) external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibLedger.Storage storage st = LibLedger.s();
        if (st.initialized) revert LedgerAlreadyInitialized();
        if (sendToken.code.length == 0) revert LedgerSendTokenHasNoCode(sendToken);
        st.initialized = true;
        st.sendToken = sendToken;

        uint8 decimals = 18;
        try ISendTokenMetadata(sendToken).decimals() returns (uint8 d) {
            decimals = d;
        } catch {}
        LibLedger.setMeta(LibLedger.ETH, "Ether", "ETH", 18);
        LibLedger.setMeta(LibLedger.SEND, "Send", "SEND", decimals);
        LibDiamond.diamondStorage().supportedInterfaces[ERC6909_INTERFACE_ID] = true;
    }
}
