// T16 of the a00ccec check (the client's half; the contract's half is test_T16_TheNameViewsAnswerWhatTheWriteWill in
// test/sendlings/SendlingCare.t.sol): the Hatchery's naming preflight asked sendlingNameAvailable, which knew nothing of
// the caller, so a name the caller's own moderator wallet had cleared (or, after round 4's T15 rule, a name held for the
// Sendling a moderator cleared it from) passed the preflight and the write then reverted. The 'Lift a name block' verb
// couldn't tell whose block stood, so a moderator pressed it on the owner's and the chain refused. The pages run as
// written over a stand-in chain (client-harness.mjs): a test presses the verbs a player would and reads what is sent.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { keccak256, toUtf8Bytes } from "ethers";
import { PUBLIC_JS, clear, clientUrl, find, h, live, real, realUrl, refuse, station, stationNamed, stub, verb, verbsIn } from "./client-harness.mjs";

const src = (...p) => readFileSync(path.join(PUBLIC_JS, ...p), "utf8");
const setT = globalThis.setTimeout;
globalThis.setTimeout = (...a) => {
  const t = setT(...a);
  t?.unref?.();
  return t;
};

const SL = (serial) => (6n << 248n) | (7_777_777n << 64n) | BigInt(serial);
const ME = "0x00000000000000000000000000000000000000a1";
const VAULT = "0x00000000000000000000000000000000000000b2";
const keyOf = (name) => keccak256(toUtf8Bytes(String(name).replace(/[A-Z]/g, (c) => c.toLowerCase())));

// --- a stand-in chain --------------------------------------------------------------------------------------------------
const world = { views: new Map(), calls: [], sent: [], owner: true };
const six = (v) => Array.from({ length: 6 }, () => BigInt(v));
const INFO = {
  id: SL(5), status: 4n, tint: 0n, tintName: "Orange", name: "Pip", batch: 1n, holderAccount: 7n, holder: ME, nextPatAt: 0n,
  shown: six(50), base: six(50), traits: six(50), active: true, rented: false, renter: 0n, friendship: 50n, level: 3n, xp: 100n,
  levelXp: 0n, nextLevelXp: 200n, xpToNext: 100n, shine: 430n, wardrobeShine: 0n, skillPoints: 1n, spent: 0n, respecs: 0n,
  respecCost: 0n, jobs: [0n, 0n, 0n], treatsToday: 0n, fuel: 0n, minFuel: 0n, forced: 255n,
};
const VIEWS = {
  "SendlingViewFacet.sendlingIdsOf": () => [[SL(5)], 0n],
  "SendlingViewFacet.sendlingActiveOf": () => SL(5),
  "SendlingViewFacet.sendlingInfo": () => new Proxy(INFO, { get: (t, k) => (typeof k === "symbol" || k === "then" ? undefined : k in t ? t[k] : 0n) }),
  "SendlingViewFacet.sendlingAccount": () => ({ vault: VAULT }),
  "LedgerFacet.balanceOf": () => 0n,
  "RhAccountsViewFacet.rhAccountWallets": () => [ME],
};
async function chainView(contract, fn, args = []) {
  const key = `${contract}.${fn}`;
  world.calls.push({ key, args });
  const f = world.views.get(key) ?? VIEWS[key];
  if (!f) throw new Error(`stand-in chain: no view ${key}`);
  return f(args);
}
const sendAs = async (facet, fn, args, o = {}) => (world.sent.push({ facet, fn, args, o }), { status: 1, logs: [] });
const G = { diamond: "0x00000000000000000000000000000000000d1a30", refreshers: new Set(), acting: 0, quiet: 0 };
const RH = { account: 7 };
stub("*", {
  h,
  clear,
  live,
  verb,
  station,
  refuse,
  grid: (...xs) => h("div.grid", ...xs),
  useCss: () => {},
  rewards: (xs) => h("div.rewards", (xs ?? []).filter(Boolean).map((x) => h("span", x.text))),
  stat: () => h("span.stat"),
  tile: (o) => h("button.tile", o?.title ?? ""),
  meter: () => h("div.meter"),
  countdown: () => h("span.countdown"),
  fmtSend: (wei) => `${wei} SEND`,
  now: async () => 1_800_000_000,
  isOwner: () => world.owner,
  eventOf: () => null,
  short: (a) => String(a).slice(0, 8),
  me: () => ME,
  view: (contract, fn, args) => chainView(contract, fn, args),
  quietly: (f) => f,
  sendAs,
  P: { player: 0, world: { modules: { sendling: true } } },
  G,
  RH,
  onRh: () => () => {},
  onTx: () => () => {},
  rhAct: (facet, fn, args, o) => sendAs(facet, fn, args, o),
  rhJoined: () => true,
  needJoin: () => h("p", "join first"),
  rhBar: () => h("div.rh-bar"),
  fold: (...a) => h("div.fold", ...a.slice(3)),
  parseUnits: (v) => BigInt(v),
});
real("meta/sendlings/data.js");

const pageModule = await import(clientUrl("game/play/sendling.js").replace(/$/, "?real"));
const page = pageModule.default;
page.play(h("main"), { go() {} });
const press = (v) => v.run();
const inputNamed = (root, label) => find(root, (e) => e.tagName === "INPUT" && e.attrs["aria-label"] === label)[0];
const mine = stationNamed("Your Sendlings");
const one = stationNamed("The Sendling");
const desk = stationNamed("Batches");
await mine.opts.children.find((c) => c.draw).redraw(); // picks the active Sendling, SL(5)
await one.opts.children.find((c) => c.draw).redraw();
const nameIt = () => verbsIn(one, "Name it")[0];
const nameBox = () => inputNamed(one, "Name");
const reset = () => {
  world.views.clear();
  world.calls.length = 0;
  world.sent.length = 0;
  world.owner = true;
};
const asked = (key) => world.calls.filter((c) => c.key === key);

test("naming preflight (T16): a name your own moderator wallet cleared is refused before the move, as the chain will", async () => {
  reset();
  // the old caller-blind view sees nothing against it (not taken, not blocked); the caller-aware one says why 4
  world.views.set("SendlingRulesViewFacet.sendlingNameAvailable", () => true);
  world.views.set("SendlingRulesViewFacet.sendlingNameAvailableFor", () => [false, 4n]);
  nameBox().value = "Rocket Pup";
  await assert.rejects(press(nameIt()), /A moderator wallet of your Send ID cleared “Rocket Pup”: your Send ID never takes it/);
  assert.equal(world.sent.length, 0, "no move sent for the chain to refuse");
  const [ask] = asked("SendlingRulesViewFacet.sendlingNameAvailableFor");
  assert.deepEqual(ask.args, ["Rocket Pup", 7n, SL(5)], "asked for this Send ID and this Sendling");
});

test("naming preflight (T15/T16): a name held for the Sendling a moderator cleared it from is refused, naming that Sendling", async () => {
  reset();
  world.views.set("SendlingRulesViewFacet.sendlingNameAvailable", () => false);
  world.views.set("SendlingRulesViewFacet.sendlingNameAvailableFor", () => [false, 5n]);
  world.views.set("SendlingRulesViewFacet.sendlingNameHeldFor", ([key]) => (key === keyOf("Rocket Pup") ? SL(9) : 0n));
  nameBox().value = "ROCKET PUP";
  await assert.rejects(press(nameIt()), /“ROCKET PUP” went back to the Sendling a moderator cleared it from \(Sendling #9\): only that Sendling may take it/);
  assert.equal(world.sent.length, 0);
  for (const [why, text] of [
    [2n, /cleared by the owner and stays blocked: only the owner lifts that block/],
    [3n, /cleared by a moderator and stays blocked until the owner or a moderator lifts it; then it goes back to Sendling #9, the one it was cleared from/],
    [6n, /is another Sendling's name/],
  ]) {
    world.views.set("SendlingRulesViewFacet.sendlingNameAvailableFor", () => [false, why]);
    await assert.rejects(press(nameIt()), text);
  }
  assert.equal(world.sent.length, 0);
});

test("naming preflight (T16): a name the chain says this Sendling may take is sent", async () => {
  reset();
  world.views.set("SendlingRulesViewFacet.sendlingNameAvailableFor", () => [true, 0n]);
  nameBox().value = "Moon Dog";
  await press(nameIt());
  assert.deepEqual(world.sent.map((s) => [s.facet, s.fn, s.args]), [["SendlingCareFacet", "sendlingName", [SL(5), "Moon Dog"]]]);
});

test("lift a name block (T16): the owner's block is refused for anyone but the owner before the move, and the owner lifts it", async () => {
  reset();
  const lift = verbsIn(desk, "Lift a name block")[0];
  inputNamed(desk, "Cleared name").value = "Send Team";
  world.views.set("SendlingRulesViewFacet.sendlingNameBlockedBy", ([key]) => (key === keyOf("Send Team") ? [true, true] : [false, false]));
  world.owner = false; // a moderator
  await assert.rejects(press(lift), /The owner blocked “Send Team”: only the owner lifts that block/);
  assert.equal(world.sent.length, 0, "no move the chain refuses with SendlingOwnersBlock");
  world.owner = true;
  await press(lift);
  assert.deepEqual(world.sent.map((s) => [s.fn, s.args]), [["sendlingAdminLiftName", [keyOf("Send Team")]]]);
  // a moderator's block: a moderator lifts it
  world.sent.length = 0;
  world.owner = false;
  world.views.set("SendlingRulesViewFacet.sendlingNameBlockedBy", () => [true, false]);
  await press(lift);
  assert.equal(world.sent.length, 1);
  // nothing blocked: nothing to lift
  world.sent.length = 0;
  world.views.set("SendlingRulesViewFacet.sendlingNameBlockedBy", () => [false, false]);
  await assert.rejects(press(lift), /is not blocked/);
  assert.equal(world.sent.length, 0);
});

// U26 (round 5): T16 made this read answer in sentences (whose block, which Sendling gets the name back), but the only
// place the answer showed was the verb's float: one nowrap line in the display font that fades in about a second, so at
// 390px (and often at 1280px) a 45-90 character answer ran off both edges. Now the station's result line, which wraps,
// carries the sentence, and the float a word.
const FLOAT_MAX = 17; // "moderator's block": the longest word the float may carry
test("is a name blocked? (T16, U26): the station's result line says whose block it is and which Sendling gets the name back; the float says a word", async () => {
  reset();
  const look = verbsIn(desk, "Is a name blocked?")[0];
  inputNamed(desk, "Cleared name").value = "Rocket Pup";
  const out = find(desk, (e) => e.classList.contains("pl-sl-name-out"))[0];
  assert.ok(out, "the station has a result line for the name tools");
  const answer = async (blocked, byOwner, held) => {
    world.views.set("SendlingRulesViewFacet.sendlingNameBlockedBy", () => [blocked, byOwner]);
    world.views.set("SendlingRulesViewFacet.sendlingNameHeldFor", () => held);
    const word = await press(look);
    const floated = look.o.float(word);
    assert.ok(floated.length <= FLOAT_MAX, `the float carries a word, not a sentence: “${floated}”`);
    return [floated, out.textContent];
  };
  assert.deepEqual(await answer(true, true, 0n), ["owner's block", "“Rocket Pup”: blocked by the owner: only the owner lifts it; then the name is free for anyone but a Send ID whose moderator wallet once cleared it"]);
  assert.deepEqual(await answer(true, false, SL(9)), ["moderator's block", "“Rocket Pup”: blocked by a moderator: the owner or a moderator lifts it, and it goes back to Sendling #9, which alone may take it until the owner releases it"]);
  assert.deepEqual(await answer(true, false, 0n), ["moderator's block", "“Rocket Pup”: blocked by a moderator: the owner or a moderator lifts it"]);
  assert.deepEqual(await answer(false, false, SL(9)), ["held", "“Rocket Pup”: not blocked, but held for Sendling #9, the Sendling a moderator cleared it from: only it may take the name, until the owner releases it"]);
  assert.deepEqual(await answer(false, false, 0n), ["not blocked", "“Rocket Pup”: not blocked and held for no Sendling"]);
  // the result line names the name it answered for, so a later edit of the field can't make it read as another's
  inputNamed(desk, "Cleared name").value = "Moon Dog";
  assert.deepEqual(await answer(false, false, 0n), ["not blocked", "“Moon Dog”: not blocked and held for no Sendling"]);
  // every word the read can float fits the float's one line
  for (const args of [[true, true, 0n], [true, false, SL(9)], [true, false, 0n], [false, false, SL(9)], [false, false, 0n]]) {
    const [word, says] = pageModule.nameBlockAnswer(...args);
    assert.ok(word.length <= FLOAT_MAX && says.length > word.length, word);
  }
});

// U23 (round 5, owner decision: "the owner can release a moderator's hold"): before, nothing released a moderator's
// hold on a name short of its Sendling's Send-off, so the owner had no lever over a moderator who reserved names. The
// desk's 'Release a held name' sends sendlingAdminReleaseName(key) with the key the chain uses (A-Z lowered, hashed).
test("release a held name (U23): the owner releases the hold on the name typed, keyed as the chain keys it; nothing held or not the owner is refused before the move", async () => {
  reset();
  const release = verbsIn(desk, "Release a held name")[0];
  assert.ok(release, "the Owner's desk has the release");
  assert.deepEqual(release.o.fn, ["SendlingAdminFacet.sendlingAdminReleaseName", "SendlingRulesViewFacet.sendlingNameHeldFor"]);
  inputNamed(desk, "Cleared name").value = "ROCKET Pup";
  // nothing held: nothing to release
  world.views.set("SendlingRulesViewFacet.sendlingNameHeldFor", () => 0n);
  await assert.rejects(press(release), /“ROCKET Pup” is held for no Sendling: there is no hold to release/);
  assert.equal(world.sent.length, 0);
  // held, and a moderator (not the owner) presses it: refused before the move, as the chain would (NotContractOwner)
  world.views.set("SendlingRulesViewFacet.sendlingNameHeldFor", ([key]) => (key === keyOf("rocket pup") ? SL(9) : 0n));
  world.owner = false;
  await assert.rejects(press(release), /Only the owner releases a held name: “ROCKET Pup” stays held for Sendling #9/);
  assert.equal(world.sent.length, 0);
  // the owner: one release, of the chain's key for the name
  world.owner = true;
  await press(release);
  assert.deepEqual(world.sent.map((s) => [s.facet, s.fn, s.args]), [["SendlingAdminFacet", "sendlingAdminReleaseName", [keyOf("rocket pup")]]]);
  assert.match(find(desk, (e) => e.classList.contains("pl-sl-name-out"))[0].textContent, /“ROCKET Pup”: released from Sendling #9/);
  assert.equal(keyOf("ROCKET Pup"), keccak256(toUtf8Bytes("rocket pup")), "the key is the name with A-Z lowered, hashed (LibSendling.nameKey)");
  inputNamed(desk, "Cleared name").value = "";
  await assert.rejects(press(release), /Type the held name to release/);
  assert.match(release.tip, /the owner only, from the owner's wallet \(a moderator can't\)/);
  assert.match(release.tip, /except a Send ID whose moderator wallet cleared it, which never takes it/);
});

test("admin copy (T16): Clear a name and Lift a name block say the round-3 and round-4 rules", () => {
  const clearTip = verbsIn(desk, "Clear a name")[0].tip;
  const liftTip = verbsIn(desk, "Lift a name block")[0].tip;
  assert.match(clearTip, /The owner's block only the owner lifts, and the name is then free for anyone/);
  assert.match(clearTip, /A moderator's block the owner or any moderator lifts, and the name then goes back to the Sendling it was cleared from: only that Sendling may take it again \(whoever holds it\), until the owner releases it/);
  assert.match(clearTip, /A Send ID whose moderator wallet cleared a name never takes it for any other Sendling/);
  assert.match(liftTip, /the owner lifts any block and a moderator only a moderator's \(the chain refuses a moderator the owner's block: SendlingOwnersBlock\)/);
  assert.match(liftTip, /A moderator's, lifted, gives it back to the Sendling it was cleared from: only that Sendling may take it again \(whoever holds it\), until it does, is sent off or the owner releases it/);
  assert.match(liftTip, /A Send ID whose moderator wallet cleared the name never takes it for any other Sendling/);
  for (const tip of [clearTip, liftTip]) assert.doesNotMatch(tip, /may be taken again\.|until the owner or a moderator lifts it\./, "not the old rule");
  assert.match(nameIt().tip, /a name a moderator cleared, once lifted, only for the Sendling it was cleared from \(whoever holds it now\), until the owner releases it; and never one a moderator wallet of your Send ID cleared, for any other Sendling/);
});

test("Sendlings panel (T16): the panel's naming preflight asks for this Send ID and this Sendling, and says why not", async () => {
  reset();
  const C = await import(realUrl("meta/sendlings/chain.js"));
  world.views.set("SendlingRulesViewFacet.sendlingNameAvailableFor", (args) => (args[1] === 7n ? [false, 4n] : [true, 0n]));
  assert.deepEqual(await C.nameAvailableFor("Rocket Pup", SL(5)), [false, 4n]);
  assert.deepEqual(asked("SendlingRulesViewFacet.sendlingNameAvailableFor").map((c) => c.args), [["Rocket Pup", 7n, SL(5)]]);
  const panel = src("meta", "sendlings", "panel.js");
  assert.match(panel, /const \[free, why\] = await C\.nameAvailableFor\(name, cur\.id\)\.catch\(\(\) => \[false, 255\]\);\s*if \(!free\) return say\(nameRefusal\(why, name, \[3, 4, 5\]\.includes\(Number\(why\)\) \? await C\.nameHeldFor\(name\)\.catch\(\(\) => 0n\) : 0n\)\);/);
  assert.doesNotMatch(panel, /C\.nameAvailable\(name\)/, "not the caller-blind view");
});

// V22 (round 6): after the owner's release (or a take-back, or a Send-off) nothing holds the name, but why 4 still said
// "only the Sendling it was cleared from gets it back" and why 3 "then it goes back to the Sendling it was cleared from";
// and why 4 for another Sendling of a Send ID that holds the held one said "never takes it". The refusals now read the
// hold (sendlingNameHeldFor) for why 3, 4 and 5 and name it only when there is one.
test("naming refusals (V22): why 3 and 4 name the hold only while there is one; after a release they promise none", async () => {
  reset();
  nameBox().value = "Rocket Pup";
  const refusal = async (why, held) => {
    world.views.set("SendlingRulesViewFacet.sendlingNameAvailableFor", () => [false, why]);
    world.views.set("SendlingRulesViewFacet.sendlingNameHeldFor", ([key]) => (key === keyOf("Rocket Pup") ? held : 0n));
    const e = await press(nameIt()).then(() => null, (x) => x);
    assert.ok(e, "refused before the move");
    return e.message;
  };
  // released (or taken back, or its Sendling sent off): no Sendling gets it back
  const released4 = await refusal(4n, 0n);
  assert.match(released4, /A moderator wallet of your Send ID cleared “Rocket Pup”: your Send ID never takes it, even once the block is lifted\./);
  assert.doesNotMatch(released4, /gets it back|goes back|held for/);
  const released3 = await refusal(3n, 0n);
  assert.match(released3, /“Rocket Pup” was cleared by a moderator and stays blocked until the owner or a moderator lifts it\.$/);
  assert.doesNotMatch(released3, /goes back/);
  // still held (for Sendling #9): why 4 says the hold is that Sendling's, and the bar is for any other Sendling
  const held4 = await refusal(4n, SL(9));
  assert.match(held4, /cleared “Rocket Pup”: it is held for Sendling #9, the one it was cleared from, and your Send ID never takes it for any other Sendling\./);
  assert.match(await refusal(3n, SL(9)), /then it goes back to Sendling #9, the one it was cleared from\./);
  assert.equal(world.sent.length, 0);
  // the hold is asked for the refusals that name it (3, 4, 5), not for the others
  world.calls.length = 0;
  await refusal(6n, SL(9));
  assert.equal(asked("SendlingRulesViewFacet.sendlingNameHeldFor").length, 0);
  // the panel's preflight says the same (data.js nameRefusal, one copy for both)
  const { nameRefusal } = await import(realUrl("meta/sendlings/data.js"));
  assert.equal(nameRefusal(4n, "Rocket Pup", 0n), released4.replace(/^.*?(A moderator wallet)/, "$1"));
});

// V23 (round 6): "Clear a name" moves a block but left the desk's "Is a name blocked?" line as it was, though Lift and
// Release clear it because an earlier answer is stale once a block moves.
test("clear a name (V23): the desk's result line is cleared, as Lift and Release clear it", async () => {
  reset();
  const look = verbsIn(desk, "Is a name blocked?")[0];
  const clearName = verbsIn(desk, "Clear a name")[0];
  const out = find(desk, (e) => e.classList.contains("pl-sl-name-out"))[0];
  inputNamed(desk, "Cleared name").value = "Rocket Pup";
  world.views.set("SendlingRulesViewFacet.sendlingNameBlockedBy", () => [false, false]);
  world.views.set("SendlingRulesViewFacet.sendlingNameHeldFor", () => 0n);
  await press(look);
  assert.match(out.textContent, /“Rocket Pup”: not blocked and held for no Sendling/);
  inputNamed(desk, "Batch").value = "12";
  await press(clearName);
  assert.deepEqual(world.sent.map((x) => x.fn), ["sendlingAdminClearName"]);
  assert.equal(out.textContent, "", "no stale answer once the block moved");
});
