/**
 * Cutting an `optional` module of lib/world.json into a practice world built before it, in place: no reset, so every
 * visitor's account, Send ID, save and the @send claim are kept. This machine's maintenance, at server start, and
 * only when asked (game/PUBLIC.md, "Upgrading a practice world in place"):
 *
 *   PRACTICE_UPGRADE=plan            log what it would do for every optional module the save lacks; change nothing
 *   PRACTICE_UPGRADE=party[,…]       do it for these modules, then serve as usual (a module already in is skipped)
 *   PRACTICE_UPGRADE=all             do it for every optional module the save lacks (game/ops/update-live.sh runs this)
 *
 * The steps, for each module, each checked against the chain first so a run cut short carries on where it stopped:
 *   1. a copy of the save's journal and manifest in <save>/upgrade-<time>/ (the way back, until anyone plays on);
 *   2. its facets and initialiser deployed from the world's deployer, then one diamondCut (Add) with its init, sent
 *      as the diamond's owner: this machine's account, or, once @send is claimed, @send's practice account, which the
 *      practice chain sends for as it sends every visitor's own move (never through the visitor path, which refuses
 *      diamondCut even from the owner's browser: gate/owner.mjs);
 *   3. the Send Power kinds of its own (`game.<id>.*` in LibSendPower's table) that the points module hasn't
 *      registered yet (`rhSetGameKind`, as the owner);
 *   4. its seed (lib/seeds/, seed id = module id): calls to the diamond as the owner, everything else (tokens, pairs)
 *      from the deployer, as the world's build did (a call the seed marks `as: "deployer"`, a deposit of the
 *      deployer's own stand-in SEND, goes as the deployer; the seed is told the owner, ctx.owner, for what it funds);
 *   5. the loupe checked: every selector of its facets served by the facet just deployed;
 *   6. the save's manifest (world.json) given the module, its contracts and its seed's result.
 * Every transaction goes through the server's journaled send, so a restart replays the upgraded world exactly.
 * Several modules (PRACTICE_UPGRADE=all with a whole group missing) go one after another in lib/world.json's order,
 * each through all six steps, the manifest written after each; the log and the answer carry each one's
 * transactions, gas and time.
 *
 * Before any module, every value of PRACTICE_UPGRADE (plan logs it only) runs the Replace step (game/PUBLIC.md,
 * "Replacing a facet on a live world"): a facet a world already has keeps the code it was built with until
 * lib/replace.json names it. For each replace there not yet in the save's `replaced` (by id), on a world with its module:
 *   - the address serving it (the save's, confirmed by the loupe; the loupe's one address after a stop part-way);
 *     nothing of the build's facet may sit on another facet, and a function that address serves and the build lacks
 *     must be named by the entry's `remove` (its canonical signature, reviewed), exactly: none unnamed, none named that
 *     the build still has or another facet serves, and never one of PROTECTED_FUNCTIONS below (the cut, loupe and
 *     ownership functions): else refused;
 *   - its runtime code (metadata stripped, comparableCode): already the build's → recorded as current, nothing sent;
 *     else its hash must be one lib/replace.json's `deployed` lists, and that entry must record a passing storage rule
 *     (game/tools/storage-rule.mjs, the gate step that reads the commit through git) for exactly this checkout's source
 *     files, with no facet that keeps its code here taking or returning a struct the change altered: else refused;
 *   - the build's facet deployed from the deployer, ONE diamondCut as the owner (Replace for the selectors it serves,
 *     Add for the build's new ones, Remove for the ones `remove` names, no init), every selector logged by name
 *     ("replaces", "adds", "removes"), the loupe checked (a removed selector answers the zero address), the save's
 *     `contracts` and `replaced` written ({ id, facet, module, from, to, commit, code, replaced, added, removed, tx, at }).
 * Then the removals (lib/replace.json `removes`: { id, reason, functions, module?, facets? }), for code lib/world.json
 * no longer has at all (a facet or a module taken out of it): one diamondCut (Remove) as the owner for the functions
 * the entry names that the diamond still serves, logged by name, the loupe checked, the save's `removed` written and
 * the retired module and facets dropped from its `modules` and `contracts`. Never a protected function, never a
 * function a facet of lib/world.json has. A removal is never worked out and sent by itself: the run compares the
 * loupe with lib/world.json and STOPS on a served function no facet of lib/world.json has until an entry names it.
 * Last of all, every run that may send (also one with nothing to do) reads the loupe once more and checks that the
 * diamond serves exactly what lib/world.json describes for this world: every function of every facet of the core and
 * of the modules the save has, at the address the save records, and nothing else. A difference throws (what the run
 * sent stays, journaled); the plan logs the same comparison as "upgrade plan: selectors: ...".
 * After the modules, on a public world (`published`), the practice chain's published accounts that have no Send ID get
 * their own (game/published.mjs, the owner's decision 1(b)): one rhJoin each, from that account, journaled; then the
 * diamond's owner marks every house Send ID (a published account's own) not yet marked (RhPointsFacet.rhSetHouse, round
 * 5's decision on U14: off the Send Power boards, never a Biggest Sender prize), and the save's world.json records every
 * published account's Send ID, the house's among them (`published`); a later run finds them all in and sends nothing. A
 * published account inside a Send ID that isn't its own (U12) is logged as a WARNING in the plan and the run and kept
 * under `published.notHouse`, never recorded as done; it doesn't stop the run (the owner decides).
 * Then the Present Hunt (lib/seeds/presents.ts presentsCalls): the wardrobe types the catalogue has beyond the
 * diamond's (the Christmas pieces, and every piece added since) and the running hunt's pool in day order, a new piece
 * each day; and the gifts past the chain's count (lib/seeds/wearables.ts wearablesCalls: the map finds); and the skill
 * of every wardrobe type not set yet (lib/seeds/sendlingStats.ts sendlingStatsCalls, contracts/sendlings/SENDLINGSTATS.md); and
 * each element's set types and a set for every adopted Sendling whose holder hasn't one (lib/seeds/sendlingElementSets.ts
 * elementSetCalls, contracts/sendlings/ELEMENTS.md "The element sets"). Each is read
 * from the chain first and sent by the diamond's owner only when still missing.
 * Last, Season Hall (lib/seeds/season-pieces.ts, the owner's calls of 2026-11-25), the same way, after the types its
 * pieces are: once it serves its wardrobe pieces, ten items a week and the pieces of the season running now and the
 * next (re-named from the next week on where idx 5 is still an eyes piece: a face piece since 2026-12-02); and the XP
 * curve back where its days are all 0 (sendy.gg's test mode of 2026-11-25, taken back 2026-12-04).
 * And a guard: every facet on the diamond whose deployed code differs from the build must be replaced there or kept
 * (`keep`) by lib/replace.json, or the served ABI may not decode it. That covers a module whose cut an earlier run made
 * without recording it (the run stopped before the manifest's write): its facets are compared with the build too, so a
 * module another build cut is never recorded with that build's code (U17); a replace entry for one carries it. And
 * such a module's initialiser, which runs only with its cut: each cut records the init it ran (world.json `cuts`, written
 * right after the cut), and a module whose recorded init (its code, or its call) is not this build's, or isn't
 * recorded, stops the run too (V13). The same for every module the save has with a recorded init: an initialiser
 * edited since its cut never runs again on this world, so the run stops and says so (what changed, and the two ways
 * on: send what the edit sets through the owner's setters or a seed step, then acknowledge it in lib/replace.json
 * `inits`: { module, initCode, initData, reason }, the hashes the message prints; the acknowledged hashes are then
 * recorded in the save's `cuts`, nothing sent). A refused replace, a refused removal or a stale facet stops the whole
 * run before anything is sent ("upgrade stopped: ... Nothing was changed"); the plan logs "would be refused" / "an
 * upgrade run would stop here", which game/ops/update-live.sh's rehearsal fails on.
 */
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { Interface, encodeBytes32String, getAddress, keccak256 } from "ethers";
import { getSelectors } from "../lib/diamond.ts";
import { AMOUNTS } from "../lib/forge-world.ts";
import { SEEDS } from "../lib/seeds/index.ts";
import { seasonHallCalls } from "../lib/seeds/season-pieces.ts";
import { presentsCalls } from "../lib/seeds/presents.ts";
import { wearablesCalls } from "../lib/seeds/wearables.ts";
import { sunkenCalls } from "../lib/seeds/sunken.ts";
import { citadelQuestCalls } from "../lib/seeds/citadel.ts";
import { sendlingStatsCalls } from "../lib/seeds/sendlingStats.ts";
import { elementSetCalls } from "../lib/seeds/sendlingElementSets.ts";
import { marketFeeCalls } from "../lib/seeds/market.ts";
import { rocketRetireCalls } from "../lib/seeds/rocket.ts";
import { seasonBoardCalls } from "../lib/seeds/season-board.ts";
import { initArgs } from "../lib/world.ts";
import { createPublished, publishedRecord } from "./published.mjs";
import { codeHashOf, comparableCode, readReplaceList, selectorOf, verifyChecked } from "./tools/storage-rule.mjs";

const LOUPE = new Interface([
  "function facets() view returns ((address facetAddress, bytes4[] functionSelectors)[])",
  "function facetAddress(bytes4 selector) view returns (address)",
  "function facetFunctionSelectors(address facet) view returns (bytes4[])",
]);
/**
 * What an upgrade never removes, whatever lib/replace.json names: without the cut nothing can be upgraded again,
 * without the loupe nothing (this file included) can tell what the diamond serves, and without ownership nobody can
 * cut. These signatures, and every function the build's own cut, loupe and ownership facets have.
 */
export const PROTECTED_FUNCTIONS = [
  "diamondCut((address,uint8,bytes4[])[],address,bytes)",
  "facets()",
  "facetFunctionSelectors(address)",
  "facetAddresses()",
  "facetAddress(bytes4)",
  "supportsInterface(bytes4)",
  "owner()",
  "pendingOwner()",
  "transferOwnership(address)",
  "acceptOwnership()",
];
export const PROTECTED_FACETS = ["DiamondCutFacet", "DiamondLoupeFacet", "OwnershipFacet"];
const ROOT = path.resolve(import.meta.dirname, "..");
const ZERO = "0x0000000000000000000000000000000000000000";
const hex = (v) => "0x" + BigInt(v).toString(16);
// comparableCode (runtime code with the CBOR metadata removed and immutables zeroed) and codeHashOf (its keccak256,
// lib/replace.json's `deployed[].code`) live beside the storage rule, which needs them too for "already the build's"
export { codeHashOf, comparableCode };

/** `game.<id>.*` kinds of LibSendPower's table, with their base and daily cap: [{ kind, base, cap }]. */
export function powerKindsOf(id, source) {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  const names = new Map([...code.matchAll(/bytes32 internal constant (\w+) = "(game\.[^"]+)"/g)].map((m) => [m[1], m[2]]));
  return [...code.matchAll(/SendPowerKind\((\w+), (\d+), (\d+)\)/g)]
    .map((m) => ({ kind: names.get(m[1]), base: BigInt(m[2]), cap: Number(m[3]) }))
    .filter((k) => k.kind?.startsWith(`game.${id}.`));
}

/**
 * The modules PRACTICE_UPGRADE names: "plan" (every optional module the save lacks, plan only), "all" (every one it
 * lacks, done) or a list of ids.
 */
export function parseWant(value, world, manifest) {
  const v = String(value ?? "").trim();
  if (!v) return null;
  const missing = world.modules.filter((m) => m.optional && !(m.id in (manifest.modules ?? {}))).map((m) => m.id);
  if (v === "plan") return { plan: true, ids: missing };
  if (v === "all") return { plan: false, ids: missing };
  const ids = v.split(",").map((s) => s.trim()).filter(Boolean);
  for (const id of ids) {
    const m = world.modules.find((x) => x.id === id);
    if (!m) throw new Error(`PRACTICE_UPGRADE: ${id} is not a module of lib/world.json`);
    if (!m.optional) throw new Error(`PRACTICE_UPGRADE: ${id} is not optional: a world without it is rebuilt, never upgraded`);
  }
  return { plan: false, ids };
}

/**
 * @param o.rpc            (method, params) => the practice chain (reads, estimates, receipts)
 * @param o.send           (tx) => hash: the server's journaled send (a visitor's account is sent for by impersonation)
 * @param o.contracts      name -> { abi, bytecode }: the build the server serves (gameArtifacts)
 * @param o.world          lib/world.json
 * @param o.accounts       () => this machine's unlocked accounts (lower case)
 * @param o.isVisitor      (address) => whether it is a practice account the server keeps (public mode)
 * @param o.save           { dir, journal, world }: the save folder, its journal.jsonl and its world.json
 * @param o.powerSource    LibSendPower.sol's text (its table of kinds)
 * @param o.artifact       async (name) => its artifact ({ deployedBytecode, sourceName, immutableReferences }): the
 *                         build's runtime code, for the Replace step and the stale-facet guard (the server passes
 *                         Hardhat's artifacts.readArtifact; without it, `contracts[name]` must carry those fields)
 * @param o.root           the checkout (lib/replace.json, the sources, git) (default: this file's project)
 * @param o.replaceList    lib/replace.json's content (default: read from `root`)
 * @param o.checkStorage   (args) => { ok, problems, notes }: the storage rule's recorded result for these sources, and the
 *                         ABI cross-check on this world's facets (default: game/tools/storage-rule.mjs verifyChecked;
 *                         the full rule reads git, which the live server's sandbox can't run: it is the gate step)
 * @param o.published      () => the practice chain's published accounts (eth_accounts), on a public world: each without
 *                         a Send ID gets its own after the modules (game/published.mjs; a cast member with the @handle the
 *                         game gives it when free and `handleGuard` allows it); null (this machine's own game) leaves
 *                         them alone
 * @param o.handleGuard    (handle) => why the public game's SendRH.com name rule refuses it, or null (gate.handleGuard)
 */
export function createUpgrade({
  rpc,
  send,
  contracts,
  world,
  accounts,
  isVisitor = () => false,
  save,
  powerSource,
  clock = Date.now,
  log = () => {},
  artifact = null,
  root = ROOT,
  replaceList = null,
  checkStorage = verifyChecked,
  published = null,
  handleGuard = async () => null,
  beforeSend = () => {}, // called once, before the first transaction is sent (round 7, H7: the handle log's mark)
}) {
  const ifaces = {};
  const iface = (name) => {
    if (!contracts[name]) throw new Error(`no artifact ${name}: build the contracts first`);
    return (ifaces[name] ??= new Interface(contracts[name].abi));
  };
  const call = async (to, contract, fn, args = [], from) => {
    const out = await rpc("eth_call", [{ to, data: iface(contract).encodeFunctionData(fn, args), ...(from ? { from } : {}) }, "latest"]);
    const r = iface(contract).decodeFunctionResult(fn, out);
    return r.length === 1 ? r[0] : r;
  };
  const facetOf = async (diamond, selector) => LOUPE.decodeFunctionResult("facetAddress", await rpc("eth_call", [{ to: diamond, data: LOUPE.encodeFunctionData("facetAddress", [selector]) }, "latest"]))[0];
  const selectorsAt = async (diamond, facet) =>
    LOUPE.decodeFunctionResult("facetFunctionSelectors", await rpc("eth_call", [{ to: diamond, data: LOUPE.encodeFunctionData("facetFunctionSelectors", [facet]) }, "latest"]))[0].map((x) => x.toLowerCase());
  /** Every selector the diamond serves, from the loupe's whole list: Map(selector → the facet address serving it). */
  async function servedAll(diamond) {
    const out = new Map();
    const all = LOUPE.decodeFunctionResult("facets", await rpc("eth_call", [{ to: diamond, data: LOUPE.encodeFunctionData("facets") }, "latest"]))[0];
    for (const f of all) for (const sel of f.functionSelectors) out.set(sel.toLowerCase(), getAddress(f.facetAddress));
    return out;
  }
  /** Every facet lib/world.json names, whether this save has its module or not. */
  const worldFacets = () => [...world.core.facets, ...world.modules.flatMap((m) => m.facets)];
  /** A selector's signature in this build ("partyStart(uint256,uint32,…)"), for the log; undefined when no facet has it. */
  let sigs = null;
  const sigOf = (sel) => {
    if (!sigs) {
      sigs = new Map();
      for (const name of worldFacets()) if (contracts[name]) iface(name).forEachFunction((f) => sigs.set(f.selector, f.format("sighash")));
    }
    return sigs.get(String(sel).toLowerCase());
  };
  /** Selectors as the log lists them: "0x12345678 name(types), …" (`names`: signatures an entry gives for functions the build lost). */
  const show = (sels, names = new Map()) => sels.map((x) => `${x} ${names.get(x) ?? sigOf(x) ?? "(in no facet of this build)"}`).join(", ");
  /** The functions never removed: Map(selector → signature). */
  let guarded = null;
  const protectedSet = () => {
    if (!guarded) {
      guarded = new Map(PROTECTED_FUNCTIONS.map((sig) => [selectorOf(sig), sig]));
      for (const name of PROTECTED_FACETS) if (contracts[name]) iface(name).forEachFunction((f) => guarded.set(f.selector, f.format("sighash")));
    }
    return guarded;
  };
  const artifacts = new Map();
  /** The build's runtime code of `name`, comparable (comparableCode), with its source file. */
  async function builtCode(name) {
    if (!artifacts.has(name)) artifacts.set(name, artifact ? await artifact(name) : contracts[name]);
    const a = artifacts.get(name);
    if (!a?.deployedBytecode || a.deployedBytecode === "0x") throw new Error(`the build has no runtime code for ${name}`);
    return { code: comparableCode(a.deployedBytecode, a.immutableReferences), immutables: a.immutableReferences ?? {}, sourceName: a.sourceName ?? null };
  }
  const list = () => (replaceList ??= readReplaceList(root));

  let spent = { txs: 0, gas: 0n }; // what the module being cut in has sent so far
  /** Sends one transaction, preflighted (a refusal is never mined, so it never reaches the journal); returns its receipt. */
  async function sendChecked(tx, what) {
    try {
      await rpc("eth_estimateGas", [tx]);
    } catch (e) {
      throw new Error(`${what} would be refused: ${e.message ?? e}`);
    }
    const hash = await send(tx);
    const rc = await rpc("eth_getTransactionReceipt", [hash]);
    spent.txs++;
    spent.gas += BigInt(rc.gasUsed ?? 0);
    if (Number(BigInt(rc.status)) !== 1) throw new Error(`${what} reverted (${hash})`);
    return rc;
  }

  /** Who signs as the diamond's owner, or why nobody here can. */
  function ownerSigner(owner) {
    const o = owner.toLowerCase();
    if (accounts().includes(o)) return { from: o, how: "this machine's account" };
    if (isVisitor(o)) return { from: o, how: "the practice account that holds the diamond (@send's, once claimed), sent for by the practice chain as every visitor move is" };
    return { from: null, how: "neither this machine's account nor a practice account this server keeps: cut it from the owner's own wallet instead" };
  }

  // ------------------------------------------------------------------------------------------------------------
  // replacing facets (lib/replace.json)
  // ------------------------------------------------------------------------------------------------------------

  /** Every facet on the save's diamond: the core's and those of every module the save has. */
  const facetsOnDiamond = (manifest) => [...world.core.facets, ...world.modules.filter((m) => m.id in (manifest.modules ?? {})).flatMap((m) => m.facets)];
  const recorded = (manifest, id) => (manifest.replaced ?? []).some((r) => r.id === id);
  /**
   * Facets of modules the save's world.json lacks whose functions are on the diamond all the same, every one at one
   * address: an upgrade that stopped between a module's cut and the manifest's write (U17). Another build may have
   * cut them, so their code is compared with the build's like any facet's on the diamond: { [facet]: { module, addr } }.
   * (Some of a facet's functions there and not others is upgradeOne's own stop: "another module has some?")
   */
  async function cutUnrecorded(manifest) {
    const out = {};
    if (!manifest.diamond) return out;
    const diamond = getAddress(manifest.diamond);
    for (const m of world.modules) {
      if (m.id in (manifest.modules ?? {})) continue;
      for (const name of m.facets) {
        if (!contracts[name]) continue;
        const [first, ...rest] = getSelectors(iface(name));
        if (!first) continue;
        const a = getAddress(await facetOf(diamond, first));
        if (a === ZERO) continue;
        let all = true;
        for (const sel of rest) if (getAddress(await facetOf(diamond, sel)) !== a) all = false;
        if (all) out[name] = { module: m.id, addr: a };
      }
    }
    return out;
  }

  /**
   * What one replace would do on this world: { skip } (its module isn't here), { refuse }, { current } (the deployed
   * code is already the build's: recorded, nothing sent), or { addr, hash, commit, replace, add } (the cut).
   */
  async function inspectReplace(manifest, e, others, trees, unrecorded = {}) {
    const r = { entry: e, facet: e.facet };
    const mod = e.module === "core" ? { id: "core", facets: world.core.facets } : world.modules.find((m) => m.id === e.module);
    if (!mod || !mod.facets.includes(e.facet)) return { ...r, refuse: `lib/replace.json puts ${e.facet} in module ${e.module}, which lib/world.json doesn't` };
    // a module the save lacks: its own cut brings the build's code, unless an earlier run already cut it (U17)
    if (mod.id !== "core" && !(mod.id in (manifest.modules ?? {})) && !unrecorded[e.facet]) return { ...r, skip: `its module ${mod.id} isn't in this world: the module's own cut brings the build's code` };
    if (!contracts[e.facet]) return { ...r, refuse: `no artifact ${e.facet}: build the contracts first` };
    const diamond = getAddress(manifest.diamond);
    const want = getSelectors(iface(e.facet)).map((x) => x.toLowerCase());
    // a function the build no longer has leaves the diamond only when the entry names it ("remove", reviewed): then the
    // cut carries a Remove for it, so the old code stops being callable; never by itself, and never a protected one
    // (a protected name is refused before anything else is read: no state of the world makes it removable)
    const named = new Map((e.remove ?? []).map((sig) => [selectorOf(sig), sig]));
    const guard = protectedSet();
    const lockedNames = [...named.keys()].filter((s) => guard.has(s));
    if (lockedNames.length) return { ...r, refuse: `replacing ${e.facet} would take ${lockedNames.map((s) => `${s} ${guard.get(s)}`).join(", ")} off the diamond: the cut, loupe and ownership functions are never removed` };
    const at = new Map(); // address -> the build's selectors it serves
    const add = [];
    for (const sel of want) {
      const a = getAddress(await facetOf(diamond, sel));
      if (a === ZERO) add.push(sel);
      else at.set(a, [...(at.get(a) ?? []), sel]);
    }
    let addr = manifest.contracts?.[e.facet] ? getAddress(manifest.contracts[e.facet]) : null;
    if (!addr || !at.has(addr)) {
      // a rerun after a stop between the cut and the manifest's write: the loupe knows the one address
      if (at.size !== 1) return { ...r, refuse: `can't tell which address serves ${e.facet}: the save says ${addr ?? "none"}, the loupe shows ${at.size} address(es) for its functions` };
      addr = [...at.keys()][0];
    }
    const elsewhere = [...at.entries()].filter(([a]) => a !== addr).flatMap(([, s]) => s);
    if (elsewhere.length) return { ...r, refuse: `${elsewhere.length} of the build's ${e.facet} functions are served by another facet (${elsewhere.join(", ")}): a replace never moves a function from another facet` };
    const served = await selectorsAt(diamond, addr);
    const dropped = served.filter((s) => !want.includes(s));
    const locked = dropped.filter((s) => guard.has(s));
    if (locked.length) return { ...r, refuse: `replacing ${e.facet} would take ${locked.map((s) => `${s} ${guard.get(s)}`).join(", ")} off the diamond: the cut, loupe and ownership functions are never removed` };
    const unnamed = dropped.filter((s) => !named.has(s));
    if (unnamed.length) {
      return { ...r, refuse: `the build's ${e.facet} lacks ${unnamed.length} function(s) the diamond serves from ${addr} (${unnamed.join(", ")}): a replace never removes a function its lib/replace.json entry doesn't name in "remove"` };
    }
    for (const [sel, sig] of named) {
      if (dropped.includes(sel)) continue;
      if (want.includes(sel)) return { ...r, refuse: `lib/replace.json's "remove" for ${e.facet} names ${sig} (${sel}), which the build's ${e.facet} still has` };
      const at = getAddress(await facetOf(diamond, sel));
      // (off the diamond already: a run that stopped after its cut; nothing left to remove)
      if (at !== ZERO) return { ...r, refuse: `lib/replace.json's "remove" for ${e.facet} names ${sig} (${sel}), which another facet (${at}) serves: a replace only removes its own facet's functions` };
    }
    let built;
    try {
      built = await builtCode(e.facet);
    } catch (err) {
      return { ...r, refuse: err.message };
    }
    const live = comparableCode(await rpc("eth_getCode", [addr, "latest"]), built.immutables);
    const hash = keccak256("0x" + live);
    if (live === built.code) {
      if (add.length) return { ...r, refuse: `the deployed ${e.facet} (${addr}) is the build's code, yet ${add.length} of its functions aren't on the diamond` };
      if (dropped.length) return { ...r, refuse: `the deployed ${e.facet} (${addr}) is the build's code, yet the diamond routes ${dropped.length} function(s) it doesn't have to it (${dropped.join(", ")})` };
      return { ...r, current: true, addr, hash };
    }
    const d = e.deployed.find((x) => x.code.toLowerCase() === hash);
    if (!d) return { ...r, addr, hash, refuse: `the deployed ${e.facet} (${addr}, code ${hash}) is not code this replace was checked against (lib/replace.json lists ${e.deployed.map((x) => x.code).join(", ")})` };
    if (!built.sourceName) return { ...r, refuse: `the build doesn't say which file ${e.facet} comes from (its artifact has no sourceName)` };
    const check = checkStorage({ root, facet: e.facet, rel: built.sourceName, commit: d.commit, deployed: d, others, trees, newStorage: e.newStorage ?? [], removed: e.remove ?? [] });
    if (!check.ok) return { ...r, addr, hash, refuse: `the storage rule against ${d.commit.slice(0, 12)} fails: ${check.problems.join("; ")}` };
    return { ...r, addr, hash, commit: d.commit, replace: served.filter((s) => want.includes(s)), add, remove: [...named.keys()].filter((s) => dropped.includes(s)), names: named, notes: check.notes ?? [] };
  }

  /**
   * The replaces this world still needs (lib/replace.json order), each inspected, and the stale facets: on the diamond,
   * deployed code that differs from the build, and neither replaced here nor kept by lib/replace.json.
   */
  async function planReplaces(manifest) {
    const entries = list().replaces ?? [];
    const pending = entries.filter((e) => !e.keep && !recorded(manifest, e.id));
    const trees = {};
    // the facets that keep their code: every one on the diamond that no pending replace covers (the ABI cross-check)
    const replacing = new Set(pending.map((e) => e.facet));
    const others = new Map();
    for (const name of facetsOnDiamond(manifest)) {
      if (replacing.has(name)) continue;
      try {
        others.set(name, (await builtCode(name)).sourceName);
      } catch {
        others.set(name, null);
      }
    }
    const unrecorded = await cutUnrecorded(manifest);
    const items = [];
    for (const e of pending) items.push(await inspectReplace(manifest, e, others, trees, unrecorded));
    const covered = new Set(entries.filter((e) => e.keep).map((e) => e.facet));
    for (const x of items) if (!x.refuse && !x.skip) covered.add(x.facet);
    const stale = [];
    const differs = async (name, addr) => {
      const built = await builtCode(name);
      return comparableCode(await rpc("eth_getCode", [getAddress(addr), "latest"]), built.immutables) !== built.code;
    };
    for (const name of facetsOnDiamond(manifest)) {
      if (covered.has(name)) continue;
      const addr = manifest.contracts?.[name];
      if (!addr) {
        stale.push({ facet: name, why: "the save's world.json has no address for it" });
        continue;
      }
      let off;
      try {
        off = await differs(name, addr);
      } catch (err) {
        stale.push({ facet: name, why: err.message });
        continue;
      }
      if (!off) continue;
      // a facet this world already replaced (an applied lib/replace.json entry) whose code a later change reached: that
      // entry never runs again here, so the change needs an entry of its own (U5)
      const done = (manifest.replaced ?? []).filter((x) => x.facet === name).at(-1);
      stale.push({
        facet: name,
        why: done
          ? `its deployed code (replaced on this world by ${done.id}) differs from the build: a later change reached its code, and an applied replace never runs again: add a new lib/replace.json entry (a new id) against the commit that built the deployed code`
          : "its deployed code differs from the build and lib/replace.json doesn't replace or keep it: its served ABI may not decode",
      });
    }
    // facets an earlier run cut in without recording their module: the run would record them with whatever code they
    // have, so the next commit's change to one would never be deployed (U17)
    for (const [name, { module, addr }] of Object.entries(unrecorded)) {
      if (covered.has(name)) continue;
      let off;
      try {
        off = await differs(name, addr);
      } catch (err) {
        stale.push({ facet: name, why: err.message });
        continue;
      }
      if (off) {
        stale.push({
          facet: name,
          why: `its module ${module} is on the diamond but not in the save's world.json (an earlier upgrade stopped between its cut and the manifest's write), and its deployed code (${addr}) differs from the build: cut by another build, it would be recorded as it is: add a lib/replace.json entry for it`,
        });
      }
    }
    // the initialiser of such a module ran with that earlier cut, and runs only with a cut: the run would record the
    // module without ever running this build's init, so a fix to it (or to its arguments) would silently never run
    // (V13). The earlier run recorded the init it ran (world.json `cuts`, written right after the cut)
    for (const id of new Set(Object.values(unrecorded).map((u) => u.module))) {
      const mod = world.modules.find((m) => m.id === id);
      if (!mod?.init) continue;
      const name = mod.init.contract;
      const ran = manifest.cuts?.[id];
      let built;
      try {
        built = await builtCode(name);
      } catch (err) {
        stale.push({ facet: name, why: err.message });
        continue;
      }
      const ours = { initCode: hashOf(built.code), initData: hashOf(initCallOf(manifest, mod)) };
      if (ran?.initCode && ours.initCode === ran.initCode && ours.initData === ran.initData) continue;
      const what = ran?.initCode
        ? `was cut in by an earlier run${ran.tx ? ` (${ran.tx})` : ""} whose initialiser (${ran.init}: code ${ran.initCode}) is not what this build would run (${name}: code ${ours.initCode}, its call ${ours.initData === ran.initData ? "the same" : "another"})`
        : "is on the diamond but not in the save's world.json, and the save doesn't record which initialiser its cut ran";
      stale.push({ facet: name, why: `its module ${id} ${what}: the cut is never made again, so this build's init would never run: ${initWayOut(manifest, mod, ran, ours)}` });
    }
    // an edited initialiser of a module this world already has (the audit of 2026-12-08, L9): an init runs only with
    // its module's cut, so a change to it (or to its arguments in lib/world.json) reaches a fresh world and never this
    // one, and the two drift apart in silence. Every cut since V13 records the init it ran (world.json `cuts`): a
    // recorded init that is not this build's stops the run, until lib/replace.json acknowledges it ("inits": what the
    // new init would set was set on each live world by hand, or needs no setting). A module cut before those records
    // existed (the world's own build) has nothing to compare
    const acks = list().inits ?? [];
    const initAcks = [];
    for (const mod of world.modules) {
      const ran = manifest.cuts?.[mod.id];
      if (!mod.init || !ran || !(mod.id in (manifest.modules ?? {}))) continue;
      const name = mod.init.contract;
      let built;
      try {
        built = await builtCode(name);
      } catch (err) {
        stale.push({ facet: name, why: err.message });
        continue;
      }
      const ours = { initCode: hashOf(built.code), initData: hashOf(initCallOf(manifest, mod)) };
      if (ours.initCode === ran.initCode && ours.initData === ran.initData) continue;
      const ack = acks.find((a) => a.module === mod.id && a.initCode === ours.initCode && a.initData === ours.initData);
      if (ack) {
        initAcks.push({ id: mod.id, ...ours, reason: ack.reason });
        continue;
      }
      const was = ran.initCode ? `the initialiser its cut ran (${ran.init}: code ${ran.initCode}) is not what this build would run (${name}: code ${ours.initCode}, its call ${ours.initData === ran.initData ? "the same" : "another"})` : `its cut ran no initialiser, and this build gives it one (${name}: code ${ours.initCode})`;
      stale.push({ facet: name, why: `its module ${mod.id} is in this world, and ${was}: an initialiser runs only with its module's cut, which is never made again, so what this build's init sets would never reach this world: ${editedInitWayOut(mod, ours)}` });
    }
    const removals = manifest.diamond ? await planRemovals(manifest, items, stale) : [];
    return { items, stale, removals, initAcks };
  }

  /**
   * Retired code (the audit of 2026-12-08, M2). Every function the diamond serves must belong to a facet lib/world.json
   * names: one that belongs to none (its facet or module was taken out of lib/world.json, or it was cut in by hand) is
   * old code anyone can still call. It stops the run (pushed onto `stale`) unless lib/replace.json's "removes" names it,
   * reviewed: then the run sends a Remove cut for it. Functions a pending replace handles (its old address: kept, named
   * in its own "remove", or refused there) are left to it. Returns the removes this world still needs:
   * [{ entry, selectors, names }] (a cut), { entry, none: true } (nothing of it is on the diamond: recorded, nothing
   * sent) or { entry, refuse }.
   */
  async function planRemovals(manifest, items, stale) {
    const diamond = getAddress(manifest.diamond);
    const served = await servedAll(diamond);
    const claimed = new Map(); // selector → the facet of lib/world.json that has it in this build
    for (const name of worldFacets()) if (contracts[name]) for (const sel of getSelectors(iface(name))) claimed.set(sel.toLowerCase(), name);
    const handled = new Set(items.filter((x) => x.addr).map((x) => x.addr));
    const guard = protectedSet();
    const pending = (list().removes ?? []).filter((e) => !(manifest.removed ?? []).some((r) => r.id === e.id));
    const named = new Map(); // selector → the pending "removes" entry that names it
    for (const e of pending) for (const sig of e.functions) if (!named.has(selectorOf(sig))) named.set(selectorOf(sig), e);
    const orphans = new Map(); // facet address → the functions it serves that nothing claims or names
    for (const [sel, addr] of served) {
      if (claimed.has(sel) || handled.has(addr) || named.has(sel)) continue;
      orphans.set(addr, [...(orphans.get(addr) ?? []), sel]);
    }
    for (const [addr, sels] of orphans) {
      stale.push({
        facet: `the facet at ${addr}`,
        why: `it serves ${sels.length} function(s) no facet of lib/world.json has (${sels.join(", ")}): retired code is still callable on this world: name them in lib/replace.json's "removes" (each by its signature, with the reason), or put their facet back in lib/world.json`,
      });
    }
    const out = [];
    for (const e of pending) {
      const names = new Map(e.functions.map((sig) => [selectorOf(sig), sig]));
      const locked = [...names].filter(([sel]) => guard.has(sel));
      if (locked.length) {
        out.push({ entry: e, refuse: `it names ${locked.map(([sel, sig]) => `${sig} (${sel})`).join(", ")}: the cut, loupe and ownership functions are never removed` });
        continue;
      }
      const live = [...names].filter(([sel]) => claimed.has(sel));
      if (live.length) {
        out.push({ entry: e, refuse: `it names ${live.map(([sel, sig]) => `${sig} (${sel}), which ${claimed.get(sel)} of lib/world.json has`).join("; ")}: a function of the world is never removed this way (take it out of its facet with a replace that names it in "remove")` });
        continue;
      }
      const selectors = [...names.keys()].filter((sel) => served.has(sel));
      out.push(selectors.length ? { entry: e, selectors, names } : { entry: e, none: true });
    }
    return out;
  }

  /** One "removes" entry: a Remove cut as the owner, the loupe, the manifest. */
  async function removeOne(manifest, x, signer) {
    const diamond = getAddress(manifest.diamond);
    log(`upgrade remove ${x.entry.id}: removes ${show(x.selectors, x.names)}`);
    const cut = await sendChecked({ from: signer.from, to: diamond, data: iface("DiamondCutFacet").encodeFunctionData("diamondCut", [[[ZERO, 2, x.selectors]], ZERO, "0x"]) }, `the diamondCut removing ${x.entry.id}`);
    log(`upgrade remove ${x.entry.id}: cut out of the diamond (${x.selectors.length} removed; ${cut.transactionHash}), signed by ${signer.how}`);
    for (const sel of x.selectors) {
      const at = getAddress(await facetOf(diamond, sel));
      if (at !== ZERO) throw new Error(`remove ${x.entry.id}: selector ${sel} is still served by ${at}`);
    }
    recordRemoved(manifest, x, cut.transactionHash);
  }

  /** A "removes" entry in the save's record; the retired module and facets leave it too once lib/world.json lacks them. */
  function recordRemoved(manifest, x, tx = null) {
    const e = x.entry;
    manifest.removed = [...(manifest.removed ?? []), { id: e.id, ...(e.module ? { module: e.module } : {}), selectors: x.selectors ?? [], ...(tx ? { tx } : { current: true }), at: new Date(clock()).toISOString() }];
    if (e.module && !world.modules.some((m) => m.id === e.module) && manifest.modules && e.module in manifest.modules) {
      const { [e.module]: _gone, ...rest } = manifest.modules;
      manifest.modules = rest;
    }
    const inWorld = new Set(worldFacets());
    for (const name of e.facets ?? []) {
      if (inWorld.has(name) || !manifest.contracts || !(name in manifest.contracts)) continue;
      const { [name]: _gone, ...rest } = manifest.contracts;
      manifest.contracts = rest;
    }
  }

  /**
   * What the diamond serves against what lib/world.json describes for this save: every function of every facet the
   * save has (the core's and its modules'), at the address the save records, and nothing else. A facet lib/replace.json
   * keeps on its old code (`keep`) serves whatever that code has; a function of a module the save doesn't have yet
   * (cut in, not recorded: U17) is not counted against it. { served, expected, facets, missing, wrong, extra }.
   */
  async function servedDiff(manifest) {
    const served = await servedAll(getAddress(manifest.diamond));
    const kept = new Set((list().replaces ?? []).filter((e) => e.keep).map((e) => e.facet));
    const expected = new Map();
    const missing = [];
    const wrong = [];
    const names = facetsOnDiamond(manifest);
    for (const name of names) {
      const addr = manifest.contracts?.[name] ? getAddress(manifest.contracts[name]) : null;
      if (kept.has(name)) {
        for (const [sel, at] of served) if (at === addr) expected.set(sel, name);
        continue;
      }
      if (!contracts[name]) {
        missing.push(`${name} (the build has no artifact for it)`);
        continue;
      }
      iface(name).forEachFunction((f) => {
        expected.set(f.selector, name);
        const at = served.get(f.selector);
        if (!at) missing.push(`${f.selector} ${name}.${f.format("sighash")}`);
        else if (at !== addr) wrong.push(`${f.selector} ${name}.${f.format("sighash")} (served by ${at}, the save records ${addr ?? "no address"})`);
      });
    }
    const elsewhere = new Set(); // functions of lib/world.json's facets the save doesn't have
    for (const name of worldFacets()) if (!names.includes(name) && contracts[name]) for (const sel of getSelectors(iface(name))) elsewhere.add(sel.toLowerCase());
    const extra = [...served].filter(([sel]) => !expected.has(sel) && !elsewhere.has(sel)).map(([sel, at]) => `${sel} (served by ${at})`);
    return { served: served.size, expected: expected.size, facets: names.length, missing, wrong, extra };
  }

  /** After a run: the diamond serves exactly what lib/world.json describes for this save, or the run stops here. */
  async function confirmServed(manifest) {
    if (!manifest.diamond) return;
    const d = await servedDiff(manifest);
    if (d.missing.length || d.wrong.length || d.extra.length) {
      const part = (what, rows) => (rows.length ? [`${rows.length} ${what}: ${rows.slice(0, 12).join(", ")}${rows.length > 12 ? ", …" : ""}`] : []);
      throw new Error(
        `the diamond does not serve exactly what lib/world.json describes for this world (${[...part("missing", d.missing), ...part("at another address", d.wrong), ...part("in no facet of lib/world.json", d.extra)].join("; ")}). ` +
          "What this run sent is journaled and stays",
      );
    }
    log(`upgrade: selectors: the diamond serves exactly what lib/world.json describes for this world (${d.expected} functions in ${d.facets} facets)`);
  }

  /** One replace: the new facet from the deployer, one diamondCut (Replace + Add) as the owner, the loupe, the manifest. */
  async function replaceOne(manifest, x, signer) {
    const diamond = getAddress(manifest.diamond);
    const deployer = manifest.deployer.toLowerCase();
    const rc = await sendChecked({ from: deployer, data: contracts[x.facet].bytecode }, `deploying ${x.facet}`);
    const to = getAddress(rc.contractAddress);
    log(`upgrade replace ${x.facet}: deployed at ${to}`);
    const gone = x.remove ?? [];
    const cuts = [];
    if (x.replace.length) cuts.push([to, 1, x.replace]);
    if (x.add.length) cuts.push([to, 0, x.add]);
    if (gone.length) cuts.push([ZERO, 2, gone]); // (ERC-2535: a Remove names no facet)
    // every selector the cut touches, by name, before it is sent
    if (x.replace.length) log(`upgrade replace ${x.facet}: replaces ${show(x.replace)}`);
    if (x.add.length) log(`upgrade replace ${x.facet}: adds ${show(x.add)}`);
    if (gone.length) log(`upgrade replace ${x.facet}: removes ${show(gone, x.names)}`);
    const cut = await sendChecked({ from: signer.from, to: diamond, data: iface("DiamondCutFacet").encodeFunctionData("diamondCut", [cuts, ZERO, "0x"]) }, `the diamondCut replacing ${x.facet}`);
    log(`upgrade replace ${x.facet}: cut into the diamond (${x.replace.length} replaced, ${x.add.length} added${gone.length ? `, ${gone.length} removed` : ""}; ${cut.transactionHash}), signed by ${signer.how}`);
    for (const sel of getSelectors(iface(x.facet))) {
      const at = getAddress(await facetOf(diamond, sel));
      if (at !== to) throw new Error(`replace ${x.facet}: selector ${sel} is served by ${at}, not ${to}`);
    }
    for (const sel of gone) {
      const at = getAddress(await facetOf(diamond, sel));
      if (at !== ZERO) throw new Error(`replace ${x.facet}: the removed selector ${sel} is still served by ${at}`);
    }
    manifest.contracts = { ...manifest.contracts, [x.facet]: to };
    manifest.replaced = [
      ...(manifest.replaced ?? []),
      { id: x.entry.id, facet: x.facet, module: x.entry.module, from: x.addr, to, commit: x.commit, code: x.hash, replaced: x.replace.length, added: x.add.length, ...(gone.length ? { removed: gone } : {}), tx: cut.transactionHash, at: new Date(clock()).toISOString() },
    ];
    return to;
  }

  /** A replace whose deployed code is already the build's: recorded (and the manifest's address set), nothing sent. */
  function recordCurrent(manifest, x) {
    manifest.contracts = { ...manifest.contracts, [x.facet]: x.addr };
    manifest.replaced = [...(manifest.replaced ?? []), { id: x.entry.id, facet: x.facet, module: x.entry.module, current: true, to: x.addr, code: x.hash, at: new Date(clock()).toISOString() }];
  }

  async function inspect(manifest, id) {
    const mod = world.modules.find((m) => m.id === id);
    const diamond = getAddress(manifest.diamond);
    const owner = await call(diamond, "OwnershipFacet", "owner");
    const facets = mod.facets.map((name) => ({ name, selectors: getSelectors(iface(name)) }));
    let present = 0, total = 0;
    for (const f of facets) {
      for (const sel of f.selectors) {
        total++;
        if ((await facetOf(diamond, sel)) !== ZERO) present++;
      }
    }
    const seed = SEEDS.find((s) => s.id === id) ?? null;
    const kinds = powerKindsOf(id, powerSource);
    return { mod, diamond, owner: getAddress(owner), signer: ownerSigner(owner), facets, present, total, seed, kinds };
  }

  function backup(saveDir, journal, worldFile) {
    const dir = path.join(saveDir, `upgrade-${new Date(clock()).toISOString().replace(/[:.]/g, "-")}`);
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    for (const f of [journal, worldFile]) {
      if (!existsSync(f)) continue;
      const to = path.join(dir, path.basename(f));
      copyFileSync(f, to);
      chmodSync(to, 0o600);
    }
    return dir;
  }

  function writeManifest(file, manifest) {
    const tmp = `${file}.tmp${process.pid}`;
    writeFileSync(tmp, JSON.stringify(manifest, (k, v) => (typeof v === "bigint" ? v.toString() : v), 2) + "\n", { mode: 0o600 });
    renameSync(tmp, file);
  }

  /** One module, step by step (each step skipped when the chain already has it). */
  /**
   * What to do about a module whose cut an earlier run made with an init that isn't this build's (or that nobody
   * recorded), in words (D5). A guarded init (its own "already initialised" error: every Sendlings init) refuses a second
   * run, so the only ways out are the module's own admin functions, then adding the module to world.json by hand; or,
   * when this build's init is in fact the one that ran (a record lost or never made), its `cuts` record. An unguarded
   * one can be run again by hand.
   */
  function initWayOut(manifest, mod, ran, ours) {
    const name = mod.init.contract;
    const guard = iface(name).fragments.filter((f) => f.type === "error" && /AlreadyInitiali[sz]ed$/.test(f.name)).map((f) => f.name);
    const admins = mod.facets.filter((f) => /Admin/.test(f));
    const record = `"cuts": { "${mod.id}": { "init": "<the init the cut ran>", "initContract": "${name}", "initCode": "${ours.initCode}", "initData": "${ours.initData}" } }`;
    if (guard.length) {
      return (
        `${name} refuses a second run (${guard.join(", ")}), so it can't be run by hand: set what this build's ${name}.${mod.init.function} would set through the module's own admin functions ` +
        `(${admins.length ? admins.join(", ") : `its facets: ${mod.facets.join(", ")}`}), as the owner, then add "${mod.id}" to the save's world.json \`modules\` (and its \`contracts\`), so the run records it and goes on; ` +
        (ran?.initCode ? "or ship the change as a new module" : `or, if this build's ${name} is the one its cut ran (a record lost), add its record to the save's world.json: ${record}`)
      );
    }
    return `run it by hand (a diamondCut with no cuts and ${name}.${mod.init.function}, as the owner) once it is right for this world, then record the module, or ship the change as a new module${ran?.initCode ? "" : `; or, if this build's ${name} is the one its cut ran, add its record to the save's world.json: ${record}`}`;
  }

  /** What to do about an edited initialiser of a module this world already has (L9), in words. */
  function editedInitWayOut(mod, ours) {
    const name = mod.init.contract;
    const admins = mod.facets.filter((f) => /Admin/.test(f));
    return (
      `set what this build's ${name}.${mod.init.function} would set through the module's own admin functions (${admins.length ? admins.join(", ") : `its facets: ${mod.facets.join(", ")}`}), as the owner, on every live world, ` +
      `or ship the change as a new module with its own init; then acknowledge it in lib/replace.json: "inits": [{ "module": "${mod.id}", "initCode": "${ours.initCode}", "initData": "${ours.initData}", "reason": "<what was set on each live world, or why nothing needs setting>" }]`
    );
  }

  /** The init call this build would make for module `mod` on this world: its calldata (args from lib/world.json). */
  const initCallOf = (manifest, mod) => iface(mod.init.contract).encodeFunctionData(mod.init.function, initArgs(mod.init, { sendToken: manifest.sendToken, weth: manifest.weth, v2Factory: manifest.v2Factory }));
  const hashOf = (hexText) => keccak256(String(hexText).startsWith("0x") ? hexText : "0x" + hexText);

  async function upgradeOne(manifest, id) {
    const x = await inspect(manifest, id);
    const { mod, diamond } = x;
    if (!x.signer.from) throw new Error(`${id}: the diamond's owner ${x.owner} is ${x.signer.how}`);
    const owner = x.signer.from;
    const deployer = manifest.deployer.toLowerCase();
    const contractsOut = { ...manifest.contracts };
    // 2. the facets, the init and the cut
    if (x.present === x.total) {
      log(`upgrade ${id}: its ${x.total} selectors are already on the diamond: the cut was made before`);
      for (const f of x.facets) contractsOut[f.name] = getAddress(await facetOf(diamond, f.selectors[0]));
      const ran = manifest.cuts?.[id];
      if (mod.init && ran?.init) contractsOut[mod.init.contract] = getAddress(ran.init);
    } else if (x.present > 0) {
      throw new Error(`${id}: ${x.present} of its ${x.total} selectors are already on the diamond (another module has some?): stopping before a cut that would revert`);
    } else {
      const cuts = [];
      for (const f of x.facets) {
        const rc = await sendChecked({ from: deployer, data: contracts[f.name].bytecode }, `deploying ${f.name}`);
        contractsOut[f.name] = getAddress(rc.contractAddress);
        cuts.push([contractsOut[f.name], 0, f.selectors]);
        log(`upgrade ${id}: deployed ${f.name} at ${contractsOut[f.name]}; its cut adds ${show(f.selectors)}`);
      }
      let init = ZERO, data = "0x";
      if (mod.init) {
        const rc = await sendChecked({ from: deployer, data: contracts[mod.init.contract].bytecode }, `deploying ${mod.init.contract}`);
        init = contractsOut[mod.init.contract] = getAddress(rc.contractAddress);
        data = initCallOf(manifest, mod);
      }
      // the init this cut runs, written BEFORE the cut is sent (V13, D5): a run that stops anywhere after it (a kill
      // between the cut and any later write included) leaves the record, so the next run can tell whether its own
      // build's init is the one that ran. A cut that never lands leaves the selectors off the diamond, and the next
      // run's own cut writes its own record over this one
      const initCode = mod.init ? hashOf(comparableCode(await rpc("eth_getCode", [init, "latest"]), (await builtCode(mod.init.contract)).immutables)) : null;
      manifest.cuts = { ...(manifest.cuts ?? {}), [id]: { init: mod.init ? init : null, initContract: mod.init?.contract ?? null, initCode, initData: mod.init ? hashOf(data) : null, tx: null, at: new Date(clock()).toISOString() } };
      writeManifest(save.world, manifest);
      const rc = await sendChecked({ from: owner, to: diamond, data: iface("DiamondCutFacet").encodeFunctionData("diamondCut", [cuts, init, data]) }, `the diamondCut of ${id}`);
      log(`upgrade ${id}: cut into the diamond (${rc.transactionHash}), signed by ${x.signer.how}`);
      manifest.cuts[id].tx = rc.transactionHash;
      writeManifest(save.world, manifest);
    }
    // 3. its Send Power kinds
    if (x.kinds.length) {
      let have = null;
      try {
        have = new Set((await call(diamond, "RhPointsGameFacet", "rhGameKinds", [0])).map((k) => String(k.kind ?? k[0]).toLowerCase()));
      } catch {
        log(`upgrade ${id}: the points module isn't here: its Send Power kinds wait for it`);
      }
      for (const k of have ? x.kinds : []) {
        const b32 = encodeBytes32String(k.kind);
        if (have.has(b32.toLowerCase())) continue;
        await sendChecked({ from: owner, to: diamond, data: iface("RhPointsGameFacet").encodeFunctionData("rhSetGameKind", [b32, k.base, k.cap]) }, `registering ${k.kind}`);
        log(`upgrade ${id}: Send Power kind ${k.kind} registered (base ${k.base}, ${k.cap} a day)`);
      }
    }
    // 4. its seed: the diamond's calls as the owner, the rest from the deployer
    let seeded = manifest.seeds?.[id];
    if (x.seed) {
      const runner = {
        deployer: getAddress(deployer),
        deploy: async (key, name, args = []) => getAddress((await sendChecked({ from: deployer, data: contracts[name].bytecode + iface(name).encodeDeploy(args).slice(2) }, `${key}: deploying ${name}`)).contractAddress),
        // the diamond's calls as its owner, the rest from the deployer; a call marked `as` goes as that one
        send: async (key, c) => {
          const from = c.as === "deployer" ? deployer : c.as === "owner" ? owner : getAddress(c.to) === diamond ? owner : deployer;
          await sendChecked({ from, to: c.to, data: iface(c.contract).encodeFunctionData(c.fn, c.args ?? []), ...(c.value ? { value: hex(c.value) } : {}) }, key);
        },
        pay: async (key, to, value) => void (await sendChecked({ from: deployer, to, value: hex(value) }, key)),
        read: (to, contract, fn, args = []) => call(to, contract, fn, args, deployer),
        iface,
        log: (m) => log(`upgrade ${id}: ${m}`),
      };
      const net = manifest.net ?? "local";
      seeded = (await x.seed.run({ r: runner, net, diamond, sendToken: manifest.sendToken, weth: manifest.weth, v2Factory: manifest.v2Factory, operator: manifest.operator, owner: x.owner, contracts: contractsOut, amounts: AMOUNTS[net], cast: manifest.cast ?? [] })) ?? true;
      log(`upgrade ${id}: seeded ${JSON.stringify(seeded, (k, v) => (typeof v === "bigint" ? v.toString() : v))}`);
    }
    // 5. the loupe: every selector served by the facet just named
    for (const f of x.facets) {
      for (const sel of f.selectors) {
        const at = getAddress(await facetOf(diamond, sel));
        if (at !== contractsOut[f.name]) throw new Error(`${id}: ${f.name}'s selector ${sel} is served by ${at}, not ${contractsOut[f.name]}`);
      }
    }
    // 6. the manifest
    manifest.contracts = contractsOut;
    manifest.modules = { ...manifest.modules, [id]: x.total };
    manifest.seeds = { ...(manifest.seeds ?? {}), [id]: seeded ?? true };
    manifest.upgrades = [...(manifest.upgrades ?? []), { module: id, at: new Date(clock()).toISOString(), owner: x.owner }];
    return x;
  }

  /** The published accounts' step on this world (game/published.mjs), or null (not a public world, or no SendRH yet). */
  async function publishedStep(manifest) {
    if (!published || !manifest.diamond) return null;
    const diamond = getAddress(manifest.diamond);
    const has = await facetOf(diamond, iface("RhAccountsFacet").getFunction("rhJoin").selector).catch(() => ZERO);
    if (getAddress(has) === ZERO) return null;
    return createPublished({ rpc, send: (tx) => sendChecked(tx, "a published account's step").then((rc) => rc.transactionHash), diamond, accounts: published(), handles: true, handleGuard, canSendAs: (a) => Boolean(ownerSigner(a).from), log: (m) => log(`upgrade: ${m}`) });
  }
  /** What this world's Season Hall still needs from its owner (lib/seeds/season-pieces.ts): [] when nothing. */
  async function hallStep(manifest) {
    if (!manifest.diamond) return [];
    const diamond = getAddress(manifest.diamond);
    return seasonHallCalls((contract, fn, args = []) => call(diamond, contract, fn, args));
  }
  /**
   * The practice $SEND faucet's drip and cooldown as lib/forge-world.ts AMOUNTS sets them for this net (the owner,
   * 2026-12-14: "Reduce starting Send to 1mil per user for the practice": a new player's first drip is its start, and
   * each day's drip after it the same), from the faucet's owner (the deployer); [] when they are already. Balances
   * already held are never touched.
   */
  async function faucetStep(manifest) {
    const want = AMOUNTS[manifest.net ?? "local"];
    if (!manifest.faucet || !want?.faucetDrip) return [];
    const f = getAddress(manifest.faucet);
    const [drip, cooldown] = await Promise.all([call(f, "SendFaucet", "dripAmount"), call(f, "SendFaucet", "cooldown")]);
    if (BigInt(drip) === want.faucetDrip && BigInt(cooldown) === want.faucetCooldown) return [];
    const whole = (v) => (BigInt(v) / 10n ** 18n).toLocaleString("en-US");
    return [{ to: f, contract: "SendFaucet", fn: "configure", args: [want.faucetDrip, want.faucetCooldown], what: `its drip at ${whole(want.faucetDrip)} $SEND every ${Number(want.faucetCooldown) / 3600} h (was ${whole(drip)} every ${Number(cooldown) / 3600} h)` }];
  }
  /**
   * What this world's Present Hunt and Sunken Treasure still need from its owner (lib/seeds/presents.ts presentsCalls,
   * lib/seeds/sunken.ts sunkenCalls; the wardrobe types once, the Present Hunt's when both are there): [] when nothing.
   */
  async function presentsStep(manifest) {
    const mods = manifest.modules ?? {};
    const fees = await ownerStep(manifest);
    if (!manifest.diamond || (!("presents" in mods) && !("sunken" in mods) && !("wearables" in mods) && !("citadel" in mods) && !("sendlingStats" in mods) && !("sendlingElementSets" in mods))) return fees;
    const diamond = getAddress(manifest.diamond);
    const read = (contract, fn, args = []) => call(diamond, contract, fn, args);
    const out = "presents" in mods ? await presentsCalls(read) : [];
    if ("sunken" in mods) out.push(...(await sunkenCalls(read, { types: !("presents" in mods) })));
    // the gifts past the chain's count (the map finds), after the types their pieces are (lib/seeds/wearables.ts)
    if ("wearables" in mods) out.push(...(await wearablesCalls(read)));
    // the Sendlands' quests added since its seed ran (lib/seeds/citadel.ts citadelQuestCalls: the buildings' daily loops)
    if ("citadel" in mods) out.push(...(await citadelQuestCalls(read)));
    // the skill of every wardrobe type not set yet (lib/seeds/sendlingStats.ts), the types the calls above add included
    if ("sendlingStats" in mods) out.push(...(await sendlingStatsCalls(read, { upTo: out.some((c) => c.fn === "wardrobeAdminAddTypes") ? Infinity : 0 })));
    // each element's set types and a set for every Sendling whose holder hasn't one (lib/seeds/sendlingElementSets.ts)
    if ("sendlingElementSets" in mods) out.push(...(await elementSetCalls(read, { upTo: out.some((c) => c.fn === "wardrobeAdminAddTypes") ? Infinity : 0 })));
    out.push(...fees);
    return out;
  }
  /**
   * The Send Marketplace's one fee (lib/seeds/market.ts marketFeeCalls): every owner-set market fee at 1% or less; []
   * when it is. A run sends these right after the modules, before the published accounts' step, whose last sends are the
   * board moves after the house's mark (published.mjs resync); the plan lists them with the Present Hunt's.
   */
  async function marketStep(manifest) {
    const mods = manifest.modules ?? {};
    if (!manifest.diamond || !["auction", "bazaar", "positionMarket"].some((m) => m in mods)) return [];
    const diamond = getAddress(manifest.diamond);
    return marketFeeCalls((contract, fn, args = []) => call(diamond, contract, fn, args));
  }
  /** Rocket Run's retirement (lib/seeds/rocket.ts rocketRetireCalls): no new flights, and no challenge that asks for one. */
  async function rocketStep(manifest) {
    if (!manifest.diamond || !("rhArcade" in (manifest.modules ?? {}))) return [];
    const diamond = getAddress(manifest.diamond);
    return rocketRetireCalls((contract, fn, args = []) => call(diamond, contract, fn, args), (contract, fn) => iface(contract).getFunction(fn).selector);
  }
  /**
   * Season Hall's board is the players' (lib/seeds/season-board.ts seasonBoardCalls): the game's own Send IDs leave it
   * and the players they kept off take the places. [] when it is right, and in a plan made before the diamond serves
   * `seasonPlace` (the run's replace step, which comes first, adds it).
   */
  async function seasonBoardStep(manifest) {
    if (!manifest.diamond || !("season" in (manifest.modules ?? {}))) return [];
    const diamond = getAddress(manifest.diamond);
    if (getAddress(await facetOf(diamond, iface("SeasonsFacet").getFunction("seasonPlace").selector)) === ZERO) return [];
    return seasonBoardCalls((contract, fn, args = []) => call(diamond, contract, fn, args));
  }
  /** What the diamond's owner still sets right after the modules, before the published accounts' step (see marketStep). */
  const ownerStep = async (manifest) => [...(await marketStep(manifest)), ...(await rocketStep(manifest)), ...(await seasonBoardStep(manifest))];
  /** U12: every published account inside a Send ID that isn't its own, as a WARNING line. */
  const notHouseLines = (notHouse, prefix) =>
    notHouse.map((x) => `WARNING: ${prefix}published account #${x.index} (${x.address}) is ${x.why}: it is not recorded as the house's, and nothing here unlinks it (only that Send ID's own vouching wallet can); the owner decides`);
  /** world.json `published` as the chain holds it now (with the owner's marks, `marks`: V25); true when it changed. */
  function recordPublished(manifest, list, marks = null) {
    const rec = publishedRecord(list, new Date(clock()).toISOString(), marks);
    const same = (r) => JSON.stringify({ ...r, at: null });
    if (manifest.published && same(manifest.published) === same(rec)) return false;
    manifest.published = rec;
    return true;
  }

  return {
    inspect,
    /** Runs PRACTICE_UPGRADE's value against the save; returns what it did (or would do). */
    async run(value) {
      const manifest = JSON.parse(readFileSync(save.world, "utf8"));
      const want = parseWant(value, world, manifest);
      if (!want) return null;
      const todo = want.ids.filter((id) => !(id in (manifest.modules ?? {})));
      for (const id of want.ids) if (!todo.includes(id)) log(`upgrade ${id}: already in this world: nothing to do`);
      // first the facets lib/replace.json replaces (before any module is cut in), and the stale-facet guard
      const rp = await planReplaces(manifest);
      const cuts = rp.items.filter((x) => x.replace);
      const currents = rp.items.filter((x) => x.current);
      const refused = rp.items.filter((x) => x.refuse);
      // the functions lib/replace.json's "removes" takes off the diamond (retired facets and modules)
      const removes = rp.removals.filter((x) => x.selectors);
      const removesNone = rp.removals.filter((x) => x.none);
      const refusedRemoves = rp.removals.filter((x) => x.refuse);
      for (const x of rp.items.filter((y) => y.skip)) log(`upgrade replace ${x.facet}: nothing to do: ${x.skip}`);
      if (want.plan) {
        for (const x of cuts) {
          log(
            `upgrade plan: replace ${x.facet} (${x.entry.module}): ${x.entry.reason} The diamond serves it from ${x.addr} ` +
              `(code ${x.hash}, built from ${x.commit.slice(0, 12)}); one diamondCut would replace ${x.replace.length} function(s) ` +
              `and add ${x.add.length}${x.remove.length ? ` and remove ${x.remove.length}` : ""}; the storage rule passes. Run with PRACTICE_UPGRADE=all to do it.`,
          );
          // every selector the cut would touch, by name
          if (x.replace.length) log(`upgrade plan: replace ${x.facet} would replace ${show(x.replace)}`);
          if (x.add.length) log(`upgrade plan: replace ${x.facet} would add ${show(x.add)}`);
          if (x.remove.length) log(`upgrade plan: replace ${x.facet} would remove ${show(x.remove, x.names)}`);
        }
        for (const x of currents) log(`upgrade plan: replace ${x.facet}: its deployed code is already the build's: the next run records it and sends nothing`);
        for (const x of refused) log(`upgrade plan: replace ${x.facet} would be refused: ${x.refuse}`);
        for (const x of removes) log(`upgrade plan: remove ${x.entry.id}: ${x.entry.reason} One diamondCut would remove ${x.selectors.length} function(s): ${show(x.selectors, x.names)}. Run with PRACTICE_UPGRADE=all to do it.`);
        for (const x of removesNone) log(`upgrade plan: remove ${x.entry.id}: none of its functions is on the diamond: the next run records it and sends nothing`);
        for (const x of refusedRemoves) log(`upgrade plan: remove ${x.entry.id} would be refused: ${x.refuse}`);
        for (const a of rp.initAcks) log(`upgrade plan: ${a.id}: its edited initialiser is acknowledged by lib/replace.json ("${a.reason}"): the next run records it and sends nothing`);
        for (const st of rp.stale) log(`upgrade plan: ${st.facet}: ${st.why}: an upgrade run would stop here`);
        if (manifest.diamond) {
          const d = await servedDiff(manifest);
          log(`upgrade plan: selectors: the diamond serves ${d.served} function(s); lib/world.json describes ${d.expected} in ${d.facets} facets for this world (${d.missing.length} missing, ${d.wrong.length} at another address, ${d.extra.length} in no facet of lib/world.json), before this plan's cuts`);
        }
        if (!todo.length) log("upgrade plan: this world has every optional module");
        const hall = await hallStep(manifest);
        for (const c of hall) log(`upgrade plan: Season Hall: the diamond's owner sets ${c.what}`);
        for (const c of await faucetStep(manifest)) log(`upgrade plan: the $SEND faucet: its owner sets ${c.what}`);
        const gifts = await presentsStep(manifest);
        for (const c of gifts) log(`upgrade plan: ${c.label ?? "Present Hunt"}: the diamond's owner sets ${c.what}`);
        const pub = await publishedStep(manifest);
        let pubLook = null;
        if (pub) {
          pubLook = await pub.inspect();
          const { todo: join, waitsForSend, notHouse, unmarked, marks, list } = pubLook;
          log(
            join.length
              ? `upgrade plan: published accounts: ${join.length} of ${accounts().length} have no Send ID (${join.map((x) => `#${x.index}`).join(", ")}): each gets its own, one rhJoin from it, after the modules`
              : `upgrade plan: published accounts: every one holds a Send ID${waitsForSend ? " (the deployer's waits for @send's setup)" : ""}: nothing to do`,
          );
          for (const line of notHouseLines(notHouse, "upgrade plan: ")) log(line);
          const house = list.filter((x) => x.house).length + join.length;
          if (unmarked.length || join.length)
            log(
              marks || cuts.some((x) => x.facet === "RhPointsFacet")
                ? `upgrade plan: house Send IDs: ${house} of the published accounts' own (the cast's included) are the house's; the owner marks those not marked yet (rhSetHouse, one transaction after the joins): off the Send Power boards, never a Biggest Sender prize; then every player off a board its points give it a claim on is moved again (rhSettleDecay, V14)`
                : `upgrade plan: house Send IDs: WARNING: this world's RhPointsFacet has no rhSetHouse, so the house's Send IDs stay on the boards and in the race (only the page's lists leave them out)`,
            );
        }
        for (const id of todo) {
          const x = await inspect(manifest, id);
          log(
            `upgrade plan for ${id}: ${x.facets.length} facets, ${x.total} selectors (${x.present} already on the diamond), ` +
              `${x.mod.init ? `init ${x.mod.init.contract}.${x.mod.init.function}, ` : ""}${x.kinds.length ? `Send Power kinds ${x.kinds.map((k) => k.kind).join(", ")}, ` : ""}` +
              `${x.seed ? `seed "${x.seed.id}", ` : ""}the cut signed by the owner ${x.owner}: ${x.signer.how}. ` +
              `Run with PRACTICE_UPGRADE=${id} to do it (the journal and manifest are copied first).`,
          );
        }
        const pubPlan = pubLook ? pubLook.todo.map((x) => x.index) : [];
        return {
          plan: true,
          ids: todo,
          ...(pubPlan.length ? { published: pubPlan } : {}),
          ...(pubLook?.notHouse.length ? { notHouse: pubLook.notHouse.map((x) => x.index) } : {}),
          ...(pubLook?.unmarked.length ? { unmarked: pubLook.unmarked } : {}),
          ...(cuts.length ? { replace: cuts.map((x) => x.facet) } : {}),
          ...(removes.length ? { remove: removes.map((x) => x.entry.id) } : {}),
          ...(refused.length || refusedRemoves.length ? { refused: [...refused.map((x) => ({ facet: x.facet, why: x.refuse })), ...refusedRemoves.map((x) => ({ remove: x.entry.id, why: x.refuse }))] } : {}),
          ...(rp.stale.length ? { stale: rp.stale } : {}),
          ...(hall.length ? { seasonHall: hall.map((c) => c.what) } : {}),
          ...(gifts.length ? { presents: gifts.map((c) => c.what) } : {}),
        };
      }
      // fail closed: a replace that can't be made safely, or a facet whose live ABI may not decode, stops it all
      if (refused.length || refusedRemoves.length || rp.stale.length) {
        const why = [...refused.map((x) => `replace ${x.facet} refused: ${x.refuse}`), ...refusedRemoves.map((x) => `remove ${x.entry.id} refused: ${x.refuse}`), ...rp.stale.map((st) => `${st.facet}: ${st.why}`)];
        throw new Error(`${why.join("; ")}. Nothing was changed`);
      }
      let signer = null;
      if (cuts.length || removes.length) {
        const owner = await call(getAddress(manifest.diamond), "OwnershipFacet", "owner");
        signer = ownerSigner(owner);
        if (!signer.from) throw new Error(`replace: the diamond's owner ${owner} is ${signer.how}. Nothing was changed`);
      }
      const pub = await publishedStep(manifest);
      const pubLook = pub ? await pub.inspect() : null;
      const pubTodo = pubLook ? pubLook.todo : [];
      // a house Send ID not marked yet is sent for too (the owner's rhSetHouse; after RhPointsFacet's replace, a cut, it can),
      // never one whose mark the owner took off (V25: published.mjs mark() leaves it)
      const offs = pubLook?.unmarked.length ? await pub.unmarks() : [];
      const hallTodo = await hallStep(manifest); // (read again after the replaces and modules, which can change it)
      const giftsTodo = await presentsStep(manifest);
      const faucetTodo = await faucetStep(manifest);
      const willSend = todo.length || cuts.length || removes.length || pubTodo.length || pubLook?.unmarked.some((id) => !offs.includes(id)) || hallTodo.length || giftsTodo.length || faucetTodo.length;
      if (willSend) await beforeSend();
      const dir = willSend ? backup(save.dir, save.journal, save.world) : null;
      if (dir) log(`upgrade: the save's journal and world.json are copied to ${dir}: to undo, stop the server before anyone plays and copy them back`);
      if (currents.length) {
        for (const x of currents) {
          recordCurrent(manifest, x);
          log(`upgrade replace ${x.facet}: its deployed code is already the build's: recorded, nothing sent`);
        }
        writeManifest(save.world, manifest);
      }
      // what needs a record and no transaction: a "removes" entry with nothing left on the diamond, and an edited
      // initialiser lib/replace.json acknowledges (its record becomes this build's)
      if (removesNone.length || rp.initAcks.length) {
        for (const x of removesNone) {
          recordRemoved(manifest, x);
          log(`upgrade remove ${x.entry.id}: none of its functions is on the diamond: recorded, nothing sent`);
        }
        for (const a of rp.initAcks) {
          manifest.cuts = { ...manifest.cuts, [a.id]: { ...manifest.cuts[a.id], initCode: a.initCode, initData: a.initData, acked: a.reason, ackedAt: new Date(clock()).toISOString() } };
          log(`upgrade ${a.id}: its edited initialiser is acknowledged by lib/replace.json ("${a.reason}"): recorded, nothing sent`);
        }
        writeManifest(save.world, manifest);
      }
      if (!willSend) {
        if (pubLook) {
          for (const line of notHouseLines(pubLook.notHouse, "upgrade: ")) log(line);
          if (recordPublished(manifest, pubLook.list, await pub.houseMarks().catch(() => null))) {
            writeManifest(save.world, manifest);
            log("upgrade: published accounts: every one already holds a Send ID: recorded, nothing sent");
          }
        }
        await confirmServed(manifest);
        return { done: [] };
      }
      const t0 = clock();
      const replaced = [];
      const replaceCost = {};
      if (cuts.length) {
        for (const x of cuts) {
          const t = clock();
          spent = { txs: 0, gas: 0n };
          await replaceOne(manifest, x, signer);
          writeManifest(save.world, manifest); // after each, so a stop between two keeps the first
          replaced.push(x.facet);
          replaceCost[x.facet] = { txs: spent.txs, gas: spent.gas.toString(), ms: clock() - t };
          log(`upgrade replace ${x.facet}: done: the build's code serves it (${spent.txs} transactions, ${spent.gas} gas, ${((clock() - t) / 1000).toFixed(1)} s)`);
        }
      }
      // then the retired functions lib/replace.json's "removes" names, each entry one Remove cut
      const removed = [];
      for (const x of removes) {
        const t = clock();
        spent = { txs: 0, gas: 0n };
        await removeOne(manifest, x, signer);
        writeManifest(save.world, manifest);
        removed.push(x.entry.id);
        replaceCost[`remove ${x.entry.id}`] = { txs: spent.txs, gas: spent.gas.toString(), ms: clock() - t };
        log(`upgrade remove ${x.entry.id}: done: ${x.selectors.length} function(s) are off the diamond (${spent.txs} transactions, ${spent.gas} gas, ${((clock() - t) / 1000).toFixed(1)} s)`);
      }
      const done = [];
      const cost = {};
      for (const id of todo) {
        const t = clock();
        spent = { txs: 0, gas: 0n };
        await upgradeOne(manifest, id);
        writeManifest(save.world, manifest); // after each module, so a stop between two keeps the first
        done.push(id);
        cost[id] = { txs: spent.txs, gas: spent.gas.toString(), ms: clock() - t };
        log(`upgrade ${id}: done: the module is in this world (${spent.txs} transactions, ${spent.gas} gas, ${((clock() - t) / 1000).toFixed(1)} s)`);
      }
      // the Send Marketplace's one fee and Rocket Run's retirement, from the owner, before the published accounts' step (ownerStep)
      const feesDone = [];
      const fees = await ownerStep(manifest);
      if (fees.length) {
        const t = clock();
        spent = { txs: 0, gas: 0n };
        const diamond = getAddress(manifest.diamond);
        const owner = await call(diamond, "OwnershipFacet", "owner");
        const who = ownerSigner(owner);
        if (!who.from) log(`WARNING: upgrade: the world still needs ${fees.map((c) => `${c.what} (${c.label})`).join("; ")}: the diamond's owner ${owner} is ${who.how}`);
        else {
          for (const c of fees) {
            await sendChecked({ from: who.from, to: diamond, data: iface(c.contract).encodeFunctionData(c.fn, c.args) }, `${c.label}: ${c.what}`);
            feesDone.push(c.what);
            log(`upgrade: ${c.label}: ${c.what}, signed by ${who.how}`);
          }
          cost.markets = { txs: spent.txs, gas: spent.gas.toString(), ms: clock() - t };
        }
      }
      // the published accounts' own Send IDs, after the modules (the seeds above ran as they always have)
      let joined = [];
      let marked = [];
      if (pub) {
        const t = clock();
        spent = { txs: 0, gas: 0n };
        const r = await pub.run();
        joined = r.joined;
        marked = r.marked;
        const after = await pub.inspect();
        recordPublished(manifest, after.list, await pub.houseMarks().catch(() => null));
        writeManifest(save.world, manifest);
        if (joined.length || marked.length) cost.published = { txs: spent.txs, gas: spent.gas.toString(), ms: clock() - t };
        if (joined.length) log(`upgrade: published accounts: ${joined.length} got a Send ID of their own (${joined.map((x) => `#${x.index} → ${x.id}`).join(", ")}), recorded in world.json`);
        if (marked.length) log(`upgrade: house Send IDs: ${marked.length} marked (#${marked.join(", #")}), recorded in world.json`);
        for (const x of r.skipped) log(`WARNING: upgrade: published account #${x.index} (${x.address}) has no Send ID yet: its @${x.handle} can't be checked with SendRH.com now; the server joins it once SendRH.com answers (visitor moves wait until then)`);
        for (const line of notHouseLines(after.notHouse, "upgrade: ")) log(line);
      }
      // the Present Hunt: the wardrobe types its pieces need and its pool in day order (a new piece each day), and the
      // gifts past the chain's count (the map finds), from the owner; first, so Season Hall's pieces below find their types
      const giftsDone = [...feesDone];
      const gifts = await presentsStep(manifest);
      if (gifts.length) {
        const t = clock();
        spent = { txs: 0, gas: 0n };
        const diamond = getAddress(manifest.diamond);
        const owner = await call(diamond, "OwnershipFacet", "owner");
        const who = ownerSigner(owner);
        if (!who.from) log(`WARNING: upgrade: the Present Hunt still needs ${gifts.map((c) => c.what).join("; ")}: the diamond's owner ${owner} is ${who.how}`);
        else {
          for (const c of gifts) {
            await sendChecked({ from: who.from, to: diamond, data: iface(c.contract).encodeFunctionData(c.fn, c.args) }, `${c.label ?? "Present Hunt"}: ${c.what}`);
            giftsDone.push(c.what);
            log(`upgrade: ${c.label ?? "Present Hunt"}: ${c.what}, signed by ${who.how}`);
          }
          // (not cost.presents: that is the presents module's own, which this would overwrite and lose from the total)
          cost.ownerCalls = { txs: spent.txs, gas: spent.gas.toString(), ms: clock() - t };
        }
      }
      // Season Hall: its ten items a week and wardrobe pieces, and no XP on a practice world, from the diamond's owner
      const hallDone = [];
      const hall = await hallStep(manifest);
      if (hall.length) {
        const t = clock();
        spent = { txs: 0, gas: 0n };
        const diamond = getAddress(manifest.diamond);
        const owner = await call(diamond, "OwnershipFacet", "owner");
        const who = ownerSigner(owner);
        if (!who.from) log(`WARNING: upgrade: Season Hall still needs ${hall.map((c) => c.what).join("; ")}: the diamond's owner ${owner} is ${who.how}`);
        else {
          for (const c of hall) {
            await sendChecked({ from: who.from, to: diamond, data: iface(c.contract).encodeFunctionData(c.fn, c.args) }, `Season Hall: ${c.what}`);
            hallDone.push(c.what);
            log(`upgrade: Season Hall: ${c.what}, signed by ${who.how}`);
          }
          cost.seasonHall = { txs: spent.txs, gas: spent.gas.toString(), ms: clock() - t };
        }
      }
      // the practice $SEND faucet's drip (faucetStep), from the faucet's own owner
      const faucetDone = [];
      const faucet = await faucetStep(manifest);
      if (faucet.length) {
        const t = clock();
        spent = { txs: 0, gas: 0n };
        const owner = await call(getAddress(manifest.faucet), "SendFaucet", "owner");
        const who = ownerSigner(owner);
        if (!who.from) log(`WARNING: upgrade: the $SEND faucet still needs ${faucet.map((c) => c.what).join("; ")}: its owner ${owner} is ${who.how}`);
        else {
          for (const c of faucet) {
            await sendChecked({ from: who.from, to: c.to, data: iface(c.contract).encodeFunctionData(c.fn, c.args) }, `the $SEND faucet: ${c.what}`);
            faucetDone.push(c.what);
            log(`upgrade: the $SEND faucet: ${c.what}, signed by ${who.how}`);
          }
          cost.faucet = { txs: spent.txs, gas: spent.gas.toString(), ms: clock() - t };
        }
      }
      const all = [...Object.values(replaceCost), ...Object.values(cost)].reduce((a, c) => ({ txs: a.txs + c.txs, gas: a.gas + BigInt(c.gas) }), { txs: 0, gas: 0n });
      if (done.length + replaced.length + removed.length > 1) log(`upgrade: ${replaced.length ? `${replaced.length} facet(s) replaced, ` : ""}${removed.length ? `${removed.length} removal(s), ` : ""}${done.length} modules in, ${all.txs} transactions, ${all.gas} gas, ${((clock() - t0) / 1000).toFixed(1)} s`);
      // last: adding, replacing and removing left exactly the functions lib/world.json describes, or the run stops here
      await confirmServed(manifest);
      return {
        done,
        ...(joined.length ? { published: joined.map((x) => x.index) } : {}),
        ...(marked.length ? { marked } : {}),
        ...(hallDone.length ? { seasonHall: hallDone } : {}),
        ...(faucetDone.length ? { faucet: faucetDone } : {}),
        ...(giftsDone.length ? { presents: giftsDone } : {}),
        ...(replaced.length ? { replaced } : {}),
        ...(removed.length ? { removed } : {}),
        ...(replaced.length || removed.length ? { replaceCost } : {}),
        backup: dir,
        cost,
        total: { txs: all.txs, gas: all.gas.toString(), ms: clock() - t0 },
      };
    },
  };
}

/** LibSendPower.sol's text, for its table of kinds. */
export const readPowerSource = (root) => readFileSync(path.join(root, "contracts", "libraries", "LibSendPower.sol"), "utf8");
