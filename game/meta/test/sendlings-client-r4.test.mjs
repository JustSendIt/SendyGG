// Round 4 of the a00ccec check (the client's half): T17 and T18. The two pages that pin what they show, the Valley
// Bank's vault ("See what travels with it", then "Post an offer") and Bazaar Offers' Make an offer ("What goes with it",
// then "Bid on the item"), run as written over the real chain.js and game.js reads, through the public gate
// (gate/index.mjs: its testnet route shares answers for RPC_CACHE_MS) and testnet.mjs's real reads (which share
// "latest" answers for 1.2 s), or the gate's practice route, to a chain stand-in that keeps every block's state. The
// holder's move lands in the middle of the look, and each test checks that what the page showed and what it pinned are
// one state of the chain: the look is refused as changed, or its pin is the hash of exactly what it showed.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AbiCoder, Interface, formatUnits, keccak256, parseUnits } from "ethers";
import { H, clear, clientUrl, find, h, live, real, realUrl, refuse, station, stationNamed, stub, textOf, verb, verbsIn } from "./client-harness.mjs";
import { blockChain, gateOver, testnetEnv } from "../../gate/test/block-chain.mjs";

process.env.PUBLIC_ORIGIN = "http://play.example.test";
delete process.env.TRUST_PROXY;
// a pending timer in a page never holds the test process open
const setT = globalThis.setTimeout;
globalThis.setTimeout = (...a) => {
  const t = setT(...a);
  t?.unref?.();
  return t;
};

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const abi = AbiCoder.defaultAbiCoder();
const ZERO32 = "0x" + "0".repeat(64);
const ALICE = "0x00000000000000000000000000000000000000a1";
const DIAMOND = "0x00000000000000000000000000000000000d1a30";
const TOKEN_A = "0x1234567890abcdef1234567890abcdef12345678";
const SL = (serial) => (6n << 248n) | (7_777_777n << 64n) | BigInt(serial); // meta/sendlings/data.js sendlingIdOf
const SL_KEY = SL(0);
const CROWN = (4n << 248n) | (1n << 200n) | 301n;
const HAT = (4n << 248n) | (1n << 200n) | 302n;
const SHINE = new Map([
  [CROWN, 430n],
  [HAT, 20n],
]);
const kept = (...pieces) => Array.from({ length: 16 }, (_, i) => BigInt(pieces[i] ?? 0));

// --- the views the two pages read, as the facets declare them (checked against the Solidity below) ---------------------
const ABI = {
  SendlingViewFacet: [
    "function sendlingTravelHashOf(uint256 id) view returns (bool readable, bytes32 hash, uint256 fuel)",
    "function sendlingStageOf(uint256 id) view returns (uint8 stage)",
    "function sendlingFuelOf(uint256 id) view returns (uint256)",
    "function sendlingKeptShineOf(uint256 id) view returns (uint256 shine)",
  ],
  WardrobeViewFacet: [
    "function wardrobeWornOf(uint256 sendlingId) view returns (uint256[16] ids)",
    "function wardrobeKeptOf(uint256 sendlingId) view returns (uint256[16] ids)",
    "function wardrobeStateOf(uint256 sendlingId) view returns (uint64 changedAt, uint256 borrowedSlots)",
  ],
  SendlingPocketFacet: ["function sendlingPocketOf(uint256 id) view returns ((address token, uint256 amount)[] list)"],
  OffersViewFacet: [
    "function offersOutfitHash(uint256 sendlingId) view returns (bool readable, bytes32 hash)",
    "function offersPocketHash(uint256 sendlingId) view returns (bool readable, bytes32 hash)",
    "function offersGearHash(uint256 heroId) view returns (bytes32)",
  ],
  NftLoanFacet: ["function nftLoanCreateOfferPinned(uint256 collection, uint256 tokenId, uint256 principal, uint256 aprBps, uint256 duration, uint64 expiry, bytes32 pin, uint256 minFuel) payable returns (uint256 offerId)"],
  NftLoanViewFacet: [
    "function nftLoanCollections() view returns (uint256[] collectionKeys, bool[] whitelisted)",
    "function nftLoanInterest(uint256 principal, uint256 aprBps, uint256 elapsed) pure returns (uint256)",
    "function nftLoanOffersOf(address lender) view returns (uint256[])",
  ],
  DiamondLoupeFacet: ["function facetAddress(bytes4 _functionSelector) view returns (address facetAddress_)"],
};
const SOURCES = {
  SendlingViewFacet: "contracts/sendlings/SendlingViewFacet.sol",
  WardrobeViewFacet: "contracts/sendlings/WardrobeViewFacet.sol",
  SendlingPocketFacet: "contracts/sendlings/SendlingPocketFacet.sol",
  OffersViewFacet: "contracts/frontier/OffersViewFacet.sol",
  NftLoanFacet: "contracts/farms/NftLoanFacet.sol",
  NftLoanViewFacet: "contracts/farms/NftLoanViewFacet.sol",
  DiamondLoupeFacet: "contracts/facets/DiamondLoupeFacet.sol",
};
const IF = Object.fromEntries(Object.entries(ABI).map(([n, a]) => [n, new Interface(a)]));

// --- the chain: one Sendling per test (all there from the first block), each block's state kept -----------------------
const travelHash = (s) => keccak256(abi.encode(["uint8", "uint256[16]", "tuple(address,uint256)[]"], [s.stage, s.kept, s.pocket.map((p) => [p.token, p.amount])]));
const outfitHash = (s) => keccak256(abi.encode(["uint256[16]"], [s.kept]));
const pocketHash = (s) => keccak256(abi.encode(["tuple(address,uint256)[]"], [s.pocket.map((p) => [p.token, p.amount])]));
const shineOf = (s) => 100n + s.kept.reduce((n, x) => n + (SHINE.get(x) ?? 0n), 0n);
const sl = (st, id) => st.sendlings[String(BigInt(id))];
const VIEWS = {
  "SendlingViewFacet.sendlingTravelHashOf": ([id], st) => (sl(st, id) ? [true, travelHash(sl(st, id)), sl(st, id).fuel] : [false, ZERO32, 0n]),
  "SendlingViewFacet.sendlingStageOf": ([id], st) => [sl(st, id)?.stage ?? 0],
  "SendlingViewFacet.sendlingFuelOf": ([id], st) => [sl(st, id).fuel],
  "SendlingViewFacet.sendlingKeptShineOf": ([id], st) => [shineOf(sl(st, id))],
  "WardrobeViewFacet.wardrobeWornOf": ([id], st) => [sl(st, id).kept],
  "WardrobeViewFacet.wardrobeKeptOf": ([id], st) => [sl(st, id).kept],
  "WardrobeViewFacet.wardrobeStateOf": () => [0n, 0n],
  "SendlingPocketFacet.sendlingPocketOf": ([id], st) => [sl(st, id).pocket.map((p) => [p.token, p.amount])],
  "OffersViewFacet.offersOutfitHash": ([id], st) => [true, outfitHash(sl(st, id))],
  "OffersViewFacet.offersPocketHash": ([id], st) => [true, pocketHash(sl(st, id))],
  "OffersViewFacet.offersGearHash": () => [ZERO32],
  "DiamondLoupeFacet.facetAddress": () => ["0x00000000000000000000000000000000000000f1"],
  "NftLoanViewFacet.nftLoanCollections": () => [[SL_KEY], [true]],
  "NftLoanViewFacet.nftLoanInterest": () => [0n],
  "NftLoanViewFacet.nftLoanOffersOf": () => [[]],
};
/** Which view a call's data asks, and its arguments. */
function viewOf(data) {
  for (const [facet, i] of Object.entries(IF)) {
    const f = i.getFunction(data.slice(0, 10));
    if (f) return { key: `${facet}.${f.name}`, i, f, args: i.decodeFunctionData(f, data) };
  }
  return null;
}
function answer(tx, st) {
  const v = viewOf(tx.data);
  const make = v && VIEWS[v.key];
  if (!make) throw Object.assign(new Error("execution reverted"), { code: 3 });
  return v.i.encodeFunctionResult(v.f, make([...v.args], st));
}
const bare = (fuel = parseUnits("100", 18)) => ({ stage: 4, fuel, kept: kept(), pocket: [{ token: TOKEN_A, amount: 500n }] });
const crowned = () => ({ ...bare(), kept: kept(CROWN) });
const hatted = () => ({ ...bare(), kept: kept(HAT) });
const sealed = () => ({ ...bare(), stage: 1 }); // a sealed Toy Box
const genesis = () => ({
  sendlings: {
    [String(SL(12))]: bare(), // T17 testnet: bare, then crowned mid-look
    [String(SL(13))]: bare(), // T17 practice: crowned and bare again mid-look
    [String(SL(14))]: bare(), // T17 practice: crowned mid-look, and it stays
    [String(SL(9))]: crowned(), // T18 testnet: crown, then a hat in its slot mid-look
    [String(SL(10))]: crowned(), // T18 practice
    [String(SL(11))]: crowned(), // T18 practice: the bid's own re-check
    [String(SL(15))]: sealed(), // U22 practice: opened and settled between the look and the bid
    [String(SL(16))]: sealed(), // U22 practice: opened, settled and adopted between the look and the bid
    [String(SL(18))]: sealed(), // U22 practice: opened in the middle of the look
    [String(SL(19))]: sealed(), // V19 practice: the bid names the stage it was shown
    [String(SL(20))]: sealed(), // V19 practice: opened and settled during the bid's top-up
  },
});
const testnetChain = blockChain(genesis(), answer);
const practiceChain = blockChain(genesis(), answer);
/** The holder's move, landing right after `chain` answers `facet.fn` for Sendling `id` the first time. */
function onceAfter(chain, key, id, change) {
  let done = false;
  chain.after.push((data) => {
    const v = viewOf(data);
    if (done || v?.key !== key || BigInt(v.args[0]) !== BigInt(id)) return;
    done = true;
    chain.move((st) => (change(sl(st, id)), st));
  });
}
const eachTag = (chain, from, id) =>
  chain.served
    .slice(from)
    .filter((s) => {
      const v = viewOf(s.data);
      return v && v.f.inputs[0]?.type === "uint256" && BigInt(v.args[0]) === BigInt(id);
    })
    .map((s) => s.tag);

// --- the server: the public gate over both chains, testnet.mjs's real reads in front of the testnet stand-in ------------
const tmp = mkdtempSync(path.join(os.tmpdir(), "client-r4-"));
const up = await testnetChain.listen();
testnetEnv(tmp, up.url);
const testnet = await import("../../testnet.mjs");
const server = await gateOver({ practice: practiceChain.rpc, testnet, tmp });
after(async () => {
  await server.close();
  await up.close();
});
const realFetch = globalThis.fetch;
// the page's fetch(NET.rpcPath) is a visitor's POST to the gate, through the tunnel
globalThis.fetch = async (url, init) => {
  if (typeof url === "string" && url.startsWith("/rpc")) {
    const json = await server.visitorRpc(url, init.body);
    return { ok: true, status: 200, json: async () => json };
  }
  return realFetch(url, init);
};

// --- the page: chain.js, game.js's view, farms' tryView, travels, the vault and Make an offer as written ----------------
const NET = { testnet: true, rpcPath: "/rpc/testnet", q: "?net=testnet", ethUnit: 10n ** 15n };
const useNet = (net) => Object.assign(NET, net === "testnet" ? { testnet: true, rpcPath: "/rpc/testnet", q: "?net=testnet" } : { testnet: false, rpcPath: "/rpc", q: "" });
const P = { player: 0, world: { modules: { sendling: true, wardrobe: true, sendlingPocket: true, offers: true } } };
const sent = [];
let deposit = null; // what lands on the chain during a bid's SEND top-up (V19)
stub("*", {
  h,
  clear,
  live,
  verb,
  station,
  grid: (...xs) => h("div.grid", ...xs),
  refuse,
  useCss: () => {},
  presets: () => h("div.presets"),
  say: (who, text) => h("p.say", text),
  rewards: () => h("div.rewards"),
  stat: (...a) => h("span.stat", a.map(String).join(" ")),
  tile: (o) => h("button.tile", o?.title ?? ""),
  countdown: () => h("span.countdown"),
  fmtLeft: (s) => `${s}s`,
  fmtSend: (wei) => `${formatUnits(BigInt(wei ?? 0), 18)} SEND`,
  fmtEth: (wei) => `${formatUnits(BigInt(wei ?? 0), 18)} ETH`,
  pct: (bps) => `${Number(bps) / 100}%`,
  isOwner: () => false,
  eventOf: () => null,
  span: (...a) => h("span", ...a),
  P,
});
stub("net.js", { NET, Wallet: {}, isRejection: () => false, isWalletAddr: () => false });
stub("state.js", { P, master: () => {} });
real("chain.js", "meta/sendlings/data.js", "game/play/travels.js", "game/play/nftLoan.js", "game/play/offers.js");
const chain = await import(clientUrl("chain.js"));
chain.C.accounts = [ALICE];
for (const [name, a] of Object.entries(ABI)) chain.C.ifaces[name] = new Interface(a);
const game = await import(realUrl("game.js")); // view() as written
game.G.diamond = DIAMOND;
stub("game.js", { view: game.view, G: game.G, me: game.me, CAST: game.CAST, sendAs: async (facet, fn, args, o = {}) => (sent.push({ facet, fn, args, o }), { status: 1, logs: [] }), refreshAll: () => {} });
const farms = await import(realUrl("screens/farms/common.js")); // tryView() as written
stub("screens/farms/common.js", {
  tryView: farms.tryView,
  now: async () => 1_800_000_000,
  collectionName: async (k) => (BigInt(k) === SL_KEY ? "🧸 Sendlings" : "⚔️ Heroes"),
  ethShortfall: async () => 0n,
  ethPresets: () => [],
  ethText: () => "0.001",
  ensureSend: async () => deposit?.(), // the SEND top-up's approve and deposit (V19: a holder's move may land meanwhile)
  nftsOf: async () => [],
  who: (a) => String(a),
});
const bank = (await import(clientUrl("game/play/nftLoan.js"))).default;
const offersPage = (await import(clientUrl("game/play/offers.js"))).default;

const press = (v) => v.run();
const inputNamed = (root, label) => find(root, (e) => e.tagName === "INPUT" && e.attrs["aria-label"] === label)[0];
async function type(input, value) {
  input.value = String(value);
  await input.fire("input");
}
const shownShine = (root) => BigInt(/Shine (\d+) with what goes with it/.exec(textOf(root))?.[1] ?? -1);
const shownPieces = (root) => Number(/(\d+) pieces? go(?:es)? with it/.exec(textOf(root))?.[1] ?? -1);

let vaultSt = null;
async function vault() {
  if (!vaultSt) {
    bank.play(h("main"));
    vaultSt = stationNamed("The vault");
  }
  await vaultSt.opts.children.find((c) => c.draw).redraw(); // picks the (only) whitelisted collection: the Sendlings
  return vaultSt;
}
const vaultVerb = (label) => verbsIn(vaultSt, label)[0];
const posted = () => sent.filter((s) => s.fn === "nftLoanCreateOfferPinned");

/**
 * Presses "See what travels with it" on Sendling #serial, then "Post an offer". Returns what the look showed and what the
 * offer pinned, or the look's refusal.
 */
async function lend(serial) {
  const v = await vault();
  await type(inputNamed(v, "Sendling number"), serial);
  const before = posted().length;
  try {
    await press(vaultVerb("See what travels with it"));
  } catch (e) {
    await assert.rejects(press(vaultVerb("Post an offer")), /See what travels with it/, "a refused look pins nothing");
    assert.equal(posted().length, before);
    return { refused: e.message };
  }
  const shown = { shine: shownShine(v), pieces: shownPieces(v), text: textOf(v) };
  await press(vaultVerb("Post an offer"));
  assert.equal(posted().length, before + 1);
  return { shown, pin: posted().at(-1).args[6] };
}
/** What a look showed is one state of the Sendling, `states[shine]`; its pin is that state's travel hash. */
function pinnedAsShown({ shown, pin }, states) {
  const s = states.find((x) => shineOf(x) === shown.shine);
  assert.ok(s, `the Shine shown (${shown.shine}) is one state the Sendling was in`);
  assert.equal(shown.pieces, s.kept.filter((x) => x !== 0n).length, "the pieces shown are that state's");
  assert.equal(pin, travelHash(s), `the travel hash pinned is the hash of what was shown (Shine ${shown.shine}, ${shown.pieces} piece(s))`);
  assert.ok(shown.text.includes(pin), "and it is the hash on the screen");
}

test("the views the stand-in answers are the facets' own (names, arguments and returns as the Solidity declares them)", () => {
  const norm = (list) =>
    list
      .split(",")
      .map((p) => p.trim().split(/\s+/)[0])
      .filter(Boolean);
  for (const [facet, frags] of Object.entries(ABI)) {
    const src = readFileSync(path.join(ROOT, SOURCES[facet]), "utf8");
    for (const frag of frags) {
      const f = new Interface([frag]).fragments[0];
      const m = new RegExp(`function ${f.name}\\(([^)]*)\\)[^;{]*?returns\\s*\\(([^)]*)\\)`).exec(src);
      assert.ok(m, `${facet}.${f.name} is declared in ${SOURCES[facet]}`);
      const types = (params) => params.map((p) => (/^[A-Z]/.test(p) ? "struct" : p));
      const mine = (params) => params.map((p) => (p.type.startsWith("tuple") ? "struct" : p.type));
      assert.deepEqual(types(norm(m[1])), mine(f.inputs), `${facet}.${f.name}: arguments`);
      assert.deepEqual(types(norm(m[2])).map((t) => t.replace(/^struct.*/, "struct")), mine(f.outputs).map((t) => t.replace(/^struct.*/, "struct")), `${facet}.${f.name}: returns`);
    }
  }
});

test("vault (T17, testnet): a crown put on while the vault looks is never shown beside the bare Sendling's hash, though the second 'latest' read would be the first one's cached answer", async () => {
  useNet("testnet");
  const id = SL(12);
  const from = testnetChain.served.length;
  // Bob's script puts the crown on the moment the vault has read the travel hash (he flips it every block)
  onceAfter(testnetChain, "SendlingViewFacet.sendlingTravelHashOf", id, (s) => (s.kept = kept(CROWN)));
  const r = await lend(12);
  // a00ccec: the hash read twice at "latest" was one cached answer (the bare one), beside the crown read fresh: it
  // pinned the bare hash under "1 piece goes with it" and the crown's Shine
  if (r.refused) assert.match(r.refused, /changed while you looked/);
  else pinnedAsShown(r, [bare(), crowned()]);
  assert.ok(eachTag(testnetChain, from, id).every((t) => /^0x[0-9a-f]+$/.test(t)), `every read of the look named its block: ${eachTag(testnetChain, from, id)}`);
});

test("vault (T17, practice): a crown put on and taken off again inside the look still can't be shown beside the bare hash", async () => {
  useNet("practice");
  const id = SL(13);
  onceAfter(practiceChain, "SendlingViewFacet.sendlingTravelHashOf", id, (s) => (s.kept = kept(CROWN)));
  onceAfter(practiceChain, "SendlingPocketFacet.sendlingPocketOf", id, (s) => (s.kept = kept()));
  const r = await lend(13);
  // a00ccec: the two hash reads (bare, bare) agreed around reads that saw the crown, so it pinned bare under the crown
  if (r.refused) assert.match(r.refused, /changed while you looked/);
  else pinnedAsShown(r, [bare(), crowned()]);
});

test("vault (T17, practice): a change that lands mid-look and stays asks for another look; the next look pins it", async () => {
  useNet("practice");
  const id = SL(14);
  onceAfter(practiceChain, "SendlingViewFacet.sendlingTravelHashOf", id, (s) => (s.kept = kept(CROWN)));
  const r = await lend(14);
  assert.match(r.refused ?? "", /What goes with Sendling #14 changed while you looked: press “See what travels with it” again/);
  const again = await lend(14);
  assert.equal(again.refused, undefined);
  pinnedAsShown(again, [crowned()]);
});

// --- T18: Make an offer ------------------------------------------------------------------------------------------------
let offerSt = null;
function offerStation() {
  if (!offerSt) {
    offersPage.play(h("main"));
    offerSt = stationNamed("Make an offer");
  }
  return offerSt;
}
const offerVerb = (label) => verbsIn(offerSt, label)[0];
const placed = () => sent.filter((s) => s.fn === "offersPlaceItem");
/** Types the id and presses "What goes with it": what it showed, or its refusal. */
async function lookAt(id) {
  const st = offerStation();
  await type(inputNamed(st, "Item id"), id);
  try {
    await press(offerVerb("What goes with it"));
  } catch (e) {
    return { refused: e.message };
  }
  return { shine: shownShine(st), pieces: shownPieces(st), text: textOf(st) };
}
/** "Bid on the item" with the pins the look ticked: the bid's condition, or the refusal. */
async function bid() {
  const before = placed().length;
  try {
    await press(offerVerb("Bid on the item"));
  } catch (e) {
    assert.equal(placed().length, before);
    return { refused: e.message };
  }
  return placed().at(-1).args[4];
}
/** The bid pins the outfit and pocket of the state that was shown. */
function bidAsShown(shown, cond, states) {
  const s = states.find((x) => shineOf(x) === shown.shine);
  assert.ok(s, `the Shine shown (${shown.shine}) is one state the Sendling was in`);
  assert.equal(shown.pieces, s.kept.filter((x) => x !== 0n).length);
  assert.equal(cond.outfitHash, outfitHash(s), `the outfit pinned is the one shown (Shine ${shown.shine})`);
  assert.equal(cond.pocketHash, pocketHash(s), "and the pocket");
}

test("Make an offer (T18, testnet): a hat swapped in for the crown while the bidder looks is never pinned under the crown's Shine", async () => {
  useNet("testnet");
  const id = SL(9);
  const from = testnetChain.served.length;
  // Bob's one move lands as soon as the page has read what goes with it (the crown's Shine is on the screen)
  onceAfter(testnetChain, "SendlingPocketFacet.sendlingPocketOf", id, (s) => (s.kept = kept(HAT)));
  let shown = await lookAt(id);
  if (shown.refused) {
    assert.match(shown.refused, /What goes with it changed while you looked: press “What goes with it” again/);
    shown = await lookAt(id);
  }
  const cond = await bid();
  // a00ccec: the crown's Shine was shown, then the hashes read after it (the hat's) were pinned and the bid sent
  if (cond.refused) assert.match(cond.refused, /changed since you looked/);
  else bidAsShown(shown, cond, [crowned(), hatted()]);
  assert.ok(eachTag(testnetChain, from, id).every((t) => /^0x[0-9a-f]+$/.test(t)), `every read named its block: ${eachTag(testnetChain, from, id)}`);
});

test("Make an offer (T18, practice): a change mid-look is refused as 'changed while you looked', shows nothing old, and the next look pins what it shows", async () => {
  useNet("practice");
  const id = SL(10);
  onceAfter(practiceChain, "SendlingPocketFacet.sendlingPocketOf", id, (s) => (s.kept = kept(HAT)));
  const first = await lookAt(id);
  assert.match(first.refused ?? "", /What goes with it changed while you looked: press “What goes with it” again and check it\./);
  assert.ok(!/Shine \d+ with what goes with it/.test(textOf(offerSt)), "the refused look leaves nothing on the screen to bid on");
  const refusedBid = await bid(); // with nothing shown the bid looks first, and asks to check it
  assert.match(refusedBid.refused ?? "", /Here is what goes with it now/);
  const shown = { shine: shownShine(offerSt), pieces: shownPieces(offerSt) };
  bidAsShown(shown, await bid(), [hatted()]);
});

test("Make an offer (T18): the bid's own re-check reads the pinned hashes at a block number, never a cached 'latest' answer", async () => {
  useNet("practice");
  const id = SL(11);
  const shown = await lookAt(id);
  assert.equal(shown.refused, undefined);
  practiceChain.move((st) => ((sl(st, id).kept = kept(HAT)), st)); // Bob's move, after the look
  const from = practiceChain.served.length;
  const r = await bid();
  assert.match(r.refused ?? "", /Its outfit changed since you looked: press “What goes with it” again/);
  const tags = eachTag(practiceChain, from, id);
  assert.ok(tags.length && tags.every((t) => /^0x[0-9a-f]+$/.test(t)), `the bid's re-reads named the newest block: ${tags}`);
  assert.ok(tags.includes("0x" + practiceChain.head().toString(16)), "the newest block");
});

// --- U22 of the e099c46 check: the stage a bid holds at ------------------------------------------------------------------
// An offer records the stage the chain holds when it lands (OffersFacet._bidStage) and is accepted only at that stage. The
// bid compared the stage it read only with 2 (being opened), never with the stage the look showed: a sealed box Bob opened
// (and left opened, its ten choices poor) or adopted while Alice typed her price got her sealed-box price.
test("Make an offer (U22, practice): a sealed box opened and settled between the look and the bid is refused as changed; nothing is placed", async () => {
  useNet("practice");
  const id = SL(15);
  const shown = await lookAt(id);
  assert.equal(shown.refused, undefined);
  assert.match(shown.text, /sealed/, "the look showed a sealed box");
  practiceChain.move((st) => ((sl(st, id).stage = 2), st)); // Bob opens it
  practiceChain.move((st) => ((sl(st, id).stage = 3), st)); // the keeper settles it: its ten choices are out
  const r = await bid();
  assert.match(r.refused ?? "", /^It changed since you looked: press “What goes with it” again$/);
});

test("Make an offer (U22, practice): a box adopted between the look and the bid is refused; the next look shows the Sendling, pins it, and that bid goes", async () => {
  useNet("practice");
  const id = SL(16);
  assert.equal((await lookAt(id)).refused, undefined);
  practiceChain.move((st) => ((sl(st, id).stage = 4), (sl(st, id).kept = kept(CROWN)), st)); // opened, settled, adopted
  assert.match((await bid()).refused ?? "", /It changed since you looked/);
  assert.equal(placed().filter((x) => BigInt(x.args[0]) === id).length, 0, "no offer on it");
  const again = await lookAt(id);
  assert.equal(again.refused, undefined);
  bidAsShown(again, await bid(), [crowned()]);
});

test("Make an offer (U22, practice): a box opened in the middle of the look is refused as 'changed while you looked': the stage is read again at the newest block at every stage", async () => {
  useNet("practice");
  const id = SL(18);
  onceAfter(practiceChain, "SendlingViewFacet.sendlingStageOf", id, (s) => (s.stage = 2)); // Bob opens it as the page reads its stage
  const r = await lookAt(id);
  assert.match(r.refused ?? "", /What goes with it changed while you looked: press “What goes with it” again and check it\./);
  assert.ok(!/sealed/.test(textOf(offerSt).replace(/a sealed box stays sealed/g, "")), "the refused look leaves no sealed box on the screen");
});

// --- V19 of the 27fd58f check: the stage a bid names, and a change during its SEND top-up ---------------------------------
test("Make an offer (V19): the bid names the stage its bidder was shown (offersPlaceItem's last argument), so the chain refuses it at any other", async () => {
  useNet("practice");
  const id = SL(19);
  assert.equal((await lookAt(id)).refused, undefined);
  const before = placed().length;
  await bid();
  assert.equal(placed().length, before + 1);
  const args = placed().at(-1).args;
  assert.equal(args.length, 6, "offersPlaceItem(tokenId, currency, price, expiresAt, condition, stage)");
  assert.equal(args[5], 1, "a sealed box, as shown");
});

test("Make an offer (V19): a box opened and settled during the bid's top-up (its approve and deposit) is refused as changed; nothing is placed", async () => {
  useNet("practice");
  const id = SL(20);
  assert.equal((await lookAt(id)).refused, undefined);
  deposit = () => {
    practiceChain.move((st) => ((sl(st, id).stage = 2), st)); // Bob opens it while Alice's deposit goes through
    practiceChain.move((st) => ((sl(st, id).stage = 3), st)); // and it settles
  };
  try {
    const r = await bid();
    assert.match(r.refused ?? "", /^It changed since you looked: press “What goes with it” again$/);
  } finally {
    deposit = null;
  }
});
