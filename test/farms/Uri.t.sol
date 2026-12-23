// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {FarmsFixture} from "./FarmsFixture.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import {LibKdHero} from "../../contracts/kingdoms/libraries/LibKdHero.sol";
import {UriFacet} from "../../contracts/farms/UriFacet.sol";
import {UriCardFacet, UriNoSuchToken} from "../../contracts/farms/UriCardFacet.sol";
import {UriCard} from "../../contracts/farms/libraries/LibSendUriCard.sol";
import {LibSendUriCard} from "../../contracts/farms/libraries/LibSendUriCard.sol";
import {LibSendUriBase64} from "../../contracts/farms/libraries/LibSendUriBase64.sol";

contract UriTest is FarmsFixture {
    UriFacet internal uri;
    UriCardFacet internal cards;

    function setUp() public {
        setUpTd();
        cutUri();
        uri = UriFacet(diamond);
        cards = UriCardFacet(diamond);
    }

    function contains(string memory haystack, string memory needle) internal pure returns (bool) {
        bytes memory h = bytes(haystack);
        bytes memory n = bytes(needle);
        if (n.length > h.length) return false;
        for (uint256 i = 0; i <= h.length - n.length; ++i) {
            bool hit = true;
            for (uint256 j = 0; j < n.length; ++j) {
                if (h[i + j] != n[j]) {
                    hit = false;
                    break;
                }
            }
            if (hit) return true;
        }
        return false;
    }

    function assertHas(string memory haystack, string memory needle) internal pure {
        assertTrue(contains(haystack, needle), needle);
    }

    // ------------------------------------------------------------------
    // heroes
    // ------------------------------------------------------------------

    function test_HeroCardShowsTheKingdomsRecord() public {
        seedHero(1, "Randy", LibKdHero.MAGE, 7);
        mintTo(alice, heroId(1), 1);
        string memory json = uri.uriJsonOf(heroId(1));
        assertHas(json, '{"name":"Randy","description":"Kingdoms hero #1 of the Send world."');
        assertHas(json, '{"trait_type":"Class","value":"Mage"}');
        assertHas(json, '{"trait_type":"Level","display_type":"number","value":7}');
        assertHas(json, '{"trait_type":"XP","display_type":"number","value":120}');
        assertHas(json, '{"trait_type":"Status","value":"Idle"}');
        assertHas(json, '{"trait_type":"Gender","value":"Male"}');
        assertHas(json, '{"trait_type":"Health","value":"80 / 100"}');
        assertHas(json, '{"trait_type":"Mana","value":"30 / 50"}');
        assertHas(json, '{"trait_type":"Defense","display_type":"number","value":18}');
        assertHas(json, '{"trait_type":"Gear","value":"2 / 7"}');
        assertHas(json, string.concat('{"trait_type":"Holder","value":"', LibSendUriCard.shortAddress(alice), '"}'));
        string memory svg = uri.uriSvgOf(heroId(1));
        assertHas(svg, '<svg xmlns="http://www.w3.org/2000/svg"');
        assertHas(svg, ">HERO #1</text>");
        assertHas(svg, ">Randy</text>");
        assertHas(svg, ">Mage</text>");
        assertHas(svg, "SEND LEDGER</text></svg>");
        UriCard memory c = cards.uriCardOf(heroId(1));
        assertEq(c.rows.length, 17);
        assertEq(c.accent, "#f2b134");
        assertEq(c.title, "Randy");
    }

    function test_HeroStatusAndClassNames() public {
        seedHero(1, "", 5, 1);
        kd.mockTdSetHeroStatus(1, LibKdHero.LISTED);
        mintTo(alice, heroId(1), 1);
        string memory json = uri.uriJsonOf(heroId(1));
        assertHas(json, '"name":"Hero #1"');
        assertHas(json, '"value":"Class 5"');
        assertHas(json, '"value":"Listed"');
        kd.mockTdSetHeroStatus(1, LibKdHero.GEM_QUEST);
        assertHas(uri.uriJsonOf(heroId(1)), '"value":"Gem quest"');
        kd.mockTdSetHeroStatus(1, 42);
        assertHas(uri.uriJsonOf(heroId(1)), '"value":"Status 42"');
    }

    function test_UriIsBase64OfTheJsonAndTheImageOfTheSvg() public {
        seedHero(1, "Randy", LibKdHero.WARRIOR, 2);
        mintTo(alice, heroId(1), 1);
        string memory json = uri.uriJsonOf(heroId(1));
        assertEq(uri.uriOf(heroId(1)), string.concat("data:application/json;base64,", vm.toBase64(json)));
        assertHas(json, string.concat('"image":"data:image/svg+xml;base64,', vm.toBase64(uri.uriSvgOf(heroId(1))), '"'));
    }

    function test_PlayerTextIsEscaped() public {
        seedHero(1, "Ev\"il\\<b>&'x", LibKdHero.WARRIOR, 1);
        mintTo(alice, heroId(1), 1);
        assertHas(uri.uriJsonOf(heroId(1)), '"name":"Ev\\"il\\\\<b>&\'x"');
        string memory svg = uri.uriSvgOf(heroId(1));
        assertHas(svg, ">Ev&quot;il\\&lt;b&gt;&amp;&#39;x</text>");
        assertFalse(contains(svg, "<b>"));

        seedHero(2, "a\nb", LibKdHero.WARRIOR, 1);
        mintTo(alice, heroId(2), 1);
        assertHas(uri.uriJsonOf(heroId(2)), '"name":"a\\u000ab"');
        assertHas(uri.uriSvgOf(heroId(2)), ">a b</text>");
    }

    function test_LongNamesAreCutOnACharacterBoundary() public {
        string memory name = unicode"Ünïcödé Ünïcödé"; // 23 bytes, the last character 2 bytes
        seedHero(1, name, LibKdHero.WARRIOR, 1);
        mintTo(alice, heroId(1), 1);
        assertHas(uri.uriSvgOf(heroId(1)), unicode">Ünïcödé Ünïcöd…</text>");
        assertHas(uri.uriJsonOf(heroId(1)), string.concat('"name":"', name, '"'));
    }

    // ------------------------------------------------------------------
    // treasures
    // ------------------------------------------------------------------

    function test_TreasureCardShowsTheCatalogue() public {
        uint256 schema = kd.mockTdCreateTreasure(3, "Golden Towel", "ipfs://towel");
        uint256 id = LibLedger.makeId(LibLedger.KIND_TREASURE, schema);
        mintTo(alice, id, 5);
        string memory json = uri.uriJsonOf(id);
        assertHas(json, '"name":"Golden Towel"');
        assertHas(json, '{"trait_type":"Kind","value":"Treasure"}');
        assertHas(json, '{"trait_type":"Rank","display_type":"number","value":3}');
        assertHas(json, '{"trait_type":"Supply","display_type":"number","value":5}');
        assertHas(json, '{"trait_type":"Source","value":"ipfs://towel"}');
        assertHas(uri.uriSvgOf(id), ">TREASURE #1</text>");
        assertEq(cards.uriCardOf(id).accent, "#b06cf0");
    }

    // ------------------------------------------------------------------
    // currencies and generic cards
    // ------------------------------------------------------------------

    function test_SendCardShowsItsBacking() public {
        giveSend(alice, 1.5 ether);
        string memory json = uri.uriJsonOf(SEND);
        assertHas(json, '"name":"Send"');
        assertHas(json, '{"trait_type":"Kind","value":"Currency"}');
        assertHas(json, '{"trait_type":"Symbol","value":"SEND"}');
        assertHas(json, '{"trait_type":"Supply","value":"1.5"}');
        assertHas(json, '{"trait_type":"Decimals","display_type":"number","value":18}');
        assertHas(json, '{"trait_type":"Backed by","value":"1.5"}');
        assertHas(json, string.concat('{"trait_type":"ERC-20","value":"', LibSendUriCard.shortAddress(address(sendToken)), '"}'));
        assertHas(uri.uriSvgOf(SEND), ">CURRENCY #2</text>");
    }

    function test_EthCard() public {
        giveEth(alice, 2.25 ether);
        string memory json = uri.uriJsonOf(ETH);
        assertHas(json, '"name":"Ether"');
        assertHas(json, '{"trait_type":"Supply","value":"2.25"}');
        assertFalse(contains(json, "Backed by"));
    }

    function test_DropCard() public {
        uint256 id = dropId(7, 42);
        mintTo(bob, id, 1);
        string memory json = uri.uriJsonOf(id);
        assertHas(json, '"name":"Drop 7 #42"');
        assertHas(json, '{"trait_type":"Collection","value":"7"}');
        assertHas(json, '{"trait_type":"Serial","value":"42"}');
        assertHas(json, '{"trait_type":"Supply","value":"1"}');
        assertHas(json, string.concat('{"trait_type":"Holder","value":"', LibSendUriCard.shortAddress(bob), '"}'));
        assertHas(uri.uriSvgOf(id), ">DROP 7 #42</text>");
    }

    function test_GenericCardsForEveryOtherKind() public {
        mintTo(alice, gearId(5), 1);
        assertHas(uri.uriJsonOf(gearId(5)), '"name":"Gear #5"');
        uint256 stakeId = LibLedger.makeId(LibLedger.KIND_STAKE, 3);
        mintTo(alice, stakeId, 1);
        assertHas(uri.uriSvgOf(stakeId), ">STAKE POSITION #3</text>");
        uint256 lp = LibLedger.makeId(LibLedger.KIND_LP, 1);
        mintTo(alice, lp, 3 ether);
        minter.mockLedgerSetMeta(lp, "SEND/ETH LP", "SLP", 18);
        string memory lpJson = uri.uriJsonOf(lp);
        assertHas(lpJson, '"name":"SEND/ETH LP"');
        assertHas(lpJson, '{"trait_type":"Symbol","value":"SLP"}');
        assertHas(lpJson, '{"trait_type":"Supply","value":"3"}');
        assertFalse(contains(lpJson, "Holder"));
        uint256 item = LibLedger.makeId(LibLedger.KIND_ITEM, 8);
        mintTo(alice, item, 4 ether);
        assertHas(uri.uriJsonOf(item), '{"trait_type":"Kind","value":"Item"}');
        uint256 odd = LibLedger.makeId(10, 1);
        mintTo(alice, odd, 1);
        assertHas(uri.uriJsonOf(odd), '"name":"Kind 10 #1"');
        // kind 9 is Season Hall's items: an id that can't be an item still gets the generic card, under its kind's name
        uint256 stray = LibLedger.makeId(LibLedger.KIND_SEASON, 1);
        mintTo(alice, stray, 1);
        assertHas(uri.uriJsonOf(stray), '"name":"Season item #1"');
        // a hero id with no Kingdoms record gets the generic card
        mintTo(alice, heroId(9), 1);
        assertHas(uri.uriJsonOf(heroId(9)), '"name":"Hero #9"');
        assertEq(cards.uriCardOf(heroId(9)).rows.length, 5);
    }

    function test_UnmintedIdsRevert() public {
        vm.expectRevert(abi.encodeWithSelector(UriNoSuchToken.selector, heroId(1)));
        uri.uriOf(heroId(1));
        vm.expectRevert(abi.encodeWithSelector(UriNoSuchToken.selector, SEND));
        uri.uriJsonOf(SEND);
        vm.expectRevert(abi.encodeWithSelector(UriNoSuchToken.selector, 0));
        cards.uriCardOf(0);
        // once minted, it renders
        mintTo(alice, gearId(1), 1);
        uri.uriOf(gearId(1));
    }

    // ------------------------------------------------------------------
    // the string helpers
    // ------------------------------------------------------------------

    function test_Base64Vectors() public pure {
        assertEq(LibSendUriBase64.encode(""), "");
        assertEq(LibSendUriBase64.encode("f"), "Zg==");
        assertEq(LibSendUriBase64.encode("fo"), "Zm8=");
        assertEq(LibSendUriBase64.encode("foo"), "Zm9v");
        assertEq(LibSendUriBase64.encode("foob"), "Zm9vYg==");
        assertEq(LibSendUriBase64.encode("fooba"), "Zm9vYmE=");
        assertEq(LibSendUriBase64.encode("foobar"), "Zm9vYmFy");
    }

    function testFuzz_Base64MatchesTheCheatcode(bytes memory data) public pure {
        assertEq(LibSendUriBase64.encode(data), vm.toBase64(data));
    }

    function test_FormatUnits() public pure {
        assertEq(LibSendUriCard.formatUnits(0, 18), "0");
        assertEq(LibSendUriCard.formatUnits(1 ether, 18), "1");
        assertEq(LibSendUriCard.formatUnits(1.5 ether, 18), "1.5");
        assertEq(LibSendUriCard.formatUnits(0.0001 ether, 18), "0.0001");
        assertEq(LibSendUriCard.formatUnits(0.00001 ether, 18), "0");
        assertEq(LibSendUriCard.formatUnits(1_000_000_000 ether, 18), "1000000000");
        assertEq(LibSendUriCard.formatUnits(123456789, 4), "12345.6789");
        assertEq(LibSendUriCard.formatUnits(150, 2), "1.5");
        assertEq(LibSendUriCard.formatUnits(7, 0), "7");
    }

    function test_NumberAndAddressStrings() public pure {
        assertEq(LibSendUriCard.toString(0), "0");
        assertEq(LibSendUriCard.toString(1234567890), "1234567890");
        assertEq(
            LibSendUriCard.toString(type(uint256).max),
            "115792089237316195423570985008687907853269984665640564039457584007913129639935"
        );
        address a = 0x00000000000000000000000000000000DeaDBeef;
        assertEq(LibSendUriCard.toHexString(a), "0x00000000000000000000000000000000deadbeef");
        assertEq(LibSendUriCard.shortAddress(a), unicode"0x0000…beef");
    }

    function testFuzz_ToStringMatchesTheCheatcode(uint256 v) public pure {
        assertEq(LibSendUriCard.toString(v), vm.toString(v));
    }
}
