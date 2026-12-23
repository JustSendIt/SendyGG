// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibSendlingIds} from "../../sendlings/libraries/LibSendlingIds.sol";
import {LibLedger} from "../../ledger/LibLedger.sol";
import {LibKdHero} from "../../kingdoms/libraries/LibKdHero.sol";
import {LibKdMonster} from "../../kingdoms/libraries/LibKdMonster.sol";
import {LibSendNftCollection} from "../../farms/libraries/LibSendNftCollection.sol";

/// @notice ACTIVE until the loan is paid off (REPAID) or the vault takes the
///         NFT (IN_HALL: seized after the deadline, or surrendered); a hall
///         NFT ends SOLD once someone buys it.
enum LendVaultStatus {
    NONE,
    ACTIVE,
    REPAID,
    IN_HALL,
    SOLD
}

/// @notice The owner's lending terms for one collection, and its pushed floor.
struct LendVaultTerms {
    bool enabled; // new loans may be drawn against this collection
    uint256 ltvBps; // share of the floor lent at most
    uint256 aprBps; // simple yearly interest of new loans
    uint256 duration; // seconds from drawing a loan to its deadline
    uint256 floorWei; // the owner's valuation of one NFT of the collection
    uint256 floorUpdatedAt; // when it was pushed (0 = never)
}

/// @notice One loan, from drawing it to its last state.
struct LendVaultLoan {
    uint256 id;
    address borrower;
    uint256 tokenId;
    uint256 collection;
    uint256 borrowed; // principal drawn
    uint256 principal; // principal still owed (falls as repayments land)
    uint256 accruedInterest; // interest owed as of `lastAccrualAt`
    uint256 aprBps;
    uint256 originationFee; // taken out of the draw for the treasury
    uint256 interestFeeBps; // the treasury's share of interest, fixed when the loan was drawn
    uint256 interestPaid;
    uint64 startedAt;
    uint64 lastAccrualAt;
    uint64 deadline;
    LendVaultStatus status;
    uint256 hallDebt; // principal + interest the vault wrote off when it took the NFT
    uint256 hallPrice; // what the hall asks for the NFT
    uint256 hallProceeds; // what the NFT sold for
    address hallBuyer;
    uint256 closedAt;
}

/// @notice The vault's books and settings in one read.
struct LendVaultSummary {
    uint256 idle; // ETH in the vault, ready to lend or redeem
    uint256 principalOutstanding; // lent out and expected back
    uint256 seizedPrincipal; // written off: NFTs in the hall, not yet sold
    uint256 totalAssets; // idle + principalOutstanding: what shares redeem at
    uint256 entryAssets; // totalAssets + unpaidInterest + hallRecoverable: what deposits pay
    uint256 unpaidInterest; // the depositors' part of interest accrued and not yet paid
    uint256 hallRecoverable; // what the hall NFTs bring at their asking prices, up to their debts
    uint256 totalShares;
    uint256 shareId; // the ledger id of a vault share
    uint256 depositCap;
    uint256 maxDeposit; // what a deposit may add right now
    uint256 utilisationBps; // principalOutstanding / totalAssets
    uint256 activeLoans;
    uint256 hallCount; // NFTs waiting in the hall
    uint256 loanCount;
    bool frozen; // a loan is past its deadline, not repaid or seized: deposits and withdrawals wait
    bool paused;
    uint256 originationFeeBps;
    uint256 interestFeeBps;
    uint256 totalBorrowed;
    uint256 totalInterestEarned; // interest the vault kept (after the treasury's fee)
    uint256 totalWrittenOff;
    uint256 totalRecovered;
    address escrow;
    address treasury;
}

/// @notice The vault's fixed bounds.
struct LendVaultLimits {
    uint256 maxLtvBps;
    uint256 maxAprBps;
    uint256 maxOriginationFeeBps;
    uint256 maxInterestFeeBps;
    uint256 minLoanDuration;
    uint256 maxLoanDuration;
    uint256 minPrincipal;
    uint256 maxFloorWei;
    uint256 maxDepositCap;
    uint256 floorMaxAge;
    uint256 seizeGrace;
    uint256 maxActiveLoans;
    uint256 virtualShares;
    uint256 shareDecimals;
}

/// @notice One collection's terms with the live numbers worked out.
struct LendVaultTermsView {
    uint256 collection;
    bool enabled;
    uint256 ltvBps;
    uint256 aprBps;
    uint256 duration;
    uint256 floorWei;
    uint256 floorUpdatedAt;
    bool hasFloor;
    bool fresh;
    uint256 staleAt; // when the floor stops being believed
    uint256 maxPrincipal; // what a loan may draw right now (0 when closed)
    uint256 activeLoans;
}

/// @notice One depositor's position.
struct LendVaultAccount {
    uint256 shares;
    uint256 assets; // what the shares are worth now
    uint256 maxRedeem; // shares redeemable now (liquidity and the freeze)
    uint256 maxWithdraw; // ETH withdrawable now
}

/// @notice What clearing a loan costs now, and its clock.
struct LendVaultDue {
    uint256 principal;
    uint256 interest; // accrued, including the slice since the last checkpoint
    uint256 total;
    uint256 deadline;
    uint256 seizableAt; // first second the vault may take the NFT
    bool overdue; // past the deadline: deposits and withdrawals wait until it is repaid or seized
    bool seizable;
}

error LendVaultAlreadyInitialized();
error LendVaultBadCollection(uint256 collection);
/// @notice Staking positions are never collateral: their rewards and votes go
///         with whoever holds the id.
error LendVaultStakeRefused(uint256 id);
/// @notice A Sendling isn't collateral here: collection-wide terms can't pin its Fuel, pocket or outfit.
error LendVaultSendlingRefused(uint256 id);
/// @notice A hero is pledged bare: no gear worn and no monster stake.
error LendVaultHeroNotBare(uint256 heroId);
error LendVaultCollectionClosed(uint256 collection);
error LendVaultFloorUnset(uint256 collection);
error LendVaultFloorStale(uint256 collection, uint256 updatedAt);
error LendVaultPrincipalTooSmall(uint256 principal);
error LendVaultPrincipalAboveMax(uint256 principal, uint256 max);
error LendVaultInsufficientLiquidity(uint256 wanted, uint256 idle);
error LendVaultNotTokenOwner(uint256 id, address caller);
error LendVaultTooManyActiveLoans();
error LendVaultNoSuchLoan(uint256 loanId);
error LendVaultLoanNotActive(uint256 loanId);
error LendVaultNotBorrower(uint256 loanId, address caller);
error LendVaultNotSeizable(uint256 loanId, uint256 seizableAt);
error LendVaultNotInHall(uint256 loanId);
error LendVaultPriceAboveMax(uint256 price, uint256 maxPrice);
error LendVaultNothingToRepay();
/// @notice A loan is past its deadline and not yet repaid or seized: until
///         then both share prices still count it at par.
error LendVaultFrozen();
error LendVaultDepositAboveMax(uint256 assets, uint256 max);
error LendVaultZeroShares();
error LendVaultZeroAmount();
error LendVaultRedeemAboveMax(uint256 shares, uint256 max);
error LendVaultWithdrawAboveMax(uint256 assets, uint256 max);
error LendVaultSlippage(uint256 got, uint256 limit);
error LendVaultLtvTooHigh(uint256 bps);
error LendVaultAprTooHigh(uint256 bps);
error LendVaultBadDuration(uint256 duration);
error LendVaultFloorTooHigh(uint256 floorWei);
error LendVaultFeeTooHigh(uint256 bps);
error LendVaultCapTooHigh(uint256 cap);
error LendVaultBadHallPrice(uint256 price);
error LendVaultZeroAddress();
error LendVaultNothingToSweep(uint256 id);

/// @notice Events of the lendVault module.
interface ILendVaultEvents {
    event LendVaultDeposited(address indexed account, uint256 assets, uint256 shares);
    event LendVaultWithdrawn(address indexed account, uint256 assets, uint256 shares);
    event LendVaultBorrowed(
        uint256 indexed loanId,
        address indexed borrower,
        uint256 indexed tokenId,
        uint256 principal,
        uint256 originationFee,
        uint64 deadline
    );
    event LendVaultRepaid(
        uint256 indexed loanId, address indexed payer, uint256 interestPaid, uint256 principalPaid, uint256 interestFee
    );
    event LendVaultLoanClosed(uint256 indexed loanId, address indexed borrower, uint256 tokenId);
    /// @dev `surrendered` when the borrower handed the NFT over instead of repaying.
    event LendVaultSeized(
        uint256 indexed loanId, address indexed by, uint256 writtenDown, uint256 debt, bool surrendered
    );
    event LendVaultHallSold(
        uint256 indexed loanId, address indexed buyer, uint256 price, uint256 recovered, uint256 surplus
    );
    event LendVaultTermsSet(
        uint256 indexed collection, bool enabled, uint256 ltvBps, uint256 aprBps, uint256 duration
    );
    event LendVaultFloorPushed(uint256 indexed collection, uint256 floorWei, uint256 at);
    event LendVaultFeesSet(uint256 originationFeeBps, uint256 interestFeeBps);
    event LendVaultDepositCapSet(uint256 cap);
    event LendVaultHallPriceSet(uint256 indexed loanId, uint256 price);
    event LendVaultStrandedSwept(uint256 indexed id, address indexed to, uint256 amount);
}

/**
 * @title LibFrLendVault
 * @notice State and arithmetic of the pooled NFT lending vault. Depositors
 *         pool ledger ETH and hold vault shares (a fungible ledger item of
 *         kind LP); the vault lends that ETH against ledger NFTs at the
 *         owner's terms for each collection, and a borrower who misses the
 *         deadline loses the NFT to the vault's hall, where it is sold to
 *         make the depositors whole.
 * @dev    The books, all in the module's escrow:
 *           - `idle`: ETH ready to lend or redeem (the escrow's ETH);
 *           - `principalOutstanding`: lent, expected back;
 *           - every pledged or hall NFT, indexed by `loanOfToken`.
 *         Shares have two prices, both with virtual shares against
 *         inflation:
 *           - exit (redeem, withdraw): (idle + principalOutstanding) / shares,
 *             realized cash only: unpaid interest counts for nothing and the
 *             principal behind a hall NFT is written off when the vault takes
 *             it, written back only by what the NFT sells for;
 *           - entry (deposit): the exit value plus everything still to land:
 *             the depositors' part of interest accrued and unpaid, and what
 *             the hall NFTs bring at their asking prices (up to their debts).
 *         A deposit therefore pays for value that is about to be realized
 *         and can never capture it (a hall sale, a repayment), and a
 *         redemption can never take value that has not been realized.
 */
library LibFrLendVault {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.frontier.lendVault")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0x387c308bfaa38bf8e41c44a4d1952db14af26da63559508e2d7b78a822e46500;

    bytes32 internal constant MODULE = "frontier.lendVault";

    /// @notice Vault shares are ledger id makeId(KIND_LP, SHARE_SUB): pool
    ///         shares, fungible and transferable like any LP. The sub-id is a
    ///         hashed tag, far above the AMM's pool counter (1, 2, 3, ...).
    uint256 internal constant SHARE_SUB = uint256(keccak256("send.frontier.lendVault.shares")) >> 8;
    uint256 internal constant SHARE_ID = (uint256(LibLedger.KIND_LP) << 248) | SHARE_SUB;
    /// @notice 10^6 virtual shares and 1 virtual wei: a donation-free share
    ///         price that a first depositor cannot inflate. Shares carry 24
    ///         decimals (18 + 6), so one share starts at about 1 ETH.
    uint256 internal constant VIRTUAL_SHARES = 1e6;
    uint8 internal constant SHARE_DECIMALS = 24;

    uint256 internal constant BPS = 10_000;
    uint256 internal constant SECONDS_PER_YEAR = 365 days;
    /// @dev Half of a pushed floor is the most the vault lends against an NFT.
    uint256 internal constant MAX_LTV_BPS = 5_000;
    uint256 internal constant MAX_APR_BPS = 20_000; // 200%
    uint256 internal constant MAX_ORIGINATION_FEE_BPS = 100; // 1% of the draw
    uint256 internal constant MAX_INTEREST_FEE_BPS = 2_000; // 20% of interest paid
    uint256 internal constant MIN_LOAN_DURATION = 1 days;
    uint256 internal constant MAX_LOAN_DURATION = 365 days;
    /// @dev Dust loans round their interest to nothing.
    uint256 internal constant MIN_PRINCIPAL = 0.01 ether;
    uint256 internal constant MAX_FLOOR_WEI = 10_000 ether;
    uint256 internal constant MAX_DEPOSIT_CAP = 100_000 ether;
    /// @dev A pushed floor is believed this long; after it, borrowing is closed.
    uint256 internal constant FLOOR_MAX_AGE = 6 hours;
    /// @dev Breathing room between a missed deadline and the vault taking the NFT.
    uint256 internal constant SEIZE_GRACE = 1 hours;
    /// @dev Bounds the overdue-loan scan that gates deposits and withdrawals.
    uint256 internal constant MAX_ACTIVE_LOANS = 256;

    // game-scale defaults
    uint256 internal constant DEFAULT_LTV_BPS = 3_000;
    uint256 internal constant DEFAULT_APR_BPS = 1_500;
    uint256 internal constant DEFAULT_DURATION = 30 days;
    uint256 internal constant DEFAULT_DEPOSIT_CAP = 100 ether;

    /// @custom:storage-location erc7201:send.frontier.lendVault
    struct Storage {
        bool initialized;
        uint256 idle;
        uint256 principalOutstanding;
        uint256 seizedPrincipal;
        uint256 depositCap;
        uint256 originationFeeBps;
        uint256 interestFeeBps;
        uint256 loanCount;
        mapping(uint256 => LendVaultLoan) loans;
        mapping(uint256 => LendVaultTerms) terms;
        uint256[] collections; // every collection that ever had terms, for the UI
        mapping(uint256 => bool) listed;
        mapping(uint256 => uint256) activeLoansOf; // collection => active loans
        uint256[] active; // ACTIVE loan ids (bounded by MAX_ACTIVE_LOANS)
        mapping(uint256 => uint256) activeIndex; // loan id => index + 1 in `active`
        uint256[] hall; // IN_HALL loan ids
        mapping(uint256 => uint256) hallIndex; // loan id => index + 1 in `hall`
        mapping(address => uint256[]) loansOf;
        mapping(uint256 => uint256) loanOfToken; // NFT id => the ACTIVE or IN_HALL loan holding it
        uint256 totalBorrowed;
        uint256 totalInterestEarned;
        uint256 totalWrittenOff;
        uint256 totalRecovered;
        // the entry price's pending value
        uint256 hallRecoverable; // Σ min(hallPrice, hallDebt) over hall loans
        uint256 rateSum; // Σ principal × aprBps × (BPS − interestFeeBps) over running loans
        uint256 rateTimeSum; // Σ of the same × lastAccrualAt
        uint256 accruedNetSum; // Σ accruedInterest × (BPS − interestFeeBps) over running loans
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

    function loan(uint256 loanId) internal view returns (LendVaultLoan storage l) {
        Storage storage st = s();
        if (loanId == 0 || loanId > st.loanCount) revert LendVaultNoSuchLoan(loanId);
        l = st.loans[loanId];
    }

    function activeLoan(uint256 loanId) internal view returns (LendVaultLoan storage l) {
        l = loan(loanId);
        if (l.status != LendVaultStatus.ACTIVE) revert LendVaultLoanNotActive(loanId);
    }

    // ---------------------------------------------------------------
    // shares: the exit price and the entry price
    // ---------------------------------------------------------------

    /// @notice What the shares redeem at: idle ETH plus principal lent out.
    function totalAssets() internal view returns (uint256) {
        Storage storage st = s();
        return st.idle + st.principalOutstanding;
    }

    /// @notice What deposits pay for: the exit value plus the depositors' part
    ///         of unpaid interest and what the hall would recover.
    function entryAssets() internal view returns (uint256) {
        Storage storage st = s();
        return st.idle + st.principalOutstanding + st.hallRecoverable + unpaidInterest();
    }

    /// @notice The depositors' part (after each loan's interest fee) of the
    ///         interest running loans have accrued and not yet paid, rounded
    ///         up, from three running sums: Σ net accrued plus
    ///         (Σ rate × now − Σ rate × lastAccrualAt) / (365 days × 10,000²).
    function unpaidInterest() internal view returns (uint256) {
        Storage storage st = s();
        uint256 num = st.accruedNetSum * SECONDS_PER_YEAR * BPS + st.rateSum * block.timestamp - st.rateTimeSum;
        uint256 den = SECONDS_PER_YEAR * BPS * BPS;
        return (num + den - 1) / den;
    }

    function totalShares() internal view returns (uint256) {
        return LibLedger.totalSupply(SHARE_ID);
    }

    /// @notice Shares a deposit of `assets` mints: at the entry price, rounded down.
    function sharesIn(uint256 assets) internal view returns (uint256) {
        return (assets * (totalShares() + VIRTUAL_SHARES)) / (entryAssets() + 1);
    }

    /// @notice Shares worth `assets` at the exit price, rounded down.
    function sharesOut(uint256 assets) internal view returns (uint256) {
        return (assets * (totalShares() + VIRTUAL_SHARES)) / (totalAssets() + 1);
    }

    /// @notice Shares a withdrawal of `assets` burns: at the exit price, rounded up.
    function sharesOutUp(uint256 assets) internal view returns (uint256) {
        uint256 num = assets * (totalShares() + VIRTUAL_SHARES);
        uint256 den = totalAssets() + 1;
        return (num + den - 1) / den;
    }

    /// @notice ETH `shares` redeem for: at the exit price, rounded down.
    function assetsOut(uint256 shares) internal view returns (uint256) {
        return (shares * (totalAssets() + 1)) / (totalShares() + VIRTUAL_SHARES);
    }

    // ---------------------------------------------------------------
    // liquidity ceilings
    // ---------------------------------------------------------------

    /// @notice True while some running loan is past its deadline. From that
    ///         second it may go unpaid, yet both prices still count it at par,
    ///         so deposits and withdrawals wait until it is repaid or seized
    ///         (`lendVaultSeize` opens to anyone an hour later) and the loss,
    ///         if any, is shared by everyone at once.
    function hasOverdueLoan() internal view returns (bool) {
        Storage storage st = s();
        uint256 n = st.active.length;
        for (uint256 i; i < n; ++i) {
            if (block.timestamp > uint256(st.loans[st.active[i]].deadline)) return true;
        }
        return false;
    }

    function maxDeposit(bool paused) internal view returns (uint256) {
        if (paused || hasOverdueLoan()) return 0;
        uint256 assets = totalAssets();
        uint256 cap = s().depositCap;
        return assets >= cap ? 0 : cap - assets;
    }

    /// @notice Shares `account` may redeem now: bounded by the ETH sitting
    ///         idle in the vault (lent-out principal cannot leave).
    function maxRedeem(address account) internal view returns (uint256) {
        if (hasOverdueLoan()) return 0;
        uint256 byShares = LibLedger.balanceOf(account, SHARE_ID);
        uint256 idleAsShares = sharesOut(s().idle);
        return byShares < idleAsShares ? byShares : idleAsShares;
    }

    function maxWithdraw(address account) internal view returns (uint256) {
        if (hasOverdueLoan()) return 0;
        uint256 byShares = assetsOut(LibLedger.balanceOf(account, SHARE_ID));
        uint256 idle = s().idle;
        return byShares < idle ? byShares : idle;
    }

    /// @notice The most a loan against `collection` may draw now, or 0 when
    ///         borrowing is closed (disabled, no or stale floor, no liquidity).
    function maxPrincipal(uint256 collection) internal view returns (uint256) {
        LendVaultTerms storage t = s().terms[collection];
        if (!t.enabled || t.floorWei == 0 || t.floorUpdatedAt == 0) return 0;
        if (block.timestamp > t.floorUpdatedAt + FLOOR_MAX_AGE) return 0;
        uint256 byFloor = (t.floorWei * t.ltvBps) / BPS;
        uint256 idle = s().idle;
        return byFloor < idle ? byFloor : idle;
    }

    // ---------------------------------------------------------------
    // interest
    // ---------------------------------------------------------------

    /// @notice Simple interest since the last checkpoint, rounded down:
    ///         principal × aprBps × elapsed / (365 days × 10,000).
    function pendingInterest(LendVaultLoan storage l) internal view returns (uint256) {
        if (l.principal == 0) return 0;
        uint256 elapsed = block.timestamp - uint256(l.lastAccrualAt);
        if (elapsed == 0) return 0;
        return (l.principal * l.aprBps * elapsed) / (SECONDS_PER_YEAR * BPS);
    }

    /// @notice Checkpoints a loan's interest. Callers take the loan out of
    ///         the running sums first (`untrack`) and put it back after
    ///         (`track`) while it still runs.
    function accrue(LendVaultLoan storage l) internal {
        uint256 pending = pendingInterest(l);
        if (pending != 0) l.accruedInterest += pending;
        l.lastAccrualAt = uint64(block.timestamp);
    }

    /// @notice Adds a running loan to the sums behind `unpaidInterest`.
    function track(LendVaultLoan storage l) internal {
        Storage storage st = s();
        (uint256 rate, uint256 accruedNet) = _weights(l);
        st.rateSum += rate;
        st.rateTimeSum += rate * l.lastAccrualAt;
        st.accruedNetSum += accruedNet;
    }

    /// @notice Takes a running loan out of those sums, exactly as it went in
    ///         (its fields only change between an untrack and a track).
    function untrack(LendVaultLoan storage l) internal {
        Storage storage st = s();
        (uint256 rate, uint256 accruedNet) = _weights(l);
        st.rateSum -= rate;
        st.rateTimeSum -= rate * l.lastAccrualAt;
        st.accruedNetSum -= accruedNet;
    }

    function _weights(LendVaultLoan storage l) private view returns (uint256 rate, uint256 accruedNet) {
        uint256 keep = BPS - l.interestFeeBps;
        rate = l.principal * l.aprBps * keep;
        accruedNet = l.accruedInterest * keep;
    }

    function due(LendVaultLoan storage l) internal view returns (LendVaultDue memory d) {
        d.principal = l.principal;
        d.deadline = l.deadline;
        d.seizableAt = uint256(l.deadline) + SEIZE_GRACE + 1;
        if (l.status != LendVaultStatus.ACTIVE) return d;
        d.interest = l.accruedInterest + pendingInterest(l);
        d.total = d.principal + d.interest;
        d.overdue = block.timestamp > d.deadline;
        d.seizable = block.timestamp >= d.seizableAt;
    }

    // ---------------------------------------------------------------
    // collateral
    // ---------------------------------------------------------------

    /// @notice The collection of `id`, or a revert when `id` cannot back a
    ///         loan: not an NFT, a staking position, a busy hero (training,
    ///         questing, in the arena, listed) or a hero wearing gear or
    ///         holding a monster stake, which would come off to whoever held it.
    function collateralOf(uint256 id) internal view returns (uint256 collection) {
        if (LibLedger.kindOf(id) == LibLedger.KIND_STAKE) revert LendVaultStakeRefused(id);
        // collection-wide terms can't pin a Sendling's Fuel, pocket or outfit
        if (LibSendlingIds.isSendling(id)) revert LendVaultSendlingRefused(id);
        collection = LibSendNftCollection.collectionOf(id);
        if (collection == 0) revert LendVaultBadCollection(id);
        LibSendNftCollection.enforceIdleIfHero(id);
        if (LibLedger.kindOf(id) != LibLedger.KIND_HERO) return collection;
        uint256 heroId = LibLedger.subOf(id);
        if (!LibKdHero.exists(heroId)) return collection;
        uint256[7] storage gear = LibKdHero.s().heroes[heroId].gear;
        for (uint256 i; i < 7; ++i) {
            if (gear[i] != 0) revert LendVaultHeroNotBare(heroId);
        }
        if (LibKdMonster.s().stake[heroId] != 0) revert LendVaultHeroNotBare(heroId);
    }

    /// @notice A collection key the owner may set terms for: heroes, gear or a
    ///         drop (never staking positions, never the Sendlings).
    function checkCollectionKey(uint256 collection) internal pure {
        if (!LibSendNftCollection.isCollection(collection)) revert LendVaultBadCollection(collection);
        if (LibLedger.kindOf(collection) == LibLedger.KIND_STAKE) revert LendVaultStakeRefused(collection);
        if (LibSendlingIds.isSendling(collection)) revert LendVaultSendlingRefused(collection);
    }

    // ---------------------------------------------------------------
    // index sets
    // ---------------------------------------------------------------

    function addActive(uint256 loanId) internal {
        Storage storage st = s();
        st.active.push(loanId);
        st.activeIndex[loanId] = st.active.length;
    }

    function removeActive(uint256 loanId) internal {
        _remove(s().active, s().activeIndex, loanId);
    }

    function addHall(uint256 loanId) internal {
        Storage storage st = s();
        st.hall.push(loanId);
        st.hallIndex[loanId] = st.hall.length;
    }

    function removeHall(uint256 loanId) internal {
        _remove(s().hall, s().hallIndex, loanId);
    }

    function _remove(uint256[] storage list, mapping(uint256 => uint256) storage index, uint256 id) private {
        uint256 at = index[id] - 1;
        uint256 last = list[list.length - 1];
        list[at] = last;
        index[last] = at + 1;
        list.pop();
        delete index[id];
    }

    // ---------------------------------------------------------------
    // the vault takes an NFT
    // ---------------------------------------------------------------

    /// @notice Moves an ACTIVE loan into the hall: its principal leaves the
    ///         exit price at once, its NFT stays in the escrow, and the hall
    ///         asks the whole debt for it until the owner reprices. The entry
    ///         price keeps counting what the sale will bring
    ///         (`hallRecoverable`), so nobody can buy shares cheaply between
    ///         the write-off and the sale.
    function seize(uint256 loanId, LendVaultLoan storage l, bool surrendered) internal {
        Storage storage st = s();
        untrack(l);
        accrue(l);
        uint256 writtenDown = l.principal;
        uint256 debt = writtenDown + l.accruedInterest;
        l.status = LendVaultStatus.IN_HALL;
        l.hallDebt = debt;
        l.hallPrice = debt < MIN_PRINCIPAL ? MIN_PRINCIPAL : debt;
        st.hallRecoverable += debt; // min(hallPrice, debt): the price is never below the debt here
        st.principalOutstanding -= writtenDown;
        st.seizedPrincipal += writtenDown;
        st.totalWrittenOff += writtenDown;
        st.activeLoansOf[l.collection] -= 1;
        removeActive(loanId);
        addHall(loanId);
        emit ILendVaultEvents.LendVaultSeized(loanId, msg.sender, writtenDown, debt, surrendered);
    }
}
