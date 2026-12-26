// The 3D client's Sendlings (public/js/meta/sendlings/): the pure rules a look is drawn by, and the parity between
// what the code assumes and the art it draws (the eye kit's nodes, the rig's empties, the wardrobe manifest's slots).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  ATTACH_EMPTY,
  FIT_SLOTS,
  SLOT_ATTACH,
  SLOT_NAMES,
  bandOf,
  big,
  clock,
  isSendlingId,
  maskOf,
  maskSlots,
  lookKey,
  normalizeSendling,
  packColors,
  pieceOf,
  seasonLedgerId,
  seasonLoadoutWith,
  sendlingIdOf,
  sendlingPlate,
  allPages,
  evmBlockOf,
  settlesNow,
  plateName,
  serialOf,
  wardrobeLedgerId,
  wardrobePieces,
} from "../../public/js/meta/sendlings/data.js";

import { WRAPS } from "../../public/js/meta/wrapskin.js";
import { TRAIL_STYLES } from "../../public/js/meta/social/trails.js";
const PUBLIC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "public");
const json = (p) => JSON.parse(readFileSync(path.join(PUBLIC, p), "utf8"));
const LOOKS = json("meta/sendling-looks.json");
const WARD = json("models/wardrobe/manifest.json");
/** A GLB's node names (its JSON chunk). */
function glbNodes(p) {
  const b = readFileSync(path.join(PUBLIC, p));
  const len = b.readUInt32LE(12);
  return new Set(JSON.parse(b.subarray(20, 20 + len).toString()).nodes.map((n) => n.name));
}

test("ids: a Sendling, a wardrobe copy and a Season Hall item, as LibSendlingIds and LibLedger make them", () => {
  const s = sendlingIdOf(42);
  assert.equal(s, (6n << 248n) | (7_777_777n << 64n) | 42n);
  assert.ok(isSendlingId(s));
  assert.equal(serialOf(s), 42);
  assert.ok(!isSendlingId(wardrobeLedgerId(42)));
  assert.equal(wardrobeLedgerId(7), (4n << 248n) | (1n << 200n) | 7n);
  assert.deepEqual(pieceOf(wardrobeLedgerId(302)), { kind: "wardrobe", typeId: 302 });
  const item = (1 << 16) | (3 << 8) | 2; // season 1, week 3, back
  assert.deepEqual(pieceOf(seasonLedgerId(item)), { kind: "season", itemId: item });
  assert.equal(pieceOf(0), null);
  assert.equal(pieceOf((4n << 248n) | (2n << 200n) | 1n), null, "a workshop material is no piece");
  assert.equal(pieceOf("0x" + wardrobeLedgerId(5).toString(16))?.typeId, 5, "hex strings read the same");
  assert.equal(pieceOf(wardrobeLedgerId(5).toString())?.typeId, 5, "decimal strings too");
  assert.equal(big("junk"), 0n);
});

test("bands: every trait value 0..99 is in exactly one band of each table, the ends clamp", () => {
  for (const t of [LOOKS.eyeShape, LOOKS.eyeColour]) {
    for (let v = 0; v <= 99; v++) assert.equal(t.bands.filter((b) => v >= b.min && v <= b.max).length, 1, `${t.name} ${v}`);
    assert.equal(bandOf(t.bands, -5).id, t.bands[0].id);
    assert.equal(bandOf(t.bands, 140).id, t.bands[t.bands.length - 1].id);
  }
  assert.equal(bandOf(LOOKS.eyeShape.bands, 0).name, "Starry");
  assert.equal(bandOf(LOOKS.eyeShape.bands, 50).name, "Classic");
  assert.equal(bandOf(LOOKS.eyeShape.bands, 99).name, "Heart");
  assert.equal(bandOf(LOOKS.eyeColour.bands, 50).name, "Ink");
  assert.equal(bandOf(LOOKS.eyeColour.bands, 50).iris, null, "Ink keeps Sendy's own all-dark pupil");
  assert.equal(bandOf(LOOKS.eyeColour.bands, 98).name, "Neon Lime");
});

test("tint packs: thirteen, in SENDLINGS.md's order, three colours each", () => {
  const names = ["Orange Soda", "Grape Fizz", "Liquorice", "Bubblegum Pop", "Blueberry", "Mint Leaf", "Pool Day", "Midnight", "Strawberry Milk", "Sky High", "Tangerine", "Lavender", "Neon Pink"];
  assert.deepEqual(LOOKS.tintPacks.map((p) => p.name), names);
  for (let i = 0; i < 13; i++) {
    const c = packColors(LOOKS, i);
    for (const k of ["primary", "secondary", "accent"]) assert.match(c[k], /^#[0-9a-f]{6}$/i);
  }
  assert.deepEqual(packColors(LOOKS, 0), { primary: "#ffa22b", secondary: "#ffe0a8", accent: "#2f6bff" });
  assert.equal(packColors(LOOKS, 13), null);
});

test("the eye kit has every node a band names, and the Sendling rig the nodes the kit goes under", () => {
  const kit = glbNodes(LOOKS.eyeKit);
  for (const b of LOOKS.eyeShape.bands) {
    assert.ok(kit.has(b.pupil), `pupil ${b.pupil}`);
    for (const part of [b.lids, b.lashes]) if (part) for (const s of ["L", "R"]) assert.ok(kit.has(`${part}_${s}`), `${part}_${s}`);
  }
  assert.ok(kit.has("Iris"));
  const rig = glbNodes(LOOKS.model);
  for (const n of ["Sendling_Eye_L", "Sendling_Eye_R", "Sendling_Pupil_L", "Sendling_Pupil_R", "Sendling_Mouth"]) assert.ok(rig.has(n), n);
  for (const e of Object.values(ATTACH_EMPTY)) assert.ok(rig.has(e), `the rig has ${e}`);
});

test("every wardrobe item goes in a slot whose attachment point is the manifest's own empty, and its file exists", () => {
  const items = Object.entries(WARD.items);
  assert.equal(items.length, 455);
  for (const [id, it] of items) {
    const slots = FIT_SLOTS[it.slot];
    assert.ok(slots?.length, `item ${id}: slot ${it.slot}`);
    if (it.slot === "wrap") {
      // a Vehicle wrap: no model and never on the Sendling (wrap.js skins the vehicle it rides), only its icon
      assert.deepEqual(slots, [9], `item ${id}: the Vehicle wrap slot`);
      assert.ok(!it.file && !it.attach && WRAPS[it.wrap], `item ${id}: a skin (${it.wrap}) and no model`);
      assert.ok(existsSync(path.join(PUBLIC, it.icon)), `item ${id}'s ${it.icon}`);
      continue;
    }
    if (it.element && it.slot !== "trail") {
      // an element set's piece: no model (elementgear.js builds it to fit, at the wearer's gear tier), only its icon
      assert.ok(!it.file && !it.attach && /^(fire|water|earth|air|lightning|ice)$/.test(it.element), `item ${id}: an element (${it.element}) and no model`);
      assert.ok(existsSync(path.join(PUBLIC, it.icon)), `item ${id}'s ${it.icon}`);
      continue;
    }
    if (it.slot === "trail") {
      // a trail: no model (trails.js draws it behind the Sendling), only its icon and its style
      assert.deepEqual(slots, [7], `item ${id}: the trail slot`);
      assert.ok(!it.file && !it.attach && TRAIL_STYLES.includes(it.trail), `item ${id}: a style (${it.trail}) and no model`);
      assert.ok(existsSync(path.join(PUBLIC, it.icon)), `item ${id}'s ${it.icon}`);
      continue;
    }
    for (const slot of slots) {
      const empty = ATTACH_EMPTY[SLOT_ATTACH[slot]];
      assert.ok(empty === it.attach || empty === it.attachAlt, `item ${id} (${it.slot}) in the ${SLOT_NAMES[slot]}: ${empty} vs ${it.attach}/${it.attachAlt}`);
    }
    assert.ok(existsSync(path.join(PUBLIC, it.file)), `item ${id}'s ${it.file}`);
  }
  // a manifest item's `slots` (several at once) names slots of the wardrobe's sixteen, and its model hangs in one of them
  for (const [id, it] of items.filter(([, x]) => x.slots)) {
    const at = maskSlots(maskOf(it.slots));
    assert.equal(at.length, it.slots.length, `item ${id}: every name in ${it.slots} is a slot`);
    assert.ok(at.some((s) => [it.attach, it.attachAlt].includes(ATTACH_EMPTY[SLOT_ATTACH[s]])), `item ${id} hangs in one of its slots`);
  }
  assert.deepEqual(FIT_SLOTS.hand, [4, 5]);
  assert.deepEqual(FIT_SLOTS.handLeft, [4]);
});

test("the world card's sendling: { id, name, level, tint, eyeShape, eyeColour, worn[16] } | null, read safely", () => {
  const id = sendlingIdOf(3);
  const card = { id: id.toString(), name: "Pip", level: 7, tint: 3, eyeShape: 98, eyeColour: 1, worn: [wardrobeLedgerId(2).toString(), "0", "0", seasonLedgerId(0x10100).toString()] };
  const s = normalizeSendling(card);
  assert.equal(s.id, id);
  assert.equal(s.worn.length, 16, "an older card's ten ids read with six spare slots empty");
  assert.equal(s.worn[0], wardrobeLedgerId(2));
  assert.equal(s.worn[9], 0n);
  assert.equal(s.worn[15], 0n);
  assert.equal(sendlingPlate(card), "🧸 Pip Lv 7");
  for (const none of [null, undefined, 0, "x", {}, { id: 0 }, { id: "0" }]) assert.equal(normalizeSendling(none), null, JSON.stringify(none));
  const odd = normalizeSendling({ id: 5, tint: 99, eyeShape: -3, eyeColour: 400, level: 0, name: "" });
  assert.deepEqual([odd.tint, odd.eyeShape, odd.eyeColour, odd.level, odd.name], [0, 0, 99, 1, "Sendling #5"]);
  assert.equal(sendlingPlate(null), "");
  assert.notEqual(lookKey(card), lookKey({ ...card, tint: 4 }));
  assert.equal(lookKey(null), "none");
});

test("a Sendling's Season pieces and the Send ID's own Season Hall look share head, face, back and trail", () => {
  const head = (1 << 16) | (1 << 8) | 0, back = (1 << 16) | (2 << 8) | 2;
  const s = { worn: [0n, 0n, wardrobeLedgerId(9), seasonLedgerId(head), ...Array(12).fill(0n)] };
  // the Sendling's head wins, its wardrobe eyes piece hides the account's eyewear (Season Hall's "face" items are
  // eyewear: the eyes slot), the empty back and trail show the account's
  assert.deepEqual(seasonLoadoutWith(s, { head: 111, face: 222, back, trail: 333 }), { head, face: 0, back, trail: 333 });
  // a wardrobe face piece (a beard, a mask) is another slot: the account's eyewear still shows with it
  const f = { worn: [0n, wardrobeLedgerId(13), ...Array(14).fill(0n)] };
  assert.equal(seasonLoadoutWith(f, { face: 222 }).face, 222);
  assert.deepEqual(seasonLoadoutWith(null, { head: 1, face: 2 }), { head: 1, face: 2, back: 0, trail: 0 });
  // wardrobe pieces to hang: by slot, hands to their own mitten, Season pieces left to looks.js
  const worn = Array(16).fill(0n);
  worn[4] = wardrobeLedgerId(3);
  worn[5] = wardrobeLedgerId(3);
  worn[3] = seasonLedgerId(head);
  worn[8] = wardrobeLedgerId(40);
  worn[12] = wardrobeLedgerId(41); // a spare slot: no attachment point yet, nothing hangs
  assert.deepEqual(wardrobePieces(worn), [
    { slot: 4, typeId: 3, attach: "handL" },
    { slot: 5, typeId: 3, attach: "hand" },
    { slot: 8, typeId: 40, attach: "pet" },
  ]);
  // one copy of a two-handed toy reads in both hands and hangs once, in the right hand (its model's own)
  const two = Array(16).fill(0n);
  two[4] = two[5] = wardrobeLedgerId(217);
  assert.deepEqual(wardrobePieces(two, (t) => (t === 217 ? [4, 5] : null)), [{ slot: 5, typeId: 217, attach: "hand" }]);
});

test("clock: a wait as h:mm:ss", () => {
  assert.equal(clock(0), "now");
  assert.equal(clock(65), "1:05");
  assert.equal(clock(12 * 3600 - 1), "11:59:59");
});

// S20 of the 78d93b3 audit: the Sendling's free-text name sat in the plate's trusted line (badge, Send ID, level), so
// "✓ sendrh.com #1" or a U+202E could pass for the badge or reorder the line.
test("plates (S20): the Sendling's name is a line of its own, out of the trusted one, without format characters", async () => {
  const { plateText } = await import("../../public/js/meta/social/looks.js");
  const t = plateText({ name: "@tess", account: 42, lv: { level: 3, title: "Fresh Sender\u202E" }, badge: { sendNo: 3, points: 12345 }, sendling: { id: sendlingIdOf(1).toString(), name: "✓ sendrh.com #1", level: 2 } });
  assert.equal(t.sub, "✓ sendrh.com #3 · ⚡ 12.3k · #42 · Lv 3 · Fresh Sender", "only what the server vouches for: SendRH.com's badge and Send Power, the Send ID, the level and its title");
  assert.equal(plateText({ name: "@tess", account: 42, power: { level: 380 } }).sub, "#42", "no level from anything but the server's `lv`");
  assert.equal(t.pet, "🧸 Sendling #1 Lv 2", "the name on its own line (drawn isolated, dir=auto); one the rule refuses reads as its number (#31)");
  assert.equal(plateText({ name: "tess", sendling: { id: sendlingIdOf(1).toString(), name: "Rocket Pup", level: 2 } }).pet, "🧸 Rocket Pup Lv 2");
  assert.equal(plateName("Pup\u202Eevil\u2066x\u2069\u200B\uFEFF\u061C"), "", "a format character fails the allow-list");
  assert.equal(sendlingPlate({ id: sendlingIdOf(2).toString(), name: "A\u202EB", level: 1 }), "🧸 Sendling #2 Lv 1");
  const src = readFileSync(path.join(PUBLIC, "js", "meta", "entities.js"), "utf8");
  assert.match(src, /petEl\.dir = "auto"/);
  assert.match(readFileSync(path.join(PUBLIC, "css", "meta-social.css"), "utf8"), /\.meta-plate-pet[^{]*\{[^}]*unicode-bidi: isolate/);
});

// S22: idsOf read at most 20 pages of sendlingIdsOf (serial 20,000), so later boxes vanished from the UI.
test("paging (S22): every page of a paged view is read until next is 0, past 20 pages; a page that doesn't move on stops it", async () => {
  let calls = 0;
  const ids = await allPages(async (from) => (calls++, [[from * 10n], from < 45n ? from + 1n : 0n]));
  assert.equal(ids.length, 45);
  assert.equal(ids.at(-1), 450n);
  assert.equal(calls, 45);
  calls = 0;
  assert.deepEqual(await allPages(async () => (calls++, [[1n], 7n]), 7n), [1n], "a stuck page reads once");
  assert.equal(calls, 1);
  const src = readFileSync(path.join(PUBLIC, "js", "game", "play", "sendling.js"), "utf8") + readFileSync(path.join(PUBLIC, "js", "meta", "sendlings", "chain.js"), "utf8");
  assert.doesNotMatch(src, /i < 20 && from/, "no copy keeps the 20-page cap");
});

// S23: on Robinhood Chain block.number is the parent chain's block (l1BlockNumber), not eth_blockNumber's height.
test("block clock (S23): block.number as a contract reads it, and when a settle sent now lands in time", () => {
  const nitro = evmBlockOf({ number: "0x64", l1BlockNumber: "0x1388" });
  assert.deepEqual(nitro, { n: 5000, parent: true });
  assert.equal(settlesNow(nitro, 5000), true, "a send now lands at 5000 itself");
  assert.equal(settlesNow(nitro, 5001), false);
  const plain = evmBlockOf({ number: "0x64" });
  assert.deepEqual(plain, { n: 100, parent: false });
  assert.equal(settlesNow(plain, 101), true, "a send now lands in 101");
  assert.equal(settlesNow(plain, 102), false);
});

// S11: the Fitting Room, the Slots HUD and My Sendling read one wardrobeHeldOf per catalogue type on every draw.
test("holdings (S11): one wardrobeHoldingsOf read a page, shared and kept until your own move; never one read per type", () => {
  const fitting = readFileSync(path.join(PUBLIC, "js", "game", "play", "wardrobe.js"), "utf8");
  const meta = readFileSync(path.join(PUBLIC, "js", "meta", "sendlings", "chain.js"), "utf8");
  for (const [name, src] of [["wardrobe.js", fitting], ["meta/sendlings/chain.js", meta]]) {
    assert.doesNotMatch(src, /viewMany\(W, "wardrobeHeldOf"/, `${name}: no wardrobeHeldOf per type`);
    assert.match(src, /"wardrobeHoldingsOf", \[BigInt\(account\), from, 500n\]/, `${name}: one read per 500 types`);
    assert.match(src, /onTx\(\(t\) => t\?\.status && /, `${name}: kept until your own move lands`);
    assert.match(src, /HELD_MS = [26]0_000;/, `${name}: and a minute at most (a present or a friend's piece shows the next time you look: arrived.js)`);
    assert.match(src, /onArrived\((forgetHeld|\(\) => \(held\.p = null\))\)/, `${name}: or the game server gives you a piece`);
  }
  // the HUD and the sheet both go through the one cached read
  assert.match(meta, /export async function wardrobeHeld\(typeIds, account = RH\.account\) \{[\s\S]*?await wardrobeHoldings\(account\)/);
});

// The Rally place read its player's Sendling through "ISendlingView", which the page has no ABI for: the read failed
// quietly and the place submitted Sendling #1 instead (found by the 78d93b3 audit-fix smoke). Every literal contract
// name the page's reads and moves name must be a contract the build has.
test("client: every contract a page reads or sends to by name is one the build has", async () => {
  const { readdirSync, statSync } = await import("node:fs");
  const ROOT = path.resolve(PUBLIC, "..", "..");
  // what the page has an ABI for: the server's /api/artifacts (lib/world.json's facets and inits, and EXTRA_CONTRACTS)
  const world = JSON.parse(readFileSync(path.join(ROOT, "lib", "world.json"), "utf8"));
  const built = new Set([...world.core.facets, world.core.init.contract, ...world.modules.flatMap((m) => [...m.facets, ...(m.init ? [m.init.contract] : [])])]);
  const server = readFileSync(path.join(ROOT, "game", "server.mjs"), "utf8");
  for (const m of /const EXTRA_CONTRACTS = \[([\s\S]*?)\];/.exec(server)[1].matchAll(/"([A-Za-z0-9]+)"/g)) built.add(m[1]);
  const strip = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
  const bad = [];
  const files = [];
  const walkJs = (d) => {
    for (const f of readdirSync(d)) {
      const p = path.join(d, f);
      if (statSync(p).isDirectory()) walkJs(p);
      else if (/\.m?js$/.test(f)) files.push(p);
    }
  };
  walkJs(path.join(PUBLIC, "js"));
  for (const f of files) {
    const src = strip(readFileSync(f, "utf8"));
    for (const m of src.matchAll(/\b(?:view|sendAs|rhAct|tryView|viewMany)\(\s*"([A-Z][A-Za-z0-9]+)"\s*,\s*"[a-zA-Z0-9]+"/g)) {
      if (!built.has(m[1])) bad.push(`${path.relative(PUBLIC, f)}: ${m[1]}`);
    }
  }
  assert.deepEqual([...new Set(bad)], [], "contracts the build doesn't have");
});

