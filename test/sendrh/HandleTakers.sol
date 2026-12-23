// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

/// @dev Contracts a visitor deploys on the public practice world to take a @handle where no check before a move sees it
///      (round 5's G2 redesign, test/practice-server.ts). None has a receive() or a payable fallback: ETH sent to one
///      reverts, so the server can never pay a Send ID's gas into one (round 4's U1).

interface IRhForTakers {
    function rhJoin(string calldata handle, uint32 flags, bytes calldata invite) external returns (uint256);
    function rhSetHandle(string calldata handle) external;
}

/// @dev Joins with `name` in its constructor, then does nothing: one ordinary function, no receive, no fallback.
contract G2Joiner {
    constructor(address diamond, string memory name) {
        IRhForTakers(diamond).rhJoin(name, 3, "");
    }

    function ping() external pure returns (uint256) {
        return 1;
    }
}

/// @dev A Send ID of its own (joined with no handle), renamed when its factory says so.
contract G2Child {
    address private immutable diamond;
    address private immutable factory;

    constructor(address diamond_) {
        diamond = diamond_;
        factory = msg.sender;
        IRhForTakers(diamond_).rhJoin("", 3, "");
    }

    function name(string calldata handle) external {
        require(msg.sender == factory, "factory only");
        IRhForTakers(diamond).rhSetHandle(handle);
    }
}

/// @dev Makes children (each a Send ID), then names any number of them in one transaction.
contract G2Factory {
    address private immutable diamond;
    G2Child[] public children;

    constructor(address diamond_) {
        diamond = diamond_;
    }

    function spawn(uint256 n) external {
        for (uint256 i; i < n; ++i) children.push(new G2Child(diamond));
    }

    function nameAll(string[] calldata handles) external {
        for (uint256 i; i < handles.length; ++i) children[i].name(handles[i]);
    }

    function count() external view returns (uint256) {
        return children.length;
    }
}

/// @dev Passes the cast guard's pocket-diamond test (its facetAddress(owner()) answers the world's OwnershipFacet), and
///      its acceptOwnership joins with `name` as itself: a cast move that runs visitor code (round 4's H1).
contract G2FakePocket {
    address private immutable diamond;
    address private immutable ownershipFacet;
    string private handle;

    constructor(address diamond_, address ownershipFacet_, string memory handle_) {
        diamond = diamond_;
        ownershipFacet = ownershipFacet_;
        handle = handle_;
    }

    function facetAddress(bytes4) external view returns (address) {
        return ownershipFacet;
    }

    function owner() external view returns (address) {
        return address(this);
    }

    function acceptOwnership() external {
        IRhForTakers(diamond).rhJoin(handle, 3, "");
    }
}
