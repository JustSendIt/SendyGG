// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../../ledger/LibLedger.sol";

/// @notice One airdrop as the UI shows it.
struct AirdropView {
    uint256 id;
    address funder;
    bytes32 root;
    uint64 createdAt;
    uint64 deadline; // claims are open while block.timestamp < deadline
    uint256 total; // SEND put in (at creation and by top-ups)
    uint256 claimed; // SEND paid to claimers
    uint256 claims; // accounts that claimed
    uint256 left; // total − claimed, until the funder takes it back
    bool open; // before the deadline
    bool reclaimed;
    uint256 reclaimedAmount;
}

struct AirdropConfigView {
    uint64 minClaimWindow;
    uint64 maxClaimWindow;
    uint64 maxClaimWindowCap;
    uint256 minTotal;
    address escrow;
}

error AirdropAlreadyInitialized();
error AirdropZeroAddress();
error AirdropZeroRoot();
error AirdropZeroAmount();
error AirdropTotalTooSmall(uint256 total, uint256 minimum);
/// @notice The deadline must leave at least a day, and at most the owner's window, for claims.
error AirdropInvalidDeadline(uint64 deadline, uint64 earliest, uint64 latest);
error AirdropNoSuchDrop(uint256 id);
error AirdropClosed(uint256 id, uint64 deadline);
error AirdropStillOpen(uint256 id, uint64 deadline);
error AirdropAlreadyClaimed(uint256 id, address account);
/// @notice The proof does not put (account, amount) under the drop's root.
error AirdropInvalidProof(uint256 id, address account, uint256 amount);
/// @notice The drop holds less than this claim: its list promises more than was put in.
error AirdropFundsShort(uint256 id, uint256 left, uint256 amount);
error AirdropNotFunder(uint256 id, address caller);
error AirdropNothingToReclaim(uint256 id);
error AirdropWindowOutOfRange(uint64 window, uint64 minimum, uint64 maximum);
error AirdropNothingToSweep();

/// @notice Events of the airdrop module.
interface IAirdropEvents {
    event AirdropCreated(uint256 indexed id, address indexed funder, bytes32 root, uint256 total, uint64 deadline);
    event AirdropToppedUp(uint256 indexed id, address indexed from, uint256 amount, uint256 total);
    event AirdropClaimed(uint256 indexed id, address indexed account, uint256 amount);
    event AirdropReclaimed(uint256 indexed id, address indexed funder, uint256 amount);
    event AirdropMaxClaimWindowSet(uint64 window);
    event AirdropStrandedSwept(address indexed to, uint256 amount);
}

/**
 * @title LibFrAirdrop
 * @notice State of the airdrop module: SEND set aside for a list of
 *         (account, amount) pairs that only the list's merkle root is kept
 *         of. Each account claims its amount once, with a proof, before the
 *         drop's deadline; after it the funder takes back what is left.
 * @dev    A leaf is keccak256(keccak256(abi.encode(diamond, account, amount))):
 *         hashed twice, so no 64-byte inner node can pass for a leaf, and
 *         bound to this diamond, so a list built for one deployment proves
 *         nothing on another. Proofs are sorted-pair keccak256, the scheme
 *         the drop modules already use. `held` is Σ(total − claimed) over the
 *         drops not yet reclaimed: the escrow's SEND balance is never below it.
 */
library LibFrAirdrop {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.frontier.airdrop")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0x0b98bcedea8895d2cac49bbd648c9ea16fd9684eb555a4ca07777a261535d200;

    bytes32 internal constant MODULE = "frontier.airdrop";

    /// @dev Claimers get at least a day.
    uint64 internal constant MIN_CLAIM_WINDOW = 1 days;
    uint64 internal constant DEFAULT_MAX_CLAIM_WINDOW = 180 days;
    /// @dev The owner can never let a drop sit unclaimable-back for more than three years.
    uint64 internal constant MAX_CLAIM_WINDOW_CAP = 3 * 365 days;
    /// @dev 0.01 ETH of SEND at 10,000,000 SEND per ETH: the smallest drop worth a tower.
    uint256 internal constant MIN_TOTAL = 100_000e18;

    struct Drop {
        address funder;
        uint64 createdAt;
        uint64 deadline;
        bool reclaimed;
        bytes32 root;
        uint256 total;
        uint256 claimed;
        uint256 claims;
        uint256 reclaimedAmount;
    }

    /// @custom:storage-location erc7201:send.frontier.airdrop
    struct Storage {
        bool initialized;
        uint64 maxClaimWindow;
        uint256 count; // drop ids issued, from 1
        mapping(uint256 => Drop) drops;
        mapping(uint256 => mapping(address => bool)) hasClaimed;
        mapping(address => uint256[]) byFunder; // append-only
        uint256 held; // Σ(total − claimed) over drops not reclaimed
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    function escrow() internal pure returns (address) {
        return LibLedger.escrow(MODULE);
    }

    function drop(uint256 id) internal view returns (Drop storage d) {
        if (id == 0 || id > s().count) revert AirdropNoSuchDrop(id);
        d = s().drops[id];
    }

    /// @notice The leaf for `account` getting `amount` from a drop in this diamond.
    function leaf(address account, uint256 amount) internal view returns (bytes32) {
        return keccak256(bytes.concat(keccak256(abi.encode(address(this), account, amount))));
    }

    /// @notice Folds `proof` into `node` with sorted-pair keccak256 and
    ///         compares the result with `root`.
    function verify(bytes32[] calldata proof, bytes32 root, bytes32 node) internal pure returns (bool) {
        for (uint256 i = 0; i < proof.length; ++i) {
            bytes32 p = proof[i];
            node = node < p ? keccak256(abi.encodePacked(node, p)) : keccak256(abi.encodePacked(p, node));
        }
        return node == root;
    }

    function dropView(uint256 id) internal view returns (AirdropView memory v) {
        Drop storage d = drop(id);
        v.id = id;
        v.funder = d.funder;
        v.root = d.root;
        v.createdAt = d.createdAt;
        v.deadline = d.deadline;
        v.total = d.total;
        v.claimed = d.claimed;
        v.claims = d.claims;
        v.left = d.reclaimed ? 0 : d.total - d.claimed;
        v.open = block.timestamp < d.deadline;
        v.reclaimed = d.reclaimed;
        v.reclaimedAmount = d.reclaimedAmount;
    }
}
