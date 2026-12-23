// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

/**
 * @title LibSendUriBase64
 * @notice Standard Base64 (RFC 4648, with `=` padding) for the on-chain
 *         token URIs of the uri module.
 * @dev    Plain Solidity, no assembly: it only runs in views.
 */
library LibSendUriBase64 {
    bytes internal constant TABLE = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

    function encode(bytes memory data) internal pure returns (string memory) {
        uint256 len = data.length;
        if (len == 0) return "";
        bytes memory out = new bytes(4 * ((len + 2) / 3));
        uint256 j;
        for (uint256 i = 0; i < len; i += 3) {
            uint256 b1 = i + 1 < len ? uint8(data[i + 1]) : 0;
            uint256 b2 = i + 2 < len ? uint8(data[i + 2]) : 0;
            uint256 triple = (uint256(uint8(data[i])) << 16) | (b1 << 8) | b2;
            out[j++] = TABLE[(triple >> 18) & 63];
            out[j++] = TABLE[(triple >> 12) & 63];
            out[j++] = i + 1 < len ? TABLE[(triple >> 6) & 63] : bytes1("=");
            out[j++] = i + 2 < len ? TABLE[triple & 63] : bytes1("=");
        }
        return string(out);
    }
}
