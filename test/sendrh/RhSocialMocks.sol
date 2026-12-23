// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibRhAccounts, RH_KIND_WALLET} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import {LibRhPoints} from "../../contracts/sendrh/libraries/LibRhPoints.sol";
import {IRhSpaces, IRhSpaceHooks} from "../../contracts/sendrh/interfaces/IRhSpaces.sol";
import {RhWallFacet} from "../../contracts/sendrh/RhWallFacet.sol";

/// @notice The test relay refused a selector the owner did not mark relayable.
error RhSocialTestNotRelayable(bytes4 selector);

/**
 * @dev TEST ONLY. Stands in for rhAccounts and rhPoints (built in parallel)
 *      through their shared libraries: opens accounts and links wallets,
 *      names operators and moderators, sets read-only sanctions, relays as
 *      DESIGN.md describes `rhRelay`, and reads the points ledger. It also
 *      plays another module (rhCalls) self-calling rhSocial.
 */
contract RhSocialTestAccountsFacet {
    function rhSocialTestOpen(address wallet) external returns (uint256) {
        return LibRhAccounts.create(RH_KIND_WALLET, wallet);
    }

    function rhSocialTestLink(uint256 account, address wallet) external {
        LibRhAccounts.linkWallet(account, wallet);
    }

    function rhSocialTestSetOperator(address who, bool allowed) external {
        LibRhAccounts.s().operator[who] = allowed;
    }

    function rhSocialTestSetModerator(address who, bool allowed) external {
        LibRhAccounts.s().moderator[who] = allowed;
    }

    function rhSocialTestSetReadOnly(uint256 account, uint64 until) external {
        LibRhAccounts.s().accounts[account].readOnlyUntil = until;
    }

    function rhSocialTestRelayable(bytes4 selector) external view returns (bool) {
        return LibRhAccounts.s().relayable[selector];
    }

    /// @dev rhRelay as DESIGN.md has it: an operator, a relayable selector, one self-call for the account.
    function rhSocialTestRelay(uint256 account, bytes calldata data) external returns (bytes memory ret) {
        LibRhAccounts.requireOperator();
        LibRhAccounts.requireExists(account);
        bytes4 selector = bytes4(data[:4]);
        if (!LibRhAccounts.s().relayable[selector]) revert RhSocialTestNotRelayable(selector);
        LibRhAccounts.setRelayed(account);
        bool ok;
        (ok, ret) = address(this).call(data);
        LibRhAccounts.setRelayed(0);
        if (!ok) {
            assembly ("memory-safe") {
                revert(add(ret, 32), mload(ret))
            }
        }
    }

    function rhSocialTestSetKind(bytes32 kind, bool social, bool race, uint16 dailyCap) external {
        LibRhPoints.setKind(kind, social, race, dailyCap);
    }

    function rhSocialTestKind(bytes32 kind) external view returns (bool known, bool social, bool race, uint16 dailyCap) {
        LibRhPoints.Storage storage st = LibRhPoints.s();
        return (st.kinds[kind].known, st.kinds[kind].social, st.kinds[kind].race, st.kinds[kind].dailyCap);
    }

    function rhSocialTestPoints(uint256 account) external view returns (uint256) {
        return LibRhPoints.s().points[account];
    }

    function rhSocialTestRefSpent(bytes32 ref) external view returns (bool) {
        return LibRhPoints.s().refSpent[ref];
    }

    function rhSocialTestDayCount(uint256 account, bytes32 kind) external view returns (uint256) {
        return LibRhPoints.s().dayCount[account][kind][LibRhPoints.day(block.timestamp)];
    }

    function rhSocialTestLiveCommunity(uint256 account, bool live) external {
        LibRhPoints.addLiveCommunity(account, live);
    }

    /// @dev Plays rhCalls: a self-call of rhSocial's module entry, made for `author`.
    function rhSocialTestModulePost(uint256 author, uint8 kind, uint256 link, uint256 space, bytes32 contentHash, uint256 len)
        external
        returns (uint256)
    {
        return RhWallFacet(address(this)).rhSocialModulePost(author, kind, link, space, contentHash, len);
    }

    /// @dev A module's self-call with no relay running: it must act for nobody.
    function rhSocialTestSelfCall(bytes calldata data) external returns (bytes memory ret) {
        bool ok;
        (ok, ret) = address(this).call(data);
        if (!ok) {
            assembly ("memory-safe") {
                revert(add(ret, 32), mload(ret))
            }
        }
    }

    /// @dev Plays rhCalls spending the shared `react` / `cmt` keys (Sent It reactions and comments).
    function rhSocialTestRateLimit(uint256 account, bytes32 key, uint256 max, uint256 window) external {
        LibRhAccounts.rateLimit(account, key, max, window);
    }
}

/// @dev TEST ONLY: the mock spaces' state.
library LibRhSocialTestSpaces {
    bytes32 internal constant POSITION = keccak256("test.sendrh.social.spaces");

    struct Storage {
        mapping(uint256 => mapping(uint256 => bool)) canPost;
        mapping(uint256 => mapping(uint256 => bool)) canRead;
        mapping(uint256 => bool) isPrivate;
        uint256 hookCalls;
        uint256 space;
        uint8 action;
        uint256 postId;
        uint256 item;
        uint256 actor;
        uint256 author;
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 p = POSITION;
        assembly ("memory-safe") {
            st.slot := p
        }
    }
}

/// @dev TEST ONLY: stands in for rhCommunity's side of IRhSpaces.
contract RhSocialMockSpacesFacet is IRhSpaces {
    function rhSpaceCanPost(uint256 space, uint256 account) external view returns (bool) {
        return LibRhSocialTestSpaces.s().canPost[space][account];
    }

    function rhSpaceCanRead(uint256 space, uint256 account) external view returns (bool) {
        return LibRhSocialTestSpaces.s().canRead[space][account];
    }

    function rhSpaceIsPrivate(uint256 space) external view returns (bool) {
        return LibRhSocialTestSpaces.s().isPrivate[space];
    }

    function rhSocialTestSetSpace(uint256 space, bool isPrivate) external {
        LibRhSocialTestSpaces.s().isPrivate[space] = isPrivate;
    }

    /// @dev A member may post and read.
    function rhSocialTestSetMember(uint256 space, uint256 account, bool allowed) external {
        LibRhSocialTestSpaces.s().canPost[space][account] = allowed;
        LibRhSocialTestSpaces.s().canRead[space][account] = allowed;
    }

    /// @dev Reading alone (the site's read check is looser than its post check).
    function rhSocialTestSetReader(uint256 space, uint256 account, bool allowed) external {
        LibRhSocialTestSpaces.s().canRead[space][account] = allowed;
    }

    function rhSocialTestHook()
        external
        view
        returns (uint256 calls, uint256 space, uint8 action, uint256 postId, uint256 item, uint256 actor, uint256 author)
    {
        LibRhSocialTestSpaces.Storage storage st = LibRhSocialTestSpaces.s();
        return (st.hookCalls, st.space, st.action, st.postId, st.item, st.actor, st.author);
    }
}

/// @dev TEST ONLY: the optional community hook, recording its last call.
contract RhSocialMockHookFacet is IRhSpaceHooks {
    function rhSpaceOnWall(uint256 space, uint8 action, uint256 postId, uint256 item, uint256 actor, uint256 author) external {
        require(msg.sender == address(this), "self-calls only");
        LibRhSocialTestSpaces.Storage storage st = LibRhSocialTestSpaces.s();
        st.hookCalls++;
        st.space = space;
        st.action = action;
        st.postId = postId;
        st.item = item;
        st.actor = actor;
        st.author = author;
    }
}

/// @dev TEST ONLY: a contract to mention or pin as a token.
contract RhSocialMockToken {
    string public symbol = "TKN";
}

/// @dev TEST ONLY: a Uniswap v2 style pair with settable reserves and cumulatives.
contract RhSocialMockPair {
    address public token0;
    address public token1;
    uint112 private r0;
    uint112 private r1;
    uint32 private at;
    uint256 public price0CumulativeLast;
    uint256 public price1CumulativeLast;

    constructor(address a, address b) {
        (token0, token1) = a < b ? (a, b) : (b, a);
    }

    function set(uint112 reserve0, uint112 reserve1, uint32 timestamp, uint256 c0, uint256 c1) external {
        (r0, r1, at, price0CumulativeLast, price1CumulativeLast) = (reserve0, reserve1, timestamp, c0, c1);
    }

    function getReserves() external view returns (uint112, uint112, uint32) {
        return (r0, r1, at);
    }
}

/// @dev TEST ONLY: a v2 factory that knows the pairs it was told about.
contract RhSocialMockFactory {
    mapping(address => mapping(address => address)) public getPair;

    function add(address pair) external {
        address a = RhSocialMockPair(pair).token0();
        address b = RhSocialMockPair(pair).token1();
        getPair[a][b] = pair;
        getPair[b][a] = pair;
    }
}
