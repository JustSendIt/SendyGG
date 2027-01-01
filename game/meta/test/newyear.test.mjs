// The New Year Hunt (meta/newyear.json, meta/presents.mjs, meta/wearables.mjs; the page's half: public/js/meta/newyear.js
// and the front page's card, public/js/engine/newyear.js): its 14 spots can be walked to, it takes over from Sendmas the
// second that hunt ends, nobody learns a day's spot before its day, and the 14th piece brings the 2027 Firework Wings.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildSpiral } from "../../public/js/meta/layout-spiral.js";
import { bodyGap, locationsOf } from "../../tools/universe-twins.mjs";
import { ground, walkGrid } from "../../tools/walk-grid.mjs";
import { createPresents } from "../presents.mjs";
import { NEWYEAR, SENDMAS, createWearables } from "../wearables.mjs";
import { GIFTS } from "../../../lib/seeds/wearables.ts";
import { CATALOGUE } from "../../../lib/seeds/wardrobe.ts";
import { JANUARY_ENDS, NEW_YEAR, newYearNear, newYearOut, toCome } from "../../public/js/engine/holidays.js";
import { WINDOW } from "../../public/js/meta/fireworks/show.js";
import { unseenYet } from "../../public/js/meta/sendmas.js";
import { SOURCES } from "../../public/js/meta/sendlings/wardrobe-filter.js";
import { GUIDE } from "../../public/js/engine/about-content.js";

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => JSON.parse(readFileSync(path.join(GAME, rel), "utf8"));
const doc = read("meta/newyear.json"), xmas = read("meta/presents.json"), tw = read("public/meta/universe-twins.json"), sky = read("public/meta/sky.json");
const uni = buildSpiral(read("public/meta/universe3d.json"), locationsOf().LOCATIONS);
const START = Date.UTC(2027, 0, 1, 5), ENDS = Date.UTC(2027, 1, 1, 5), DAY = 86_400_000; // midnight Eastern
const outfit = CATALOGUE.fits.filter((t) => t.event === "newyear"), prize = CATALOGUE.fits.find((t) => t.event === "newyear-all");
const pieces = new Map(CATALOGUE.fits.filter((t) => t.event).map((t) => [t.id, { name: t.name, tier: t.tier }]));

test("the New Year Hunt: 14 days from midnight Eastern, a piece of the outfit each, and all of January to find them", () => {
  assert.equal(doc.id, "newyear-2027");
  assert.deepEqual([doc.open.start * 1000, Date.parse(doc.open.to)], [START, ENDS]);
  assert.equal(Date.parse(xmas.open.to), START, "the second Sendmas ends");
  assert.deepEqual(doc.spots.map((s) => s.day), Array.from({ length: 14 }, (_, i) => i + 1));
  for (const s of doc.spots) {
    assert.ok(s.hint.length > 20 && s.hint.length <= 130, `day ${s.day}'s hint fits its card: ${s.hint.length}`);
    assert.ok(!/…|\.\.\./.test(s.hint), `day ${s.day}'s hint is whole`);
  }
  assert.equal(new Set(doc.spots.map((s) => s.where)).size, 14, "a place of its own each");
  assert.deepEqual(outfit.map((t) => t.id), Array.from({ length: 14 }, (_, i) => 456 + i), "day n holds 455 + n");
  assert.ok(outfit.every((t) => t.forSale === false), "never in the shop");
  assert.deepEqual([prize.id, prize.slot, prize.tier, prize.maxSupply, prize.forSale], [470, "back", 4, 100, false]);
  // the chain's own times for it
  const sol = readFileSync(path.join(GAME, "../contracts/sendlings/libraries/LibPresents.sol"), "utf8");
  const num = (name) => Number(sol.match(new RegExp(`uint64 internal constant ${name} = ([0-9_]+);`))?.[1].replaceAll("_", ""));
  assert.deepEqual([num("NEW_YEAR_2027_START") * 1000, num("NEW_YEAR_2027_END") * 1000], [START, ENDS]);
});

test("the New Year Hunt on foot: on the ground, clear of walls, pads, portals and quirks, and walkable to", () => {
  const keep = [
    ...Object.entries(tw.pads ?? {}).map(([id, p]) => ({ what: `sky pad ${id}`, x: p[0], z: p[2], r: sky.pads.r + 1 })),
    ...Object.entries(tw.launch ?? {}).map(([id, l]) => ({ what: `${id}'s launch pad`, x: l.p[0], z: l.p[2], r: 5 })),
    ...uni.portals.filter((p) => !p.deck).map((p) => ({ what: `portal ${p.id}`, x: p.x, z: p.z, r: (p.r ?? 2.6) + 1 })),
    ...Object.entries(tw.hunt ?? {}).map(([k, h]) => ({ what: `the ${k} quirk`, x: h.x, z: h.z, r: 3 })),
    ...(tw.duck ?? []).map((h) => ({ what: `Quackers' ${h.region} hop`, x: h.x, z: h.z, r: 3 })),
  ];
  const walk = walkGrid(uni);
  for (const s of doc.spots) {
    const day = `day ${s.day} (${s.where}) at ${s.x}, ${s.z}`;
    assert.ok(ground(uni, s.x, s.z), `${day}: on the ground`);
    for (const p of uni.places.values()) assert.ok(bodyGap(p, s.x, s.z) >= 0.8, `${day}: inside ${p.name}'s walls`);
    assert.ok(Math.hypot(s.x - uni.palace.x, s.z - uni.palace.z) > uni.palace.tiers[0][0] + 1, `${day}: under the palace`);
    for (const k of keep) assert.ok(Math.hypot(k.x - s.x, k.z - s.z) >= k.r, `${day}: on ${k.what}`);
    for (const o of doc.spots) if (o.day !== s.day) assert.ok(Math.hypot(o.x - s.x, o.z - s.z) > 20, `${day}: next to day ${o.day}'s`);
    assert.ok(walk.reach(s.x, s.z, 2), `${day}: no way to walk up to it`);
  }
});

/** A chain with both hunts: Sendmas running, the New Year's set ahead. Its own clock lags `behind` ms (no block yet). */
function world({ behind = 0, ms = START - 3_600_000 } = {}) {
  const now = { ms }, opened = new Map(), got = new Set(), sent = [], told = [];
  let at = null;
  const H = [
    { hunt: 1n, start: BigInt(xmas.open.start), dayCount: 25n, pool: Array.from({ length: 25 }, (_, i) => BigInt(303 + i)) },
    { hunt: 2n, start: BigInt(doc.open.start), dayCount: 14n, pool: outfit.map((t) => BigInt(t.id)) },
  ].map((h) => ({ ...h, day: 0n, opened: 0n, openers: 0n }));
  const on = () => (now.ms - behind >= START ? H[1] : H[0]);
  const chain = {
    has: () => true,
    deployed: async () => true,
    async view(fn, a = []) {
      if (fn === "presentsHunt") return on();
      if (fn === "presentsHuntAt") return { v: H[Number(a[0]) - 1] ?? { hunt: 0n, start: 0n, dayCount: 0n, day: 0n, pool: [], opened: 0n, openers: 0n } };
      if (fn === "presentsOf") {
        const m = opened.get(`${on().hunt}:${Number(a[0])}`) ?? new Map();
        return { mask: BigInt([...m.keys()].reduce((v, d) => v | (1 << (d - 1)), 0)), got: Array.from({ length: Number(on().dayCount) }, (_, i) => BigInt(m.get(i + 1) ?? 0)) };
      }
      if (fn === "wearablesGifts") return BigInt(GIFTS.length);
      if (fn === "wearablesGiftOf") {
        const g = GIFTS[Number(a[0]) - 1];
        return { gift: { typeId: BigInt(g.typeId), start: 0n, end: 0n, given: 0n }, got: got.has(`${Number(a[0])}:${Number(a[1])}`) };
      }
      throw new Error(fn);
    },
    async send(fn, a) {
      const [account, x, y] = a.map(Number);
      sent.push([fn, account, x, y]);
      if (fn === "presentsOpen") {
        const k = `${on().hunt}:${account}`;
        if (!opened.has(k)) opened.set(k, new Map());
        opened.get(k).set(x, y);
      } else if (fn === "wearablesGive") got.add(`${x}:${account}`);
      return "0xhash";
    },
  };
  const P = createPresents({ chain, where: () => at, doc: xmas, more: [doc], pieces, clock: () => now.ms, random: () => 0, onOpen: (a) => W.sendmas(a) });
  const W = createWearables({ chain, pieces, presents: P, clock: () => now.ms, log: () => {} });
  W.attach({ toAccount: (a, m) => told.push([a, m]) });
  const stand = (day, off = 1) => {
    const s = doc.spots.find((x) => x.day === day);
    at = { region: "quarter", p: [s.x + off, s.y, s.z] };
  };
  return { now, P, W, stand, sent, told };
}
const settle = () => new Promise((r) => setTimeout(r, 5));

test("the New Year Hunt takes over from Sendmas on the stroke of midnight, and no spot is told before its day", async () => {
  const { now, P } = world({ behind: 20_000 });
  let h = await P.hunt();
  assert.deepEqual([P.idOf(h), P.dayNow(h), P.shown(h).length], ["sendmas-2026", 25, 25], "Sendmas to its last hour");
  const n = await P.next(h);
  assert.deepEqual([P.idOf(n), n.start * 1000, n.days, n.pool.length], ["newyear-2027", START, 14, 14], "the next one is announced");
  assert.ok(!JSON.stringify(n).includes(doc.spots[0].hint), "without a hint");
  // midnight: the chain's last block is still from the year before
  now.ms = START + 1500;
  h = await P.hunt();
  assert.deepEqual([P.idOf(h), P.dayNow(h)], ["newyear-2027", 1]);
  assert.deepEqual(P.shown(h).map((s) => [s.day, s.hint]), [[1, doc.spots[0].hint]], "day 1, and only day 1");
  assert.deepEqual(await P.mine(7), { mask: 0, got: [] }, "nobody has any of it yet");
  assert.equal(await P.next(h), null);
  now.ms = START + 3 * DAY + 5;
  h = await P.hunt(true);
  assert.deepEqual(P.shown(h).map((s) => s.day), [1, 2, 3, 4]);
  now.ms = START + 20 * DAY;
  h = await P.hunt(true);
  assert.deepEqual([P.dayNow(h), P.shown(h).length], [14, 14], "all 14 stay to be found");
  now.ms = ENDS - 1000;
  assert.equal(P.shown(h).length, 14, "to the last second of January");
  now.ms = ENDS;
  assert.deepEqual([P.dayNow(h), P.shown(h)], [15, []]);
});

test("the New Year Hunt: its day's piece for whoever stands by it, and the 2027 Firework Wings with the 14th", async () => {
  const { now, P, W, stand, sent, told } = world({ ms: START + 15 * DAY });
  stand(3, doc.reach + 4);
  await assert.rejects(P.open(7, 3), /walk right up/);
  const order = [3, 1, 2, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4]; // (any order, on any day)
  for (const d of order.slice(0, 13)) {
    stand(d);
    const r = await P.open(7, d);
    assert.deepEqual([r.typeId, r.name], [455 + d, pieces.get(455 + d).name], `day ${d}'s piece`);
  }
  await settle();
  let p = await W.sendmas(7);
  assert.deepEqual([p.id, p.giftId, p.typeId, p.count, p.of, p.done], [NEWYEAR.id, 15, 470, 13, 14, false]);
  assert.equal(p.ends, ENDS);
  assert.ok(!sent.some(([fn]) => fn === "wearablesGive"), "13 are not enough");
  stand(4);
  await P.open(7, 4);
  await settle();
  p = await W.sendmas(7);
  assert.ok(p.done);
  assert.deepEqual(sent.filter(([fn]) => fn === "wearablesGive").map((s) => s.slice(0, 3)), [["wearablesGive", 7, 15]], "the wings, once");
  assert.ok(told.some(([a, m]) => a === 7 && m.t === "gift" && m.newyear && m.gifts[0].typeId === 470), "and the player is told");
  await assert.rejects(P.open(7, 4), /already opened/);
  now.ms = ENDS;
  stand(1);
  await assert.rejects(P.open(8, 1), /over/);
});

test("gift 15 is the last one: the 2027 Firework Wings, earned, never given for coming back", async () => {
  assert.equal(GIFTS.length, 15);
  assert.equal(GIFTS[14].typeId, 470);
  assert.equal(GIFTS[SENDMAS.giftId - 1].typeId, SENDMAS.typeId, "the Sendmas Wrap keeps its place");
  const { W, sent } = world({ ms: START + DAY });
  await W.welcome?.(9);
  await settle();
  assert.ok(!sent.some(([fn, , g]) => fn === "wearablesGive" && g === 15));
});

test("the New Year's things come out the second Sendmas's go, everywhere at once", () => {
  assert.deepEqual([NEW_YEAR, JANUARY_ENDS], [START, ENDS]);
  assert.deepEqual([newYearOut(START - 1), newYearOut(START), newYearOut(ENDS - 1), newYearOut(ENDS)], [false, true, true, false]);
  assert.deepEqual([newYearNear(START - DAY - 1), newYearNear(START - DAY), newYearNear(ENDS)], [false, true, false], "the world sets them up a day before, out of sight");
  const src = (rel) => readFileSync(path.join(GAME, "public/js", rel), "utf8");
  // the front page: one card or the other, and the change on a page left open
  assert.match(src("engine/newyear.js"), /NEWYEAR = \{ start: NEW_YEAR, days: 14, ends: JANUARY_ENDS \}/);
  assert.match(src("engine/sendmas.js"), /to: NEW_YEAR, .*ends: NEW_YEAR \}/);
  const home = src("engine/home.js");
  assert.match(home, /newyearOn\(\) \? newyear\(.*\) : sendmasOn\(\) \? sendmas\(/, "its card stands where the Sendmas card stood");
  assert.match(home, /onOver: \(\) => turnOfTheYear\(\)/);
  // the world: Christmas's decorations and hunt end as the fireworks and the New Year Hunt begin
  assert.equal(Date.parse(xmas.decor.to), START, "the server's date for the decorations");
  assert.match(src("meta/xmas.js"), /now\(\) < NEW_YEAR\) Menu\.register\("presents"/);
  assert.equal(WINDOW.from, START);
  const fw = src("meta/fireworks/index.js"), reg = fw.indexOf('Menu.register("fireworks"');
  assert.ok(reg > fw.indexOf("function comeOut()") && reg < fw.indexOf("if (meta.newyear?.wish"), "their Menu entry and crate wait for it");
  assert.match(fw, /if \(open && !out\) comeOut\(\);/);
  // the Menu: the hunt of the season by the clock, and no fireworks before
  const menu = src("meta/menu.js");
  assert.match(menu, /HUNTS\[Date\.now\(\) < NEW_YEAR \? 0 : 1\]/);
  assert.match(menu, /\{ id: "fireworks", from: NEW_YEAR,/);
  assert.match(menu, /filter\(\(f\) => f && !toCome\(f\)\)/);
  // the wardrobe's filter, the shop's every-type list, the guide
  assert.equal(SOURCES.find((s) => s.id === "newyear").from, START);
  assert.deepEqual([455, 456, 470, 471].map((t) => unseenYet(t, START - 1)), [false, true, true, false]);
  assert.ok(!unseenYet(456, START));
  const guide = GUIDE.find((s) => s.id === "newyear");
  assert.ok(toCome(guide, START - 1) && !toCome(guide, START) && !toCome(GUIDE[0], 0));
});

test("the front page's card: every button says what it does", () => {
  const src = readFileSync(path.join(GAME, "public/js/engine/newyear.js"), "utf8");
  for (const m of src.matchAll(/h\("button\.[^"]*", \{([^}]*)\}/g)) assert.match(m[1], /"data-tip"/, m[0].slice(0, 80));
});
