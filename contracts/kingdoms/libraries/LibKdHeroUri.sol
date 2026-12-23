// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibKdHero} from "./LibKdHero.sol";

/**
 * @title LibKdHeroUri
 * @notice A hero's metadata as a `data:application/json;base64,` URI, the
 *         Omni-Kingdoms `tokenURI` (ERC721Facet.sol:88-167). No storage.
 * @dev    Attributes are the reference's six (Level, XP, Status, Gender,
 *         Class, Strength); the image is the hero's `uri`, which the mint
 *         sets from its class and gender.
 */
library LibKdHeroUri {
    bytes internal constant TABLE = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

    function tokenUri(LibKdHero.Hero storage h) internal view returns (string memory) {
        bytes memory attributes = abi.encodePacked(
            '[{"trait_type":"Level","value":"',
            toString(h.level),
            '"},{"trait_type":"XP","value":"',
            toString(h.xp),
            '"},{"trait_type":"Status","value":"',
            toString(h.status),
            '"},{"trait_type":"Gender","value":"',
            h.male ? "Male" : "Female",
            '"},{"trait_type":"Class","value":"',
            toString(h.heroClass),
            '"},{"trait_type":"Strength","value":"',
            toString(h.strength),
            '"}]'
        );
        bytes memory json = abi.encodePacked('{"name":"', h.name, '", "attributes":', attributes, ', "image":"', h.uri, '"}');
        return string(abi.encodePacked("data:application/json;base64,", base64(json)));
    }

    function toString(uint256 value) internal pure returns (string memory) {
        if (value == 0) return "0";
        uint256 digits;
        for (uint256 v = value; v != 0; v /= 10) ++digits;
        bytes memory out = new bytes(digits);
        while (value != 0) {
            out[--digits] = bytes1(uint8(48 + (value % 10)));
            value /= 10;
        }
        return string(out);
    }

    /// @dev Standard base64 with `=` padding.
    function base64(bytes memory data) internal pure returns (string memory) {
        if (data.length == 0) return "";
        bytes memory table = TABLE;
        bytes memory out = new bytes(4 * ((data.length + 2) / 3));
        uint256 j;
        for (uint256 i; i < data.length; i += 3) {
            uint256 a = uint8(data[i]);
            uint256 b = i + 1 < data.length ? uint8(data[i + 1]) : 0;
            uint256 c = i + 2 < data.length ? uint8(data[i + 2]) : 0;
            uint256 triple = (a << 16) | (b << 8) | c;
            out[j++] = table[(triple >> 18) & 63];
            out[j++] = table[(triple >> 12) & 63];
            out[j++] = i + 1 < data.length ? table[(triple >> 6) & 63] : bytes1("=");
            out[j++] = i + 2 < data.length ? table[triple & 63] : bytes1("=");
        }
        return string(out);
    }
}
