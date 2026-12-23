/**
 * Cutting optional modules into a practice world built before them (game/upgrade.mjs, PRACTICE_UPGRADE): a world forged
 * without `party` and the whole Sendlings group (forgeWorld's `without`), its diamond handed to a practice account as
 * @send's claim does, then the plan (which sends nothing), one module's upgrade (the cut signed as that account, the
 * module's Send Power kinds, its seed, the loupe, the manifest and the backup), a second run that finds nothing to do,
 * the refusals, and then PRACTICE_UPGRADE=all for the seven Sendlings modules at once (each cut with its init once,
 * each seed, the wardrobe's 455-type catalogue in batches, the owner's own SEND in the practice draw and the Rally pot,
 * their kinds), and every relayable move of theirs sent through the game server's relay (game/sendrh) on the upgraded
 * diamond, and never a hook.
 */
import { expect } from "chai";
import { artifacts, network } from "hardhat";
import { Interface, encodeBytes32String, getAddress } from "ethers";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import { execFileSync } from "node:child_process";
import path from "node:path";

import { AMOUNTS, LAB_CONTRACTS, forgeWorld, type Runner } from "../lib/forge-world.ts";
import { WORLD } from "../lib/world.ts";
// the game server's module (types: game/upgrade.d.mts)
import { PROTECTED_FUNCTIONS, codeHashOf, createUpgrade, parseWant, powerKindsOf, readPowerSource } from "../game/upgrade.mjs";
import { SourceTree, appliedIn, builtArtifact, checkList, checkReplace, headTree, isFunctionSignature, readReplaceList, selectorOf, sourceOf, verifyChecked } from "../game/tools/storage-rule.mjs";
import { commitTree } from "../game/tools/storage-rule-git.mjs";
import { RELAYABLE as SENDLING_RELAYABLE } from "../lib/seeds/sendling.ts";
import { RELAYABLE as WARDROBE_RELAYABLE, CATALOGUE, TYPE_BATCH, SET_BATCH } from "../lib/seeds/wardrobe.ts";
import { RELAYABLE as WORKSHOP_RELAYABLE } from "../lib/seeds/workshop.ts";
import { ITEMS_PER_WEEK, seasonPieces, XP_DAYS100 } from "../lib/seeds/season-pieces.ts";
import { RELAYABLE as PRIZE_DRAW_RELAYABLE } from "../lib/seeds/prizeDraw.ts";
import { RELAYABLE as RALLY_RELAYABLE } from "../lib/seeds/rally.ts";
import { RENTAL_RELAYABLE } from "../lib/seeds/rental.ts";
import { ROCKET_MODULE } from "../lib/seeds/rocket.ts";

process.env.FORGE_SEED_WAIT = "0";
const ROOT = path.resolve(import.meta.dirname, "..");
/** The game server's own modules (plain JavaScript, no type declarations), as the server loads them. */
const load = (p: string) => import(p) as Promise<any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const [{ abiSource, revertData }, { localAdapter }, { NEVER_RELAY_SELECTORS }, { createNet }, { memKeyring }, { createSendlings, isSendlingId }, { openStore }] = await Promise.all(
  ["../game/sendrh/abi.mjs", "../game/sendrh/chain.mjs", "../game/sendrh/glue.mjs", "../game/sendrh/index.mjs", "../game/sendrh/keyring.mjs", "../game/meta/sendlings.mjs", "../game/meta/store.mjs"].map(load),
);
const EXTRA = ["MockSendToken", "Send", "SendFaucet", "TestMemeToken", "MockV2Factory", "MockV2Pair"];
/** The Sendlings group, in lib/world.json's order (Bazaar Offers is Send Frontier's, cut in with them). */
const GROUP = ["sendling", "rental", "offers", "wardrobe", "presents", "sunken", "wearables", "workshop", "prizeDraw", "rally", "sendlingPocket"];
const E18 = 10n ** 18n;
/** The group's diamond-only hooks (ISendlings.sol), by facet. */
const HOOKS: [string, string][] = [
  ["SendlingFuelFacet", "sendlingGrantXp"],
  ["SendlingFuelFacet", "sendlingSetRenter"],
  ["SendlingFuelFacet", "sendlingFuelCredit"],
  ["SendlingFuelFacet", "sendlingFuelCreditEarned"],
  ["SendlingFuelFacet", "sendlingFuelPay"],
  ["WardrobeFacet", "wardrobeMintFor"],
  ["WardrobeFacet", "wardrobeReleaseAll"],
  ["RallyFacet", "rallyOutfitChanged"],
  ["RallyFacet", "rallySentOff"],
  ["PrizeDrawFacet", "prizeDrawEarn"],
];
/** Every function ISendlings.sol documents as "Diamond only, never relayable" (what HOOKS must list, R27). */
const HOOKS_DOCUMENTED = [...readFileSync(path.join(ROOT, "contracts", "sendlings", "interfaces", "ISendlings.sol"), "utf8").matchAll(/\/\/\/\s*@notice\s+Diamond only, never relayable[\s\S]*?function\s+(\w+)\s*\(/g)].map((m) => m[1]);
const wardrobeId = (type: bigint) => (4n << 248n) | (1n << 200n) | type; // LibSendlingIds.wardrobeId
const eggId = (tier: bigint) => (4n << 248n) | (2n << 200n) | 0x200n | tier; // LibSendlingIds.eggId

describe("practice upgrade: an optional module cut into a world built without it", function () {
  this.timeout(120_000);
  let rpc: (method: string, params?: unknown[]) => Promise<any>;
  let accounts: string[];
  let contracts: Record<string, { abi: any; bytecode: string }>;
  const ifaces: Record<string, Interface> = {};
  const iface = (name: string) => (ifaces[name] ??= new Interface(contracts[name].abi));
  const sent: { from: string; to?: string; data?: string }[] = [];
  let manifest: any;
  let dir: string;
  const visitor = getAddress("0x00000000000000000000000000000000005e4d00"); // stands in for @send's practice account
  const logs: string[] = [];

  /** The server's journaled send, as far as the upgrade can tell: a practice account is sent for by impersonation. */
  async function send(tx: { from: string; to?: string; data?: string; value?: string }) {
    const from = tx.from.toLowerCase();
    if (!accounts.includes(from)) {
      await rpc("hardhat_impersonateAccount", [from]);
      await rpc("hardhat_setBalance", [from, "0x56BC75E2D63100000"]);
    }
    sent.push(tx);
    return rpc("eth_sendTransaction", [{ ...tx, gas: "0xF42400" }]); // 16M: under the chain's per-transaction cap
  }
  const call = async (to: string, contract: string, fn: string, args: unknown[] = []) => {
    const r = iface(contract).decodeFunctionResult(fn, await rpc("eth_call", [{ to, data: iface(contract).encodeFunctionData(fn, args) }, "latest"]));
    return r.length === 1 ? r[0] : r;
  };
  const upgrader = (o: { isVisitor?: (a: string) => boolean; powerSource?: string; replaceList?: { replaces: any[]; removes?: any[] }; world?: typeof WORLD } = {}) =>
    createUpgrade({
      rpc,
      send,
      contracts,
      world: o.world ?? WORLD,
      accounts: () => accounts,
      isVisitor: o.isVisitor ?? ((a: string) => a.toLowerCase() === visitor.toLowerCase()),
      save: { dir, journal: path.join(dir, "journal.jsonl"), world: path.join(dir, "world.json") },
      powerSource: o.powerSource ?? readPowerSource(ROOT),
      artifact: (name: string) => artifacts.readArtifact(name),
      log: (m: string) => logs.push(m),
      ...(o.replaceList ? { replaceList: o.replaceList } : {}),
    });

  /**
   * A replace of `facet` (module `module`) whose deployed code on this world is made to differ from the build (one
   * byte past its end, never run), with the storage rule's record for this checkout's sources (against this tree
   * itself: the order is what is tested here, the rule has its own tests).
   */
  async function pendingReplace(id: string, facet: string, module: string, addr: string) {
    await rpc("hardhat_setCode", [addr, (await rpc("eth_getCode", [addr, "latest"])) + "fe"]);
    const code = codeHashOf(await rpc("eth_getCode", [addr, "latest"]));
    expect(code).to.not.equal(codeHashOf((await artifacts.readArtifact(facet)).deployedBytecode));
    const rel = sourceOf(ROOT, facet)!;
    const gate = checkReplace({ head: headTree(ROOT), base: headTree(ROOT), facet, rel, others: new Map() });
    expect(gate.ok, gate.problems.join("; ")).to.equal(true);
    return { id, facet, module, reason: "a rehearsal.", deployed: [{ commit: "0".repeat(40), code, checked: gate.checked }] };
  }

  before(async function () {
    const conn = await network.create();
    rpc = (method, params = []) => conn.provider.request({ method, params });
    accounts = (await rpc("eth_accounts")).map((a: string) => a.toLowerCase());
    contracts = {};
    const names = new Set([...EXTRA, ...WORLD.core.facets, WORLD.core.init.contract, ...LAB_CONTRACTS, ...WORLD.modules.flatMap((m) => [...m.facets, ...(m.init ? [m.init.contract] : [])])]);
    for (const name of names) {
      const a = await artifacts.readArtifact(name);
      contracts[name] = { abi: a.abi, bytecode: a.bytecode };
    }
    const deployer = accounts[0];
    const mined = async (tx: Record<string, unknown>) => rpc("eth_getTransactionReceipt", [await rpc("eth_sendTransaction", [{ from: deployer, ...tx }])]);
    const r: Runner = {
      deployer: getAddress(deployer),
      deploy: async (_k, name, args = []) => getAddress((await mined({ data: contracts[name].bytecode + iface(name).encodeDeploy(args).slice(2) })).contractAddress),
      send: async (_k, c) => void (await mined({ to: c.to, data: iface(c.contract).encodeFunctionData(c.fn, c.args ?? []), ...(c.value ? { value: "0x" + c.value.toString(16) } : {}) })),
      pay: async (_k, to, value) => void (await mined({ to, value: "0x" + value.toString(16) })),
      read: (to, contract, fn, args = []) => call(to, contract, fn, args),
      iface,
      log: () => {},
    };
    manifest = await forgeWorld(r, { net: "local", chainId: 31337, cast: accounts.slice(1, 8).map((a) => getAddress(a)), operator: getAddress(accounts[9]), without: ["party", ...GROUP] });
    // @send's claim: the diamond handed to a practice account in two steps
    await mined({ to: manifest.diamond, data: iface("OwnershipFacet").encodeFunctionData("transferOwnership", [visitor]) });
    await send({ from: visitor, to: manifest.diamond, data: iface("OwnershipFacet").encodeFunctionData("acceptOwnership", []) });
    dir = mkdtempSync(path.join(os.tmpdir(), "practice-upgrade-"));
    writeFileSync(path.join(dir, "world.json"), JSON.stringify(manifest, (k, v) => (typeof v === "bigint" ? v.toString() : v), 2));
    writeFileSync(path.join(dir, "journal.jsonl"), '{"k":"tx"}\n');
  });
  after(() => dir && rmSync(dir, { recursive: true, force: true }));

  it("builds a world without the optional module, and only an optional one may be left out", async function () {
    for (const id of ["party", ...GROUP]) {
      expect(manifest.modules).to.not.have.property(id);
      expect(manifest.seeds).to.not.have.property(id);
    }
    expect(await call(manifest.diamond, "OwnershipFacet", "owner")).to.equal(visitor);
    const loupe = new Interface(["function facetAddress(bytes4) view returns (address)"]);
    const at = loupe.decodeFunctionResult("facetAddress", await rpc("eth_call", [{ to: manifest.diamond, data: loupe.encodeFunctionData("facetAddress", [iface("PartyFacet").getFunction("partyStart")!.selector]) }, "latest"]))[0];
    expect(at).to.equal("0x0000000000000000000000000000000000000000");
    const r = { deployer: accounts[0] } as unknown as Runner;
    let thrown = "";
    await forgeWorld(r, { net: "local", chainId: 1, cast: [], without: ["season"] }).catch((e) => (thrown = e.message));
    expect(thrown).to.match(/only an optional module/);
  });

  it("reads PRACTICE_UPGRADE: plan, all, a list of optional modules, never a module that isn't optional", function () {
    expect(parseWant("", WORLD, manifest)).to.equal(null);
    expect(parseWant("plan", WORLD, manifest)).to.deep.equal({ plan: true, ids: ["party", ...GROUP] });
    expect(parseWant(" all ", WORLD, manifest)).to.deep.equal({ plan: false, ids: ["party", ...GROUP] });
    expect(parseWant(" party ", WORLD, manifest)).to.deep.equal({ plan: false, ids: ["party"] });
    expect(() => parseWant("season", WORLD, manifest)).to.throw(/not optional/);
    expect(() => parseWant("nope", WORLD, manifest)).to.throw(/not a module/);
    expect(powerKindsOf("party", readPowerSource(ROOT))).to.deep.equal([{ kind: "game.party.host", base: 30n, cap: 1 }]);
  });

  it("plans without sending anything", async function () {
    const before = sent.length;
    const r = await upgrader().run("plan");
    // (and the Send Marketplace's one fee: this world's Dutch auctions still take 2.5%, lib/seeds/market.ts)
    expect(r).to.deep.equal({ plan: true, ids: ["party", ...GROUP], presents: ["Dutch auctions' fee to 1% (from 2.5%)"] });
    expect(sent.length).to.equal(before);
    expect(logs.join("\n")).to.match(/upgrade plan for party: 3 facets, \d+ selectors \(0 already on the diamond\).*the practice account that holds the diamond/s);
    expect(logs.join("\n")).to.match(/upgrade plan for wardrobe: 5 facets, \d+ selectors \(0 already on the diamond\), init WardrobeInit\.initWardrobe, Send Power kinds game\.wardrobe\.buy/);
    expect(readdirSync(dir).some((f) => f.startsWith("upgrade-"))).to.equal(false, "no backup for a plan");
  });

  it("cuts the module in as the owner's practice account, registers its kinds, seeds it and records it", async function () {
    // an extra kind of the module's own, as a world built before the table had it would lack
    const source = readPowerSource(ROOT).replace(
      'bytes32 internal constant PARTY_HOST = "game.party.host";',
      'bytes32 internal constant PARTY_HOST = "game.party.host";\n    bytes32 internal constant PARTY_TEST = "game.party.rehearse";',
    ).replace("k[i++] = SendPowerKind(PARTY_HOST, 30, 1);", "k[i++] = SendPowerKind(PARTY_HOST, 30, 1);\n        k[i++] = SendPowerKind(PARTY_TEST, 7, 2);");
    const r = (await upgrader({ powerSource: source }).run("party")) as { done: string[]; backup: string };
    expect(r.done).to.deep.equal(["party"]);
    // the backup came first
    expect(existsSync(path.join(r.backup, "journal.jsonl"))).to.equal(true);
    expect(JSON.parse(readFileSync(path.join(r.backup, "world.json"), "utf8")).modules).to.not.have.property("party");
    // the cut was signed by the owner's practice account; the deploys and the seed's token moves by the deployer
    const cut = sent.find((t) => t.data?.startsWith(iface("DiamondCutFacet").getFunction("diamondCut")!.selector));
    expect(cut?.from.toLowerCase()).to.equal(visitor.toLowerCase());
    // the manifest
    const m = JSON.parse(readFileSync(path.join(dir, "world.json"), "utf8"));
    const selectors = WORLD.modules.find((x) => x.id === "party")!.facets.reduce((n, f) => n + iface(f).fragments.filter((x) => x.type === "function").length, 0);
    expect(m.modules.party).to.equal(selectors);
    for (const f of ["PartyFacet", "PartyViewFacet", "PartyAdminFacet", "PartyInit"]) expect(m.contracts[f]).to.match(/^0x[0-9a-fA-F]{40}$/);
    expect(m.seeds.party.pricePair).to.match(/^0x[0-9a-fA-F]{40}$/);
    expect(m.upgrades).to.have.length(1);
    // the chain: the module answers, its seed named the price pair, the owner's dial works for the owner only
    const cfg = await call(m.diamond, "PartyViewFacet", "partyConfig");
    expect(cfg.pricePair).to.equal(getAddress(m.seeds.party.pricePair));
    expect(cfg.redeemFloor).to.equal(37n * 10n ** 14n);
    await send({ from: visitor, to: m.diamond, data: iface("PartyAdminFacet").encodeFunctionData("partySetConfig", [400, 3600, 10n ** 18n, 37n * 10n ** 14n, 10800]) });
    expect((await call(m.diamond, "PartyViewFacet", "partyConfig")).maxDrops).to.equal(400n);
    // its Send Power kinds: the one the world had, and the one it lacked, now registered
    const kinds = (await call(m.diamond, "RhPointsGameFacet", "rhGameKinds", [0])).map((k: any) => k.kind);
    expect(kinds).to.include(encodeBytes32String("game.party.host"));
    expect(kinds).to.include(encodeBytes32String("game.party.rehearse"));
  });

  it("finds nothing to do the second time", async function () {
    const before = sent.length;
    const r = await upgrader().run("party");
    expect(r).to.deep.equal({ done: [] });
    expect(sent.length).to.equal(before);
    expect(logs.join("\n")).to.match(/upgrade party: already in this world/);
  });

  it("won't sign as an owner this server doesn't hold", async function () {
    const x = await upgrader({ isVisitor: () => false }).inspect(JSON.parse(readFileSync(path.join(dir, "world.json"), "utf8")), "party");
    expect(x.signer.from).to.equal(null);
    expect(x.signer.how).to.match(/cut it from the owner's own wallet/);
    expect(x.present).to.equal(x.total);
  });

  it("cuts the whole Sendlings group in at once (PRACTICE_UPGRADE=all): each module and its init once, its seed, its kinds", async function () {
    this.timeout(600_000);
    // a kind of the group's own that the world's points module lacks (as a world built before the table had it would)
    const source = readPowerSource(ROOT)
      .replace('bytes32 internal constant SENDLING_BUY = "game.sendling.buy";', 'bytes32 internal constant SENDLING_BUY = "game.sendling.buy";\n    bytes32 internal constant SENDLING_TEST = "game.sendling.rehearse";')
      .replace("k[i++] = SendPowerKind(SENDLING_BUY, 15, 3);", "k[i++] = SendPowerKind(SENDLING_BUY, 15, 3);\n        k[i++] = SendPowerKind(SENDLING_TEST, 3, 1);");
    // R23: the guards the group depends on (NftPoolFacet, LendVaultFacet) still have old code on this world, and
    // lib/replace.json replaces them: each replace's cut must come before the sendling module's
    const m0 = JSON.parse(readFileSync(path.join(dir, "world.json"), "utf8"));
    const oldPool = getAddress(m0.contracts.NftPoolFacet);
    const oldVault = getAddress(m0.contracts.LendVaultFacet);
    const replaceList = {
      replaces: [
        ...readReplaceList(ROOT).replaces,
        await pendingReplace("test/r23/NftPoolFacet", "NftPoolFacet", "nftPool", oldPool),
        await pendingReplace("test/r23/LendVaultFacet", "LendVaultFacet", "lendVault", oldVault),
      ],
    };
    const from = sent.length;
    const r = (await upgrader({ powerSource: source, replaceList }).run("all")) as {
      done: string[];
      replaced: string[];
      cost: Record<string, { txs: number; gas: string; ms: number }>;
      total: { txs: number; gas: string; ms: number };
    };
    expect(r.done).to.deep.equal(GROUP, "in lib/world.json's order");
    expect(r.replaced).to.deep.equal(["NftPoolFacet", "LendVaultFacet"]);
    const mine = sent.slice(from);
    expect(r.total.txs).to.equal(mine.length, "every transaction counted");
    for (const id of GROUP) expect(r.cost[id].txs, id).to.be.greaterThan(0);
    const m = JSON.parse(readFileSync(path.join(dir, "world.json"), "utf8"));
    const D = m.diamond;
    const cutSel = iface("DiamondCutFacet").getFunction("diamondCut")!.selector;
    const allCuts = mine.map((t, i) => ({ t, i })).filter((x) => x.t.data?.startsWith(cutSel));
    const decoded = (t: { data?: string }) => iface("DiamondCutFacet").decodeFunctionData("diamondCut", t.data!);
    const serves = (t: { data?: string }, facet: string) => decoded(t)[0].some((c: any) => getAddress(c[0]) === getAddress(m.contracts[facet]));
    const at = (facet: string) => allCuts.find((x) => serves(x.t, facet))!.i;
    expect(at("NftPoolFacet"), "the pool's replace before the sendling module's cut").to.be.lessThan(at("SendlingFacet"));
    expect(at("LendVaultFacet"), "the vault's replace before the sendling module's cut").to.be.lessThan(at("SendlingFacet"));
    for (const f of ["NftPoolFacet", "LendVaultFacet"]) {
      const [cuts, init] = decoded(allCuts.find((x) => serves(x.t, f))!.t);
      expect([getAddress(init), cuts.map((c: any) => Number(c[1]))], f).to.deep.equal(["0x0000000000000000000000000000000000000000", [1]]);
    }
    expect(getAddress(m.contracts.NftPoolFacet)).to.not.equal(oldPool);
    expect(getAddress(m.contracts.LendVaultFacet)).to.not.equal(oldVault);
    expect(m.replaced.filter((x: any) => x.id.startsWith("test/r23/")).map((x: any) => x.facet)).to.deep.equal(["NftPoolFacet", "LendVaultFacet"]);
    // the build's guards answer on the upgraded diamond: no pool and no LendVault loan on a Sendling
    const sendlingKey = (6n << 248n) | (7_777_777n << 64n);
    const refusal = async (c: string, fn: string, args: unknown[]) => {
      let name = "";
      await rpc("eth_estimateGas", [{ from: accounts[8], to: D, data: iface(c).encodeFunctionData(fn, args) }]).catch((e: any) => (name = iface(c).parseError(revertData(e) ?? "0x")?.name ?? String(e?.message)));
      return name;
    };
    expect(await refusal("NftPoolFacet", "nftPoolCreate", [[sendlingKey, 0, 0, 10n ** 15n, 0n, 0n], [], 0n])).to.equal("NftPoolSendlingNotPoolable");
    expect(await refusal("LendVaultFacet", "lendVaultBorrow", [sendlingKey | 1n, 10n ** 16n])).to.equal("LendVaultSendlingRefused");
    // one diamondCut per module, each with its own init, signed by the owner's practice account
    const cuts = allCuts.map((x) => x.t).filter((t) => getAddress(decoded(t)[1]) !== "0x0000000000000000000000000000000000000000");
    expect(cuts.map((t) => t.from.toLowerCase())).to.deep.equal(GROUP.map(() => visitor.toLowerCase()));
    cuts.forEach((t, i) => {
      const mod = WORLD.modules.find((x) => x.id === GROUP[i])!;
      const [facets, init, data] = iface("DiamondCutFacet").decodeFunctionData("diamondCut", t.data!);
      expect(getAddress(init)).to.equal(getAddress(m.contracts[mod.init!.contract]), `${mod.id}'s init`);
      expect(data.slice(0, 10)).to.equal(iface(mod.init!.contract).getFunction(mod.init!.function)!.selector);
      expect(facets.length).to.equal(mod.facets.length);
      expect(m.modules[mod.id]).to.equal(mod.facets.reduce((n, f) => n + iface(f).fragments.filter((x) => x.type === "function").length, 0));
      expect(m.seeds[mod.id], `${mod.id}'s seed`).to.not.equal(undefined);
    });
    expect(m.upgrades.map((u: { module: string }) => u.module)).to.deep.equal(["party", ...GROUP]);
    // the seeds: the Toy Shop, the wardrobe's whole catalogue in batches, the workshop's table, the practice draw, the pot
    expect((await call(D, "SendlingRulesViewFacet", "sendlingConfig")).batches).to.equal(2n);
    const wcfg = await call(D, "WardrobeViewFacet", "wardrobeConfig");
    expect(CATALOGUE.fits.length).to.equal(455);
    expect([wcfg.types, wcfg.sets]).to.deep.equal([455n, BigInt(CATALOGUE.sets.length)]);
    const count = (c: string, fn: string) => mine.filter((t) => t.data?.startsWith(iface(c).getFunction(fn)!.selector)).length;
    expect(count("WardrobeAdminFacet", "wardrobeAdminAddTypes")).to.equal(Math.ceil(455 / TYPE_BATCH));
    // the element sets' seed: every element's eleven types, once
    expect((await call(D, "SendlingElementSetsFacet", "sendlingElementSetsInfo"))[1]).to.equal(63n);
    expect(count("WardrobeAdminFacet", "wardrobeAdminAddSets")).to.equal(Math.ceil(CATALOGUE.sets.length / SET_BATCH));
    expect((await call(D, "WorkshopViewFacet", "workshopTypes", [[1n, 302n]])).map((t: { set: boolean }) => t.set)).to.deep.equal([true, true]);
    expect(await call(D, "PrizeDrawViewFacet", "prizeDrawCount")).to.equal(1n);
    expect((await call(D, "PrizeDrawViewFacet", "prizeDrawBooked", [2n]))[0]).to.equal(30_000n * E18, "the draw's 3 × 10,000 SEND are in its escrow");
    // the owner's own SEND paid them: the deployer's stand-in supply handed to it first (owner-funds.ts)
    const toOwner = mine.filter((t) => t.data?.startsWith(iface("LedgerFacet").getFunction("transfer")!.selector));
    expect(toOwner.map((t) => t.from.toLowerCase())).to.deep.equal([accounts[0], accounts[0]], "the draw's and the pot's");
    const season = (await call(D, "SeasonsViewFacet", "seasonNow"))[0];
    expect((await call(D, "RallyViewFacet", "rallySeason", [season])).funded).to.equal(1_000_000n * E18);
    // the relay's moves are marked, the hooks never
    const rel = (c: string, fn: string) => call(D, "RhAccountsViewFacet", "rhIsRelayable", [iface(c).getFunction(fn)!.selector]);
    for (const [c, fn] of [...SENDLING_RELAYABLE, ...WARDROBE_RELAYABLE]) expect(await rel(c, fn), fn).to.equal(true);
    for (const [c, list] of [["WorkshopFacet", WORKSHOP_RELAYABLE], ["PrizeDrawFacet", PRIZE_DRAW_RELAYABLE], ["RallyFacet", RALLY_RELAYABLE], ["RentalFacet", RENTAL_RELAYABLE]] as [string, string[]][]) {
      for (const fn of list) expect(await rel(c, fn), fn).to.equal(true);
    }
    expect(HOOKS.map(([, fn]) => fn).sort(), "every hook ISendlings.sol documents").to.deep.equal([...HOOKS_DOCUMENTED].sort());
    for (const [c, fn] of HOOKS) expect(await rel(c, fn), fn).to.equal(false);
    // the kinds: every game.<id>.* kind of the group is registered, the one the world lacked as well
    const kinds = new Set((await call(D, "RhPointsGameFacet", "rhGameKinds", [0])).map((k: { kind: string }) => k.kind));
    expect(kinds.has(encodeBytes32String("game.sendling.rehearse"))).to.equal(true);
    for (const id of GROUP) for (const k of powerKindsOf(id, readPowerSource(ROOT))) expect(kinds.has(encodeBytes32String(k.kind)), k.kind).to.equal(true);
    expect(logs.join("\n")).to.match(/upgrade sendling: Send Power kind game\.sendling\.rehearse registered/);
    expect(logs.join("\n")).to.match(/upgrade: 2 facet\(s\) replaced, 11 modules in, \d+ transactions, \d+ gas/);
    // and a second run finds nothing to do
    const before = sent.length;
    expect(await upgrader().run("all")).to.deep.equal({ done: [] });
    expect(sent.length).to.equal(before);
  });

  it("relays every relayable move of the group through the game server's relay on the upgraded diamond, and never a hook", async function () {
    this.timeout(300_000);
    const m = JSON.parse(readFileSync(path.join(dir, "world.json"), "utf8"));
    const D = m.diamond;
    const adapter = localAdapter({ rpc, serialized: (fn: () => Promise<unknown>) => fn(), sendTransaction: (tx: { from: string; to?: string; data?: string }) => send(tx), accounts: () => accounts, world: async () => m });
    const net = createNet({ adapter, abi: abiSource({ artifactsDir: path.join(ROOT, "artifacts"), checkMs: 0 }), dir: path.join(dir, "rh"), keys: memKeyring(path.join(dir, "rh")) });
    try {
      await net.chain.ready(); // the server's ABI read from the build, as every request does first
      // a player with a Send ID of its own (the game's world keeps the invite gate open)
      const player = accounts[8];
      await send({ from: player, to: D, data: iface("RhAccountsFacet").encodeFunctionData("rhJoin", ["", 1, "0x"]) });
      const account = Number(await call(D, "RhAccountsViewFacet", "rhAccountOf", [player]));
      expect(account).to.be.greaterThan(0);
      // a Toy Soldier Cap for it from the owner's lever, so a relayed dressing has something to put on
      await send({ from: visitor, to: D, data: iface("WardrobeAdminFacet").encodeFunctionData("wardrobeAdminMint", [player, 1n, 5n]) });
      const done = new Set<string>();
      const gas: Record<string, string> = {}; // each relayed move's estimate, for the relay's caps (glue RELAY_GAS_CAPS)
      /** One relayed move: sent and mined, or refused by the module itself (decoded by name: it ran as this Send ID). */
      const go = async (c: string, fn: string, args: unknown[], ok?: boolean) => {
        try {
          const r = await net.relay.relay(account, iface(c).encodeFunctionData(fn, args));
          expect(r.fn).to.equal(fn);
          gas[fn] = r.gas;
          const rc = await rpc("eth_getTransactionReceipt", [r.hash]);
          expect(Number(BigInt(rc.status)), fn).to.equal(1);
          const outer = iface("RhAccountsFacet").parseTransaction({ data: (await rpc("eth_getTransactionByHash", [r.hash])).input });
          expect([outer!.name, Number(outer!.args[0])]).to.deep.equal(["rhRelay", account], "rhRelay(account, call) from the operator");
          if (ok === false) throw new Error(`${fn} was expected to be refused`);
        } catch (e: any) {
          if (ok === true || !e.refusal) throw e;
          // a refusal the module (or the ledger under it) gave as this Send ID, by name: never the relay's own
          expect(e.status, `${fn}: ${e.message}`).to.equal(422);
          expect(String(e.refusal.name ?? ""), `${fn}: ${e.message}`).to.match(/^(Sendling|Wardrobe|Workshop|PrizeDraw|Rally|Rental|Ledger)[A-Z]/);
        }
        done.add(fn);
      };
      const SL = "SendlingFacet", CARE = "SendlingCareFacet", JOBS = "SendlingJobsFacet", WR = "WardrobeFacet", LOOK = "WardrobeLookFacet", LEND = "WardrobeLendFacet";
      // the free starter: claimed, opened, settled two blocks later and adopted, all without a wallet pop-up
      await go(SL, "sendlingClaimStarter", [], true);
      const box: bigint = (await call(D, "SendlingViewFacet", "sendlingIdsOf", [account, 1n, 100n]))[0][0];
      await go(SL, "sendlingOpen", [box], true);
      await rpc("evm_mine", []);
      await go(SL, "sendlingSettle", [box], true);
      await go(SL, "sendlingAdopt", [box, 3n], true);
      expect(await call(D, "SendlingViewFacet", "sendlingActiveOf", [account])).to.equal(box);
      // the game server gives the new Sendling its element's set, a piece for every slot (the keeper's "set" duty)
      await send({ from: getAddress(accounts[9]), to: D, data: iface("SendlingElementSetsFacet").encodeFunctionData("sendlingElementSetGive", [box]) });
      expect((await call(D, "SendlingElementSetsFacet", "sendlingElementSetOf", [box])).given).to.equal(true);
      expect(isSendlingId(box), "the server knows a Sendling's ledger id (a Transfer of one re-reads the looks)").to.equal(true);
      await go(SL, "sendlingWithdraw", [box, player]); // it is in the wallet, not the vault: the module says so
      await go(CARE, "sendlingPat", [box]); // retired: refused by name (SendlingPatRetired)
      await go(CARE, "sendlingSpendPoints", [box, [0, 0, 0, 0]]);
      await go(CARE, "sendlingRespec", [box]);
      await go(CARE, "sendlingSettleXp", [box]);
      await go(CARE, "sendlingName", [box, "Relay Pup"], true);
      await go(CARE, "sendlingSetActive", [box]);
      await go(JOBS, "sendlingSetJobs", [box, []]);
      await go(JOBS, "sendlingFeedTreat", [box, 1]);
      await go(WR, "wardrobeEquip", [box, 3, wardrobeId(1n)], true);
      expect((await call(D, "WardrobeViewFacet", "wardrobeWornOf", [box]))[3]).to.equal(wardrobeId(1n));
      await go(WR, "wardrobeUnequip", [box, 8]); // the pet slot: nothing on it
      // the heaviest relayable move: a saved look of eight pieces worn at once, completing an outfit set (Super Secret
      // Agent: shirt, headset, shades, fedora, pistol), which pays Send Power and a Prize Ticket
      const pick = (slot: string) => BigInt(CATALOGUE.fits.find((f) => f.slot === slot)!.id);
      const full = [56n, 55n, 57n, 59n, pick("handLeft"), 58n, 0n, 0n, pick("pet"), pick("wrap"), 0n, 0n, 0n, 0n, 0n, 0n]; // sixteen slots, six spare
      for (const t of full.filter((x) => x !== 0n)) await send({ from: visitor, to: D, data: iface("WardrobeAdminFacet").encodeFunctionData("wardrobeAdminMint", [player, t, 1n]) });
      const items = full.map((t) => (t === 0n ? 0n : wardrobeId(t)));
      await go(LOOK, "wardrobeSaveLook", [box, "Parade", items], true);
      await go(LOOK, "wardrobeWearLook", [box, 1n], true);
      expect([...(await call(D, "WardrobeViewFacet", "wardrobeWornOf", [box]))]).to.deep.equal(items, "the whole look on, through the relay");
      expect([...(await call(D, "WardrobeViewFacet", "wardrobeSetsDoneOf", [box]))].map(Number)).to.include(22);
      await go(LOOK, "wardrobeRenameLook", [box, 1n, "Parade Day"]);
      await go(LOOK, "wardrobeDeleteLook", [box, 1n]);
      await go(WR, "wardrobeWithdraw", [1n, 1n, player]);
      await go(LEND, "wardrobeReturn", [1n]);
      await go(LEND, "wardrobeReclaim", [1n]);
      await go(LEND, "wardrobeTakeFreeLoan", [1n]);
      await go("WorkshopFacet", "workshopClaim", [1n]);
      await go("WorkshopFacet", "workshopWithdraw", [(4n << 248n) | (2n << 200n) | 1n, 1n, player]); // Toy Pellets from an empty vault
      await go("RallyFacet", "rallyDropSentOff", [0, 1n]);
      await go("RentalFacet", "rentalSetAutoRelist", [1n, false]);
      await go("PrizeDrawFacet", "prizeDrawClaim", [1n, [0n], [0n], player]);
      await go("RallyFacet", "rallySubmit", [box]);
      await go("RentalFacet", "rentalCancel", [1n]);
      await go("RentalFacet", "rentalClaim", [1n]);
      await go("RentalFacet", "rentalExtendOffer", [1n, 3600, 0n, 0n]);
      // a ticket from the owner, entered through the relay
      await send({ from: visitor, to: D, data: iface("PrizeDrawAdminFacet").encodeFunctionData("prizeDrawGrant", [[account], [2n], encodeBytes32String("rehearsal")]) });
      await go("PrizeDrawFacet", "prizeDrawEnter", [1n, 2n], true);
      const all = [...SENDLING_RELAYABLE.map(([, fn]) => fn), ...WARDROBE_RELAYABLE.map(([, fn]) => fn), ...WORKSHOP_RELAYABLE, ...PRIZE_DRAW_RELAYABLE, ...RALLY_RELAYABLE, ...RENTAL_RELAYABLE];
      expect([...done].sort()).to.deep.equal([...all].sort(), "every relayable move of the group went through the relay");
      console.log(`      relayed moves' gas estimates: ${Object.entries(gas).map(([f, g]) => `${f} ${g}`).join(", ")}`);
      // the day's budget counts what each relay burned (its receipt), not the allowance its estimate holds
      await new Promise((r) => setTimeout(r, 300));
      const usage = net.relay.usage(account);
      const estimated = Object.values(gas).reduce((a, g) => a + BigInt(g), 0n);
      console.log(`      ${usage.count} relays: estimated ${estimated} gas, counted against the day's ${usage.gas}`);
      expect(BigInt(usage.gas) < estimated / 2n, "receipts, not estimates").to.equal(true);
      // the hooks: the server refuses them before anything is sent, and the chain refuses them from the operator
      for (const [c, fn] of HOOKS) {
        const f = iface(c).getFunction(fn)!;
        const data = iface(c).encodeFunctionData(f, f.inputs.map((p) => (p.type === "address" ? player : p.type === "bytes32" ? encodeBytes32String("x") : 1n)));
        expect(NEVER_RELAY_SELECTORS.has(f.selector), fn).to.equal(true);
        let refused: any = null;
        await net.relay.relay(account, data).catch((e: any) => (refused = e));
        expect(refused?.status, fn).to.equal(403);
        expect(refused?.extra?.diamondOnly, fn).to.equal(true);
        let onChain: string | null = null;
        await rpc("eth_call", [{ from: accounts[9], to: D, data: iface("RhAccountsFacet").encodeFunctionData("rhRelay", [account, data]) }, "latest"]).catch((e: any) => (onChain = iface("RhAccountsFacet").parseError(revertData(e) ?? "0x")?.name ?? String(e?.message)));
        expect(onChain, `${fn}: rhRelay refuses it on-chain too`).to.equal("RhNotRelayable");
      }

      // the game server's Sendlings half on the real diamond: the card's look, and the keeper's settles
      const metaDir = mkdtempSync(path.join(os.tmpdir(), "practice-upgrade-meta-"));
      const store = openStore(metaDir);
      const keeper = createSendlings({ db: store, chain: net.chain, nudgeAfterMs: 0, reconcileMs: 0, log: (l: string) => logs.push(l) });
      try {
        expect(await keeper.lookOf(account)).to.deep.include({ id: box.toString(), name: "Relay Pup", worn: items.map(String) });
        const look = await keeper.lookOf(account);
        expect(look.tint).to.be.within(0, 12);
        expect(look.eyeShape).to.be.within(0, 99);
        expect(look.level).to.be.within(1, 99);
        // a box opened, an egg cracked from seventeen recycled caps (6 % of a common egg each: the loop rule), and the
        // practice draw's window closed with tickets in it
        await send({ from: visitor, to: D, data: iface("SendlingAdminFacet").encodeFunctionData("sendlingGrantBoxes", [2n, account, 1n]) });
        const box2: bigint = (await call(D, "SendlingViewFacet", "sendlingIdsOf", [account, 1n, 100n]))[0].find((x: bigint) => x !== box);
        await go(SL, "sendlingOpen", [box2], true);
        await send({ from: visitor, to: D, data: iface("WardrobeAdminFacet").encodeFunctionData("wardrobeAdminMint", [player, 1n, 17n]) });
        await send({ from: player, to: D, data: iface("WorkshopFacet").encodeFunctionData("workshopRecycle", [1n, 17n]) });
        expect(await call(D, "LedgerFacet", "balanceOf", [player, eggId(0n)])).to.equal(1n, "17 × 6 % of an egg hatched one");
        await send({ from: player, to: D, data: iface("WorkshopEggFacet").encodeFunctionData("workshopCrack", [0]) });
        await rpc("evm_increaseTime", [8 * 86_400]);
        await rpc("evm_mine", []);
        for (let i = 0; i < 8; i++) await keeper.tick();
        expect((await call(D, "SendlingViewFacet", "sendlingInfo", [box2])).status).to.equal(3n, "the box settled");
        expect((await call(D, "WorkshopViewFacet", "workshopCrackOf", [1n])).state).to.be.oneOf([2n, 3n, 4n], "the egg hatched (or paid Pellets, or came back)");
        expect((await call(D, "PrizeDrawViewFacet", "prizeDrawGet", [1n])).state).to.equal(3n, "the draw committed and settled");
        expect(keeper.status().open).to.deep.equal({ box: 0, egg: 0, draw: 0, care: 0 });
        const sends = sent.length;
        await keeper.tick();
        expect(sent.length).to.equal(sends, "nothing due: nothing sent");
      } finally {
        keeper.stop();
        store.close();
        rmSync(metaDir, { recursive: true, force: true });
      }
    } finally {
      net.db.close();
    }
  });

  it("replaces a facet whose deployed code differs from the build (lib/replace.json's Replace step), once, as the owner, before any module", async function () {
    this.timeout(120_000);
    let head = "";
    try {
      head = execFileSync("git", ["-C", ROOT, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    } catch {
      this.skip(); // no git history here: the storage rule can't read a deployed commit
    }
    const m0 = JSON.parse(readFileSync(path.join(dir, "world.json"), "utf8"));
    const D = m0.diamond;
    const old = getAddress(m0.contracts.NftPoolFacet);
    // the live state: NftPoolFacet's deployed code differs from the build (one byte past its end, never run)
    const built = (await artifacts.readArtifact("NftPoolFacet")).deployedBytecode;
    await rpc("hardhat_setCode", [old, (await rpc("eth_getCode", [old, "latest"])) + "fe"]);
    const deployedCode = codeHashOf(await rpc("eth_getCode", [old, "latest"]));
    expect(deployedCode).to.not.equal(codeHashOf(built));
    // the gate step's record (the full storage rule against the deployed commit, read through git), as lib/replace.json carries it
    const rel = sourceOf(ROOT, "NftPoolFacet")!;
    const gate = checkReplace({ head: headTree(ROOT), base: commitTree(ROOT, head), facet: "NftPoolFacet", rel, others: new Map() });
    expect(gate.ok, gate.problems.join("; ")).to.equal(true);
    const replaceList = { replaces: [{ id: "test/NftPoolFacet", facet: "NftPoolFacet", module: "nftPool", reason: "a rehearsal.", deployed: [{ commit: head, code: deployedCode, checked: gate.checked }] }] };
    const up = () => createUpgrade({ rpc, send, contracts, world: WORLD, accounts: () => accounts, isVisitor: (a: string) => a.toLowerCase() === visitor.toLowerCase(), save: { dir, journal: path.join(dir, "journal.jsonl"), world: path.join(dir, "world.json") }, powerSource: readPowerSource(ROOT), artifact: (n: string) => artifacts.readArtifact(n), replaceList, log: (x: string) => logs.push(x) });
    // a stale facet nobody names stops the run before anything is sent; then the plan, and the run
    const unnamed = createUpgrade({ rpc, send, contracts, world: WORLD, accounts: () => accounts, isVisitor: () => true, save: { dir, journal: path.join(dir, "journal.jsonl"), world: path.join(dir, "world.json") }, powerSource: readPowerSource(ROOT), artifact: (n: string) => artifacts.readArtifact(n), replaceList: { replaces: [] }, log: () => {} });
    const before = sent.length;
    let stopped = "";
    await unnamed.run("all").catch((e: Error) => (stopped = e.message));
    // (this world applied test/r23/NftPoolFacet above, so the guard names that replace and asks for a new entry: U5)
    expect(stopped).to.match(/NftPoolFacet: its deployed code \(replaced on this world by test\/r23\/NftPoolFacet\) differs from the build: a later change reached its code, and an applied replace never runs again: add a new lib\/replace\.json entry.*Nothing was changed/);
    // without the gate's record the server refuses (it can't read git itself on sendy.gg)
    const unchecked = { replaces: [{ ...replaceList.replaces[0], deployed: [{ commit: head, code: deployedCode }] }] };
    const bare = createUpgrade({ rpc, send, contracts, world: WORLD, accounts: () => accounts, isVisitor: () => true, save: { dir, journal: path.join(dir, "journal.jsonl"), world: path.join(dir, "world.json") }, powerSource: readPowerSource(ROOT), artifact: (n: string) => artifacts.readArtifact(n), replaceList: unchecked, log: () => {} });
    const refusedPlan = (await bare.run("plan")) as { refused: { facet: string; why: string }[] };
    expect(refusedPlan.refused.map((x) => x.facet)).to.deep.equal(["NftPoolFacet"]);
    expect(refusedPlan.refused[0].why).to.match(/records no passing storage-rule check/);
    expect(await up().run("plan")).to.deep.equal({ plan: true, ids: [], replace: ["NftPoolFacet"] });
    expect(sent.length).to.equal(before, "nothing sent");
    const r = (await up().run("all")) as { done: string[]; replaced: string[] };
    expect(r.done).to.deep.equal([]);
    expect(r.replaced).to.deep.equal(["NftPoolFacet"]);
    const mine = sent.slice(before);
    expect(mine.length).to.equal(2, "the deploy and one diamondCut");
    const [cuts, init] = iface("DiamondCutFacet").decodeFunctionData("diamondCut", mine[1].data!);
    expect(mine[1].from.toLowerCase()).to.equal(visitor.toLowerCase(), "signed by the owner's practice account");
    expect(getAddress(init)).to.equal("0x0000000000000000000000000000000000000000");
    expect(cuts.map((c: any) => [Number(c[1]), c[2].length])).to.deep.equal([[1, iface("NftPoolFacet").fragments.filter((f) => f.type === "function").length]]);
    const m = JSON.parse(readFileSync(path.join(dir, "world.json"), "utf8"));
    const to = getAddress(m.contracts.NftPoolFacet);
    expect(to).to.not.equal(old);
    expect(m.replaced.filter((x: any) => x.id === "test/NftPoolFacet").map((x: any) => [x.from, x.to, x.commit, x.code])).to.deep.equal([[old, to, head, deployedCode]]);
    // lib/replace.json's own entries were recorded as current on this world, built from the build: nothing sent for them
    expect(m.replaced.filter((x: any) => x.id.startsWith("sendlings-guards-")).every((x: any) => x.current)).to.equal(true);
    const loupe = new Interface(["function facetAddress(bytes4) view returns (address)"]);
    for (const sel of iface("NftPoolFacet").fragments.filter((f) => f.type === "function").map((f: any) => f.selector)) {
      expect(getAddress(loupe.decodeFunctionResult("facetAddress", await rpc("eth_call", [{ to: D, data: loupe.encodeFunctionData("facetAddress", [sel]) }, "latest"]))[0])).to.equal(to);
    }
    expect(codeHashOf(await rpc("eth_getCode", [to, "latest"]))).to.equal(codeHashOf(built));
    // the replaced facet answers: a pool on the Sendling collection key is refused by the build's code
    const sendlingKey = (6n << 248n) | (7_777_777n << 64n);
    let refused = "";
    await rpc("eth_estimateGas", [{ from: accounts[8], to: D, data: iface("NftPoolFacet").encodeFunctionData("nftPoolCreate", [[sendlingKey, 0, 0, 10n ** 15n, 0n, 0n], [], 0n]) }]).catch((e: any) => (refused = iface("NftPoolFacet").parseError(revertData(e) ?? "0x")?.name ?? String(e?.message)));
    expect(refused).to.equal("NftPoolSendlingNotPoolable");
    // once: a second run sends nothing
    const after = sent.length;
    expect(await up().run("all")).to.deep.equal({ done: [] });
    expect(sent.length).to.equal(after);
    expect(logs.join("\n")).to.match(/upgrade replace NftPoolFacet: cut into the diamond \(\d+ replaced, 0 added; 0x[0-9a-f]+\), signed by the practice account that holds the diamond/);
  });

  it("deploys a later, unrelated commit cleanly on the upgraded world: applied replaces are never checked again (R5)", async function () {
    this.timeout(120_000);
    const worldFile = path.join(dir, "world.json");
    const m = JSON.parse(readFileSync(worldFile, "utf8"));
    const applied = appliedIn(worldFile);
    const list = readReplaceList(ROOT);
    // (a replace for a module this test cut in afterwards, the group's, was skipped: the module's own cut brought the build's code)
    for (const e of list.replaces.filter((x: any) => !x.keep && !GROUP.includes(x.module))) expect(applied.has(e.id), `${e.id} is recorded on this world`).to.equal(true);
    // the later commit: a comment in LibLedger (every replaced facet's closure has it) and a new Send Power kind
    const real = headTree(ROOT);
    const ledger = "contracts/ledger/LibLedger.sol";
    const power = "contracts/libraries/LibSendPower.sol";
    const edits: Record<string, string> = {
      [ledger]: real.read(ledger)! + "\n// a later, unrelated commit\n",
      [power]: real
        .read(power)!
        .replace('bytes32 internal constant PARTY_HOST = "game.party.host";', 'bytes32 internal constant PARTY_HOST = "game.party.host";\n    bytes32 internal constant PARTY_LATER = "game.party.later";')
        .replace("k[i++] = SendPowerKind(PARTY_HOST, 30, 1);", "k[i++] = SendPowerKind(PARTY_HOST, 30, 1);\n        k[i++] = SendPowerKind(PARTY_LATER, 5, 1);"),
    };
    expect(edits[power]).to.include("PARTY_LATER, 5, 1");
    const later = new SourceTree((rel: string) => edits[rel] ?? real.read(rel), "HEAD", real.list);
    const built = builtArtifact(ROOT);
    // 1. the gate step (update-live.sh: storage-rule.mjs --check --applied-from <the copy's world.json>): every replace skipped
    const gate = checkList({ root: ROOT, list: JSON.parse(JSON.stringify(list)), head: later, baseOf: () => expect.fail("no record is checked"), applied, built });
    expect(gate.bad, gate.lines.join("\n")).to.equal(0);
    expect(gate.lines.every((l) => l.startsWith("skip ")), gate.lines.join("\n")).to.equal(true);
    //    before the fix (every entry checked again), the same commit failed the gate on its stale records
    let git = true;
    try {
      execFileSync("git", ["-C", ROOT, "cat-file", "-e", `${list.replaces[0].deployed[0].commit}^{commit}`], { stdio: "ignore" });
    } catch {
      git = false;
    }
    // the replaces this tree still has pending (V12: never one marked "applied" or applied on the save auto-deploy names,
    // so a later commit that legitimately brings new storage into an applied replace's closure can't turn this red),
    // checked as before the fix: every one is checked again, and each fails the gate (a stale record, or the rule itself)
    const savedApplied = appliedIn(process.env.STORAGE_RULE_APPLIED_FROM);
    const pending = { replaces: list.replaces.filter((e: any) => !e.keep && !e.applied?.length && !savedApplied.has(e.id)) };
    if (git && pending.replaces.length) {
      const old = checkList({ root: ROOT, list: JSON.parse(JSON.stringify(pending)), head: later, baseOf: (c: string) => commitTree(ROOT, c), built });
      expect(old.bad, old.lines.join("\n")).to.be.greaterThan(0);
      expect(old.lines.filter((l) => l.startsWith("FAIL ")).length, old.lines.join("\n")).to.equal(old.bad);
    }
    // 2. the server's PRACTICE_UPGRADE=plan and =all on the upgraded world, reading the later commit's sources: no
    //    replace pending, so no record read; no stale facet (a comment or a kinds-table row changes no facet's code)
    const reads: string[] = [];
    const up = createUpgrade({
      rpc,
      send,
      contracts,
      world: WORLD,
      accounts: () => accounts,
      isVisitor: (a: string) => a.toLowerCase() === visitor.toLowerCase(),
      save: { dir, journal: path.join(dir, "journal.jsonl"), world: worldFile },
      powerSource: edits[power],
      artifact: (n: string) => artifacts.readArtifact(n),
      replaceList: list,
      checkStorage: (args: any) => (reads.push(args.facet), verifyChecked({ ...args, trees: { head: later } })),
      log: (x: string) => logs.push(x),
    });
    const before = sent.length;
    expect(await up.run("plan")).to.deep.equal({ plan: true, ids: [] });
    expect(await up.run("all")).to.deep.equal({ done: [] });
    expect(sent.length).to.equal(before, "nothing sent");
    expect(reads).to.deep.equal([], "no applied replace's record is read");
    expect(JSON.parse(readFileSync(worldFile, "utf8")).replaced.length).to.equal(m.replaced.length);
  });

  it("Season Hall on a world built before (sendy.gg's): its XP curve back where test mode set it to 0, ten items a week and the seasons' wardrobe pieces, each set once by the owner", async function () {
    this.timeout(60_000);
    const D = getAddress(JSON.parse(readFileSync(path.join(dir, "world.json"), "utf8")).diamond);
    const owner = String(await call(D, "OwnershipFacet", "owner")).toLowerCase();
    const v0 = await call(D, "SeasonsViewFacet", "seasonRules");
    expect([v0.rules.firstDays100, v0.rules.weekDays100, v0.rules.weekSqDays100, v0.rules.idxDays100], "the seed keeps the curve").to.deep.equal([...XP_DAYS100]);
    expect(v0.rules.itemsPerWeek, "the wardrobe's seed opened ten a week").to.equal(BigInt(ITEMS_PER_WEEK));
    const season = Number(v0.season);
    expect((await call(D, "SeasonsViewFacet", "seasonPieces", [season + 1])).map((w: any) => w.map(Number))).to.deep.equal(seasonPieces(season + 1));
    // as sendy.gg was: test mode's curve asks no XP (2026-11-25 to 12-04), four items a week, and the next season has no pieces named
    await send({ from: owner, to: D, data: iface("SeasonsAdminFacet").encodeFunctionData("seasonSetRules", [v0.season, [4, v0.rules.dayXp, 0, 0, 0, 0]]) });
    await send({ from: owner, to: D, data: iface("SeasonsAdminFacet").encodeFunctionData("seasonSetPieces", [season + 1, 1, Array.from({ length: 13 }, () => [0, 0, 0, 0, 0, 0])]) });
    const up = upgrader({ replaceList: { replaces: [] } });
    const want = [`rules from season ${season}: ${ITEMS_PER_WEEK} items a week, season XP back (every item asks its XP again)`, `season ${season + 1}'s wardrobe pieces (${seasonPieces(season + 1).flat().filter(Boolean).length} for body, face, hands, pet and Vehicle wrap)`];
    expect(await up.run("plan")).to.deep.equal({ plan: true, ids: [], seasonHall: want });
    const before = sent.length;
    const r = (await up.run("all")) as any;
    expect(r.seasonHall).to.deep.equal(want);
    expect(sent.length - before, "the owner's seasonSetRules and seasonSetPieces").to.equal(2);
    const v = await call(D, "SeasonsViewFacet", "seasonRules");
    expect([v.rules.itemsPerWeek, v.rules.firstDays100, v.rules.weekDays100, v.rules.weekSqDays100, v.rules.idxDays100]).to.deep.equal([BigInt(ITEMS_PER_WEEK), ...XP_DAYS100]);
    // and the chain asks it again: week 1's first item needs dayXp × 0.5 days
    const [, , , , , , , need] = await call(D, "SeasonsViewFacet", "seasonItem", [(BigInt(season) << 16n) | (1n << 8n)]);
    expect(need).to.equal((BigInt(v.rules.dayXp) * XP_DAYS100[0]) / 100n);
    expect(v.rules.dayXp).to.equal(v0.rules.dayXp);
    expect((await call(D, "SeasonsViewFacet", "seasonPieces", [season + 1])).map((w: any) => w.map(Number))).to.deep.equal(seasonPieces(season + 1));
    expect(logs.join("\n")).to.match(/upgrade: Season Hall: rules from season \d+: 10 items a week, season XP back \(every item asks its XP again\), signed by/);
    // once: a second run sends nothing
    const after = sent.length;
    expect(await up.run("all")).to.deep.equal({ done: [] });
    expect(sent.length).to.equal(after);
  });

  it("Rocket Run retires on a world built before (sendy.gg's): its module paused and the two challenges that asked for a flight swapped in place, each once, by the owner", async function () {
    this.timeout(60_000);
    const D = getAddress(JSON.parse(readFileSync(path.join(dir, "world.json"), "utf8")).diamond);
    const owner = String(await call(D, "OwnershipFacet", "owner")).toLowerCase();
    const sel = (c: string, fn: string) => iface(c).getFunction(fn)!.selector;
    const list = async (n: bigint) => {
      const [l, own] = await call(D, "SeasonsViewFacet", "seasonChallenges", [n]);
      return { own: own as boolean, l: l.map((c: any) => [...c]) as (string | number | bigint)[][] };
    };
    const admin = (fn: string, args: unknown[]) => send({ from: owner, to: D, data: iface("SeasonsAdminFacet").encodeFunctionData(fn, args) });
    const flight = sel("RhArcadeViewFacet", "rhArcadeState");
    // a fresh world is born with it retired (its seed), and no list reads a flight
    expect(await call(D, "AdminFacet", "adminIsPaused", [ROCKET_MODULE])).to.equal(true);
    const standing = await list(60_000n);
    const two = await list(2n);
    expect([standing.own, two.own]).to.deep.equal([false, true]);
    for (const c of [...standing.l, ...two.l]) expect(c[0]).to.not.equal(flight);
    // as sendy.gg was: flights open, "Fly Rocket Run" in the standing set and in Season 2's, with its 2x cash-out too
    const checkIn = [sel("RhPointsViewFacet", "rhCheckInState"), 1, 0, 1, 450, 0, 1];
    const ghosts = [sel("RhPointsViewFacet", "rhPoints"), 5, 8, 4, 450, 0, 10];
    const old = (l: (string | number | bigint)[][]) => l.map((c) => (String(c) === String(checkIn) ? [flight, 1, 3, 1, 450, 0, 1] : String(c) === String(ghosts) ? [flight, 1, 0, 4, 450, 0, 125] : c));
    expect(old(standing.l).filter((c) => c[0] === flight).length).to.equal(1);
    expect(old(two.l).filter((c) => c[0] === flight).length).to.equal(2);
    await send({ from: owner, to: D, data: iface("AdminFacet").encodeFunctionData("adminSetPaused", [ROCKET_MODULE, false]) });
    await admin("seasonSetStandingChallenges", [old(standing.l)]);
    await admin("seasonSetChallenges", [2n, old(two.l)]);

    const up = upgrader({ replaceList: { replaces: [] } });
    logs.length = 0;
    await up.run("plan");
    expect(logs.filter((l) => /upgrade plan: Rocket Run: the diamond's owner sets/.test(l)).length, logs.join("\n")).to.equal(3);
    const before = sent.length;
    await up.run("all");
    expect(sent.slice(before).map((t) => [t.from.toLowerCase(), t.data!.slice(0, 10)])).to.deep.equal([
      [owner, sel("AdminFacet", "adminSetPaused")],
      [owner, sel("SeasonsAdminFacet", "seasonSetStandingChallenges")],
      [owner, sel("SeasonsAdminFacet", "seasonSetChallenges")],
    ]);
    expect(await call(D, "AdminFacet", "adminIsPaused", [ROCKET_MODULE])).to.equal(true);
    // every other challenge is as it was, in its place, so each claim already made still counts
    expect(await list(60_000n)).to.deep.equal(standing);
    expect(await list(2n)).to.deep.equal(two);
    // once: a second run sends nothing
    const after = sent.length;
    await up.run("all");
    expect(sent.length).to.equal(after);
  });

  it("the practice $SEND faucet on a world built before (sendy.gg's): its drip set to 1,000,000 a day by its owner, once; no balance is touched", async function () {
    this.timeout(60_000);
    const w = JSON.parse(readFileSync(path.join(dir, "world.json"), "utf8"));
    const F = getAddress(w.faucet);
    const token = getAddress(w.sendToken);
    const owner = String(await call(F, "SendFaucet", "owner")).toLowerCase();
    // a world forged now is born with the new drip (the owner, 2026-12-14: "Reduce starting Send to 1mil per user for the practice")
    expect(AMOUNTS.local.faucetDrip).to.equal(1_000_000n * E18);
    expect(await call(F, "SendFaucet", "dripAmount")).to.equal(AMOUNTS.local.faucetDrip);
    // as sendy.gg was: 10,000,000 a drip
    await send({ from: owner, to: F, data: iface("SendFaucet").encodeFunctionData("configure", [10_000_000n * E18, AMOUNTS.local.faucetCooldown]) });
    const holder = accounts[1];
    const held = await call(token, "MockSendToken", "balanceOf", [holder]);

    const up = upgrader({ replaceList: { replaces: [] } });
    logs.length = 0;
    await up.run("plan");
    expect(logs.filter((l) => /upgrade plan: the \$SEND faucet: its owner sets its drip at 1,000,000 \$SEND every 24 h \(was 10,000,000 every 24 h\)/.test(l)).length, logs.join("\n")).to.equal(1);
    const before = sent.length;
    await up.run("all");
    expect(sent.slice(before).map((t) => [t.from.toLowerCase(), getAddress(t.to!), t.data!.slice(0, 10)])).to.deep.equal([[owner, F, iface("SendFaucet").getFunction("configure")!.selector]]);
    expect(await call(F, "SendFaucet", "dripAmount")).to.equal(1_000_000n * E18);
    expect(await call(F, "SendFaucet", "cooldown")).to.equal(AMOUNTS.local.faucetCooldown);
    expect(await call(token, "MockSendToken", "balanceOf", [holder])).to.equal(held, "what anyone holds stays");
    // a new player's first drip is the new start
    const newcomer = accounts[12];
    const had = await call(token, "MockSendToken", "balanceOf", [newcomer]);
    await send({ from: newcomer, to: F, data: iface("SendFaucet").encodeFunctionData("drip", []) });
    expect((await call(token, "MockSendToken", "balanceOf", [newcomer])) - had).to.equal(1_000_000n * E18);
    // once: a second run sends nothing
    const after = sent.length;
    await up.run("all");
    expect(sent.length).to.equal(after);
  });

  /**
   * The audit of 2026-12-08, M2, on a real diamond holding every module of lib/world.json (sendy.gg's facet list): a
   * facet whose build dropped two functions and gained one is replaced in ONE cut (Replace, Add, Remove); a module
   * taken out of lib/world.json leaves by a "removes" entry; the cut, loupe and ownership functions never leave; and
   * after each the loupe shows exactly the functions lib/world.json describes, at the save's addresses.
   */
  it("M2: one cut replaces, adds and removes; a retired module leaves by a \"removes\" entry; protected functions never do; the diamond then serves exactly what lib/world.json describes", async function () {
    this.timeout(240_000);
    const worldFile = path.join(dir, "world.json");
    const ZERO = "0x0000000000000000000000000000000000000000";
    const m0 = JSON.parse(readFileSync(worldFile, "utf8"));
    const D = getAddress(m0.diamond);
    const owner = String(await call(D, "OwnershipFacet", "owner")).toLowerCase();
    const loupe = new Interface(["function facets() view returns ((address facetAddress, bytes4[] functionSelectors)[])", "function facetAddress(bytes4) view returns (address)"]);
    const facetOf = async (sel: string) => getAddress(loupe.decodeFunctionResult("facetAddress", await rpc("eth_call", [{ to: D, data: loupe.encodeFunctionData("facetAddress", [sel]) }, "latest"]))[0]);
    /** what the diamond serves, by the loupe: "selector address", sorted */
    const served = async () => {
      const [fs] = loupe.decodeFunctionResult("facets", await rpc("eth_call", [{ to: D, data: loupe.encodeFunctionData("facets", []) }, "latest"]));
      return fs.flatMap((f: any) => f.functionSelectors.map((x: string) => `${x.toLowerCase()} ${getAddress(f.facetAddress)}`)).sort();
    };
    const fnsOf = (name: string) => iface(name).fragments.filter((f) => f.type === "function") as any[];
    /** what `world` describes for the save `m`: every function of the core's facets and its modules', at the save's addresses */
    const described = (world: typeof WORLD, m: any) => [...world.core.facets, ...world.modules.filter((x) => x.id in m.modules).flatMap((x) => x.facets)].flatMap((name) => fnsOf(name).map((f) => `${f.selector.toLowerCase()} ${getAddress(m.contracts[name])}`)).sort();
    const cut = (cuts: unknown[]) => send({ from: owner, to: D, data: iface("DiamondCutFacet").encodeFunctionData("diamondCut", [cuts, ZERO, "0x"]) });
    const saved = () => JSON.parse(readFileSync(worldFile, "utf8"));
    const stopped = async (u: ReturnType<typeof upgrader>) => {
      const n = sent.length;
      let why = "";
      await u.run("all").catch((e: Error) => (why = e.message));
      expect(sent.length, "a refused run sends nothing").to.equal(n);
      return why;
    };

    // the world has every module by now: the loupe is exactly lib/world.json's list
    expect(WORLD.modules.every((x) => x.id in m0.modules), "every module of lib/world.json is in").to.equal(true);
    expect(await served()).to.deep.equal(described(WORLD, m0));

    // 1. a live facet as an old build left it: other code, two functions the build no longer has, one it has since gained
    const F = "PartyFacet";
    const old = getAddress(m0.contracts[F]);
    const gained = fnsOf(F)[0].selector.toLowerCase();
    const retired = ["retiredOne(uint256)", "retiredTwo(address,uint256)"];
    const retiredSel = retired.map((x) => selectorOf(x));
    await cut([
      [old, 0, retiredSel],
      [ZERO, 2, [gained]],
    ]);
    expect(await facetOf(retiredSel[0])).to.equal(old);
    expect(await facetOf(gained)).to.equal(ZERO);
    const base = await pendingReplace("test/m2/PartyFacet", F, "party", old);
    const named = { ...base, remove: retired, deployed: [{ ...base.deployed[0], checked: { ...base.deployed[0].checked, removed: [...retired].sort() } }] };
    // unnamed, the dropped functions refuse the replace; a protected name refuses it whatever else it says
    expect(await stopped(upgrader({ replaceList: { replaces: [base] } }))).to.match(/replace PartyFacet refused: the build's PartyFacet lacks 2 function\(s\) the diamond serves from .* a replace never removes a function its lib\/replace\.json entry doesn't name in "remove".*Nothing was changed/);
    expect(await stopped(upgrader({ replaceList: { replaces: [{ ...named, remove: [...retired, "owner()"] }] } }))).to.match(/replacing PartyFacet would take 0x8da5cb5b owner\(\) off the diamond: the cut, loupe and ownership functions are never removed/);
    // a record made for another "remove" list is not this entry's
    expect(await stopped(upgrader({ replaceList: { replaces: [{ ...base, remove: retired }] } }))).to.match(/passed with another "remove"/);
    // (Rocket Run retired here already, as on sendy.gg: this is about the replace alone)
    await send({ from: owner, to: D, data: iface("AdminFacet").encodeFunctionData("adminSetPaused", [ROCKET_MODULE, true]) });
    const up1 = upgrader({ replaceList: { replaces: [named] } });
    const n1 = sent.length;
    logs.length = 0;
    expect(await up1.run("plan")).to.deep.equal({ plan: true, ids: [], replace: [F] });
    expect(sent.length).to.equal(n1, "the plan sends nothing");
    expect(logs.join("\n")).to.match(new RegExp(`upgrade plan: replace PartyFacet would remove ${retiredSel[0]} retiredOne\\(uint256\\), ${retiredSel[1]} retiredTwo\\(address,uint256\\)`));
    const r1 = (await up1.run("all")) as { done: string[]; replaced: string[] };
    expect(r1.replaced).to.deep.equal([F]);
    const mine = sent.slice(n1);
    expect(mine.length, "the deploy and ONE diamondCut").to.equal(2);
    const [cuts1, init1] = iface("DiamondCutFacet").decodeFunctionData("diamondCut", mine[1].data!);
    expect(mine[1].from.toLowerCase()).to.equal(owner);
    expect(getAddress(init1)).to.equal(ZERO);
    expect(cuts1.map((c: any) => [Number(c[1]), c[2].length])).to.deep.equal([
      [1, fnsOf(F).length - 1],
      [0, 1],
      [2, 2],
    ]);
    expect(getAddress(cuts1[2][0]), "a Remove names no facet").to.equal(ZERO);
    expect([...cuts1[2][2]].map((x: string) => x.toLowerCase())).to.deep.equal(retiredSel);
    const m1 = saved();
    const to = getAddress(m1.contracts[F]);
    expect(to).to.not.equal(old);
    expect(m1.replaced.find((x: any) => x.id === "test/m2/PartyFacet").removed).to.deep.equal(retiredSel);
    // the loupe: exactly lib/world.json's functions, the retired ones gone and no longer callable, the gained one back
    expect(await served()).to.deep.equal(described(WORLD, m1));
    for (const sel of retiredSel) expect(await facetOf(sel)).to.equal(ZERO);
    expect(await facetOf(gained)).to.equal(to);
    let gone = "";
    await rpc("eth_call", [{ to: D, data: retiredSel[0] + "0".repeat(64) }, "latest"]).catch((e: any) => (gone = iface("Send").parseError(revertData(e) ?? "0x")?.name ?? String(e?.message)));
    expect(gone).to.equal("FunctionNotFound");
    const text1 = logs.join("\n");
    expect(text1).to.match(new RegExp(`upgrade replace PartyFacet: removes ${retiredSel[0]} retiredOne\\(uint256\\), ${retiredSel[1]} retiredTwo\\(address,uint256\\)`));
    expect(text1).to.match(/upgrade replace PartyFacet: replaces 0x[0-9a-f]{8} \w+\(/);
    expect(text1).to.match(new RegExp(`upgrade replace PartyFacet: adds ${gained} \\w+\\(`));
    expect(text1).to.match(/upgrade replace PartyFacet: cut into the diamond \(\d+ replaced, 1 added, 2 removed; 0x[0-9a-f]+\)/);
    expect(text1).to.match(/upgrade: selectors: the diamond serves exactly what lib\/world\.json describes for this world \(\d+ functions in \d+ facets\)/);
    // once
    expect(await up1.run("all")).to.deep.equal({ done: [] });
    expect(sent.length).to.equal(n1 + 2);

    // 2. a module taken out of lib/world.json: its functions are still served, which stops the run until "removes" names them
    const X = ["rally", "sendlingPocket", "rental", "prizeDraw", "offers"].find((id) => WORLD.modules.find((x) => x.id === id)!.facets.every((name) => fnsOf(name).every((f) => isFunctionSignature(f.format("sighash")))));
    expect(X, "a module whose every function is spelt in elementary types").to.be.a("string");
    const mod = WORLD.modules.find((x) => x.id === X)!;
    const without = { ...WORLD, modules: WORLD.modules.filter((x) => x.id !== X) } as typeof WORLD;
    const sigs = mod.facets.flatMap((name) => fnsOf(name).map((f) => f.format("sighash") as string));
    const sels = sigs.map((x) => selectorOf(x));
    const bare = { replaces: [named] }; // (applied on this world: skipped)
    expect(await stopped(upgrader({ world: without, replaceList: bare }))).to.match(new RegExp(`it serves \\d+ function\\(s\\) no facet of lib/world\\.json has .*retired code is still callable on this world.*Nothing was changed`));
    const entry = { id: `test/m2/retire-${X}`, reason: "a rehearsal.", module: X, facets: mod.facets, functions: sigs };
    // never a protected function, never a function the world still has
    expect(await stopped(upgrader({ world: without, replaceList: { ...bare, removes: [{ ...entry, functions: [...sigs, "diamondCut((address,uint8,bytes4[])[],address,bytes)"] }] } }))).to.match(/never removed|canonical/);
    expect(await stopped(upgrader({ world: without, replaceList: { ...bare, removes: [{ ...entry, functions: [...sigs, "transferOwnership(address)", "facets()"] }] } }))).to.match(/remove test\/m2\/retire-\w+ refused: it names transferOwnership\(address\) \(0xf2fde38b\), facets\(\) \(0x7a0ed627\): the cut, loupe and ownership functions are never removed/);
    expect(await stopped(upgrader({ replaceList: { ...bare, removes: [entry] } }))).to.match(/a function of the world is never removed this way/);
    const up2 = upgrader({ world: without, replaceList: { ...bare, removes: [entry] } });
    const n2 = sent.length;
    logs.length = 0;
    expect(await up2.run("plan")).to.deep.equal({ plan: true, ids: [], remove: [entry.id] });
    expect(sent.length).to.equal(n2, "the plan sends nothing");
    const r2 = (await up2.run("all")) as { done: string[]; removed: string[] };
    expect(r2.removed).to.deep.equal([entry.id]);
    const two = sent.slice(n2);
    expect(two.length, "ONE diamondCut, nothing deployed").to.equal(1);
    const [cuts2, init2] = iface("DiamondCutFacet").decodeFunctionData("diamondCut", two[0].data!);
    expect(two[0].from.toLowerCase()).to.equal(owner);
    expect(getAddress(init2)).to.equal(ZERO);
    expect(cuts2.map((c: any) => [getAddress(c[0]), Number(c[1]), c[2].length])).to.deep.equal([[ZERO, 2, sels.length]]);
    const m2 = saved();
    expect(X! in m2.modules, "the save forgets the module").to.equal(false);
    for (const name of mod.facets) expect(name in m2.contracts, `${name} left the save's contracts`).to.equal(false);
    expect(m2.removed.map((x: any) => [x.id, x.module, x.selectors.length])).to.deep.equal([[entry.id, X, sels.length]]);
    expect(await served()).to.deep.equal(described(without, m2));
    for (const sel of sels) expect(await facetOf(sel)).to.equal(ZERO);
    // what must never leave is still there, and answers
    for (const sig of PROTECTED_FUNCTIONS) expect(await facetOf(selectorOf(sig)), sig).to.not.equal(ZERO);
    expect(String(await call(D, "OwnershipFacet", "owner")).toLowerCase()).to.equal(owner);
    expect(logs.join("\n")).to.match(new RegExp(`upgrade remove test/m2/retire-${X}: cut out of the diamond \\(${sels.length} removed; 0x[0-9a-f]+\\)`));
    expect(logs.join("\n")).to.match(/upgrade: selectors: the diamond serves exactly what lib\/world\.json describes for this world/);
    // once
    expect(await up2.run("all")).to.deep.equal({ done: [] });
    expect(sent.length).to.equal(n2 + 1);
  });
});
