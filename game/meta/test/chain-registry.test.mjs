// What the build's contracts can do (public/js/chain.js boot, register): each is read as somebody asks for it, never all 290
// before the page's first picture; what finds one by its selector says what reading them all at once said; and their code
// comes only when one is deployed.
import test from "node:test";
import assert from "node:assert/strict";
import { Interface } from "ethers";
import { realUrl, stub } from "./client-harness.mjs";

stub("net.js", { NET: { testnet: false, rpcPath: "/rpc", q: "", build: "abc1234" }, Wallet: {} });
const { C, boot, bytecodeOf, decodeRevert, iface, selectorsOf } = await import(realUrl("chain.js"));

const ABI = {
  Alpha: ["function one(uint256 a) returns (uint256)", "function shared(address a)", "error Broke(uint256 n)", "event Moved(address indexed a, uint256 n)"],
  Beta: ["function two()", "function shared(address a)", "error Broke(uint256 n)", "error Other()", "event Moved(address indexed a, uint256 n)"],
  Gamma: ["function three(string s)", "event Alone(uint8 x)"],
};
const json = (name) => JSON.parse(new Interface(ABI[name]).formatJson());
/** A page's start over a stand-in server: → { asked: every address, read(): whose ABI has been read so far }. */
async function start({ ready = true, fail = [] } = {}) {
  const asked = [], read = [], open = [];
  const contracts = {};
  for (const name of Object.keys(ABI)) Object.defineProperty(contracts, name, { enumerable: true, value: { get abi() { return read.push(name), json(name); } } });
  const answers = {
    "/api/state": { ready, accounts: ["0x" + "1".repeat(40)], chainId: 31337 }, "/api/world": { diamond: "0xd" },
    "/api/abis?b=abc1234": { world: { core: {} }, contracts }, "/api/artifacts?b=abc1234": { contracts: { Alpha: { abi: json("Alpha"), bytecode: "0x60" } } },
  };
  globalThis.fetch = async (url) => {
    asked.push(url), open.push(url);
    await new Promise((ok) => setImmediate(ok));
    if (fail.includes(url)) return fail.splice(fail.indexOf(url), 1), { ok: false, status: 503, json: async () => ({ error: "busy" }) };
    return { ok: true, status: 200, json: async () => answers[url] };
  };
  const going = boot(), together = [...asked];
  await going;
  return { asked, together, read: () => [...new Set(read)] };
}

test("everything a page needs is asked for at once, without the contracts' code, and none of it is read yet", async () => {
  const s = await start();
  assert.deepEqual([...s.together].sort(), ["/api/abis?b=abc1234", "/api/state", "/api/world"], "none waits for another");
  assert.equal(s.asked.length, 3);
  assert.deepEqual(C.manifest, { diamond: "0xd" });
  assert.equal(C.chainId, 31337);
  assert.deepEqual(s.read(), []);
  // one asked for is one read
  assert.equal(iface("Gamma").getFunction("three").selector, new Interface(ABI.Gamma).getFunction("three").selector);
  assert.equal(iface("Gamma"), C.ifaces.Gamma, "and kept");
  assert.deepEqual(s.read(), ["Gamma"]);
  assert.deepEqual(selectorsOf("Alpha"), new Interface(ABI.Alpha).fragments.filter((f) => f.type === "function").map((f) => f.selector));
  assert.deepEqual(s.read(), ["Gamma", "Alpha"]);
  assert.throws(() => iface("Nobody"), /no compiled contract named Nobody/);
  assert.equal(C.ifaces.Nobody, undefined);
  assert.deepEqual(Object.keys(C.ifaces), Object.keys(ABI));
});

test("a function, an error or an event is found by its selector as if all had been read at the start", async () => {
  await start();
  const all = { selectors: new Map(), errors: new Map(), events: new Map() };
  for (const name of Object.keys(ABI)) {
    const i = new Interface(ABI[name]);
    i.forEachFunction((f) => all.selectors.has(f.selector) || all.selectors.set(f.selector, `${name} ${f.format("sighash")}`));
    i.forEachError((e) => all.errors.has(e.selector) || all.errors.set(e.selector, `${name} ${e.name}`));
    i.forEachEvent((e) => all.events.has(e.topicHash) || all.events.set(e.topicHash, `${name} ${e.name}`));
  }
  assert.deepEqual([...C.selectors].map(([k, v]) => [k, `${v.contract} ${v.signature}`]), [...all.selectors]);
  assert.deepEqual([...C.errors].map(([k, v]) => [k, `${v.contract} ${v.fragment.name}`]), [...all.errors]);
  assert.deepEqual([...C.events].map(([k, v]) => [k, `${v.contract} ${v.fragment.name}`]), [...all.events]);
  const i = new Interface(ABI.Beta);
  assert.equal(decodeRevert(i.encodeErrorResult("Other", [])).name, "Other");
  assert.equal(decodeRevert(i.encodeErrorResult("Broke", [7n])).args[0], 7n);
});

test("a contract's code comes when it's to be deployed, once; a server that was busy is asked again", async () => {
  const s = await start({ fail: ["/api/artifacts?b=abc1234"] });
  await assert.rejects(bytecodeOf("Alpha"), /busy/);
  assert.deepEqual(await Promise.all([bytecodeOf("Alpha"), bytecodeOf("Alpha")]), ["0x60", "0x60"]);
  await assert.rejects(bytecodeOf("Nobody"), /no compiled contract named Nobody/);
  assert.equal(s.asked.filter((u) => u.startsWith("/api/artifacts")).length, 2);
});

test("a server whose world isn't up yet: the page starts without it", async () => {
  C.manifest = "old";
  await start({ ready: false });
  assert.equal(C.manifest, null);
});
