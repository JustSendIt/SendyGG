// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibSendUriCard, UriCard} from "./libraries/LibSendUriCard.sol";
import {UriCardFacet} from "./UriCardFacet.sol";

/**
 * @title UriFacet
 * @notice On-chain metadata for every ledger id: `uriOf(id)` returns a
 *         `data:application/json;base64,` URI whose JSON carries a name, a
 *         description, OpenSea-style attributes and an SVG card as its image.
 *         Unminted ids revert `UriNoSuchToken(id)`.
 * @dev    The idea of the original `TokenURIReader`, which rendered only
 *         the original `Staking` positions and was never wired to anything (the
 *         explainer's "TOKENURI-UNWIRED"). Here one view covers every id, so
 *         no module needs a `tokenURI` selector of its own; staking positions
 *         get the generic card (their amounts live in the staking module's
 *         storage). The card data comes from UriCardFacet through a static
 *         self-call into the diamond (the two are one module, split for
 *         EIP-170). Views only.
 */
contract UriFacet {
    /// @notice The metadata URI of `id`: data:application/json;base64,…
    function uriOf(uint256 id) external view returns (string memory) {
        return LibSendUriCard.dataUri(_card(id));
    }

    /// @notice The same metadata as plain JSON (its image is still a base64 SVG).
    function uriJsonOf(uint256 id) external view returns (string memory) {
        return LibSendUriCard.json(_card(id));
    }

    /// @notice The card image as plain SVG markup.
    function uriSvgOf(uint256 id) external view returns (string memory) {
        return LibSendUriCard.svg(_card(id));
    }

    function _card(uint256 id) private view returns (UriCard memory) {
        return UriCardFacet(address(this)).uriCardOf(id);
    }
}
