/**
 * The sendling module in the whole world (deployWorld, every module of lib/world.json): two players with Send IDs
 * claim, open, settle and adopt Sendlings, buy a box and stake it, pat, name, fuel, give a minted Kingdoms hero a
 * job, feed a treat, settle the ride-along XP their season XP earned, play through the game server's relay, and
 * send one off. Every `game.sendling.*` kind of LibSendPower's table is paid to the player's Send ID, and Season
 * Hall counts it as season XP (which the ride-along then reads).
 */
import { expect } from "chai";
import { network } from "hardhat";
import type { ContractTransactionResponse } from "ethers";

import { deployWorld } from "../../lib/world.ts";
import { RELAYABLE, SHOP_PRICE, SHOP_SIZE, SHOP_STAKE_UNIT, treatId } from "../../lib/seeds/sendling.ts";

const { ethers, networkHelpers } = await network.create();
const { mine, time } = networkHelpers;

const SEND = 2n;
const E18 = 10n ** 18n;
const send = (n: number | bigint) => BigInt(n) * E18;
const ALL_TINTS = (1 << 13) - 1;

const AWARDED = new ethers.Interface([
  "event RhPointsAwarded(uint256 indexed account, bytes32 indexed kind, bytes32 indexed ref, uint256 base, uint256 amount, uint256 mult100)",
]);
const TOPIC = AWARDED.getEvent("RhPointsAwarded")!.topicHash;

async function tx(p: Promise<ContractTransactionResponse>) {
  return (await (await p).wait())!;
}

describe("sendling: in the whole world", function () {
  this.timeout(300_000);
  const paid = new Map<string, bigint>(); // kind -> the account it was paid to

  async function earns(p: Promise<ContractTransactionResponse>, kind: string, account: bigint) {
    const rc = await tx(p);
    const hit = rc.logs.filter((l) => l.topics[0] === TOPIC).map((l) => ({ account: BigInt(l.topics[1]), kind: ethers.decodeBytes32String(l.topics[2]) })).find((a) => a.kind === kind);
    expect(hit, `${kind} paid`).to.not.equal(undefined);
    expect(hit!.account).to.equal(account);
    paid.set(kind, account);
    return rc;
  }

  it("plays a Sendling's whole life and pays every kind of the module", async function () {
    const [owner, alice, bob, operator] = await ethers.getSigners();
    const sendToken = await ethers.deployContract("MockSendToken", [10n ** 28n, 0n]);
    const weth = await ethers.deployContract("TestMemeToken", ["Wrapped Ether (test)", "WETH", 18, 10n ** 24n, owner.address]);
    const v2Factory = await ethers.deployContract("MockV2Factory");
    const world = await deployWorld(ethers, owner.address, { sendToken: await sendToken.getAddress(), weth: await weth.getAddress(), v2Factory: await v2Factory.getAddress() });
    const D = world.diamond;
    const at = <T>(name: string) => ethers.getContractAt(name, D) as unknown as Promise<T>;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    type C = any;
    const ledger: C = await at("LedgerFacet");
    const accounts: C = await at("RhAccountsFacet");
    const accountsAdmin: C = await at("RhAccountsAdminFacet");
    const accountsView: C = await at("RhAccountsViewFacet");
    const sl: C = await at("SendlingFacet");
    const care: C = await at("SendlingCareFacet");
    const fuel: C = await at("SendlingFuelFacet");
    const v: C = await at("SendlingViewFacet");
    const rules: C = await at("SendlingRulesViewFacet");
    const jobs: C = await at("SendlingJobsFacet");
    const hero: C = await at("HeroFacet");
    const adm: C = await at("SendlingAdminFacet");
    const seasonsView: C = await at("SeasonsViewFacet");
    const play: C = await at("SendlingPlayFacet");

    // what the seed does: the relay's moves and the Toy Shop
    const ifaceOf = async (name: string) => (await ethers.getContractFactory(name)).interface;
    const sel: string[] = [];
    for (const [c, fn] of RELAYABLE) sel.push((await ifaceOf(c)).getFunction(fn)!.selector);
    await tx(accountsAdmin.rhSetRelayable(sel, true));
    await tx(adm.sendlingBatchCreate(SHOP_SIZE, SHOP_PRICE, ALL_TINTS, 1, true, SHOP_STAKE_UNIT));
    await tx(accountsAdmin.rhSetOperator(operator.address, true));
    await tx(accountsAdmin.rhSetInviteGate(false));

    for (const who of [alice, bob]) {
      await tx(sendToken.transfer(who.address, send(10_000_000)));
      await tx(sendToken.connect(who).approve(D, ethers.MaxUint256));
      await tx(ledger.connect(who).ledgerDepositSend(send(10_000_000)));
      await tx(accounts.connect(who).rhJoin("", 1, "0x"));
    }
    const aliceId: bigint = await accountsView.rhAccountOf(alice.address);
    const bobId: bigint = await accountsView.rhAccountOf(bob.address);

    // the free starter: claim, open, settle (anyone), adopt
    await earns(sl.connect(alice).sendlingClaimStarter(), "game.sendling.claim", aliceId);
    const a: bigint = (await v.sendlingIdsOf(aliceId, 1n, 10n))[0][0];
    expect(await ledger.ledgerOwnerOf(a)).to.equal(alice.address);
    await earns(sl.connect(alice).sendlingOpen(a), "game.sendling.open", aliceId);
    await mine(2);
    await tx(sl.connect(bob).sendlingSettle(a));
    const choices = await v.sendlingChoices(a);
    expect(choices.length).to.equal(10);
    await earns(sl.connect(alice).sendlingAdopt(a, 4n), "game.sendling.adopt", aliceId);
    expect(await v.sendlingActiveOf(aliceId)).to.equal(a);
    expect((await v.sendlingInfo(a)).shine).to.equal(choices[4].shine);
    expect((await v.sendlingInfo(a)).minFuel).to.equal(0n, "the free box stays free");

    // its element's set, a piece for every slot, into her wallet (the game server gives it as she adopts; here the
    // owner, as the live upgrade does for Sendlings adopted before the sets): nothing is put on, and only once
    // (this world has no wardrobe catalogue: the set's eleven types are added here, one a slot, as the seed sets them)
    const sets: C = await at("SendlingElementSetsFacet");
    const wv: C = await at("WardrobeViewFacet");
    const wadm: C = await at("WardrobeAdminFacet");
    const first = Number((await wv.wardrobeConfig()).types) + 1;
    await tx(wadm.wardrobeAdminAddTypes(Array.from({ length: 11 }, (_, k) => [first + k, `Set piece ${k}`, 1 << k, k === 5, 0, 100_000, [0, 0, 0, 0], false])));
    const e = Number((await sets.sendlingElementSetOf(a)).element);
    await tx(sets.sendlingElementSetsAdminSetTypes(e, Array.from({ length: 11 }, (_, k) => first + k)));
    const set = await sets.sendlingElementSetOf(a);
    await tx(sets.sendlingElementSetGive(a));
    for (const t of set.types) expect(await ledger.balanceOf(alice.address, await wv.wardrobeLedgerId(t))).to.equal(1n);
    expect([...(await wv.wardrobeWornOf(a))].every((x: bigint) => x === 0n)).to.equal(true, "nothing put on");
    await expect(sets.sendlingElementSetGive(a)).to.be.revertedWithCustomError(sets, "SendlingElementSetGiven");

    // a bought box, all of its SEND to the treasury (the owner, as no treasury is set)
    const t0: bigint = await ledger.balanceOf(owner.address, SEND);
    await earns(sl.connect(alice).sendlingBuyBox(2n, 1n, SHOP_PRICE), "game.sendling.buy", aliceId);
    expect((await ledger.balanceOf(owner.address, SEND)) - t0).to.equal(SHOP_PRICE);
    const [held] = await v.sendlingIdsOf(aliceId, 1n, 100n);
    const b: bigint = held[1];
    void rules;

    // care: no pat (retired), but the game XP she earned today gives a its Frenship point; a name, Fuel
    await expect(care.connect(alice).sendlingPat(a)).to.be.revertedWithCustomError(care, "SendlingPatRetired");
    await tx(play.connect(bob).sendlingPlayCredit(a)); // anyone may send it (the game's keeper does)
    expect(await v.sendlingFriendshipOf(a)).to.equal(1n, "a Frenship point for a day of play");
    await expect(play.sendlingPlayCredit(a)).to.be.revertedWithCustomError(play, "SendlingPlayedToday");
    await earns(care.connect(alice).sendlingName(a, "Rocket Pup"), "game.sendling.name", aliceId);
    expect(await ledger.name(a)).to.equal("Rocket Pup");
    await earns(fuel.connect(alice).sendlingFuel(a, send(5_000)), "game.sendling.fuel", aliceId);

    // a minted hero takes a job; the season XP earned so far rides along into the active Sendling, with the bonus
    await tx(hero.connect(alice).heroMint("Rider", true, 0n, alice.address, { value: ethers.parseEther("0.016") }));
    const heroId: bigint = (await (await at<C>("HeroViewFacet")).heroIdsOf(alice.address))[0];
    await tx(jobs.connect(alice).sendlingSetJobs(a, [heroId]));
    const [, , bonus] = await v.sendlingJobsOf(a);
    expect(bonus).to.equal(2n, "a level-1 hero: +2 %");
    const xp0: bigint = (await v.sendlingInfo(a)).xp;
    expect(xp0 > 0n).to.equal(true, "setting jobs settled what her Send Power since adopting earned as season XP");
    await tx(sl.connect(alice).sendlingBuyBox(2n, 1n, SHOP_PRICE)); // more Send Power, so more season XP
    const ride = await v.sendlingRideAlongOf(a);
    expect(ride.gained > 0n).to.equal(true);
    expect(ride.xp).to.equal((ride.gained * 2_000n * 102n) / 1_000_000n);
    // the XP rule: settling is bookkeeping, not play, so game.sendling.settleXp is switched off and pays nothing
    const settled = await tx(care.connect(alice).sendlingSettleXp(a));
    expect(settled.logs.some((l) => l.topics[0] === TOPIC && ethers.decodeBytes32String(l.topics[2]) === "game.sendling.settleXp")).to.equal(false);
    expect((await v.sendlingInfo(a)).xp).to.equal(xp0 + ride.xp);

    // a treat, minted by the owner and burned by feeding
    await tx(adm.sendlingMintTreats(3, alice.address, 1n));
    expect(await ledger.totalSupply(treatId(3))).to.equal(1n);
    await tx(jobs.connect(alice).sendlingFeedTreat(a, 3));
    expect(await ledger.totalSupply(treatId(3))).to.equal(0n);

    // through the game server's relay, Bob claims and opens without a wallet pop-up
    await tx(accounts.connect(operator).rhRelay(bobId, sl.interface.encodeFunctionData("sendlingClaimStarter", [])));
    const [bobIds] = await v.sendlingIdsOf(bobId, 1n, 100n);
    expect(bobIds.length).to.equal(1);
    expect(await ledger.ledgerOwnerOf(bobIds[0])).to.equal(bob.address, "a relayed claim lands in the first linked wallet");
    await tx(accounts.connect(operator).rhRelay(bobId, sl.interface.encodeFunctionData("sendlingOpen", [bobIds[0]])));
    // the hooks never travel the relay
    await expect(accounts.connect(operator).rhRelay(bobId, fuel.interface.encodeFunctionData("sendlingGrantXp", [a, 10n, ethers.ZeroHash]))).to.be.revertedWithCustomError(accounts, "RhNotRelayable");

    // the bought one is adopted, then sent off into the first: XP and Fuel follow, a Spark comes back
    await tx(sl.connect(alice).sendlingOpen(b));
    await mine(2);
    await tx(sl.connect(alice).sendlingSettle(b));
    const stake: bigint = (await v.sendlingChoices(b))[0].minFuel;
    expect(stake >= SHOP_STAKE_UNIT * 10n).to.equal(true);
    await tx(sl.connect(alice).sendlingAdopt(b, 0n)); // pays the stake from her wallet
    expect((await v.sendlingInfo(b)).fuel).to.equal(stake);
    await tx(fuel.connect(alice).sendlingFuel(b, send(10)));
    const w0: bigint = await ledger.balanceOf(alice.address, SEND);
    await earns(fuel.connect(alice).sendlingSendOff(b, a), "game.sendling.sendOff", aliceId);
    expect((await ledger.balanceOf(alice.address, SEND)) - w0).to.equal(stake + send(10), "all its Fuel, the stake too");
    expect(await ledger.ledgerOwnerOf(b)).to.equal(ethers.ZeroAddress);
    const spark = (4n << 248n) | (2n << 200n) | 2n;
    expect(await ledger.balanceOf(alice.address, spark)).to.equal(1n);

    // a day on, a day of play: the next Frenship point, and the play streak goes on
    await time.increase(24 * 3600);
    await expect(play.sendlingPlayCredit(a)).to.be.revertedWithCustomError(play, "SendlingPlayNoXpToday");
    await tx(sl.connect(alice).sendlingBuyBox(2n, 1n, SHOP_PRICE)); // game XP today
    await tx(play.sendlingPlayCredit(a));
    expect((await v.sendlingAccount(aliceId)).streakDays).to.equal(2n);

    // every kind of the module that pays was paid (settleXp is switched off: the XP rule), and Season Hall counted it
    const kinds = ["buy", "claim", "open", "adopt", "name", "fuel", "sendOff"].map((k) => `game.sendling.${k}`);
    expect([...paid.keys()].sort()).to.deep.equal(kinds.sort());
    const [season] = await seasonsView.seasonNow();
    if (season > 0n) expect((await seasonsView.seasonXp(season, aliceId)) > 0n).to.equal(true);
  });
});
