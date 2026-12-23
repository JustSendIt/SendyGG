// The Replace step of game/upgrade.mjs (lib/replace.json) on a stub chain: a facet whose deployed code differs is
// replaced with one diamondCut (Replace + Add) as the owner, once; code that is already the build's is recorded and
// nothing sent; unknown deployed code, a failing storage rule, a dropped function or a stale facet that lib/replace.json
// doesn't name stops the run before anything is sent; a rerun after a stop between the cut and the manifest's write
// records what the chain already has.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Interface, getAddress, keccak256 } from "ethers";
import { PROTECTED_FUNCTIONS, codeHashOf, comparableCode, createUpgrade } from "../../upgrade.mjs";
import { readReplaceList, selectorOf } from "../storage-rule.mjs";

const ZERO = "0x0000000000000000000000000000000000000000";
const CUT = new Interface(["function diamondCut((address facetAddress, uint8 action, bytes4[] functionSelectors)[] cuts, address init, bytes data)"]);
const LOUPE = new Interface(["function facets() view returns ((address facetAddress, bytes4[] functionSelectors)[])", "function facetAddress(bytes4) view returns (address)", "function facetFunctionSelectors(address) view returns (bytes4[])"]);
const OWN = new Interface(["function owner() view returns (address)"]);
const PAUSE = new Interface(["function adminIsPaused(bytes32) view returns (bool)"]);
const meta = (n) => "a2646970667358221220" + String(n).repeat(64).slice(0, 64) + "64736f6c6343000822" + "0033";
const code = (body, n = 1) => "0x" + body + meta(n);

const OLD_A = code("60aa60aa"); // the deployed FacetA (from the "deployed" commit)
const NEW_A = code("60bb60bb", 2); // the build's FacetA
const B_CODE = code("60cc", 3);
const ABI_OLD_A = ["function a() view returns (uint256)", "function b(uint256)"];
const ABI_NEW_A = [...ABI_OLD_A, "function c()"];
const OWNER = "0x00000000000000000000000000000000000000a1";
const DEPLOYER = "0x00000000000000000000000000000000000000d1";
const DIAMOND = getAddress("0x00000000000000000000000000000000000d1a30");
const COMMIT = "5965e751fb0501e6545e10eef46863ce7c243287";

const world = {
  core: { facets: ["DiamondCutFacet", "DiamondLoupeFacet", "OwnershipFacet"] },
  modules: [
    { id: "modA", facets: ["FacetA"] },
    { id: "modB", facets: ["FacetB"] },
    { id: "modC", optional: true, facets: ["FacetC"] },
  ],
};
const sels = (abi) => new Interface(abi).fragments.filter((f) => f.type === "function").map((f) => f.selector);

/** A diamond on a stub chain: code by address, the loupe, the owner, deployments and diamondCut. */
function chain({ aCode = OLD_A, aAbi = ABI_OLD_A, bCode = B_CODE, withC = true } = {}) {
  const st = { code: new Map(), sel: new Map(), receipts: new Map(), sent: [], next: 0x100, refuse: null };
  const put = (addr, c, abi) => {
    st.code.set(getAddress(addr), c);
    for (const s of sels(abi)) st.sel.set(s, getAddress(addr));
  };
  put("0x0000000000000000000000000000000000000c01", code("c01"), ["function diamondCut((address,uint8,bytes4[])[],address,bytes)"]);
  put("0x0000000000000000000000000000000000000c02", code("c02"), LOUPE.fragments.map((f) => f.format("full")));
  put("0x0000000000000000000000000000000000000c03", code("c03"), ["function owner() view returns (address)"]);
  put("0x00000000000000000000000000000000000000a0", aCode, aAbi);
  put("0x00000000000000000000000000000000000000b0", bCode, ["function bb()"]);
  if (withC) put("0x00000000000000000000000000000000000000c0", code("60dd", 5), ["function cc()"]);
  const rpc = async (method, params = []) => {
    if (method === "eth_getCode") return st.code.get(getAddress(params[0])) ?? "0x";
    if (method === "eth_estimateGas") {
      if (st.refuse) throw new Error(st.refuse);
      return "0x5208";
    }
    if (method === "eth_getTransactionReceipt") return st.receipts.get(params[0]);
    if (method === "eth_call") {
      const { data } = params[0];
      const sel = data.slice(0, 10);
      if (sel === LOUPE.getFunction("facetAddress").selector) return LOUPE.encodeFunctionResult("facetAddress", [st.sel.get(LOUPE.decodeFunctionData("facetAddress", data)[0]) ?? ZERO]);
      if (sel === LOUPE.getFunction("facetFunctionSelectors").selector) {
        const at = getAddress(LOUPE.decodeFunctionData("facetFunctionSelectors", data)[0]);
        return LOUPE.encodeFunctionResult("facetFunctionSelectors", [[...st.sel.entries()].filter(([, a]) => a === at).map(([s]) => s)]);
      }
      if (sel === LOUPE.getFunction("facets").selector) {
        const by = new Map();
        for (const [s, a] of st.sel) by.set(a, [...(by.get(a) ?? []), s]);
        return LOUPE.encodeFunctionResult("facets", [[...by].map(([a, list]) => [a, list])]);
      }
      if (sel === OWN.getFunction("owner").selector) return OWN.encodeFunctionResult("owner", [OWNER]);
      throw new Error(`stub chain: no eth_call ${sel}`);
    }
    throw new Error(`stub chain: no ${method}`);
  };
  const send = async (tx) => {
    st.sent.push(tx);
    const hash = keccak256("0x" + st.sent.length.toString(16).padStart(4, "0"));
    let contractAddress = null;
    if (!tx.to) {
      contractAddress = getAddress("0x" + (st.next++).toString(16).padStart(40, "0"));
      st.code.set(contractAddress, runtimeOf[tx.data]);
    } else if (getAddress(tx.to) === DIAMOND && tx.data.startsWith(CUT.getFunction("diamondCut").selector)) {
      assert.equal(tx.from.toLowerCase(), OWNER, "the cut is the owner's");
      applyCut(st, CUT.decodeFunctionData("diamondCut", tx.data)[0]);
    }
    st.receipts.set(hash, { status: "0x1", gasUsed: "0x64", contractAddress, transactionHash: hash });
    return hash;
  };
  return { st, rpc, send };
}
function applyCut(st, cuts) {
  for (const [facet, action, list] of cuts) {
    for (const s of list) {
      const have = st.sel.get(s);
      if (Number(action) === 0) assert.ok(!have, `Add ${s}: already there`);
      if (Number(action) === 1) assert.ok(have && have !== getAddress(facet), `Replace ${s}: must exist elsewhere`);
      if (Number(action) === 2) {
        // ERC-2535 (LibDiamond.removeFunctions): a Remove names no facet, and only a function the diamond serves
        assert.equal(getAddress(facet), ZERO, `Remove ${s}: the facet address must be zero`);
        assert.ok(have, `Remove ${s}: not on the diamond`);
        st.sel.delete(s);
        continue;
      }
      st.sel.set(s, getAddress(facet));
    }
  }
}

const CREATION_A = "0x60806040aa"; // stands for the build's creation code; deploying it leaves NEW_A
const runtimeOf = { [CREATION_A]: NEW_A, "0x06": code("60dd", 6) };
const contracts = {
  DiamondCutFacet: { abi: CUT.fragments, bytecode: "0x01" },
  DiamondLoupeFacet: { abi: LOUPE.fragments, bytecode: "0x02" },
  OwnershipFacet: { abi: OWN.fragments, bytecode: "0x03" },
  FacetA: { abi: ABI_NEW_A, bytecode: CREATION_A },
  FacetB: { abi: ["function bb()"], bytecode: "0x05" },
  FacetC: { abi: ["function cc()"], bytecode: "0x06" },
};
const built = {
  DiamondCutFacet: code("c01", 7),
  DiamondLoupeFacet: code("c02", 7),
  OwnershipFacet: code("c03", 7),
  FacetA: NEW_A,
  FacetB: code("60cc", 9), // the same code as deployed, other metadata
  FacetC: code("60dd"),
};
const artifact = async (name) => ({ deployedBytecode: built[name], sourceName: `contracts/${name}.sol` });
const entry = (o = {}) => ({ id: "test/FacetA", facet: "FacetA", module: "modA", reason: "a test replace.", deployed: [{ commit: COMMIT, code: codeHashOf(OLD_A) }], ...o });

function save(extra = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), "upgrade-replace-"));
  const manifest = {
    diamond: DIAMOND,
    deployer: DEPLOYER,
    contracts: {
      DiamondCutFacet: "0x0000000000000000000000000000000000000c01",
      DiamondLoupeFacet: "0x0000000000000000000000000000000000000c02",
      OwnershipFacet: "0x0000000000000000000000000000000000000c03",
      FacetA: "0x00000000000000000000000000000000000000a0",
      FacetB: "0x00000000000000000000000000000000000000b0",
      FacetC: "0x00000000000000000000000000000000000000c0",
    },
    modules: { modA: 2, modB: 1, modC: 1 },
    seeds: {},
    ...extra,
  };
  writeFileSync(path.join(dir, "world.json"), JSON.stringify(manifest));
  writeFileSync(path.join(dir, "journal.jsonl"), '{"k":"tx"}\n');
  return { dir, journal: path.join(dir, "journal.jsonl"), world: path.join(dir, "world.json") };
}
function upgrader(c, s, o = {}) {
  const logs = [];
  const checks = [];
  const up = createUpgrade({
    rpc: c.rpc,
    send: c.send,
    contracts: o.contracts ?? contracts,
    world: o.world ?? world,
    accounts: () => [DEPLOYER],
    isVisitor: (a) => a.toLowerCase() === OWNER,
    save: s,
    powerSource: "",
    artifact: o.artifact ?? artifact,
    replaceList: o.replaceList ?? { replaces: [entry()] },
    checkStorage: (args) => {
      checks.push(args);
      return o.storage ?? { ok: true, problems: [], notes: [] };
    },
    log: (m) => logs.push(m),
    ...(o.beforeSend ? { beforeSend: o.beforeSend } : {}),
  });
  return { up, logs, checks };
}
const read = (s) => JSON.parse(readFileSync(s.world, "utf8"));
const backups = (s) => readdirSync(s.dir).filter((f) => f.startsWith("upgrade-"));

test("comparable code: the metadata goes, the code stays", () => {
  assert.equal(comparableCode(code("6001", 1)), comparableCode(code("6001", 2)));
  assert.notEqual(comparableCode(code("6001")), comparableCode(code("6002")));
  assert.equal(comparableCode("0x" + "11".repeat(8), { 1: [{ start: 2, length: 3 }] }), "1111000000111111");
  assert.equal(codeHashOf(code("6001", 1)), codeHashOf(code("6001", 5)));
});

test("a differing facet: the plan sends nothing; the run replaces it with one cut as the owner, once", async () => {
  const c = chain();
  const s = save();
  const { up, logs, checks } = upgrader(c, s);
  const plan = await up.run("plan");
  assert.deepEqual(plan, { plan: true, ids: [], replace: ["FacetA"] });
  assert.equal(c.st.sent.length, 0);
  assert.match(logs.join("\n"), /upgrade plan: replace FacetA \(modA\): a test replace\. The diamond serves it from 0x0{38}a0 \(code 0x[0-9a-f]{64}, built from 5965e751fb05\); one diamondCut would replace 2 function\(s\) and add 1; the storage rule passes/);
  assert.equal(checks[0].commit, COMMIT);
  assert.equal(checks[0].rel, "contracts/FacetA.sol");
  assert.deepEqual([...checks[0].others.keys()].sort(), ["DiamondCutFacet", "DiamondLoupeFacet", "FacetB", "FacetC", "OwnershipFacet"], "the ABI cross-check sees every facet that keeps its code");
  assert.equal(backups(s).length, 0);

  const r = await up.run("all");
  assert.deepEqual(r.done, []);
  assert.deepEqual(r.replaced, ["FacetA"]);
  assert.equal(c.st.sent.length, 2, "the deploy and one cut");
  assert.equal(c.st.sent[0].from, DEPLOYER);
  const [cuts] = CUT.decodeFunctionData("diamondCut", c.st.sent[1].data);
  assert.deepEqual(cuts.map(([, action, list]) => [Number(action), list.length]), [[1, 2], [0, 1]]);
  const to = getAddress(cuts[0][0]);
  for (const sel of sels(ABI_NEW_A)) assert.equal(c.st.sel.get(sel), to, "every selector on the new facet");
  const m = read(s);
  assert.equal(m.contracts.FacetA, to);
  assert.equal(m.replaced.length, 1);
  assert.deepEqual(
    { id: m.replaced[0].id, from: m.replaced[0].from, to: m.replaced[0].to, commit: m.replaced[0].commit, code: m.replaced[0].code, replaced: m.replaced[0].replaced, added: m.replaced[0].added },
    { id: "test/FacetA", from: getAddress("0x00000000000000000000000000000000000000a0"), to, commit: COMMIT, code: codeHashOf(OLD_A), replaced: 2, added: 1 },
  );
  assert.equal(backups(s).length, 1, "the journal and manifest copied first");
  assert.ok(existsSync(path.join(s.dir, backups(s)[0], "world.json")));
  assert.match(logs.join("\n"), /upgrade replace FacetA: cut into the diamond \(2 replaced, 1 added; 0x[0-9a-f]+\), signed by the practice account that holds the diamond/);

  // the second time: recorded, nothing to do
  const again = upgrader(c, s);
  assert.deepEqual(await again.up.run("all"), { done: [] });
  assert.equal(c.st.sent.length, 2);
  assert.deepEqual(await again.up.run("plan"), { plan: true, ids: [] });
  rmSync(s.dir, { recursive: true, force: true });
});

test("code that is already the build's: recorded, nothing sent", async () => {
  const c = chain({ aCode: code("60bb60bb", 4), aAbi: ABI_NEW_A });
  const s = save();
  const { up, logs, checks } = upgrader(c, s);
  assert.deepEqual(await up.run("plan"), { plan: true, ids: [] });
  assert.match(logs.join("\n"), /upgrade plan: replace FacetA: its deployed code is already the build's/);
  assert.deepEqual(await up.run("all"), { done: [] });
  assert.equal(c.st.sent.length, 0);
  assert.equal(checks.length, 0, "no storage rule needed");
  const m = read(s);
  assert.equal(m.replaced[0].current, true);
  assert.equal(m.replaced[0].id, "test/FacetA");
  assert.equal(backups(s).length, 0, "nothing sent, nothing to back up");
  rmSync(s.dir, { recursive: true, force: true });
});

test("refused before anything is sent: unknown deployed code, a failing storage rule, a dropped function, an owner nobody here signs for", async () => {
  // deployed code lib/replace.json doesn't know
  let c = chain({ aCode: code("60ee60ee") });
  let s = save();
  let u = upgrader(c, s);
  const plan = await u.up.run("plan");
  assert.match(plan.refused[0].why, /is not code this replace was checked against/);
  await assert.rejects(u.up.run("all"), /replace FacetA refused: the deployed FacetA .* is not code this replace was checked against.*Nothing was changed/);
  assert.equal(c.st.sent.length, 0);
  assert.equal(read(s).replaced, undefined);
  assert.equal(backups(s).length, 0);

  // the storage rule fails
  c = chain();
  s = save();
  u = upgrader(c, s, { storage: { ok: false, problems: ["FacetA: struct Offer gained `bytes32 pin`"], notes: [] } });
  await assert.rejects(u.up.run("all"), /the storage rule against 5965e751fb05 fails: FacetA: struct Offer gained `bytes32 pin`/);
  assert.equal(c.st.sent.length, 0);

  // the build lacks a function the diamond serves: a replace never removes one
  c = chain({ aAbi: [...ABI_OLD_A, "function gone()"] });
  s = save();
  u = upgrader(c, s);
  await assert.rejects(u.up.run("all"), /lacks 1 function\(s\) the diamond serves .*a replace never removes a function/);
  assert.equal(c.st.sent.length, 0);

  // a module the world lacks (and the diamond too): nothing to replace there (its own cut brings the build's code)
  c = chain({ withC: false });
  s = save({ modules: { modA: 2, modB: 1 } });
  u = upgrader(c, s, { replaceList: { replaces: [entry({ id: "test/FacetC", facet: "FacetC", module: "modC" })] } });
  assert.deepEqual(await u.up.run("plan"), { plan: true, ids: ["modC"], stale: [{ facet: "FacetA", why: "its deployed code differs from the build and lib/replace.json doesn't replace or keep it: its served ABI may not decode" }] });
  assert.match(u.logs.join("\n"), /upgrade replace FacetC: nothing to do: its module modC isn't in this world/);

  // the owner is a wallet this server doesn't keep
  c = chain();
  s = save();
  u = createUpgrade({ rpc: c.rpc, send: c.send, contracts, world, accounts: () => [DEPLOYER], isVisitor: () => false, save: s, powerSource: "", artifact, replaceList: { replaces: [entry()] }, checkStorage: () => ({ ok: true, problems: [] }), log: () => {} });
  await assert.rejects(u.run("all"), /the diamond.s owner 0x00000000000000000000000000000000000000A1 is neither this machine.s account.*Nothing was changed/);
  assert.equal(backups(s).length, 0);
  assert.equal(c.st.sent.length, 0);
});

test("a facet on the diamond whose code differs and that lib/replace.json neither replaces nor keeps stops the run (the served ABI may not decode)", async () => {
  const c = chain({ bCode: code("60c0") });
  const s = save();
  const u = upgrader(c, s);
  const plan = await u.up.run("plan");
  assert.deepEqual(plan.stale, [{ facet: "FacetB", why: "its deployed code differs from the build and lib/replace.json doesn't replace or keep it: its served ABI may not decode" }]);
  assert.match(u.logs.join("\n"), /upgrade plan: FacetB: its deployed code differs from the build .* an upgrade run would stop here/);
  await assert.rejects(u.up.run("all"), /FacetB: its deployed code differs from the build/);
  assert.equal(c.st.sent.length, 0, "not even FacetA's replace");
  // acknowledged with a keep, the run goes ahead
  const k = upgrader(c, s, { replaceList: { replaces: [entry(), { facet: "FacetB", keep: true, reason: "left as it is on purpose" }] } });
  assert.deepEqual((await k.up.run("all")).replaced, ["FacetA"]);
  rmSync(s.dir, { recursive: true, force: true });
});

test("a rerun after a stop between the cut and the manifest's write records what the chain has, with no second cut", async () => {
  const c = chain();
  const s = save();
  // the cut made, the manifest never written (the server stopped)
  const fresh = await c.send({ from: DEPLOYER, data: CREATION_A });
  const to = c.st.receipts.get(fresh).contractAddress;
  await c.send({ from: OWNER, to: DIAMOND, data: CUT.encodeFunctionData("diamondCut", [[[to, 1, sels(ABI_OLD_A)], [to, 0, [sels(ABI_NEW_A)[2]]]], ZERO, "0x"]) });
  const before = c.st.sent.length;
  const u = upgrader(c, s);
  assert.deepEqual(await u.up.run("all"), { done: [] });
  assert.equal(c.st.sent.length, before, "no second cut");
  const m = read(s);
  assert.equal(m.contracts.FacetA, to);
  assert.equal(m.replaced[0].current, true);
  assert.equal(m.replaced[0].to, to);
  rmSync(s.dir, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------------------------------------------
// R23: the Replace runs before any module is cut, and a refused replace or a stale facet keeps every module out
// ---------------------------------------------------------------------------------------------------------------

/** The sent transactions, named: "deploy FacetA", "cut FacetA (Replace 2, Add 1)", "deploy FacetC", "cut (Add 1) +init"… */
function named(sent) {
  const byCreation = Object.fromEntries(Object.entries(contracts).map(([n, c]) => [c.bytecode, n]));
  return sent.map((tx) => {
    if (!tx.to) return `deploy ${byCreation[tx.data] ?? tx.data}`;
    if (tx.data.startsWith(CUT.getFunction("diamondCut").selector)) {
      const [cuts] = CUT.decodeFunctionData("diamondCut", tx.data);
      return `cut ${cuts.map(([, action, list]) => `${["Add", "Replace", "Remove"][Number(action)]} ${[...list].join(",")}`).join(" + ")}`;
    }
    return `call ${tx.data.slice(0, 10)}`;
  });
}

test("R23: a world lacking a module and needing a replace: the replace's deploy and cut go first, then the module's", async () => {
  const c = chain({ withC: false });
  const s = save({ modules: { modA: 2, modB: 1 } });
  const { up } = upgrader(c, s);
  assert.deepEqual(await up.run("plan"), { plan: true, ids: ["modC"], replace: ["FacetA"] });
  const r = await up.run("all");
  assert.deepEqual(r.replaced, ["FacetA"]);
  assert.deepEqual(r.done, ["modC"]);
  const [a, b, cc] = sels(ABI_NEW_A);
  assert.deepEqual(named(c.st.sent), ["deploy FacetA", `cut Replace ${a},${b} + Add ${cc}`, "deploy FacetC", `cut Add ${sels(["function cc()"])[0]}`]);
  const m = read(s);
  assert.deepEqual([m.replaced.map((x) => x.id), Object.keys(m.modules)], [["test/FacetA"], ["modA", "modB", "modC"]]);
  rmSync(s.dir, { recursive: true, force: true });
});

test("R23: a refused replace or a stale facet sends nothing, the missing module's deploy and cut included", async () => {
  // the replace refused (deployed code lib/replace.json doesn't know)
  let c = chain({ aCode: code("60ee60ee"), withC: false });
  let s = save({ modules: { modA: 2, modB: 1 } });
  let u = upgrader(c, s);
  await assert.rejects(u.up.run("all"), /replace FacetA refused: .*Nothing was changed/);
  assert.deepEqual(named(c.st.sent), []);
  assert.equal(read(s).modules.modC, undefined);
  assert.equal(backups(s).length, 0);
  // the storage rule refuses it
  c = chain({ withC: false });
  s = save({ modules: { modA: 2, modB: 1 } });
  u = upgrader(c, s, { storage: { ok: false, problems: ["FacetA: struct Storage member 1 was `uint256 a`"], notes: [] } });
  await assert.rejects(u.up.run("all"), /the storage rule against 5965e751fb05 fails/);
  assert.deepEqual(named(c.st.sent), []);
  // a stale facet (FacetB's code differs, lib/replace.json doesn't name it)
  c = chain({ bCode: code("60c0"), withC: false });
  s = save({ modules: { modA: 2, modB: 1 } });
  u = upgrader(c, s);
  await assert.rejects(u.up.run("all"), /FacetB: its deployed code differs from the build.*Nothing was changed/);
  assert.deepEqual(named(c.st.sent), []);
  assert.equal(read(s).modules.modC, undefined);
  // and a module asked for by name stops the same way
  await assert.rejects(u.up.run("modC"), /FacetB: its deployed code differs/);
  assert.deepEqual(named(c.st.sent), []);
  rmSync(s.dir, { recursive: true, force: true });
});

test("R5: a replace the save already applied is never checked again: a later commit that staled its record cuts a new module in", async () => {
  // FacetA was replaced on this world before (its code is the build's, the save records the id); the record in
  // lib/replace.json no longer matches the sources (a later commit edited a shared library): the server never asks
  const c = chain({ aCode: NEW_A, aAbi: ABI_NEW_A, withC: false });
  const s = save({ modules: { modA: 2, modB: 1 }, replaced: [{ id: "test/FacetA", facet: "FacetA", module: "modA", to: getAddress("0x00000000000000000000000000000000000000a0") }] });
  const { up, checks } = upgrader(c, s, { storage: { ok: false, problems: ["FacetA: the storage-rule check in lib/replace.json covered other sources"], notes: [] } });
  assert.deepEqual(await up.run("plan"), { plan: true, ids: ["modC"] });
  const r = await up.run("all");
  assert.deepEqual([r.done, r.replaced], [["modC"], undefined]);
  assert.deepEqual(named(c.st.sent), ["deploy FacetC", `cut Add ${sels(["function cc()"])[0]}`]);
  assert.equal(checks.length, 0, "the applied replace's record is never read");
  assert.equal(read(s).replaced.length, 1);
  rmSync(s.dir, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------------------------------------------
// U17: a module an earlier run cut in without recording it (the run stopped between its cut and the manifest's write)
// is compared with the build like any facet on the diamond; U5: an applied replace's facet whose code a later change
// reached is refused with what to do
// ---------------------------------------------------------------------------------------------------------------

test("U17: a module cut in by another build and never recorded is a stale facet: nothing is sent, and a replace entry for it carries it", async () => {
  // modC's FacetC on the diamond with another build's code (60de, not the build's 60dd); world.json has no modC
  const other = code("60de", 5);
  const c = chain();
  c.st.code.set(getAddress("0x00000000000000000000000000000000000000c0"), other);
  const s = save({ modules: { modA: 2, modB: 1 } });
  const m0 = read(s);
  delete m0.contracts.FacetC; // the manifest was never written for modC
  writeFileSync(s.world, JSON.stringify(m0));
  const u = upgrader(c, s);
  const plan = await u.up.run("plan");
  assert.deepEqual(plan.stale, [
    {
      facet: "FacetC",
      why: "its module modC is on the diamond but not in the save's world.json (an earlier upgrade stopped between its cut and the manifest's write), and its deployed code (0x00000000000000000000000000000000000000C0) differs from the build: cut by another build, it would be recorded as it is: add a lib/replace.json entry for it",
    },
  ]);
  assert.match(u.logs.join("\n"), /upgrade plan: FacetC: its module modC is on the diamond but not in the save's world\.json .* an upgrade run would stop here/);
  await assert.rejects(u.up.run("all"), /FacetC: its module modC is on the diamond but not in the save's world\.json.*Nothing was changed/);
  assert.equal(c.st.sent.length, 0, "not even FacetA's replace");
  assert.equal(read(s).modules.modC, undefined, "modC is not recorded with the other build's code");

  // the same build's cut (a rerun after its own stop): the code is the build's, so the module is recorded, nothing sent
  const same = chain();
  const s2 = save({ modules: { modA: 2, modB: 1 } });
  const v = upgrader(same, s2, { replaceList: { replaces: [entry(), { facet: "FacetB", keep: true, reason: "left as it is on purpose" }] } });
  const r = await v.up.run("all");
  assert.deepEqual([r.replaced, r.done], [["FacetA"], ["modC"]]);
  assert.match(v.logs.join("\n"), /upgrade modC: its 1 selectors are already on the diamond: the cut was made before/);
  assert.deepEqual(named(same.st.sent), ["deploy FacetA", `cut Replace ${sels(ABI_OLD_A).join(",")} + Add ${sels(ABI_NEW_A)[2]}`], "no deploy or cut for modC");

  // a replace entry for the other build's FacetC (its deployed code known and checked) carries it, then the module is recorded
  const c3 = chain();
  c3.st.code.set(getAddress("0x00000000000000000000000000000000000000c0"), other);
  const s3 = save({ modules: { modA: 2, modB: 1 } });
  const w = upgrader(c3, s3, { replaceList: { replaces: [entry(), entry({ id: "test/FacetC", facet: "FacetC", module: "modC", deployed: [{ commit: COMMIT, code: codeHashOf(other) }] })] } });
  const r3 = await w.up.run("all");
  assert.deepEqual([r3.replaced, r3.done], [["FacetA", "FacetC"], ["modC"]]);
  const m = read(s3);
  assert.equal(comparableCode(c3.st.code.get(getAddress(m.contracts.FacetC))), comparableCode(code("60dd")), "the build's FacetC serves modC");
  assert.deepEqual(m.replaced.map((x) => x.id), ["test/FacetA", "test/FacetC"]);
  assert.equal(m.modules.modC, 1);
});

test("U5: on a world that applied a replace, a later commit whose change reaches that facet's runtime code is refused with what to do (never skipped); a comment-only change goes through", async () => {
  const applied = [{ id: "test/FacetA", facet: "FacetA", module: "modA", to: getAddress("0x00000000000000000000000000000000000000a0") }];
  // the live FacetA is this push's build of it (NEW_A); the later commit's build of FacetA is other code
  const later = code("60bb60bc", 2);
  const c = chain({ aCode: NEW_A, aAbi: ABI_NEW_A, withC: false });
  const s = save({ modules: { modA: 2, modB: 1 }, replaced: applied });
  const marked = { replaces: [entry({ applied: ["sendy.gg"] })] };
  const logs = [];
  const reads = [];
  const up = createUpgrade({
    rpc: c.rpc,
    send: c.send,
    contracts,
    world,
    accounts: () => [DEPLOYER],
    isVisitor: (a) => a.toLowerCase() === OWNER,
    save: s,
    powerSource: "",
    artifact: async (name) => ({ deployedBytecode: name === "FacetA" ? later : built[name], sourceName: `contracts/${name}.sol` }),
    replaceList: marked,
    checkStorage: (args) => (reads.push(args.facet), { ok: true, problems: [], notes: [] }),
    log: (m) => logs.push(m),
  });
  const plan = await up.run("plan");
  assert.deepEqual(plan.stale, [
    {
      facet: "FacetA",
      why: "its deployed code (replaced on this world by test/FacetA) differs from the build: a later change reached its code, and an applied replace never runs again: add a new lib/replace.json entry (a new id) against the commit that built the deployed code",
    },
  ]);
  await assert.rejects(up.run("all"), /FacetA: its deployed code \(replaced on this world by test\/FacetA\) differs from the build.*add a new lib\/replace\.json entry.*Nothing was changed/);
  assert.equal(c.st.sent.length, 0);
  assert.deepEqual(reads, [], "the applied entry's record is never read");
  // a comment-only change (the same code, other metadata): no stale facet, the module goes in
  const ok = upgrader(chain({ aCode: code("60bb60bb", 7), aAbi: ABI_NEW_A, withC: false }), save({ modules: { modA: 2, modB: 1 }, replaced: applied }), { replaceList: marked });
  assert.deepEqual(await ok.up.run("plan"), { plan: true, ids: ["modC"] });
  assert.deepEqual(ok.checks, []);
});

/**
 * sendy.gg after this push: every module of lib/world.json on a diamond (the build's own facets at made-up
 * addresses: a stub chain answering the loupe, getCode and owner), its save's `replaced` listing every replace of
 * lib/replace.json. Null when there is no build here (npx hardhat build --build-profile production).
 */
async function upgradedWorld() {
  const { builtArtifact } = await import("../storage-rule.mjs");
  const { getSelectors } = await import("../../../lib/diamond.ts");
  const ROOT = path.resolve(import.meta.dirname, "..", "..", "..");
  const WORLD = JSON.parse(readFileSync(path.join(ROOT, "lib", "world.json"), "utf8"));
  const art = builtArtifact(ROOT);
  const names = [...WORLD.core.facets, ...WORLD.modules.flatMap((m) => m.facets)];
  const byName = {};
  for (const n of names) {
    const a = art(n);
    if (!a?.deployedBytecode || a.deployedBytecode === "0x") return null;
    byName[n] = a;
  }
  const real = JSON.parse(readFileSync(path.join(ROOT, "lib", "replace.json"), "utf8"));
  const code = new Map(); // address -> runtime code
  const sel = new Map(); // selector -> address
  const contractsOut = {};
  names.forEach((n, i) => {
    const addr = getAddress("0x" + (0x1000 + i).toString(16).padStart(40, "0"));
    contractsOut[n] = addr;
    code.set(addr, byName[n].deployedBytecode);
    for (const s of getSelectors(new Interface(byName[n].abi))) sel.set(s, addr);
  });
  const rpc = async (method, params = []) => {
    if (method === "eth_getCode") return code.get(getAddress(params[0])) ?? "0x";
    if (method === "eth_call") {
      const { data } = params[0];
      const s = data.slice(0, 10);
      if (s === LOUPE.getFunction("facetAddress").selector) return LOUPE.encodeFunctionResult("facetAddress", [sel.get(LOUPE.decodeFunctionData("facetAddress", data)[0]) ?? ZERO]);
      if (s === LOUPE.getFunction("facetFunctionSelectors").selector) {
        const at = getAddress(LOUPE.decodeFunctionData("facetFunctionSelectors", data)[0]);
        return LOUPE.encodeFunctionResult("facetFunctionSelectors", [[...sel.entries()].filter(([, a]) => a === at).map(([x]) => x)]);
      }
      if (s === OWN.getFunction("owner").selector) return OWN.encodeFunctionResult("owner", [OWNER]);
      // Rocket Run is retired here (its module paused: lib/seeds/rocket.ts), as on every world after 2026-12-13
      if (s === PAUSE.getFunction("adminIsPaused").selector) return PAUSE.encodeFunctionResult("adminIsPaused", [true]);
      // the loupe's whole list (M2: the upgrade reads it to find retired code and to check what it leaves)
      if (s === LOUPE.getFunction("facets").selector) {
        const by = new Map();
        for (const [x, at] of sel) by.set(at, [...(by.get(at) ?? []), x]);
        return LOUPE.encodeFunctionResult("facets", [[...by]]);
      }
    }
    throw new Error(`stub chain: ${method} ${params[0]?.data?.slice(0, 10) ?? ""}`);
  };
  const dir = mkdtempSync(path.join(tmpdir(), "upgrade-c-"));
  const ids = real.replaces.filter((e) => !e.keep).map((e) => e.id);
  writeFileSync(
    path.join(dir, "world.json"),
    JSON.stringify({
      diamond: DIAMOND,
      deployer: DEPLOYER,
      contracts: contractsOut,
      modules: Object.fromEntries(WORLD.modules.map((m) => [m.id, 1])),
      seeds: {},
      replaced: real.replaces.filter((e) => !e.keep).map((e) => ({ id: e.id, facet: e.facet, module: e.module, to: contractsOut[e.facet] })),
    }),
  );
  writeFileSync(path.join(dir, "journal.jsonl"), "");
  const s = { dir, journal: path.join(dir, "journal.jsonl"), world: path.join(dir, "world.json") };
  const contracts = Object.fromEntries(names.map((n) => [n, { abi: byName[n].abi, bytecode: byName[n].bytecode }]));
  const up = (o = {}) => {
    const reads = [];
    const logs = [];
    const u = createUpgrade({
      rpc,
      send: async () => assert.fail("nothing is sent"),
      contracts,
      world: WORLD,
      accounts: () => [DEPLOYER],
      isVisitor: (a) => a.toLowerCase() === OWNER,
      save: s,
      powerSource: readFileSync(path.join(ROOT, "contracts", "libraries", "LibSendPower.sol"), "utf8"),
      artifact: async (n) => o.artifact?.(n) ?? byName[n],
      replaceList: o.replaceList,
      checkStorage: (args) => (reads.push(args.facet), { ok: false, problems: ["a record was read"], notes: [] }),
      log: (m) => logs.push(m),
    });
    return { u, reads, logs };
  };
  return { real, ids, byName, up, done: () => rmSync(dir, { recursive: true, force: true }) };
}

test("U5: a later commit C on sendy.gg after this push (the real lib/replace.json marked applied, a comment in a replaced facet's library): the server's plan refuses nothing, finds nothing stale and reads no record; a change that reaches RhAccountsAdminFacet's code is refused", async (t) => {
  const w = await upgradedWorld();
  if (!w) return t.skip("no compiled artifacts here (npx hardhat build --build-profile production)");
  t.after(w.done);
  assert.ok(w.ids.includes("sendlings-guards-2026-11/RhAccountsAdminFacet"));
  const marked = structuredClone(w.real);
  for (const e of marked.replaces) if (!e.keep) e.applied = ["sendy.gg"];
  // C's build of every facet is this build's, but for metadata (a comment changes only the source hashes)
  const ok = w.up({ replaceList: marked });
  assert.deepEqual(await ok.u.run("plan"), { plan: true, ids: [] });
  assert.deepEqual(await ok.u.run("all"), { done: [] });
  assert.deepEqual(ok.reads, [], "no applied replace's record is read");
  assert.doesNotMatch(ok.logs.join("\n"), /would be refused|would stop here/);
  // the same, unmarked: the save's `replaced` alone skips them (the marks only keep the tests' own checks quiet)
  const bare = w.up({ replaceList: structuredClone(w.real) });
  assert.deepEqual(await bare.u.run("plan"), { plan: true, ids: [] });
  assert.deepEqual(bare.reads, []);
  // C' instead changes LibRhAccounts so that RhAccountsAdminFacet's runtime code differs: refused, never skipped
  const other = w.byName.RhAccountsAdminFacet.deployedBytecode.replace(/^0x(..)/, (m, b) => `0x${b === "60" ? "61" : "60"}`);
  const changed = w.up({ replaceList: marked, artifact: (n) => (n === "RhAccountsAdminFacet" ? { ...w.byName[n], deployedBytecode: other } : null) });
  const plan = await changed.u.run("plan");
  assert.deepEqual(plan.stale, [
    {
      facet: "RhAccountsAdminFacet",
      why: "its deployed code (replaced on this world by sendlings-guards-2026-11/RhAccountsAdminFacet) differs from the build: a later change reached its code, and an applied replace never runs again: add a new lib/replace.json entry (a new id) against the commit that built the deployed code",
    },
  ]);
  assert.match(changed.logs.join("\n"), /upgrade plan: RhAccountsAdminFacet: its deployed code \(replaced on this world by sendlings-guards-2026-11\/RhAccountsAdminFacet\) differs from the build.*an upgrade run would stop here/);
  await assert.rejects(changed.u.run("all"), /RhAccountsAdminFacet: its deployed code \(replaced on this world by .*Nothing was changed/);
  assert.deepEqual(changed.reads, []);
});

// ---------------------------------------------------------------------------------------------------------------
// V13: the initialiser a module's cut ran is recorded with the cut, and a later build whose init (or its call) for that
// module differs stops before anything is sent, instead of recording the module with the old init's storage
// ---------------------------------------------------------------------------------------------------------------

test("V13: a module cut in by an earlier run that stopped before its manifest: the init it ran is recorded; a build with another init (or another init call) stops, the same build records the module", async () => {
  const INIT_CREATION = "0x07";
  runtimeOf[INIT_CREATION] = code("60ee", 8);
  const worldOf = (arg) => ({ ...world, modules: world.modules.map((m) => (m.id === "modC" ? { ...m, init: { contract: "InitC", function: "initC", args: [arg] } } : m)) });
  const contractsI = { ...contracts, InitC: { abi: ["function initC(uint256)"], bytecode: INIT_CREATION } };
  const mk = (c, s, { arg = 1, initCode = code("60ee") } = {}) => {
    const logs = [];
    const up = createUpgrade({
      rpc: c.rpc,
      send: c.send,
      contracts: contractsI,
      world: worldOf(arg),
      accounts: () => [DEPLOYER],
      isVisitor: (a) => a.toLowerCase() === OWNER,
      save: s,
      powerSource: "",
      artifact: async (name) => ({ deployedBytecode: name === "InitC" ? initCode : built[name], sourceName: `contracts/${name}.sol` }),
      replaceList: { replaces: [entry()] },
      checkStorage: () => ({ ok: true, problems: [], notes: [] }),
      log: (m) => logs.push(m),
    });
    return { up, logs };
  };
  /** A world whose run cut modC in (with InitC, arg 1) and then stopped before modC's manifest was written. */
  async function stoppedAfterCut() {
    const c = chain({ withC: false });
    const s = save({ modules: { modA: 2, modB: 1 } });
    const realSend = c.send;
    const cc = sels(["function cc()"])[0];
    let at = null;
    c.send = async (tx) => {
      const h = await realSend(tx);
      if (tx.to && getAddress(tx.to) === DIAMOND && tx.data.startsWith(CUT.getFunction("diamondCut").selector)) {
        const [, init] = CUT.decodeFunctionData("diamondCut", tx.data);
        if (getAddress(init) !== ZERO) {
          at = c.st.sel.get(cc);
          c.st.sel.set(cc, getAddress("0x00000000000000000000000000000000000000ee")); // the loupe check after the cut fails: the run stops
        }
      }
      return h;
    };
    await assert.rejects(mk(c, s).up.run("all"), /modC: FacetC's selector .* is served by/);
    c.st.sel.set(cc, at); // (the diamond really serves it from the facet the cut added)
    c.send = realSend;
    return { c, s };
  }
  // the run recorded the init that ran, right after the cut, though modC itself never made it into world.json
  const a = await stoppedAfterCut();
  const m = read(a.s);
  assert.equal(m.modules.modC, undefined);
  assert.equal(m.cuts.modC.initContract, "InitC");
  assert.equal(m.cuts.modC.initCode, keccak256("0x" + comparableCode(code("60ee"))));
  assert.match(m.cuts.modC.initData, /^0x[0-9a-f]{64}$/);
  // a build whose InitC is other code: stopped, nothing sent, modC not recorded
  const other = mk(a.c, a.s, { initCode: code("60ef") });
  const plan = await other.up.run("plan");
  assert.equal(plan.stale?.length, 1, JSON.stringify(plan));
  assert.equal(plan.stale[0].facet, "InitC");
  assert.match(plan.stale[0].why, /^its module modC was cut in by an earlier run \(0x[0-9a-f]+\) whose initialiser \(0x[0-9a-fA-F]{40}: code 0x[0-9a-f]{64}\) is not what this build would run \(InitC: code 0x[0-9a-f]{64}, its call the same\): the cut is never made again, so this build's init would never run: run it by hand/);
  const sent = a.c.st.sent.length;
  await assert.rejects(other.up.run("all"), /InitC: its module modC was cut in by an earlier run .*Nothing was changed/);
  assert.equal(a.c.st.sent.length, sent);
  assert.equal(read(a.s).modules.modC, undefined);
  // the same code but another call (lib/world.json's init argument changed): stopped too
  const args = await mk(a.c, a.s, { arg: 2 }).up.run("plan");
  assert.match(args.stale?.[0]?.why ?? "", /is not what this build would run \(InitC: code 0x[0-9a-f]{64}, its call another\)/);
  // the build that ran it: the module is recorded (its init's address too), nothing sent
  const same = mk(a.c, a.s);
  assert.deepEqual((await same.up.run("plan")).stale, undefined);
  const r = await same.up.run("all");
  assert.deepEqual(r.done, ["modC"]);
  assert.equal(a.c.st.sent.length, sent, "no deploy, no cut: the cut was made before");
  assert.match(same.logs.join("\n"), /upgrade modC: its 1 selectors are already on the diamond: the cut was made before/);
  assert.equal(read(a.s).contracts.InitC, m.cuts.modC.init);
  // a cut a build before the record made (no `cuts` in world.json): which init ran can't be told, so it stops
  const b = await stoppedAfterCut();
  const mb = read(b.s);
  delete mb.cuts;
  writeFileSync(b.s.world, JSON.stringify(mb));
  const unknown = await mk(b.c, b.s).up.run("plan");
  assert.match(unknown.stale?.[0]?.why ?? "", /^its module modC is on the diamond but not in the save's world\.json, and the save doesn't record which initialiser its cut ran/);
  for (const x of [a, b]) rmSync(x.s.dir, { recursive: true, force: true });
});

test("D5: a guarded init (one that refuses a second run) gets the real way out, and the init's record is written before the cut, so a run killed right after the cut leaves it", async () => {
  const INIT_CREATION = "0x08";
  runtimeOf[INIT_CREATION] = code("60f1", 9);
  const worldI = { ...world, modules: world.modules.map((m) => (m.id === "modC" ? { ...m, init: { contract: "InitC", function: "initC", args: [] } } : m)) };
  // a Sendlings-style init: it refuses a second run with its own "already initialised" error
  const guarded = { ...contracts, InitC: { abi: ["function initC()", "error CAlreadyInitialized()"], bytecode: INIT_CREATION } };
  const mk = (c, s, { initCode = code("60f1"), abi = guarded } = {}) => {
    const logs = [];
    const up = createUpgrade({
      rpc: c.rpc,
      send: c.send,
      contracts: abi,
      world: worldI,
      accounts: () => [DEPLOYER],
      isVisitor: (a) => a.toLowerCase() === OWNER,
      save: s,
      powerSource: "",
      artifact: async (name) => ({ deployedBytecode: name === "InitC" ? initCode : built[name], sourceName: `contracts/${name}.sol` }),
      replaceList: { replaces: [entry()] },
      checkStorage: () => ({ ok: true, problems: [], notes: [] }),
      log: (m) => logs.push(m),
    });
    return { up, logs };
  };
  /** A run that is killed right after modC's cut is mined (before anything after it is written). */
  async function killedAfterCut() {
    const c = chain({ withC: false });
    const s = save({ modules: { modA: 2, modB: 1 } });
    const realSend = c.send;
    c.send = async (tx) => {
      const h = await realSend(tx);
      if (tx.to && getAddress(tx.to) === DIAMOND && tx.data.startsWith(CUT.getFunction("diamondCut").selector) && getAddress(CUT.decodeFunctionData("diamondCut", tx.data)[1]) !== ZERO) {
        throw new Error("the server was killed"); // (mined: the selectors are on the diamond)
      }
      return h;
    };
    await assert.rejects(mk(c, s).up.run("all"), /the server was killed/);
    c.send = realSend;
    return { c, s };
  }
  const a = await killedAfterCut();
  const m = read(a.s);
  assert.equal(m.modules.modC, undefined);
  assert.equal(m.cuts?.modC?.initCode, keccak256("0x" + comparableCode(code("60f1"))), "written before the cut was sent");
  assert.equal(m.cuts.modC.tx, null, "(the kill came before the cut's own transaction was noted)");
  // the same build's next run: it recognises its own init, records the module and sends nothing
  const sent = a.c.st.sent.length;
  const same = mk(a.c, a.s);
  assert.deepEqual((await same.up.run("plan")).stale, undefined);
  assert.deepEqual((await same.up.run("all")).done, ["modC"]);
  assert.equal(a.c.st.sent.length, sent);
  // another build's init on the same state: the guarded init's way out, never "run it by hand"
  const b = await killedAfterCut();
  const other = await mk(b.c, b.s, { initCode: code("60f2") }).up.run("plan");
  assert.equal(other.stale?.[0]?.facet, "InitC");
  assert.match(other.stale[0].why, /InitC refuses a second run \(CAlreadyInitialized\), so it can't be run by hand: set what this build's InitC\.initC would set through the module's own admin functions \(its facets: FacetC\), as the owner, then add "modC" to the save's world\.json `modules` \(and its `contracts`\), so the run records it and goes on; or ship the change as a new module$/);
  assert.doesNotMatch(other.stale[0].why, /run it by hand/);
  // no record at all (a cut nobody recorded): the record that would let this build's own init through is spelled out
  const mb = read(b.s);
  delete mb.cuts;
  writeFileSync(b.s.world, JSON.stringify(mb));
  const none = await mk(b.c, b.s).up.run("plan");
  assert.match(none.stale?.[0]?.why ?? "", /doesn't record which initialiser its cut ran: .*InitC refuses a second run .* or, if this build's InitC is the one its cut ran \(a record lost\), add its record to the save's world\.json: "cuts": \{ "modC": \{ "init": "<the init the cut ran>", "initContract": "InitC", "initCode": "0x[0-9a-f]{64}", "initData": "0x[0-9a-f]{64}" \} \}$/);
  for (const x of [a, b]) rmSync(x.s.dir, { recursive: true, force: true });
});

// H7 of round 7: server.mjs sets the handle log's walked-to mark through this hook (sendrh/indexer.mjs markTracked)
test("round 7 (H7): the upgrade's beforeSend hook runs once, before its first transaction, and not at all when nothing is sent", async () => {
  const c = chain();
  const s = save();
  const at = [];
  const { up } = upgrader(c, s, { beforeSend: () => at.push(c.st.sent.length) });
  await up.run("plan");
  assert.deepEqual(at, [], "a plan sends nothing");
  assert.deepEqual((await up.run("all")).replaced, ["FacetA"]);
  assert.deepEqual(at, [0], "once, with nothing sent yet");
  assert.equal(c.st.sent.length, 2);
  rmSync(s.dir, { recursive: true, force: true });
  const d = chain({ aCode: code("60bb60bb", 4), aAbi: ABI_NEW_A });
  const t = save();
  const none = [];
  assert.deepEqual(await upgrader(d, t, { beforeSend: () => none.push(1) }).up.run("all"), { done: [] });
  assert.deepEqual(none, [], "nothing to send: not called");
  rmSync(t.dir, { recursive: true, force: true });
});

// ------------------------------------------------------------------------------------------------------------------
// the contract audit of 2026-12-08: M2 (the upgrade never removed a function) and L9 (an edited initialiser)
// ------------------------------------------------------------------------------------------------------------------

const GONE = sels(["function gone(uint256)"])[0];
const servedBy = (c) => [...c.st.sel.keys()].sort();

test("M2: a replace that names what it retires sends ONE cut that replaces, adds and removes; the old function is off the diamond, and every selector is logged by name", async () => {
  const c = chain({ aAbi: [...ABI_OLD_A, "function gone(uint256)"] });
  const s = save();
  const list = { replaces: [entry({ remove: ["gone(uint256)"] })] };
  const { up, logs, checks } = upgrader(c, s, { replaceList: list });
  assert.equal(c.st.sel.get(GONE), getAddress("0x00000000000000000000000000000000000000a0"), "the old function is callable before");
  const plan = await up.run("plan");
  assert.deepEqual(plan, { plan: true, ids: [], replace: ["FacetA"] });
  assert.equal(c.st.sent.length, 0);
  assert.deepEqual(checks[0].removed, ["gone(uint256)"], "the storage rule is asked about exactly the functions the entry retires");
  assert.match(logs.join("\n"), /one diamondCut would replace 2 function\(s\) and add 1 and remove 1; the storage rule passes/);
  assert.match(logs.join("\n"), new RegExp(`upgrade plan: replace FacetA would remove ${GONE} gone\\(uint256\\)`));
  assert.match(logs.join("\n"), /upgrade plan: selectors: the diamond serves 10 function\(s\); lib\/world\.json describes 10 in 6 facets for this world \(1 missing, 0 at another address, 1 in no facet of lib\/world\.json\), before this plan's cuts/);

  const r = await up.run("all");
  assert.deepEqual(r.replaced, ["FacetA"]);
  assert.equal(c.st.sent.length, 2, "the deploy and one cut");
  const [cuts] = CUT.decodeFunctionData("diamondCut", c.st.sent[1].data);
  assert.deepEqual(cuts.map(([, action, sel]) => [Number(action), sel.length]), [[1, 2], [0, 1], [2, 1]], "Replace, Add, Remove in one cut");
  assert.equal(getAddress(cuts[2][0]), ZERO, "a Remove names no facet");
  assert.deepEqual([...cuts[2][2]], [GONE]);
  assert.equal(c.st.sel.get(GONE), undefined, "the retired function is no longer served");
  // exactly what lib/world.json describes: the three core facets' functions, FacetA's three, FacetB's, FacetC's
  const want = [...sels(CUT.fragments), ...sels(LOUPE.fragments), ...sels(OWN.fragments), ...sels(ABI_NEW_A), ...sels(["function bb()"]), ...sels(["function cc()"])].sort();
  assert.deepEqual(servedBy(c), want);
  const text = logs.join("\n");
  assert.match(text, /upgrade replace FacetA: replaces 0x[0-9a-f]{8} a\(\), 0x[0-9a-f]{8} b\(uint256\)/);
  assert.match(text, /upgrade replace FacetA: adds 0x[0-9a-f]{8} c\(\)/);
  assert.match(text, new RegExp(`upgrade replace FacetA: removes ${GONE} gone\\(uint256\\)`));
  assert.match(text, /cut into the diamond \(2 replaced, 1 added, 1 removed; 0x[0-9a-f]+\)/);
  assert.match(text, /upgrade: selectors: the diamond serves exactly what lib\/world\.json describes for this world \(10 functions in 6 facets\)/);
  assert.deepEqual(read(s).replaced[0].removed, [GONE]);
  // the second time: nothing to do, and the world still checks out
  const again = upgrader(c, s, { replaceList: list });
  assert.deepEqual(await again.up.run("all"), { done: [] });
  assert.equal(c.st.sent.length, 2);
  rmSync(s.dir, { recursive: true, force: true });
});

test("M2: a rerun after a stop between that cut and the manifest's write finds the function already gone and records the build's code", async () => {
  const c = chain({ aAbi: [...ABI_OLD_A, "function gone(uint256)"] });
  const s = save();
  const list = { replaces: [entry({ remove: ["gone(uint256)"] })] };
  const before = readFileSync(s.world, "utf8");
  await upgrader(c, s, { replaceList: list }).up.run("all");
  writeFileSync(s.world, before); // the manifest's write never happened
  const { up } = upgrader(c, s, { replaceList: list });
  assert.deepEqual(await up.run("all"), { done: [] });
  assert.equal(c.st.sent.length, 2, "no second deploy or cut");
  assert.equal(read(s).replaced[0].current, true);
  rmSync(s.dir, { recursive: true, force: true });
});

test("M2: the cut, loupe and ownership functions are never removed, by a replace or by a \"removes\" entry; a \"remove\" can't name what the build keeps or another facet's function", async () => {
  assert.ok(PROTECTED_FUNCTIONS.includes("diamondCut((address,uint8,bytes4[])[],address,bytes)") && PROTECTED_FUNCTIONS.includes("facets()") && PROTECTED_FUNCTIONS.includes("owner()"));
  // a replace entry that names a protected function
  let c = chain();
  let s = save();
  let u = upgrader(c, s, { replaceList: { replaces: [entry({ remove: ["owner()"] })] } });
  await assert.rejects(u.up.run("all"), /replace FacetA refused: replacing FacetA would take 0x8da5cb5b owner\(\) off the diamond: the cut, loupe and ownership functions are never removed.*Nothing was changed/);
  assert.equal(c.st.sent.length, 0);
  // a build of the cut facet that lost diamondCut: even named, it stays
  c = chain({});
  s = save();
  const cutSel = CUT.getFunction("diamondCut").selector;
  const noCut = { ...contracts, DiamondCutFacet: { abi: ["function diamondCutLater()"], bytecode: "0x09" } };
  u = upgrader(c, s, {
    contracts: noCut,
    artifact: async (name) => ({ deployedBytecode: name === "DiamondCutFacet" ? code("c0ffee", 4) : built[name], sourceName: `contracts/${name}.sol` }),
    replaceList: { replaces: [{ id: "test/Cut", facet: "DiamondCutFacet", module: "core", reason: "a bad idea.", remove: ["diamondCut((address,uint8,bytes4[])[],address,bytes)"], deployed: [{ commit: COMMIT, code: "0x" + "ab".repeat(32) }] }, { facet: "FacetA", keep: true, reason: "not this test's" }] },
  });
  await assert.rejects(u.up.run("all"), new RegExp(`replace DiamondCutFacet refused: replacing DiamondCutFacet would take ${cutSel} diamondCut\\(\\(address,uint8,bytes4\\[\\]\\)\\[\\],address,bytes\\) off the diamond`));
  assert.equal(c.st.sent.length, 0);
  // a "removes" entry that names protected functions
  c = chain({ aCode: code("60bb60bb", 4), aAbi: ABI_NEW_A });
  s = save();
  u = upgrader(c, s, { replaceList: { replaces: [], removes: [{ id: "test/no", reason: "never.", functions: ["facets()", "transferOwnership(address)"] }] } });
  const plan = await u.up.run("plan");
  assert.deepEqual(plan.refused.map((x) => x.remove), ["test/no"]);
  assert.match(u.logs.join("\n"), /upgrade plan: remove test\/no would be refused: it names facets\(\) \(0x7a0ed627\), transferOwnership\(address\) \(0xf2fde38b\): the cut, loupe and ownership functions are never removed/);
  await assert.rejects(u.up.run("all"), /remove test\/no refused: .*never removed.*Nothing was changed/);
  assert.equal(c.st.sent.length, 0);
  // a "removes" entry that names a function a facet of lib/world.json has
  u = upgrader(c, s, { replaceList: { replaces: [], removes: [{ id: "test/live", reason: "a slip.", functions: ["bb()"] }] } });
  await assert.rejects(u.up.run("all"), /remove test\/live refused: it names bb\(\) \(0x[0-9a-f]{8}\), which FacetB of lib\/world\.json has: a function of the world is never removed this way/);
  assert.equal(c.st.sent.length, 0);
  // a replace's "remove" that names a function the build still has, or another facet's
  c = chain();
  s = save();
  u = upgrader(c, s, { replaceList: { replaces: [entry({ remove: ["b(uint256)"] })] } });
  await assert.rejects(u.up.run("all"), /"remove" for FacetA names b\(uint256\) \(0x[0-9a-f]{8}\), which the build's FacetA still has/);
  u = upgrader(c, s, { replaceList: { replaces: [entry({ remove: ["bb()"] })] } });
  await assert.rejects(u.up.run("all"), /"remove" for FacetA names bb\(\) \(0x[0-9a-f]{8}\), which another facet \(0x[0-9a-fA-F]{40}\) serves/);
  assert.equal(c.st.sent.length, 0);
  rmSync(s.dir, { recursive: true, force: true });
});

test("M2: a module taken out of lib/world.json whose functions the diamond still serves stops the run; named in \"removes\", one Remove cut takes them off and the save forgets the module", async () => {
  const c = chain({ aCode: code("60bb60bb", 4), aAbi: ABI_NEW_A }); // FacetA is current: this test is about modC
  const s = save();
  const without = { ...world, modules: world.modules.filter((m) => m.id !== "modC") };
  const { FacetC: _c, ...rest } = contracts;
  const CC = sels(["function cc()"])[0];
  // not named anywhere: the retired code is still callable, so the run stops and says how to go on
  let u = upgrader(c, s, { world: without, contracts: rest, replaceList: { replaces: [] } });
  const plan = await u.up.run("plan");
  assert.equal(plan.stale?.length, 1, JSON.stringify(plan));
  assert.match(plan.stale[0].why, new RegExp(`^it serves 1 function\\(s\\) no facet of lib/world\\.json has \\(${CC}\\): retired code is still callable on this world: name them in lib/replace\\.json's "removes"`));
  assert.match(u.logs.join("\n"), /an upgrade run would stop here/);
  await assert.rejects(u.up.run("all"), /the facet at 0x[0-9a-fA-F]{40}: it serves 1 function\(s\) no facet of lib\/world\.json has.*Nothing was changed/);
  assert.equal(c.st.sent.length, 0);
  assert.equal(c.st.sel.get(CC), getAddress("0x00000000000000000000000000000000000000c0"));
  // named: the plan lists it, the run removes it with one cut as the owner
  const list = { replaces: [], removes: [{ id: "retire/modC", module: "modC", facets: ["FacetC"], reason: "modC is retired.", functions: ["cc()"] }] };
  u = upgrader(c, s, { world: without, contracts: rest, replaceList: list });
  assert.deepEqual(await u.up.run("plan"), { plan: true, ids: [], remove: ["retire/modC"] });
  assert.match(u.logs.join("\n"), new RegExp(`upgrade plan: remove retire/modC: modC is retired\\. One diamondCut would remove 1 function\\(s\\): ${CC} cc\\(\\)`));
  const r = await u.up.run("all");
  assert.deepEqual(r.removed, ["retire/modC"]);
  assert.equal(c.st.sent.length, 1, "one cut, no deploy");
  assert.equal(c.st.sent[0].from.toLowerCase(), OWNER);
  const [cuts] = CUT.decodeFunctionData("diamondCut", c.st.sent[0].data);
  assert.deepEqual(cuts.map(([facet, action, sel]) => [getAddress(facet), Number(action), [...sel]]), [[ZERO, 2, [CC]]]);
  assert.equal(c.st.sel.get(CC), undefined, "the retired function is off the diamond");
  const want = [...sels(CUT.fragments), ...sels(LOUPE.fragments), ...sels(OWN.fragments), ...sels(ABI_NEW_A), ...sels(["function bb()"])].sort();
  assert.deepEqual(servedBy(c), want, "exactly the functions lib/world.json describes");
  const m = read(s);
  assert.equal(m.modules.modC, undefined);
  assert.equal(m.contracts.FacetC, undefined);
  assert.deepEqual({ id: m.removed[0].id, module: m.removed[0].module, selectors: m.removed[0].selectors }, { id: "retire/modC", module: "modC", selectors: [CC] });
  assert.match(u.logs.join("\n"), new RegExp(`upgrade remove retire/modC: removes ${CC} cc\\(\\)`));
  assert.match(u.logs.join("\n"), /upgrade: selectors: the diamond serves exactly what lib\/world\.json describes for this world \(9 functions in 5 facets\)/);
  assert.equal(backups(s).length, 1, "the journal and manifest copied first");
  // again: recorded, nothing sent
  u = upgrader(c, s, { world: without, contracts: rest, replaceList: list });
  assert.deepEqual(await u.up.run("all"), { done: [] });
  assert.equal(c.st.sent.length, 1);
  // a world that never had it: the entry is recorded and nothing is sent
  const c2 = chain({ aCode: code("60bb60bb", 4), aAbi: ABI_NEW_A, withC: false });
  const s2 = save({ modules: { modA: 2, modB: 1 } });
  u = upgrader(c2, s2, { world: without, contracts: rest, replaceList: list });
  assert.deepEqual(await u.up.run("all"), { done: [] });
  assert.equal(c2.st.sent.length, 0);
  assert.equal(read(s2).removed[0].current, true);
  for (const x of [s, s2]) rmSync(x.dir, { recursive: true, force: true });
});

test("M2: the run's last check: a function missing from the diamond, or served from an address the save doesn't record, stops it", async () => {
  // FacetB's function is not on the diamond at all
  let c = chain({ aCode: code("60bb60bb", 4), aAbi: ABI_NEW_A });
  let s = save();
  c.st.sel.delete(sels(["function bb()"])[0]);
  let u = upgrader(c, s, { replaceList: { replaces: [] } });
  await assert.rejects(u.up.run("all"), /the diamond does not serve exactly what lib\/world\.json describes for this world \(1 missing: 0x[0-9a-f]{8} FacetB\.bb\(\)\)/);
  // FacetB's function is served by another address than the save's
  c = chain({ aCode: code("60bb60bb", 4), aAbi: ABI_NEW_A });
  s = save();
  c.st.sel.set(sels(["function bb()"])[0], getAddress("0x00000000000000000000000000000000000000c0"));
  u = upgrader(c, s, { replaceList: { replaces: [] } });
  await assert.rejects(u.up.run("all"), /1 at another address: 0x[0-9a-f]{8} FacetB\.bb\(\) \(served by 0x0{38}C0, the save records 0x0{38}b0\)/i);
  rmSync(s.dir, { recursive: true, force: true });
});

test("L9: an edited initialiser of a module the world already has stops the run and says what to do; acknowledged in lib/replace.json's \"inits\", the record becomes the build's and nothing is sent", async () => {
  const INIT_CREATION = "0x0a";
  runtimeOf[INIT_CREATION] = code("60e1", 8);
  const worldOf = (arg) => ({ ...world, modules: world.modules.map((m) => (m.id === "modC" ? { ...m, facets: ["FacetC", "FacetCAdmin"], init: { contract: "InitC", function: "initC", args: [arg] } } : m)) });
  const contractsI = { ...contracts, FacetCAdmin: { abi: ["function ccSet(uint256)"], bytecode: "0x0b" }, InitC: { abi: ["function initC(uint256)"], bytecode: INIT_CREATION } };
  runtimeOf["0x0b"] = code("60d0", 2);
  const mk = (c, s, { arg = 1, initCode = code("60e1"), replaceList = { replaces: [] } } = {}) =>
    upgrader(c, s, {
      world: worldOf(arg),
      contracts: contractsI,
      artifact: async (name) => ({ deployedBytecode: name === "InitC" ? initCode : name === "FacetCAdmin" ? code("60d0") : built[name], sourceName: `contracts/${name}.sol` }),
      replaceList,
    });
  // a world without modC takes it with its init: the cut records the init it ran
  const c = chain({ aCode: code("60bb60bb", 4), aAbi: ABI_NEW_A, withC: false });
  const s = save({ modules: { modA: 2, modB: 1 } });
  const first = mk(c, s);
  assert.deepEqual((await first.up.run("all")).done, ["modC"]);
  assert.match(first.logs.join("\n"), /upgrade modC: deployed FacetC at 0x[0-9a-fA-F]{40}; its cut adds 0x[0-9a-f]{8} cc\(\)/, "a module's cut logs every selector it adds");
  const sent = c.st.sent.length;
  const ran = read(s).cuts.modC;
  assert.match(ran.initCode, /^0x[0-9a-f]{64}$/);
  // the same build again: nothing
  assert.deepEqual(await mk(c, s).up.run("all"), { done: [] });
  // a build whose InitC has other code: the plan says so, the run stops, nothing is sent
  const edited = mk(c, s, { initCode: code("60e2") });
  const plan = await edited.up.run("plan");
  assert.equal(plan.stale?.length, 1, JSON.stringify(plan));
  assert.equal(plan.stale[0].facet, "InitC");
  assert.match(
    plan.stale[0].why,
    /^its module modC is in this world, and the initialiser its cut ran \(0x[0-9a-fA-F]{40}: code 0x[0-9a-f]{64}\) is not what this build would run \(InitC: code 0x[0-9a-f]{64}, its call the same\): an initialiser runs only with its module's cut, which is never made again, so what this build's init sets would never reach this world: set what this build's InitC\.initC would set through the module's own admin functions \(FacetCAdmin\), as the owner, on every live world, or ship the change as a new module with its own init; then acknowledge it in lib\/replace\.json: "inits": \[\{ "module": "modC", "initCode": "0x[0-9a-f]{64}", "initData": "0x[0-9a-f]{64}", "reason": /,
  );
  assert.match(edited.logs.join("\n"), /an upgrade run would stop here/);
  await assert.rejects(edited.up.run("all"), /InitC: its module modC is in this world, and the initialiser its cut ran .*Nothing was changed/);
  assert.equal(c.st.sent.length, sent);
  // the same code, another argument in lib/world.json: stopped too
  const args = await mk(c, s, { arg: 2 }).up.run("plan");
  assert.match(args.stale?.[0]?.why ?? "", /is not what this build would run \(InitC: code 0x[0-9a-f]{64}, its call another\)/);
  // acknowledged with the two hashes the message spells out: recorded, nothing sent, and the next run is quiet
  const [, initCode, initData] = /"initCode": "(0x[0-9a-f]{64})", "initData": "(0x[0-9a-f]{64})"/.exec(plan.stale[0].why);
  const acked = { replaces: [], inits: [{ module: "modC", initCode, initData, reason: "the new default was set with ccSet on sendy.gg." }] };
  const ok = mk(c, s, { initCode: code("60e2"), replaceList: acked });
  assert.deepEqual((await ok.up.run("plan")).stale, undefined);
  assert.deepEqual(await ok.up.run("all"), { done: [] });
  assert.equal(c.st.sent.length, sent);
  const now = read(s).cuts.modC;
  assert.deepEqual({ initCode: now.initCode, initData: now.initData, acked: now.acked, init: now.init }, { initCode, initData, acked: "the new default was set with ccSet on sendy.gg.", init: ran.init });
  assert.match(ok.logs.join("\n"), /upgrade modC: its edited initialiser is acknowledged by lib\/replace\.json \("the new default was set with ccSet on sendy\.gg\."\): recorded, nothing sent/);
  assert.deepEqual(await mk(c, s, { initCode: code("60e2"), replaceList: acked }).up.run("plan"), { plan: true, ids: [] });
  // an acknowledgement of other hashes acknowledges nothing
  const wrong = await mk(c, s, { initCode: code("60e3"), replaceList: acked }).up.run("plan");
  assert.equal(wrong.stale?.length, 1);
  rmSync(s.dir, { recursive: true, force: true });
});

test("lib/replace.json's shape: \"remove\", \"removes\" and \"inits\" are checked when the file is read; the repo's own file reads", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "replace-list-"));
  const lib = path.join(dir, "lib");
  const write = (o) => {
    mkdirSync(lib, { recursive: true });
    writeFileSync(path.join(lib, "replace.json"), JSON.stringify(o));
  };
  const base = { id: "t/A", facet: "FacetA", module: "modA", reason: "r.", deployed: [{ commit: COMMIT, code: codeHashOf(OLD_A) }] };
  write({ replaces: [{ ...base, remove: ["gone(uint256)"] }], removes: [{ id: "t/gone", reason: "r.", functions: ["old(uint256[],address)"] }], inits: [{ module: "modC", reason: "r.", initCode: "0x" + "1".repeat(64), initData: "0x" + "2".repeat(64) }] });
  assert.equal(readReplaceList(dir).removes.length, 1);
  write({ replaces: [{ ...base, remove: ["gone(Foo)"] }] });
  assert.throws(() => readReplaceList(dir), /"remove" names the functions the replace retires, each once, by canonical signature/);
  write({ replaces: [{ ...base, remove: ["gone(uint256)", "gone(uint256)"] }] });
  assert.throws(() => readReplaceList(dir), /"remove" names the functions the replace retires, each once/);
  write({ replaces: [base], removes: [{ id: "t/A", reason: "r.", functions: ["old()"] }] });
  assert.throws(() => readReplaceList(dir), /the id t\/A is used twice/);
  write({ replaces: [], removes: [{ id: "t/x", reason: "r.", functions: ["old(uint)"] }] });
  assert.throws(() => readReplaceList(dir), /"functions" names what leaves the diamond, each once, by canonical signature/);
  write({ replaces: [], inits: [{ module: "modC", reason: "r.", initCode: "0x12", initData: "0x" + "2".repeat(64) }] });
  assert.throws(() => readReplaceList(dir), /every "inits" entry needs "module", "reason", "initCode" and "initData"/);
  assert.equal(selectorOf("owner()"), "0x8da5cb5b");
  assert.ok(Array.isArray(readReplaceList(path.resolve(import.meta.dirname, "../../..")).replaces), "the repo's lib/replace.json reads");
  rmSync(dir, { recursive: true, force: true });
});
