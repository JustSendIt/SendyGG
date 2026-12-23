// A world's own diamond (public/js/kit/diamond.js, templates.js, solc-worker.js): every template compiles with the
// vendored solc 0.8.34 (the official build, its sha256 the one binaries.soliditylang.org publishes), keeps its data at
// its own ERC-7201 slot and starts every function with its own word; the document keeps only plain ABIs and real
// addresses; the compiler's worker runs under a policy that lets it reach nothing; the testnet path is 46630's only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { copyFileSync, readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { normalise } from "../../public/js/kit/format.js";
import { tmpDir } from "./helpers.mjs";

registerHooks({ resolve: (spec, ctx, next) => (spec === "/vendor/ethers.min.js" ? next("ethers", ctx) : next(spec, ctx)) });
const { TEMPLATES, TEMPLATE_SIGS, erc7201, starterSource } = await import("../../public/js/kit/templates.js");
const { Interface } = await import("ethers");
const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const SOLJSON = path.join(GAME, "public", "vendor", "solc", "soljson-v0.8.34+commit.80d5c536.js");
const src = (f) => readFileSync(path.join(GAME, f), "utf8");

function solc() {
  const file = path.join(tmpDir("kit-solc-"), "soljson.cjs"); // (the package is an ES module: the compiler is CommonJS)
  copyFileSync(SOLJSON, file);
  const S = createRequire(import.meta.url)(file);
  const compile = S.cwrap("solidity_compile", "string", ["string", "number", "number"]);
  return (name, content) => {
    const out = JSON.parse(compile(JSON.stringify({ language: "Solidity", sources: { [`${name}.sol`]: { content } }, settings: { evmVersion: "cancun", optimizer: { enabled: true, runs: 200 }, outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } } } }), 0, 0));
    const errors = (out.errors ?? []).filter((e) => e.severity === "error");
    assert.deepEqual(errors.map((e) => e.formattedMessage), [], name);
    return out.contracts[`${name}.sol`][name];
  };
}

test("kit diamond: the vendored compiler is the official solc 0.8.34 build", () => {
  const sha = createHash("sha256").update(readFileSync(SOLJSON)).digest("hex");
  assert.equal(sha, "c8649f8d57f81b3244c7d2dd662efc0620d1ae296f623b347a2c616a6cfd11d8"); // binaries.soliditylang.org/wasm/list.json
  assert.match(src("public/js/kit/solc-worker.js"), /soljson-v0\.8\.34\+commit\.80d5c536\.js/);
});

test("kit diamond: every template and the starter compile; each keeps its own ERC-7201 slot and its own word on every function", () => {
  assert.equal(erc7201("example.main"), "0x183a6125c38840424c4a85fa12bab2ab606c4b6d0e7cc73c0c06ba5300eab500", "EIP-7201's own example");
  const compile = solc();
  const words = { counter: "counter", guestbook: "guestbook", points: "points", stamps: "stamps" };
  const slots = new Set();
  const all = [...TEMPLATES.map((t) => [t.id, t.source("pixelpark", Object.fromEntries(t.fields.map((f) => [f.key, f.def])))]), ["my", starterSource("pixelpark")]];
  for (const [id, code] of all) {
    const name = /\bcontract (\w+)/.exec(code)[1];
    const c = compile(name, code);
    const fns = c.abi.filter((x) => x.type === "function").map((x) => x.name);
    assert.ok(fns.length && fns.every((f) => f.startsWith(words[id] ?? "my")), `${id}: ${fns}`);
    const slot = /bytes32 private constant SLOT = (0x[0-9a-f]{64});/.exec(code)[1];
    assert.equal(slot, erc7201(/erc7201:([\w.]+)/.exec(code)[1]));
    slots.add(slot);
    assert.ok(c.evm.bytecode.object.length / 2 < 24_576);
    // the Diamond Hall offers visitors exactly these functions, never ABI text a world brings
    if (TEMPLATE_SIGS[id]) assert.deepEqual(new Interface(TEMPLATE_SIGS[id]).fragments.map((f) => f.format()).sort(), new Interface(c.abi.filter((x) => x.type === "function")).fragments.map((f) => f.format()).sort(), id);
  }
  assert.equal(slots.size, all.length, "no two share a slot");
  // a word a player types can't break out of its string
  const pts = TEMPLATES.find((t) => t.id === "points").source("pixelpark", { label: 'Gems"); selfdestruct(x); //\n function x() {' });
  assert.match(pts, /return "[A-Za-z0-9 .,!?'-]*";/, "the label stays inside its string");
  assert.equal((pts.match(/\n/g) ?? []).length, (TEMPLATES.find((t) => t.id === "points").source("pixelpark", { label: "Gems" }).match(/\n/g) ?? []).length, "and on its lines");
  const c = compile(/\bcontract (\w+)/.exec(pts)[1], pts);
  assert.deepEqual(c.abi.filter((x) => x.type === "function").map((x) => x.name).sort(), ["pointsAward", "pointsName", "pointsOf", "pointsTotal"]);
});

test("kit diamond: the document keeps real addresses, test hashes and plain ABIs only", () => {
  const A = "0x" + "ab".repeat(20);
  const { doc } = normalise({
    diamond: {
      local: A,
      testnet: "0xnot",
      tested: ["0x" + "1".repeat(64), "nope"],
      facets: [
        { id: "c1", name: "Counter", kind: "template", template: "counter", values: { step: 2, "<x>": 1 }, local: A, abi: [{ type: "function", name: "counterValue", stateMutability: "view", inputs: [], outputs: [{ name: "", type: "uint256" }] }, { type: "function", name: "evil()", inputs: [], outputs: [] }, { type: "function", name: "t", inputs: [{ name: "x", type: "tuple" }], outputs: [] }, { type: "event", name: "E" }] },
        { id: "c1", name: "dup", kind: "own" },
        { id: "z", name: "x", kind: "rootkit" },
      ],
    },
  });
  assert.deepEqual(doc.diamond.local, A);
  assert.equal(doc.diamond.testnet, undefined);
  assert.deepEqual(doc.diamond.tested, ["0x" + "1".repeat(64)]);
  assert.equal(doc.diamond.facets.length, 1);
  assert.deepEqual(doc.diamond.facets[0].values, { step: 2 });
  assert.deepEqual(doc.diamond.facets[0].abi.map((f) => f.name), ["counterValue"]);
});

test("kit diamond: the compiler's worker reaches nothing; the testnet path is chain 46630's and refuses mainnet", () => {
  assert.match(src("server.mjs"), /solc-worker\.js`\)\) head\["content-security-policy"\] = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'"/);
  const d = src("public/js/kit/diamond.js");
  assert.match(d, /id: 46630, hex: "0xb626"/);
  assert.match(d, /const MAINNET = 4663n;/);
  assert.match(d, /if \(now === MAINNET\) throw/);
  assert.match(d, /kicker: "Robinhood Chain TESTNET \(46630\)"/, "every testnet transaction says so before the wallet asks");
  assert.match(d, /if \(BigInt\(await wal\.provider\.request\(\{ method: "eth_chainId" \}\)\) !== BigInt\(TESTNET\.id\)\) throw/, "checked again before each one");
  assert.match(d, /includes\(f\.hash\)/, "only code that passed on practice goes to the testnet");
  assert.doesNotMatch(d, /PRIVATE_KEY|keystore|deployer/i, "never the owner's keys");
});
