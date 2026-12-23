// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibRhAccounts} from "./libraries/LibRhAccounts.sol";
import {RH_CUSTOMIZE} from "./libraries/LibRhPoints.sol";
import {LibRhAccountsRules} from "./RhAccountsRules.sol";
import {
    RhBadColour,
    RhWallTooLight,
    RhAccentTooDark,
    IRhAccountsModuleEvents,
    RH_COLOUR_SET,
    RH_PICTURES,
    RH_PICTURE_WINDOW,
    RH_PTS_CUSTOMIZE
} from "./RhAccountsTypes.sol";

/**
 * @title RhAccountsProfileFacet
 * @notice The profile and the Wall Style (JustSendIt server.js:17408-17526,
 *         public/wallstyle.js).
 * @dev    Words and pictures are content hashes `keccak256(salt ‖ text)`
 *         (decision 1): the avatar emoji, the bio, the X and Instagram
 *         handles, and the picture, banner and wall-background URIs. The
 *         game server keeps the words, checks each against its hash, and
 *         applies the site's format rules when it stores them (avatar
 *         ≤ 8 UTF-16 units, bio ≤ 200, handles /^[A-Za-z0-9_.]{1,30}$/,
 *         pictures the member's own uploads). A zero hash clears a field.
 *
 *         The Wall Style colours are plain values (`RH_COLOUR_SET | 0xRRGGBB`,
 *         0 = none) and the chain checks the site's readability rule
 *         itself (S:1874-1883), in WCAG 2.x arithmetic on a table of the
 *         256 sRGB channel values in linear light (×1e18):
 *         - a background keeps the wall's text #f2f6ec at ≥ 7:1 and the dim
 *           text #b6beac at ≥ 4.5:1;
 *         - an accent reaches ≥ 4.49:1 against the background (or #050604
 *           without one) and both card surfaces, #0c0e09 and #14170f.
 *
 *         Both are refused while the account is read-only (blockSanctioned,
 *         S:17410). Each pays `customize` 30 once per UTC day. Pictures
 *         change at most 20 times an hour (S:17491), counted per picture.
 *         Both are relayable.
 */
contract RhAccountsProfileFacet is Guarded, IRhAccountsModuleEvents {
    bytes32 private constant MODULE = LibRhAccounts.MODULE;

    // The luminance (×1e22, from the table below) of the wall's text #f2f6ec,
    // its dim text #b6beac, the page #050604 and the two card surfaces
    // #0c0e09 and #14170f (WALL_TEXT, WALL_TEXT_DIM, WALL_SURFACES, S:1880).
    uint256 private constant LUM_TEXT = 9084490871189084872250;
    uint256 private constant LUM_TEXT_DIM = 4975055260242708205658;
    uint256 private constant LUM_SURFACE0 = 17128027681660899062;
    uint256 private constant LUM_SURFACE1 = 41196166361583608060;
    uint256 private constant LUM_SURFACE2 = 79600436891618729434;
    /// @dev 0.05 in the luminance scale (1e18 × 1e4).
    uint256 private constant FLARE = 5e20;

    /// @dev sRGB channel value v (0–255) in linear light × 1e18, 8 bytes each:
    ///      v/255 ≤ 0.03928 ? v/255/12.92 : ((v/255 + 0.055)/1.055)^2.4.
    bytes private constant LINEAR =
        hex"00000000000000000001140e6208bfa50002281cc4117f4b00033c2b261a3ef0000450398822fe9600056447ea2bbe3b000678564c347de100078c64ae3d3d86"
        hex"0008a0731045fd2c0009b481724ebcd1000ac88fd4577c77000be3a8136f7316000d0fc39110604b000e4c7574357d30000f99fe46b109f50010f89d275347df"
        hex"0012688fde70cd510013ea12f09669e100157d61afa20f5d001722b64a700c280018da49db45256a001aa4547518843a001c810d2fdbb821001e70aa33db1f36"
        hex"00207360c44dadf20022896549283b140024b2eb584608390026f025bdf62cb10029414684fbbe89002ba67efe0d0a9b002e1fffc6dcd5500030adf8d0b77353"
        hex"0033509966bc847d0036081033bd36c20038d48b47c62dfc003bb6381d5b7c51003ead439e6c7a4d0041b9da2904c3280044dc2793bf1e2b0048145731feb067"
        hex"004b6293d7f26fe3004ec707de667970005241dd26669bc40055d33d1cb523ac00597b50bd18b556005d3a409583c56200611034c91810490064fd5513083fb4"
        hex"006901c8c959c29d006d1db6df88b65600715145e90f9b3c00759c9c1bd46fb60079ffdf527caeb6007e7b350ea9942200830ec27b1df0f00087baac6dcec233"
        hex"008c7f1769dfa9a100915c27a18c533000965200f7ffc1b6009b60c7031a6c8800a0889d0d28091800a5c9a61685cdcd00ab2404d739eebb00b097dbc07d08f0"
        hex"00b6254cfe36265500bbcc7a7869f9dd00c18d85d49dea7200c76890772f7a4d00cd5dbb84a0904b00d36d27e2d9213f00d996f63a5eb03800dfdb46f7821626"
        hex"00e63a3a4b83fb2100ecb3f02db065cb00f348885c71c01e00f9f8225e5baba00100c2dd832dfaa00107a8d8e4d01f73010eaa3368455e9e0115c70bbe9a0d15"
        hex"011cff8065ca1fd8012453afa9a14f07012bc3b7a4950b2901334fb640988063013af7c937eae0890142bc0e15e02a3e014a9ca237a4a0bf015299a2ccfb25b9"
        hex"015ab32cd8f6a4160162e95d32aeb8a9016b3c5085efc3a20173ac2353e68ba5017c38f1f3c799c80184e2d8937273c9018da9f33810d86501968e5dbeb22010"
        hex"019f9033dce2e2da01a8af91214102fd01b1ec90f40c3a3601bb474e97b346c201c4bfe5295dd3bc01ce566fa173377601d80b08d41e213a01e1ddcb71cd4f10"
        hex"01ebced207b162ef01f5de370037ee0b02000c14a383c7f5020a588517e2c65b0214c3a26240e9a2021f4d866699118b0229f64ae8634c940234be098b00d3eb"
        hex"023fa4dbd225c541024aaadb2240ab0f0255d020c0dfe34c026114c5d514f40e026c78e367d5dce20277fc92645c734902839feb9883d81c028f6307b5241341"
        hex"029b45ff4e6be28c02a748eadc38c83d02b36be2ba6d652502bfaeff29462a0f02cc12584dac6b9802d896063187e35c02e53a20c40ea8ee02f1febfda13acb8"
        hex"02fee3fb2e53be9c030be9ea61c129c6031910a4fbcdeee6032658426ab4a5a60333c0da03c00e1003414a8303915a12034ef5548e653758035cc165b057a12d"
        hex"036aaecd5da682060378bda272f32c0c0386edfbb582afbc03953fefd37d178503a3b395642b8f1a03b24902e8357ced03c1004ec9dc942103cfd98f5d37e510"
        hex"03ded4dae06df25703edf2477bedd01c03fd31eb42a75334040c93dc3242558d041c183033551520042bbefd1999b295043b8858a422d484044b74587d8f7433"
        hex"045b83123c3dd882046bb49b627dc395047c09095ec1d7ac048c80718bd03782049d1ae930f2666104add88582246bfc04beb95ba043401d04cfbd80993a81ea"
        hex"04e0e50968317ea604f2300af5b78b7705039e9a17efb5df051530cb92bbce540526e6b417e6d05a0538c068474eab75054abdfcaf0d701d055cdf85cba1e3e2"
        hex"056f251808177fbe05818ec7be2ddba205941ca9367f8a1205a6ced0a8a866b005b9a5523b6b5a6c05cca04204d7981705dfbfb40a6d53e705f303bc4141f893"
        hex"06066c6e8e23dc600619f9dec5bd78bc062dac20acb8269b06418347f7de620b06557f684c3d97260669a0953f477aad067de6e256f2f0670692526309dc8161"
        hex"06a6e32abf66642106bb994ccfd818d006d074dc847d9b4406e575ed17c62ce406fa9c91b562b841070fe8dd7a63d03007255ae375574c3a073af2b6a6658416"
        hex"0750b069ff6e2bf4076694106424d32c077c9dbcaa2d07080792cd8199361b3607a92371eb16997707bf9fa04be75a1007d6421f5a1e467a07ed0b01a6a8c7c7"
        hex"0803fa59b505e22f081b1039fb5fff2508324cb4e2a667530849afdcc6a66dd5086139c3f6244e090878ea7cb2f3bd2b0890c2193210311508a8c0ab9bb4dd4b"
        hex"08c0e6460b74678f08d932fa9050552f08f1a6db2cd0322a090a41f9d718735a09230468790114af093bee38f02bf4a10954ff7d0e1aede1096e38469845b04c"
        hex"098798a7482f5a3c09a120b0cb7bd31809bad074c404e83b09d4a804c7ef2d1309eea77261be9f760a08cecf106b11130a231e2c477456e40a3d959b6ef63f8d"
        hex"0a58352de3bc51830a72fcf4f75551ca0a8ded01f02694360aa90566097f15ee0ac4463273aa63060adfaf78540348010afb4148c5064ff10b16fbb4d6641005"
        hex"0b32decd8d1341450b4eeaa3e362a9240b6b1f48c90ad1c10b877ccd233f92630ba40341ccc169090bc0b2b795eea5980bdd8b3f44d467720bfa8ce9953f6dff"
        hex"0c17b7c738ccbce50c350be8d6fa14850c52895f0d363f540c70303a6ef134c30c8e008b85ac12330cabfa62d108eaa10cca1dd0c6da6d8c0ce86ae5d33365bc"
        hex"0d06e1b2587610590d258246af634d000d444cb32729a7430d63410805743a2d0d825f5586796e460da1a7abdd0992990dc11a1b329d51430de0b6b3a7640000";

    /// @notice Sets the profile's content hashes (every field; zero clears one).
    function rhSetProfile(LibRhAccounts.Profile calldata p) external nonReentrant(MODULE) whenNotPaused(MODULE) {
        uint256 id = LibRhAccounts.activeActor();
        LibRhAccounts.Profile storage cur = LibRhAccounts.s().profile[id];
        uint256 pictures = (p.avatarImg != cur.avatarImg ? 1 : 0) + (p.headerImg != cur.headerImg ? 1 : 0)
            + (p.bgImg != cur.bgImg ? 1 : 0);
        if (pictures != 0) LibRhAccounts.spendRate(id, "pictures", RH_PICTURES, RH_PICTURE_WINDOW, pictures);
        LibRhAccounts.s().profile[id] = p;
        emit RhProfileSet(id, p);
        _customize(id);
    }

    /// @notice Sets the wall's accent and background (0 = none). The
    ///         background is judged first, then the accent against it. An
    ///         unchanged accent is kept without being judged again, as the site
    ///         judges an accent only when one is sent (S:17436-17441): a
    ///         background-only change never fails on the accent.
    function rhSetWallStyle(uint32 accent, uint32 wallBg) external nonReentrant(MODULE) whenNotPaused(MODULE) {
        uint256 id = LibRhAccounts.activeActor();
        _checkColour(accent);
        _checkColour(wallBg);
        LibRhAccounts.WallStyle storage w = LibRhAccounts.s().wallStyle[id];
        if (!wallBgReadable(wallBg)) revert RhWallTooLight(wallBg);
        if (accent != w.accent && !wallAccentReadable(accent, wallBg)) revert RhAccentTooDark(accent);
        w.accent = accent;
        w.wallBg = wallBg;
        emit RhWallStyleSet(id, accent, wallBg);
        _customize(id);
    }

    /// @notice Would these colours pass? (For the Wall Style editor.)
    function rhWallStyleCheck(uint32 accent, uint32 wallBg) external pure returns (bool bgReadable, bool accentReadable) {
        _checkColour(accent);
        _checkColour(wallBg);
        bgReadable = wallBgReadable(wallBg);
        accentReadable = wallAccentReadable(accent, wallBg);
    }

    /// @notice The site's `wallBgReadable` (0 = no background: readable).
    function wallBgReadable(uint32 wallBg) internal pure returns (bool) {
        if (wallBg == 0) return true;
        uint256 bg = _lum(uint24(wallBg));
        return _ratioAtLeast(LUM_TEXT, bg, 700) && _ratioAtLeast(LUM_TEXT_DIM, bg, 450);
    }

    /// @notice The site's `wallAccentReadable` (0 = no accent: readable).
    function wallAccentReadable(uint32 accent, uint32 wallBg) internal pure returns (bool) {
        if (accent == 0) return true;
        uint256 a = _lum(uint24(accent));
        uint256 bg = wallBg == 0 ? LUM_SURFACE0 : _lum(uint24(wallBg));
        return _ratioAtLeast(a, bg, 449) && _ratioAtLeast(a, LUM_SURFACE1, 449) && _ratioAtLeast(a, LUM_SURFACE2, 449);
    }

    function _checkColour(uint32 c) private pure {
        if (c != 0 && c & ~uint32(0xffffff) != RH_COLOUR_SET) revert RhBadColour(c);
    }

    /// @dev WCAG relative luminance × 1e22.
    function _lum(uint24 rgb) private pure returns (uint256) {
        bytes memory t = LINEAR;
        uint256 c = rgb;
        return 2126 * _lin(t, c >> 16) + 7152 * _lin(t, c >> 8) + 722 * _lin(t, c);
    }

    function _lin(bytes memory t, uint256 v) private pure returns (uint256 x) {
        assembly ("memory-safe") {
            x := shr(192, mload(add(add(t, 0x20), mul(and(v, 0xff), 8))))
        }
    }

    /// @dev (max + 0.05) / (min + 0.05) ≥ ratio100 / 100.
    function _ratioAtLeast(uint256 x, uint256 y, uint256 ratio100) private pure returns (bool) {
        (uint256 hi, uint256 lo) = x >= y ? (x, y) : (y, x);
        return (hi + FLARE) * 100 >= ratio100 * (lo + FLARE);
    }

    function _customize(uint256 id) private {
        LibRhAccountsRules.pay(id, RH_CUSTOMIZE, RH_PTS_CUSTOMIZE, LibRhAccountsRules.customizeRef(id));
    }
}
