// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

/// @dev Contracts a visitor deploys on the public practice world to move wallets where the gate can't read the call
///      (round 7: S1 and S2 of round 6's review, test/published-accounts.ts). TEST ONLY.

/// @dev Sends each call to the diamond as itself, in one transaction, and reverts with the first failure's reason (a
///      wallet of a Send ID that whittles it down to one published wallet in a single move).
contract RhBatcher {
    address private immutable target;

    constructor(address diamond) {
        target = diamond;
    }

    function batch(bytes[] calldata calls) external {
        for (uint256 i; i < calls.length; ++i) {
            (bool ok, bytes memory ret) = target.call(calls[i]);
            if (!ok) {
                assembly ("memory-safe") {
                    revert(add(ret, 32), mload(ret))
                }
            }
        }
    }
}

/// @dev Forwards any call to the diamond as itself and swallows a failure, so a preflight of a link that the chain
///      would refuse now still passes (the move is estimated cheap, and sent later with the gas it names).
contract RhSwallower {
    address private immutable target;

    constructor(address diamond) {
        target = diamond;
    }

    fallback() external {
        (bool ok,) = target.call(msg.data);
        ok;
    }
}
