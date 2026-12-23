// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibRhAccounts, RhAccount, RH_PERMANENT} from "./libraries/LibRhAccounts.sol";
import {LibRhPoints} from "./libraries/LibRhPoints.sol";
import {LibDiamond} from "../libraries/LibDiamond.sol";
import {
    RhBadHandle,
    RhHandleUnavailable,
    RhHandleTaken,
    RhConsentExpired,
    RhBadConsent,
    RhWalletConsent,
    RhBadCode,
    RhCodeExists,
    RH_HANDLE_MIN,
    RH_HANDLE_MAX,
    RH_HANDLE_AVAILABLE,
    RH_HANDLE_INVALID,
    RH_HANDLE_RESERVED,
    RH_HANDLE_TAKEN,
    RH_PERM_HOLD,
    RH_FLOOR_BPS,
    RH_REASON_PROBATION,
    RH_PROBATION_NONE,
    RH_PROBATION_HOLDING,
    RH_PROBATION_CLEARED,
    RH_PROBATION_BROKEN,
    IRhAccountsModuleEvents
} from "./RhAccountsTypes.sol";

/**
 * @title LibRhAccountsRules
 * @notice The rhAccounts module's own rules, shared by its facets: the
 *         site's username rules, the buy-out's price and hold, and probation.
 */
library LibRhAccountsRules {
    // ------------------------------------------------------------------
    // handles (JustSendIt server.js:1872-1899, 17414-17419)
    // ------------------------------------------------------------------

    /// @notice A handle's display form (its capitals) and its key (lower
    ///         case), or ok = false if it breaks USERNAME_RE. "" is ok and
    ///         gives (0, 0): no handle yet.
    function tryHandle(string memory handle) internal pure returns (bool ok, bytes32 display, bytes32 key) {
        bytes memory b = bytes(handle);
        uint256 n = b.length;
        if (n == 0) return (true, 0, 0);
        if (n < RH_HANDLE_MIN || n > RH_HANDLE_MAX) return (false, 0, 0);
        for (uint256 i; i < n; ++i) {
            bytes1 c = b[i];
            bytes1 lower = c;
            if (c >= "A" && c <= "Z") {
                lower = bytes1(uint8(c) + 32);
            } else if (!((c >= "a" && c <= "z") || (c >= "0" && c <= "9") || c == "_" || c == "." || c == "-")) {
                return (false, 0, 0);
            }
            display |= bytes32(c) >> (i * 8);
            key |= bytes32(lower) >> (i * 8);
        }
        ok = true;
    }

    /// @notice `tryHandle` that refuses a malformed handle, one of the site's
    ///         own names (any capitals, separators or lookalikes: "unavailable")
    ///         and a tombstone name (`deleted-<id>`: "taken").
    function parseHandle(string memory handle) internal pure returns (bytes32 display, bytes32 key) {
        bool ok;
        (ok, display, key) = tryHandle(handle);
        if (!ok) revert RhBadHandle(handle);
        if (key == 0) return (0, 0);
        if (isReserved(key)) revert RhHandleUnavailable(handle);
        if (isTombstone(key)) revert RhHandleTaken(handle);
    }

    /// @notice The site's `nameKey` folding against RESERVED_NAMES: lower
    ///         case, `_ . -` dropped, then 0→o, 1→i, l→i, 5→s, 3→e, 7→t, 4→a.
    function isReserved(bytes32 key) internal pure returns (bool) {
        bytes32 folded = fold(key);
        return folded == bytes32("justsendit") || folded == bytes32("sendrh") || folded == bytes32("senditrh")
            || folded == bytes32("justsend") || folded == bytes32("justsenditrh");
    }

    /// @notice The owner's name, @send, in any capitals, separators or
    ///         lookalikes: only the diamond's owner may take it (rhJoin), and
    ///         only the owner's account may hold it (rhSetHandle). Every
    ///         other player is an ordinary account, so nobody can pass for it.
    function isOwnerName(bytes32 key) internal pure returns (bool) {
        return fold(key) == bytes32("send");
    }

    /// @notice Whether `account` (or the wallet `wallet` acting) may hold the
    ///         owner's name: the diamond's owner, or the account it belongs to.
    function mayHoldOwnerName(uint256 account, address wallet) internal view returns (bool) {
        address owner = LibDiamond.contractOwner();
        if (owner == address(0)) return false; // renounced: nobody
        return wallet == owner || (account != 0 && LibRhAccounts.accountOf(owner) == account);
    }

    /// @notice A key folded as `isReserved` reads it.
    function fold(bytes32 key) internal pure returns (bytes32 folded) {
        uint256 j;
        for (uint256 i; i < 32; ++i) {
            bytes1 c = key[i];
            if (c == 0) break;
            if (c == "_" || c == "." || c == "-") continue;
            if (c == "0") c = "o";
            else if (c == "1" || c == "l") c = "i";
            else if (c == "5") c = "s";
            else if (c == "3") c = "e";
            else if (c == "7") c = "t";
            else if (c == "4") c = "a";
            folded |= bytes32(c) >> (j * 8);
            ++j;
        }
    }

    /// @notice DELETED_NAME_RE, /^deleted-\d+(-[0-9a-f]+)?$/i, on a lower-case key.
    function isTombstone(bytes32 key) internal pure returns (bool) {
        if (bytes8(key) != bytes8("deleted-")) return false;
        uint256 i = 8;
        uint256 digits;
        while (i < 32 && key[i] >= "0" && key[i] <= "9") {
            ++i;
            ++digits;
        }
        if (digits == 0) return false;
        if (i == 32 || key[i] == 0) return true;
        if (key[i] != "-") return false;
        ++i;
        uint256 hexes;
        while (i < 32 && ((key[i] >= "0" && key[i] <= "9") || (key[i] >= "a" && key[i] <= "f"))) {
            ++i;
            ++hexes;
        }
        return hexes != 0 && (i == 32 || key[i] == 0);
    }

    /// @notice The site's /api/username-check answer for `handle`, asked by
    ///         `asAccount` (a name the asker already holds is available to it).
    function handleStatus(string memory handle, uint256 asAccount) internal view returns (uint8) {
        (bool ok,, bytes32 key) = tryHandle(handle);
        if (!ok || key == 0) return RH_HANDLE_INVALID;
        if (isReserved(key)) return RH_HANDLE_RESERVED;
        if (isOwnerName(key) && !mayHoldOwnerName(asAccount, address(0))) return RH_HANDLE_RESERVED;
        if (isTombstone(key)) return RH_HANDLE_TAKEN;
        uint256 holder = LibRhAccounts.s().accountOfHandle[key];
        return holder == 0 || holder == asAccount ? RH_HANDLE_AVAILABLE : RH_HANDLE_TAKEN;
    }

    /// @notice A handle (left-aligned, zero-padded) as a string.
    function toString(bytes32 b) internal pure returns (string memory out) {
        uint256 n;
        while (n < 32 && b[n] != 0) ++n;
        bytes memory s = new bytes(n);
        for (uint256 i; i < n; ++i) s[i] = b[i];
        out = string(s);
    }

    // ------------------------------------------------------------------
    // invite codes
    // ------------------------------------------------------------------

    /// @notice Registers a code's key address for `owner` (0 and `admin` for the owner's codes).
    function addCode(address code, uint256 owner, bool admin) internal {
        if (code == address(0)) revert RhBadCode(code);
        LibRhAccounts.Code storage c = LibRhAccounts.s().codes[code];
        if (c.exists) revert RhCodeExists(code);
        c.exists = true;
        c.owner = uint64(owner);
        c.admin = admin;
        c.createdAt = uint64(block.timestamp);
        emit IRhAccountsModuleEvents.RhInviteCodeAdded(code, owner, admin);
    }

    // ------------------------------------------------------------------
    // wallet consents (EIP-712)
    // ------------------------------------------------------------------

    /// @notice Checks a wallet's EIP-712 consent to join `account` (0: a new
    ///         account the operator opens) and spends its nonce, so a consent
    ///         works once.
    function useConsent(uint256 account, RhWalletConsent calldata consent) internal {
        if (block.timestamp > consent.deadline) revert RhConsentExpired(consent.deadline);
        LibRhAccounts.Storage storage st = LibRhAccounts.s();
        uint256 nonce = st.nonces[consent.wallet];
        bytes32 digest = LibRhAccounts.linkDigest(account, consent.wallet, nonce, consent.deadline);
        if (!LibRhAccounts.isValidSignature(consent.wallet, digest, consent.signature)) revert RhBadConsent(consent.wallet);
        st.nonces[consent.wallet] = nonce + 1;
        emit IRhAccountsModuleEvents.RhConsentUsed(consent.wallet, nonce);
    }

    // ------------------------------------------------------------------
    // points (the site's PTS and refs, S:2306, S:4597-4658)
    // ------------------------------------------------------------------

    /// @notice Pays through LibRhPoints once the points module has
    ///         configured the kind (rhAccounts is cut before rhPoints, and
    ///         works without it).
    function pay(uint256 id, bytes32 kind, uint256 base, bytes32 ref_) internal {
        if (LibRhPoints.s().kinds[kind].known) LibRhPoints.award(id, kind, base, ref_);
    }

    /// @notice The site's `connect:<wallet>`: once per wallet, ever.
    function connectRef(address wallet) internal pure returns (bytes32) {
        return LibRhPoints.ref("connect", uint160(wallet), 0);
    }

    /// @notice The site's `customize:<account>:<day>`: once per account per UTC day.
    function customizeRef(uint256 id) internal view returns (bytes32) {
        return LibRhPoints.ref("customize", id, LibRhPoints.day(block.timestamp));
    }

    /// @notice Lets the points module settle the account's decay (a
    ///         self-call of `rhSettleDecay`, skipped while rhPoints is not
    ///         cut in). Called just before and just after every change to
    ///         `readOnlyUntil`, so decay's extra 1% a day for a read-only
    ///         account covers exactly the days the sanction did.
    function settleDecay(uint256 id) internal {
        bytes4 selector = LibRhPoints.SYNC_SELECTOR;
        if (LibDiamond.diamondStorage().selectorToFacetAndPosition[selector].facetAddress == address(0)) return;
        (bool ok, bytes memory ret) = address(this).call(abi.encodeWithSelector(selector, id));
        if (!ok) {
            assembly ("memory-safe") {
                revert(add(ret, 0x20), mload(ret))
            }
        }
    }

    // ------------------------------------------------------------------
    // the buy-out (S:14485-14497)
    // ------------------------------------------------------------------

    /// @notice SEND to lift the sanction now: the permanent price for level
    ///         3, else the day price × max(1, round(days)); × the multiplier.
    function buyOutCost(uint256 id) internal view returns (uint256) {
        LibRhAccounts.Storage storage st = LibRhAccounts.s();
        LibRhAccounts.Standing storage x = st.standing[id];
        uint256 mult = x.mult > 1 ? x.mult : 1;
        if (x.level >= 3) return st.buyOutPermanent * mult;
        uint256 dur = x.dur == 0 ? 1 days : x.dur;
        uint256 days_ = (dur + 12 hours) / 1 days;
        if (days_ == 0) days_ = 1;
        return st.buyOutPerDay * days_ * mult;
    }

    /// @notice How long the SEND is then held: 40 days for a permanent
    ///         sanction, else the sanction's length.
    function holdFor(uint256 id) internal view returns (uint256) {
        LibRhAccounts.Standing storage x = LibRhAccounts.s().standing[id];
        if (x.level >= 3) return RH_PERM_HOLD;
        return x.dur == 0 ? 1 days : x.dur;
    }

    // ------------------------------------------------------------------
    // probation (checkProbation, S:14918-14938)
    // ------------------------------------------------------------------

    /// @notice The account's SEND, or ok = false if a balance can't be read.
    function trySendOf(uint256 id) internal view returns (bool ok, uint256 total) {
        address[] storage list = LibRhAccounts.s().wallets[id];
        uint256 n = list.length;
        for (uint256 i; i < n; ++i) {
            (bool read, uint256 amount) = LibRhAccounts.sendHeldBy(list[i]);
            if (!read) return (false, total);
            total += amount;
        }
        ok = true;
    }

    /// @notice Settles probation: below 98% of the floor → the sanction comes
    ///         back (permanent stays permanent; a timed one returns doubled, at
    ///         least a day); held to term → cleared. The holding is read at
    ///         term too: the chain has no sweep watching in between, so a sale
    ///         nobody checked in time is only forgiven if the SEND is back by
    ///         the time anyone settles.
    /// @param strict revert if a balance can't be read (else treat the
    ///        account as still holding: an unread balance is never a sale)
    function settleProbation(uint256 id, bool strict) internal returns (uint8) {
        LibRhAccounts.Storage storage st = LibRhAccounts.s();
        LibRhAccounts.Standing storage x = st.standing[id];
        if (x.holdUntil == 0) return RH_PROBATION_NONE;
        uint256 held;
        if (strict) {
            held = LibRhAccounts.sendOf(id);
        } else {
            bool ok;
            (ok, held) = trySendOf(id);
            if (!ok) return RH_PROBATION_HOLDING;
        }
        uint256 floor = x.floor;
        if (held * 10_000 >= floor * RH_FLOOR_BPS) {
            if (block.timestamp < x.holdUntil) return RH_PROBATION_HOLDING;
            x.holdUntil = 0;
            x.floor = 0;
            emit IRhAccountsModuleEvents.RhProbationCleared(id);
            return RH_PROBATION_CLEARED;
        }

        RhAccount storage a = st.accounts[id];
        settleDecay(id);
        uint64 until;
        if (x.level >= 3) {
            until = RH_PERMANENT;
            x.dur = 0;
        } else {
            // max(DAY, (redeem_dur || DAY) × 2): never under a day
            uint256 dur = (x.dur == 0 ? 1 days : uint256(x.dur)) * 2;
            uint256 end = block.timestamp + dur;
            if (end > RH_PERMANENT) end = RH_PERMANENT;
            until = uint64(end);
            x.dur = uint64(end - block.timestamp);
        }
        a.readOnlyUntil = until;
        x.reason = RH_REASON_PROBATION;
        x.holdUntil = 0;
        x.floor = 0;
        emit IRhAccountsModuleEvents.RhProbationBroken(id, until, held, floor);
        settleDecay(id);
        return RH_PROBATION_BROKEN;
    }
}
