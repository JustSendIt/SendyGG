/**
 * The cast guard (game/gate/cast.mjs) on a real diamond, for round 3 of the c0b2dc9 check.
 *
 * R6, the owner's decision of 2026-11-17 ("Don't refuse them: the places need them. Price them instead ... Small demo
 * grants in the places must still pass. Prove it with the place's own flow"): the Grants Council's own sequence, its
 * arguments read from game/public/js/game/play/grant.js (the scribe's desk's default milestones for its default
 * recipient, then every cast member but Rugger voting FOR), runs through the real guard reading the real grantAt, and
 * every vote is then sent by its cast wallet: the grant passes, and it took its payout from a fresh visitor's budget
 * once. A grant of the chest's biggest ask to the visitor's second wallet is refused on the testnet's per-move cap and
 * counted at its payout on practice (refused when the day's budget can't hold it). The Billboard's crowd vote counts
 * the bounty's reward once.
 *
 * R8: an early exit's penalty, read by the guard from the real views (ladderExitPreview, stakePosition), is what the
 * exit then takes.
 *
 * T8 of the a00ccec check (the owner's decision 5): the Billboard's crowd votes on two bounties of its own 5M preset on
 * the testnet's 10,000,000 SEND day; the vote whose charge fills the day is followed by the rest of the crowd, and the
 * second bounty then completes.
 *
 * T21 (the owner's decision 10): a third player's launch breaches; the office's own backers' split (the place's BACKERS,
 * its leaves from the escrow's own rugEscrowLeaf, its tree() run as written) passes the guard, a visitor-picked split
 * is refused, and Dave's real post then pays each backer their parts.
 */
import { expect } from "chai";
import { concat, keccak256 } from "ethers";
import { artifacts, network } from "hardhat";
import { readFileSync } from "node:fs";
import path from "node:path";

import { WORLD, deployWorld } from "../lib/world.ts";
// @ts-expect-error: the game server's own module, plain JavaScript with no declaration file
import { createCastGuard } from "../game/gate/cast.mjs";
// @ts-expect-error: the game server's own module, plain JavaScript with no declaration file
import { readConfig } from "../game/gate/config.mjs";

const { ethers, networkHelpers } = await network.create();
const { time } = networkHelpers;

const SEND = 2n;
const E18 = 10n ** 18n;
const send = (n: number | bigint) => BigInt(n) * E18;
const DAY = 86_400;
const YEAR = 365 * DAY;
const MODULES = ["ledger", "staking", "grant", "bounty", "ladder", "rugEscrow"];
const PLAY = path.resolve(import.meta.dirname, "..", "game", "public", "js", "game", "play");

/** The Grants Council's default proposal and council, from the place's own source. */
function councilFlow() {
  const src = readFileSync(path.join(PLAY, "grant.js"), "utf8");
  const plan = [...src.matchAll(/^\s*addRow\("(\d+)", "(\d+)", (\d+)\);$/gm)].map((m) => ({ eth: BigInt(m[2]) * E18, send: BigInt(m[1]) * E18, releaseAfter: BigInt(Number(m[3]) * DAY) }));
  const to = Number(/let to = playerIndex\(\) === 5 \? 6 : (\d);/.exec(src)?.[1]);
  expect(plan.length, "grant.js: the desk's default milestones").to.be.greaterThan(0);
  expect(src, "the council skips the player and Rugger").to.match(/if \(i === playerIndex\(\) \|\| i === 2\) continue; \/\/ Rugger abstains/);
  expect(src, "and votes FOR from each cast wallet").to.match(/sendAs\("GrantFacet", "grantVote", \[id, true\], \{ from: C\.accounts\[i\]/);
  const bounty = readFileSync(path.join(PLAY, "bounty.js"), "utf8");
  const reward = BigInt(/amountInput\("(\d+)", "Reward"/.exec(bounty)![1]) * E18;
  const crowd: number[] = JSON.parse(/async function crowdOf[\s\S]{0,200}?for \(const i of (\[[\d, ]+\])\)/.exec(bounty)![1]);
  return { plan, to, council: [1, 3, 4, 5, 6, 7], reward, crowd };
}

/** The Launch Escrow's own split, from the place's source: its BACKERS ([C.accounts index, weight]) and its tree(), run as written. */
function officeSplit() {
  const src = readFileSync(path.join(PLAY, "rugEscrow.js"), "utf8");
  const idx = (name: string) => Number(new RegExp(`^const ${name} = (\\d+);$`, "m").exec(src)![1]);
  const list = /^const BACKERS = \[((?:\[[A-Z]+, \d+n\](?:, )?)+)\];$/m.exec(src)![1];
  const backers = [...list.matchAll(/\[([A-Z]+), (\d+)n\]/g)].map((m) => [idx(m[1]), BigInt(m[2])] as [number, bigint]);
  const code = /^const pairHash = [\s\S]*?^}$/m.exec(src)![0];
  const tree = new Function("keccak256", "concat", `${code}\nreturn tree;`)(keccak256, concat) as (leaves: string[]) => { root: string; proof(i: number): string[] };
  return { backers, tree };
}

async function castWorld() {
  const signers = await ethers.getSigners();
  const [owner] = signers;
  const cast = signers.slice(1, 8); // C.accounts[1..7] for a visitor: Sendy, Rugger, Paper Hands, Dave, Farmer Send, Merlina, Pepe
  const [visitor, second, treasury, third] = signers.slice(8, 12);
  const sendToken = await ethers.deployContract("MockSendToken", [10n ** 28n, 0n]);
  const world = await deployWorld(ethers, owner.address, { sendToken: await sendToken.getAddress() }, MODULES);
  const d = world.diamond;
  const c = {
    admin: await ethers.getContractAt("AdminFacet", d),
    ledger: await ethers.getContractAt("LedgerFacet", d),
    staking: await ethers.getContractAt("StakingFacet", d),
    stakingView: await ethers.getContractAt("StakingViewFacet", d),
    grant: await ethers.getContractAt("GrantFacet", d),
    grantView: await ethers.getContractAt("GrantViewFacet", d),
    bounty: await ethers.getContractAt("BountyFacet", d),
    ladder: await ethers.getContractAt("LadderFacet", d),
    ladderView: await ethers.getContractAt("LadderViewFacet", d),
    stakingExit: await ethers.getContractAt("StakingExitFacet", d),
    bountyView: await ethers.getContractAt("BountyViewFacet", d),
    rug: await ethers.getContractAt("RugEscrowFacet", d),
    rugView: await ethers.getContractAt("RugEscrowViewFacet", d),
  };
  await (await c.admin.adminSetTreasury(treasury.address)).wait();
  for (const p of [owner, ...cast, visitor, third]) {
    if (p !== owner) await (await sendToken.transfer(p.address, send(300_000_000))).wait();
    await (await sendToken.connect(p).approve(d, send(300_000_000))).wait();
    await (await c.ledger.connect(p).ledgerDepositSend(send(200_000_000))).wait();
  }
  // the council and the visitor hold veSEND (the place's "Rally the council first"); the chest holds the seeded 50M
  for (const p of [...cast, visitor]) await (await c.staking.connect(p).stakeLock(send(500_000), 4 * YEAR)).wait();
  await (await c.grant.connect(owner).grantFund(0n, send(50_000_000))).wait();
  await time.increase(3700);

  const names = [...WORLD.core.facets, ...WORLD.modules.filter((m) => MODULES.includes(m.id)).flatMap((m) => m.facets)];
  const facets = await Promise.all(names.map(async (name) => ({ name, abi: (await artifacts.readArtifact(name)).abi })));
  const manifest = { diamond: d, sendToken: await sendToken.getAddress(), cast: cast.map((s) => s.address), contracts: world.contracts, seeds: {} };
  /** The guard as the gate builds it (gate/index.mjs), on this chain: practice ("local") or the testnet's numbers. */
  const guard = (net = "local", env: Record<string, string> = {}) =>
    createCastGuard({ net, cfg: readConfig({ PUBLIC_ORIGIN: "https://play.example.test", ...env }), world: async () => manifest, facets: async () => facets, read: (m: string, p: unknown[]) => ethers.provider.send(m, p), ethUnit: net === "testnet" ? 10n ** 15n : E18 });
  const who = { account: 41, wallet: visitor.address.toLowerCase(), player: visitor.address };
  /** A cast move for the visitor: checked and reserved by the guard, then sent by that cast wallet. */
  const ask = async (g: any, from: (typeof cast)[number], data: string) => {
    const r = await g.check({ from: from.address, to: d, data }, who);
    g.reserve(who.account, 0n, r);
    await (await from.sendTransaction({ to: d, data })).wait();
    return r;
  };
  return { owner, cast, visitor, second, third, d, c, guard, who, ask };
}

describe("the cast guard on a real diamond (round 3 of the c0b2dc9 check)", function () {
  it("R6: the Grants Council's own flow passes through the guard inside a fresh visitor's budget, and the grant passes", async function () {
    const w = await networkHelpers.loadFixture(castWorld);
    const f = councilFlow();
    const g = w.guard();
    // the visitor's own move at the scribe's desk: the place's default grant for its default recipient
    await (await w.c.grant.connect(w.visitor).grantPropose(w.cast[f.to - 1].address, "Raise a new barn", f.plan)).wait();
    const id = (await w.c.grantView.grantStats()).proposals - 1n;
    const total = f.plan.reduce((n, m) => n + m.send, 0n);
    expect((await w.c.grantView.grantAt(id)).sendTotal).to.equal(total);
    await time.increase(DAY + 60);
    // "The council votes": each cast member but Rugger, FOR, through the guard and then on chain
    const vote = w.c.grant.interface.encodeFunctionData("grantVote", [id, true]);
    for (const i of f.council) {
      const r = await w.ask(g, w.cast[i - 1], vote);
      expect(r.fn).to.equal("GrantFacet.grantVote");
    }
    expect(g.usage(w.who.account).paidSend, "counted once, at the grant's payout").to.equal(total);
    expect(g.usage(w.who.account).moves).to.equal(f.council.length);
    expect(total * 2n <= g.caps.account[SEND], "at most half a fresh visitor's day").to.equal(true);
    // the vote was real: the grant passes
    await time.increase(7 * DAY);
    await (await w.c.grant.grantFinalize(id)).wait();
    expect((await w.c.grantView.grantAt(id)).status).to.equal(1n); // Approved

    // the Bounty Billboard: the visitor pins the default reward, two of the cast enter, the crowd votes through the guard
    const t = BigInt(await time.latest());
    await (await w.c.bounty.connect(w.visitor).bountyCreate("Best farm stand meme", t + BigInt(3 * DAY + 60), SEND, f.reward)).wait();
    for (const i of [7, 6]) await (await w.c.bounty.connect(w.cast[i - 1]).bountySubmit(0n, "a meme")).wait();
    const before = g.usage(w.who.account).paidSend;
    for (const i of f.crowd) await w.ask(g, w.cast[i - 1], w.c.bounty.interface.encodeFunctionData("bountyVote", [0n, 0n]));
    expect(g.usage(w.who.account).paidSend - before, "the reward, once").to.equal(f.reward);
  });

  it("R6: the chest's biggest ask to the visitor's second wallet is refused on the testnet and counted at its payout on practice", async function () {
    const w = await networkHelpers.loadFixture(castWorld);
    const ask = (await w.c.grantView.grantPot()).maxAskSend; // 30% of the unreserved chest
    expect(ask).to.equal(send(15_000_000));
    await (await w.c.grant.connect(w.visitor).grantPropose(w.second.address, "for my other wallet", [{ eth: 0n, send: ask, releaseAfter: 0n }])).wait();
    const id = (await w.c.grantView.grantStats()).proposals - 1n;
    await time.increase(DAY + 60);
    const vote = w.c.grant.interface.encodeFunctionData("grantVote", [id, true]);
    // the testnet: 5,000,000 SEND a move at most
    const tn = w.guard("testnet");
    let err: any = null;
    await tn.check({ from: w.cast[0].address, to: w.d, data: vote }, w.who).catch((e: unknown) => (err = e));
    expect(err?.message).to.match(/a cast vote counts the payout it decides, and the cast backs at most 5,000,000 SEND in one move for a visitor \(GrantFacet\.grantVote decides 15,000,000 SEND\)/);
    // practice with a 10,000,000 day: refused before anything is sent
    const tight = w.guard("local", { PRACTICE_CAST_PAID_SEND_PER_ACCOUNT_DAY: "10000000" });
    const r = await tight.check({ from: w.cast[0].address, to: w.d, data: vote }, w.who);
    err = null;
    try {
      tight.reserve(w.who.account, 0n, r);
    } catch (e) {
      err = e;
    }
    expect(err?.data?.paidOut, String(err?.message)).to.equal(true);
    // practice's default day: counted at the payout, once for the whole council
    const g = w.guard();
    for (const i of [1, 3, 4, 5, 6, 7]) await w.ask(g, w.cast[i - 1], vote);
    expect(g.usage(w.who.account).paidSend).to.equal(ask);
    await time.increase(7 * DAY);
    await (await w.c.grant.grantFinalize(id)).wait();
    expect((await w.c.grantView.grantAt(id)).status, "what the votes decided is what was counted").to.equal(1n);
  });

  it("R8: an early exit's penalty, read from the real views, is what the exit takes", async function () {
    const w = await networkHelpers.loadFixture(castWorld);
    const g = w.guard();
    const paper = w.cast[2];
    // a FLAT_25 ladder; Paper Hands locks a week and bails (ladder.js "Paper Hands bails")
    await (await w.c.ladder.connect(w.owner).ladderCreatePool(w.cast[0].address, 1)).wait();
    const pool = await w.c.ladderView.ladderPoolCount(); // ids count from 1: the one just made
    await (await w.c.ladder.connect(paper).ladderStake(pool, send(1_000_000), 7 * DAY)).wait();
    const pos = (await w.c.ladderView.ladderPositionsOf(pool, paper.address)).at(-1)!;
    const exit = w.c.ladder.interface.encodeFunctionData("ladderEarlyExit", [pos]);
    const r = await g.check({ from: paper.address, to: w.d, data: exit }, w.who);
    expect(r.costs).to.deep.equal([{ id: SEND, amount: send(250_000), now: true }]);
    const rc = await (await paper.sendTransaction({ to: w.d, data: exit })).wait();
    const ev = rc!.logs.map((l) => { try { return w.c.ladder.interface.parseLog(l); } catch { return null; } }).find((e) => e?.name === "LadderWithdrawn");
    expect(ev!.args.penalty).to.equal(r.costs[0].amount);
    // the Temple: a relic left early pays 25% to the treasury
    const relic = (await w.c.stakingView.stakePositionsOf(paper.address)).at(-1)!;
    const early = w.c.stakingExit.interface.encodeFunctionData("stakeEarlyWithdraw", [relic]);
    const s = await g.check({ from: paper.address, to: w.d, data: early }, w.who);
    expect(s.costs).to.deep.equal([{ id: SEND, amount: send(125_000), now: true }]);
    const sr = await (await paper.sendTransaction({ to: w.d, data: early })).wait();
    const se = sr!.logs.map((l) => { try { return w.c.stakingExit.interface.parseLog(l); } catch { return null; } }).find((e) => e?.name === "StakeEarlyWithdrawn");
    expect(se!.args.penalty).to.equal(s.costs[0].amount);
  });

  it("T8: once a crowd vote's own charge fills the testnet's day exactly, the rest of the crowd still votes and the bounty completes", async function () {
    const w = await networkHelpers.loadFixture(castWorld);
    const f = councilFlow();
    const five = BigInt(/\["5M", "(\d+)"\]/.exec(readFileSync(path.join(PLAY, "bounty.js"), "utf8"))![1]) * E18; // the Billboard's own preset
    const g = w.guard("testnet");
    expect(g.caps.account[SEND], "the testnet's day is two of the 5M preset").to.equal(2n * five);
    const t = BigInt(await time.latest());
    const ids: bigint[] = [];
    for (const n of [1, 2]) {
      await (await w.c.bounty.connect(w.visitor).bountyCreate(`Meme contest ${n}`, t + BigInt(3 * DAY + 60), SEND, five)).wait();
      const id = (await w.c.bountyView.bountyCount()) - 1n;
      for (const i of [7, 6]) await (await w.c.bounty.connect(w.cast[i - 1]).bountySubmit(id, "a meme")).wait();
      ids.push(id);
    }
    // "The crowd votes" on both, each vote through the guard and then on chain: the first on the second bounty brings
    // the day to exactly 10,000,000 SEND, and the other three still go out
    for (const id of ids) for (const i of f.crowd) await w.ask(g, w.cast[i - 1], w.c.bounty.interface.encodeFunctionData("bountyVote", [id, 0n]));
    expect(g.usage(w.who.account).paidSend).to.equal(2n * five);
    expect(g.usage(w.who.account).moves).to.equal(2 * f.crowd.length);
    // the second bounty has its whole crowd behind the top meme, so its poster pays it
    await time.increase(5 * DAY + 120);
    const winner = w.cast[7 - 1];
    const before = await w.c.ledger.balanceOf(winner.address, SEND);
    await (await w.c.bounty.connect(w.visitor).bountyComplete(ids[1])).wait();
    expect((await w.c.ledger.balanceOf(winner.address, SEND)) - before).to.equal(five);
  });

  it("T21: a third player's breached launch: the office's own backers' split passes the guard and pays the backers; a visitor-picked one is refused", async function () {
    const w = await networkHelpers.loadFixture(castWorld);
    const { backers, tree } = officeSplit();
    const dave = w.cast[4 - 1]; // the front desk's default refunder
    // the third player files a launch at the front desk: 1,000,000 SEND behind keeping 80% of their share of SEND
    const principal = send(1_000_000);
    const [held, supply] = await Promise.all([w.c.ledger.balanceOf(w.third.address, SEND), w.c.ledger.totalSupply(SEND)]);
    const minBps = (((held - principal) * 10_000n) / supply * 8n) / 10n;
    await (await w.c.rug.connect(w.third).rugEscrowOpen({ name: "Moon Rocket", asset: SEND, principal, window: 7 * DAY, tranches: 3, refunder: dave.address }, [{ id: SEND, minBps, holders: [w.third.address] }])).wait();
    const id = await w.c.rugView.rugEscrowCount();
    // and rugs: their SEND leaves the ledger, anyone flags it, and three days later the breach is confirmed
    await (await w.c.ledger.connect(w.third).ledgerWithdrawSend(held - principal)).wait();
    await (await w.c.rug.connect(w.visitor).rugEscrowFlag(id, 0n)).wait();
    await time.increase(3 * DAY + 60);
    await (await w.c.rug.connect(w.visitor).rugEscrowConfirm(id, 0n)).wait();
    const e = await w.c.rugView.rugEscrowGet(id);
    expect(e.status).to.equal(2n); // Breached
    expect(e.creator).to.equal(w.third.address);
    // "Post the backers' split", as rugEscrow.js split() builds it: the escrow's own leaves for the place's backers
    const leaves = await Promise.all(backers.map(([i, wt], k) => w.c.rugView.rugEscrowLeaf(id, BigInt(k), w.cast[i - 1].address, wt)));
    const split = tree(leaves);
    const total = backers.reduce((n, [, wt]) => n + wt, 0n);
    const postData = (root: string, tw: bigint) => w.c.rug.interface.encodeFunctionData("rugEscrowPostRefundRoot", [id, root, tw]);
    for (const net of ["local", "testnet"]) {
      const g = w.guard(net);
      const r = await g.check({ from: dave.address, to: w.d, data: postData(split.root, total) }, w.who);
      expect(r.fn).to.equal("RugEscrowFacet.rugEscrowPostRefundRoot");
      expect(r.costs, `${net}: it pays only the cast`).to.deep.equal([]);
      // a split the visitor picked: the visitor in Pepe's place, at the same weights
      const mine = tree([await w.c.rugView.rugEscrowLeaf(id, 0n, w.visitor.address, backers[0][1]), leaves[1], leaves[2]]);
      let err: any = null;
      await g.check({ from: dave.address, to: w.d, data: postData(mine.root, total) }, w.who).catch((x: unknown) => (err = x));
      expect(err?.message, net).to.match(/the cast posts only the office's own backers' split \(Pepe 5, Paper Hands 3, Merlina 2 parts\) for a launch it didn't file/);
    }
    // Dave posts it for real, and each backer's refund pays their parts of what was seized
    await (await dave.sendTransaction({ to: w.d, data: postData(split.root, total) })).wait();
    for (const [k, [i, wt]] of backers.entries()) {
      const who = w.cast[i - 1].address;
      const before = await w.c.ledger.balanceOf(who, SEND);
      await (await w.c.rug.connect(w.visitor).rugEscrowClaimRefund(id, BigInt(k), who, wt, split.proof(k))).wait();
      expect((await w.c.ledger.balanceOf(who, SEND)) - before).to.equal((e.seized * wt) / total);
    }
  });
});
