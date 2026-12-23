#!/usr/bin/env node
/**
 * Reads a running game server's practice world the way its page does: with the ABI the server serves
 * (/api/artifacts) and the diamond of /api/world, through /rpc. Every NFT loan offer and loan, every NFT pool, the
 * LendVault's collections, terms and loans, and their configs must decode: a live facet whose code is older than the
 * served ABI (round 2's #8: NftLoanOffer gained a field the live NftLoanViewFacet never returns) fails here. It also
 * reports anything on the Sendling collection key (pools, a loan whitelist, loan offers, vault terms), which an owner
 * must look at once Sendlings exist on that world.
 *
 *   node game/ops/live-reads.mjs http://127.0.0.1:<port>
 *
 * Exit 0 when everything decoded (the Sendling-key lines are a report), 1 otherwise. game/ops/update-live.sh runs it
 * against the rehearsal's upgraded copy of the live save.
 */
import path from "node:path";
import { pathToFileURL } from "node:url";
import { Interface } from "ethers";

const KIND_DROP = 6n; // LibLedger.KIND_DROP
const SENDLING_COLLECTION = 7_777_777n; // LibSendlingIds.SENDLING_COLLECTION
const sendlingId = (serial) => (KIND_DROP << 248n) | (SENDLING_COLLECTION << 64n) | BigInt(serial); // LibSendlingIds.sendlingId

export async function liveReads(base, { log = console.log, fetchImpl = fetch } = {}) {
  const get = async (p) => {
    const r = await fetchImpl(`${base}${p}`);
    if (!r.ok) throw new Error(`GET ${p}: ${r.status}`);
    return r.json();
  };
  const world = await get("/api/world");
  const { contracts } = await get("/api/artifacts");
  const diamond = world.diamond;
  const failures = [];
  const ifaces = {};
  const iface = (c) => (ifaces[c] ??= new Interface(contracts[c].abi));
  let id = 0;
  /** One view through /rpc, decoded with the served ABI; a failure is counted and null returned. */
  async function view(c, fn, args = []) {
    if (!contracts[c]) {
      failures.push(`${c} isn't in the served ABI`);
      return null;
    }
    let data;
    try {
      data = iface(c).encodeFunctionData(fn, args);
    } catch (e) {
      failures.push(`${c}.${fn}: ${e.shortMessage ?? e.message}`);
      return null;
    }
    const r = await fetchImpl(`${base}/rpc`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method: "eth_call", params: [{ to: diamond, data }, "latest"] }) });
    const body = await r.json();
    if (body.error) {
      failures.push(`${c}.${fn}(${args.join(",")}): ${body.error.message}`);
      return null;
    }
    try {
      const out = iface(c).decodeFunctionResult(fn, body.result);
      return out.length === 1 ? out[0] : out;
    } catch (e) {
      failures.push(`${c}.${fn}(${args.join(",")}) doesn't decode with the served ABI: ${e.shortMessage ?? e.message}`);
      return null;
    }
  }
  const has = (c, fn) => !!contracts[c] && !!iface(c).getFunction(fn);
  const key = await view("NftPoolViewFacet", "nftPoolCollectionOf", [sendlingId(1)]);
  const hex = (v) => (v === null ? "?" : "0x" + BigInt(v).toString(16));

  // NFT loans: the config, every offer (by index and by id), its pin where the facet has one, every loan
  await view("NftLoanViewFacet", "nftLoanConfig");
  const offers = Number((await view("NftLoanViewFacet", "nftLoanOfferCount")) ?? 0);
  const onKey = [];
  for (let i = 0; i < offers; i++) {
    const o = await view("NftLoanViewFacet", "nftLoanOfferAt", [i]);
    await view("NftLoanViewFacet", "nftLoanOffer", [i + 1]);
    if (has("NftLoanFacet", "nftLoanOfferPin")) await view("NftLoanFacet", "nftLoanOfferPin", [i + 1]);
    if (o && key !== null && BigInt(o.collection) === BigInt(key)) onKey.push(`#${i + 1}${o.active ? " (open)" : ""}`);
  }
  const loans = Number((await view("NftLoanViewFacet", "nftLoanCount")) ?? 0);
  for (let i = 0; i < loans; i++) await view("NftLoanViewFacet", "nftLoanAt", [i]);
  await view("NftLoanViewFacet", "nftLoanCollections");
  const whitelisted = key === null ? null : await view("NftLoanViewFacet", "nftLoanIsWhitelisted", [key]);

  // NFT pools: the config, every pool, and those on the Sendling key
  await view("NftPoolViewFacet", "nftPoolConfig");
  const pools = Number((await view("NftPoolViewFacet", "nftPoolCount")) ?? 0);
  for (let i = 0; i < pools; i++) await view("NftPoolViewFacet", "nftPoolAt", [i]);
  const listed = key === null ? null : await view("NftPoolViewFacet", "nftPoolsOfCollection", [key]);
  const sendlingPools = listed === null ? null : [...listed];

  // LendVault: its summary and limits, every collection's terms, every loan, the Sendling key's terms
  await view("LendVaultViewFacet", "lendVaultSummary");
  await view("LendVaultViewFacet", "lendVaultLimits");
  for (const c of (await view("LendVaultViewFacet", "lendVaultCollections")) ?? []) await view("LendVaultViewFacet", "lendVaultTerms", [c]);
  const vaultLoans = Number((await view("LendVaultViewFacet", "lendVaultLoanCount")) ?? 0);
  for (let i = 1; i <= vaultLoans; i++) await view("LendVaultViewFacet", "lendVaultLoan", [i]);
  const terms = key === null ? null : await view("LendVaultViewFacet", "lendVaultTerms", [key]);

  log(`live-reads: ${offers} NFT loan offer(s), ${loans} loan(s), ${pools} NFT pool(s), ${vaultLoans} LendVault loan(s) read with the served ABI; ${failures.length} failure(s)`);
  log(
    `live-reads: the Sendling collection key ${hex(key)}: ${sendlingPools?.length ?? "?"} NFT pool(s)${sendlingPools?.length ? ` (${sendlingPools.map((p) => `#${p}`).join(", ")}: an owner decision)` : ""}, ` +
      `loan whitelist ${whitelisted ?? "?"}, ${onKey.length} loan offer(s)${onKey.length ? ` (${onKey.join(", ")})` : ""}, ` +
      `LendVault terms ${terms ? (terms.enabled || terms.ltvBps > 0n ? `SET (enabled ${terms.enabled}, ltv ${terms.ltvBps} bps)` : "none") : "?"}`,
  );
  for (const f of failures) log(`live-reads: FAILED ${f}`);
  return { failures, offers, loans, pools, vaultLoans, key, sendlingPools, whitelisted, onKey, terms };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const base = (process.argv[2] ?? "").replace(/\/$/, "");
  if (!/^https?:\/\//.test(base)) {
    console.error("usage: node game/ops/live-reads.mjs http://127.0.0.1:<port>");
    process.exit(2);
  }
  liveReads(base).then(
    (r) => process.exit(r.failures.length ? 1 : 0),
    (e) => {
      console.error(`live-reads: ${e.message}`);
      process.exit(1);
    },
  );
}
