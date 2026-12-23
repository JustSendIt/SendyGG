// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibRhAccounts} from "../sendrh/libraries/LibRhAccounts.sol";
import {LibSeasons} from "../seasons/libraries/LibSeasons.sol";
import "./libraries/LibSendlingPocket.sol";

/**
 * @title SendlingPocketFacet
 * @notice The Sendling's pocket for players (contracts/sendlings/SENDLINGPOCKET.md): put an ERC-20 in a Sendling's
 *         pocket, take it out, and read what each pocket holds. The tokens sit in the SendlingPocket contract; the
 *         books here are per Sendling id, so a pocket goes with its Sendling when it changes hands.
 *
 *         Both moves are the holding Send ID's wallet's own calls (`walletActor`), never relayed: a relayed call's
 *         sender is the diamond, and an ERC-20 moves from a wallet only on that wallet's own approval of the pocket.
 *         Only the Send ID whose linked wallet or vault holds the Sendling may (a Sendling listed, rented out or in
 *         any other escrow has no one who may). A deposit pulls from the calling wallet and credits what arrived (a
 *         fee-on-transfer token credits its net); a withdrawal goes to the wallet holding the Sendling (to the
 *         calling wallet, the same Send ID's, when its vault holds it).
 *
 *         The pause (key `sendlings.sendlingPocket`) stops deposits; withdrawals stay open (and for a read-only Send
 *         ID too), so a pause never traps what a Sendling carries. The owner's one lever sweeps what sits in the
 *         pocket outside every Sendling's books (sent to the pocket directly) to the treasury.
 */
contract SendlingPocketFacet is Guarded, ISendlingPocketEvents {
    bytes32 private constant MODULE = LibSendlingPocket.MODULE;

    /// @notice Pulls `amount` of ERC-20 `token` from the calling wallet into Sendling `id`'s pocket; the wallet must
    ///         have approved the pocket contract (`sendlingPocketConfig().pocket`), not the diamond. Credits what
    ///         arrived. The holding Send ID's own wallet only; earns Send Power once a day.
    /// @return got what arrived and was credited
    function sendlingPocketDeposit(uint256 id, address token, uint256 amount) external nonReentrant(MODULE) whenNotPaused(MODULE) returns (uint256 got) {
        uint256 account = LibRhAccounts.walletActor();
        LibRhAccounts.requireActive(account);
        LibSendlingPocket.requireHolder(id, account);
        LibSendlingPocket.checkToken(token);
        if (amount == 0) revert SendlingPocketEmpty();
        got = LibSendlingPocket.pocket().pull(token, msg.sender, amount);
        LibSendlingPocket.credit(id, token, got);
        emit SendlingPocketDeposited(id, token, msg.sender, got);
        LibSendPower.earn(msg.sender, LibSendPower.SENDLING_POCKET_DEPOSIT, LibSendPower.ref1(id));
    }

    /// @notice Sends `amount` of `token` from Sendling `id`'s pocket to the wallet holding the Sendling (to the
    ///         calling wallet when the Send ID's vault holds it). The books follow what actually left. The holding
    ///         Send ID's own wallet only; open while paused or read-only.
    /// @return sent what left the pocket
    function sendlingPocketWithdraw(uint256 id, address token, uint256 amount) external nonReentrant(MODULE) returns (uint256 sent) {
        uint256 account = LibRhAccounts.walletActor();
        address holder = LibSendlingPocket.requireHolder(id, account);
        address to = holder == LibSeasons.vaultOf(account) ? msg.sender : holder;
        LibSendlingPocket.debit(id, token, amount);
        sent = LibSendlingPocket.pocket().push(token, to, amount);
        // a token that keeps a fee in the pocket, or takes more: the books follow what actually left
        if (sent < amount) LibSendlingPocket.credit(id, token, amount - sent);
        else if (sent > amount) LibSendlingPocket.debit(id, token, sent - amount);
        emit SendlingPocketWithdrawn(id, token, to, sent);
    }

    /// @notice The holder gives up what Sendling `id`'s pocket holds of `token`: it leaves the Sendling's books (the
    ///         tokens stay in the pocket contract, stranded, for the owner's sweep). For a token that won't come out
    ///         (paused, blacklisting the pocket, a residue it keeps), which would otherwise block the Send-off for
    ///         good. The holding Send ID's own wallet only, never relayed; open while paused or read-only.
    function sendlingPocketForfeit(uint256 id, address token) external nonReentrant(MODULE) returns (uint256 amount) {
        uint256 account = LibRhAccounts.walletActor();
        LibSendlingPocket.requireHolder(id, account);
        amount = LibSendlingPocket.s().held[id][token];
        if (amount == 0) revert SendlingPocketEmpty();
        LibSendlingPocket.debit(id, token, amount);
        emit SendlingPocketForfeited(id, token, account, amount);
    }

    /// @notice Owner: sends up to `maxAmount` (0: all of it) of what sits in the pocket of `token` outside every
    ///         Sendling's books (sent to the pocket contract directly, never deposited, forfeited, or a rebasing
    ///         token's growth) to the treasury. The pocket must still hold every Sendling's booked amount afterwards,
    ///         so a token that takes a fee on top of the transfer is swept by asking for less than the stranded
    ///         amount (stranded minus the fee); a sweep that would dip into the books is refused. A rebasing token's
    ///         growth reads as stranded and is swept; its shrinkage leaves the last withdrawer short (the depositor's
    ///         own risk: SENDLINGPOCKET.md).
    function sendlingPocketSweepStranded(address token, uint256 maxAmount) external onlyOwner nonReentrant(MODULE) returns (uint256 amount) {
        LibSendlingPocket.checkToken(token);
        uint256 have = LibSendlingPocket.pocket().held(token);
        uint256 booked = LibSendlingPocket.s().booked[token];
        if (have <= booked) revert SendlingPocketNothingStranded(token);
        amount = have - booked;
        if (maxAmount != 0 && maxAmount < amount) amount = maxAmount;
        address to = LibGuard.treasury();
        uint256 sent = LibSendlingPocket.pocket().push(token, to, amount);
        if (LibSendlingPocket.pocket().held(token) < booked) revert SendlingPocketSweepTookShare(token, amount, sent);
        emit SendlingPocketStrandedSwept(token, to, sent);
    }

    // ------------------------------------------------------------------
    // views
    // ------------------------------------------------------------------

    /// @notice Everything in Sendling `id`'s pocket now (at most 16 tokens).
    function sendlingPocketOf(uint256 id) external view returns (SendlingPocketBalance[] memory list) {
        return LibSendlingPocket.pocketOf(id);
    }

    /// @notice How much of `token` Sendling `id`'s pocket holds.
    function sendlingPocketBalance(uint256 id, address token) external view returns (uint256) {
        return LibSendlingPocket.s().held[id][token];
    }

    /// @notice How many different tokens Sendling `id`'s pocket holds (0: empty; a Send-off needs it empty).
    function sendlingPocketTokenCount(uint256 id) external view returns (uint256) {
        return LibSendlingPocket.s().tokens[id].length;
    }

    /// @notice Every Sendling's amount of `token` together, and what the pocket contract holds of it.
    function sendlingPocketBooks(address token) external view returns (uint256 booked, uint256 held) {
        booked = LibSendlingPocket.s().booked[token];
        address p = LibSendlingPocket.s().pocket;
        if (p != address(0) && token != address(0) && token.code.length != 0) held = LibSendlingPocket.pocket().held(token);
    }

    function sendlingPocketConfig() external view returns (SendlingPocketConfigView memory v) {
        v.pocket = LibSendlingPocket.s().pocket;
        v.maxTokens = LibSendlingPocket.MAX_TOKENS;
        v.paused = LibGuard.s().paused[MODULE];
    }

    /// @notice May Send ID `account` move Sendling `id`'s pocket now (it holds the Sendling, adopted)?
    function sendlingPocketMayUse(uint256 id, uint256 account) external view returns (bool) {
        if (!LibSendlingPocket.adopted(id) || account == 0) return false;
        address holder = LibLedger.ownerOf(id);
        return LibRhAccounts.accountOf(holder) == account || holder == LibSeasons.vaultOf(account);
    }
}
