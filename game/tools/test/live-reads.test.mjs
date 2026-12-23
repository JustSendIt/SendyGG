// game/ops/live-reads.mjs (update-live.sh's read check) against a stub server built from the real artifacts: every view
// decodes with the served ABI; a live NftLoanViewFacet that answers in an older NftLoanOffer shape (round 2's #8)
// fails it; what sits on the Sendling collection key is reported.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { AbiCoder, Interface, ZeroAddress } from "ethers";
import { liveReads } from "../../ops/live-reads.mjs";

const ROOT = path.resolve(import.meta.dirname, "..", "..", "..");
function artifact(name) {
  const find = (d) => {
    for (const f of readdirSync(d)) {
      const p = path.join(d, f);
      if (statSync(p).isDirectory()) {
        const r = find(p);
        if (r) return r;
      } else if (f === `${name}.json`) return p;
    }
    return null;
  };
  return JSON.parse(readFileSync(find(path.join(ROOT, "artifacts", "contracts")), "utf8"));
}
const NAMES = ["NftLoanViewFacet", "NftLoanFacet", "NftPoolViewFacet", "LendVaultViewFacet"];
const contracts = Object.fromEntries(NAMES.map((n) => [n, { abi: artifact(n).abi }]));
const KEY = (6n << 248n) | (7_777_777n << 64n);

/** A default value for an ABI type (counts and lists made small and non-empty where the reads loop over them). */
function dflt(t) {
  if (t.baseType === "tuple") return t.components.map(dflt);
  if (t.baseType === "array") return t.arrayLength > 0 ? Array.from({ length: t.arrayLength }, () => dflt(t.arrayChildren)) : [];
  if (t.baseType === "address") return ZeroAddress;
  if (t.baseType === "bool") return false;
  if (t.baseType.startsWith("bytes")) return t.baseType === "bytes" ? "0x" : "0x" + "00".repeat(Number(t.baseType.slice(5)));
  if (t.baseType === "string") return "";
  return 0n;
}

/** A stub game server: /api/world, /api/artifacts and /rpc answering every view from the served ABI. */
function server({ oldOffer = false } = {}) {
  const ifaces = Object.fromEntries(NAMES.map((n) => [n, new Interface(contracts[n].abi)]));
  const answer = (data) => {
    for (const [, i] of Object.entries(ifaces)) {
      const fn = i.fragments.find((f) => f.type === "function" && data.startsWith(f.selector));
      if (!fn) continue;
      if (["nftLoanOfferCount", "nftLoanCount", "nftPoolCount", "lendVaultLoanCount"].includes(fn.name)) return i.encodeFunctionResult(fn, [2n]);
      if (fn.name === "nftPoolCollectionOf") return i.encodeFunctionResult(fn, [KEY]);
      if (fn.name === "nftPoolsOfCollection") return i.encodeFunctionResult(fn, [[3n]]);
      if (fn.name === "lendVaultCollections") return i.encodeFunctionResult(fn, [[KEY]]);
      if ((fn.name === "nftLoanOfferAt" || fn.name === "nftLoanOffer") && oldOffer) {
        // the live facet's NftLoanOffer: the struct as deployed, one word shorter than the served one
        const words = fn.outputs[0].components.length - 1;
        return AbiCoder.defaultAbiCoder().encode(Array(words).fill("uint256"), Array(words).fill(0n));
      }
      const values = fn.outputs.map(dflt);
      if (fn.name === "nftLoanOfferAt") values[0][fn.outputs[0].components.findIndex((c) => c.name === "collection")] = KEY;
      return i.encodeFunctionResult(fn, values);
    }
    return null;
  };
  return async (url, init) => {
    const p = new URL(url).pathname;
    const json = (v) => ({ ok: true, json: async () => v });
    if (p === "/api/world") return json({ diamond: "0x00000000000000000000000000000000000d1a30" });
    if (p === "/api/artifacts") return json({ contracts });
    if (p === "/rpc") {
      const { id, params } = JSON.parse(init.body);
      const out = answer(params[0].data);
      return json(out === null ? { jsonrpc: "2.0", id, error: { message: "Diamond: Function does not exist" } } : { jsonrpc: "2.0", id, result: out });
    }
    return { ok: false, status: 404 };
  };
}

test("everything decodes with the served ABI, and the Sendling key's pools, offers and terms are reported", async () => {
  const logs = [];
  const r = await liveReads("http://stub", { fetchImpl: server(), log: (m) => logs.push(m) });
  assert.deepEqual(r.failures, []);
  assert.equal(r.offers, 2);
  assert.equal(r.key, KEY);
  assert.deepEqual(r.sendlingPools, [3n]);
  assert.deepEqual(r.onKey, ["#1", "#2"]);
  assert.match(logs.join("\n"), /2 NFT loan offer\(s\), 2 loan\(s\), 2 NFT pool\(s\), 2 LendVault loan\(s\) read with the served ABI; 0 failure\(s\)/);
  assert.match(logs.join("\n"), /the Sendling collection key 0x6000000000000000000000000000000000000000076adf10000000000000000: 1 NFT pool\(s\) \(#3: an owner decision\)/);
});

test("a live loan view answering in the deployed (older) NftLoanOffer shape fails the check", async () => {
  const served = new Interface(contracts.NftLoanViewFacet.abi).getFunction("nftLoanOfferAt").outputs[0].components.length;
  const logs = [];
  const r = await liveReads("http://stub", { fetchImpl: server({ oldOffer: true }), log: (m) => logs.push(m) });
  assert.ok(r.failures.length >= 2, `NftLoanOffer has ${served} fields served; a ${served - 1}-word answer must not decode`);
  assert.match(r.failures.join("\n"), /NftLoanViewFacet\.nftLoanOfferAt\(0\) doesn't decode with the served ABI/);
  assert.match(logs.join("\n"), /live-reads: FAILED NftLoanViewFacet\.nftLoanOffer/);
});
