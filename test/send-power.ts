/**
 * Send Power from the whole game (contracts/sendrh/POINTS.md "Send Power from
 * the game"), checked two ways.
 *
 * From the source: every module of lib/world.json with a player action earns
 * through LibSendPower, every kind of LibSendPower's table is named for a module
 * of the world and paid by that module's facets, SendRH's own modules pay their
 * own kinds, and the deployed diamond registers exactly the table.
 *
 * On the chain: one whole world (deployWorld) whose players hold Send IDs plays
 * every Send Frontier module once and checks each paid its own kind to the right
 * Send ID (the Kingdom's and the Valley's are checked by test/world-play.ts, whose
 * stories play them all); then a wallet with no Send ID, the pause, the gas an
 * earn adds to a typical action, and a wallet's gas estimate, which must include
 * the earn rather than settle where it silently fails.
 */
import { expect } from "chai";
import { network } from "hardhat";
import type { ContractTransactionResponse } from "ethers";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

import { WORLD, deployWorld } from "../lib/world.ts";
import { NO_DEADLINE } from "../lib/seeds/farms.ts";

const { ethers, networkHelpers } = await network.create();
const { time } = networkHelpers;

const ROOT = path.resolve(import.meta.dirname, "..");
const ETH = 1n;
const SEND = 2n;
const E18 = 10n ** 18n;
const DAY = 86_400;
const YEAR = 365 * DAY;
const send = (n: number | bigint) => BigInt(n) * E18;
const eth = (s: string) => ethers.parseEther(s);
const KIND_HERO = 3n;
const makeId = (kind: bigint, sub: bigint) => (kind << 248n) | sub;

// ---------------------------------------------------------------------------
// the source
// ---------------------------------------------------------------------------

/** Drops // and /* *\/ comments. */
const code = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

const SOURCES = new Map<string, string>(); // contract file name (no .sol) -> code
(function walk(dir: string) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name.endsWith(".sol")) SOURCES.set(e.name.replace(/\.sol$/, ""), code(readFileSync(p, "utf8")));
  }
})(path.join(ROOT, "contracts"));

const LIB = SOURCES.get("LibSendPower")!;
/** Constant name -> kind, e.g. QUEST_GOLD -> "game.quest.gold". */
const KIND_OF = new Map([...LIB.matchAll(/bytes32 internal constant (\w+) = "(game\.[^"]+)"/g)].map((m) => [m[1], m[2]]));
/** LibSendPower.kinds(), as written. */
const TABLE = [...LIB.matchAll(/SendPowerKind\((\w+), (\d+), (\d+)\)/g)].map((m) => ({ name: m[1], kind: KIND_OF.get(m[1])!, base: BigInt(m[2]), cap: BigInt(m[3]) }));

/** Kind constants a module's facets earn with (`LibSendPower.earn(..., LibSendPower.X, ...)`). */
function earnedBy(facets: string[]): Set<string> {
  const out = new Set<string>();
  for (const f of facets) {
    const src = SOURCES.get(f) ?? "";
    for (const call of src.matchAll(/LibSendPower\.earn\(([^;]*)\)\s*;/g)) {
      for (const k of call[1].matchAll(/LibSendPower\.([A-Z][A-Z0-9_]+)/g)) if (KIND_OF.has(k[1])) out.add(k[1]);
    }
  }
  return out;
}

/** Whether any function of the module's facets can change state (an action a player could take). */
async function hasActions(facets: string[]) {
  const { artifacts } = await import("hardhat");
  for (const f of facets) {
    const abi = (await artifacts.readArtifact(f)).abi as { type: string; stateMutability?: string }[];
    if (abi.some((x) => x.type === "function" && x.stateMutability !== "view" && x.stateMutability !== "pure")) return true;
  }
  return false;
}

/** Kinds the table keeps at base 0, switched off: the XP rule (contracts/sendlings/DAYCARE.md), a passive move's Send
 *  Power would ride along as Sendling XP. */
const SWITCHED_OFF = new Set(["game.sendling.settleXp"]);
/** Kinds the table keeps (a live world registered them) that nothing pays any more: the pat, retired 2026-12-05 for
 *  Frenship from play (contracts/sendlings/SENDLINGSTATS.md "Frenship"). */
const RETIRED = new Set(["game.sendling.pat"]);

describe("Send Power from the game: the source", function () {
  it("names every kind of the table once, as game.<module>.<action> of a module of the world", function () {
    const ids = new Set(WORLD.modules.map((m) => m.id));
    expect(TABLE.length).to.equal(KIND_OF.size, "every kind constant is in the table");
    expect(new Set(TABLE.map((k) => k.kind)).size, "each kind once").to.equal(TABLE.length);
    for (const k of TABLE) {
      const [game, mod, action] = k.kind.split(".");
      expect(game).to.equal("game");
      expect(ids.has(mod), `${k.kind}: ${mod} is a module of the world`).to.equal(true);
      expect(action, k.kind).to.match(/^[a-z][A-Za-z]+$/);
      if (SWITCHED_OFF.has(k.kind)) expect(k.base === 0n && k.cap > 0n, `${k.kind} is switched off (base 0), its daily cap kept`).to.equal(true);
      else expect(k.base > 0n && k.cap > 0n, `${k.kind} has a base and a daily cap`).to.equal(true);
      expect(Buffer.byteLength(k.kind) <= 32, `${k.kind} fits a bytes32`).to.equal(true);
    }
  });

  it("makes every module with a player action earn; SendRH and Season Hall keep score; only uri, wrapSlot, eyesSlot and sendlingZeroStart, all views, have none", async function () {
    const silent: string[] = [];
    const viewsOnly: string[] = [];
    for (const m of WORLD.modules) {
      const kinds = earnedBy(m.facets);
      if (m.group === "SendRH") {
        expect([...kinds], `${m.id} pays its own kinds through LibRhPoints.award`).to.deep.equal([]);
        continue;
      }
      if (m.id === "season" || m.id === "shoeSlot") {
        // Season Hall is downstream of Send Power: every award already counts as its season XP, so paying Send
        // Power for its claims would count the same play twice (its shoes, module shoeSlot, are Season Hall claims too)
        expect([...kinds], `${m.id}: Season Hall earns no Send Power`).to.deep.equal([]);
        continue;
      }
      if (m.id === "dayCare") {
        // the XP rule: paying for care, or a tend, never earns Send Power (which would ride along as Sendling XP)
        expect([...kinds], "the Day Care earns no Send Power").to.deep.equal([]);
        continue;
      }
      if (m.id === "sendlingElements") {
        // a skill-tree pick unlocks what levelling already earned (a tier every 10 levels): paying Send Power for it
        // would pay the same levels twice
        expect([...kinds], "Elemental picks earn no Send Power").to.deep.equal([]);
        continue;
      }
      if (m.id === "sendlingElementSets") {
        // the element sets: the operator (or the owner's upgrade) gives each Sendling's holder its set once; nobody
        // plays it, and paying Send Power per Sendling would pay for adopting twice
        expect([...kinds], "Element sets earn no Send Power").to.deep.equal([]);
        continue;
      }
      if (m.id === "sendlingPlay") {
        // Frenship from play: a credit is bookkeeping anyone (the keeper) sends after a player's XP lands; paying Send
        // Power for it would be XP for XP
        expect([...kinds], "Frenship credits earn no Send Power").to.deep.equal([]);
        continue;
      }
      if (m.id === "sendlingStats") {
        // every Sendling's stats (contracts/sendlings/SENDLINGSTATS.md): views, and one owner lever (a wardrobe type's
        // skill) that no player plays; the one-time move is its init
        expect([...kinds], "Sendling stats earn no Send Power").to.deep.equal([]);
        continue;
      }
      if (m.id === "stakes") {
        // a stake is a wager on a match (contracts/sports/STAKES.md): paying Send Power for locking one in, or for
        // winning a pot, would reward wagering itself; the match's play is what counts, off-chain, as a rating
        expect([...kinds], "Sports Stakes earn no Send Power").to.deep.equal([]);
        continue;
      }
      if (m.id === "emotes") {
        // the free starter set, the operator's gifts of emotes a player earned elsewhere and putting emotes on a
        // Sendling are free and repeatable: Send Power for them would be XP for nothing (they were earned where unlocked)
        expect([...kinds], "Emotes earn no Send Power").to.deep.equal([]);
        continue;
      }
      if (m.id === "seasonServerCredit") {
        // the season's server credit (contracts/seasons/SEASONS.md): bookkeeping only the operator sends after a player's
        // play already counted on sendy.gg (and the owner's cap); paying Send Power for it would be XP for XP
        expect([...kinds], "the season's server credit earns no Send Power").to.deep.equal([]);
        continue;
      }
      if (!(await hasActions(m.facets))) {
        viewsOnly.push(m.id);
        continue;
      }
      if (!kinds.size) silent.push(m.id);
    }
    expect(silent, `modules whose actions earn nothing:\n${silent.join("\n")}`).to.deep.equal([]);
    expect(viewsOnly).to.deep.equal(["uri", "wrapSlot", "eyesSlot", "sendlingZeroStart"]); // (wrapSlot, eyesSlot, sendlingZeroStart: each one's one-time move is its init; a view reads it)
  });

  it("pays every kind of the table, each from its own module and from no other", function () {
    for (const k of TABLE) {
      const mod = k.kind.split(".")[1];
      const owner = WORLD.modules.find((m) => m.id === mod)!;
      if (RETIRED.has(k.kind)) {
        for (const m of WORLD.modules) expect(earnedBy(m.facets).has(k.name), `${k.kind} is retired: ${m.id} pays it`).to.equal(false);
        continue;
      }
      expect(earnedBy(owner.facets).has(k.name), `${k.kind} is paid by ${mod}`).to.equal(true);
      for (const m of WORLD.modules) {
        if (m.id !== mod) expect(earnedBy(m.facets).has(k.name), `${k.kind} paid by ${m.id}`).to.equal(false);
      }
    }
  });
});

// ---------------------------------------------------------------------------
// the chain
// ---------------------------------------------------------------------------

const AWARDED = new ethers.Interface([
  "event RhPointsAwarded(uint256 indexed account, bytes32 indexed kind, bytes32 indexed ref, uint256 base, uint256 amount, uint256 mult100)",
]);
const AWARDED_TOPIC = AWARDED.getEvent("RhPointsAwarded")!.topicHash;

interface Award {
  account: bigint;
  kind: string;
  amount: bigint;
}

/** The game awards a transaction paid. */
async function awards(p: Promise<ContractTransactionResponse>): Promise<Award[]> {
  const rc = (await (await p).wait())!;
  return rc.logs
    .filter((l) => l.topics[0] === AWARDED_TOPIC)
    .map((l) => ({ account: BigInt(l.topics[1]), kind: ethers.decodeBytes32String(l.topics[2]), amount: AWARDED.parseLog(l)!.args.amount as bigint }))
    .filter((a) => a.kind.startsWith("game."));
}

async function tx(p: Promise<{ wait: () => Promise<unknown> }>) {
  return (await p).wait();
}

async function playedWorld() {
  const signers = await ethers.getSigners();
  const [owner, alice, bob, carol, dave, erin, frank] = signers;
  const players = [alice, bob, carol, dave, erin, frank];
  const sendToken = await ethers.deployContract("MockSendToken", [10n ** 28n, 0n]);
  const weth = await ethers.deployContract("TestMemeToken", ["Wrapped Ether (test)", "WETH", 18, 10n ** 24n, owner.address]);
  const v2Factory = await ethers.deployContract("MockV2Factory");
  const world = await deployWorld(ethers, owner.address, { sendToken: await sendToken.getAddress(), weth: await weth.getAddress(), v2Factory: await v2Factory.getAddress() });
  const d = world.diamond;
  const D = d;
  const c = {
    ledger: await ethers.getContractAt("LedgerFacet", D),
    admin: await ethers.getContractAt("AdminFacet", D),
    accounts: await ethers.getContractAt("RhAccountsFacet", D),
    accountsAdmin: await ethers.getContractAt("RhAccountsAdminFacet", D),
    accountsView: await ethers.getContractAt("RhAccountsViewFacet", D),
    points: await ethers.getContractAt("RhPointsViewFacet", D),
    game: await ethers.getContractAt("RhPointsGameFacet", D),
    site: await ethers.getContractAt("RhPointsSiteFacet", D),
    hero: await ethers.getContractAt("HeroFacet", D),
    heroView: await ethers.getContractAt("HeroViewFacet", D),
    amm: await ethers.getContractAt("AmmFacet", D),
    twap: await ethers.getContractAt("TwapFacet", D),
    staking: await ethers.getContractAt("StakingFacet", D),
    stakingAdmin: await ethers.getContractAt("StakingAdminFacet", D),
    farmAdmin: await ethers.getContractAt("FarmAdminFacet", D),
    lendVault: await ethers.getContractAt("LendVaultFacet", D),
    bnpl: await ethers.getContractAt("BnplFacet", D),
    auction: await ethers.getContractAt("AuctionFacet", D),
    feeLocker: await ethers.getContractAt("FeeLockerFacet", D),
    positionMarket: await ethers.getContractAt("PositionMarketFacet", D),
    bazaar: await ethers.getContractAt("BazaarFacet", D),
    aggregator: await ethers.getContractAt("AggregatorFacet", D),
    vesting: await ethers.getContractAt("VestingFacet", D),
    airdrop: await ethers.getContractAt("AirdropFacet", D),
    lockVault: await ethers.getContractAt("LockVaultFacet", D),
    restaking: await ethers.getContractAt("RestakingFacet", D),
    harvest: await ethers.getContractAt("HarvestFacet", D),
    harvestAdmin: await ethers.getContractAt("HarvestAdminFacet", D),
    harvestView: await ethers.getContractAt("HarvestViewFacet", D),
    stream: await ethers.getContractAt("StreamFacet", D),
    sequencer: await ethers.getContractAt("SequencerFacet", D),
    rugEscrow: await ethers.getContractAt("RugEscrowFacet", D),
    lending: await ethers.getContractAt("LendingFacet", D),
    offers: await ethers.getContractAt("OffersFacet", D),
    offersBuy: await ethers.getContractAt("OffersBuyFacet", D),
  };
  // SEND and ETH in everyone's ledger; the players join SendRH (the owner plays without a Send ID)
  for (const who of [owner, ...players]) {
    if (who !== owner) await tx(sendToken.transfer(who.address, send(1_000_000_000)));
    await tx(sendToken.connect(who).approve(d, ethers.MaxUint256));
    await tx(c.ledger.connect(who).ledgerDepositSend(send(who === owner ? 3_000_000_000 : 900_000_000)));
    await tx(c.ledger.connect(who).ledgerDepositEth({ value: eth("200") }));
  }
  await tx(c.accountsAdmin.rhSetInviteGate(false));
  const id: Record<string, bigint> = {};
  for (const p of players) {
    await tx(c.accounts.connect(p).rhJoin("", 1, "0x"));
    id[p.address] = await c.accountsView.rhAccountOf(p.address);
  }
  // the SEND/ETH pool and its oracle (the owner's four bootstrap snapshots, then keepers)
  await tx(c.amm.ammAddLiquidityEth(SEND, send(1_000_000_000), 0n, 0n, owner.address, NO_DEADLINE, { value: eth("100") }));
  const poolId = await c.amm.ammPoolOf(SEND, ETH);
  return { signers, owner, alice, bob, carol, dave, erin, frank, players, sendToken, d, c, id, poolId };
}

type Played = Awaited<ReturnType<typeof playedWorld>>;

/** `rounds` oracle snapshots 15 minutes apart, each after a dust trade so none is forced. */
async function keepTwap(w: Played, keeper: Awaited<ReturnType<typeof ethers.getSigners>>[number], rounds: number) {
  const fee = (await w.c.twap.twapConfig()).updateFee;
  for (let i = 0; i < rounds; i++) {
    await tx(w.c.amm.connect(keeper).ammSwapExactIn([ETH, SEND], 1_000_000n, 0n, keeper.address, NO_DEADLINE));
    await tx(w.c.twap.connect(keeper).twapUpdate(w.poolId, { value: fee }));
    await time.increase(15 * 60);
  }
}

describe("Send Power from the game: on the chain", function () {
  this.timeout(600_000);
  let w: Played;
  const paid = new Map<string, bigint>(); // kind -> account it was paid to (the Frontier tour)

  /** Runs `p`, expects `kind` paid to `who`'s Send ID among its awards, and notes it. */
  async function expectEarns(p: Promise<ContractTransactionResponse>, kind: string, who: { address: string }) {
    const got = await awards(p);
    const hit = got.find((a) => a.kind === kind);
    expect(hit, `${kind} paid (got ${got.map((a) => a.kind).join(", ") || "nothing"})`).to.not.equal(undefined);
    expect(hit!.account, `${kind} to the player's Send ID`).to.equal(w.id[who.address]);
    expect(hit!.amount > 0n).to.equal(true);
    paid.set(kind, hit!.account);
  }

  before(async function () {
    w = await playedWorld();
    await keepTwap(w, w.owner, 6);
  });

  it("registers exactly the table on the diamond", async function () {
    const onChain = (await w.c.game.rhGameKinds(0n)).map((k: { kind: string; base: bigint; dailyCap: bigint }) => ({
      kind: ethers.decodeBytes32String(k.kind),
      base: k.base,
      cap: k.dailyCap,
    }));
    expect(onChain).to.deep.equal(TABLE.map((k) => ({ kind: k.kind, base: k.base, cap: k.cap })));
    const [, budget] = await w.c.game.rhGameToday(0n);
    expect(budget).to.equal(1_000n);
  });

  describe("every Send Frontier module pays its players", function () {
    it("lendVault: an ETH deposit, and a loan that ran a day repaid", async function () {
      const { c, alice, carol } = w;
      await expectEarns(c.lendVault.connect(alice).lendVaultDeposit(eth("1"), 0n, { value: eth("1") }), "game.lendVault.deposit", alice);
      const heroes = makeId(KIND_HERO, 0n);
      await tx((await ethers.getContractAt("LendVaultAdminFacet", w.d)).lendVaultPushFloor(heroes, eth("0.05")));
      await tx(c.hero.connect(carol).heroMint("Pawned", true, 0, carol.address, { value: eth("0.016") }));
      const hero = makeId(KIND_HERO, await w.c.heroView.heroCount());
      await tx(c.lendVault.connect(carol).lendVaultBorrow(hero, eth("0.01")));
      // repaid at once, a loan earns nothing: two wallets of one player could loop it
      expect(await awards(c.lendVault.connect(carol).lendVaultRepay(1n, eth("0.001"), { value: eth("0.001") }))).to.deep.equal([]);
      await time.increase(DAY);
      await expectEarns(c.lendVault.connect(carol).lendVaultRepay(1n, eth("1"), { value: eth("0.02") }), "game.lendVault.repay", carol);
    });

    it("bnpl: a plan paid off, to its buyer", async function () {
      const { c, alice, bob } = w;
      await tx(c.hero.connect(alice).heroMint("Layaway", true, 0, alice.address, { value: eth("0.016") }));
      const hero = makeId(KIND_HERO, await w.c.heroView.heroCount());
      const expiry = BigInt(await time.latest()) + BigInt(7 * DAY);
      await tx(c.bnpl.connect(alice).bnplList(hero, SEND, send(1_000_000), send(300_000), 2n, BigInt(30 * DAY), expiry));
      await tx(c.bnpl.connect(bob).bnplOpen(1n));
      await expectEarns(c.bnpl.connect(bob).bnplPayOff(1n), "game.bnpl.payOff", bob);
    });

    it("auction: an item bought", async function () {
      const { c, alice, carol } = w;
      await tx(c.hero.connect(alice).heroMint("Lotone", true, 1, alice.address, { value: eth("0.016") }));
      const hero = makeId(KIND_HERO, await w.c.heroView.heroCount());
      await tx(c.auction.connect(alice).auctionCreate([hero], SEND, send(2_000_000), send(1_000_000), 0n, BigInt(DAY), 0n));
      await expectEarns(c.auction.connect(carol).auctionBuy(1n, hero, ethers.MaxUint256), "game.auction.buy", carol);
    });

    it("feeLocker: LP locked for its fees", async function () {
      const { c, dave } = w;
      await tx(c.amm.connect(dave).ammAddLiquidityEth(SEND, send(10_000_000), 0n, 0n, dave.address, NO_DEADLINE, { value: eth("1") }));
      const lp = (BigInt(1) << 248n) | w.poolId;
      const unlockAt = BigInt(await time.latest()) + BigInt(30 * DAY);
      await expectEarns(c.feeLocker.connect(dave).feeLockerLock(send(1), unlockAt, [dave.address], [10_000n]), "game.feeLocker.lock", dave);
    });

    it("positionMarket: a staking position bought", async function () {
      const { c, erin, frank } = w;
      await tx(c.staking.connect(erin).stakeLock(send(1_000_000), BigInt(YEAR)));
      const positions = await (await ethers.getContractAt("StakingViewFacet", w.d)).stakePositionsOf(erin.address);
      await tx(c.positionMarket.connect(erin).positionMarketList(positions[positions.length - 1], SEND, send(900_000)));
      await expectEarns(c.positionMarket.connect(frank).positionMarketBuy(1n, ethers.MaxUint256), "game.positionMarket.buy", frank);
    });

    it("bazaar: an item bought", async function () {
      const { c, alice, dave } = w;
      await tx(c.hero.connect(alice).heroMint("Bazaar", false, 2, alice.address, { value: eth("0.016") }));
      const hero = makeId(KIND_HERO, await w.c.heroView.heroCount());
      await tx(c.bazaar.connect(alice).bazaarList(hero, SEND, send(1_000_000)));
      await expectEarns(c.bazaar.connect(dave).bazaarBuy(1n, ethers.MaxUint256), "game.bazaar.buy", dave);
    });

    it("aggregator: SEND bought along the best route (its AMM leg, a self-call, earns nothing of its own)", async function () {
      const { c, bob } = w;
      const got = await awards(c.aggregator.connect(bob).aggregatorBuySend(eth("1"), 0n, 100n, { value: eth("1") }));
      expect(got.map((a) => a.kind)).to.deep.equal(["game.aggregator.swap"]);
      expect(got[0].account).to.equal(w.id[bob.address]);
      paid.set("game.aggregator.swap", got[0].account);
    });

    it("vesting: SEND put on a schedule for someone", async function () {
      const { c, carol, dave } = w;
      const now = BigInt(await time.latest());
      await expectEarns(c.vesting.connect(carol).vestingCreate(dave.address, send(100_000), now, 0n, BigInt(30 * DAY)), "game.vesting.create", carol);
    });

    it("airdrop: a claim from someone else's drop", async function () {
      const { c, owner, erin, d } = w;
      const amount = send(100_000);
      const leaf = ethers.keccak256(ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(["address", "address", "uint256"], [d, erin.address, amount])));
      await tx(c.airdrop.connect(owner).airdropCreate(leaf, amount, BigInt(await time.latest()) + BigInt(30 * DAY)));
      await expectEarns(c.airdrop.connect(erin).airdropClaim(1n, amount, []), "game.airdrop.claim", erin);
    });

    it("lockVault: SEND locked", async function () {
      const { c, frank } = w;
      const unlockAt = BigInt(await time.latest()) + BigInt(10 * DAY);
      await expectEarns(c.lockVault.connect(frank).lockVaultLock(SEND, send(5_000_000), unlockAt), "game.lockVault.lock", frank);
    });

    it("restaking: a staking position restaked", async function () {
      const { c, alice } = w;
      await tx(c.staking.connect(alice).stakeLock(send(1_000_000), BigInt(YEAR)));
      const positions = await (await ethers.getContractAt("StakingViewFacet", w.d)).stakePositionsOf(alice.address);
      await expectEarns(c.restaking.connect(alice).restakingDeposit(positions[positions.length - 1]), "game.restaking.deposit", alice);
    });

    it("harvest: LP poured into a silo", async function () {
      const { c, bob } = w;
      const lpId = (BigInt(1) << 248n) | w.poolId;
      await tx(c.farmAdmin.farmAdd(lpId, 100n));
      await tx(c.harvestAdmin.harvestOpenSilo(1n));
      const silo = await c.harvestView.harvestSiloOfFarm(1n);
      await tx(c.amm.connect(bob).ammAddLiquidityEth(SEND, send(10_000_000), 0n, 0n, bob.address, NO_DEADLINE, { value: eth("1") }));
      await expectEarns(c.harvest.connect(bob).harvestDeposit(silo, send(2)), "game.harvest.deposit", bob);
    });

    it("stream: the ETH a locked position streamed, claimed", async function () {
      const { c, owner, carol } = w;
      await tx(c.staking.connect(carol).stakeLock(send(1_000_000), BigInt(YEAR)));
      const positions = await (await ethers.getContractAt("StakingViewFacet", w.d)).stakePositionsOf(carol.address);
      const pos = positions[positions.length - 1];
      await time.increase(1);
      await tx(c.stream.streamSyncMany([pos]));
      await tx(c.stream.connect(owner).streamFund(eth("7"), { value: eth("7") }));
      await tx(c.stream.streamNotify());
      await time.increase(DAY);
      await expectEarns(c.stream.connect(carol).streamClaim([pos]), "game.stream.claim", carol);
    });

    it("sequencer: an attester's post", async function () {
      const { c, dave } = w;
      await tx(c.sequencer.sequencerSetAttester(dave.address, true));
      await expectEarns(c.sequencer.connect(dave).sequencerPost(true), "game.sequencer.post", dave);
      await tx(c.sequencer.connect(dave).sequencerPost(false));
    });

    it("rugEscrow: a launch's money put in escrow behind its promises", async function () {
      const { c, erin, frank } = w;
      const terms = { name: "Moon Rocket", asset: SEND, principal: send(1_000_000), window: BigInt(30 * DAY), tranches: 3n, refunder: frank.address };
      const covenants = [{ id: SEND, minBps: 1n, holders: [erin.address] }];
      await expectEarns(c.rugEscrow.connect(erin).rugEscrowOpen(terms, covenants), "game.rugEscrow.open", erin);
    });

    it("lending: a supply, and a debt cleared, to its borrower", async function () {
      const { c, alice, frank } = w;
      await time.increase(2 * 3600); // past the sequencer's grace period (the attester's post above)
      await keepTwap(w, alice, 4); // the oracle's 30-minute average, fresh again after the quiet spell
      await expectEarns(c.lending.connect(alice).lendingSupply(ETH, eth("10"), { value: eth("10") }), "game.lending.supply", alice);
      await tx(c.lending.connect(frank).lendingDepositCollateral(ETH, send(100_000_000)));
      await tx(c.lending.connect(frank).lendingBorrow(ETH, eth("1")));
      await time.increase(60);
      await expectEarns(c.lending.connect(frank).lendingRepay(ETH, frank.address, ethers.MaxUint256, { value: eth("2") }), "game.lending.repay", frank);
    });

    it("offers: an item offer accepted, to its seller; a batch of Bazaar listings bought, to its buyer", async function () {
      const { c, bob, carol, erin } = w;
      await tx(c.hero.connect(bob).heroMint("Bidfor", true, 0, bob.address, { value: eth("0.016") }));
      const hero = makeId(KIND_HERO, await w.c.heroView.heroCount());
      const expires = BigInt(await time.latest()) + BigInt(7 * DAY);
      const none = { minLevel: 0n, minShine: 0n, minFriendship: 0n, gearHash: ethers.ZeroHash, outfitHash: ethers.ZeroHash, minFuel: 0n, pocketHash: ethers.ZeroHash };
      await tx(c.offers.connect(carol).offersPlaceItem(hero, SEND, send(500_000), expires, none, 0));
      const offerId = await (await ethers.getContractAt("OffersViewFacet", w.d)).offersCount();
      await expectEarns(c.offers.connect(bob).offersAccept(offerId, hero, SEND, send(500_000)), "game.offers.accept", bob);
      await tx(c.hero.connect(erin).heroMint("Batchbuy", false, 1, erin.address, { value: eth("0.016") }));
      const hero2 = makeId(KIND_HERO, await w.c.heroView.heroCount());
      await tx(c.bazaar.connect(erin).bazaarList(hero2, SEND, send(400_000)));
      const listingId = await (await ethers.getContractAt("BazaarViewFacet", w.d)).bazaarListingCount();
      await expectEarns(c.offersBuy.connect(carol).offersBuyMany([listingId], [send(400_000)]), "game.offers.buy", carol);
    });

    it("paid every Frontier kind of the table", function () {
      const frontier = WORLD.modules.filter((m) => m.group === "Send Frontier").map((m) => m.id);
      const kinds = TABLE.map((k) => k.kind).filter((k) => frontier.includes(k.split(".")[1]));
      expect(kinds.filter((k) => !paid.has(k))).to.deep.equal([]);
    });
  });

  describe("the Kingdom and the Valley's actions the stories leave out", function () {
    it("staking: a lock extended", async function () {
      const { c, bob } = w;
      await tx(c.staking.connect(bob).stakeLock(send(1_000_000), BigInt(30 * DAY)));
      const positions = await (await ethers.getContractAt("StakingViewFacet", w.d)).stakePositionsOf(bob.address);
      await expectEarns(c.staking.connect(bob).stakeExtendLock(positions[positions.length - 1], BigInt(YEAR)), "game.staking.extend", bob);
    });
  });

  describe("loops pay nothing", function () {
    const ZERO32 = "0x" + "0".repeat(64);

    it("liquidity added, removed and added again pays once a day", async function () {
      const { c, dave } = w;
      await time.increase(DAY);
      const add = () => awards(c.amm.connect(dave).ammAddLiquidityEth(SEND, send(1_000_000), 0n, 0n, dave.address, NO_DEADLINE, { value: eth("0.1") }));
      expect((await add()).map((a) => a.kind)).to.deep.equal(["game.amm.liquidity"]);
      const lp = (BigInt(1) << 248n) | w.poolId;
      const held = await w.c.ledger.balanceOf(dave.address, lp);
      await tx(c.amm.connect(dave).ammRemoveLiquidity(SEND, ETH, held / 2n, 0n, 0n, dave.address, NO_DEADLINE));
      expect(await add()).to.deep.equal([]);
    });

    it("a dust deposit earns nothing", async function () {
      const { c, erin } = w;
      await time.increase(DAY);
      expect(await awards(c.ledger.connect(erin).ledgerDepositSend(send(999)))).to.deep.equal([]);
      expect(await awards(c.ledger.connect(erin).ledgerDepositEth({ value: 10n ** 13n }))).to.deep.equal([]);
      expect((await awards(c.ledger.connect(erin).ledgerDepositSend(send(1_000)))).map((a) => a.kind)).to.deep.equal(["game.ledger.deposit"]);
    });

    it("a vesting backdated to release at once earns nothing", async function () {
      const { c, frank, alice } = w;
      await time.increase(DAY);
      const now = BigInt(await time.latest());
      expect(await awards(c.vesting.connect(frank).vestingCreate(alice.address, send(100_000), now - BigInt(29 * DAY), 0n, BigInt(29 * DAY)))).to.deep.equal([]);
    });

    it("an airdrop claimed by its own funder earns nothing", async function () {
      const { c, erin, d } = w;
      const amount = send(100_000);
      const leaf = ethers.keccak256(ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(["address", "address", "uint256"], [d, erin.address, amount])));
      await tx(c.airdrop.connect(erin).airdropCreate(leaf, amount, BigInt(await time.latest()) + BigInt(30 * DAY)));
      const id = 2n;
      expect(await awards(c.airdrop.connect(erin).airdropClaim(id, amount, []))).to.deep.equal([]);
    });

    it("a mint from your own collection earns nothing; someone else's paid mint does", async function () {
      const { alice, bob } = w;
      const drop = await ethers.getContractAt("DropFacet", w.d);
      const dropView = await ethers.getContractAt("DropViewFacet", w.d);
      await tx(
        drop.connect(alice).dropCreate({ name: "Alice's Rocks", symbol: "AROCK", maxSupply: 100n, payToken: SEND, mintPrice: send(10_000), maxPerWallet: 5n, royaltyBps: 250, placeholderURI: "", contractURI: "", merkleRoot: ZERO32, initialPhase: 2 }),
      );
      const id = (await dropView.dropCollectionsOf(alice.address)).at(-1)!;
      expect(await awards(drop.connect(alice).dropMint(id, 1n, 0n, [], ethers.MaxUint256))).to.deep.equal([]);
      expect((await awards(drop.connect(bob).dropMint(id, 1n, 0n, [], ethers.MaxUint256))).map((a) => a.kind)).to.deep.equal(["game.drop.mint"]);
      // once per collection, its id 0 included (a ref is the id's hash, never the "no ref" 0)
      expect(await awards(drop.connect(bob).dropMint(id, 1n, 0n, [], ethers.MaxUint256)), "once per collection").to.deep.equal([]);
    });
  });

  describe("who earns, and what it costs", function () {
    it("a game action earns Send Power and the same amount of season XP", async function () {
      const { c, carol } = w;
      const hall = await ethers.getContractAt("SeasonsViewFacet", w.d);
      const [season] = await hall.seasonNow();
      const xp = await hall.seasonXp(season, w.id[carol.address]);
      const got = await awards(c.amm.connect(carol).ammSwapExactIn([ETH, SEND], eth("0.01"), 0n, carol.address, NO_DEADLINE));
      expect(got.map((a) => a.kind)).to.deep.equal(["game.amm.swap"]);
      expect((await hall.seasonXp(season, w.id[carol.address])) - xp).to.equal(got[0].amount);
    });

    it("a wallet with no Send ID earns nothing, and its action stands", async function () {
      const { c, owner } = w;
      expect(await awards(c.amm.connect(owner).ammSwapExactIn([ETH, SEND], eth("0.01"), 0n, owner.address, NO_DEADLINE))).to.deep.equal([]);
    });

    it("pausing the game's awards leaves every action working", async function () {
      const { c, admin } = { ...w, admin: w.c.admin };
      await tx(admin.adminSetPaused(ethers.encodeBytes32String("sendrh.game"), true));
      await time.increase(DAY); // a fresh day's caps
      expect(await awards(c.amm.connect(w.erin).ammSwapExactIn([ETH, SEND], eth("0.01"), 0n, w.erin.address, NO_DEADLINE))).to.deep.equal([]);
      await tx(admin.adminSetPaused(ethers.encodeBytes32String("sendrh.game"), false));
      expect((await awards(c.amm.connect(w.erin).ammSwapExactIn([ETH, SEND], eth("0.01"), 0n, w.erin.address, NO_DEADLINE))).map((a) => a.kind)).to.deep.equal([
        "game.amm.swap",
      ]);
    });

    it("a wallet's gas estimate includes the earn: even the least gas that does not revert lands the award", async function () {
      const { c, frank } = w;
      await time.increase(DAY); // the first award of a new UTC day: the dearest (it settles decay first)
      const data = c.amm.interface.encodeFunctionData("ammSwapExactIn", [[ETH, SEND], eth("0.01"), 0n, frank.address, NO_DEADLINE]);
      const req = { from: frank.address, to: w.d, data };
      // a node's estimate (geth and Arbitrum Nitro search for the least gas the call does not revert with):
      // without LibSendPower's starvation check that least gas is where the earn quietly runs out
      let lo = 21_000n;
      let hi = 10_000_000n;
      while (hi - lo > 64n) {
        const mid = (lo + hi) / 2n;
        const ok = await ethers.provider.call({ ...req, gasLimit: mid }).then(
          () => true,
          () => false,
        );
        if (ok) hi = mid;
        else lo = mid;
      }
      const hall = await ethers.getContractAt("SeasonsViewFacet", w.d);
      const [season] = await hall.seasonNow();
      const xp = await hall.seasonXp(season, w.id[frank.address]);
      expect(hi < 10_000_000n, "the search found a limit").to.equal(true);
      const tightest = await awards(frank.sendTransaction({ to: w.d, data, gasLimit: hi }) as Promise<ContractTransactionResponse>);
      expect(tightest.map((a) => a.kind), `sent with ${hi} gas`).to.deep.equal(["game.amm.swap"]);
      expect((await hall.seasonXp(season, w.id[frank.address])) - xp, "and its season credit ran").to.equal(tightest[0].amount);
      const estimate = await ethers.provider.estimateGas(req);
      const rc = (await (await frank.sendTransaction({ to: w.d, data, gasLimit: estimate })).wait())!;
      expect(rc.logs.some((l) => l.topics[0] === AWARDED_TOPIC), "sent with the node's estimate").to.equal(true);
      console.log(`      a swap's gas limit (the node's estimate) ${estimate}, gas used ${rc.gasUsed}: the allowance is a limit, not a charge`);
    });

    it("adds a bounded amount of gas to a typical action (a swap)", async function () {
      const { c, owner, alice, bob } = w;
      await time.increase(DAY);
      const swap = async (who: typeof alice) => {
        const rc = await tx(c.amm.connect(who).ammSwapExactIn([ETH, SEND], eth("0.01"), 0n, who.address, NO_DEADLINE));
        return (rc as { gasUsed: bigint }).gasUsed;
      };
      await swap(owner); // warm the pool for everyone alike
      const none = await swap(owner); // no Send ID: the door finds nobody
      const first = await swap(alice); // the account's first award of the UTC day
      const next = await swap(alice); // a later one
      for (let i = 0; i < 4; i++) await swap(alice); // past the swap's cap of 5
      const capped = await swap(alice);
      await tx(c.admin.adminSetPaused(ethers.encodeBytes32String("sendrh.game"), true));
      const paused = await swap(bob);
      await tx(c.admin.adminSetPaused(ethers.encodeBytes32String("sendrh.game"), false));
      // with no earn at all: the same swap with the door removed from the diamond
      const loupe = await ethers.getContractAt("DiamondLoupeFacet", w.d);
      const door = c.game.interface.getFunction("rhAwardGame")!.selector;
      const facet = await loupe.facetAddress(door);
      const cut = await ethers.getContractAt("DiamondCutFacet", w.d);
      await tx(cut.diamondCut([{ facetAddress: ethers.ZeroAddress, action: 2, functionSelectors: [door] }], ethers.ZeroAddress, "0x"));
      const absent = await swap(bob);
      await tx(cut.diamondCut([{ facetAddress: facet, action: 0, functionSelectors: [door] }], ethers.ZeroAddress, "0x"));
      console.log(
        `      gas of a swap: no Send ID ${none}, first award of the day ${first} (+${first - none}), later award ${next} (+${next - none}), ` +
          `capped ${capped} (+${capped - none}), game paused ${paused} (+${paused - absent}), no points module ${absent}`,
      );
      expect(next - none < 150_000n, "a later award").to.equal(true);
      expect(first - none < 250_000n, "the first award of a day").to.equal(true);
      expect(none - absent < 15_000n, "finding no Send ID is cheap").to.equal(true);
    });

    it("the site's operator posts SendRH.com's awards into the same Send Power", async function () {
      const { c, owner, carol } = w;
      expect(await c.accountsView.rhIsOperator(owner.address), "the init names the owner operator").to.equal(true);
      const before = await c.points.rhPointsOf(w.id[carol.address]);
      const ref = ethers.keccak256(ethers.toUtf8Bytes("sendrh.com:points_events:1"));
      await tx(c.site.rhSiteAward(w.id[carol.address], ethers.encodeBytes32String("post"), 75n, ref));
      await tx(c.site.rhSiteAward(w.id[carol.address], ethers.encodeBytes32String("post"), 75n, ref));
      expect((await c.points.rhPointsOf(w.id[carol.address])) - before).to.equal(75n);
    });
  });
});
