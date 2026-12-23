// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../../ledger/LibLedger.sol";
import {LibRhAccounts} from "../../sendrh/libraries/LibRhAccounts.sol";
import {LibSeasons} from "../../seasons/libraries/LibSeasons.sol";
import {LibSendlingIds} from "./LibSendlingIds.sol";
import {ISendlingView} from "../interfaces/ISendlings.sol";
import {SendlingPocket} from "../SendlingPocket.sol";

/// @notice How much of one ERC-20 a Sendling's pocket holds.
struct SendlingPocketBalance {
    address token;
    uint256 amount;
}

/// @notice The module's settings and books, as the game shows them.
struct SendlingPocketConfigView {
    address pocket; // the SendlingPocket contract that holds every Sendling's ERC-20s
    uint256 maxTokens; // different tokens one Sendling's pocket may hold at once
    bool paused;
}

error SendlingPocketAlreadyInitialized();
/// @notice `id` is no adopted Sendling (a sealed or opening Toy Box has no pocket).
error SendlingPocketNotASendling(uint256 id);
/// @notice Only the Send ID whose linked wallet or vault holds the Sendling may (never a renter, a listing or a
///         rental escrow, nor anyone else).
error SendlingPocketNotHolder(uint256 id, uint256 account);
/// @notice A token the pocket never holds: the pocket itself, the diamond, or address 0.
error SendlingPocketBadToken(address token);
/// @notice Nothing to move, or nothing arrived.
error SendlingPocketEmpty();
/// @notice The pocket holds less of `token` for this Sendling than that.
error SendlingPocketShort(address token, uint256 held, uint256 needed);
/// @notice The Sendling's pocket already holds `max` different tokens: take one out first.
error SendlingPocketFull(uint256 id, uint256 max);
/// @notice Nothing of `token` sits in the pocket outside every Sendling's books.
error SendlingPocketNothingStranded(address token);
/// @notice The sweep of `amount` took `sent` from the pocket and left it holding less than the Sendlings' books: a
///         Sendling's share would go too (for a token with a fee on top, sweep less: stranded minus the fee).
error SendlingPocketSweepTookShare(address token, uint256 amount, uint256 sent);

/// @notice Events of the Sendling's pocket.
interface ISendlingPocketEvents {
    /// @notice `amount` of `token` arrived in Sendling `id`'s pocket from `from` (what arrived, after any fee).
    event SendlingPocketDeposited(uint256 indexed id, address indexed token, address indexed from, uint256 amount);
    /// @notice `amount` of `token` left Sendling `id`'s pocket for `to`.
    event SendlingPocketWithdrawn(uint256 indexed id, address indexed token, address indexed to, uint256 amount);
    /// @notice The holder gave up `amount` of `token` in Sendling `id`'s pocket: it is stranded now (sweepable).
    event SendlingPocketForfeited(uint256 indexed id, address indexed token, uint256 indexed account, uint256 amount);
    /// @notice What sat in the pocket outside every Sendling's books went to the treasury.
    event SendlingPocketStrandedSwept(address indexed token, address indexed to, uint256 amount);
}

/**
 * @title LibSendlingPocket
 * @notice The Sendling's pocket (contracts/sendlings/SENDLINGPOCKET.md): ERC-20s a Sendling carries. The tokens sit in
 *         one `SendlingPocket` contract the init deploys, never in the diamond, so the ledger still holds only SEND
 *         and ETH; the diamond keeps the books, per Sendling id, so a pocket travels with its Sendling through any
 *         transfer or sale. Only the Send ID holding the Sendling (a linked wallet, or its vault) may move a pocket.
 * @dev    Storage is ERC-7201 `send.sendlings.sendlingPocket`; the pause and lock key is `sendlings.sendlingPocket`.
 */
library LibSendlingPocket {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.sendlings.sendlingPocket")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0x26b6d8b127321143c5e0af39aa3ff8df38d79b9854132233682b3e340d461800;

    bytes32 internal constant MODULE = "sendlings.sendlingPocket";

    /// @dev Different tokens one Sendling's pocket may hold at once (the views and a Send-off read them all).
    uint256 internal constant MAX_TOKENS = 16;

    /// @dev The sendling module's `sendlingAdoptedOf`, asked by a bounded self-call (the pocket needs it).
    uint256 internal constant ADOPTED_GAS = 60_000;

    /// @custom:storage-location erc7201:send.sendlings.sendlingPocket
    struct Storage {
        bool initialized;
        address pocket; // the SendlingPocket contract
        mapping(uint256 => mapping(address => uint256)) held; // Sendling => token => amount
        mapping(uint256 => address[]) tokens; // Sendling => the tokens it holds now
        mapping(uint256 => mapping(address => uint256)) at; // Sendling => token => its place in `tokens` + 1
        mapping(address => uint256) booked; // token => every Sendling's amount together
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    function pocket() internal view returns (SendlingPocket) {
        return SendlingPocket(s().pocket);
    }

    /// @notice Refuses a token the pocket must never hold: itself, the diamond, address 0.
    function checkToken(address token) internal view {
        if (token == address(0) || token == s().pocket || token == address(this)) revert SendlingPocketBadToken(token);
    }

    /// @notice Is `id` a Sendling that was adopted? Asks the sendling module (its pocket can't be used without it).
    function adopted(uint256 id) internal view returns (bool) {
        if (!LibSendlingIds.isSendling(id)) return false;
        (bool ok, bytes memory ret) =
            address(this).staticcall{gas: ADOPTED_GAS}(abi.encodeCall(ISendlingView.sendlingAdoptedOf, (id)));
        return ok && ret.length == 32 && abi.decode(ret, (bool));
    }

    /// @notice The Sendling's holder, refusing unless `account` holds it (a linked wallet or its vault): a renter, a
    ///         listing or rental escrow, or anyone else never moves its pocket.
    function requireHolder(uint256 id, uint256 account) internal view returns (address holder) {
        if (!adopted(id)) revert SendlingPocketNotASendling(id);
        holder = LibLedger.ownerOf(id);
        if (account == 0 || (LibRhAccounts.accountOf(holder) != account && holder != LibSeasons.vaultOf(account))) {
            revert SendlingPocketNotHolder(id, account);
        }
    }

    function credit(uint256 id, address token, uint256 amount) internal {
        if (amount == 0) revert SendlingPocketEmpty();
        Storage storage st = s();
        if (st.at[id][token] == 0) {
            if (st.tokens[id].length >= MAX_TOKENS) revert SendlingPocketFull(id, MAX_TOKENS);
            st.tokens[id].push(token);
            st.at[id][token] = st.tokens[id].length;
        }
        st.held[id][token] += amount;
        st.booked[token] += amount;
    }

    function debit(uint256 id, address token, uint256 amount) internal {
        Storage storage st = s();
        uint256 held = st.held[id][token];
        if (amount == 0 || held < amount) revert SendlingPocketShort(token, held, amount);
        unchecked {
            st.held[id][token] = held - amount;
            st.booked[token] -= amount;
        }
        if (held == amount) {
            uint256 i = st.at[id][token];
            address[] storage list = st.tokens[id];
            address last = list[list.length - 1];
            list[i - 1] = last;
            st.at[id][last] = i;
            list.pop();
            delete st.at[id][token];
        }
    }

    /// @notice Everything in Sendling `id`'s pocket now.
    function pocketOf(uint256 id) internal view returns (SendlingPocketBalance[] memory list) {
        Storage storage st = s();
        address[] storage tokens = st.tokens[id];
        list = new SendlingPocketBalance[](tokens.length);
        for (uint256 i; i < tokens.length; ++i) list[i] = SendlingPocketBalance(tokens[i], st.held[id][tokens[i]]);
    }
}
