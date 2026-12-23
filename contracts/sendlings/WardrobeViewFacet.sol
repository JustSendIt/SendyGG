// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibGuard} from "../libraries/LibGuard.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibSendlingIds} from "./libraries/LibSendlingIds.sol";
import {IWardrobeView} from "./interfaces/ISendlings.sol";
import "./libraries/LibWardrobe.sol";

/// @notice One item type as the game shows it.
struct WardrobeTypeView {
    uint256 id;
    string name;
    uint16 slots; // a bit per slot it fills (0 body, 1 face, 2 eyes, 3 head, 4 left hand, 5 right hand, 6 back, 7 trail, 8 pet, 9 backdrop, 10-15 spare)
    bool eitherHand; // a one-hand item that may go in either hand (`slots` names the right hand)
    uint8 tier; // 0 common .. 5 cosmic
    uint256 shine; // what a worn copy adds to the Shine Score
    int256[4] mods; // [energy, grit, moxie, brains]
    uint256 maxSupply;
    uint256 minted;
    uint256 left; // maxSupply − minted
    bool forSale;
    uint256 price; // SEND wei a copy (its own price, else its tier's)
    bytes32 art; // the pinned hash of its art (0 = not drawn yet)
    uint256 ledgerId; // the ERC-6909 id its copies carry
    uint256[] sets; // the outfit sets it is a piece of
}

/// @notice A wardrobe type a Send ID has to put on (wardrobeHoldingsOf): copies owned (wallets and vault) and
///         borrowed on live loans that no Sendling wears yet.
struct WardrobeHoldingView {
    uint256 typeId;
    uint256 owned; // in its linked wallets and its vault together
    uint256 borrowed; // on live loans to it, not worn
    uint256 inVault; // of `owned`, the copies in its vault (a relayed move can wear them; a withdrawal takes them out)
}

/// @notice One outfit set.
struct WardrobeSetView {
    uint256 id;
    string name;
    uint256[] pieces; // type ids (a type twice = a pair, one in each hand)
    uint256 shine;
    int256[4] mods;
}

/// @notice What one Sendling wears, as the 3D world reads it. Slots 0 body, 1 face, 2 eyes, 3 head, 4 left hand,
///         5 right hand, 6 back, 7 trail, 8 pet, 9 backdrop, 10-15 spare; a piece is a wardrobe copy's or a Season
///         Hall item's ledger id, in every slot it fills.
struct WardrobeLoadoutView {
    uint256 sendlingId;
    address holder; // who holds the Sendling now (0: no such Sendling)
    uint256[16] worn; // what counts now (wardrobeWornOf): a borrowed copy reads 0 once its loan has expired
    uint256[16] booked; // what each slot holds in the worn books, counted or not
    uint256[16] loans; // the loan a slot's copy is borrowed from (0 = the Sendling's own)
}

/// @notice One saved look (pieces as ledger ids).
struct WardrobeLookView {
    uint256 id;
    string name;
    uint256[16] items;
}

/// @notice One loan.
struct WardrobeLoanView {
    uint256 id;
    uint256 lender;
    uint256 borrower;
    uint256 typeId;
    uint256 amount;
    uint256 worn; // of its copies, how many the borrower's Sendlings wear now
    uint256 expiry;
    bool revocable;
    uint256 rent;
    uint8 state; // 1 offered, 2 live (or expired, until it ends), 3 ended
    bool live; // counting for the borrower right now
    uint256 startedAt;
    address lenderWallet;
}

/// @notice What the two escrows hold of one ledger id, and what their books say they should.
struct WardrobeEscrowBooks {
    address wornEscrow;
    uint256 wornBooked; // the Sendlings' own copies, booked to them
    uint256 wornBalance;
    address loanEscrow;
    uint256 lent; // copies of loans not ended
    uint256 loanBalance;
}

/// @notice The module's numbers.
struct WardrobeConfigView {
    uint256 types;
    uint256 sets;
    uint256 loans;
    uint256[6] tierPrice; // SEND wei a copy
    uint256[6] tierShine;
    uint256[6] tierSupplyCap; // the highest cap a type of the tier may have
    uint256[6] tierModBudget; // the most Σ|modifiers| a type of the tier may carry
    uint256 lookFee; // SEND wei for each look past a Sendling's free ones
    uint256 freeLooks;
    uint256 maxLooks;
    uint256 minLoan; // seconds
    uint256 maxLoan;
    uint256 maxLoanAmount;
    uint256 maxLoansIn;
    uint256 maxLoansOut;
    uint256 minPrice;
    uint256 maxPrice;
    uint256 maxLookFee;
    address escrow; // where worn pieces wait, booked to their Sendlings
    address loanEscrow; // where lent copies wait
    address treasury; // where every SEND paid to the module goes
    bool paused;
}

/**
 * @title WardrobeViewFacet
 * @notice Reads of the wardrobe: the catalogue (types and sets, paged), what Sendlings wear (one or many, for the
 *         3D world) and the bonus it adds, the sets they wear and have completed, their looks, what Send IDs hold
 *         to put on, loans, the escrows' books and the module's numbers.
 */
contract WardrobeViewFacet is IWardrobeView {
    function wardrobeConfig() external view returns (WardrobeConfigView memory v) {
        LibWardrobe.Storage storage st = LibWardrobe.s();
        v.types = st.typeCount;
        v.sets = st.setCount;
        v.loans = st.loanCount;
        for (uint256 t; t < LibWardrobe.TIERS; ++t) {
            v.tierPrice[t] = st.tierPrice[t];
            v.tierShine[t] = LibWardrobe.tierShine(t);
            v.tierSupplyCap[t] = LibWardrobe.tierSupplyCap(t);
            v.tierModBudget[t] = LibWardrobe.tierModBudget(t);
        }
        v.lookFee = st.lookFee;
        v.freeLooks = LibWardrobe.FREE_LOOKS;
        v.maxLooks = LibWardrobe.MAX_LOOKS;
        v.minLoan = LibWardrobe.MIN_LOAN;
        v.maxLoan = LibWardrobe.MAX_LOAN;
        v.maxLoanAmount = LibWardrobe.MAX_LOAN_AMOUNT;
        v.maxLoansIn = LibWardrobe.MAX_LOANS_IN;
        v.maxLoansOut = LibWardrobe.MAX_LOANS_OUT;
        v.minPrice = LibWardrobe.MIN_PRICE;
        v.maxPrice = LibWardrobe.MAX_PRICE;
        v.maxLookFee = LibWardrobe.MAX_LOOK_FEE;
        v.escrow = LibWardrobe.escrow();
        v.loanEscrow = LibWardrobe.loanEscrow();
        v.treasury = LibGuard.treasury();
        v.paused = LibGuard.s().paused[LibWardrobe.MODULE];
    }

    // ------------------------------------------------------------------
    // the catalogue
    // ------------------------------------------------------------------

    function wardrobeType(uint256 typeId) public view returns (WardrobeTypeView memory v) {
        WardrobeType storage t = LibWardrobe.typeOf(typeId);
        v.id = typeId;
        v.name = t.name;
        v.slots = t.slots;
        v.eitherHand = t.eitherHand;
        v.tier = t.tier;
        v.shine = LibWardrobe.tierShine(t.tier);
        v.mods = LibWardrobe.modsOf(t);
        v.maxSupply = t.maxSupply;
        v.minted = t.minted;
        v.left = uint256(t.maxSupply) - t.minted;
        v.forSale = t.forSale;
        v.price = LibWardrobe.priceOf(t);
        v.art = t.art;
        v.ledgerId = LibWardrobe.ledgerId(typeId);
        uint16[] storage list = LibWardrobe.s().setsOfType[typeId];
        v.sets = new uint256[](list.length);
        for (uint256 i; i < list.length; ++i) v.sets[i] = list[i];
    }

    /// @notice Types `from` (1-based) onward, at most `count` (100) of them.
    function wardrobeTypes(uint256 from, uint256 count) external view returns (WardrobeTypeView[] memory list) {
        (uint256 a, uint256 n) = _page(from, count, LibWardrobe.s().typeCount);
        list = new WardrobeTypeView[](n);
        for (uint256 i; i < n; ++i) list[i] = wardrobeType(a + i);
    }

    function wardrobeSet(uint256 setId) public view returns (WardrobeSetView memory v) {
        WardrobeSet storage set = LibWardrobe.setOf(setId);
        v.id = setId;
        v.name = set.name;
        v.pieces = new uint256[](set.pieces.length);
        for (uint256 i; i < v.pieces.length; ++i) v.pieces[i] = set.pieces[i];
        v.shine = set.shine;
        v.mods = LibWardrobe.setModsOf(set);
    }

    /// @notice Sets `from` (1-based) onward, at most `count` (100) of them.
    function wardrobeSets(uint256 from, uint256 count) external view returns (WardrobeSetView[] memory list) {
        (uint256 a, uint256 n) = _page(from, count, LibWardrobe.s().setCount);
        list = new WardrobeSetView[](n);
        for (uint256 i; i < n; ++i) list[i] = wardrobeSet(a + i);
    }

    /// @notice The ERC-6909 id copies of `typeId` carry (LibSendlingIds.wardrobeId).
    function wardrobeLedgerId(uint256 typeId) external pure returns (uint256) {
        return LibWardrobe.ledgerId(typeId);
    }

    /// @notice What the wardrobe counts a Season Hall item (its ledger id, kind 9) as: whether Season Hall knows
    ///         it, the slot it goes in, and the Shine it adds worn (its rarity tier, or its crown's kind).
    function wardrobeSeasonPiece(uint256 ledgerId) external view returns (bool ok, uint256 slot, uint256 shine) {
        return LibWardrobe.seasonInfo(ledgerId);
    }

    // ------------------------------------------------------------------
    // what Sendlings wear
    // ------------------------------------------------------------------

    /// @inheritdoc IWardrobeView
    function wardrobeWornOf(uint256 sendlingId) external view returns (uint256[16] memory ids) {
        (ids,) = LibWardrobe.wornOf(sendlingId);
    }

    function wardrobeLoadoutOf(uint256 sendlingId) public view returns (WardrobeLoadoutView memory v) {
        v.sendlingId = sendlingId;
        if (LibSendlingIds.isSendling(sendlingId)) v.holder = LibLedger.ownerOf(sendlingId);
        (v.worn,) = LibWardrobe.wornOf(sendlingId);
        LibWardrobe.Storage storage st = LibWardrobe.s();
        for (uint256 slot; slot < LibWardrobe.SLOTS; ++slot) {
            v.booked[slot] = LibWardrobe.unpack(st.worn[sendlingId][slot]);
            v.loans[slot] = st.wornLoan[sendlingId][slot];
        }
    }

    /// @notice `wardrobeLoadoutOf` for up to 50 Sendlings at once (the 3D world's players in view).
    function wardrobeLoadoutsOf(uint256[] calldata sendlingIds) external view returns (WardrobeLoadoutView[] memory list) {
        if (sendlingIds.length > LibWardrobe.MAX_ACCOUNTS) revert WardrobeBadPage(sendlingIds.length, LibWardrobe.MAX_ACCOUNTS);
        list = new WardrobeLoadoutView[](sendlingIds.length);
        for (uint256 i; i < sendlingIds.length; ++i) list[i] = wardrobeLoadoutOf(sendlingIds[i]);
    }

    /// @inheritdoc IWardrobeView
    function wardrobeBonusOf(uint256 sendlingId) external view returns (int256[4] memory mods, uint256 shine) {
        (mods, shine,) = LibWardrobe.bonusOf(sendlingId);
    }

    /// @inheritdoc IWardrobeView
    function wardrobeKeptOf(uint256 sendlingId) external view returns (uint256[16] memory ids) {
        return LibWardrobe.keptOf(sendlingId);
    }

    /// @inheritdoc IWardrobeView
    function wardrobeKeptBonusOf(uint256 sendlingId) external view returns (int256[4] memory mods, uint256 shine) {
        return LibWardrobe.keptBonusOf(sendlingId);
    }

    /// @inheritdoc IWardrobeView
    function wardrobeStateOf(uint256 sendlingId) external view returns (uint64 changedAt, uint256 borrowedSlots) {
        return (LibWardrobe.s().changedAt[sendlingId], LibWardrobe.borrowedSlots(sendlingId));
    }

    /// @notice The outfit sets Sendling `sendlingId` wears complete right now (each counts in wardrobeBonusOf).
    function wardrobeSetsWornOf(uint256 sendlingId) external view returns (uint256[] memory ids) {
        (,, ids) = LibWardrobe.bonusOf(sendlingId);
    }

    /// @notice Every set the Sendling has completed with its own copies (its first completion paid once).
    function wardrobeSetsDoneOf(uint256 sendlingId) external view returns (uint256[] memory ids) {
        uint256 n = LibWardrobe.s().setCount;
        uint256 k;
        ids = new uint256[](n);
        for (uint256 id = 1; id <= n; ++id) if (LibWardrobe.setDone(sendlingId, id)) ids[k++] = id;
        assembly ("memory-safe") {
            mstore(ids, k)
        }
    }

    /// @notice A Sendling's saved looks, and how many it has room for.
    function wardrobeLooksOf(uint256 sendlingId) external view returns (WardrobeLookView[] memory list, uint256 room) {
        LibWardrobe.Storage storage st = LibWardrobe.s();
        room = LibWardrobe.FREE_LOOKS + st.lookRoom[sendlingId];
        list = new WardrobeLookView[](st.lookCount[sendlingId]);
        uint256 k;
        for (uint256 id = 1; id <= room && k < list.length; ++id) {
            WardrobeLookView memory v = wardrobeLook(sendlingId, id);
            if (bytes(v.name).length != 0) list[k++] = v;
        }
    }

    /// @notice One look (an empty name: no look under that id).
    function wardrobeLook(uint256 sendlingId, uint256 lookId) public view returns (WardrobeLookView memory v) {
        WardrobeLook storage look = LibWardrobe.s().looks[sendlingId][lookId];
        v.id = lookId;
        v.name = look.name;
        for (uint256 slot; slot < LibWardrobe.SLOTS; ++slot) v.items[slot] = LibWardrobe.unpack(look.items[slot]);
    }

    // ------------------------------------------------------------------
    // Send IDs, loans and the escrows
    // ------------------------------------------------------------------

    /// @notice A Send ID's vault (Season Hall's: `wardrobeWithdraw` moves its copies to the Send ID's wallets).
    function wardrobeVaultOf(uint256 account) external pure returns (address) {
        return LibWardrobe.vaultOf(account);
    }

    /// @notice Copies of `typeId` `account` has to put on: `owned` in its linked wallets and vault, `borrowed` on
    ///         live loans to it that no Sendling wears yet.
    function wardrobeHeldOf(uint256 account, uint256 typeId) external view returns (uint256 owned, uint256 borrowed) {
        return LibWardrobe.heldOf(account, typeId);
    }

    /// @notice Every wardrobe type `account` has copies of to put on, from type `from` on, looking at most at
    ///         `count` types (up to 500): one read for a whole wardrobe instead of one per type. `next` is the type
    ///         to ask from next (0: the catalogue is done).
    function wardrobeHoldingsOf(uint256 account, uint256 from, uint256 count) external view returns (WardrobeHoldingView[] memory list, uint256 next) {
        if (count > 500) revert WardrobeBadPage(count, 500);
        uint256 last = LibWardrobe.s().typeCount;
        if (from == 0) from = 1;
        uint256 end = from + count > last + 1 ? last + 1 : from + count;
        uint256[] memory borrowed = _borrowedIn(account, from, end);
        list = new WardrobeHoldingView[](borrowed.length);
        uint256 k;
        for (uint256 t = from; t < end; ++t) {
            (uint256 owned, uint256 inVault) = _ownedOf(account, t);
            uint256 b = borrowed[t - from];
            if (owned + b != 0) list[k++] = WardrobeHoldingView(t, owned, b, inVault);
        }
        assembly ("memory-safe") {
            mstore(list, k)
        }
        next = end <= last ? end : 0;
    }

    /// @dev Borrowed copies not worn, per type in [from, end): one pass over the account's loans.
    function _borrowedIn(uint256 account, uint256 from, uint256 end) private view returns (uint256[] memory borrowed) {
        LibWardrobe.Storage storage st = LibWardrobe.s();
        borrowed = new uint256[](end > from ? end - from : 0);
        uint256[] storage ins = st.loansIn[account];
        for (uint256 i; i < ins.length; ++i) {
            WardrobeLoan storage l = st.loans[ins[i]];
            uint256 t = l.typeId;
            if (t >= from && t < end && block.timestamp < l.expiry) borrowed[t - from] += l.amount - l.worn;
        }
    }

    /// @dev Copies of `typeId` in the account's linked wallets and its vault (as LibWardrobe.heldOf counts them), and
    ///      how many of those are in the vault.
    function _ownedOf(uint256 account, uint256 typeId) private view returns (uint256 owned, uint256 inVault) {
        uint256 lid = LibWardrobe.ledgerId(typeId);
        mapping(address => mapping(uint256 => uint256)) storage bal = LibLedger.s().balanceOf;
        address[] storage ws = LibRhAccounts.walletsOf(account);
        for (uint256 i; i < ws.length; ++i) owned += bal[ws[i]][lid];
        inVault = bal[LibWardrobe.vaultOf(account)][lid];
        owned += inVault;
    }

    function wardrobeLoan(uint256 loanId) public view returns (WardrobeLoanView memory v) {
        WardrobeLoan storage l = LibWardrobe.loanOf(loanId);
        v.id = loanId;
        v.lender = l.lender;
        v.borrower = l.borrower;
        v.typeId = l.typeId;
        v.amount = l.amount;
        v.worn = l.worn;
        v.expiry = l.expiry;
        v.revocable = l.revocable;
        v.rent = l.rent;
        v.state = l.state;
        v.live = LibWardrobe.isLive(l);
        v.startedAt = l.startedAt;
        v.lenderWallet = l.lenderWallet;
    }

    /// @notice Where loan `loanId`'s worn copies are: on which Sendling, in which slot.
    function wardrobeLoanWornAt(uint256 loanId) external view returns (WardrobeWornAt[] memory) {
        LibWardrobe.loanOf(loanId);
        return LibWardrobe.s().loanWornAt[loanId];
    }

    /// @notice The loans a Send ID has borrowed (live, or expired and not yet ended) and has out (offered or live).
    function wardrobeLoansOf(uint256 account) external view returns (WardrobeLoanView[] memory borrowed, WardrobeLoanView[] memory lent) {
        LibWardrobe.Storage storage st = LibWardrobe.s();
        uint256[] storage ins = st.loansIn[account];
        uint256[] storage outs = st.loansOut[account];
        borrowed = new WardrobeLoanView[](ins.length);
        for (uint256 i; i < ins.length; ++i) borrowed[i] = wardrobeLoan(ins[i]);
        lent = new WardrobeLoanView[](outs.length);
        for (uint256 i; i < outs.length; ++i) lent[i] = wardrobeLoan(outs[i]);
    }

    /// @notice Copies of `typeId` the loan escrow holds for loans not yet ended.
    function wardrobeLentOf(uint256 typeId) external view returns (uint256) {
        return LibWardrobe.s().lent[typeId];
    }

    /// @notice What the worn escrow and the loan escrow hold of `ledgerId`, beside their books.
    function wardrobeEscrowBooks(uint256 ledgerId) external view returns (WardrobeEscrowBooks memory v) {
        LibWardrobe.Storage storage st = LibWardrobe.s();
        v.wornEscrow = LibWardrobe.escrow();
        v.wornBooked = st.wornCount[ledgerId];
        v.wornBalance = LibLedger.balanceOf(v.wornEscrow, ledgerId);
        v.loanEscrow = LibWardrobe.loanEscrow();
        if (LibSendlingIds.isWardrobe(ledgerId)) v.lent = st.lent[LibSendlingIds.wardrobeTypeOf(ledgerId)];
        v.loanBalance = LibLedger.balanceOf(v.loanEscrow, ledgerId);
    }

    function _page(uint256 from, uint256 count, uint256 total) private pure returns (uint256 a, uint256 n) {
        if (count > LibWardrobe.MAX_PAGE) revert WardrobeBadPage(count, LibWardrobe.MAX_PAGE);
        a = from == 0 ? 1 : from;
        if (a > total) return (a, 0);
        n = total - a + 1;
        if (n > count) n = count;
    }
}
