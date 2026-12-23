// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../../libraries/LibDiamond.sol";
import {LibSendCurve} from "../libraries/LibSendCurve.sol";

/// @notice The curve module has been initialised already.
error CurveAlreadyInitialized();

/// @title CurveInit
/// @notice Run once, with delegatecall, in the cut that adds the curve
///         facets. Loads the Robinhood Chain launcher's economics (read on
///         chain 2026-08-26): graduation at 1.5 ETH, virtual ETH 1.5/19, a 1%
///         fee split 40% opener / 25% treasury / 35% protocol, and a 3.69%
///         reserve. The reserve goes to the diamond treasury, not to the
///         deployer EOA the live launcher was configured with.
contract CurveInit {
    address private immutable SELF = address(this);

    function initCurve() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibSendCurve.Storage storage st = LibSendCurve.s();
        if (st.initialized) revert CurveAlreadyInitialized();
        st.initialized = true;
        LibSendCurve.SaleConfig memory cfg = LibSendCurve.SaleConfig({
            virtualEth: LibSendCurve.DEFAULT_VIRTUAL_ETH,
            graduationEth: LibSendCurve.DEFAULT_GRADUATION_ETH,
            feeBps: LibSendCurve.DEFAULT_FEE_BPS,
            openerFeeShareBps: LibSendCurve.DEFAULT_OPENER_SHARE_BPS,
            treasuryFeeShareBps: LibSendCurve.DEFAULT_TREASURY_SHARE_BPS,
            reserveBps: LibSendCurve.DEFAULT_RESERVE_BPS,
            reserveRecipient: address(0)
        });
        LibSendCurve.checkConfig(cfg);
        st.config = cfg;
    }
}
