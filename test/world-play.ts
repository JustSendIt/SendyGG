/**
 * The whole Send world, played end to end.
 *
 * Every module of lib/world.json is cut into ONE diamond by `deployWorld`
 * (as test/world.ts does), with MockSendToken as $SEND and no voting-power,
 * AMM or hero mocks: the gauges, bribes, revenue, grants and bounties read the
 * real veSEND, the curve graduates into the real AMM behind the real TWAP,
 * staking takes real Kingdoms heroes, the NFT pools trade real heroes, gear
 * and drops (and refuse stake positions), and the NFT loans take heroes,
 * stake positions and drops.
 *
 * The stories run in order on one world (time only moves forward). After each
 * story `checkWorld` asserts the world invariants:
 *   - $SEND and ETH are fully backed: the ledger's SEND supply equals the
 *     $SEND the diamond holds, and its ETH supply is at most the ETH it holds
 *     (ETH sent with no calldata is accepted but never credited, as the
 *     README documents);
 *   - every module escrow holds exactly what its own counters say;
 *   - the diamond's own ledger account (used for the curve's graduation
 *     self-call) is left empty;
 *   - every ledger id ever touched is a currency (1, 2) or an item of a known
 *     kind, no unique id has a supply above 1, and only one LP id exists;
 *   - value is conserved: what entered the ledger minus what left it is what
 *     the ledger holds.
 *
 * A second world plays the unhappy paths (refunds, cancellations, lapses,
 * deferrals, handovers, harvests, the staking emergency) under the same
 * checks. Everything above passes.
 *
 * Every player holds a Send ID (SendRH's rhAccounts), so the stories also earn
 * Send Power the way the game does (LibSendPower, POINTS.md "Send Power from the
 * game"): the last block checks that every module of the Kingdom and the Valley
 * the stories play paid its players' Send IDs through its own `game.*` kinds.
 *
 * Then the seam bugs of the first R1 review, as regression and documentation
 * tests that pass on the fixed world, and last the "open seam bugs" block:
 * one clearly named `BUG …` test per seam the fixes left, failing until fixed.
 */
import { expect } from "chai";
import { network } from "hardhat";
import { readFileSync } from "node:fs";

import { WORLD, deployWorld } from "../lib/world.ts";
import { NO_DEADLINE } from "../lib/seeds/farms.ts";

const { ethers, networkHelpers } = await network.create();
const { time } = networkHelpers;

const ETH = 1n;
const SEND = 2n;
const E18 = 10n ** 18n;
const send = (n: number | bigint) => BigInt(n) * E18;
const eth = (s: string) => ethers.parseEther(s);
/** Robinhood Chain's $SEND: 10,000,000,000 supply; the pool is seeded at ~10,000,000 SEND per ETH. */
const SUPPLY = 10n ** 28n;
/** The stand-in's transfer fee, as the real token's (the supply holder is exempt, as in the game). */
const FEE_BPS = 100n;
/** What `amount` of $SEND credits once the token's fee is taken (a player's deposit or withdrawal). */
const afterFee = (amount: bigint) => amount - (amount * FEE_BPS) / 10_000n;
const DAY = 86_400;
const WEEK = 7 * DAY;
const YEAR = 365 * DAY;

const KIND = { FUNGIBLE: 0, LP: 1, STAKE: 2, HERO: 3, ITEM: 4, GEAR: 5, DROP: 6, TREASURE: 8 } as const;
const makeId = (kind: number, sub: bigint) => (BigInt(kind) << 248n) | sub;
const kindOf = (id: bigint) => Number(id >> 248n);
const key = (name: string) => ethers.encodeBytes32String(name);
/** `curveGraduationStatus(id).status` (LibSendCurve.CurveGraduationStatus). */
const GRAD = { Ready: 0n, NotComplete: 1n, Graduated: 2n, AmmUnavailable: 3n, NoTwap: 4n, PoolTooThin: 5n, SpotOffTwap: 6n } as const;

/** Every module escrow (and dead account) of the world, by its key. */
const ESCROWS = [
  "kingdoms.pot",
  "kingdoms.monster",
  "kingdoms.arena",
  "kingdoms.equip",
  "kingdoms.exchange",
  "farms.amm",
  "farms.amm.dead",
  "farms.twap",
  "farms.referral",
  "farms.revenue",
  "farms.pol",
  "farms.feeRouter",
  "farms.staking",
  "farms.farm",
  "farms.bribe",
  "farms.grant",
  "farms.bounty",
  "farms.drop",
  "farms.premium",
  "farms.curve",
  "farms.curve.dead",
  "farms.ladder",
  "farms.nftPool",
  "farms.nftLoan",
] as const;

async function tx(p: Promise<{ wait: () => Promise<unknown> }>) {
  return (await p).wait();
}

async function deployPlayedWorld() {
  const signers = await ethers.getSigners();
  const [owner, alice, bob, carol, dave, erin, frank, grace, heidi, treasury] = signers;
  const players = [alice, bob, carol, dave, erin, frank, grace, heidi];
  const sendToken = await ethers.deployContract("MockSendToken", [SUPPLY, FEE_BPS]);
  await tx(sendToken.excludeFromFees(owner.address, true));
  // SendRH's calls price against WETH through a v2 factory: test stand-ins
  const weth = await ethers.deployContract("TestMemeToken", ["Wrapped Ether (test)", "WETH", 18, 10n ** 24n, owner.address]);
  const v2Factory = await ethers.deployContract("MockV2Factory");
  const world = await deployWorld(ethers, owner.address, { sendToken: await sendToken.getAddress(), weth: await weth.getAddress(), v2Factory: await v2Factory.getAddress() });
  const d = world.diamond;

  const c = {
    ledger: await ethers.getContractAt("LedgerFacet", d),
    admin: await ethers.getContractAt("AdminFacet", d),
    hero: await ethers.getContractAt("HeroFacet", d),
    heroView: await ethers.getContractAt("HeroViewFacet", d),
    heroDrop: await ethers.getContractAt("HeroDropFacet", d),
    train: await ethers.getContractAt("TrainFacet", d),
    quest: await ethers.getContractAt("QuestFacet", d),
    monster: await ethers.getContractAt("MonsterFacet", d),
    arena: await ethers.getContractAt("ArenaFacet", d),
    treasure: await ethers.getContractAt("TreasureFacet", d),
    equip: await ethers.getContractAt("EquipFacet", d),
    equipAdmin: await ethers.getContractAt("EquipAdminFacet", d),
    shop: await ethers.getContractAt("ShopFacet", d),
    craft: await ethers.getContractAt("CraftFacet", d),
    treasureDrop: await ethers.getContractAt("TreasureDropFacet", d),
    exchange: await ethers.getContractAt("ExchangeFacet", d),
    amm: await ethers.getContractAt("AmmFacet", d),
    ammView: await ethers.getContractAt("AmmViewFacet", d),
    ammAdmin: await ethers.getContractAt("AmmAdminFacet", d),
    twap: await ethers.getContractAt("TwapFacet", d),
    referral: await ethers.getContractAt("ReferralFacet", d),
    revenue: await ethers.getContractAt("RevenueFacet", d),
    pol: await ethers.getContractAt("PolFacet", d),
    polAdmin: await ethers.getContractAt("PolAdminFacet", d),
    router: await ethers.getContractAt("FeeRouterFacet", d),
    routerAdmin: await ethers.getContractAt("FeeRouterAdminFacet", d),
    staking: await ethers.getContractAt("StakingFacet", d),
    stakingExit: await ethers.getContractAt("StakingExitFacet", d),
    stakingAdmin: await ethers.getContractAt("StakingAdminFacet", d),
    stakingView: await ethers.getContractAt("StakingViewFacet", d),
    farm: await ethers.getContractAt("FarmFacet", d),
    farmAdmin: await ethers.getContractAt("FarmAdminFacet", d),
    farmView: await ethers.getContractAt("FarmViewFacet", d),
    gauge: await ethers.getContractAt("GaugeFacet", d),
    gaugeView: await ethers.getContractAt("GaugeViewFacet", d),
    bribe: await ethers.getContractAt("BribeFacet", d),
    bribeView: await ethers.getContractAt("BribeViewFacet", d),
    grant: await ethers.getContractAt("GrantFacet", d),
    grantPay: await ethers.getContractAt("GrantPayFacet", d),
    grantView: await ethers.getContractAt("GrantViewFacet", d),
    bounty: await ethers.getContractAt("BountyFacet", d),
    bountyView: await ethers.getContractAt("BountyViewFacet", d),
    drop: await ethers.getContractAt("DropFacet", d),
    dropAdmin: await ethers.getContractAt("DropAdminFacet", d),
    dropView: await ethers.getContractAt("DropViewFacet", d),
    premium: await ethers.getContractAt("PremiumFacet", d),
    premiumView: await ethers.getContractAt("PremiumViewFacet", d),
    curve: await ethers.getContractAt("CurveFacet", d),
    curveView: await ethers.getContractAt("CurveViewFacet", d),
    ladder: await ethers.getContractAt("LadderFacet", d),
    ladderView: await ethers.getContractAt("LadderViewFacet", d),
    farmTools: await ethers.getContractAt("FarmToolsFacet", d),
    nftPool: await ethers.getContractAt("NftPoolFacet", d),
    nftPoolManage: await ethers.getContractAt("NftPoolManageFacet", d),
    nftPoolView: await ethers.getContractAt("NftPoolViewFacet", d),
    nftLoan: await ethers.getContractAt("NftLoanFacet", d),
    nftLoanAdmin: await ethers.getContractAt("NftLoanAdminFacet", d),
    nftLoanView: await ethers.getContractAt("NftLoanViewFacet", d),
    uri: await ethers.getContractAt("UriFacet", d),
    uriCard: await ethers.getContractAt("UriCardFacet", d),
  };

  const escrow: Record<string, string> = {};
  for (const name of ESCROWS) escrow[name] = await c.ledger.ledgerEscrowOf(key(name));

  // A treasury of its own, so fees can be told apart from the owner's play.
  await tx(c.admin.adminSetTreasury(treasury.address));
  // Every player has a Send ID, so what they play earns Send Power (the owner plays without one).
  const accounts = await ethers.getContractAt("RhAccountsFacet", d);
  await tx((await ethers.getContractAt("RhAccountsAdminFacet", d)).rhSetInviteGate(false));
  for (const p of players) await tx(accounts.connect(p).rhJoin("", 1, "0x"));
  // Every player gets 500,000,000 $SEND, fee-free from the exempt owner,
  // who keeps the other 6,000,000,000.
  for (const p of players) await tx(sendToken.transfer(p.address, send(500_000_000)));

  return { signers, owner, alice, bob, carol, dave, erin, frank, grace, heidi, treasury, players, sendToken, world, d, c, escrow };
}

type World = Awaited<ReturnType<typeof deployPlayedWorld>>;

/** The modules the stories play: the ledger, every Kingdom module and every Valley module (uri has no action). */
const WORLD_PLAYED = WORLD.modules
  .filter((m) => m.id === "ledger" || m.group === "Kingdoms" || m.group === "Send Farms")
  .map((m) => m.id)
  .filter((id) => id !== "uri");

/** game.<module>.<action> kinds the stories' worlds paid, by module. */
const EARNED = new Map<string, Set<string>>();
const AWARDED = new ethers.Interface([
  "event RhPointsAwarded(uint256 indexed account, bytes32 indexed kind, bytes32 indexed ref, uint256 base, uint256 amount, uint256 mult100)",
]);

/** Notes every game award `w`'s diamond paid. */
async function collectSendPower(w: World) {
  const logs = await ethers.provider.getLogs({ address: w.d, topics: [AWARDED.getEvent("RhPointsAwarded")!.topicHash], fromBlock: 0 });
  for (const log of logs) {
    const kind = ethers.decodeBytes32String(log.topics[2]);
    if (!kind.startsWith("game.")) continue;
    const mod = kind.split(".")[1];
    if (!EARNED.has(mod)) EARNED.set(mod, new Set());
    EARNED.get(mod)!.add(kind);
  }
}

/**
 * Keeps the SEND/ETH oracle fresh: `rounds` times a dust trade (a pool nobody
 * traded in for 2 h writes only bypassed observations), an observation and 15
 * minutes. `keeper` pays the update fee; the owner may also write the
 * bootstrap observations.
 */
async function keepTwap(w: World, keeper: { address: string }, rounds: number) {
  const signer = await ethers.getSigner(keeper.address);
  const fee = (await w.c.twap.twapConfig()).updateFee;
  for (let i = 0; i < rounds; i++) {
    await tx(w.c.amm.connect(signer).ammSwapExactIn([ETH, SEND], 1_000_000n, 0n, keeper.address, NO_DEADLINE));
    await tx(w.c.twap.connect(signer).twapUpdate(1n, { value: fee }));
    await time.increase(15 * 60);
  }
}

/**
 * $SEND in: approve and deposit into the ledger. Returns what was credited:
 * the amount less the token's 1% fee, or all of it for the fee-exempt owner.
 */
async function depositSend(w: World, who: { address: string }, amount: bigint) {
  const signer = await ethers.getSigner(who.address);
  const [, credited] = await w.c.ledger.ledgerDepositSendPreview(who.address, amount);
  const before = await w.c.ledger.balanceOf(who.address, SEND);
  await tx(w.sendToken.connect(signer).approve(w.d, amount));
  await tx(w.c.ledger.connect(signer).ledgerDepositSend(amount));
  expect((await w.c.ledger.balanceOf(who.address, SEND)) - before, "the preview tells what a deposit credits").to.equal(credited);
  return credited;
}

async function bal(w: World, who: string, id: bigint) {
  return w.c.ledger.balanceOf(who, id);
}

/**
 * The world invariants. Throws with the name of the first one broken.
 */
async function checkWorld(w: World, label: string) {
  const { c, escrow, d } = w;
  const L = c.ledger;
  const b = (name: string, id: bigint) => L.balanceOf(escrow[name], id);
  const at = `[${label}]`;

  // 1. Currencies are fully backed.
  const [, sendHeld] = await L.ledgerSendToken();
  expect(await w.sendToken.balanceOf(d), `${at} $SEND held by the diamond = ledger sendHeld`).to.equal(sendHeld);
  expect(await L.totalSupply(SEND), `${at} ledger SEND supply = $SEND held`).to.equal(sendHeld);
  expect(await L.totalSupply(ETH), `${at} ledger ETH supply <= ETH held`).to.be.lessThanOrEqual(
    await ethers.provider.getBalance(d),
  );

  // 2. The diamond's own ledger account is a transit account only.
  const lp = await c.amm.ammLpTokenId(1n);
  for (const id of [ETH, SEND, lp]) expect(await L.balanceOf(d, id), `${at} diamond's own account holds id ${id}`).to.equal(0n);

  // 3. Every escrow equals its module's counters.
  const pot = await c.heroView.heroPot();
  expect(await b("kingdoms.pot", SEND), `${at} kingdom pot`).to.equal(pot.balance);
  expect(await b("kingdoms.monster", SEND), `${at} monster stakes`).to.equal(await c.monster.monsterStakedSend());
  expect(await b("kingdoms.arena", SEND), `${at} arena stakes`).to.equal(await c.arena.arenaEscrowedSend());
  for (const name of ["kingdoms.equip", "kingdoms.exchange", "farms.nftPool", "farms.nftLoan"]) {
    if (name !== "farms.nftPool" && name !== "farms.nftLoan") {
      expect(await b(name, ETH), `${at} ${name} ETH`).to.equal(0n);
    }
    expect(await b(name, SEND), `${at} ${name} SEND`).to.equal(0n);
  }
  for (const t of [ETH, SEND]) {
    const [reserves, held] = await c.ammView.ammAccounted(t);
    expect(held, `${at} amm reserves of ${t}`).to.equal(reserves);
  }
  if ((await c.ammView.ammPoolCount()) > 0n) {
    expect(await b("farms.amm.dead", lp), `${at} amm dead LP`).to.equal(1000n);
  }
  expect(await b("farms.twap", ETH), `${at} twap fees`).to.equal((await c.twap.twapConfig()).accumulatedFees);
  expect(await b("farms.referral", ETH), `${at} referral pending`).to.equal(
    (await c.referral.referralConfig()).totalPendingETH,
  );
  const rev = await c.revenue.revenueStats();
  expect(await b("farms.revenue", ETH), `${at} revenue inbox + unclaimed`).to.equal(rev.inbox + rev.unclaimed);
  const pol = await c.pol.polState();
  expect(await b("farms.pol", ETH), `${at} pol eth`).to.equal(pol.ethHeld);
  expect(await b("farms.pol", SEND), `${at} pol send`).to.equal(pol.sendHeld);
  expect(await b("farms.pol", lp), `${at} pol lp`).to.equal(pol.lpHeld);
  const fr = await c.routerAdmin.feeRouterStats();
  expect(await b("farms.feeRouter", ETH), `${at} fee router eth`).to.equal(fr.accumulatedETHFees);
  expect(await b("farms.feeRouter", SEND), `${at} fee router send`).to.equal(fr.accumulatedSendFees);
  const ss = await c.stakingView.stakeStats();
  expect(await b("farms.staking", SEND), `${at} staking principal + pot + reserved`).to.equal(
    ss.totalStaked + ss.rewardPot + ss.rewardsReserved,
  );
  const fc = await c.farmView.farmConfig();
  expect(await b("farms.farm", SEND), `${at} farm reserve`).to.equal(fc.rewardReserve);
  let farmLp = 0n;
  for (const f of await c.farmView.farmList()) farmLp += f.totalStaked;
  expect(await b("farms.farm", lp), `${at} farm LP`).to.equal(farmLp);
  for (const t of [ETH, SEND]) {
    expect(await b("farms.bribe", t), `${at} bribe held ${t}`).to.equal(await c.bribeView.bribeHeld(t));
  }
  const gp = await c.grantView.grantPot();
  expect(await b("farms.grant", ETH), `${at} grant pot eth`).to.equal(gp.eth);
  expect(await b("farms.grant", SEND), `${at} grant pot send + held deposits`).to.equal(gp.send + gp.heldDeposits);
  const bs = await c.bountyView.bountyStats();
  expect(await b("farms.bounty", ETH), `${at} bounty eth`).to.equal(bs.escrowedEth);
  expect(await b("farms.bounty", SEND), `${at} bounty send`).to.equal(bs.escrowedSend);
  const de = await c.dropView.dropEscrow();
  expect(await b("farms.drop", ETH), `${at} drop eth`).to.equal(de.escrowedEth);
  expect(await b("farms.drop", SEND), `${at} drop send`).to.equal(de.escrowedSend);
  const ps = await c.premiumView.premiumStats();
  expect(await b("farms.premium", ETH), `${at} premium eth`).to.equal(ps.escrowEth + ps.earnedEth);
  expect(await b("farms.premium", SEND), `${at} premium send`).to.equal(ps.escrowSend + ps.earnedSend);
  const cf = await c.curveView.curveFees();
  expect(await b("farms.curve", ETH), `${at} curve eth`).to.equal(cf.escrowEth);
  expect(await b("farms.curve", SEND), `${at} curve send`).to.equal(cf.escrowSend);
  expect(await b("farms.ladder", SEND), `${at} ladder held`).to.equal(await c.ladderView.ladderHeld());
  expect(await b("farms.nftPool", ETH), `${at} nft pool eth`).to.equal(await c.nftPoolView.nftPoolEthHeld());
  expect(await b("farms.nftLoan", ETH), `${at} nft loan eth`).to.equal((await c.nftLoanView.nftLoanConfig()).ethHeld);

  // 4. Only the two currencies and known item kinds, and value is conserved.
  const events = await L.queryFilter(L.filters.Transfer(), 0, "latest");
  const holders = new Set<string>();
  const ids = new Set<bigint>();
  let inSend = 0n;
  let outSend = 0n;
  let inEth = 0n;
  let outEth = 0n;
  for (const e of events) {
    const { sender: from, receiver: to, id, amount } = e.args as unknown as {
      sender: string;
      receiver: string;
      id: bigint;
      amount: bigint;
    };
    ids.add(id);
    if (to !== ethers.ZeroAddress) holders.add(to);
    if (id === SEND && from === ethers.ZeroAddress) inSend += amount;
    if (id === SEND && to === ethers.ZeroAddress) outSend += amount;
    if (id === ETH && from === ethers.ZeroAddress) inEth += amount;
    if (id === ETH && to === ethers.ZeroAddress) outEth += amount;
  }
  for (const id of ids) {
    const k = kindOf(id);
    expect([0, 1, 2, 3, 4, 5, 6, 8], `${at} id ${id} has an unknown kind`).to.include(k);
    if (k === KIND.FUNGIBLE) expect([ETH, SEND], `${at} kind-0 id ${id} is not a currency`).to.include(id);
    if (k === KIND.LP) expect(id, `${at} only the SEND/ETH pool has LP`).to.equal(lp);
    if ([KIND.STAKE, KIND.HERO, KIND.GEAR, KIND.DROP].includes(k as never)) {
      expect(await L.totalSupply(id), `${at} unique id ${id} supply`).to.be.lessThanOrEqual(1n);
    }
  }
  let sumSend = 0n;
  let sumEth = 0n;
  for (const h of holders) {
    sumSend += await L.balanceOf(h, SEND);
    sumEth += await L.balanceOf(h, ETH);
  }
  expect(sumSend, `${at} Σ SEND balances = supply`).to.equal(await L.totalSupply(SEND));
  expect(sumEth, `${at} Σ ETH balances = supply`).to.equal(await L.totalSupply(ETH));
  expect(inSend - outSend, `${at} SEND in - out = supply`).to.equal(await L.totalSupply(SEND));
  expect(inEth - outEth, `${at} ETH in - out = supply`).to.equal(await L.totalSupply(ETH));
  return { holders, ids };
}

describe("world play: the whole world, story by story", function () {
  this.timeout(600_000);
  let w: World;
  /** The revenue epoch of story 7 whose remainder story 12 rolls over. */
  let unclaimedEpoch = 0n;

  before(async function () {
    w = await deployPlayedWorld();
    await checkWorld(w, "deploy");
  });

  after(async function () {
    await collectSendPower(w);
  });

  it("1. players deposit $SEND and ETH into the ledger and move them between each other", async function () {
    const { c, owner, alice, bob, players } = w;
    // The owner is fee-exempt; a player's deposit pays the token's 1% fee.
    expect(await depositSend(w, owner, send(3_000_000_000))).to.equal(send(3_000_000_000));
    for (const p of players) {
      expect(await depositSend(w, p, send(450_000_000))).to.equal(afterFee(send(450_000_000)));
      await tx(c.ledger.connect(p).ledgerDepositEth({ value: eth("200") }));
    }
    await tx(c.ledger.connect(owner).ledgerDepositEth({ value: eth("500") }));
    // A plain ledger transfer and an allowance spend.
    await tx(c.ledger.connect(alice).transfer(bob.address, SEND, send(1)));
    await tx(c.ledger.connect(bob).approve(alice.address, SEND, send(1)));
    await tx(c.ledger.connect(alice).transferFrom(bob.address, alice.address, SEND, send(1)));
    expect(await bal(w, alice.address, SEND)).to.equal(afterFee(send(450_000_000)));
    expect(await bal(w, bob.address, SEND)).to.equal(afterFee(send(450_000_000)));
    // The deposit credits what really arrived and nothing more; the fee stays with the token.
    const [token, held] = await c.ledger.ledgerSendToken();
    expect(token).to.equal(await w.sendToken.getAddress());
    expect(held).to.equal(send(3_000_000_000) + 8n * afterFee(send(450_000_000)));
    expect(await w.sendToken.balanceOf(await w.sendToken.getAddress())).to.equal(8n * (send(450_000_000) - afterFee(send(450_000_000))));
    await checkWorld(w, "deposits");
  });
  it("2. players lock SEND in veSEND staking, one of them with a Kingdoms hero, and positions change hands", async function () {
    const { c, owner, alice, bob, carol, dave, erin, frank, grace, heidi } = w;
    await tx(c.stakingAdmin.connect(owner).stakeNotifyReward(send(5_000_000)));

    await tx(c.staking.connect(alice).stakeLock(send(500_000), 4 * YEAR));
    await tx(c.staking.connect(bob).stakeLock(send(500_000), 2 * YEAR));
    // Carol mints a hero in the Kingdom and deposits it for the +0.5x boost.
    await tx(c.hero.connect(carol).heroMint("Carolus", false, 1, carol.address));
    const carolHero = await c.heroView.heroCount();
    await tx(c.staking.connect(carol).stakeLockWithHero(send(500_000), YEAR, carolHero));
    await tx(c.staking.connect(dave).stakeLock(send(300_000), 4 * YEAR));
    await tx(c.staking.connect(dave).stakeLock(send(100_000), YEAR));
    await tx(c.staking.connect(erin).stakeLock(send(200_000), 3 * YEAR));
    await tx(c.staking.connect(frank).stakeLock(send(50_000), 4 * YEAR));
    await tx(c.staking.connect(grace).stakeLock(send(20_000), 4 * YEAR));

    const v = c.stakingView;
    expect(await v.stakeVotingPower(alice.address)).to.equal(send(2_000_000));
    const carolPos = await v.stakePosition(3n);
    expect(carolPos.heroId).to.equal(carolHero);
    expect(carolPos.boostBps).to.equal((await v.stakeCalculateBoost(YEAR)) + 5000n);
    expect(await v.stakeVotingPower(carol.address)).to.equal(carolPos.boostedAmount);
    // The hero sits in the staking escrow, idle, out of Carol's hands.
    expect(await c.heroView.heroOwnerOf(carolHero)).to.equal(w.escrow["farms.staking"]);
    await expect(c.quest.connect(carol).questStartGold(carolHero, 1n)).to.be.revertedWithCustomError(c.quest, "KdNotHeroOwner");

    // A day of rewards, paid from the funded pot.
    await time.increase(DAY);
    const pending = await v.stakePending(1n);
    expect(pending).to.be.greaterThan(0n);
    const before = await bal(w, alice.address, SEND);
    await tx(c.staking.connect(alice).stakeClaim(1n));
    expect((await bal(w, alice.address, SEND)) - before).to.be.closeTo(pending, send(10));

    // Dave sells his one-year position to Heidi with a plain ledger transfer;
    // Heidi adopts it and the voting power moves with it.
    const daveSmall = 5n;
    const powerSmall = (await v.stakePosition(daveSmall)).boostedAmount;
    const davePower = await v.stakeVotingPower(dave.address);
    const smallId = await v.stakeLedgerId(daveSmall);
    await tx(c.ledger.connect(dave).transfer(heidi.address, smallId, 1n));
    // The ledger stamps when a unique id changes hands (a mint is not a move),
    // and unique ids move in amounts of exactly 1.
    expect(await c.ledger.ledgerMovedAt(smallId)).to.equal(BigInt(await time.latest()));
    expect(await c.ledger.ledgerMovedAt(await v.stakeLedgerId(1n))).to.equal(0n);
    await expect(c.ledger.connect(dave).transfer(heidi.address, smallId, 0n)).to.be.revertedWithCustomError(
      c.ledger,
      "LedgerUniqueAmount",
    );
    expect(await v.stakeVotingPower(dave.address)).to.equal(davePower - powerSmall);
    expect(await v.stakeVotingPower(heidi.address)).to.equal(0n);
    await tx(c.staking.connect(heidi).stakeSync(daveSmall));
    expect(await v.stakeVotingPower(heidi.address)).to.equal(powerSmall);

    // Total power equals the sum of every holder's power.
    let sum = 0n;
    for (const p of [alice, bob, carol, dave, erin, frank, grace, heidi]) sum += await v.stakeVotingPower(p.address);
    expect(await v.stakeTotalVotingPower()).to.equal(sum);
    await checkWorld(w, "staking");
  });

  it("3. the SEND/ETH pool opens, the TWAP is fed, swaps pay the router fee to referrers, stakers, POL and the treasury", async function () {
    const { c, owner, alice, bob, carol, erin, heidi, treasury } = w;
    const MAX = ethers.MaxUint256;
    // The owner opens the one market; Alice joins as an LP.
    await tx(c.amm.connect(owner).ammAddLiquidity(SEND, ETH, send(1_000_000_000), eth("100"), 0n, 0n, owner.address, NO_DEADLINE));
    const poolId = await c.amm.ammPoolOf(SEND, ETH);
    expect(poolId).to.equal(1n);
    const lp = await c.amm.ammLpTokenId(poolId);
    await tx(c.amm.connect(alice).ammAddLiquidity(SEND, ETH, send(100_000_000), eth("10"), 0n, 0n, alice.address, NO_DEADLINE));
    expect(await bal(w, alice.address, lp)).to.be.greaterThan(0n);

    // Referrals: Heidi names Alice (2,000,000 veSEND), Erin names Heidi.
    await tx(c.referral.connect(heidi).referralSet(alice.address));
    await tx(c.referral.connect(erin).referralSet(heidi.address));
    expect((await c.referral.referralInfo(alice.address)).qualified).to.equal(true);

    // The owner bootstraps the oracle; trades happen between observations.
    const fee = (await c.twap.twapConfig()).updateFee;
    await tx(c.twap.connect(owner).twapUpdate(poolId, { value: fee }));
    const [quoted, quotedFee] = await c.router.feeRouterQuote([ETH, SEND], eth("10"));
    await tx(c.router.connect(heidi).feeRouterSwap([ETH, SEND], eth("10"), quoted, heidi.address, 50n));
    expect(quotedFee).to.equal(eth("0.05"));
    // 20% of Heidi's fee goes to Alice, the rest stays in the router.
    expect((await c.referral.referralInfo(alice.address)).pending).to.equal(eth("0.01"));
    await time.increase(15 * 60);
    await tx(c.twap.connect(owner).twapUpdate(poolId, { value: fee }));
    const sellQuote = await c.router.feeRouterQuote([SEND, ETH], send(50_000_000));
    await tx(c.router.connect(erin).feeRouterSwap([SEND, ETH], send(50_000_000), sellQuote[0], erin.address, 50n));
    expect((await c.referral.referralInfo(heidi.address)).pending).to.equal((sellQuote[1] * 2000n) / 10_000n);
    await tx(c.amm.connect(bob).ammSwapExactIn([ETH, SEND], eth("3"), 0n, bob.address, NO_DEADLINE));
    await time.increase(15 * 60);
    await tx(c.twap.connect(owner).twapUpdate(poolId, { value: fee }));
    await tx(c.router.connect(carol).feeRouterSwap([ETH, SEND], eth("20"), 0n, carol.address, 50n));
    await tx(c.amm.connect(bob).ammSwapExactOut([SEND, ETH], eth("1"), MAX, bob.address, NO_DEADLINE));
    await time.increase(15 * 60);
    await tx(c.twap.connect(owner).twapUpdate(poolId, { value: fee })); // observation 4: the first baseline
    for (let i = 0; i < 3; i++) {
      await time.increase(15 * 60);
      await tx(c.twap.connect(bob).twapUpdate(poolId, { value: fee })); // keepers from here on
    }
    // The 30-minute TWAP answers and agrees with spot (no trades since the baseline).
    const twapOut = await c.twap.twapConsult(poolId, SEND, send(1_000_000), 30 * 60);
    const spotOut = await c.amm.ammQuoteExactIn([SEND, ETH], send(1_000_000));
    expect(twapOut).to.be.greaterThan(spotOut); // spot pays the 0.3% fee and price impact
    expect(twapOut - spotOut).to.be.lessThan(twapOut / 100n);

    // Route 70% to stakers, 25% to POL, 5% to the treasury.
    await tx(c.routerAdmin.connect(owner).feeRouterSetSplit(7000n, 2500n));
    const statsBefore = await c.routerAdmin.feeRouterStats();
    const treasuryBefore = await bal(w, treasury.address, ETH);
    await tx(c.router.connect(carol).feeRouterDistribute());
    const acc = statsBefore.accumulatedETHFees;
    expect((await c.revenue.revenueStats()).inbox).to.equal((acc * 7000n) / 10_000n);
    expect((await c.pol.polState()).ethHeld).to.equal((acc * 2500n) / 10_000n);
    expect((await bal(w, treasury.address, ETH)) - treasuryBefore).to.equal(
      acc - (acc * 7000n) / 10_000n - (acc * 2500n) / 10_000n,
    );

    // POL turns its ETH into liquidity while spot sits on the TWAP (a quiet pool).
    await tx(c.pol.connect(owner).polDeposit(eth("2")));
    await time.increase(15 * 60);
    await tx(c.twap.connect(bob).twapUpdate(poolId, { value: fee }));
    await tx(c.pol.connect(owner).polAccumulate(0n, 0n, 0n));
    const pol = await c.pol.polState();
    expect(pol.lpHeld).to.be.greaterThan(0n);

    // Fees in SEND: someone gifts them, a keeper sells them at the TWAP floor,
    // at most 1% of the pool's SEND reserve per call (the rest waits).
    await tx(c.router.connect(alice).feeRouterDepositFees(SEND, send(15_000_000)));
    const ethFeesBefore = (await c.routerAdmin.feeRouterStats()).accumulatedETHFees;
    const [, , , sendReserve] = await c.amm.ammReserves(poolId);
    const preview = await c.routerAdmin.feeRouterConvertPreview();
    expect(preview.sendAmount).to.equal(sendReserve / 100n);
    await tx(c.router.connect(bob).feeRouterConvertSendFees(0n));
    expect((await c.routerAdmin.feeRouterStats()).accumulatedETHFees).to.be.greaterThan(ethFeesBefore);
    expect((await c.routerAdmin.feeRouterStats()).accumulatedSendFees).to.equal(send(15_000_000) - preview.sendAmount);
    await tx(c.router.connect(carol).feeRouterDistribute());

    // The treasury's 0.05% protocol fee, minted as LP.
    await tx(c.ammAdmin.connect(bob).ammHarvest(poolId));
    expect(await bal(w, treasury.address, lp)).to.be.greaterThan(0n);
    await checkWorld(w, "amm");
  });

  it("4. farms open on the pool's LP, veSEND votes the gauges openly and by commit-reveal, bribes pay the revealers, emission follows the vote", async function () {
    const { c, owner, alice, bob, carol, dave, erin, frank, grace, heidi, treasury } = w;
    const lp = await c.amm.ammLpTokenId(1n);
    // Three farms (gauges) on the one LP, sharing one owner-funded stream.
    for (let i = 0; i < 3; i++) await tx(c.farmAdmin.connect(owner).farmAdd(lp, 100n));
    await tx(c.farmAdmin.connect(owner).farmNotifyReward(send(3_000_000), WEEK));
    const ownerLp = await bal(w, owner.address, lp);
    const aliceLp = await bal(w, alice.address, lp);
    await tx(c.farm.connect(owner).farmStake(1n, ownerLp / 2n));
    await tx(c.farm.connect(owner).farmStake(2n, ownerLp / 4n));
    await tx(c.farm.connect(alice).farmStake(2n, aliceLp / 2n));
    await tx(c.farm.connect(alice).farmStake(3n, aliceLp / 2n));
    // Alice's 4-year lock boosts her LP 4x; the owner has no lock (1x).
    expect((await c.farmView.farmStakeOf(2n, alice.address)).boostBps).to.equal(40_000n);
    expect((await c.farmView.farmStakeOf(2n, owner.address)).boostBps).to.equal(10_000n);

    // Power for a vote is read one second before its epoch, so the locks of
    // story 2 vote from epoch 1 on.
    const e1 = (await c.gaugeView.gaugeCurrentEpoch()) + 1n;
    const start1 = await c.gaugeView.gaugeEpochStart(e1);
    await time.increaseTo(start1 + 3600n);
    expect(await c.gaugeView.gaugeCurrentEpoch()).to.equal(e1);

    // Bribes for this epoch: SEND on gauge 2, ETH on gauge 3, SEND on gauge 1.
    const bribeFee = (await c.bribeView.bribeConfig()).feeBps;
    await tx(c.bribe.connect(frank).bribeDeposit(2n, e1, SEND, send(1_000_000), 300n));
    await tx(c.bribe.connect(grace).bribeDeposit(3n, e1, ETH, eth("1"), 300n, { value: eth("1") }));
    await tx(c.bribe.connect(heidi).bribeDeposit(1n, e1, SEND, send(5_000_000), 300n));
    expect(await bal(w, treasury.address, SEND)).to.be.greaterThanOrEqual((send(1_500_000) * bribeFee) / 10_000n);

    // Open votes: Alice and Bob. Hidden votes: Carol, Dave, Erin and Heidi,
    // who also put the bribe on gauge 1.
    await tx(c.gauge.connect(alice).gaugeVote(1n, [1n, 2n, 3n], [5000n, 3000n, 2000n]));
    await tx(c.gauge.connect(bob).gaugeVote(2n, [1n, 2n], [5000n, 5000n]));
    const hidden = [
      { who: carol, pos: 3n, gauges: [2n, 3n], weights: [5000n, 5000n], salt: ethers.id("carol") },
      { who: dave, pos: 4n, gauges: [1n, 2n], weights: [5000n, 5000n], salt: ethers.id("dave") },
      { who: erin, pos: 6n, gauges: [1n, 2n, 3n], weights: [2000n, 3000n, 5000n], salt: ethers.id("erin") },
    ];
    const heidiVote = { who: heidi, pos: 5n, gauges: [1n, 3n], weights: [5000n, 5000n], salt: ethers.id("heidi") };
    for (const h of [...hidden, heidiVote]) {
      const commitment = await c.gaugeView.gaugeComputeCommitment(h.who.address, h.pos, h.gauges, h.weights, h.salt, e1);
      await tx(c.gauge.connect(h.who).gaugeCommit(h.pos, commitment));
    }
    // A second vote from the same address or position is refused.
    await expect(c.gauge.connect(alice).gaugeVote(1n, [1n, 2n], [5000n, 5000n])).to.be.revertedWithCustomError(
      c.gauge,
      "GaugeAlreadyVotedThisEpoch",
    );

    // Reveals open in the epoch's last 24 hours.
    await time.increaseTo(start1 + BigInt(WEEK - DAY) + 60n);
    for (const h of [...hidden, heidiVote]) await tx(c.gauge.connect(h.who).gaugeReveal(h.pos, h.gauges, h.weights, h.salt));
    expect(await c.gaugeView.gaugeQuorumMet(e1)).to.equal(true);
    const rel = [1n, 2n, 3n].map((g) => c.gaugeView.gaugeRelativeWeightAt(g, e1));
    const shares = await Promise.all(rel);
    expect(shares.reduce((a, b) => a + b, 0n)).to.be.lessThanOrEqual(10_000n);
    for (const s of shares) expect(s).to.be.lessThanOrEqual(5_000n);

    // Bribes open once the epoch's reveals are over; open voters get nothing.
    const start2 = await c.gaugeView.gaugeEpochStart(e1 + 1n);
    await time.increaseTo(start2 + 600n);
    await expect(c.bribe.connect(alice).bribeClaim(e1, 2n)).to.be.revertedWithCustomError(c.bribe, "BribeNothingToClaim");
    const potSend2 = (await c.bribeView.bribePot(e1, 2n)).amounts[0];
    const revealed2 = await c.gaugeView.gaugeRevealedWeightAt(2n, e1);
    let paid2 = 0n;
    for (const h of hidden) {
      const mine = await c.gaugeView.gaugeVotesOf(h.who.address, e1, 2n);
      const before = await bal(w, h.who.address, SEND);
      await tx(c.bribe.connect(h.who).bribeClaim(e1, 2n));
      const got = (await bal(w, h.who.address, SEND)) - before;
      expect(got).to.equal((potSend2 * mine) / revealed2);
      paid2 += got;
    }
    expect(paid2).to.be.lessThanOrEqual(potSend2);
    // Carol, Erin and Heidi share Grace's ETH on gauge 3; Dave and Erin
    // Heidi's SEND on gauge 1, pro rata over every revealed vote on it.
    for (const h of [hidden[0], hidden[2], heidiVote]) await tx(c.bribe.connect(h.who).bribeClaim(e1, 3n));
    const pot1 = (await c.bribeView.bribePot(e1, 1n)).amounts[0];
    const revealed1 = await c.gaugeView.gaugeRevealedWeightAt(1n, e1);
    for (const h of [hidden[1], hidden[2]]) {
      const before = await bal(w, h.who.address, SEND);
      await tx(c.bribe.connect(h.who).bribeClaim(e1, 1n));
      const mine = await c.gaugeView.gaugeVotesOf(h.who.address, e1, 1n);
      expect((await bal(w, h.who.address, SEND)) - before).to.equal((pot1 * mine) / revealed1);
    }
    await expect(c.bribe.connect(dave).bribeClaim(e1, 1n)).to.be.revertedWithCustomError(c.bribe, "BribeNothingToClaim");
    // Heidi cannot claim her own bribe, but takes back her own vote share of it.
    await expect(c.bribe.connect(heidi).bribeClaim(e1, 1n)).to.be.revertedWithCustomError(c.bribe, "BribeSelfBribe");
    const heidiShare = (pot1 * (await c.gaugeView.gaugeVotesOf(heidi.address, e1, 1n))) / revealed1;
    expect(heidiShare).to.be.greaterThan(0n);
    expect(await c.bribeView.bribeRefundable(e1, 1n, SEND, heidi.address)).to.equal(heidiShare);
    const h0 = await bal(w, heidi.address, SEND);
    await tx(c.bribe.connect(heidi).bribeRefund(e1, 1n, SEND));
    expect((await bal(w, heidi.address, SEND)) - h0).to.equal(heidiShare);
    await expect(c.bribe.connect(heidi).bribeRefund(e1, 1n, SEND)).to.be.revert(ethers);
    expect(await c.bribeView.bribeRefundable(e1, 1n, SEND, heidi.address)).to.equal(0n);

    // Emission epoch 2 follows epoch 1's final vote: a new week of SEND is
    // streamed and each farm takes exactly its gauge share of it.
    const [share1, fromGauge] = await c.farmView.farmShareAt(1n, start2 + 600n);
    expect(fromGauge).to.equal(true);
    expect(share1).to.equal(shares[0]);
    await tx(c.farmAdmin.connect(owner).farmNotifyReward(send(2_000_000), WEEK));
    const rate = (await c.farmView.farmConfig()).rewardRate;
    await tx(c.farm.farmUpdateAll());
    const t0 = BigInt(await time.latest());
    const emitted0 = (await c.farmView.farmList()).map((f) => f.emitted);
    await time.increase(DAY);
    await tx(c.farm.farmUpdateAll());
    const t1 = BigInt(await time.latest());
    const emitted1 = (await c.farmView.farmList()).map((f) => f.emitted);
    for (let i = 0; i < 3; i++) {
      const expected = (rate * (t1 - t0) * shares[i]) / 10_000n;
      expect(emitted1[i] - emitted0[i], `farm ${i + 1} emission`).to.be.closeTo(expected, expected / 1_000_000n + 10n);
    }

    // Farmers claim across the epochs; nobody is paid more than was streamed.
    await time.increase(2 * DAY);
    let claimed = 0n;
    for (const [who, farmId] of [
      [owner, 1n],
      [owner, 2n],
      [alice, 2n],
      [alice, 3n],
    ] as const) {
      const before = await bal(w, who.address, SEND);
      await tx(c.farm.connect(who).farmClaim(farmId));
      claimed += (await bal(w, who.address, SEND)) - before;
    }
    expect(claimed).to.be.greaterThan(0n);
    expect(claimed).to.be.lessThanOrEqual(send(5_000_000));
    let emitted = 0n;
    for (const f of await c.farmView.farmList()) emitted += f.emitted;
    expect(emitted).to.be.lessThanOrEqual(send(5_000_000));
    await checkWorld(w, "farms, gauges, bribes");
  });

  it("5. swap fees become a revenue epoch that veSEND holders claim by their real staking power; referrers claim their share", async function () {
    const { c, owner, alice, bob, carol, dave, erin, frank, grace, heidi } = w;
    const stakers = [alice, bob, carol, dave, erin, frank, grace, heidi];
    // More fee-paying swaps, then a LockerClaimer-style deposit to pass 1 ETH.
    await tx(c.router.connect(heidi).feeRouterSwap([ETH, SEND], eth("5"), 0n, heidi.address, 50n));
    await tx(c.router.connect(dave).feeRouterSwap([ETH, SEND], eth("5"), 0n, dave.address, 50n));
    await tx(c.router.connect(dave).feeRouterDistribute());
    await tx(c.revenue.connect(owner).revenueDeposit(eth("3"), { value: eth("3") }));
    const inbox = (await c.revenue.revenueStats()).inbox;
    expect(inbox).to.be.greaterThan(eth("3"));
    await tx(c.revenue.connect(frank).revenueDistribute());
    const epoch = await c.revenue.revenueEpochAt(0n);
    expect(epoch.totalETH).to.equal(inbox);
    expect(epoch.totalLocked).to.equal(await c.stakingView.stakeTotalVotingPowerAt(epoch.timestamp));

    // Bob leaves early (25% to the treasury) and still claims the epoch he was in.
    await tx(c.stakingExit.connect(bob).stakeEarlyWithdraw(2n));
    expect(await c.stakingView.stakeVotingPower(bob.address)).to.equal(0n);

    let claimed = 0n;
    for (const p of stakers) {
      const power = await c.stakingView.stakeVotingPowerAt(p.address, epoch.timestamp);
      const expected = (epoch.totalETH * power) / epoch.totalLocked;
      const before = await bal(w, p.address, ETH);
      await tx(c.revenue.connect(p).revenueClaim()); // pays 0 to a holder without power
      const got = (await bal(w, p.address, ETH)) - before;
      expect(got, `revenue of ${p.address}`).to.equal(expected);
      claimed += got;
    }
    expect(claimed).to.be.lessThanOrEqual(epoch.totalETH);
    expect(epoch.totalETH - claimed).to.be.lessThan(10n); // only rounding dust stays
    await expect(c.revenue.connect(alice).revenueClaim()).to.be.revertedWithCustomError(c.revenue, "RevenueNothingToClaim");

    // Referrers claim a week after their first referral.
    const aliceRef = (await c.referral.referralInfo(alice.address)).pending;
    const before = await bal(w, alice.address, ETH);
    await tx(c.referral.connect(alice).referralClaim());
    expect((await bal(w, alice.address, ETH)) - before).to.equal(aliceRef);
    await tx(c.referral.connect(heidi).referralClaim());
    await checkWorld(w, "revenue");
  });

  it("6. veSEND votes a milestone grant through to execution, then a meme bounty is posted, entered, voted and paid", async function () {
    const { c, owner, alice, carol, dave, erin, frank, grace, heidi, treasury } = w;
    // The community pot.
    await tx(c.grant.connect(owner).grantFund(eth("10"), send(2_000_000)));
    await tx(c.grant.connect(erin).grantFund(eth("2"), 0n));
    const pot = await c.grantView.grantPot();
    expect(pot.eth).to.equal(eth("12"));

    // Frank (200,000 veSEND) proposes a two-milestone grant to Heidi.
    const fee = (await c.grantView.grantConfig()).proposalFee;
    const tBefore = await bal(w, treasury.address, SEND);
    const plan = [
      { eth: eth("1"), send: send(200_000), releaseAfter: 0n },
      { eth: eth("2"), send: send(300_000), releaseAfter: BigInt(30 * DAY) },
    ];
    await tx(c.grant.connect(frank).grantPropose(heidi.address, "Sendy plushies for the whole chain", plan));
    expect((await bal(w, treasury.address, SEND)) - tBefore).to.equal(fee / 2n);
    const id = (await c.grantView.grantStats()).proposals - 1n;
    const g0 = await c.grantView.grantAt(id);
    expect(g0.snapshotTotalPower).to.equal(await c.stakingView.stakeTotalVotingPowerAt(g0.snapshotTimestamp));

    // The meme bounty runs alongside: Grace posts 2 ETH.
    const now = BigInt(await time.latest());
    await tx(c.bounty.connect(grace).bountyCreate("Best Sendy meme", now + BigInt(10 * DAY), ETH, eth("2")));
    const bountyId = 0n;

    // A day later votes open. The proposer cannot vote, power is min(snapshot, live).
    await time.increase(DAY + 60);
    await expect(c.grant.connect(frank).grantVote(id, true)).to.be.revertedWithCustomError(c.grant, "GrantProposerCannotVote");
    for (const v of [alice, carol, dave]) await tx(c.grant.connect(v).grantVote(id, true));
    await tx(c.grant.connect(erin).grantVote(id, false));
    const g1 = await c.grantView.grantAt(id);
    expect(g1.votesFor).to.equal(
      (await c.stakingView.stakeVotingPower(alice.address)) +
        (await c.stakingView.stakeVotingPower(carol.address)) +
        (await c.stakingView.stakeVotingPower(dave.address)),
    );

    // Bounty entries and votes.
    await tx(c.bounty.connect(heidi).bountySubmit(bountyId, "ipfs://sendy-in-a-rocket"));
    await tx(c.bounty.connect(frank).bountySubmit(bountyId, "ipfs://sendy-at-the-beach"));
    for (const v of [alice, carol, dave]) await tx(c.bounty.connect(v).bountyVote(bountyId, 0n));
    await tx(c.bounty.connect(erin).bountyVote(bountyId, 1n));
    await expect(c.bounty.connect(grace).bountyVote(bountyId, 0n)).to.be.revertedWithCustomError(c.bounty, "BountyCreatorCannotVote");

    // The grant passes and pays its first milestone.
    await time.increase(7 * DAY);
    await tx(c.grant.connect(grace).grantFinalize(id));
    expect((await c.grantView.grantAt(id)).status).to.equal(1n); // Approved
    await time.increase(3 * DAY);
    const h0 = { eth: await bal(w, heidi.address, ETH), send: await bal(w, heidi.address, SEND) };
    await tx(c.grantPay.connect(carol).grantRelease(id));
    expect((await bal(w, heidi.address, ETH)) - h0.eth).to.equal(eth("1"));
    expect((await bal(w, heidi.address, SEND)) - h0.send).to.equal(send(200_000));

    // The bounty: Grace completes after the dispute period; Heidi's entry won.
    const b = await c.bountyView.bountyAt(bountyId);
    await time.increaseTo(b.deadline + BigInt(2 * DAY) + 1n);
    const hEth = await bal(w, heidi.address, ETH);
    await tx(c.bounty.connect(grace).bountyComplete(bountyId));
    expect((await bal(w, heidi.address, ETH)) - hEth).to.equal(eth("2"));

    // The second milestone, then the grant is executed and Frank's held half comes back.
    const g2 = await c.grantView.grantAt(id);
    await time.increaseTo(g2.deadline + BigInt(30 * DAY + 3 * DAY) + 1n);
    const fSend = await bal(w, frank.address, SEND);
    await tx(c.grantPay.connect(erin).grantRelease(id));
    const g3 = await c.grantView.grantAt(id);
    expect(g3.status).to.equal(3n); // Executed
    expect((await bal(w, frank.address, SEND)) - fSend).to.equal(fee - fee / 2n);
    expect((await c.grantView.grantPot()).eth).to.equal(eth("9"));
    await checkWorld(w, "grant and bounty");
  });

  it("7. positions change hands by plain transfer: revenue follows the voting record, the old holder's until stakeSync, and a dropped record's share waits for the yearly roll-over", async function () {
    const { c, owner, alice, bob, carol, dave, erin, frank, grace, heidi } = w;
    const v = c.stakingView;
    const everyone = [alice, bob, carol, dave, erin, frank, grace, heidi];
    const cut = async (amount: bigint) => {
      await time.increase(4 * 3600 + 1);
      await tx(c.revenue.connect(owner).revenueDeposit(amount, { value: amount }));
      await tx(c.revenue.connect(owner).revenueDistribute());
      return (await c.revenue.revenueEpochCount()) - 1n;
    };
    /** Everyone claims the new epoch; returns what each one got. */
    const claimAll = async () => {
      const got = new Map<string, bigint>();
      for (const p of everyone) {
        const before = await bal(w, p.address, ETH);
        await tx(c.revenue.connect(p).revenueClaim());
        got.set(p.address, (await bal(w, p.address, ETH)) - before);
      }
      return got;
    };
    const shareOf = async (epoch: bigint, who: string) => {
      const e = await c.revenue.revenueEpochAt(epoch);
      return (e.totalETH * (await v.stakeVotingPowerAt(who, e.timestamp))) / e.totalLocked;
    };

    // Erin sells her 3-year position to Frank with a plain ledger transfer.
    // Until someone syncs it, its power stays on Erin's voting record
    // (documented: staking history follows the record, revenue reads history).
    const erinPos = 6n;
    const erinWeight = (await v.stakePosition(erinPos)).boostedAmount;
    await tx(c.ledger.connect(erin).transfer(frank.address, await v.stakeLedgerId(erinPos), 1n));
    expect(await v.stakeVotingPower(erin.address)).to.equal(0n); // live power follows the ledger
    const a = await cut(eth("2"));
    const tA = (await c.revenue.revenueEpochAt(a)).timestamp;
    expect(await v.stakeVotingPowerAt(erin.address, tA)).to.equal(erinWeight);
    let got = await claimAll();
    expect(got.get(erin.address), "the old holder collects until the sync").to.equal(await shareOf(a, erin.address));
    expect(got.get(erin.address)).to.be.greaterThan(0n);
    expect(got.get(frank.address)).to.equal(await shareOf(a, frank.address));

    // Frank adopts the position: from the next epoch on he collects its share.
    await tx(c.staking.connect(frank).stakeSync(erinPos));
    const b = await cut(eth("2"));
    got = await claimAll();
    expect(got.get(erin.address)).to.equal(0n);
    const tB = (await c.revenue.revenueEpochAt(b)).timestamp;
    expect(await v.stakeVotingPowerAt(frank.address, tB)).to.equal(await v.stakeVotingPower(frank.address));
    expect(got.get(frank.address)).to.equal(await shareOf(b, frank.address));

    // Heidi gives her position to Alice and Bob drops Heidi's stale record
    // before Alice adopts it: its weight is in the epoch's total but in
    // nobody's claim, so that part of the epoch stays unclaimed.
    const heidiPos = 5n;
    await tx(c.ledger.connect(heidi).transfer(alice.address, await v.stakeLedgerId(heidiPos), 1n));
    await tx(c.staking.connect(bob).stakeSync(heidiPos));
    expect((await v.stakePosition(heidiPos)).votingHolder).to.equal(ethers.ZeroAddress);
    unclaimedEpoch = await cut(eth("2"));
    await claimAll();
    const e = await c.revenue.revenueEpochAt(unclaimedEpoch);
    const orphan = (e.totalETH * (await v.stakePosition(heidiPos)).boostedAmount) / e.totalLocked;
    expect(e.totalETH - e.claimed).to.be.greaterThanOrEqual(orphan);
    await tx(c.staking.connect(alice).stakeSync(heidiPos));
    // The remainder goes back to the inbox 52 weeks after the epoch (story 12).
    await expect(c.revenue.connect(bob).revenueRollOver(unclaimedEpoch)).to.be.revertedWithCustomError(
      c.revenue,
      "RevenueRollOverTooEarly",
    );
    await checkWorld(w, "revenue follows the record");
  });

  it("8. the owner opens a SEND sale curve, players buy and sell, the completing buy waits for a fresh TWAP, then the sale graduates into the real pool", async function () {
    const { c, owner, alice, bob, carol, dave, treasury } = w;
    const lp = await c.amm.ammLpTokenId(1n);
    const saleId = await c.curve.connect(owner).curveOpenSale.staticCall(send(300_000_000));
    await tx(c.curve.connect(owner).curveOpenSale(send(300_000_000)));

    const aBefore = await bal(w, alice.address, SEND);
    await tx(c.curve.connect(alice).curveBuy(saleId, eth("0.5"), 0n));
    const aliceBought = (await bal(w, alice.address, SEND)) - aBefore;
    expect(aliceBought).to.be.greaterThan(0n);
    await tx(c.curve.connect(bob).curveBuy(saleId, eth("0.3"), 0n, { value: eth("0.3") }));
    // Alice sells half back; the curve pays only from the ETH buyers paid in.
    const raised = (await c.curveView.curveAt(saleId)).ethReserve;
    const eBefore = await bal(w, alice.address, ETH);
    await tx(c.curve.connect(alice).curveSell(saleId, aliceBought / 2n, 0n));
    expect((await bal(w, alice.address, ETH)) - eBefore).to.be.lessThan(raised);
    await tx(c.curve.connect(carol).curveBuy(saleId, eth("0.4"), 0n));

    // Not complete yet; the view already says what the pool lacks.
    const before = await c.curveView.curveGraduationStatus(saleId);
    expect(before.complete).to.equal(false);
    expect(before.status).to.equal(GRAD.NoTwap);

    // Dave's buy lifts the raise past 1.5 ETH, but the live pool's 30-minute
    // TWAP has not been fed for weeks, so graduation waits: buys stop, sells
    // stay open.
    expect((await c.curveView.curveQuoteBuy(saleId, eth("1.5"))).wouldGraduate).to.equal(true);
    await expect(c.curve.connect(dave).curveBuy(saleId, eth("1.5"), 0n)).to.emit(c.curve, "CurveGraduationDeferred");
    expect((await c.curveView.curveGraduationStatus(saleId)).status).to.equal(GRAD.NoTwap);
    await expect(c.curve.connect(bob).curveBuy(saleId, eth("0.1"), 0n)).to.be.revertedWithCustomError(c.curve, "CurveComplete");
    await expect(c.curve.connect(bob).curveFinalizeGraduation(saleId)).to.be.revertedWithCustomError(
      c.curve,
      "CurveGraduationBlocked",
    );
    // Keepers bring the oracle back (a dormant observation, then clean ones);
    // with spot on the TWAP anyone finalizes.
    await keepTwap(w, bob, 3);
    const status = await c.curveView.curveGraduationStatus(saleId);
    expect(status.status).to.equal(GRAD.Ready);
    const pool0 = await c.ammView.ammPool(1n);
    const tEth = await bal(w, treasury.address, ETH);
    await tx(c.curve.connect(carol).curveFinalizeGraduation(saleId));
    const sale = await c.curveView.curveAt(saleId);
    expect(sale.graduated).to.equal(true);
    expect(sale.poolId).to.equal(1n);
    // The raised ETH and unsold SEND went into the SEND/ETH pool at its ratio;
    // the LP is burned to the curve's dead account, the rest paid out.
    const pool1 = await c.ammView.ammPool(1n);
    expect(pool1.reserve0 - pool0.reserve0).to.equal(sale.ethToPool);
    expect(pool1.reserve1 - pool0.reserve1).to.equal(sale.sendToPool);
    expect(await bal(w, w.escrow["farms.curve.dead"], lp)).to.equal(sale.lpBurned);
    expect(sale.sendToPool).to.be.greaterThanOrEqual(status.minSendToPool);
    expect(sale.ethToPool).to.be.greaterThanOrEqual(status.minEthToPool);
    expect((await c.curveView.curveGraduationStatus(saleId)).status).to.equal(GRAD.Graduated);
    expect((await bal(w, treasury.address, ETH)) - tEth).to.be.greaterThanOrEqual(sale.leftoverEth);
    await expect(c.curve.connect(bob).curveBuy(saleId, eth("0.1"), 0n)).to.be.revertedWithCustomError(c.curve, "CurveAlreadyGraduated");

    // Fees: half to the opener, half to the treasury (the protocol remainder is only rounding dust).
    const openerFees = (await c.curveView.curveAt(saleId)).openerFees;
    const venue = (await c.curveView.curveFees()).treasuryFees + (await c.curveView.curveFees()).protocolFees;
    expect(openerFees > venue ? openerFees - venue : venue - openerFees, "half and half").to.be.lessThanOrEqual(2n);
    await tx(c.curve.connect(owner).curveClaimOpenerFees(saleId));
    await tx(c.curve.connect(bob).curveSweepVenueFees());
    const fees = await c.curveView.curveFees();
    expect(fees.escrowEth).to.equal(0n);
    expect(fees.escrowSend).to.equal(0n);
    await checkWorld(w, "curve");
  });

  it("9. in the Kingdom heroes are minted, quest, fight monsters and settle arena challenges, buy, craft and wear gear, and change hands on the exchange", async function () {
    const { c, owner, alice, bob, dave, erin, frank, treasury } = w;
    const price = (await c.heroView.heroConfig()).mintPrice;
    await tx(c.hero.connect(owner).heroFundPot(send(100_000_000)));

    const mint = async (who: typeof alice, name: string, cls: number) => {
      await tx(c.hero.connect(who).heroMint(name, true, cls, who.address));
      return c.heroView.heroCount();
    };
    const tEth = await bal(w, treasury.address, ETH);
    const aHero = await mint(alice, "Alicia", 0);
    const bHero = await mint(bob, "Bobbo", 2);
    const dHero = await mint(dave, "Davos", 1);
    const eHero = await mint(erin, "Erina", 0);
    expect((await bal(w, treasury.address, ETH)) - tEth).to.equal(price * 4n);

    // A gold quest pays SEND from the pot, within the hero's daily cap; a gem
    // quest yields a Gem treasure. A run keeps the terms it started with.
    await tx(c.quest.connect(alice).questStartGold(aHero, 1n));
    expect(await c.quest.questGoldStart(aHero, 1n)).to.equal(BigInt(await time.latest()));
    await tx(c.quest.connect(bob).questStartGem(bHero));
    await time.increase(610);
    const cap = await c.heroView.heroDailyCap();
    const aSend = await bal(w, alice.address, SEND);
    await tx(c.quest.connect(alice).questEndGold(aHero, 1n));
    expect((await bal(w, alice.address, SEND)) - aSend).to.equal(send(10_000));
    expect((await c.heroView.heroDailyCapLeft(aHero)).left).to.equal(cap - send(10_000));
    await tx(c.quest.connect(bob).questEndGem(bHero));
    const gem = (await c.quest.questConfig()).gemTreasure;
    const gemId = (await c.treasure.treasureSchema(gem)).ledgerId;
    expect(await bal(w, bob.address, gemId)).to.equal(1n);

    // Monsters: a basic fight, a magic fight with SEND staked for xp (the
    // stake is locked for 7 days), a treasure monster that fills a luck meter.
    await tx(c.monster.connect(alice).monsterFightBasic(aHero, 1n));
    await tx(c.monster.connect(bob).monsterStake(bHero));
    expect(await c.monster.monsterStakedSend()).to.equal(send(1_000_000));
    await tx(c.monster.connect(bob).monsterFightMagic(bHero, 1n));
    expect((await c.heroView.heroGet(bHero)).xp).to.equal(2n + 1n);
    const chief = await c.monster.monsterTreasureAt(1n);
    await tx(c.monster.connect(bob).monsterFightTreasure(bHero, 1n));
    expect(await c.monster.monsterTreasureLuck(bHero, 1n)).to.equal(chief.dropChance);
    await expect(c.monster.connect(bob).monsterUnstake(bHero)).to.be.revertedWithCustomError(c.monster, "MonsterStakeLocked");
    expect(await c.monster.monsterStakeUnlockAt(bHero)).to.be.greaterThan(BigInt(await time.latest()));

    // The arena, in two steps: Dave hosts the Training Pit, Erin challenges
    // (her wager is escrowed too), anyone settles from a later block.
    await tx(c.arena.connect(dave).arenaEnterBasic(dHero, 1n));
    expect(await c.arena.arenaEscrowedSend()).to.equal(send(10_000));
    const sendBefore = (await bal(w, dave.address, SEND)) + (await bal(w, erin.address, SEND));
    await tx(c.arena.connect(erin).arenaFightBasic(eHero, 1n));
    expect(await c.arena.arenaEscrowedSend()).to.equal(send(20_000));
    const challenge = await c.arena.arenaChallengeOf(0n, 1n);
    expect(challenge.pending).to.equal(true);
    expect(challenge.challengerId).to.equal(eHero);
    await expect(c.arena.connect(dave).arenaLeaveBasic(dHero, 1n)).to.be.revertedWithCustomError(c.arena, "ArenaChallengePending");
    await tx(c.arena.connect(frank).arenaSettleBasic(1n));
    const sendAfter = (await bal(w, dave.address, SEND)) + (await bal(w, erin.address, SEND));
    expect(sendAfter - sendBefore).to.equal(send(10_000)); // both wagers left escrow for the winner
    expect(await c.arena.arenaEscrowedSend()).to.equal(0n);
    await tx(c.arena.connect(erin).arenaEnterHill(eHero, 1n));
    await time.increase(600);
    await tx(c.arena.connect(alice).arenaFightHill(aHero, 1n));
    await tx(c.arena.connect(frank).arenaSettleHill(1n));
    const hill = await c.arena.arenaHillAt(1n);
    const hostOwner = await c.heroView.heroOwnerOf(hill.hostId);
    await tx(c.arena.connect(await ethers.getSigner(hostOwner)).arenaLeaveHill(hill.hostId, 1n));
    expect(await c.arena.arenaEscrowedSend()).to.equal(0n);
    // The daily faucet: a freshly minted hero earns at once.
    await tx(c.arena.connect(alice).arenaDailyReward(aHero));
    await expect(c.arena.connect(alice).arenaDailyReward(aHero)).to.be.revertedWithCustomError(c.arena, "ArenaDailyTooSoon");

    // The shop: a Sword, a Helmet, an Armor and potions, all paid into the pot.
    const pot0 = (await c.heroView.heroPot()).balance;
    await tx(c.shop.connect(alice).shopBuy(4n, 1n, ethers.MaxUint256)); // Sword, 60,000 SEND
    await tx(c.shop.connect(alice).shopBuy(1n, 1n, ethers.MaxUint256)); // Helmet, 50,000 SEND
    await tx(c.shop.connect(alice).shopBuy(3n, 1n, ethers.MaxUint256)); // Armor, 80,000 SEND
    await tx(c.shop.connect(alice).shopBuy(9n, 3n, ethers.MaxUint256)); // 3 Health Potions, 30,000 SEND
    expect((await c.heroView.heroPot()).balance - pot0).to.equal(send(220_000));
    const gear = await c.equip.equipGearOf(alice.address);
    const sword = gear.find((g) => g.gear.name === "Sword")!.gear.id;
    const helmet = gear.find((g) => g.gear.name === "Helmet")!.gear.id;
    const armor = gear.find((g) => g.gear.name === "Armor")!.gear.id;
    // Crafting: 15,000 SEND turns the Sword into a Gem Sword (strength 5).
    await tx(c.craft.connect(alice).craftMake(1n, sword, 0n));
    expect((await c.equip.equipGear(sword)).gear.name).to.equal("Gem Sword");
    // Treasures: three Kyber Shards trade up for a Gravity Orb.
    const kyber = await c.treasure.treasureFind("Kyber Shard");
    await tx(c.treasure.connect(owner).treasureMint(alice.address, kyber, 3n));
    await tx(c.treasure.connect(alice).treasureSwap(1n, 1n));
    const orb = await c.treasure.treasureFind("Gravity Orb");
    expect(await bal(w, alice.address, (await c.treasure.treasureSchema(orb)).ledgerId)).to.equal(1n);

    // Gear on: the stats go up and the pieces sit in the armoury escrow.
    // Health gear raises only the maximum; training fills the new room.
    const h0 = await c.heroView.heroGet(aHero);
    await tx(c.equip.connect(alice).equipPutOn(aHero, sword));
    await tx(c.equip.connect(alice).equipPutOn(aHero, helmet));
    await tx(c.equip.connect(alice).equipPutOn(aHero, armor));
    const h1 = await c.heroView.heroGet(aHero);
    expect(h1.strength).to.equal(h0.strength + 5n);
    expect(h1.health).to.equal(h0.health + 3n);
    expect(h1.currentHealth).to.equal(h0.currentHealth);
    expect(await c.ledger.ledgerOwnerOf(makeId(KIND.GEAR, sword))).to.equal(w.escrow["kingdoms.equip"]);
    await tx(c.equip.connect(alice).equipTakeOff(aHero, helmet));
    await tx(c.train.connect(alice).trainStartHealth(aHero));
    await time.increase(60);
    await tx(c.train.connect(alice).trainEndHealth(aHero));
    expect((await c.heroView.heroGet(aHero)).currentHealth).to.be.greaterThan(h1.currentHealth);
    // A potion heals the rest.
    const potion = (await c.equipAdmin.equipItem(1n)).ledgerId;
    expect(await bal(w, alice.address, potion)).to.equal(3n);
    await tx(c.shop.connect(alice).shopUsePotion(aHero, 1n));

    // The exchange: Alice sells her hero, sword and all, to Bob for SEND;
    // Erin sells hers to Frank for ETH. 1% goes to the treasury.
    const listing = await c.exchange.connect(alice).exchangeListHero.staticCall(aHero, SEND, send(500_000));
    await tx(c.exchange.connect(alice).exchangeListHero(aHero, SEND, send(500_000)));
    const tSend = await bal(w, treasury.address, SEND);
    const aliceSend = await bal(w, alice.address, SEND);
    await tx(c.exchange.connect(bob).exchangeBuyHero(listing));
    expect((await bal(w, treasury.address, SEND)) - tSend).to.equal(send(5_000));
    expect((await bal(w, alice.address, SEND)) - aliceSend).to.equal(send(495_000));
    expect(await c.heroView.heroOwnerOf(aHero)).to.equal(bob.address);
    await tx(c.equip.connect(bob).equipTakeOff(aHero, sword)); // the gear travelled with the hero
    expect(await c.ledger.ledgerOwnerOf(makeId(KIND.GEAR, sword))).to.equal(bob.address);
    // A hero that changed hands settles in for a day before it earns pot SEND.
    const settled = await c.heroView.heroSettledAt(aHero);
    expect(settled).to.equal((await c.ledger.ledgerMovedAt(makeId(KIND.HERO, aHero))) + BigInt(DAY));
    expect((await c.heroView.heroDailyCapLeft(aHero)).left).to.equal(0n);
    const listing2 = await c.exchange.connect(erin).exchangeListHero.staticCall(eHero, ETH, eth("0.1"));
    await tx(c.exchange.connect(erin).exchangeListHero(eHero, ETH, eth("0.1")));
    await tx(c.exchange.connect(frank).exchangeBuyHero(listing2, { value: eth("0.1") }));
    expect(await c.heroView.heroOwnerOf(eHero)).to.equal(frank.address);
    await expect(c.arena.connect(frank).arenaDailyReward(eHero)).to.be.revertedWithCustomError(c.arena, "KdHeroSettlingIn");
    await checkWorld(w, "kingdom");
  });

  it("10. heroes, gear and drops move through NFT pools (stake positions are refused), positions, heroes and drops through NFT loans, and every kind of id has a card", async function () {
    const { c, owner, alice, bob, dave, erin, frank, grace, heidi, treasury } = w;
    const HERO = makeId(KIND.HERO, 0n);
    const GEAR = makeId(KIND.GEAR, 0n);
    const STAKE = makeId(KIND.STAKE, 0n);
    const far = async () => BigInt(await time.latest()) + 3600n;

    // A launchpad drop: Grace sells 20 NFTs at 0.01 ETH.
    const dropCfg = {
      name: "Sendy Rockets",
      symbol: "ROCKET",
      maxSupply: 20n,
      payToken: ETH,
      mintPrice: eth("0.01"),
      maxPerWallet: 0n,
      royaltyBps: 500,
      placeholderURI: "",
      contractURI: "",
      merkleRoot: ethers.ZeroHash,
      initialPhase: 2,
    };
    const dropCol = await c.drop.connect(grace).dropCreate.staticCall(dropCfg);
    await tx(c.drop.connect(grace).dropCreate(dropCfg));
    await tx(c.drop.connect(grace).dropMint(dropCol, 4n, 0n, [], eth("0.04")));
    await tx(c.drop.connect(heidi).dropMint(dropCol, 2n, 0n, [], eth("0.02"), { value: eth("0.02") }));
    const dropId = (serial: bigint) => makeId(KIND.DROP, (dropCol << 64n) | serial);
    const DROPS = makeId(KIND.DROP, dropCol << 64n);
    expect(await c.nftPoolView.nftPoolCollectionOf(dropId(1n))).to.equal(DROPS);

    // Hero pool (TRADE, linear): Bob stocks Alicia; Dave buys her, Frank sells Erina in.
    const aliciaHero = 2n;
    const erinaHero = 5n;
    const spec = (collection: bigint, poolType: number, spot: bigint, delta: bigint, fee: bigint) => ({
      collection,
      poolType,
      curve: 0,
      spotPrice: spot,
      delta,
      feeBps: fee,
    });
    const heroSpec = spec(HERO, 2, eth("0.05"), eth("0.005"), 100n);
    // A hero goes into a pool bare: Alicia still wears the sword she came with.
    await expect(c.nftPool.connect(bob).nftPoolCreate(heroSpec, [makeId(KIND.HERO, aliciaHero)], eth("0.2")))
      .to.be.revertedWithCustomError(c.nftPool, "NftPoolHeroNotBare")
      .withArgs(aliciaHero);
    for (const g of await c.equip.equipGearOn(aliciaHero)) if (g.gear.id !== 0n) await tx(c.equip.connect(bob).equipTakeOff(aliciaHero, g.gear.id));
    const heroPool = await c.nftPool.connect(bob).nftPoolCreate.staticCall(heroSpec, [makeId(KIND.HERO, aliciaHero)], eth("0.2"));
    await tx(c.nftPool.connect(bob).nftPoolCreate(heroSpec, [makeId(KIND.HERO, aliciaHero)], eth("0.2")));
    const buyQ = await c.nftPoolView.nftPoolBuyQuote(heroPool, 1n);
    await tx(c.nftPool.connect(dave).nftPoolBuy(heroPool, [makeId(KIND.HERO, aliciaHero)], buyQ.total, await far(), { value: buyQ.total }));
    expect(await c.heroView.heroOwnerOf(aliciaHero)).to.equal(dave.address);
    const sellQ = await c.nftPoolView.nftPoolSellQuote(heroPool, 1n);
    await tx(c.nftPool.connect(frank).nftPoolSell(heroPool, [makeId(KIND.HERO, erinaHero)], sellQ.total, await far()));
    expect(await c.heroView.heroOwnerOf(erinaHero)).to.equal(w.escrow["farms.nftPool"]);
    // A hero that is busy cannot be pooled. One that just changed hands
    // settles in for a day: Dave's quest pays him no pot SEND.
    await tx(c.quest.connect(dave).questStartGold(aliciaHero, 1n));
    await expect(
      c.nftPool.connect(dave).nftPoolSell(heroPool, [makeId(KIND.HERO, aliciaHero)], 0n, await far()),
    ).to.be.revertedWithCustomError(c.nftPool, "KdHeroBusy");
    await time.increase(600);
    const daveSend = await bal(w, dave.address, SEND);
    await tx(c.quest.connect(dave).questEndGold(aliciaHero, 1n));
    expect(await bal(w, dave.address, SEND)).to.equal(daveSend);

    // Gear pool (SELL): Alice sells her Helmet; Bob buys it.
    const helmet = (await c.equip.equipGearOf(alice.address)).find((g) => g.gear.name === "Helmet")!.gear.id;
    const gearPool = await c.nftPool.connect(alice).nftPoolCreate.staticCall(spec(GEAR, 1, eth("0.02"), 0n, 0n), [makeId(KIND.GEAR, helmet)], 0n);
    await tx(c.nftPool.connect(alice).nftPoolCreate(spec(GEAR, 1, eth("0.02"), 0n, 0n), [makeId(KIND.GEAR, helmet)], 0n));
    const gq = await c.nftPoolView.nftPoolBuyQuote(gearPool, 1n);
    await tx(c.nftPool.connect(bob).nftPoolBuy(gearPool, [makeId(KIND.GEAR, helmet)], gq.total, await far()));
    expect(await c.ledger.ledgerOwnerOf(makeId(KIND.GEAR, helmet))).to.equal(bob.address);

    // Stake positions are never poolable: no stake pool, no position sold or
    // added into any pool (their reward, voting record and boost would be rented).
    await expect(
      c.nftPool.connect(erin).nftPoolCreate(spec(STAKE, 0, eth("0.5"), 0n, 0n), [], eth("1")),
    ).to.be.revertedWithCustomError(c.nftPool, "NftPoolStakeNotPoolable");
    await expect(
      c.nftPool.connect(frank).nftPoolSell(heroPool, [makeId(KIND.STAKE, 7n)], 0n, await far()),
    ).to.be.revertedWithCustomError(c.nftPool, "NftPoolStakeNotPoolable");
    await expect(
      c.nftPool.connect(bob).nftPoolAddLiquidity(heroPool, [makeId(KIND.STAKE, 4n)], 0n),
    ).to.be.revertedWithCustomError(c.nftPool, "NftPoolStakeNotPoolable");

    // Drop pool (TRADE): Grace stocks three of her drops; Heidi buys one.
    const dropPool = await c.nftPool.connect(grace).nftPoolCreate.staticCall(spec(DROPS, 2, eth("0.01"), eth("0.001"), 200n), [1n, 2n, 3n].map(dropId), eth("0.05"));
    await tx(c.nftPool.connect(grace).nftPoolCreate(spec(DROPS, 2, eth("0.01"), eth("0.001"), 200n), [1n, 2n, 3n].map(dropId), eth("0.05")));
    const dq = await c.nftPoolView.nftPoolBuyQuote(dropPool, 1n);
    await tx(c.nftPool.connect(heidi).nftPoolBuy(dropPool, [dropId(2n)], dq.total, await far()));
    expect(await c.ledger.ledgerOwnerOf(dropId(2n))).to.equal(heidi.address);

    // NFT loans. The owner whitelists the drop; Alice lends against any of it.
    await tx(c.nftLoanAdmin.connect(owner).nftLoanSetCollection(DROPS, true));
    expect((await c.nftLoanView.nftLoanCollections()).collectionKeys).to.include(DROPS);
    const expiry = BigInt(await time.latest()) + BigInt(30 * DAY);
    const offer1 = await c.nftLoan.connect(alice).nftLoanCreateOffer.staticCall(DROPS, 0n, eth("0.5"), 1000n, BigInt(30 * DAY), expiry);
    await tx(c.nftLoan.connect(alice).nftLoanCreateOffer(DROPS, 0n, eth("0.5"), 1000n, BigInt(30 * DAY), expiry));
    const loan1 = await c.nftLoan.connect(heidi).nftLoanAccept.staticCall(offer1, dropId(5n));
    await tx(c.nftLoan.connect(heidi).nftLoanAccept(offer1, dropId(5n)));
    expect((await c.nftLoanView.nftLoanGet(loan1)).id).to.equal(loan1);
    await time.increase(10 * DAY);
    const due = await c.nftLoanView.nftLoanDue(loan1);
    const aliceEth = await bal(w, alice.address, ETH);
    const tEth = await bal(w, treasury.address, ETH);
    const heidiEth = await bal(w, heidi.address, ETH);
    await tx(c.nftLoan.connect(heidi).nftLoanRepay(loan1, { value: due.total + eth("0.001") }));
    const paid = heidiEth + due.total + eth("0.001") - (await bal(w, heidi.address, ETH));
    expect(paid - due.total).to.be.lessThan(eth("0.000001")); // one more second of interest
    const toLender = (await bal(w, alice.address, ETH)) - aliceEth;
    const toTreasury = (await bal(w, treasury.address, ETH)) - tEth;
    expect(toLender + toTreasury).to.equal(paid);
    expect(toTreasury).to.equal(((paid - eth("0.5")) * 500n) / 10_000n);
    expect(await c.ledger.ledgerOwnerOf(dropId(5n))).to.equal(heidi.address);

    // Bob lends against any stake position; Dave pledges his 4-year lock and defaults.
    const offer2 = await c.nftLoan.connect(bob).nftLoanCreateOffer.staticCall(STAKE, 0n, eth("1"), 2000n, BigInt(DAY), expiry);
    await tx(c.nftLoan.connect(bob).nftLoanCreateOffer(STAKE, 0n, eth("1"), 2000n, BigInt(DAY), expiry));
    const davePos = 4n;
    const loan2 = await c.nftLoan.connect(dave).nftLoanAccept.staticCall(offer2, makeId(KIND.STAKE, davePos));
    await tx(c.nftLoan.connect(dave).nftLoanAccept(offer2, makeId(KIND.STAKE, davePos)));
    await time.increase(DAY + 3601);
    await tx(c.nftLoan.connect(bob).nftLoanClaimDefault(loan2));
    expect(await c.ledger.ledgerOwnerOf(makeId(KIND.STAKE, davePos))).to.equal(bob.address);
    await tx(c.staking.connect(bob).stakeSync(davePos));
    expect(await c.stakingView.stakeVotingPower(bob.address)).to.equal((await c.stakingView.stakePosition(davePos)).boostedAmount);
    // Dave pledges the hero he bought from the pool to Alice's hero offer, and repays.
    const offer3 = await c.nftLoan.connect(alice).nftLoanCreateOffer.staticCall(HERO, 0n, eth("0.01"), 500n, BigInt(DAY), expiry);
    await tx(c.nftLoan.connect(alice).nftLoanCreateOffer(HERO, 0n, eth("0.01"), 500n, BigInt(DAY), expiry));
    const loan3 = await c.nftLoan.connect(dave).nftLoanAccept.staticCall(offer3, makeId(KIND.HERO, aliciaHero));
    await tx(c.nftLoan.connect(dave).nftLoanAccept(offer3, makeId(KIND.HERO, aliciaHero)));
    await time.increase(3600);
    await tx(c.nftLoan.connect(dave).nftLoanRepay(loan3, { value: eth("0.02") }));
    expect(await c.heroView.heroOwnerOf(aliciaHero)).to.equal(dave.address);

    // Cards for every kind of id.
    const potionId = (await c.equipAdmin.equipItem(1n)).ledgerId;
    const gemId = (await c.treasure.treasureSchema((await c.quest.questConfig()).gemTreasure)).ledgerId;
    const ids = [
      SEND,
      ETH,
      await c.amm.ammLpTokenId(1n),
      makeId(KIND.STAKE, 1n),
      makeId(KIND.HERO, 1n),
      makeId(KIND.HERO, aliciaHero),
      potionId,
      makeId(KIND.GEAR, helmet),
      dropId(1n),
      gemId,
    ];
    for (const id of ids) {
      const uri = await c.uri.uriOf(id);
      expect(uri.startsWith("data:application/json;base64,"), `uri of ${id}`).to.equal(true);
      const json = JSON.parse(Buffer.from(uri.slice(29), "base64").toString("utf8"));
      expect(json.name, `name of ${id}`).to.be.a("string");
      expect(json.image.startsWith("data:image/svg+xml;base64,"), `image of ${id}`).to.equal(true);
    }
    await expect(c.uri.uriOf(makeId(KIND.HERO, 999n))).to.be.revertedWithCustomError(c.uriCard, "UriNoSuchToken");
    await checkWorld(w, "nft pools and loans");
  });

  it("11. premium is bought in SEND or unlocked by locking a stake position as the pass, and SEND is laddered for rewards", async function () {
    const { c, owner, alice, frank, grace, heidi, treasury } = w;
    // Premium by subscription: 30 days for 100,000 SEND, cancelled with a refund.
    await tx(c.premium.connect(heidi).premiumSubscribe(30n, false, send(100_000)));
    expect(await c.premiumView.premiumIsActive(heidi.address)).to.equal(true);
    await time.increase(10 * DAY);
    const hSend = await bal(w, heidi.address, SEND);
    await tx(c.premium.connect(heidi).premiumCancel());
    const refund = (await bal(w, heidi.address, SEND)) - hSend;
    expect(refund).to.be.closeTo(send(200_000) / 3n, send(10));
    await tx(c.premium.connect(owner).premiumWithdrawToTreasury());

    // Premium by pass: the owner makes every stake position a pass; Grace locks hers.
    await tx(c.premium.connect(owner).premiumSetPass(makeId(KIND.STAKE, 0n)));
    const gracePos = 8n;
    const gracePower = await c.stakingView.stakeVotingPower(grace.address);
    await tx(c.premium.connect(grace).premiumLockPass(makeId(KIND.STAKE, gracePos)));
    await time.increase(16);
    expect(await c.premiumView.premiumIsActive(grace.address)).to.equal(true);
    expect(await c.stakingView.stakeVotingPower(grace.address)).to.equal(0n); // the pass is out of her hands
    await tx(c.premium.connect(grace).premiumUnlockPass());
    expect(await c.premiumView.premiumIsActive(grace.address)).to.equal(false);
    expect(await c.stakingView.stakeVotingPower(grace.address)).to.equal(gracePower);

    // The ladder: the owner (pool 1's distributor) funds 60 days of SEND.
    await tx(c.ladder.connect(owner).ladderFund(1n, send(600_000)));
    await tx(c.ladder.connect(owner).ladderNotifyRewardAmount(1n, send(600_000)));
    const p1 = await c.ladder.connect(alice).ladderStake.staticCall(1n, send(100_000), 30 * DAY);
    await tx(c.ladder.connect(alice).ladderStake(1n, send(100_000), 30 * DAY));
    const p2 = await c.ladder.connect(frank).ladderStake.staticCall(1n, send(100_000), YEAR);
    await tx(c.ladder.connect(frank).ladderStake(1n, send(100_000), YEAR));
    // Frank stretches his year to two years from today without leaving (farm tools): a later end, more weight.
    const before = await c.ladderView.ladderPosition(p2);
    await tx(c.farmTools.connect(frank).farmToolsLadderExtend(p2, 2 * YEAR));
    const after = await c.ladderView.ladderPosition(p2);
    expect(after.lockEnd).to.be.greaterThan(before.lockEnd);
    expect(after.boosted).to.be.greaterThan(before.boosted);
    expect(after.amount).to.equal(before.amount);
    await time.increase(31 * DAY);
    const aSend = await bal(w, alice.address, SEND);
    await tx(c.ladder.connect(alice).ladderWithdraw(p1));
    expect((await bal(w, alice.address, SEND)) - aSend).to.be.greaterThan(send(100_000)); // principal + rewards
    // Frank leaves early: the penalty stays in the pot for those who stay.
    const pot0 = (await c.ladderView.ladderPool(1n)).rewardPot;
    await tx(c.ladder.connect(frank).ladderEarlyExit(p2));
    expect((await c.ladderView.ladderPool(1n)).rewardPot).to.be.greaterThan(pot0 - send(600_000));
    await checkWorld(w, "premium and ladder");
  });

  it("12. everyone takes everything back out: locks, farms, LP, pools, offers, fees, then their SEND and ETH", async function () {
    const { c, owner, signers, treasury, d } = w;
    const lp = await c.amm.ammLpTokenId(1n);
    const people = signers.slice(0, 10);
    const far = async () => BigInt(await time.latest()) + 3600n;
    // The SEND fees story 3 left over (over 1% of the pool's SEND) are sold:
    // the TWAP is stale by now, so only the owner can, at its own minimum.
    const leftFees = await c.routerAdmin.feeRouterConvertPreview();
    expect(leftFees.sendAmount).to.be.greaterThan(0n);
    const quote = await c.amm.ammQuoteExactIn([SEND, ETH], leftFees.sendAmount);
    await expect(c.router.connect(w.bob).feeRouterConvertSendFees(0n)).to.be.revertedWithCustomError(
      c.router,
      "FeeRouterTwapUnavailable",
    );
    await tx(c.router.connect(owner).feeRouterConvertSendFees((quote * 99n) / 100n));
    expect((await c.routerAdmin.feeRouterStats()).accumulatedSendFees).to.equal(0n);
    // Fees still waiting are distributed; keepers' TWAP fees go to the treasury.
    if ((await c.routerAdmin.feeRouterStats()).accumulatedETHFees > 0n) await tx(c.router.feeRouterDistribute());
    await tx(c.twap.connect(owner).twapWithdrawFees());

    // Four years on, every lock has ended: positions close, heroes come home.
    await time.increase(4 * YEAR + DAY);
    for (const p of people) {
      for (const id of await c.stakingView.stakePositionsOf(p.address)) {
        await tx(c.stakingExit.connect(p).stakeWithdraw(id));
      }
    }
    expect((await c.stakingView.stakeStats()).totalStaked).to.equal(0n);
    expect(await c.heroView.heroOwnerOf(1n)).to.equal(w.carol.address);
    // Bob's monster stake unlocked long ago.
    const bobSend = await bal(w, w.bob.address, SEND);
    await tx(c.monster.connect(w.bob).monsterUnstake(3n));
    expect((await bal(w, w.bob.address, SEND)) - bobSend).to.equal(send(1_000_000));
    // Story 7's unclaimed share of a revenue epoch goes back to the inbox a year on.
    const e = await c.revenue.revenueEpochAt(unclaimedEpoch);
    const inbox = (await c.revenue.revenueStats()).inbox;
    await tx(c.revenue.connect(w.heidi).revenueRollOver(unclaimedEpoch));
    expect((await c.revenue.revenueStats()).inbox - inbox).to.equal(e.totalETH - e.claimed);
    expect((await c.revenue.revenueEpochAt(unclaimedEpoch)).rolledOver).to.equal(e.totalETH - e.claimed);

    // Farms: everyone exits, the owner reclaims what nobody is owed.
    for (const p of people) {
      for (const s of await c.farmView.farmStakesOf(p.address)) {
        if (s.staked > 0n || s.pending > 0n) await tx(c.farm.connect(p).farmExit(s.farmId));
      }
    }
    await tx(c.farmAdmin.connect(owner).farmReclaim());

    // NFT pools: owners take their NFTs and ETH out; open loan offers are cancelled.
    for (let id = 1n; id <= (await c.nftPoolView.nftPoolCount()); id++) {
      const pool = await c.nftPoolView.nftPoolGet(id);
      const held = await c.nftPoolView.nftPoolHeldIds(id);
      if (held.length === 0 && pool.ethBalance === 0n && pool.lpFees === 0n) continue;
      const ownerSigner = await ethers.getSigner(pool.owner);
      await tx(c.nftPool.connect(ownerSigner).nftPoolRemoveLiquidity(id, [...held], pool.ethBalance));
      if (pool.lpFees > 0n) await tx(c.nftPoolManage.connect(ownerSigner).nftPoolClaimLpFees(id));
    }
    for (let id = 1n; id <= (await c.nftLoanView.nftLoanOfferCount()); id++) {
      const o = await c.nftLoanView.nftLoanOffer(id);
      if (o.active) await tx(c.nftLoan.connect(await ethers.getSigner(o.lender)).nftLoanCancelOffer(id));
    }
    // The drop's creator closes the sale and takes the proceeds (5% to the treasury).
    await tx(c.dropAdmin.connect(w.grace).dropSetPhase(0n, 0));
    await tx(c.drop.connect(w.grace).dropWithdraw(0n));

    // LPs burn their shares (the owner, Alice and the treasury's protocol fee).
    for (const p of people) {
      const shares = await bal(w, p.address, lp);
      if (shares > 0n) await tx(c.amm.connect(p).ammRemoveLiquidity(SEND, ETH, shares, 0n, 0n, p.address, NO_DEADLINE));
    }
    await checkWorld(w, "before withdrawals");

    // Finally every account takes its ledger SEND and ETH out of the diamond.
    const token = w.sendToken;
    for (const p of people) {
      const s = await bal(w, p.address, SEND);
      const e = await bal(w, p.address, ETH);
      const t0 = await token.balanceOf(p.address);
      // A withdrawal pays the token's 1% fee too, except to the exempt owner.
      const [, received] = await c.ledger.ledgerWithdrawSendPreview(p.address, s);
      expect(received).to.equal(p === owner ? s : afterFee(s));
      if (s > 0n) await tx(c.ledger.connect(p).ledgerWithdrawSend(s));
      if (e > 0n) await tx(c.ledger.connect(p).ledgerWithdrawEth(e));
      expect((await token.balanceOf(p.address)) - t0).to.equal(received);
      expect(await bal(w, p.address, SEND)).to.equal(0n);
      expect(await bal(w, p.address, ETH)).to.equal(0n);
    }
    const { holders } = await checkWorld(w, "after withdrawals");

    // What is left in the diamond sits in escrows that pay no one by design
    // (the Kingdom pot, the grant pot, the AMM's locked liquidity, rounding
    // dust...). Nobody's ledger account still holds currency.
    const escrows = new Set(Object.values(w.escrow));
    for (const h of holders) {
      const s = await bal(w, h, SEND);
      const e = await bal(w, h, ETH);
      if (s === 0n && e === 0n) continue;
      expect(escrows.has(h), `non-escrow ${h} still holds currency`).to.equal(true);
    }
    expect(await w.sendToken.balanceOf(d)).to.equal(await c.ledger.totalSupply(SEND));

    // Nobody took out more than they put in plus what others paid them: per
    // account, value in (ledger mints) and out (burns); the winners' gains
    // are exactly the losers' losses less what stays in the escrows.
    const net = new Map<string, { send: bigint; eth: bigint }>();
    for (const e of await c.ledger.queryFilter(c.ledger.filters.Transfer(), 0, "latest")) {
      const { sender, receiver, id, amount } = e.args;
      if (id !== SEND && id !== ETH) continue;
      const k = id === SEND ? "send" : "eth";
      if (sender === ethers.ZeroAddress) {
        const n = net.get(receiver) ?? { send: 0n, eth: 0n };
        n[k] -= amount;
        net.set(receiver, n);
      }
      if (receiver === ethers.ZeroAddress) {
        const n = net.get(sender) ?? { send: 0n, eth: 0n };
        n[k] += amount;
        net.set(sender, n);
      }
    }
    let netSend = 0n;
    let netEth = 0n;
    for (const n of net.values()) {
      netSend += n.send;
      netEth += n.eth;
    }
    expect(-netSend, "Σ (deposits - withdrawals) of SEND = SEND left in escrows").to.equal(await c.ledger.totalSupply(SEND));
    expect(-netEth, "Σ (deposits - withdrawals) of ETH = ETH left in escrows").to.equal(await c.ledger.totalSupply(ETH));
  });
});
/**
 * The exits and failure paths that cross modules: refunds, cancellations,
 * lapses, deferrals, handovers, harvests and the staking emergency. One world,
 * in order, with the invariants checked after each step.
 */
describe("world play: the unhappy paths", function () {
  this.timeout(600_000);
  let w: World;
  const far = async () => BigInt(await time.latest()) + 3600n;

  before(async function () {
    w = await deployPlayedWorld();
    for (const p of [w.owner, ...w.players]) {
      await depositSend(w, p, send(p === w.owner ? 3_000_000_000 : 450_000_000));
      await tx(w.c.ledger.connect(p).ledgerDepositEth({ value: eth("200") }));
    }
    const { c, owner, alice, bob, carol, dave } = w;
    await tx(c.amm.connect(owner).ammAddLiquidity(SEND, ETH, send(1_000_000_000), eth("100"), 0n, 0n, owner.address, NO_DEADLINE));
    await tx(c.stakingAdmin.connect(owner).stakeNotifyReward(send(100_000)));
    for (const p of [alice, bob, carol, dave]) await tx(c.staking.connect(p).stakeLock(send(200_000), 4 * YEAR));
    await checkWorld(w, "setup");
  });

  after(async function () {
    await collectSendPower(w);
  });

  it("a bribe on a gauge nobody reveals for is refunded; open votes alone earn nothing", async function () {
    const { c, owner, alice, bob, carol, erin } = w;
    const lp = await c.amm.ammLpTokenId(1n);
    await tx(c.farmAdmin.connect(owner).farmAdd(lp, 1n));
    await tx(c.farmAdmin.connect(owner).farmAdd(lp, 1n));
    const e1 = (await c.gaugeView.gaugeCurrentEpoch()) + 1n;
    await time.increaseTo((await c.gaugeView.gaugeEpochStart(e1)) + 60n);
    await tx(c.bribe.connect(erin).bribeDeposit(1n, e1, ETH, eth("1"), 300n, { value: eth("1") }));
    for (const p of [alice, bob, carol]) await tx(c.gauge.connect(p).gaugeVote(await firstPosition(w, p.address), [1n, 2n], [5000n, 5000n]));
    expect(await c.gaugeView.gaugeQuorumMet(e1)).to.equal(true);
    await time.increaseTo((await c.gaugeView.gaugeEpochStart(e1 + 1n)) + 600n);
    await expect(c.bribe.connect(alice).bribeClaim(e1, 1n)).to.be.revertedWithCustomError(c.bribe, "BribeNothingToClaim");
    await expect(c.bribe.connect(erin).bribeRefund(e1, 1n, ETH)).to.be.revertedWithCustomError(c.bribe, "BribeRefundNotOpen");
    await time.increase(14 * DAY);
    const before = await bal(w, erin.address, ETH);
    await tx(c.bribe.connect(erin).bribeRefund(e1, 1n, ETH));
    expect((await bal(w, erin.address, ETH)) - before).to.equal(eth("1") - (eth("1") * 300n) / 10_000n);
    await checkWorld(w, "bribe refund");
  });

  it("grants are cancelled by the proposer and the owner, lapse when stale, and an approved grant is cancelled back into the pot", async function () {
    const { c, owner, alice, bob, carol, dave, heidi } = w;
    await tx(c.grant.connect(owner).grantFund(eth("10"), send(1_000_000)));
    const plan = [{ eth: eth("1"), send: 0n, releaseAfter: 0n }];
    const propose = async (who: typeof alice) => {
      const id = await c.grant.connect(who).grantPropose.staticCall(heidi.address, "a grant", plan);
      await tx(c.grant.connect(who).grantPropose(heidi.address, "a grant", plan));
      return id;
    };
    // Every milestone pays at least 0.01 ETH and/or 100,000 SEND.
    await expect(
      c.grant.connect(alice).grantPropose(heidi.address, "dust", [{ eth: 1n, send: 0n, releaseAfter: 0n }]),
    ).to.be.revertedWithCustomError(c.grant, "GrantMilestoneTooSmall");
    const g0 = await propose(alice);
    await tx(c.grantPay.connect(alice).grantCancel(g0)); // forfeits the held half
    const g1 = await propose(bob);
    await tx(c.grantPay.connect(owner).grantCancel(g1)); // refunds it
    const g2 = await propose(carol); // nobody votes: lapses after the deadline
    const g3 = await propose(dave); // approved, then cancelled by the owner's timelock
    await time.increase(DAY + 60);
    for (const v of [alice, bob, carol]) await tx(c.grant.connect(v).grantVote(g3, true));
    await time.increase(7 * DAY);
    await tx(c.grantPay.connect(heidi).grantLapseStale(g2));
    await tx(c.grant.connect(heidi).grantFinalize(g3));
    const reserved = (await c.grantView.grantPot()).reservedEth;
    expect(reserved).to.equal(eth("1"));
    await tx(c.grantPay.connect(owner).grantProposeCancelApproved(g3));
    await time.increase(DAY + 1);
    await tx(c.grantPay.connect(heidi).grantExecuteCancelApproved(g3));
    const pot = await c.grantView.grantPot();
    expect(pot.reservedEth).to.equal(0n);
    expect(pot.eth).to.equal(eth("10"));
    await checkWorld(w, "grants");
  });

  it("bounties are cancelled, emergency-cancelled and refunded when no entry qualifies", async function () {
    const { c, owner, alice, bob, erin } = w;
    const now = BigInt(await time.latest());
    await tx(c.bounty.connect(erin).bountyCreate("one", now + BigInt(10 * DAY), SEND, send(100_000)));
    await tx(c.bounty.connect(erin).bountyCreate("two", now + BigInt(10 * DAY), ETH, eth("0.5")));
    await tx(c.bounty.connect(erin).bountyCreate("three", now + BigInt(10 * DAY), ETH, eth("0.5")));
    await tx(c.bounty.connect(owner).bountyEmergencyCancel(1n));
    await time.increase(DAY + 1);
    await tx(c.bounty.connect(erin).bountyCancel(0n));
    await tx(c.bounty.connect(alice).bountySubmit(2n, "ipfs://x")); // Alice enters, one vote only
    await tx(c.bounty.connect(bob).bountyVote(2n, 0n));
    await time.increase(10 * DAY + 32 * DAY);
    const before = await bal(w, erin.address, ETH);
    await tx(c.bounty.connect(bob).bountyRefundStale(2n));
    expect((await bal(w, erin.address, ETH)) - before).to.equal(eth("0.5"));
    const st = await c.bountyView.bountyStats();
    expect(st.escrowedEth).to.equal(0n);
    expect(st.escrowedSend).to.equal(0n);
    await checkWorld(w, "bounties");
  });

  it("premium is extended, paid in ETH and reconciled after it runs out", async function () {
    const { c, owner, erin, frank } = w;
    await tx(c.premium.connect(owner).premiumSetPrices(send(100_000), eth("0.3")));
    await tx(c.premium.connect(frank).premiumSubscribe(30n, true, eth("0.3"), { value: eth("0.3") }));
    await tx(c.premium.connect(erin).premiumSubscribe(30n, false, send(100_000)));
    await time.increase(2 * DAY);
    await tx(c.premium.connect(erin).premiumSubscribe(15n, false, send(50_000)));
    await time.increase(60 * DAY);
    await tx(c.premium.connect(owner).premiumReconcileMany([erin.address, frank.address]));
    const s = await c.premiumView.premiumStats();
    expect(s.escrowSend).to.equal(0n);
    expect(s.escrowEth).to.equal(0n);
    await tx(c.premium.connect(owner).premiumWithdrawToTreasury());
    await checkWorld(w, "premium");
  });

  it("a sale whose graduation the paused AMM, then a missing TWAP, refuse defers; sells stay open, buys reopen below target, and it graduates once the oracle runs", async function () {
    const { c, owner, alice, bob, carol } = w;
    await tx(c.curve.connect(owner).curveOpenSale(send(300_000_000)));
    await tx(c.admin.connect(owner).adminSetPaused(key("farms.amm"), true));
    await expect(c.curve.connect(alice).curveBuy(0n, eth("1.6"), 0n)).to.emit(c.curve, "CurveGraduationDeferred");
    expect((await c.curveView.curveGraduationStatus(0n)).status).to.equal(GRAD.AmmUnavailable);
    await expect(c.curve.connect(bob).curveBuy(0n, eth("0.1"), 0n)).to.be.revertedWithCustomError(c.curve, "CurveComplete");
    await tx(c.curve.connect(alice).curveSell(0n, send(3_000_000), 0n));
    await tx(c.curve.connect(owner).curveTransferOpener(0n, carol.address));
    await tx(c.admin.connect(owner).adminSetPaused(key("farms.amm"), false));
    // The sell took the raise back under target, so buys are open again.
    expect((await c.curveView.curveProgress(0n)).complete).to.equal(false);
    expect((await c.curveView.curveQuoteBuy(0n, eth("0.5"))).wouldGraduate).to.equal(true);
    // The live pool's TWAP was never bootstrapped: the completing buy defers again.
    await expect(c.curve.connect(bob).curveBuy(0n, eth("0.5"), 0n)).to.emit(c.curve, "CurveGraduationDeferred");
    expect((await c.curveView.curveGraduationStatus(0n)).status).to.equal(GRAD.NoTwap);
    // The owner bootstraps the oracle (its four observations, then two more).
    await keepTwap(w, owner, 6);
    expect((await c.curveView.curveGraduationStatus(0n)).status).to.equal(GRAD.Ready);
    await tx(c.curve.connect(alice).curveFinalizeGraduation(0n));
    expect((await c.curveView.curveAt(0n)).graduated).to.equal(true);
    await checkWorld(w, "curve deferral");
  });

  it("POL accumulates and the owner harvests its 10% a month later; a farm staker leaves by emergency", async function () {
    const { c, owner, alice, bob } = w;
    await keepTwap(w, alice, 6);
    await tx(c.pol.connect(bob).polDeposit(eth("5")));
    await tx(c.pol.connect(owner).polAccumulate(0n, 0n, 0n));
    const created = (await c.pol.polState()).lpHeld;
    await tx(c.polAdmin.connect(owner).polProposeHarvest(created / 10n));
    await time.increase(30 * DAY + 1);
    await keepTwap(w, alice, 6);
    await tx(c.polAdmin.connect(owner).polExecuteHarvest(0n, 0n));
    expect((await c.pol.polState()).lpHeld).to.equal(created - created / 10n);
    // Farms: the owner stakes LP, notifies, then leaves by emergency withdraw.
    const lp = await c.amm.ammLpTokenId(1n);
    await tx(c.farm.connect(owner).farmStake(1n, send(10_000)));
    await tx(c.farmAdmin.connect(owner).farmNotifyReward(send(100_000), WEEK));
    await time.increase(DAY);
    await tx(c.farm.connect(owner).farmEmergencyWithdraw(1n));
    await time.increase(7 * DAY);
    await tx(c.farmAdmin.connect(owner).farmReclaim());
    await checkWorld(w, "pol and farm exits");
  });

  it("an NFT pool changes hands with its LP fees, an origination fee is charged on a loan, the exchange delists and the arena host leaves", async function () {
    const { c, owner, alice, bob, carol, dave } = w;
    for (const [who, name] of [
      [alice, "Anna"],
      [bob, "Bert"],
      [carol, "Cleo"],
    ] as const) await tx(c.hero.connect(who).heroMint(name, true, 0, who.address));
    const HERO = makeId(KIND.HERO, 0n);
    const spec = { collection: HERO, poolType: 2, curve: 1, spotPrice: eth("0.05"), delta: eth("1.1"), feeBps: 500n };
    await tx(c.nftPool.connect(alice).nftPoolCreate(spec, [makeId(KIND.HERO, 1n)], eth("0.5")));
    const q = await c.nftPoolView.nftPoolBuyQuote(1n, 1n);
    await tx(c.nftPool.connect(bob).nftPoolBuy(1n, [makeId(KIND.HERO, 1n)], q.total, await far()));
    await tx(c.nftPoolManage.connect(alice).nftPoolProposeOwner(1n, dave.address));
    await time.increase(2 * DAY + 1);
    await tx(c.nftPoolManage.connect(dave).nftPoolAcceptOwner(1n));
    await tx(c.nftPoolManage.connect(alice).nftPoolClaimPriorOwnerFees(1n));
    await tx(c.nftPoolManage.connect(dave).nftPoolPropose(1n, 0, eth("0.06")));
    await time.increase(DAY + 1);
    await tx(c.nftPoolManage.connect(dave).nftPoolExecute(1n, 0));
    // Loans with a 1% origination fee, cut to 0.5% before acceptance.
    await tx(c.nftLoanAdmin.connect(owner).nftLoanSetOriginationFee(100n));
    const expiry = BigInt(await time.latest()) + BigInt(DAY);
    await tx(c.nftLoan.connect(dave).nftLoanCreateOffer(HERO, 0n, eth("0.1"), 1000n, BigInt(DAY), expiry));
    await tx(c.nftLoanAdmin.connect(owner).nftLoanSetOriginationFee(50n));
    await tx(c.nftLoan.connect(carol).nftLoanAccept(1n, makeId(KIND.HERO, 3n)));
    await time.increase(3600);
    const due = await c.nftLoanView.nftLoanDue(1n);
    await tx(c.nftLoan.connect(carol).nftLoanRepay(1n, { value: due.total + eth("0.001") }));
    // The exchange and the arena give heroes back.
    await tx(c.exchange.connect(bob).exchangeListHero(2n, SEND, send(100_000)));
    await tx(c.exchange.connect(bob).exchangeDelistHero(1n));
    await tx(c.arena.connect(bob).arenaEnterBasic(2n, 2n));
    await tx(c.arena.connect(bob).arenaLeaveBasic(2n, 2n));
    expect((await c.heroView.heroGet(2n)).status).to.equal(0n);
    await checkWorld(w, "nft pool handover, loan fees, delist, arena leave");
  });

  it("drops: a Scroll drop mints a paladin and a treasure drop pays its own treasure", async function () {
    const { c, owner, erin } = w;
    const leaf = ethers.keccak256(ethers.solidityPacked(["address"], [erin.address]));
    const dropId = await c.heroDrop.connect(owner).heroDropCreate.staticCall(leaf, "Scroll", eth("0.01"));
    await tx(c.heroDrop.connect(owner).heroDropCreate(leaf, "Scroll", eth("0.01")));
    expect(await c.heroDrop.heroDropVerify(dropId, erin.address, [])).to.equal(true);
    await tx(c.heroDrop.connect(erin).heroDropClaimPaladin(dropId, [], "Paly", true, { value: eth("0.01") }));
    const paladin = await c.heroView.heroCount();
    expect((await c.heroView.heroGet(paladin)).heroClass).to.equal(3n);
    const scale = await c.treasure.treasureFind("Dragon Scale");
    const tDrop = await c.treasureDrop.connect(owner).treasureDropCreateList.staticCall(scale, 2n, "scales", [erin.address]);
    await tx(c.treasureDrop.connect(owner).treasureDropCreateList(scale, 2n, "scales", [erin.address]));
    await tx(c.treasureDrop.connect(erin).treasureDropClaim(tDrop, []));
    expect(await bal(w, erin.address, (await c.treasure.treasureSchema(scale)).ledgerId)).to.equal(2n);
    await checkWorld(w, "drops");
  });

  it("a referrer back over the minimum is disarmed, a banned one's earnings are forfeited; then the owner declares the staking emergency and everyone leaves free", async function () {
    const { c, owner, alice, bob, carol, dave, erin, frank, heidi, treasury } = w;
    // Erin, a referrer with no lock, is marked and armed for forfeiture; once
    // she locks enough SEND again anyone may disarm her.
    await tx(c.referral.connect(frank).referralSet(erin.address));
    await tx(c.referral.connect(bob).referralMarkBelowStake(erin.address));
    await tx(c.referral.connect(owner).referralArmForfeiture(erin.address));
    await expect(c.referral.connect(heidi).referralDisarm(erin.address)).to.be.revertedWithCustomError(
      c.referral,
      "ReferralStillBelowThreshold",
    );
    await tx(c.staking.connect(erin).stakeLock(send(10_000), YEAR));
    await tx(c.referral.connect(heidi).referralDisarm(erin.address));
    expect((await c.referral.referralInfo(erin.address)).forfeitureArmedAt).to.equal(0n);
    await tx(c.referral.connect(heidi).referralSet(alice.address));
    await tx(c.router.connect(heidi).feeRouterSwap([ETH, SEND], eth("10"), 0n, heidi.address, 50n));
    const pending = (await c.referral.referralInfo(alice.address)).pending;
    expect(pending).to.be.greaterThan(0n);
    await tx(c.referral.connect(owner).referralSetBanned(alice.address, true));
    await time.increase(7 * DAY + 1);
    const t0 = await bal(w, treasury.address, ETH);
    await tx(c.referral.connect(owner).referralForfeit(alice.address));
    expect((await bal(w, treasury.address, ETH)) - t0).to.equal(pending);
    // The emergency: every lock opens without the 25% penalty, heroes included.
    await tx(c.hero.connect(dave).heroMint("Dex", true, 1, dave.address));
    await tx(c.staking.connect(dave).stakeLockWithHero(send(10_000), YEAR, await c.heroView.heroCount()));
    await tx(c.stakingAdmin.connect(owner).stakeDeclareEmergency());
    for (const p of [alice, bob, carol, dave, erin]) {
      for (const id of await c.stakingView.stakePositionsOf(p.address)) {
        const s0 = await bal(w, p.address, SEND);
        const amount = (await c.stakingView.stakePosition(id)).amount;
        await tx(c.stakingExit.connect(p).stakeEmergencyWithdraw(id));
        expect((await bal(w, p.address, SEND)) - s0).to.be.greaterThanOrEqual(amount);
      }
    }
    expect(await c.heroView.heroOwnerOf(await c.heroView.heroCount())).to.equal(dave.address);
    await expect(c.staking.connect(alice).stakeLock(send(10_000), YEAR)).to.be.revertedWithCustomError(c.staking, "StakeEmergencyActive");
    await checkWorld(w, "referral forfeit and staking emergency");
  });
});

async function firstPosition(w: World, who: string) {
  return (await w.c.stakingView.stakePositionsOf(who))[0];
}


/** A fresh world in which the owner and every player have deposited. */
async function freshWorld() {
  const w = await deployPlayedWorld();
  for (const p of [w.owner, ...w.players]) {
    await depositSend(w, p, send(p === w.owner ? 2_000_000_000 : 450_000_000));
    await tx(w.c.ledger.connect(p).ledgerDepositEth({ value: eth("100") }));
  }
  return w;
}

/**
 * The seam bugs R1 reported, as regression and documentation tests on the
 * fixed world. Each starts from a fresh world, the same deploy as above, and
 * its name says which modules are involved.
 */
describe("world play: the R1 seam findings stay fixed", function () {
  this.timeout(120_000);


  it("curve+amm: a sale never graduates into a dust-seeded pool, so the squatter cannot take the raised ETH", async function () {
    const w = await networkHelpers.loadFixture(freshWorld);
    const { c, owner, alice, frank: mallory } = w;
    await tx(c.curve.connect(owner).curveOpenSale(send(300_000_000)));
    // Mallory opens the missing pool with dust at 1 SEND = 1 ETH ...
    await tx(c.amm.connect(mallory).ammAddLiquidity(SEND, ETH, 2_000_000n, 2_000_000n, 0n, 0n, mallory.address, NO_DEADLINE));
    const start = await bal(w, mallory.address, ETH);
    const sendStart = await bal(w, mallory.address, SEND);
    // ... buys a little SEND on the curve, and waits for someone to complete the sale.
    await tx(c.curve.connect(mallory).curveBuy(0n, eth("0.1"), 0n));
    await expect(c.curve.connect(alice).curveBuy(0n, eth("1.5"), 0n)).to.emit(c.curve, "CurveGraduationDeferred");
    const sale = await c.curveView.curveAt(0n);
    expect(sale.graduated).to.equal(false);
    expect([GRAD.NoTwap, GRAD.PoolTooThin]).to.include((await c.curveView.curveGraduationStatus(0n)).status);
    // The raise stays in the curve; dumping her SEND into the dust pool pays dust.
    expect((await c.curveView.curveFees()).escrowEth).to.be.greaterThanOrEqual(sale.ethReserve);
    const bought = (await bal(w, mallory.address, SEND)) - sendStart;
    await tx(c.amm.connect(mallory).ammSwapExactIn([SEND, ETH], bought, 0n, mallory.address, NO_DEADLINE));
    expect((await bal(w, mallory.address, ETH)) - start, "Mallory's ETH profit").to.be.lessThan(0n);
    await checkWorld(w, "squatted pool");
  });

  it("nftPool+staking: stake positions cannot be pooled by any way in, and stay loan collateral", async function () {
    const w = await networkHelpers.loadFixture(freshWorld);
    const { c, owner, alice, bob, carol } = w;
    await tx(c.staking.connect(alice).stakeLock(send(100_000), 4 * YEAR));
    const pos = makeId(KIND.STAKE, 1n);
    const deadline = BigInt(await time.latest()) + 3600n;
    const stakeSpec = { collection: makeId(KIND.STAKE, 0n), poolType: 0, curve: 0, spotPrice: eth("0.5"), delta: 0n, feeBps: 0n };
    await expect(c.nftPool.connect(carol).nftPoolCreate(stakeSpec, [], eth("1"))).to.be.revertedWithCustomError(
      c.nftPool,
      "NftPoolStakeNotPoolable",
    );
    // Not as an id into a pool of another collection either.
    await tx(c.hero.connect(carol).heroMint("Carla", false, 0, carol.address));
    const heroSpec = { collection: makeId(KIND.HERO, 0n), poolType: 2, curve: 0, spotPrice: eth("0.05"), delta: 0n, feeBps: 100n };
    await tx(c.nftPool.connect(carol).nftPoolCreate(heroSpec, [makeId(KIND.HERO, 1n)], eth("1")));
    await expect(c.nftPool.connect(alice).nftPoolSell(1n, [pos], 0n, deadline)).to.be.revertedWithCustomError(
      c.nftPool,
      "NftPoolStakeNotPoolable",
    );
    await tx(c.staking.connect(carol).stakeLock(send(10_000), YEAR));
    await expect(c.nftPool.connect(carol).nftPoolAddLiquidity(1n, [makeId(KIND.STAKE, 2n)], 0n)).to.be.revertedWithCustomError(
      c.nftPool,
      "NftPoolStakeNotPoolable",
    );
    // A loan still takes it; repaid, it comes back with what it earned.
    await tx(c.stakingAdmin.connect(owner).stakeNotifyReward(send(100_000)));
    const expiry = BigInt(await time.latest()) + BigInt(DAY);
    await tx(c.nftLoan.connect(bob).nftLoanCreateOffer(makeId(KIND.STAKE, 0n), 0n, eth("1"), 1000n, BigInt(DAY), expiry));
    await tx(c.nftLoan.connect(alice).nftLoanAccept(1n, pos));
    await time.increase(3600);
    await tx(c.nftLoan.connect(alice).nftLoanRepay(1n, { value: eth("1.01") }));
    expect(await c.ledger.ledgerOwnerOf(pos)).to.equal(alice.address);
    expect(await c.stakingView.stakePending(1n)).to.be.greaterThan(0n);
    await checkWorld(w, "stake positions in pools and loans");
  });

  it("ledger (documented): ETH sent to the diamond with no calldata is accepted but credited to nobody", async function () {
    const w = await networkHelpers.loadFixture(freshWorld);
    const supply = await w.c.ledger.totalSupply(ETH);
    const aliceEth = await bal(w, w.alice.address, ETH);
    await tx(w.alice.sendTransaction({ to: w.d, value: eth("1") }));
    expect(await ethers.provider.getBalance(w.d)).to.equal(supply + eth("1"));
    expect(await w.c.ledger.totalSupply(ETH)).to.equal(supply);
    expect(await bal(w, w.alice.address, ETH)).to.equal(aliceEth);
    await checkWorld(w, "plain ETH");
  });

  it("ledger+modules: pausing the ledger stops ETH entering through every payable module, never ETH already inside or leaving", async function () {
    const w = await networkHelpers.loadFixture(freshWorld);
    const { c, owner, alice } = w;
    await tx(c.admin.connect(owner).adminSetPaused(key("ledger"), true));
    await expect(c.ledger.connect(alice).ledgerDepositEth({ value: 1n })).to.be.revertedWithCustomError(c.ledger, "ModulePaused");
    await expect(c.revenue.connect(alice).revenueDeposit(eth("1"), { value: eth("1") })).to.be.revertedWithCustomError(
      c.ledger,
      "ModulePaused",
    );
    // Ledger ETH already inside still moves, and withdrawals stay open.
    await tx(c.revenue.connect(alice).revenueDeposit(eth("1")));
    await tx(c.ledger.connect(alice).ledgerWithdrawEth(eth("1")));
    await checkWorld(w, "paused ledger");
  });

  it("quest: a run keeps the terms it started with, and no quest can be stretched past 7 days", async function () {
    const w = await networkHelpers.loadFixture(freshWorld);
    const { c, owner, alice } = w;
    await tx(c.hero.connect(owner).heroFundPot(send(1_000_000)));
    await tx(c.hero.connect(alice).heroMint("Steady", true, 0, alice.address));
    await tx(c.quest.connect(alice).questStartGold(1n, 1n));
    const q = await c.quest.questGoldAt(1n);
    await expect(
      c.quest.connect(owner).questEditGold(1n, q.reward, q.maxReward, q.level, q.damage, 2n ** 200n, q.name),
    ).to.be.revertedWithCustomError(c.quest, "QuestTimeTooLong");
    // The owner retunes the quest to 7 days and heavy damage while Alice is on it.
    await tx(c.quest.connect(owner).questEditGold(1n, q.reward, q.maxReward, q.level, 50n, BigInt(WEEK), q.name));
    const health = (await c.heroView.heroGet(1n)).currentHealth;
    await time.increase(Number(q.time) + 10);
    await tx(c.quest.connect(alice).questEndGold(1n, 1n)); // ends on the old time
    expect((await c.heroView.heroGet(1n)).currentHealth).to.equal(health - 1n); // and the old damage
  });
});

/**
 * Seams the merged fixes left, found while bringing this file onto the merged
 * code, now fixed: a ledger pause never stops a loan repayment, and a hero
 * goes into an NFT pool bare (no worn gear, no monster stake), so a buyer
 * holding it for one transaction has nothing to strip.
 */
describe("world play: seam fixes", function () {
  this.timeout(120_000);

  it("a borrower repays with fresh ETH while the ledger is paused, and keeps the collateral", async function () {
    const w = await networkHelpers.loadFixture(freshWorld);
    const { c, owner, bob, carol } = w;
    // Carol pledges her hero for 1 ETH and takes the ETH out to spend it.
    await tx(c.hero.connect(carol).heroMint("Pledged", false, 2, carol.address));
    const expiry = BigInt(await time.latest()) + BigInt(DAY);
    await tx(c.nftLoan.connect(bob).nftLoanCreateOffer(makeId(KIND.HERO, 0n), 0n, eth("1"), 1000n, BigInt(DAY), expiry));
    await tx(c.nftLoan.connect(carol).nftLoanAccept(1n, makeId(KIND.HERO, 1n)));
    await tx(c.ledger.connect(carol).ledgerWithdrawEth(await bal(w, carol.address, ETH)));
    // The owner pauses the ledger (an incident) while the loan runs.
    await tx(c.admin.connect(owner).adminSetPaused(key("ledger"), true));
    await time.increase(DAY / 2);
    // Other ETH still cannot come in while paused...
    await expect(c.ledger.connect(carol).ledgerDepositEth({ value: eth("1") })).to.be.revertedWithCustomError(c.ledger, "ModulePaused");
    // ...but the repayment does, so the pause cannot cost Carol her hero.
    await tx(c.nftLoan.connect(carol).nftLoanRepay(1n, { value: eth("1.1") }));
    expect(await c.heroView.heroOwnerOf(1n)).to.equal(carol.address);
    await time.increase(DAY + 3601);
    await expect(c.nftLoan.connect(bob).nftLoanClaimDefault(1n)).to.be.revertedWithCustomError(c.nftLoan, "NftLoanNotActive");
    await tx(c.admin.connect(owner).adminSetPaused(key("ledger"), false));
    await checkWorld(w, "seam fix");
  });

  it("a hero wearing gear cannot be stocked in an NFT pool until it takes the gear off", async function () {
    const w = await networkHelpers.loadFixture(freshWorld);
    const { c, alice } = w;
    await tx(c.hero.connect(alice).heroMint("Geared", true, 0, alice.address));
    await tx(c.shop.connect(alice).shopBuy(4n, 1n, ethers.MaxUint256));
    await tx(c.shop.connect(alice).shopBuy(3n, 1n, ethers.MaxUint256));
    for (const g of await c.equip.equipGearOf(alice.address)) await tx(c.equip.connect(alice).equipPutOn(1n, g.gear.id));
    const spec = { collection: makeId(KIND.HERO, 0n), poolType: 2, curve: 0, spotPrice: eth("0.05"), delta: eth("0.001"), feeBps: 100n };
    await expect(c.nftPool.connect(alice).nftPoolCreate(spec, [makeId(KIND.HERO, 1n)], eth("0.5")))
      .to.be.revertedWithCustomError(c.nftPool, "NftPoolHeroNotBare")
      .withArgs(1n);
    for (const g of await c.equip.equipGearOn(1n)) if (g.gear.id !== 0n) await tx(c.equip.connect(alice).equipTakeOff(1n, g.gear.id));
    await tx(c.nftPool.connect(alice).nftPoolCreate(spec, [makeId(KIND.HERO, 1n)], eth("0.5")));
    expect(await c.heroView.heroOwnerOf(1n)).to.equal(w.escrow["farms.nftPool"]);
    expect((await c.equip.equipGearOf(alice.address)).length, "the gear stayed with Alice").to.equal(2);
    await checkWorld(w, "seam fix");
  });

  it("a hero with a monster stake cannot be stocked in an NFT pool until the stake is withdrawn", async function () {
    const w = await networkHelpers.loadFixture(freshWorld);
    const { c, alice } = w;
    await tx(c.hero.connect(alice).heroMint("Staked", true, 2, alice.address));
    await tx(c.monster.connect(alice).monsterStake(1n));
    await time.increase(WEEK + 1);
    const spec = { collection: makeId(KIND.HERO, 0n), poolType: 2, curve: 0, spotPrice: eth("0.05"), delta: eth("0.001"), feeBps: 100n };
    await expect(c.nftPool.connect(alice).nftPoolCreate(spec, [makeId(KIND.HERO, 1n)], eth("0.5"))).to.be.revertedWithCustomError(
      c.nftPool,
      "NftPoolHeroNotBare",
    );
    await tx(c.monster.connect(alice).monsterUnstake(1n));
    await tx(c.nftPool.connect(alice).nftPoolCreate(spec, [makeId(KIND.HERO, 1n)], eth("0.5")));
    expect(await c.heroView.heroOwnerOf(1n)).to.equal(w.escrow["farms.nftPool"]);
    await checkWorld(w, "seam fix");
  });
});

describe("world play: the Kingdom Realm", function () {
  this.timeout(600_000);
  let w: World;

  before(async function () {
    w = await networkHelpers.loadFixture(freshWorld);
  });

  after(async function () {
    await collectSendPower(w);
  });

  it("a hero joins, buys and wears gear, banks its loot, forges a staff and leases a plot", async function () {
    const { owner, alice, treasury, d } = w;
    const realm = await ethers.getContractAt("RealmFacet", d);
    const view = await ethers.getContractAt("RealmViewFacet", d);
    const admin = await ethers.getContractAt("RealmAdminFacet", d);
    // the seed's shape (lib/seeds/realm.ts): a free common, a for-sale piece, a forged one, two materials, a recipe
    await tx(admin.connect(owner).realmAddItem(3, 0, [0, 5, 0, 0, 0], 0n, 0, false, "Iron Sword"));
    await tx(admin.connect(owner).realmAddItem(3, 1, [0, 7, 0, 0, 1], send(110_000), 3, true, "Cutlass"));
    await tx(admin.connect(owner).realmAddItem(3, 3, [0, 4, 0, 12, 0], send(1_000_000), 50, false, "Inferno Staff"));
    await tx(admin.connect(owner).realmAddMaterial(40, "Slime Gel"));
    await tx(admin.connect(owner).realmAddMaterial(40, "Bat Fang"));
    await tx(admin.connect(owner).realmAddRecipe(3, send(10_000), [1, 2], [1, 1]));
    // the game server's operator grants what the hero earned in the realm
    await tx((await ethers.getContractAt("RhAccountsAdminFacet", d)).connect(owner).rhSetOperator(owner.address, true));

    await tx(realm.connect(alice).realmJoin(0, 1, 0, 2, "Alice"));
    const before = await bal(w, treasury.address, SEND);
    await tx(realm.connect(alice).realmBuy(2n, 1n, send(110_000)));
    expect((await bal(w, treasury.address, SEND)) - before, "the treasury got the price").to.equal(send(110_000));
    await tx(realm.connect(alice).realmEquip([0, 0, 0, 2, 1, 0, 0]));
    const stats = await view.realmStatsOf(1n);
    expect(stats[1], "knight 10 atk + cutlass 7 + sword 5").to.equal(22n);
    await tx(realm.connect(owner).realmGrant(1n, [1n, 2n], [1n, 1n], ethers.id("realm-batch-1")));
    await tx(realm.connect(alice).realmCraft(1n, send(10_000)));
    expect(await bal(w, alice.address, await view.realmGearId(3n)), "the forged staff").to.equal(1n);
    await tx(realm.connect(alice).realmClaimPlot(1n));
    expect((await view.realmPlotOf(1n))[0]).to.equal(1n);
    await checkWorld(w, "the Kingdom Realm");
  });
});

describe("world play: Send Power from every module the stories play", function () {
  it("paid the players' Send IDs through each Kingdom and Valley module's own game kinds", async function () {
    const played = WORLD_PLAYED.filter((id) => !EARNED.has(id));
    expect(played, `modules whose actions earned nothing:\n${played.join("\n")}`).to.deep.equal([]);
    const strays = [...EARNED.keys()].filter((id) => !WORLD_PLAYED.includes(id));
    expect(strays, "a game kind paid by a module the stories do not play").to.deep.equal([]);
  });

  it("paid every one of those modules' kinds but the two the stories never play", async function () {
    const lib = readFileSync(new URL("../contracts/libraries/LibSendPower.sol", import.meta.url), "utf8");
    const kinds = [...lib.matchAll(/"(game\.([A-Za-z]+)\.[A-Za-z]+)"/g)].filter((m) => WORLD_PLAYED.includes(m[2])).map((m) => m[1]);
    const paid = new Set([...EARNED.values()].flatMap((s) => [...s]));
    // no story levels a hero up or extends a lock: test/kingdoms/HeroSendPower.t.sol and test/send-power.ts play them
    expect(kinds.filter((k) => !paid.has(k))).to.deep.equal(["game.hero.levelUp", "game.staking.extend"]);
  });
});
