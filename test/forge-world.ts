import { expect } from "chai";
import { artifacts, network } from "hardhat";
import { Interface } from "ethers";

import { getSelectors } from "../lib/diamond.ts";
import { AMOUNTS, LAB_CONTRACTS, forgeWorld, type Net, type Runner } from "../lib/forge-world.ts";
import { SEEDS } from "../lib/seeds/index.ts";
import { WORLD } from "../lib/world.ts";
import { ITEMS_PER_WEEK, seasonPieces, seasonShoes, XP_DAYS100 } from "../lib/seeds/season-pieces.ts";

type Ethers = Awaited<ReturnType<typeof network.create>>["ethers"];

// The oracle's bootstrap seed waits real minutes on the testnet; these chains are in-process.
process.env.FORGE_SEED_WAIT = "0";

/** A runner over a Hardhat connection that remembers each step, like scripts/deploy-testnet.ts. */
async function runnerFor(ethers: Ethers, done: Map<string, string>, stopAfter = Infinity): Promise<Runner> {
  const [signer] = await ethers.getSigners();
  const ifaces: Record<string, Interface> = {};
  const iface = (name: string) => ifaces[name];
  for (const name of new Set(["MockSendToken", "Send", "SendFaucet", "TestMemeToken", "MockV2Factory", "MockV2Pair", ...WORLD.core.facets, WORLD.core.init.contract, ...LAB_CONTRACTS, ...WORLD.modules.flatMap((m) => [...m.facets, ...(m.init ? [m.init.contract] : [])])])) {
    ifaces[name] = new Interface((await artifacts.readArtifact(name)).abi);
  }
  let sent = 0;
  const step = async (key: string, tx: () => Promise<string>) => {
    if (done.has(key)) return done.get(key)!;
    if (sent >= stopAfter) throw new Error("stopped");
    const out = await tx();
    sent++;
    done.set(key, out);
    return out;
  };
  return {
    deployer: signer.address,
    deploy: (key, name, args = []) =>
      step(key, async () => {
        const c = await ethers.deployContract(name, args);
        await c.waitForDeployment();
        return c.getAddress();
      }),
    send: async (key, c) => {
      await step(key, async () => {
        const tx = await signer.sendTransaction({ to: c.to, data: iface(c.contract).encodeFunctionData(c.fn, c.args ?? []), value: c.value ?? 0n });
        await tx.wait();
        return tx.hash;
      });
    },
    pay: async (key, to, value) => {
      await step(key, async () => {
        const tx = await signer.sendTransaction({ to, value });
        await tx.wait();
        return tx.hash;
      });
    },
    read: async (to, contract, fn, args = []) => {
      const out = await ethers.provider.call({ from: signer.address, to, data: iface(contract).encodeFunctionData(fn, args) });
      const r = iface(contract).decodeFunctionResult(fn, out);
      return r.length === 1 ? r[0] : r;
    },
    iface,
    log: () => {},
  };
}

/** `seeds` without the moments they report (`…At` fields: block times). */
function timeless(seeds: unknown): unknown {
  return JSON.parse(JSON.stringify(seeds, (k, v) => (/At$/.test(k) ? undefined : v)));
}

async function forge(net: Net, stopAfter?: number, done = new Map<string, string>()) {
  const conn = await network.create();
  const signers = await conn.ethers.getSigners();
  const cast = signers.slice(1, 8).map((s) => s.address);
  const operator = signers[9].address; // SendRH's operator (the game server), outside the cast
  const r = await runnerFor(conn.ethers, done, stopAfter);
  return { conn, cast, done, manifest: await forgeWorld(r, { net, chainId: 31337, cast, operator }) };
}

describe("forge-world: the playable world both chains get", function () {
  this.timeout(600_000);

  for (const net of ["local", "testnet"] as const) {
    it(`builds every module, the faucet, the lab, the cast's money and the seeds (${net} amounts)`, async function () {
      const { conn, cast, manifest } = await forge(net);
      const { ethers } = conn;
      const a = AMOUNTS[net];
      expect(Object.keys(manifest.modules)).to.deep.equal(WORLD.modules.map((m) => m.id));

      const loupe = await ethers.getContractAt("DiamondLoupeFacet", manifest.diamond);
      let selectors = 0;
      for (const f of await loupe.facets()) selectors += f.functionSelectors.length;
      let core = 0;
      for (const name of WORLD.core.facets) core += getSelectors((await artifacts.readArtifact(name)).abi).length;
      expect(selectors, "every selector is in the diamond").to.equal(core + Object.values(manifest.modules).reduce((x, y) => x + y, 0));
      expect(await (await ethers.getContractAt("OwnershipFacet", manifest.diamond)).owner()).to.equal(manifest.owner);

      for (const name of LAB_CONTRACTS) expect(await ethers.provider.getCode(manifest.contracts[name]), name).to.not.equal("0x");
      // SendRH: the game server operates, and the three test coins trade against the stand-in WETH
      const rh = await ethers.getContractAt("RhAccountsViewFacet", manifest.diamond);
      expect(await rh.rhIsOperator(manifest.operator!)).to.equal(true);
      const memes = (manifest.seeds.sendrh as { memes: { pair: string }[] }).memes;
      expect(memes.length).to.equal(3);
      for (const m of memes) expect((await (await ethers.getContractAt("MockV2Pair", m.pair)).getReserves())[0]).to.be.greaterThan(0n);
      expect(Object.keys(manifest.seeds)).to.deep.equal(SEEDS.map((s) => s.id));

      const token = await ethers.getContractAt("MockSendToken", manifest.sendToken);
      // the deployer is fee-exempt, so the cast gets its $SEND whole; its ETH is on top of what the chain gave it
      const fresh = await network.create();
      for (const who of cast) {
        expect(await token.balanceOf(who), "the cast's $SEND").to.equal(a.castSend);
        expect((await ethers.provider.getBalance(who)) - (await fresh.ethers.provider.getBalance(who)), "the cast's ETH").to.equal(a.castEth);
      }
      await fresh.close();

      // the faucet pays a newcomer in full, once per cooldown
      const [, , , , , , , , newcomer] = await ethers.getSigners();
      const faucet = await ethers.getContractAt("SendFaucet", manifest.faucet);
      await faucet.connect(newcomer).drip();
      expect(await token.balanceOf(newcomer.address)).to.equal(a.faucetDrip);
      await expect(faucet.connect(newcomer).drip()).to.be.revertedWithCustomError(faucet, "TooSoon");

      // Season Hall (after the balance checks, as the cast player pays gas here): season 1 runs from the cut,
      // the standing challenges span every region and each one's view answers for a cast player with a Send
      // ID, and the player's moves (never the pot's SEND) are relayable
      const hall = await ethers.getContractAt("SeasonsViewFacet", manifest.diamond);
      expect((await hall.seasonNow())[0]).to.equal(1n);
      const seeded = manifest.seeds.season as { challenges: { key: string; region: string }[]; relayable: string[]; pot: string; season2: { key: string }[] | null };
      const [list, own] = await hall.seasonChallenges(1n);
      expect(own).to.equal(false);
      expect(list.length).to.equal(seeded.challenges.length).and.to.be.at.least(12);
      expect(new Set(seeded.challenges.map((c) => c.region))).to.deep.equal(new Set(["forge", "kingdom", "valley", "frontier", "town"]));
      const signers = await ethers.getSigners();
      const player = signers[1]; // cast[0]
      await (await (await ethers.getContractAt("RhAccountsFacet", manifest.diamond)).connect(player).rhJoin("castone", 1, "0x")).wait();
      const account = await rh.rhAccountOf(player.address);
      expect(account).to.be.greaterThan(0n);
      for (let i = 0; i < list.length; i++) {
        const v = await hall.seasonChallengeCheck(1n, BigInt(i), account, player.address);
        expect(v.answered, `the "${seeded.challenges[i].key}" challenge's view answers`).to.equal(true);
        expect(v.open).to.equal(Number(list[i].week) === 1);
      }
      // Season 2 ("Moontide") has its own list, set ahead: the standing set and six on the new world, each answering
      const [list2, own2] = await hall.seasonChallenges(2n);
      expect(own2, "season 2 plays its own list").to.equal(true);
      expect(seeded.season2!.map((c) => c.key)).to.deep.equal([...seeded.challenges.map((c) => c.key), "catch", "hat", "trail", "host", "ghosts10", "sergeant"]);
      expect(list2.length).to.equal(seeded.season2!.length);
      for (let i = 0; i < list2.length; i++) {
        const v = await hall.seasonChallengeCheck(2n, BigInt(i), account, player.address);
        expect(v.answered, `season 2's "${seeded.season2![i].key}" challenge's view answers`).to.equal(true);
        expect(v.open, "not before season 2").to.equal(false);
      }
      // the cast keep ledger SEND (the core seed), so the bank challenge is met: claimed for real, it pays season XP
      expect(seeded.challenges[0].key).to.equal("bank");
      expect((await hall.seasonChallengeCheck(1n, 0n, account, player.address)).met).to.equal(true);
      // joining paid Send Power (connect_wallet), which the points hook already counted as season XP
      const points = await (await ethers.getContractAt("RhPointsViewFacet", manifest.diamond)).rhPointsOf(account);
      expect(points).to.be.greaterThan(0n);
      expect(await hall.seasonXp(1n, account)).to.equal(points);
      await (await (await ethers.getContractAt("SeasonsFacet", manifest.diamond)).connect(player).seasonClaimChallenge(1n, 0n)).wait();
      expect(await hall.seasonXp(1n, account)).to.equal(points + 450n);
      const seasonsFacet = (await ethers.getContractAt("SeasonsFacet", manifest.diamond)).interface;
      for (const fn of ["seasonClaimItem", "seasonClaimChallenge", "seasonEquip", "seasonClaimCrown", "seasonWithdrawItem"] as const) expect(await rh.rhIsRelayable(seasonsFacet.getFunction(fn)!.selector), fn).to.equal(true);
      for (const fn of ["seasonClaimPot", "seasonCredit"] as const) expect(await rh.rhIsRelayable(seasonsFacet.getFunction(fn)!.selector), fn).to.equal(false);
      expect(seeded.relayable).to.deep.equal(["seasonClaimItem", "seasonClaimChallenge", "seasonEquip", "seasonClaimCrown", "seasonWithdrawItem"]);
      // the game server claims and equips week 1's first item for the player through the real relay
      const first = (1n << 16n) | (1n << 8n);
      const relay = (await ethers.getContractAt("RhAccountsFacet", manifest.diamond)).connect(signers[9]);
      await (await relay.rhRelay(account, seasonsFacet.encodeFunctionData("seasonClaimItem", [first]))).wait();
      await (await relay.rhRelay(account, seasonsFacet.encodeFunctionData("seasonEquip", [0, first]))).wait();
      expect(await hall.seasonOwns(account, first)).to.equal(true);
      expect((await hall.seasonLoadouts([account]))[0][0]).to.equal(first);
      // Season Hall for every Sendling slot: ten items a week, each week's wardrobe pieces (idx 4–9) named as
      // season-pieces.ts picks them for this season and the next; every net keeps the XP curve (the practice chain's
      // test mode, no season XP, was taken back on 2026-12-04)
      const rules = (await hall.seasonRules()).rules;
      expect(rules.itemsPerWeek).to.equal(BigInt(ITEMS_PER_WEEK));
      expect([rules.firstDays100, rules.weekDays100, rules.weekSqDays100, rules.idxDays100], "the XP curve").to.deep.equal([...XP_DAYS100]);
      for (const s of [1, 2]) expect((await hall.seasonPieces(BigInt(s))).map((w) => w.map(Number)), `season ${s}'s pieces`).to.deep.equal(seasonPieces(s));
      // and a pair of shoes a week (module shoeSlot, item idx 10), named the same way; their claim relayed
      const shoesView = await ethers.getContractAt("ShoeSlotViewFacet", manifest.diamond);
      for (const s of [1, 2]) expect((await shoesView.seasonShoes(BigInt(s))).map(Number), `season ${s}'s shoes`).to.deep.equal(seasonShoes(s));
      expect(seasonShoes(1).every((t) => t > 0), "a pair every week").to.equal(true);
      if (net === "local") {
        // claiming week 1's body piece (idx 4) mints one wardrobe copy of the type it names, to the player's wallet,
        // once; the claim sits beside the head's in the season's record
        const body = (1n << 16n) | (1n << 8n) | 4n;
        const typeId = BigInt(seasonPieces(1)[0][0]);
        const wv = await ethers.getContractAt("WardrobeViewFacet", manifest.diamond);
        const ledger = await ethers.getContractAt("LedgerFacet", manifest.diamond);
        const lid = await wv.wardrobeLedgerId(typeId);
        const was = await ledger.balanceOf(player.address, lid);
        // it asks its season XP (dayXp × 2.5 days): short of it, the claim is refused
        const need = (await hall.seasonItem(body)).xpNeeded;
        expect(need).to.equal((rules.dayXp * (XP_DAYS100[0] + 4n * XP_DAYS100[3])) / 100n);
        const xp = await hall.seasonXp(1n, account);
        expect(xp).to.be.lessThan(need);
        await expect(relay.rhRelay(account, seasonsFacet.encodeFunctionData("seasonClaimItem", [body]))).to.be.revert(ethers);
        expect(await hall.seasonClaimed(account, body)).to.equal(false);
        // the rest of it as Send Power pays it: the diamond's own seasonCredit
        const eth = await ethers.provider.getBalance(manifest.diamond); // (its gas, then its ETH as it was)
        await conn.networkHelpers.impersonateAccount(manifest.diamond);
        await conn.networkHelpers.setBalance(manifest.diamond, eth + 10n ** 18n);
        const self = await ethers.getSigner(manifest.diamond);
        await (await (await ethers.getContractAt("SeasonsFacet", manifest.diamond)).connect(self).seasonCredit(account, need - xp)).wait();
        await conn.networkHelpers.stopImpersonatingAccount(manifest.diamond);
        await conn.networkHelpers.setBalance(manifest.diamond, eth);
        expect(await hall.seasonXp(1n, account)).to.equal(need);
        await (await relay.rhRelay(account, seasonsFacet.encodeFunctionData("seasonClaimItem", [body]))).wait();
        expect(await ledger.balanceOf(player.address, lid)).to.equal(was + 1n);
        expect(await hall.seasonClaimed(account, body)).to.equal(true);
        expect(await hall.seasonItemsOf(account, 1n)).to.deep.equal([first, body]);
        await expect(relay.rhRelay(account, seasonsFacet.encodeFunctionData("seasonClaimItem", [body]))).to.be.revert(ethers);
        // week 1's shoes (idx 10, dayXp × 5.5 days): refused short of their XP, then one copy of the pair it names, to
        // the player's wallet, once, recorded by the shoe module
        const shoes = (1n << 16n) | (1n << 8n) | 10n;
        const shoeLid = await wv.wardrobeLedgerId(BigInt(seasonShoes(1)[0]));
        const had = await ledger.balanceOf(player.address, shoeLid);
        const shoeFacet = new Interface((await artifacts.readArtifact("ShoeSlotFacet")).abi);
        const shoeNeed = (rules.dayXp * (XP_DAYS100[0] + 10n * XP_DAYS100[3])) / 100n;
        await expect(relay.rhRelay(account, shoeFacet.encodeFunctionData("seasonClaimShoes", [shoes]))).to.be.revert(ethers);
        await conn.networkHelpers.impersonateAccount(manifest.diamond);
        await conn.networkHelpers.setBalance(manifest.diamond, eth + 10n ** 18n);
        await (await (await ethers.getContractAt("SeasonsFacet", manifest.diamond)).connect(self).seasonCredit(account, shoeNeed - need)).wait();
        await conn.networkHelpers.stopImpersonatingAccount(manifest.diamond);
        await conn.networkHelpers.setBalance(manifest.diamond, eth);
        await (await relay.rhRelay(account, shoeFacet.encodeFunctionData("seasonClaimShoes", [shoes]))).wait();
        expect(await ledger.balanceOf(player.address, shoeLid)).to.equal(had + 1n);
        expect(await shoesView.seasonShoesClaimed(account, 1n)).to.equal(1n);
        await expect(relay.rhRelay(account, shoeFacet.encodeFunctionData("seasonClaimShoes", [shoes]))).to.be.revert(ethers);
        // an idx no week names a piece for (week 2's Vehicle wrap: the catalogue has one outside the events, week 1's) is no item
        expect(seasonPieces(1)[1][5]).to.equal(0);
      }
      // a season item is a ledger token (kind 9), and the relayed claim put it in the player's first linked
      // wallet. The player sells it at the Bazaar for SEND; another cast player buys it and wears it, and the
      // seller's look lets it go
      const ledgerFacet = await ethers.getContractAt("LedgerFacet", manifest.diamond);
      const hatId = await hall.seasonLedgerId(first);
      expect(hatId).to.equal((9n << 248n) | first);
      expect(await ledgerFacet.balanceOf(player.address, hatId)).to.equal(1n);
      const bazaar = (await ethers.getContractAt("BazaarFacet", manifest.diamond)).connect(player);
      const bazaarView = await ethers.getContractAt("BazaarViewFacet", manifest.diamond);
      const price = 1_000n * 10n ** 18n;
      await (await bazaar.bazaarListLot(hatId, 1n, 2n, price)).wait();
      const [stalls] = await bazaarView.bazaarOpenListingsOfKind(9, 0n, 10n);
      expect(stalls.length).to.equal(1);
      expect(stalls[0].amount).to.equal(1n);
      expect((await hall.seasonLoadouts([account]))[0][0], "on a stall, off the seller's look").to.equal(0n);
      const buyer = signers[2]; // cast[1]
      await (await (await ethers.getContractAt("RhAccountsFacet", manifest.diamond)).connect(buyer).rhJoin("casttwo", 1, "0x")).wait();
      const buyerAccount = await rh.rhAccountOf(buyer.address);
      const proceeds = await ledgerFacet.balanceOf(player.address, 2n);
      await (await bazaar.connect(buyer).bazaarBuy(stalls[0].id, price)).wait();
      expect(await ledgerFacet.balanceOf(buyer.address, hatId)).to.equal(1n);
      expect((await ledgerFacet.balanceOf(player.address, 2n)) - proceeds, "the price less the 1% fee").to.equal(price - price / 100n);
      await (await (await ethers.getContractAt("SeasonsFacet", manifest.diamond)).connect(buyer).seasonEquip(0, first)).wait();
      const looks = await hall.seasonLoadouts([account, buyerAccount]);
      expect(looks[0][0]).to.equal(0n);
      expect(looks[1][0]).to.equal(first);
      // the practice chain's pot is there to play through; the testnet's waits for its owner
      const pot = net === "local" ? 1_000_000n * 10n ** 18n : 0n;
      expect(seeded.pot).to.equal(pot.toString());
      expect((await hall.seasonPot(1n)).funded).to.equal(pot);

      // playable with a faucet's money (QA, 2026-10-29): the Fields' smallest stake, the Revenue Well's
      // smallest epoch, and a Rocket Pad that a first launch never leaves empty
      expect((await (await ethers.getContractAt("FarmViewFacet", manifest.diamond)).farmConfig()).minStake).to.equal(a.farmMinStake);
      expect((await (await ethers.getContractAt("RevenueFacet", manifest.diamond)).revenueConfig()).minDistributeAmount).to.equal(a.revenueMinDistribute);
      const pad = manifest.seeds.curve as { saleIds: string[] };
      expect(pad.saleIds.length).to.equal(a.rockets);
      const curveView = await ethers.getContractAt("CurveViewFacet", manifest.diamond);
      for (const id of pad.saleIds) expect((await curveView.curveAt(BigInt(id))).graduated).to.equal(false);
      // the game's kinds and the site bridge's are registered
      expect((await (await ethers.getContractAt("RhPointsGameFacet", manifest.diamond)).rhGameKinds(0n)).length).to.be.greaterThan(50);
      expect((await (await ethers.getContractAt("RhPointsSiteFacet", manifest.diamond)).rhSiteKinds()).length).to.equal(20);
      await conn.close();
    });
  }

  it("lets a resumed testnet deploy finish the oracle's four owner snapshots, so the Credit Union can price loans", async function () {
    // FORGE_SEED_WAIT=0 here, as on a deploy that skipped the real-time wait: the oracle stops at one of four
    const done = new Map<string, string>();
    const conn = await network.create();
    const signers = await conn.ethers.getSigners();
    const cast = signers.slice(1, 8).map((s) => s.address);
    const operator = signers[9].address;
    let manifest = await forgeWorld(await runnerFor(conn.ethers, done), { net: "testnet", chainId: 31337, cast, operator });
    expect(manifest.seeds.lendingOracle).to.deep.include({ snapshots: 1, bootstrapped: false });
    const lending = await conn.ethers.getContractAt("LendingViewFacet", manifest.diamond);
    expect((await lending.lendingPrice()).ok).to.equal(false);
    // each later run of the deploy (the same journal) takes the snapshot that is due, under its own step key
    for (let i = 2; i <= 4; i++) {
      await conn.networkHelpers.time.increase(16 * 60);
      manifest = await forgeWorld(await runnerFor(conn.ethers, done), { net: "testnet", chainId: 31337, cast, operator });
      expect(done.has(`seed.twap.obs${i}`), `snapshot ${i} is a journaled step`).to.equal(true);
    }
    expect(manifest.seeds.lendingOracle).to.deep.include({ snapshots: 4, bootstrapped: true });
    await conn.networkHelpers.time.increase(31 * 60);
    expect((await lending.lendingPrice()).ok, "the 30-minute average answers").to.equal(true);
    await conn.close();
  });

  it("resumes a build that stopped halfway into the very same world", async function () {
    const whole = await forge("testnet");
    const done = new Map<string, string>();
    let stops = 0;
    let result;
    // the same chain, stopped every 40 steps and resumed from what was done
    const conn = await network.create();
    const signers = await conn.ethers.getSigners();
    const cast = signers.slice(1, 8).map((s) => s.address);
    const operator = signers[9].address;
    for (;;) {
      const r = await runnerFor(conn.ethers, done, 40);
      try {
        result = await forgeWorld(r, { net: "testnet", chainId: 31337, cast, operator });
        break;
      } catch (e) {
        expect((e as Error).message).to.equal("stopped");
        stops++;
      }
    }
    expect(stops).to.be.greaterThan(3);
    expect(result.diamond).to.equal(whole.manifest.diamond);
    expect(result.contracts).to.deep.equal(whole.manifest.contracts);
    // A seed may report a moment (lendVault's floor goes stale 6 hours after its push). Block times follow the
    // wall clock once a run is slower than one block a second, and a run stopped and resumed a dozen times
    // is, under load: the moment may differ by a few seconds, the world does not.
    expect(timeless(result.seeds)).to.deep.equal(timeless(whole.manifest.seeds));
    await whole.conn.close();
    await conn.close();
  });
});
