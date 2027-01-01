/**
 * The wardrobe's seed (lib/seeds/wardrobe.ts) against the real catalogue: a diamond with the accounts, Send Power
 * and the wardrobe modules of lib/world.json, the seed stopped part-way and resumed with the same journal, then
 * every one of the 470 types and 166 sets read back and compared with lib/seeds/wardrobe-catalogue.json, the
 * relayable moves marked (and nothing that moves SEND or a wallet's copies), and a second run that sends nothing.
 */
import { expect } from "chai";
import { artifacts, network } from "hardhat";
import { Interface } from "ethers";

import { AMOUNTS, type Runner, type SeedContext } from "../../lib/forge-world.ts";
import { CATALOGUE, RELAYABLE, SET_BATCH, TYPE_BATCH, slotsOf, wardrobe } from "../../lib/seeds/wardrobe.ts";
import { WORLD, deployWorld } from "../../lib/world.ts";

const { ethers } = await network.create();
const E18 = 10n ** 18n;

async function runner(done: Map<string, string>, stopAfter = Infinity): Promise<Runner & { sent: () => number }> {
  const [signer] = await ethers.getSigners();
  const ifaces: Record<string, Interface> = {};
  for (const m of WORLD.modules.filter((x) => ["rhAccounts", "rhPoints", "wardrobe"].includes(x.id))) {
    for (const name of m.facets) ifaces[name] = new Interface((await artifacts.readArtifact(name)).abi);
  }
  let sent = 0;
  return {
    deployer: signer.address,
    deploy: async () => {
      throw new Error("the wardrobe seed deploys nothing");
    },
    send: async (key, c) => {
      if (done.has(key)) return;
      if (sent >= stopAfter) throw new Error("stopped");
      const tx = await signer.sendTransaction({ to: c.to, data: ifaces[c.contract].encodeFunctionData(c.fn, c.args ?? []) });
      const receipt = await tx.wait();
      expect(receipt!.gasUsed, `${key} fits a block easily`).to.be.lessThan(5_000_000n);
      sent++;
      done.set(key, tx.hash);
    },
    pay: async () => {
      throw new Error("the wardrobe seed pays nothing");
    },
    read: async (to, contract, fn, args = []) => {
      const out = await ethers.provider.call({ from: signer.address, to, data: ifaces[contract].encodeFunctionData(fn, args) });
      const r = ifaces[contract].decodeFunctionResult(fn, out);
      return r.length === 1 ? r[0] : r;
    },
    iface: (name) => ifaces[name],
    log: () => {},
    sent: () => sent,
  };
}

describe("wardrobe seed: the whole catalogue, resumable", function () {
  this.timeout(300_000);

  it("seeds every type and set of the catalogue in batches, resumes, and marks only the safe moves relayable", async function () {
    const [owner] = await ethers.getSigners();
    const world = await deployWorld(ethers, owner.address, {}, ["rhAccounts", "rhPoints", "wardrobe"]);
    const done = new Map<string, string>();
    const ctx = (r: Runner): SeedContext => ({ r, net: "local", diamond: world.diamond, sendToken: "", weth: "", v2Factory: "", contracts: world.contracts, amounts: AMOUNTS.local, cast: [] });

    // stopped part-way (after the first four batches), then resumed with the same journal
    const first = await runner(done, 4);
    let stopped = "";
    try {
      await wardrobe.run(ctx(first));
    } catch (e) {
      stopped = (e as Error).message;
    }
    expect(stopped).to.equal("stopped");
    const view = await ethers.getContractAt("WardrobeViewFacet", world.diamond);
    expect((await view.wardrobeConfig()).types).to.equal(BigInt(4 * TYPE_BATCH));
    const second = await runner(done);
    const out = (await wardrobe.run(ctx(second))) as { types: number; sets: number; relayable: string[] };
    const batches = Math.ceil(CATALOGUE.fits.length / TYPE_BATCH) + Math.ceil(CATALOGUE.sets.length / SET_BATCH) + 1;
    expect(first.sent() + second.sent()).to.equal(batches, "every batch once, plus the relay step");
    expect(out.types).to.equal(470); // (thirteen pairs of shoes, slot 10; the Falling Leaves, a trail, slot 7; the six element sets, 390–455; the New Year's outfit and its prize, 456–470)
    expect(out.sets).to.equal(166);

    const c = await view.wardrobeConfig();
    expect(c.types).to.equal(470n);
    expect(c.sets).to.equal(166n);
    for (const tier of CATALOGUE.tiers) expect(c.tierPrice[tier.id]).to.equal(BigInt(tier.priceSend) * E18);
    expect(c.tierShine.map(Number)).to.deep.equal(CATALOGUE.tiers.map((t) => t.shine));

    // every type, as the JSON has it
    for (let from = 1; from <= 470; from += 100) {
      const page = await view.wardrobeTypes(from, 100);
      for (const v of page) {
        const want = CATALOGUE.fits[Number(v.id) - 1];
        expect(want.id).to.equal(Number(v.id));
        expect(v.name).to.equal(want.name);
        const want16 = slotsOf(want);
        expect(Number(v.slots)).to.equal(want16.slots, `${want.name}: its slot mask`);
        expect(v.eitherHand).to.equal(want16.eitherHand);
        expect(Number(v.tier)).to.equal(want.tier);
        expect(Number(v.maxSupply)).to.equal(want.maxSupply);
        expect(v.mods.map(Number)).to.deep.equal(want.mods);
        expect(v.forSale).to.equal(want.forSale);
        expect(v.minted).to.equal(0n);
        expect(Number(v.shine)).to.equal(CATALOGUE.tiers[want.tier].shine);
      }
    }
    // every set
    for (let from = 1; from <= 166; from += 100) {
      const page = await view.wardrobeSets(from, 100);
      for (const v of page) {
        const want = CATALOGUE.sets[Number(v.id) - 1];
        expect(v.name).to.equal(want.name);
        expect(v.pieces.map(Number)).to.deep.equal(want.pieces);
        expect(Number(v.shine)).to.equal(want.shine);
        expect(v.mods.map(Number)).to.deep.equal(want.mods);
      }
    }
    // the pair set: 58 twice
    const slinger = CATALOGUE.sets.find((s) => new Set(s.pieces).size !== s.pieces.length)!;
    expect((await view.wardrobeType(slinger.pieces[2])).sets.map(Number)).to.include(slinger.id);

    // the relay: exactly the safe moves
    const rh = await ethers.getContractAt("RhAccountsViewFacet", world.diamond);
    for (const [contract, fn] of RELAYABLE) expect(await rh.rhIsRelayable(second.iface(contract).getFunction(fn)!.selector), fn).to.equal(true);
    for (const [contract, fn] of [
      ["WardrobeFacet", "wardrobeBuy"],
      ["WardrobeFacet", "wardrobeMintFor"],
      ["WardrobeFacet", "wardrobeReleaseAll"],
      ["WardrobeLookFacet", "wardrobeBuyLookRoom"],
      ["WardrobeLendFacet", "wardrobeLend"],
      ["WardrobeLendFacet", "wardrobeAcceptLoan"],
    ]) {
      expect(await rh.rhIsRelayable(second.iface(contract).getFunction(fn)!.selector), fn).to.equal(false);
    }

    // a third run finds everything in place and sends nothing
    const third = await runner(new Map());
    await wardrobe.run(ctx(third));
    expect(third.sent()).to.equal(0);
  });
});
