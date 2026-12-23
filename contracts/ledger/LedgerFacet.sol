// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {IERC6909, IERC6909Metadata} from "../interfaces/IERC6909.sol";
import {Guarded} from "../libraries/Guarded.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibLedger} from "./LibLedger.sol";

/// @notice Sending ETH back to the caller failed.
error LedgerEthTransferFailed();
/// @notice A call to the $SEND token failed or returned false.
error LedgerSendTransferFailed();
/// @notice The deposit credited nothing (the token took the whole amount as tax, or nothing arrived).
error LedgerNothingReceived();
/// @notice A ledger transfer named the diamond itself as the receiver: nobody signs for that account, so
///         the tokens would be stranded. Deposits and module moves never go through `transfer`.
error LedgerTransferToDiamond();

/// @dev The three ERC-20 functions the ledger uses on $SEND.
interface ISendToken {
    function balanceOf(address account) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
}

/// @dev The fee settings the real $SEND publishes (SEND_IT on Robinhood Chain,
///      0xa40a…e105): `totalFees[0|1|2]` for buys from, sells to and transfers
///      between non-AMM addresses, in bps of the amount, and the exemptions.
///      Previews read them when the token has them; any other token reads as
///      fee-free.
interface ISendTokenFees {
    function totalFees(uint256 txType) external view returns (uint16);
    function isExcludedFromFees(address account) external view returns (bool);
    function AMMs(address account) external view returns (bool);
}

/// @title LedgerFacet
/// @notice ERC-6909 interface of the Send diamond's ledger, plus the only ways
///         currency enters or leaves the diamond: ETH and $SEND deposits and
///         withdrawals.
contract LedgerFacet is IERC6909, IERC6909Metadata, Guarded {
    bytes32 private constant MODULE = LibLedger.MODULE;

    event LedgerEthDeposited(address indexed account, uint256 amount);
    event LedgerEthWithdrawn(address indexed account, uint256 amount);
    event LedgerSendDeposited(address indexed account, uint256 amount);
    event LedgerSendWithdrawn(address indexed account, uint256 amount);

    // ------------------------------------------------------------------
    // ERC-6909
    // ------------------------------------------------------------------

    function balanceOf(address owner, uint256 id) external view override returns (uint256 amount) {
        amount = LibLedger.s().balanceOf[owner][id];
    }

    function allowance(address owner, address spender, uint256 id) external view override returns (uint256 amount) {
        amount = LibLedger.s().allowance[owner][spender][id];
    }

    function isOperator(address owner, address spender) external view override returns (bool approved) {
        approved = LibLedger.s().isOperator[owner][spender];
    }

    /// @dev Refuses the diamond's own address as the receiver (`LedgerTransferToDiamond`): it is the scratch
    ///      account modules use inside a call, and nothing a user sends there comes back. A module's keyless
    ///      escrow address can't be told from any other account here, so it is not refused: what lands there
    ///      comes back only through that module's owner-only sweep, where it has one, to the treasury.
    function transfer(address receiver, uint256 id, uint256 amount) external override returns (bool) {
        if (receiver == address(this)) revert LedgerTransferToDiamond();
        LibLedger.move(msg.sender, receiver, id, amount);
        return true;
    }

    /// @dev Refuses the diamond's own address as the receiver, as `transfer` does.
    function transferFrom(address sender, address receiver, uint256 id, uint256 amount) external override returns (bool) {
        if (receiver == address(this)) revert LedgerTransferToDiamond();
        LibLedger.spendAllowance(sender, msg.sender, id, amount);
        LibLedger.move(sender, receiver, id, amount);
        return true;
    }

    function approve(address spender, uint256 id, uint256 amount) external override returns (bool) {
        LibLedger.s().allowance[msg.sender][spender][id] = amount;
        emit Approval(msg.sender, spender, id, amount);
        return true;
    }

    function setOperator(address spender, bool approved) external override returns (bool) {
        LibLedger.s().isOperator[msg.sender][spender] = approved;
        emit OperatorSet(msg.sender, spender, approved);
        return true;
    }

    // ------------------------------------------------------------------
    // metadata
    // ------------------------------------------------------------------

    function totalSupply(uint256 id) external view override returns (uint256) {
        return LibLedger.s().totalSupply[id];
    }

    /// @notice Name set by the module that created `id`, else a name for its kind.
    function name(uint256 id) external view override returns (string memory) {
        LibLedger.Meta storage m = LibLedger.s().meta[id];
        return m.set ? m.name : _kindName(LibLedger.kindOf(id));
    }

    function symbol(uint256 id) external view override returns (string memory) {
        LibLedger.Meta storage m = LibLedger.s().meta[id];
        return m.set ? m.symbol : "";
    }

    /// @notice 18 for fungible ids without metadata, 0 for unique ids.
    function decimals(uint256 id) external view override returns (uint8) {
        LibLedger.Meta storage m = LibLedger.s().meta[id];
        if (m.set) return m.decimals;
        return LibLedger.isUnique(id) ? 0 : 18;
    }

    /// @notice Holder of a unique id (position, hero, gear, drop), or address(0).
    function ledgerOwnerOf(uint256 id) external view returns (address) {
        return LibLedger.ownerOf(id);
    }

    /// @notice The kind byte of `id` (see LibLedger).
    /// @notice When unique id `id` last changed hands (0 if never since it was
    ///         minted). Modules use it to tell a long-held item from one bought
    ///         and sold back in the same breath.
    function ledgerMovedAt(uint256 id) external view returns (uint256) {
        return LibLedger.s().movedAt[id];
    }

    function ledgerKindOf(uint256 id) external pure returns (uint8) {
        return LibLedger.kindOf(id);
    }

    /// @notice The keyless escrow account a module keeps its custody in.
    function ledgerEscrowOf(bytes32 module) external pure returns (address) {
        return LibLedger.escrow(module);
    }

    /// @notice The $SEND ERC-20 behind ledger id SEND, and how much of it the ledger holds.
    function ledgerSendToken() external view returns (address token, uint256 held) {
        LibLedger.Storage storage st = LibLedger.s();
        return (st.sendToken, st.sendHeld);
    }

    // ------------------------------------------------------------------
    // currency in and out
    // ------------------------------------------------------------------

    /// @notice Credits the ETH sent as ledger ETH. A deposit of at least 0.0001 ETH earns Send Power
    ///         (`game.ledger.deposit`, once a day with the SEND deposit).
    function ledgerDepositEth() external payable whenNotPaused(MODULE) {
        LibLedger.wrapValue();
        emit LedgerEthDeposited(msg.sender, msg.value);
        if (msg.value >= LibSendPower.DUST_ETH) LibSendPower.earn(msg.sender, LibSendPower.LEDGER_DEPOSIT, 0);
    }

    /// @notice Burns `amount` of the caller's ledger ETH and sends the ETH.
    /// @dev    Burns first and holds the ledger lock, so a reentrant call finds
    ///         the balance already gone. Withdrawals stay open while paused.
    function ledgerWithdrawEth(uint256 amount) external nonReentrant(MODULE) {
        LibLedger.burn(msg.sender, LibLedger.ETH, amount);
        emit LedgerEthWithdrawn(msg.sender, amount);
        (bool ok,) = msg.sender.call{value: amount}("");
        if (!ok) revert LedgerEthTransferFailed();
    }

    /// @notice Pulls `amount` $SEND from the caller (approve the diamond first)
    ///         and credits what actually arrived as ledger SEND.
    /// @dev    $SEND may take a transfer tax, so the credit is the measured
    ///         balance change, never `amount`.
    function ledgerDepositSend(uint256 amount)
        external
        whenNotPaused(MODULE)
        nonReentrant(MODULE)
        returns (uint256 received)
    {
        LibLedger.Storage storage st = LibLedger.s();
        ISendToken token = ISendToken(st.sendToken);
        uint256 before = token.balanceOf(address(this));
        _call(address(token), abi.encodeCall(ISendToken.transferFrom, (msg.sender, address(this), amount)));
        received = token.balanceOf(address(this)) - before;
        if (received == 0) revert LedgerNothingReceived();
        st.sendHeld += received;
        LibLedger.mint(msg.sender, LibLedger.SEND, received);
        emit LedgerSendDeposited(msg.sender, received);
        if (received >= LibSendPower.DUST_SEND) LibSendPower.earn(msg.sender, LibSendPower.LEDGER_DEPOSIT, 0);
    }

    /// @notice Burns `amount` of the caller's ledger SEND and sends the $SEND.
    ///         Withdrawals stay open while paused.
    /// @dev    The real $SEND takes its transfer fee out of the amount, so the
    ///         caller receives less than `amount` unless the diamond is exempt;
    ///         `received` is what arrived (`ledgerWithdrawSendPreview` tells in
    ///         advance). A caller the token has blacklisted cannot receive it,
    ///         but can move its ledger SEND to another address and withdraw there.
    function ledgerWithdrawSend(uint256 amount) external nonReentrant(MODULE) returns (uint256 received) {
        LibLedger.Storage storage st = LibLedger.s();
        LibLedger.burn(msg.sender, LibLedger.SEND, amount);
        st.sendHeld -= amount;
        emit LedgerSendWithdrawn(msg.sender, amount);
        ISendToken token = ISendToken(st.sendToken);
        uint256 before = token.balanceOf(msg.sender);
        _call(address(token), abi.encodeCall(ISendToken.transfer, (msg.sender, amount)));
        received = token.balanceOf(msg.sender) - before;
    }

    /// @notice What depositing `amount` $SEND from `from` would credit: the
    ///         token's fee for that transfer and what is left of it.
    function ledgerDepositSendPreview(address from, uint256 amount)
        external
        view
        returns (uint256 fee, uint256 received)
    {
        fee = _sendFee(from, address(this), amount);
        received = amount - fee;
    }

    /// @notice What withdrawing `amount` ledger SEND to `to` would deliver: the
    ///         token's fee for that transfer and what is left of it.
    function ledgerWithdrawSendPreview(address to, uint256 amount)
        external
        view
        returns (uint256 fee, uint256 received)
    {
        fee = _sendFee(address(this), to, amount);
        received = amount - fee;
    }

    /// @dev The real $SEND's fee rule (SEND_IT `_update`): none if either side is
    ///      exempt; else a buy (from an AMM), a sell (to an AMM) or a plain
    ///      transfer, each at its own rate. A token without these getters, or
    ///      one that reverts on them, reads as fee-free.
    function _sendFee(address from, address to, uint256 amount) private view returns (uint256) {
        ISendTokenFees token = ISendTokenFees(LibLedger.s().sendToken);
        try token.isExcludedFromFees(from) returns (bool fromExempt) {
            if (fromExempt) return 0;
        } catch {
            return 0;
        }
        try token.isExcludedFromFees(to) returns (bool toExempt) {
            if (toExempt) return 0;
        } catch {
            return 0;
        }
        bool fromAmm = _isAmm(token, from);
        bool toAmm = _isAmm(token, to);
        uint256 txType;
        if (fromAmm && !toAmm) txType = 0;
        else if (toAmm && !fromAmm) txType = 1;
        else if (!fromAmm && !toAmm) txType = 2;
        else return 0;
        try token.totalFees(txType) returns (uint16 bps) {
            return (amount * bps) / 10_000;
        } catch {
            return 0;
        }
    }

    function _isAmm(ISendTokenFees token, address account) private view returns (bool) {
        try token.AMMs(account) returns (bool isAmm) {
            return isAmm;
        } catch {
            return false;
        }
    }

    /// @dev Calls the token and accepts both standard and no-return ERC-20s.
    function _call(address token, bytes memory data) private {
        (bool ok, bytes memory ret) = token.call(data);
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) revert LedgerSendTransferFailed();
    }

    function _kindName(uint8 kind) private pure returns (string memory) {
        if (kind == LibLedger.KIND_LP) return "LP share";
        if (kind == LibLedger.KIND_STAKE) return "Staking position";
        if (kind == LibLedger.KIND_HERO) return "Hero";
        if (kind == LibLedger.KIND_ITEM) return "Item";
        if (kind == LibLedger.KIND_GEAR) return "Gear";
        if (kind == LibLedger.KIND_DROP) return "Drop NFT";
        if (kind == LibLedger.KIND_TREASURE) return "Treasure";
        if (kind == LibLedger.KIND_SEASON) return "Season item";
        return "";
    }
}
