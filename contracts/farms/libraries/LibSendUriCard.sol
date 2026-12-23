// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibSendUriBase64} from "./LibSendUriBase64.sol";

/// @notice One line of a card: shown as "label ... value" on the SVG and as
///         an OpenSea-style attribute in the JSON (a number when `numeric`).
struct UriRow {
    string label;
    string value;
    bool numeric;
}

/// @notice A card to render: accent colour, small heading, title, lines.
struct UriCard {
    string accent; // "#rrggbb"
    string kicker; // e.g. "HERO #12"
    string title;
    string description;
    UriRow[] rows;
}

/**
 * @title LibSendUriCard
 * @notice Renders a card as an SVG image and as ERC-721/1155-style metadata
 *         JSON, and the string helpers that needs: decimal and hex numbers,
 *         unit formatting, and escaping for JSON and for XML.
 * @dev    Every string that can come from a player (hero names, treasure
 *         names and URIs, ledger metadata) passes through `escapeXml` before
 *         it reaches the SVG and `escapeJson` before it reaches the JSON, so a
 *         name cannot close a tag or a string. The footer names no domain
 *         (the source hard-coded the original site, the original `TokenURIReader`).
 */
library LibSendUriCard {
    bytes16 private constant HEX = "0123456789abcdef";
    uint256 private constant MAX_TITLE_BYTES = 22;
    uint256 private constant MAX_VALUE_BYTES = 26;

    // ---------------------------------------------------------------
    // output
    // ---------------------------------------------------------------

    function svg(UriCard memory c) internal pure returns (string memory out) {
        out = string.concat(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 560" width="400" height="560">',
            '<rect width="400" height="560" rx="28" fill="',
            c.accent,
            '"/><rect x="14" y="14" width="372" height="532" rx="20" fill="#10131c"/>',
            '<text x="34" y="58" font-family="monospace" font-size="13" letter-spacing="2" fill="',
            c.accent,
            '">',
            escapeXml(truncate(c.kicker, 40)),
            '</text><text x="34" y="100" font-family="Helvetica,Arial,sans-serif" font-size="28" font-weight="700" fill="#f5f7fa">',
            escapeXml(truncate(c.title, MAX_TITLE_BYTES)),
            '</text><line x1="34" y1="122" x2="366" y2="122" stroke="',
            c.accent,
            '" stroke-opacity="0.6"/>'
        );
        uint256 n = c.rows.length;
        uint256 step = n > 12 ? 360 / n : 30;
        for (uint256 i = 0; i < n; ++i) {
            string memory y = toString(158 + i * step);
            out = string.concat(
                out,
                '<text x="34" y="',
                y,
                '" font-family="monospace" font-size="14" fill="#8b93a7">',
                escapeXml(c.rows[i].label),
                '</text><text x="366" y="',
                y,
                '" text-anchor="end" font-family="monospace" font-size="14" fill="#f5f7fa">',
                escapeXml(truncate(c.rows[i].value, MAX_VALUE_BYTES)),
                "</text>"
            );
        }
        out = string.concat(
            out,
            '<text x="200" y="528" text-anchor="middle" font-family="monospace" font-size="11" letter-spacing="3" fill="#5c6478">SEND LEDGER</text></svg>'
        );
    }

    function json(UriCard memory c) internal pure returns (string memory out) {
        out = string.concat(
            '{"name":"',
            escapeJson(c.title),
            '","description":"',
            escapeJson(c.description),
            '","image":"data:image/svg+xml;base64,',
            LibSendUriBase64.encode(bytes(svg(c))),
            '","attributes":['
        );
        for (uint256 i = 0; i < c.rows.length; ++i) {
            UriRow memory r = c.rows[i];
            out = string.concat(
                out,
                i == 0 ? '{"trait_type":"' : ',{"trait_type":"',
                escapeJson(r.label),
                r.numeric ? '","display_type":"number","value":' : '","value":"',
                r.numeric ? r.value : escapeJson(r.value),
                r.numeric ? "}" : '"}'
            );
        }
        out = string.concat(out, "]}");
    }

    function dataUri(UriCard memory c) internal pure returns (string memory) {
        return string.concat("data:application/json;base64,", LibSendUriBase64.encode(bytes(json(c))));
    }

    // ---------------------------------------------------------------
    // rows
    // ---------------------------------------------------------------

    function text(string memory label, string memory value) internal pure returns (UriRow memory) {
        return UriRow(label, value, false);
    }

    function number(string memory label, uint256 value) internal pure returns (UriRow memory) {
        return UriRow(label, toString(value), true);
    }

    // ---------------------------------------------------------------
    // strings
    // ---------------------------------------------------------------

    function toString(uint256 value) internal pure returns (string memory) {
        if (value == 0) return "0";
        uint256 digits;
        for (uint256 v = value; v != 0; v /= 10) ++digits;
        bytes memory b = new bytes(digits);
        while (value != 0) {
            b[--digits] = bytes1(uint8(48 + (value % 10)));
            value /= 10;
        }
        return string(b);
    }

    function toHexString(address account) internal pure returns (string memory) {
        bytes memory b = new bytes(42);
        b[0] = "0";
        b[1] = "x";
        uint160 v = uint160(account);
        for (uint256 i = 41; i > 1; --i) {
            b[i] = HEX[v & 0xf];
            v >>= 4;
        }
        return string(b);
    }

    /// @notice "0x1234…abcd".
    function shortAddress(address account) internal pure returns (string memory) {
        bytes memory full = bytes(toHexString(account));
        bytes memory b = new bytes(13); // 6 + 3 (UTF-8 ellipsis) + 4
        for (uint256 i = 0; i < 6; ++i) {
            b[i] = full[i];
        }
        b[6] = 0xe2;
        b[7] = 0x80;
        b[8] = 0xa6;
        for (uint256 i = 0; i < 4; ++i) {
            b[9 + i] = full[38 + i];
        }
        return string(b);
    }

    /// @notice `value` with `decimals` decimals, up to 4 fractional digits,
    ///         trailing zeros dropped: 1.5e18 with 18 decimals is "1.5".
    function formatUnits(uint256 value, uint8 decimals) internal pure returns (string memory) {
        if (decimals == 0) return toString(value);
        uint256 unit = 10 ** uint256(decimals);
        string memory whole = toString(value / unit);
        uint256 shown = decimals < 4 ? decimals : 4;
        uint256 frac = (value % unit) / (10 ** (uint256(decimals) - shown));
        if (frac == 0) return whole;
        bytes memory f = new bytes(shown);
        for (uint256 i = shown; i > 0; --i) {
            f[i - 1] = bytes1(uint8(48 + (frac % 10)));
            frac /= 10;
        }
        uint256 end = shown;
        while (end > 0 && f[end - 1] == "0") --end;
        bytes memory trimmed = new bytes(end);
        for (uint256 i = 0; i < end; ++i) {
            trimmed[i] = f[i];
        }
        return string.concat(whole, ".", string(trimmed));
    }

    /// @notice At most `maxBytes` bytes of `s`, cut on a UTF-8 character
    ///         boundary, with "…" appended when anything was cut.
    function truncate(string memory s, uint256 maxBytes) internal pure returns (string memory) {
        bytes memory b = bytes(s);
        if (b.length <= maxBytes) return s;
        uint256 end = maxBytes;
        while (end > 0 && (uint8(b[end]) & 0xc0) == 0x80) --end; // b[end] is a continuation byte
        bytes memory out = new bytes(end + 3);
        for (uint256 i = 0; i < end; ++i) {
            out[i] = b[i];
        }
        out[end] = 0xe2;
        out[end + 1] = 0x80;
        out[end + 2] = 0xa6;
        return string(out);
    }

    /// @notice Escapes `"` and `\` and writes control characters as \u00XX.
    function escapeJson(string memory s) internal pure returns (string memory) {
        bytes memory b = bytes(s);
        uint256 extra;
        for (uint256 i = 0; i < b.length; ++i) {
            bytes1 c = b[i];
            if (c == '"' || c == "\\") extra += 1;
            else if (uint8(c) < 0x20) extra += 5;
        }
        if (extra == 0) return s;
        bytes memory out = new bytes(b.length + extra);
        uint256 j;
        for (uint256 i = 0; i < b.length; ++i) {
            bytes1 c = b[i];
            if (c == '"' || c == "\\") {
                out[j++] = "\\";
                out[j++] = c;
            } else if (uint8(c) < 0x20) {
                out[j++] = "\\";
                out[j++] = "u";
                out[j++] = "0";
                out[j++] = "0";
                out[j++] = HEX[uint8(c) >> 4];
                out[j++] = HEX[uint8(c) & 0xf];
            } else {
                out[j++] = c;
            }
        }
        return string(out);
    }

    /// @notice Escapes the five XML specials and turns control characters
    ///         (not allowed in XML text) into spaces.
    function escapeXml(string memory s) internal pure returns (string memory) {
        bytes memory b = bytes(s);
        uint256 extra;
        for (uint256 i = 0; i < b.length; ++i) {
            bytes1 c = b[i];
            if (c == "&") extra += 4; // &amp;
            else if (c == "<" || c == ">") extra += 3; // &lt; &gt;
            else if (c == '"') extra += 5; // &quot;
            else if (c == "'") extra += 4; // &#39;
        }
        bytes memory out = new bytes(b.length + extra);
        uint256 j;
        for (uint256 i = 0; i < b.length; ++i) {
            bytes1 c = b[i];
            if (c == "&") j = _put(out, j, "&amp;");
            else if (c == "<") j = _put(out, j, "&lt;");
            else if (c == ">") j = _put(out, j, "&gt;");
            else if (c == '"') j = _put(out, j, "&quot;");
            else if (c == "'") j = _put(out, j, "&#39;");
            else out[j++] = uint8(c) < 0x20 ? bytes1(" ") : c;
        }
        return string(out);
    }

    function _put(bytes memory out, uint256 j, bytes memory piece) private pure returns (uint256) {
        for (uint256 k = 0; k < piece.length; ++k) {
            out[j++] = piece[k];
        }
        return j;
    }
}
