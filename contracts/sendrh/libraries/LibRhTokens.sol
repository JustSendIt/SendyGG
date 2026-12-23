// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibDiamond} from "../../libraries/LibDiamond.sol";
import {LibRhAccounts} from "./LibRhAccounts.sol";
import {LibRhCalls} from "./LibRhCalls.sol";
import {LibRhSocial} from "./LibRhSocial.sol";

/// @notice Only the owner or a moderator curates the listed tokens.
error RhNotCurator(address caller);
/// @notice Calls, Sent Its and new communities take listed tokens only (`rhTokenSetListed`).
error RhTokenNotListed(address token);
/// @notice A quote asset (WETH, or a quote rhSocial prices pins in) is never a token of its own here.
error RhTokenIsQuote(address token);
/// @notice Only a contract can be listed.
error RhTokenNotAContract(address token);

interface IRhTokenEvents {
    event RhTokenListed(address indexed token, bool listed, address indexed by);
}

/**
 * @title LibRhTokens
 * @notice The listed tokens: the ones a Send Call, a Sent It and a new
 *         community may point at. SendRH.com keeps a self-owned pool or a
 *         1-wei community floor from paying out with USD floors (a call needs
 *         $2,000 of liquidity, a community $100 held and $500 pooled), the
 *         $100 holder proof and per-IP limits. None of those can live on a
 *         chain without an oracle (DESIGN.md decision 2), so on-chain the
 *         owner and the moderators curate instead: a token counts only once
 *         one of them lists it.
 * @dev    Shared storage of the SendRH modules (rhCommunity serves the setter
 *         and the view; rhCalls reads it), ERC-7201 `send.sendrh.tokens`. A
 *         quote asset is never listed: the calls module's WETH and the quotes
 *         rhSocial prices pins in (`rhSocialSetQuote`), whenever they were named.
 */
library LibRhTokens {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.sendrh.tokens")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0xf11388d2dac9b584c45eeff425cc3d8bbafe9efa71bb7e45499c31fbc5b3e800;

    /// @custom:storage-location erc7201:send.sendrh.tokens
    struct Storage {
        mapping(address => bool) listed;
        uint256 count; // tokens listed now
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    /// @notice A quote asset: the calls module's WETH, or a quote token rhSocial prices pins in.
    function isQuote(address token) internal view returns (bool) {
        if (token == address(0)) return false;
        return token == LibRhCalls.s().weth || LibRhSocial.s().quotes[token];
    }

    /// @notice Listed, and not a quote asset (a quote named after its listing stops counting).
    function isListed(address token) internal view returns (bool) {
        return s().listed[token] && !isQuote(token);
    }

    function requireListed(address token) internal view {
        if (!isListed(token)) revert RhTokenNotListed(token);
    }

    /// @notice The owner or a moderator lists a token, or takes it off the list. Taking a token off
    ///         stops new calls, Sent Its and communities on it; what exists stays.
    function setListed(address token, bool listed) internal {
        if (msg.sender != LibDiamond.contractOwner() && !LibRhAccounts.isModerator(msg.sender)) revert RhNotCurator(msg.sender);
        Storage storage st = s();
        if (listed) {
            if (token.code.length == 0) revert RhTokenNotAContract(token);
            if (isQuote(token)) revert RhTokenIsQuote(token);
        }
        if (st.listed[token] != listed) {
            st.listed[token] = listed;
            if (listed) st.count++;
            else st.count--;
        }
        emit IRhTokenEvents.RhTokenListed(token, listed, msg.sender);
    }

    /// @notice Lists a token for the module's own init or the owner's own communities (no curator check).
    function list(address token) internal {
        Storage storage st = s();
        if (st.listed[token]) return;
        st.listed[token] = true;
        st.count++;
        emit IRhTokenEvents.RhTokenListed(token, true, msg.sender);
    }
}
