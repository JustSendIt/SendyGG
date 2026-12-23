// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibRandom} from "../libraries/LibRandom.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibKdHero} from "./libraries/LibKdHero.sol";
import {LibKdPot} from "./libraries/LibKdPot.sol";
import {LibKdArena, IKdArenaEvents} from "./libraries/LibKdArena.sol";

/// @notice No arena of this kind (0 basic, 1 hill) has this id.
error ArenaNoSuchArena(uint256 kind, uint256 arenaId);
/// @notice Another hero hosts the arena; fight it instead.
error ArenaOccupied(uint256 kind, uint256 arenaId, uint256 hostId);
/// @notice Nobody hosts the arena; enter it instead.
error ArenaEmpty(uint256 kind, uint256 arenaId);
/// @notice The hero may fight in this arena again at `readyAt`.
error ArenaCoolingDown(uint256 heroId, uint256 readyAt);
/// @notice The caller holds less SEND than the arena's cost.
error ArenaNotEnoughSend(address account, uint256 balance, uint256 cost);
/// @notice Only the hosting hero, while in the arena, can leave it.
error ArenaNotHost(uint256 kind, uint256 arenaId, uint256 heroId);
/// @notice The daily reward may be claimed again at `readyAt`.
error ArenaDailyTooSoon(address account, uint256 heroId, uint256 readyAt);
/// @notice The Kingdom reward pot is empty (or the daily reward is 0), so a
///         claim now would pay nothing and waste the day.
error ArenaPotEmpty();
/// @notice The fight fee is at most 1,000 bps (10%).
error ArenaFeeTooHigh(uint256 feeBps);
/// @notice The arena has a challenge waiting to be settled: settle it first
///         (no second challenge, and the host cannot leave meanwhile).
error ArenaChallengePending(uint256 kind, uint256 arenaId, uint256 challengerId);
/// @notice The arena has no challenge to settle.
error ArenaNoChallenge(uint256 kind, uint256 arenaId);
/// @notice A challenge settles from the block after it, `settleFrom`.
error ArenaSettleTooEarly(uint256 kind, uint256 arenaId, uint256 settleFrom);

/**
 * @title ArenaFacet
 * @notice Hero-versus-hero arenas with SEND wagers. In a basic arena a host
 *         stakes the arena's cost and waits; a challenger who wins takes the
 *         stake, one who loses pays the cost to the host, and the arena
 *         reopens. On a hill the host stays until beaten or until it leaves,
 *         banking a score for every second it holds the hill. Plus the
 *         game's daily faucet: 100,000 SEND per account per UTC day, paid from
 *         the Kingdom reward pot.
 *
 *         A fight takes two transactions. `arenaFightBasic`/`arenaFightHill`
 *         is the challenge: it escrows the challenger's wager, makes the
 *         challenger busy (status 4) and fixes both heroes' strength,
 *         defense and health. From the next block anyone may settle it
 *         (`arenaSettleBasic`/`arenaSettleHill`): the rolls come from the
 *         challenge block's hash, which did not exist when the challenge was
 *         sent, so nobody can see the outcome inside the challenge and
 *         revert a losing one. A challenge that nobody settles within 256
 *         blocks (when `blockhash` returns 0) has EXPIRED: the host wins
 *         without a fight and the challenger forfeits its wager. Without that
 *         rule a challenger who saw a losing hash could wait for the expiry
 *         and get a free re-roll.
 * @dev    Ported from Omni-Kingdoms ArenaFacet.sol (GOLD wagers there). Stakes
 *         and wagers sit in this module's escrow
 *         (`LibLedger.escrow("kingdoms.arena")`), tracked in `escrowedSend`.
 *         Omni rolled with `block.prevrandao` (the constant 1 on Robinhood
 *         Chain) inside the fight. On Robinhood Chain (Arbitrum Orbit)
 *         `block.number` is ArbOS's estimate of the L1 block number and
 *         `blockhash` is ArbOS's pseudo-random hash for it, 0 outside the
 *         last 256 numbers (about 50 minutes); the sequencer orders
 *         transactions and could bias it, nobody else can. An optional fee
 *         (default 0) sends a cut of each fight's prize to the reward pot.
 *         Entering, challenging and the daily claim are blocked while the
 *         module is paused; leaving and settling never are.
 */
contract ArenaFacet is Guarded {
    bytes32 internal constant MODULE = "kingdoms.arena";

    struct ArenaRecord {
        uint256 wins;
        uint256 losses;
        uint256 hillScore; // seconds held on hills, banked when the hero loses or leaves a hill
    }

    struct ArenaView {
        LibKdArena.Arena arena;
        address hostOwner; // holder of the host hero (gets the stake and winnings)
        uint256 wait; // this hero's cooldown in the arena, after agility
        uint256 readyAt;
        uint256 hostSince; // hill arenas: when the host took the hill
        uint256 fee; // SEND the pot takes from this arena's prize
    }

    struct ArenaConfig {
        uint256 dailyReward; // SEND per daily claim (capped to the pot)
        uint256 dailyPeriod;
        uint256 feeBps;
        uint256 maxFeeBps;
        uint256 agilityBonus;
        uint256 rollBase; // attack = strength * (rollBase + roll(rollSpan)) / 100
        uint256 rollSpan;
        uint256 pot; // SEND the reward pot holds now
    }

    /// @notice An arena's pending challenge, as the UI shows it.
    struct ChallengeView {
        bool pending;
        uint256 challengerId;
        address challenger; // the account that challenged and paid the wager
        uint256 hostId;
        uint256 wager; // SEND escrowed from the challenger
        uint256 challengeBlock;
        uint256 settleFrom; // first block in which it can be settled
        bool settleable; // block.number >= settleFrom
        bool expired; // settleable but past the 256-block window: the host wins
    }

    // ------------------------------------------------------------------
    // owner
    // ------------------------------------------------------------------

    /// @notice Creates a basic arena with a `cost` SEND (wei) wager.
    /// @dev    Ported from ArenaFacet.sol:388-394 (there gated to a hard-coded EOA).
    function arenaCreateBasic(uint256 cost, uint256 cooldown, string calldata name, string calldata uri)
        external
        onlyOwner
        returns (uint256)
    {
        return LibKdArena.create(LibKdArena.BASIC, cost, cooldown, name, uri);
    }

    /// @dev Ported from ArenaFacet.sol:396-402.
    function arenaCreateHill(uint256 cost, uint256 cooldown, string calldata name, string calldata uri)
        external
        onlyOwner
        returns (uint256)
    {
        return LibKdArena.create(LibKdArena.HILL, cost, cooldown, name, uri);
    }

    /// @notice Sets the cut of each fight's prize that refills the reward pot.
    function arenaSetFee(uint256 feeBps) external onlyOwner {
        if (feeBps > LibKdArena.MAX_FEE_BPS) revert ArenaFeeTooHigh(feeBps);
        LibKdArena.s().feeBps = feeBps;
        emit IKdArenaEvents.ArenaFeeSet(feeBps);
    }

    /// @notice Sets the SEND paid per daily claim (at most 10,000,000 SEND).
    function arenaSetDailyReward(uint256 amount) external onlyOwner {
        LibKdPot.checkReward(amount);
        LibKdArena.s().dailyReward = amount;
        emit IKdArenaEvents.ArenaDailyRewardSet(amount);
    }

    // ------------------------------------------------------------------
    // basic arenas
    // ------------------------------------------------------------------

    /// @notice Hosts an open basic arena, staking its cost in SEND.
    /// @dev    Ported from ArenaFacet.sol:131-148.
    function arenaEnterBasic(uint256 heroId, uint256 arenaId) external whenNotPaused(MODULE) {
        _enter(LibKdArena.BASIC, heroId, arenaId);
    }

    /// @notice Challenges a basic arena's host: escrows the arena's cost from
    ///         the caller and fixes the fight. Settle it from the next block
    ///         with `arenaSettleBasic`.
    /// @dev    Ported from ArenaFacet.sol:174-208, split in two (see the contract notes).
    function arenaFightBasic(uint256 heroId, uint256 arenaId) external whenNotPaused(MODULE) {
        _challenge(LibKdArena.BASIC, heroId, arenaId);
    }

    /// @notice Settles a basic arena's challenge (anyone may). Winner takes
    ///         the cost from the loser (less the fee, if any); both heroes go
    ///         home and the arena reopens. An expired challenge goes to the host.
    /// @dev    Ported from ArenaFacet.sol:174-208: a winning challenger collects
    ///         the host's stake; a winning host gets its stake back plus the
    ///         challenger's cost. Payouts go to whoever holds each hero now.
    function arenaSettleBasic(uint256 arenaId) external returns (uint256 winnerId, uint256 loserId) {
        LibKdArena.Storage storage st = LibKdArena.s();
        LibKdArena.Arena storage a = _arena(LibKdArena.BASIC, arenaId);
        LibKdArena.Challenge memory c = _takeChallenge(LibKdArena.BASIC, arenaId, st.basicChallenges[arenaId]);
        uint256 hostId = a.hostId;
        uint256 heroId = c.challengerId;
        uint256 fee = _fee(c.wager);
        uint256 challengerAttack;
        uint256 hostAttack;
        (winnerId, loserId, challengerAttack, hostAttack) = _duel(LibKdArena.BASIC, arenaId, hostId, c);
        address escrow = LibLedger.escrow(MODULE);
        st.escrowedSend -= a.cost + c.wager;
        // the winner gets its own stake back and the loser's, less the fee
        LibLedger.move(escrow, LibKdHero.ownerOf(winnerId), LibLedger.SEND, a.cost + c.wager - fee);
        LibKdPot.fund(escrow, fee);
        st.basicCooldowns[arenaId][heroId] = block.timestamp;
        st.basicCooldowns[arenaId][hostId] = block.timestamp;
        a.open = true;
        a.hostId = 0;
        LibKdHero.Storage storage hs = LibKdHero.s();
        hs.heroes[hostId].status = LibKdHero.IDLE;
        hs.heroes[heroId].status = LibKdHero.IDLE;
        emit IKdArenaEvents.ArenaFought(LibKdArena.BASIC, arenaId, winnerId, loserId, challengerAttack, hostAttack, fee);
        _earnWin(winnerId, loserId);
    }

    /// @notice Leaves a basic arena nobody has challenged; the stake comes back.
    /// @dev    Ported from ArenaFacet.sol:279-290.
    function arenaLeaveBasic(uint256 heroId, uint256 arenaId) external {
        _leave(LibKdArena.BASIC, heroId, arenaId);
    }

    // ------------------------------------------------------------------
    // hill arenas
    // ------------------------------------------------------------------

    /// @notice Takes an empty hill, staking its cost in SEND.
    /// @dev    Ported from ArenaFacet.sol:150-168.
    function arenaEnterHill(uint256 heroId, uint256 arenaId) external whenNotPaused(MODULE) {
        _enter(LibKdArena.HILL, heroId, arenaId);
        LibKdArena.s().hillTime[arenaId][heroId] = block.timestamp;
    }

    /// @notice Challenges a hill's host: escrows the hill's cost from the
    ///         caller and fixes the fight. Settle it from the next block with
    ///         `arenaSettleHill`.
    /// @dev    Ported from ArenaFacet.sol:210-247, split in two.
    function arenaFightHill(uint256 heroId, uint256 hillId) external whenNotPaused(MODULE) {
        _challenge(LibKdArena.HILL, heroId, hillId);
    }

    /// @notice Settles a hill's challenge (anyone may). A losing challenger's
    ///         wager goes to the host (less the fee), who stays; a winning
    ///         challenger gets its wager back less the fee and becomes the
    ///         host, and the old host banks its score and goes home. An
    ///         expired challenge goes to the host.
    /// @dev    Ported from ArenaFacet.sol:210-247, with two fixes. Omni credited
    ///         a winning challenger the cost AND made it host without a stake,
    ///         so its later refund (and the next winner's prize) was GOLD minted
    ///         from nothing; here the old host's stake stays in escrow as the new
    ///         host's (the winner's prize, collected when it leaves or kept
    ///         from the next challenger; the winner pays any fee on it now).
    ///         Omni also left the new host idle, so it could quest while
    ///         hosting and could never `leaveHillArena`; here it is in the
    ///         arena (status 4).
    function arenaSettleHill(uint256 hillId) external returns (uint256 winnerId, uint256 loserId) {
        LibKdArena.Storage storage st = LibKdArena.s();
        LibKdArena.Arena storage a = _arena(LibKdArena.HILL, hillId);
        LibKdArena.Challenge memory c = _takeChallenge(LibKdArena.HILL, hillId, st.hillChallenges[hillId]);
        uint256 hostId = a.hostId;
        uint256 heroId = c.challengerId;
        uint256 fee = _fee(c.wager);
        uint256 challengerAttack;
        uint256 hostAttack;
        (winnerId, loserId, challengerAttack, hostAttack) = _duel(LibKdArena.HILL, hillId, hostId, c);
        address escrow = LibLedger.escrow(MODULE);
        // the old host's stake stays in escrow either way, as the host's
        st.escrowedSend -= c.wager;
        LibKdHero.Storage storage hs = LibKdHero.s();
        if (winnerId == heroId) {
            st.hillScores[hostId] += block.timestamp - st.hillTime[hillId][hostId];
            st.hillTime[hillId][heroId] = block.timestamp;
            hs.heroes[hostId].status = LibKdHero.IDLE; // the challenger stays in the arena, as host
            a.hostId = heroId;
        } else {
            hs.heroes[heroId].status = LibKdHero.IDLE;
        }
        // the winner gets the challenger's wager, less the fee
        LibLedger.move(escrow, LibKdHero.ownerOf(winnerId), LibLedger.SEND, c.wager - fee);
        LibKdPot.fund(escrow, fee);
        st.hillCooldowns[hillId][heroId] = block.timestamp;
        st.hillCooldowns[hillId][hostId] = block.timestamp;
        emit IKdArenaEvents.ArenaFought(LibKdArena.HILL, hillId, winnerId, loserId, challengerAttack, hostAttack, fee);
        _earnWin(winnerId, loserId);
    }

    /// @dev The winner's holder earns Send Power (whoever settled), unless one wallet held both heroes: a duel
    ///      with yourself proves nothing.
    function _earnWin(uint256 winnerId, uint256 loserId) private {
        address winner = LibKdHero.ownerOf(winnerId);
        if (winner != LibKdHero.ownerOf(loserId)) LibSendPower.earn(winner, LibSendPower.ARENA_WIN, 0);
    }

    /// @notice Leaves the hill: the stake comes back and the score is banked.
    /// @dev    Ported from ArenaFacet.sol:292-304.
    function arenaLeaveHill(uint256 heroId, uint256 arenaId) external {
        _leave(LibKdArena.HILL, heroId, arenaId);
        LibKdArena.Storage storage st = LibKdArena.s();
        st.hillScores[heroId] += block.timestamp - st.hillTime[arenaId][heroId];
    }

    // ------------------------------------------------------------------
    // daily reward
    // ------------------------------------------------------------------

    /// @notice The game's deliberate daily faucet: the daily reward (100,000 SEND
    ///         at install) from the Kingdom reward pot, capped to what the pot
    ///         holds, once per UTC day per account and once per UTC day per
    ///         hero: it opens again at 00:00 UTC. The caller must hold `heroId`
    ///         (it need not be idle).
    /// @dev    Replaces ArenaFacet.sol:477-479 `freeGold`, an unlimited open mint
    ///         of 100 GOLD per call. The per-hero limit stops one hero being
    ///         passed between accounts to claim for each of them. Reverts
    ///         `ArenaPotEmpty` rather than spend the day on a 0 payout.
    function arenaDailyReward(uint256 heroId) external whenNotPaused(MODULE) returns (uint256 paid) {
        LibKdHero.enforceOwner(heroId);
        LibKdArena.Storage storage st = LibKdArena.s();
        uint256 readyAt = _dailyReadyAt(msg.sender, heroId);
        if (block.timestamp < readyAt) revert ArenaDailyTooSoon(msg.sender, heroId, readyAt);
        LibKdPot.enforceSettled(heroId); // no claiming with a hero bought a moment ago
        if (st.dailyReward == 0 || LibKdPot.balance() == 0) revert ArenaPotEmpty();
        st.lastDailyByAccount[msg.sender] = block.timestamp;
        st.lastDailyByHero[heroId] = block.timestamp;
        paid = LibKdPot.pay(msg.sender, st.dailyReward);
        emit IKdArenaEvents.ArenaDailyRewardClaimed(msg.sender, heroId, paid);
    }

    // ------------------------------------------------------------------
    // views
    // ------------------------------------------------------------------

    function arenaBasicCount() external view returns (uint256) {
        return LibKdArena.s().basicCount;
    }

    function arenaBasicAt(uint256 arenaId) external view returns (LibKdArena.Arena memory) {
        return _arena(LibKdArena.BASIC, arenaId);
    }

    function arenaHillCount() external view returns (uint256) {
        return LibKdArena.s().hillCount;
    }

    function arenaHillAt(uint256 arenaId) external view returns (LibKdArena.Arena memory) {
        return _arena(LibKdArena.HILL, arenaId);
    }

    /// @notice An arena of `kind` (0 basic, 1 hill) as `heroId` sees it: host,
    ///         who gets paid, the fee, and when the hero may fight there next.
    function arenaPreview(uint256 kind, uint256 heroId, uint256 arenaId) external view returns (ArenaView memory v) {
        LibKdArena.Storage storage st = LibKdArena.s();
        LibKdArena.Arena storage a = _arena(kind, arenaId);
        v.arena = a;
        if (a.hostId != 0) v.hostOwner = LibKdHero.ownerOf(a.hostId);
        v.wait = LibKdArena.wait(a.cooldown, LibKdHero.hero(heroId).agility);
        v.readyAt = _cooldowns(kind)[arenaId][heroId] + v.wait;
        if (kind == LibKdArena.HILL && a.hostId != 0) v.hostSince = st.hillTime[arenaId][a.hostId];
        v.fee = _fee(a.cost);
    }

    /// @notice The arena's pending challenge (`pending` false when none):
    ///         who challenged, the wager, and whether it can be settled yet
    ///         or has expired (it then goes to the host).
    function arenaChallengeOf(uint256 kind, uint256 arenaId) external view returns (ChallengeView memory v) {
        LibKdArena.Arena storage a = _arena(kind, arenaId);
        LibKdArena.Challenge storage c = _challenges(kind)[arenaId];
        if (c.challengerId == 0) return v;
        v.pending = true;
        v.challengerId = c.challengerId;
        v.challenger = c.challenger;
        v.hostId = a.hostId;
        v.wager = c.wager;
        v.challengeBlock = c.blockNumber;
        v.settleFrom = c.blockNumber + 1;
        v.settleable = block.number >= v.settleFrom;
        v.expired = v.settleable && blockhash(c.blockNumber) == 0;
    }

    /// @notice When the hero last fought in arena `arenaId` of `kind`.
    function arenaLastFight(uint256 kind, uint256 heroId, uint256 arenaId) external view returns (uint256) {
        _arena(kind, arenaId);
        return _cooldowns(kind)[arenaId][heroId];
    }

    /// @notice The hero's wins, losses and banked hill score (Omni
    ///         `getTotalWins`, `getTotalLosses`, `getHillArenaScore`).
    function arenaRecord(uint256 heroId) external view returns (ArenaRecord memory) {
        LibKdArena.Storage storage st = LibKdArena.s();
        return ArenaRecord({wins: st.wins[heroId], losses: st.losses[heroId], hillScore: st.hillScores[heroId]});
    }

    /// @notice All host stakes and pending challengers' wagers held in the arena escrow.
    function arenaEscrowedSend() external view returns (uint256) {
        return LibKdArena.s().escrowedSend;
    }

    /// @notice When `account` may next claim the daily reward with `heroId`.
    function arenaDailyReadyAt(address account, uint256 heroId) external view returns (uint256) {
        return _dailyReadyAt(account, heroId);
    }

    function arenaConfig() external view returns (ArenaConfig memory) {
        LibKdArena.Storage storage st = LibKdArena.s();
        return ArenaConfig({
            dailyReward: st.dailyReward,
            dailyPeriod: LibKdArena.DAILY_PERIOD,
            feeBps: st.feeBps,
            maxFeeBps: LibKdArena.MAX_FEE_BPS,
            agilityBonus: LibKdArena.AGILITY_BONUS,
            rollBase: LibKdArena.ROLL_BASE,
            rollSpan: LibKdArena.ROLL_SPAN,
            pot: LibKdPot.balance()
        });
    }

    // ------------------------------------------------------------------
    // internals
    // ------------------------------------------------------------------

    function _arena(uint256 kind, uint256 arenaId) private view returns (LibKdArena.Arena storage) {
        LibKdArena.Storage storage st = LibKdArena.s();
        if (kind == LibKdArena.BASIC && arenaId != 0 && arenaId <= st.basicCount) return st.basics[arenaId];
        if (kind == LibKdArena.HILL && arenaId != 0 && arenaId <= st.hillCount) return st.hills[arenaId];
        revert ArenaNoSuchArena(kind, arenaId);
    }

    function _cooldowns(uint256 kind) private view returns (mapping(uint256 => mapping(uint256 => uint256)) storage) {
        LibKdArena.Storage storage st = LibKdArena.s();
        return kind == LibKdArena.BASIC ? st.basicCooldowns : st.hillCooldowns;
    }

    function _challenges(uint256 kind) private view returns (mapping(uint256 => LibKdArena.Challenge) storage) {
        LibKdArena.Storage storage st = LibKdArena.s();
        return kind == LibKdArena.BASIC ? st.basicChallenges : st.hillChallenges;
    }

    function _fee(uint256 cost) private view returns (uint256) {
        return (cost * LibKdArena.s().feeBps) / LibKdArena.BPS;
    }

    function _requireSend(uint256 cost) private view {
        uint256 balance = LibLedger.balanceOf(msg.sender, LibLedger.SEND);
        if (balance < cost) revert ArenaNotEnoughSend(msg.sender, balance, cost);
    }

    function _requireReady(LibKdHero.Hero storage h, uint256 heroId, uint256 cooldown, uint256 lastFight) private view {
        uint256 readyAt = lastFight + LibKdArena.wait(cooldown, h.agility);
        if (block.timestamp < readyAt) revert ArenaCoolingDown(heroId, readyAt);
    }

    function _enter(uint256 kind, uint256 heroId, uint256 arenaId) private {
        LibKdHero.Hero storage h = LibKdHero.enforceIdleOwner(heroId);
        LibKdArena.Arena storage a = _arena(kind, arenaId);
        if (!a.open) revert ArenaOccupied(kind, arenaId, a.hostId);
        _requireReady(h, heroId, a.cooldown, _cooldowns(kind)[arenaId][heroId]);
        _requireSend(a.cost);
        LibLedger.move(msg.sender, LibLedger.escrow(MODULE), LibLedger.SEND, a.cost);
        LibKdArena.s().escrowedSend += a.cost;
        h.status = LibKdHero.ARENA;
        a.open = false;
        a.hostId = heroId;
        emit IKdArenaEvents.ArenaEntered(kind, arenaId, heroId, msg.sender);
    }

    /// @dev The challenger checks of ArenaFacet.sol:178-185 and :214-221, then
    ///      the wager into escrow and both heroes' numbers fixed.
    function _challenge(uint256 kind, uint256 heroId, uint256 arenaId) private {
        LibKdArena.Arena storage a = _arena(kind, arenaId);
        LibKdHero.Hero storage h = LibKdHero.enforceIdleOwner(heroId);
        if (a.open) revert ArenaEmpty(kind, arenaId);
        LibKdArena.Challenge storage c = _challenges(kind)[arenaId];
        if (c.challengerId != 0) revert ArenaChallengePending(kind, arenaId, c.challengerId);
        _requireReady(h, heroId, a.cooldown, _cooldowns(kind)[arenaId][heroId]);
        _requireSend(a.cost);
        LibLedger.move(msg.sender, LibLedger.escrow(MODULE), LibLedger.SEND, a.cost);
        LibKdArena.s().escrowedSend += a.cost;
        h.status = LibKdHero.ARENA;
        uint256 hostId = a.hostId;
        LibKdHero.Hero storage host = LibKdHero.s().heroes[hostId];
        c.challengerId = heroId;
        c.challenger = msg.sender;
        c.wager = a.cost;
        c.blockNumber = block.number;
        c.challengerStrength = h.strength;
        c.challengerDefense = h.defense;
        c.challengerHealth = h.currentHealth;
        c.hostStrength = host.strength;
        c.hostDefense = host.defense;
        c.hostHealth = host.currentHealth;
        emit IKdArenaEvents.ArenaChallenged(kind, arenaId, heroId, hostId, msg.sender, block.number);
    }

    /// @dev Reads and clears the arena's pending challenge once it can be settled.
    function _takeChallenge(uint256 kind, uint256 arenaId, LibKdArena.Challenge storage stored)
        private
        returns (LibKdArena.Challenge memory c)
    {
        c = stored;
        if (c.challengerId == 0) revert ArenaNoChallenge(kind, arenaId);
        if (block.number <= c.blockNumber) revert ArenaSettleTooEarly(kind, arenaId, c.blockNumber + 1);
        delete _challenges(kind)[arenaId];
    }

    function _leave(uint256 kind, uint256 heroId, uint256 arenaId) private {
        LibKdHero.Hero storage h = LibKdHero.enforceOwner(heroId);
        LibKdArena.Arena storage a = _arena(kind, arenaId);
        if (a.hostId != heroId || h.status != LibKdHero.ARENA) revert ArenaNotHost(kind, arenaId, heroId);
        uint256 pending = _challenges(kind)[arenaId].challengerId;
        if (pending != 0) revert ArenaChallengePending(kind, arenaId, pending);
        a.hostId = 0;
        a.open = true;
        h.status = LibKdHero.IDLE;
        LibKdArena.s().escrowedSend -= a.cost;
        LibLedger.move(LibLedger.escrow(MODULE), msg.sender, LibLedger.SEND, a.cost);
        emit IKdArenaEvents.ArenaLeft(kind, arenaId, heroId);
    }

    /// @dev Runs the fight from the challenge's fixed numbers and its block's
    ///      hash, writes both heroes' health, and books the win and loss. An
    ///      expired challenge (hash 0) is the host's win, with no damage.
    function _duel(uint256 kind, uint256 arenaId, uint256 hostId, LibKdArena.Challenge memory c)
        private
        returns (uint256 winnerId, uint256 loserId, uint256 challengerAttack, uint256 hostAttack)
    {
        bytes32 hash = blockhash(c.blockNumber);
        if (hash == 0) {
            winnerId = hostId;
            emit IKdArenaEvents.ArenaChallengeExpired(kind, arenaId, c.challengerId);
        } else {
            bytes32 seed = keccak256(abi.encode(hash, kind, arenaId, c.challengerId, hostId, c.blockNumber));
            challengerAttack = _attack(seed, "challenger", c.challengerStrength);
            hostAttack = _attack(seed, "host", c.hostStrength);
            uint256 hostLeft = _strike(c.hostHealth, c.hostDefense, challengerAttack);
            uint256 challengerLeft = _strike(c.challengerHealth, c.challengerDefense, hostAttack);
            LibKdHero.Storage storage hs = LibKdHero.s();
            _setHealth(hs.heroes[hostId], hostLeft);
            _setHealth(hs.heroes[c.challengerId], challengerLeft);
            winnerId = challengerLeft > hostLeft ? c.challengerId : hostId;
        }
        loserId = winnerId == c.challengerId ? hostId : c.challengerId;
        LibKdArena.Storage storage st = LibKdArena.s();
        st.wins[winnerId]++;
        st.losses[loserId]++;
    }

    /// @notice Strength x 1.00-1.98, the roll drawn from the settled seed.
    /// @dev    ArenaFacet.sol:310-317.
    function _attack(bytes32 seed, bytes32 side, uint256 strength) private pure returns (uint256) {
        uint256 roll = LibRandom.fromSeed(seed, side, LibKdArena.ROLL_SPAN);
        return (strength * (roll + LibKdArena.ROLL_BASE)) / 100;
    }

    /// @notice Health left after `attack`: damage past defense comes off
    ///         health, all of it once the attack reaches health + defense.
    /// @dev    ArenaFacet.sol:249-274.
    function _strike(uint256 health, uint256 defense, uint256 attack) private pure returns (uint256) {
        if (attack >= health + defense) return 0;
        if (attack >= defense) return health - (attack - defense);
        return health;
    }

    /// @dev The fight's result replaces current health (capped at the hero's
    ///      health), so a level-up between challenge and settlement neither
    ///      changes the fight nor undoes its damage.
    function _setHealth(LibKdHero.Hero storage h, uint256 left) private {
        h.currentHealth = left > h.health ? h.health : left;
    }

    function _dailyReadyAt(address account, uint256 heroId) private view returns (uint256 readyAt) {
        LibKdArena.Storage storage st = LibKdArena.s();
        uint256 a = st.lastDailyByAccount[account];
        uint256 h = st.lastDailyByHero[heroId];
        uint256 last = a > h ? a : h;
        if (last != 0) readyAt = (last / LibKdArena.DAILY_PERIOD + 1) * LibKdArena.DAILY_PERIOD; // the next 00:00 UTC
    }
}
