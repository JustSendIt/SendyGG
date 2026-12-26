// A piece the game server gives you is in your wardrobe the moment you look (public/js/meta/sendlings/arrived.js). The
// owner, 2026-12-26: "presents that are received after the 25th don't show in the sendling's wardrobe to be put on".
// They were on the chain; the wardrobe went on showing the list it had read up to five minutes before.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { EMPTY, cleared, matches, prepare, sortItems } from "../../public/js/meta/sendlings/wardrobe-filter.js";

const HERE = path.dirname(fileURLToPath(import.meta.url)), JS = path.join(HERE, "..", "..", "public", "js");
const read = (f) => readFileSync(path.join(JS, f), "utf8");
const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, String(v)) };
const A = await import("../../public/js/meta/sendlings/arrived.js");
const DAY = 86_400_000, T = Date.UTC(2026, 11, 26, 17, 41);

test("arrivals: a piece lands, whatever keeps a list hears it, and it is new for three days, across reloads", async () => {
  const heard = [];
  const off = A.onArrived((account) => heard.push(account));
  const bad = A.onArrived(() => {
    throw new Error("one bad listener");
  });
  const err = console.error;
  console.error = () => {};
  A.pieceArrived(7, 324, T);
  A.pieceArrived(7, [321, 316], T + 60_000);
  A.pieceArrived(0, 321, T); // (a guest holds nothing)
  A.pieceArrived(7, [undefined, 0, null], T);
  console.error = err;
  bad();
  assert.deepEqual(heard, [7, 7]);
  assert.deepEqual(A.arrivals(7, T + DAY), { 316: { at: T + 60_000, seen: false }, 321: { at: T + 60_000, seen: false }, 324: { at: T, seen: false } });
  A.sawArrivals(7, [324, 999]);
  assert.equal(A.arrivals(7, T + DAY)[324].seen, true);
  assert.equal(A.arrivals(7, T + DAY)[316].seen, false);
  assert.deepEqual(A.arrivals(8, T), {}, "nobody else's");
  assert.deepEqual(A.arrivals(7, T + A.NEW_DAYS * DAY + 120_000), {}, "old news after that");
  const again = await import("../../public/js/meta/sendlings/arrived.js?reload");
  assert.equal(again.arrivals(7, T + DAY)[324].seen, true, "kept by the browser");
  off();
  A.pieceArrived(7, 303, T);
  assert.equal(heard.length, 2);
});

test("the wardrobe: new pieces come first in Newest, and filters left on from another day can't hide one", () => {
  // as wardrobe-view.js orders them: when it landed, else its number (a present's is lower than a map find's)
  const list = [{ name: "Summit Flag", order: 352 }, { name: "Old Hat", order: 12 }, { name: "Penguin Pal", order: T }, { name: "Hot Cocoa", order: T - 9000 }].map((x) => prepare({ slots: [3], ...x }));
  assert.deepEqual(sortItems(list, "new").map((x) => x.name), ["Penguin Pal", "Hot Cocoa", "Summit Flag", "Old Hat"]);
  const left = { ...EMPTY, slot: [0], sort: "new" };
  assert.ok(!matches(list[2], left) && matches(list[2], cleared(left)));
  const v = read("meta/sendlings/wardrobe-view.js");
  assert.match(v, /order: late\[x\.typeId\]\?\.at \?\? n\(x\.typeId\)/);
  assert.match(v, /if \(state\.slot == null && unseen\.some\(\(o\) => !WF\.matches\(WF\.prepare\(o\), state\.f\)\)\) state\.f = WF\.cleared\(state\.f\)/);
});

test("every way the game server gives a piece tells the page: presents, sunken chests, map finds, gifts", () => {
  const ways = { "meta/xmas.js": "meta/presents/open", "meta/sea/treasure.js": "meta/sunken/open", "meta/finds.js": "meta/wearables/find" };
  for (const [f, api] of Object.entries(ways)) {
    const src = read(f), at = src.indexOf(`rhApi("${api}"`);
    assert.ok(at > 0, `${f}: ${api}`);
    assert.match(src.slice(at, at + 160), /pieceArrived\(RH\.account, r\.typeId\)/, `${f}: as it lands`);
    assert.match(src, /dressWith\(r\.typeId\)/, `${f}: its button opens the wardrobe at the slot it goes on`);
    assert.match(src, /import \{ RH, /, f);
  }
  assert.match(read("meta/social/index.js"), /pieceArrived\(RH\.account, m\.gifts\.map\(\(g\) => g\?\.typeId\)\)/);
  assert.match(read("meta/sendlings/panel.js"), /onArrived\(\(\) => redraw\(\)\)/, "an open wardrobe draws it in");
  // and the server has no other: a new one belongs in the list above
  const sends = new Set();
  for (const f of ["presents", "sunken", "wearables"]) for (const m of readFileSync(path.join(HERE, "..", `${f}.mjs`), "utf8").matchAll(/chain\.send\("(\w+)"/g)) sends.add(m[1]);
  assert.deepEqual([...sends].sort(), ["presentsOpen", "sunkenOpen", "wearablesGive"]);
});
