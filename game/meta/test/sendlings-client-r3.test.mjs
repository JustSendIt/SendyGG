// Round 3 of the c0b2dc9 check (the client's half): each test names its R-item. The pages run as written (the
// client-harness loads the real modules in node, over a stand-in DOM and a stand-in chain), so a test presses the verbs
// a player would and reads what the page shows and what it sends.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { AbiCoder, Interface, formatUnits, keccak256, parseUnits, zeroPadValue, toBeHex } from "ethers";
import { H, El, PUBLIC_JS, clear, clientUrl, find, h, live, real, realUrl, refuse, station, stationNamed, stub, textOf, verb, verbsIn } from "./client-harness.mjs";

const src = (...p) => readFileSync(path.join(PUBLIC_JS, ...p), "utf8");
const css = (...p) => readFileSync(path.join(PUBLIC_JS, "..", "css", ...p), "utf8");
// a pending timer in a page (the HUD's 15 s disarm) never holds the test process open
const setT = globalThis.setTimeout;
globalThis.setTimeout = (...a) => {
  const t = setT(...a);
  t?.unref?.();
  return t;
};

// --- a stand-in chain: the views the pages read, each answered from `world` -------------------------------------------
const SL = (serial) => (6n << 248n) | (7_777_777n << 64n) | BigInt(serial);
const SL_KEY = SL(0); // the Sendling collection's key (any id of it: isSendlingId)
const ZERO32 = "0x" + "0".repeat(64);
const ME = "0x00000000000000000000000000000000000000a1";
const TOKEN_A = "0x1234567890abcdef1234567890abcdef12345678";
const abi = AbiCoder.defaultAbiCoder();
const world = {
  t: 1_800_000_000, // the chain's clock
  sendlings: new Map(), // id -> { stage, fuel, kept: bigint[16], pocket: [{ token, amount }] }
  views: new Map(), // "Facet.fn" -> (args) => answer
  calls: [], // every view, in order: "Facet.fn"
  after: [], // (key, args) => void, run after each view (a holder's move landing mid-read)
  sent: [], // sendAs / rhAct: { facet, fn, args, o }
  logs: [], // { address, topics, data } for eth_getLogs
  filters: [], // every eth_getLogs filter asked
};
/** The travel hash as the stand-in chain makes it (any function of what goes with it: the client never computes it). */
const travelHash = (s) => keccak256(abi.encode(["uint8", "uint256[16]", "tuple(address token, uint256 amount)[]"], [s.stage, s.kept, s.pocket.map((p) => [p.token, p.amount])]));
const sl = (id) => world.sendlings.get(BigInt(id));
const VIEWS = {
  "SendlingViewFacet.sendlingTravelHashOf": ([id]) => {
    const s = sl(id);
    return s && s.stage > 0 && s.stage < 5 ? [true, travelHash(s), s.fuel] : [false, ZERO32, 0n];
  },
  "SendlingViewFacet.sendlingStageOf": ([id]) => BigInt(sl(id)?.stage ?? 0),
  "SendlingViewFacet.sendlingInfo": ([id]) => ({ forced: 255n, status: BigInt(sl(id)?.stage ?? 0) }),
  "SendlingViewFacet.sendlingFuelOf": ([id]) => sl(id).fuel,
  "SendlingViewFacet.sendlingKeptShineOf": () => 430n,
  "WardrobeViewFacet.wardrobeWornOf": ([id]) => sl(id).kept,
  "WardrobeViewFacet.wardrobeKeptOf": ([id]) => sl(id).kept,
  "WardrobeViewFacet.wardrobeStateOf": () => ({ borrowedSlots: 0n }),
  "SendlingPocketFacet.sendlingPocketOf": ([id]) => sl(id).pocket.map((p) => ({ ...p })),
  "OffersViewFacet.offersOutfitHash": ([id]) => [true, keccak256(abi.encode(["uint256[16]"], [sl(id).kept]))],
  "OffersViewFacet.offersPocketHash": ([id]) => [true, keccak256(abi.encode(["tuple(address,uint256)[]"], [sl(id).pocket.map((p) => [p.token, p.amount])]))],
  "OffersViewFacet.offersGearHash": () => ZERO32,
  "DiamondLoupeFacet.facetAddress": () => "0x00000000000000000000000000000000000000f1",
  "NftLoanViewFacet.nftLoanCollections": () => [[SL_KEY], [true]],
  "NftLoanViewFacet.nftLoanInterest": () => 0n,
  "NftLoanViewFacet.nftLoanOffersOf": () => [],
  "RhAccountsViewFacet.rhAccountOf": () => 7n,
};
async function chainView(contract, fn, args = []) {
  const key = `${contract}.${fn}`;
  world.calls.push(key);
  const f = world.views.get(key) ?? VIEWS[key];
  if (!f) throw new Error(`stand-in chain: no view ${key}`);
  const out = await f(args);
  for (const hook of world.after) hook(key, args);
  return out;
}
const kept = (...pieces) => Array.from({ length: 16 }, (_, i) => BigInt(pieces[i] ?? 0));
const CROWN = (4n << 248n) | (1n << 200n) | 301n;
function reset() {
  world.sendlings.clear();
  world.views.clear();
  world.calls.length = 0;
  world.after.length = 0;
  world.sent.length = 0;
  world.logs.length = 0;
  world.filters.length = 0;
}

// --- the stand-ins for every module the pages import ------------------------------------------------------------------
const sendAs = async (facet, fn, args, o = {}) => (world.sent.push({ facet, fn, args, o }), { status: 1, logs: [] });
const P = { player: 0, world: { modules: { sendling: true, wardrobe: true, sendlingPocket: true, offers: true } } };
const G = { diamond: "0x00000000000000000000000000000000000d1a30", refreshers: new Set(), acting: 0, quiet: 0 };
const RH = { account: 7 };
const rhListeners = [];
const txListeners = [];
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
  rewards: (xs) => h("div.rewards", (xs ?? []).filter(Boolean).map((x) => h("span", x.text))),
  stat: (...a) => h("span.stat", a.map(String).join(" ")),
  tile: (o) => h("button.tile", o?.title ?? ""),
  meter: () => h("div.meter"),
  countdown: () => h("span.countdown"),
  fmtLeft: (s) => `${s}s`,
  fmtSend: (wei, d = 2) => `${formatUnits(BigInt(wei ?? 0), 18)} SEND`,
  fmtEth: (wei) => `${formatUnits(BigInt(wei ?? 0), 18)} ETH`,
  pct: (bps) => `${Number(bps) / 100}%`,
  now: async () => world.t,
  isOwner: () => true,
  eventOf: () => null,
  short: (a) => String(a).slice(0, 8),
  timeOf: (t) => `t${t}`,
  me: () => ME,
  view: (contract, fn, args) => chainView(contract, fn, args),
  tryView: async (contract, fn, args, dflt) => chainView(contract, fn, args).catch(() => dflt),
  sendAs,
  P,
  G,
  RH,
  onRh: (fn) => (rhListeners.push(fn), () => {}),
  onTx: (fn) => (txListeners.push(fn), () => {}),
  rhAct: (facet, fn, args, o) => sendAs(facet, fn, args, o),
  rhJoined: () => true,
  rhNow: async () => RH,
  needJoin: () => h("p", "join first"),
  rhBar: () => h("div.rh-bar"),
  parseUnits,
  formatUnits,
});
stub("chain.js", {
  C: { accounts: [ME, ...Array.from({ length: 9 }, (_, i) => `0x${String(i + 2).padStart(40, "0")}`)], manifest: { startBlock: 0 } },
  NET: { testnet: false, rpcPath: "/rpc" },
  TOKEN: { ETH: 1n, SEND: 2n },
  KIND: { FUNGIBLE: 0, LP: 1, STAKE: 2, HERO: 3, ITEM: 4, GEAR: 5, DROP: 6, TREASURE: 8, SEASON: 9 },
  kindOf: (id) => Number(BigInt(id) >> 248n),
  subOf: (id) => BigInt(id) & ((1n << 248n) - 1n),
  makeId: (kind, sub) => (BigInt(kind) << 248n) | BigInt(sub),
  call: (to, contract, fn, args) => chainView(contract, fn, args),
  iface: (name) => IFACES[name] ?? { getFunction: () => ({ selector: "0x12345678" }) },
  rpc: (method, params) => chainRpc(method, params),
});
stub("screens/farms/common.js", { collectionName: async (k) => (BigInt(k) === SL_KEY ? "🧸 Sendlings" : "⚔️ Heroes"), ethShortfall: async () => 0n, ethPresets: () => [], nftsOf: async () => [], who: (a) => String(a) });
stub("game.js", { CAST: Array.from({ length: 10 }, (_, i) => ({ emoji: "🙂", name: () => `Cast ${i}` })) });

const IFACES = {
  WardrobeLendFacet: new Interface([
    "event WardrobeLent(uint256 indexed loanId, uint256 indexed lender, uint256 indexed borrower, uint256 typeId, uint256 amount, uint64 expiry, bool revocable, uint256 rent)",
    "event WardrobeLoanAccepted(uint256 indexed loanId, uint256 indexed borrower, uint256 rent)",
    "event WardrobeLoanEnded(uint256 indexed loanId, uint256 indexed by, uint8 how)",
  ]),
};
const topicOf = (v) => zeroPadValue(toBeHex(BigInt(v)), 32);
/** eth_getLogs over world.logs, with the node's topic rules (null = any, a list = any of them). */
async function chainRpc(method, params) {
  if (method !== "eth_getLogs") throw new Error(`stand-in chain: no rpc ${method}`);
  const [f] = params;
  world.calls.push("eth_getLogs");
  world.filters.push(f);
  const want = f.topics ?? [];
  return world.logs.filter((l) =>
    want.every((t, i) => t == null || (Array.isArray(t) ? t.map((x) => x.toLowerCase()).includes(String(l.topics[i]).toLowerCase()) : String(t).toLowerCase() === String(l.topics[i]).toLowerCase())),
  );
}

real("meta/sendlings/data.js", "game/play/travels.js");
const press = (v) => v.run();
const inputNamed = (root, label) => find(root, (e) => e.tagName === "INPUT" && e.attrs["aria-label"] === label)[0];
async function type(input, value) {
  input.value = String(value);
  await input.fire("input");
}

// --- R19 + R20 + R39: the Valley Bank's vault --------------------------------------------------------------------------
const bank = (await import(clientUrl("game/play/nftLoan.js").replace(/$/, "?real"))).default;
let vaultSt = null;
async function openVault() {
  if (!vaultSt) {
    const root = h("main");
    bank.play(root);
    vaultSt = stationNamed("The vault");
  }
  const preview = vaultSt.opts.children.find((c) => c.draw);
  await preview.redraw(); // picks the (only) whitelisted collection: the Sendlings
  return vaultSt;
}
const vaultVerb = (label) => verbsIn(vaultSt, label)[0];
async function readSendling(serial) {
  const v = await openVault();
  await type(inputNamed(v, "Sendling number"), serial);
  return press(vaultVerb("See what travels with it"));
}
const posted = () => world.sent.filter((s) => s.fn === "nftLoanCreateOfferPinned");

test("vault (R20): 'See what travels with it' shows what goes with the Sendling, and the offer pins the hash of exactly that", async () => {
  reset();
  const s = { stage: 4, fuel: parseUnits("100", 18), kept: kept(CROWN), pocket: [{ token: TOKEN_A, amount: 500n }] };
  world.sendlings.set(SL(12), s);
  const hash = travelHash(s);
  await readSendling(12);
  const shown = textOf(vaultSt);
  assert.match(shown, /an adopted Sendling/, "the stage is shown");
  assert.match(shown, /1 piece goes with it/, "its own pieces are shown beside the hash");
  assert.ok(shown.includes(TOKEN_A), "its pocket's tokens are shown, by address");
  assert.ok(shown.includes(hash), "the full travel hash is shown");
  await press(vaultVerb("Post an offer"));
  assert.equal(posted().length, 1);
  assert.equal(posted()[0].args[6], hash, "the offer pins the hash of what was shown");
  assert.equal(posted()[0].args[7], s.fuel, "and the Fuel shown, as a floor");
});

test("vault (R20): a Sendling stripped while the vault reads it is not pinned; the lender is told to look again", async () => {
  reset();
  const s = { stage: 4, fuel: parseUnits("100", 18), kept: kept(CROWN), pocket: [{ token: TOKEN_A, amount: 500n }] };
  world.sendlings.set(SL(12), s);
  // the holder's unequip and withdrawal land right after the vault read what it wears (mid-read)
  world.after.push((key) => {
    if (key === "WardrobeViewFacet.wardrobeKeptOf" && s.pocket.length) Object.assign(s, { kept: kept(), pocket: [] });
  });
  await assert.rejects(readSendling(12), /changed while/i);
  await assert.rejects(press(vaultVerb("Post an offer")), /See what travels with it/);
  assert.equal(posted().length, 0, "nothing is offered on a pin the lender never saw");
});

test("vault (R19): a Toy Box being opened, a sealed or opened box and a sent-off one take no loan offer, and say so", async () => {
  for (const [stage, why] of [
    [2, /a Toy Box being opened/],
    [1, /a sealed Toy Box/],
    [3, /an opened Toy Box/],
  ]) {
    reset();
    world.sendlings.set(SL(5), { stage, fuel: 0n, kept: kept(), pocket: [] });
    const r = readSendling(5);
    await assert.rejects(r, why, `stage ${stage}`);
    await assert.rejects(r, /a loan offer needs an adopted Sendling/, `stage ${stage}`);
    await assert.rejects(press(vaultVerb("Post an offer")), /See what travels with it/, `stage ${stage}: nothing pinned`);
    assert.equal(posted().length, 0);
  }
  reset();
  world.sendlings.set(SL(5), { stage: 2, fuel: 0n, kept: kept(), pocket: [] });
  await assert.rejects(readSendling(5), /its seed can be known before it settles/, "why a box being opened is refused");
  reset();
  world.sendlings.set(SL(6), { stage: 5, fuel: 0n, kept: kept(), pocket: [] });
  await assert.rejects(readSendling(6), /sent off/);
  assert.ok(!/can't be read \(a box/.test(src("game", "play", "nftLoan.js")), "no copy saying a box can't be read");
});

test("vault (R39): the travel hash breaks anywhere, so the 66-character line wraps inside the card", async () => {
  reset();
  world.sendlings.set(SL(12), { stage: 4, fuel: 0n, kept: kept(), pocket: [] });
  await readSendling(12);
  const [line] = find(vaultSt, (e) => e.classList.contains("pl-nftLoan-shown"));
  assert.ok(line, "the read is shown in .pl-nftLoan-shown");
  const [code] = find(line, (e) => e.tagName === "CODE" && /^0x[0-9a-f]{64}$/.test(e.textContent));
  assert.ok(code, "the hash sits in a <code> of its own");
  assert.match(css("play", "nftLoan.css"), /\.pl-nftLoan-shown[^{]*\{[^}]*overflow-wrap:\s*anywhere/);
});

// --- R35 + R40: Bazaar Offers' Make an offer -------------------------------------------------------------------------
const offersPage = (await import(realUrl("game/play/offers.js"))).default;
let offerSt = null;
function openOffers() {
  if (!offerSt) {
    offersPage.play(h("main"));
    offerSt = stationNamed("Make an offer");
  }
  return offerSt;
}
const HERO = (3n << 248n) | 5n; // a Kingdoms hero's ledger id: not a Sendling
const offerVerb = (label) => verbsIn(offerSt, label)[0];
const pinsLine = () => textOf(find(offerSt, (e) => e.classList.contains("pl-offers-pins"))[0]);
const placed = () => world.sent.filter((s) => s.fn === "offersPlaceItem");
async function lookAt(id) {
  const st = openOffers();
  await type(inputNamed(st, "Item id"), id);
  await press(offerVerb("What goes with it"));
  return { outfit: inputNamed(st, "Pin the outfit"), pocket: inputNamed(st, "Pin the pocket") };
}
async function tick(box, on) {
  box.checked = on;
  await box.fire("change");
}

test("Make an offer (R35): a Sendling that keeps pieces gets its outfit pinned too, and the pins line says what each box pins now", async () => {
  reset();
  const s = { stage: 4, fuel: 0n, kept: kept(CROWN), pocket: [{ token: TOKEN_A, amount: 500n }] };
  world.sendlings.set(SL(9), s);
  const outfitHash = (await chainView("OffersViewFacet", "offersOutfitHash", [SL(9)]))[1];
  const { outfit, pocket } = await lookAt(SL(9));
  assert.equal(outfit.checked, true, "kept pieces: Pin its outfit is ticked");
  assert.equal(pocket.checked, true, "tokens in its pocket: Pin its pocket is ticked");
  assert.match(pinsLine(), new RegExp(`outfit pinned ${outfitHash.slice(0, 10)}`));
  assert.match(pinsLine(), /pocket pinned 0x/);
  await tick(pocket, false);
  assert.match(pinsLine(), /pocket NOT pinned: the holder may empty it/, "the line follows the box");
  await tick(outfit, false);
  assert.match(pinsLine(), /outfit NOT pinned: the holder may take its pieces off/);
  await tick(outfit, true);
  await tick(pocket, true);
  await press(offerVerb("Bid on the item"));
  const [bid] = placed();
  assert.ok(bid, "the bid is placed");
  assert.equal(bid.args[4].outfitHash, outfitHash, "the outfit shown is pinned");
  assert.notEqual(bid.args[4].pocketHash, ZERO32, "and the pocket");
});

test("Make an offer (R40): the automatic pocket pin is dropped with the Sendling it was for; a hero's bid goes through", async () => {
  reset();
  world.sendlings.set(SL(9), { stage: 4, fuel: 0n, kept: kept(), pocket: [{ token: TOKEN_A, amount: 500n }] });
  const { outfit, pocket } = await lookAt(SL(9));
  assert.equal(pocket.checked, true);
  await type(inputNamed(offerSt, "Item id"), HERO);
  await press(offerVerb("Bid on the item")); // before: refused 'Look first' for ever (look() refuses a hero)
  assert.equal(placed().length, 1, "the hero's bid is placed");
  assert.equal(pocket.checked, false, "a new Item id drops the pins ticked for the last one");
  assert.equal(placed()[0].args[4].pocketHash, ZERO32);
  // a pin ticked by hand on something that isn't a Sendling says what to do (never 'Look first', which can't succeed)
  await tick(outfit, true);
  await assert.rejects(press(offerVerb("Bid on the item")), /Pins are for a Toy Box or Sendling: untick/);
});

// --- R33 + R34: the Fitting Room's lending desk, "Offered to you" ---------------------------------------------------
const wardrobePage = (await import(realUrl("game/play/wardrobe.js"))).default;
let deskSt = null;
const ALICE = 7n; // RH.account
const LEND = IFACES.WardrobeLendFacet;
const loans = new Map();
function lend(id, { lender = 3n, borrower = ALICE, expiry = world.t + 86_400, rent = 0n, state = 1 } = {}) {
  loans.set(BigInt(id), { id: BigInt(id), lender, borrower, typeId: 301n, amount: 1n, expiry: BigInt(expiry), revocable: false, rent, state: BigInt(state), live: state === 2 });
  world.logs.push({ address: G.diamond, topics: [LEND.getEvent("WardrobeLent").topicHash, topicOf(id), topicOf(lender), topicOf(borrower)], data: "0x" });
}
function cancel(id, by = 3n) {
  loans.get(BigInt(id)).state = 3n;
  world.logs.push({ address: G.diamond, topics: [LEND.getEvent("WardrobeLoanEnded").topicHash, topicOf(id), topicOf(by)], data: "0x" });
}
async function openDesk() {
  reset();
  loans.clear();
  world.views.set("WardrobeViewFacet.wardrobeLoan", ([id]) => loans.get(BigInt(id)));
  world.views.set("WardrobeViewFacet.wardrobeLoansOf", () => [[], []]);
  for (const f of txListeners) f({ status: 1 }); // a move landed: the desk's minute-long list is read again
  if (!deskSt) {
    wardrobePage.play(h("main"), { go() {} });
    deskSt = stationNamed("The lending desk");
  }
  return deskSt.opts.children.find((c) => c.draw);
}
const offeredPart = (body) => {
  const t = textOf(body);
  return t.slice(t.indexOf("Offered to you"), t.indexOf("Borrowed"));
};

test("lending desk (R33): offers the lender cancelled are dropped before the cap, so thirty of them can't hide an open one", async () => {
  const body = await openDesk();
  lend(1); // Bob's open offer to Alice
  for (let i = 2; i <= 31; i++) {
    lend(i, { lender: 66n }); // Mallory lends to Alice and takes it straight back, thirty times
    cancel(i, 66n);
  }
  await body.redraw();
  const part = offeredPart(body);
  assert.ok(!/No loan is waiting/.test(part), "the desk never says nothing waits while #1 is open");
  assert.match(part, /#1 · 1 × type 301/);
  assert.equal(verbsIn(body, "Take").length, 1, "and it can be taken");
});

test("lending desk (R33): closed offers from many lenders are found in reads the gate takes (at most 8 topics a list)", async () => {
  const body = await openDesk();
  lend(1);
  for (let i = 2; i <= 41; i++) {
    lend(i, { lender: 100n + BigInt(i) }); // forty different Send IDs lend and cancel
    cancel(i, 100n + BigInt(i));
  }
  lend(42, { lender: 9n });
  lend(43, { lender: 9n });
  loans.get(43n).state = 2n; // Alice took #43
  world.logs.push({ address: G.diamond, topics: [LEND.getEvent("WardrobeLoanAccepted").topicHash, topicOf(43), topicOf(ALICE)], data: "0x" });
  await body.redraw();
  const part = offeredPart(body);
  assert.match(part, /#42 · /);
  assert.match(part, /#1 · /);
  assert.ok(!/#43 · /.test(part), "a taken offer is not offered");
  assert.ok(!/#2 · /.test(part), "a cancelled one neither");
  for (const f of world.filters) for (const t of f.topics) assert.ok(!Array.isArray(t) || t.length <= 8, `a topic list of ${t?.length}`);
});

test("lending desk (R33): past thirty open offers the desk says there are more, and how to reach them", async () => {
  const body = await openDesk();
  for (let i = 1; i <= 33; i++) lend(i);
  await body.redraw();
  const part = offeredPart(body);
  assert.equal(verbsIn(body, "Take").length, 30, "the newest thirty are listed");
  assert.match(part, /3 more offered to you/);
  assert.match(part, /#33 · /, "newest first");
});

test("lending desk (R34): an offer past its expiry reads 'expired: turn it down' and has no Take", async () => {
  const body = await openDesk();
  lend(1, { expiry: world.t - 60 }); // ran out a minute ago, never reclaimed
  lend(2, { expiry: world.t }); // runs out now: the chain refuses a take at its expiry
  lend(3, { rent: parseUnits("5", 18), expiry: world.t - 1 });
  lend(4); // still open
  await body.redraw();
  const part = offeredPart(body);
  assert.equal((part.match(/expired t\d+: turn it down/g) ?? []).length, 3, part);
  const takes = verbsIn(body, "Take");
  assert.equal(takes.length, 1, "only the live offer has Take");
  assert.match(textOf(takes[0].parentNode), /#4 · /);
  assert.equal(verbsIn(body, "Turn down").length, 4, "every offer can still be turned down");
});

// --- R29: the Pocket's Give up --------------------------------------------------------------------------------------
// The errors are the ones the game's own call() (public/js/chain.js, run as written over a stand-in fetch) makes from
// what the node or the gate answers; meta/sendlings/chain.js (as written) is the dry run the HUD asks.
stub("net.js", { NET: { testnet: false, rpcPath: "/rpc" } });
const realChain = await import(realUrl("chain.js"));
realChain.C.ifaces.SendlingPocketFacet = new Interface(["function sendlingPocketWithdraw(uint256 id, address token, uint256 amount) returns (uint256 sent)"]);
const D = await import(clientUrl("meta/sendlings/data.js"));
/** What the game's call() makes of one answer from /rpc (a JSON-RPC body, or a thrown fetch). */
async function callWith(answer) {
  const fetch0 = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (answer instanceof Error) throw answer;
    const { id } = JSON.parse(init.body);
    return { json: async () => ({ jsonrpc: "2.0", id, ...answer }) };
  };
  try {
    return await realChain.call(G.diamond, "SendlingPocketFacet", "sendlingPocketWithdraw", [SL(9), TOKEN_A, 500n], ME).then((v) => ({ value: v }), (e) => ({ error: e }));
  } finally {
    globalThis.fetch = fetch0;
  }
}
const slChain = await import(realUrl("meta/sendlings/chain.js"));
async function dryRunAfter(answer) {
  const got = await callWith(answer);
  world.views.set("SendlingPocketFacet.sendlingPocketWithdraw", () => {
    if (got.error) throw got.error;
    return got.value;
  });
  return slChain.pocketWithdrawDryRun(SL(9), TOKEN_A, 500n);
}

test("pocket forfeit (R29): a dry run the gate or the network stopped never opens Give up; only the chain's refusal does", async () => {
  reset();
  const gate = { error: { code: -32005, message: "you've made 500 moves today on the practice world: it opens again at 00:00 UTC", data: { daily: true } } };
  await assert.rejects(dryRunAfter(gate), /Couldn't check whether that token comes out/, "the gate's daily limit is no refusal");
  await assert.rejects(dryRunAfter(new TypeError("fetch failed")), /Couldn't check/, "nor a dropped connection");
  await assert.rejects(dryRunAfter({ error: { code: -32603, message: "upstream timed out" } }), /Couldn't check/, "nor a node that timed out");
  // the chain said no: a revert with data (custom error), a bare revert as a Nitro node answers it, Hardhat's wrapped form
  for (const refusal of [
    { error: { code: 3, message: "execution reverted", data: "0x5f5c2f2b" + "0".repeat(24) + TOKEN_A.slice(2) } },
    { error: { code: -32000, message: "execution reverted" } },
    { error: { code: -32603, message: "Error: VM Exception while processing transaction: reverted with an unrecognized custom error", data: { message: "reverted", data: "0x5f5c2f2b" } } },
  ]) {
    const dry = await dryRunAfter(refusal);
    assert.deepEqual(dry, { ok: false, sent: 0n }, refusal.error.message);
    assert.equal(D.forfeitAllowed(dry, 500n), true);
  }
  const fine = await dryRunAfter({ result: abi.encode(["uint256"], [500n]) });
  assert.deepEqual(fine, { ok: true, sent: 500n });
  assert.equal(D.forfeitAllowed(fine, 500n), false, "a token that comes out is taken out");
  // the Pocket page's own Give it up runs the same dry run, never a bare catch
  const give = src("game", "play", "pocket.js");
  assert.match(give, /await withdrawDryRun\(\(\) => call\(G\.diamond, PK, "sendlingPocketWithdraw", \[sl\.id, t, have\], me\(\)\)\)/);
  assert.ok(!/dry = \{ ok: false, sent: 0n \}/.test(give), "no read error reads as a refusal");
});

// the Slots HUD (meta/sendlings/hud.js, as written) over a stand-in of meta/sendlings/chain.js
const pockets = new Map(); // Sendling id -> [{ token, amount }]
const forfeits = [];
const dryRuns = [];
const box = { scans: 0, dryFails: false };
stub("meta/sendlings/chain.js", {
  hasSendlings: () => true,
  hasWardrobe: () => false,
  hasPocket: () => true,
  pocketConfig: async () => ({ pocket: "0x00000000000000000000000000000000000000b0", paused: false, maxTokens: 8n }),
  pocketOf: async (id) => (pockets.get(BigInt(id)) ?? []).map((r) => ({ ...r })),
  tokenFacts: async () => ({ symbol: "ODD", decimals: 18, balance: 0n, allowed: 0n }),
  practiceToken: () => null,
  pocketWithdrawDryRun: async (id, token, amount) => {
    dryRuns.push([BigInt(id), token, BigInt(amount)]);
    if (box.dryFails) throw new Error("Couldn't check whether that token comes out (fetch failed), so it can't be given up now: nothing was given up. Try again in a moment.");
    return { ok: false, sent: 0n };
  },
  pocketForfeit: async (id, token) => (forfeits.push([BigInt(id), token]), { status: 1 }),
  readMine: async () => ({ active: 0n, account: { starterClaimed: true }, look: null }),
  idsOf: async () => (box.scans++, [SL(1)]),
  infoOf: async () => ({ status: 1n }),
});
stub("meta/sendlings/index.js", { refresh: async () => globalThis.window.metaSendlings?.mine ?? null, openSendling: () => {} });
stub("engine/guest.js", { isGuest: () => false });
stub("meta/bus.js", { bus: { on() {} } });
stub("meta/menu.js", { Menu: { isOpen: () => false }, panelIsOpen: () => false });
globalThis.document = { querySelector: () => ({}), head: { append() {} }, body: { append() {} }, hidden: false };
globalThis.window = { metaSendlings: { mine: null } };
const hud = await import(realUrl("meta/sendlings/hud.js"));
const hudLayer = h("div", h("div.fun-hud"));
const hudRoot = hud.installSendlingHud(hudLayer);
const settle = async () => {
  for (let i = 0; i < 4; i++) await new Promise((r) => setT(r, 5));
};
async function hudAs(active) {
  globalThis.window.metaSendlings = { mine: { active, look: { name: "Pip" }, info: { level: 3n } } };
  await hud.openSendlingHud();
  await settle();
}
const ffButton = () => find(hudRoot, (e) => e.dataset.fn === "SendlingPocketFacet.sendlingPocketForfeit")[0];
const hudNote = () => textOf(find(hudRoot, (e) => e.classList.contains("sl-hud-note"))[0]);
async function armOn(active) {
  await hudAs(active);
  const sel = find(hudRoot, (e) => e.tagName === "SELECT")[0];
  await sel.fire("change", { target: { value: TOKEN_A } });
  await ffButton().click();
  await settle();
}

test("pocket forfeit (R29): the HUD's armed confirm belongs to one Sendling; switching Sendlings never gives up the new one's tokens", async () => {
  forfeits.length = dryRuns.length = 0;
  pockets.set(SL(1), [{ token: TOKEN_A, amount: parseUnits("500", 18) }]);
  pockets.set(SL(2), [{ token: TOKEN_A, amount: parseUnits("900", 18) }]);
  await armOn(SL(1));
  assert.match(textOf(ffButton()), /Confirm: give up 500\.0 ODD/, "armed on Sendling #1");
  await hudAs(SL(2)); // the player picks another Sendling within the 15 s
  assert.doesNotMatch(textOf(ffButton()), /Confirm/, "Sendling #2 is not armed by #1's press");
  await ffButton().click();
  await settle();
  assert.deepEqual(forfeits, [], "nothing given up");
  assert.deepEqual(dryRuns.at(-1), [SL(2), TOKEN_A, parseUnits("900", 18)], "#2's own balance is dry-run first");
});

test("pocket forfeit (R29): the confirm gives up exactly the amount it named, or nothing", async () => {
  forfeits.length = dryRuns.length = 0;
  pockets.set(SL(1), [{ token: TOKEN_A, amount: parseUnits("500", 18) }]);
  await armOn(SL(1));
  const confirm = ffButton();
  assert.match(textOf(confirm), /Confirm: give up 500\.0 ODD/);
  pockets.set(SL(1), [{ token: TOKEN_A, amount: parseUnits("800", 18) }]); // more arrived after the press
  await confirm.click();
  await settle();
  assert.deepEqual(forfeits, [], "a different amount is never given up on the old confirm");
  assert.match(hudNote(), /amount of that token changed/);
  assert.doesNotMatch(textOf(ffButton()), /Confirm/, "and the HUD is no longer armed");
  // a dry run that couldn't run says so and arms nothing
  box.dryFails = true;
  await armOn(SL(1));
  box.dryFails = false;
  assert.match(hudNote(), /Couldn't check/);
  assert.doesNotMatch(textOf(ffButton()), /Confirm/);
});

test("Slots HUD (R39): the note that names a token's address wraps inside the 320 px card", () => {
  assert.match(css("meta-sendlings.css"), /\.sl-hud-note\s*\{[^}]*overflow-wrap:\s*anywhere/);
  assert.match(css("game.css"), /\.pl-pocket-rows p, \.pl-pocket-rows code, \.pl-pocket-contract \{[^}]*overflow-wrap:\s*anywhere/, "the Pocket page's addresses too");
  const page = src("game", "play", "pocket.js");
  assert.match(page, /h\("div\.stack\.pl-pocket-rows"/);
  assert.match(page, /h\("small\.dim\.pl-pocket-contract"/);
});

// --- R38: the box lists are kept across the SendRH bar's session refreshes ---------------------------------------------
test("box lists (R38): the pill's box list is scanned once; a session refresh with the same Send ID never re-scans it", async () => {
  box.scans = 0;
  const before = rhListeners.length;
  const idx = await import(realUrl("meta/sendlings/index.js"));
  idx.installSendlings();
  const mine = rhListeners.slice(before);
  assert.ok(mine.length >= 1, "the pill listens to the Send ID");
  await idx.refresh();
  assert.equal(box.scans, 1);
  for (let i = 0; i < 3; i++) {
    mine.forEach((f) => f()); // rh.js's onChange after each 10-15 s session refresh: the same Send ID
    await idx.refresh();
  }
  assert.equal(box.scans, 1, "kept: no scan per session refresh");
  RH.account = 8; // signed in as another Send ID
  mine.forEach((f) => f());
  await idx.refresh();
  RH.account = 7;
  assert.equal(box.scans, 2, "a new Send ID scans its own");
});

test("box lists (R38): the Hatchery's list is scanned once; a session refresh with the same Send ID never re-scans it", async () => {
  reset();
  let scans = 0;
  world.views.set("SendlingViewFacet.sendlingIdsOf", () => (scans++, [[SL(1)], 0n]));
  world.views.set("SendlingViewFacet.sendlingActiveOf", () => SL(1));
  world.views.set("SendlingViewFacet.sendlingInfo", () => ({ id: SL(1), status: 4n, tint: 0n, name: "Pip", level: 3n, shine: 430n, holder: ME }));
  const before = rhListeners.length;
  const page = (await import(realUrl("game/play/sendling.js"))).default;
  const mine = rhListeners.slice(before);
  page.play(h("main"), { go() {} });
  const list = stationNamed("Your Sendlings").opts.children.find((c) => c.draw);
  await list.redraw();
  assert.equal(scans, 1);
  for (let i = 0; i < 3; i++) {
    mine.forEach((f) => f());
    await list.redraw(); // the 15-second tick
  }
  assert.equal(scans, 1, "kept: no scan per session refresh");
  RH.account = 8;
  mine.forEach((f) => f());
  await list.redraw();
  RH.account = 7;
  assert.equal(scans, 2, "a new Send ID scans its own");
});

// --- R32: the Set jobs copy says the job-bonus rule as the contract keeps it ---------------------------------------------
test("Set jobs copy (R32): a hero counts at the lower of its level then and now; a level-up or a new wallet pays from the next period", () => {
  const s = src("game", "play", "sendling.js");
  const tip = s.slice(s.indexOf('verb("Set jobs"'), s.indexOf('verb("Set jobs"') + 1200);
  assert.match(tip, /Setting jobs settles the ride-along XP so far and starts a new period/);
  assert.match(tip, /counts at the lower of its level when the period began and its level now/);
  assert.match(tip, /counts nothing for the period if the Sendling's holder no longer holds it, or holds it in a wallet linked after the period began/);
  assert.match(tip, /a level-up or a newly linked wallet pays from the next period/);
  assert.match(tip, /anyone's settle \(sendlingSettleXp\) ends a period and starts the next/);
  assert.ok(!/a job counts only while this Sendling's holder also holds the hero/.test(tip), "not the old live-read rule");
});
