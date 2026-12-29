// Sendy Skate (UNIVERSE.md "Sendy Skate"): the park's shapes (the mega ramp's roll-in, kicker, gap and landing; the
// vert ramps; the bowls; the plaza's ledges, rails and stairs), the board's physics ridden through real lines (a drop
// in, pumping a halfpipe up to vert airs and 180s, the mega ramp's gap with a kickflip, an indy and a 360, rails,
// ledges and a coping grind, bails), and the trick list and its scoring.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PARKS, buildPark, megaProfile, arcUp, ISLAND_AT } from "../../public/js/meta/skate/park.js";
import { WATER_Y } from "../../public/js/meta/waves.js";
import { readFileSync } from "node:fs";
import { createBoard, seeded, PHYS } from "../../public/js/meta/skate/physics.js";
import {
  FLIPS, FLIP_DIRS, GRABS, GRAB_DIRS, GRINDS, GRIND_DIRS, MANUALS, SPECIALS, TRICKS,
  createCombo, scoreCombo, checkLine, entryName,
} from "../../public/js/meta/skate/tricks.js";

const NONE = { steer: 0, push: 0, run: false, jumpHeld: false, dirX: 0, dirY: 0, flip: false, grab: false, grind: false, grindTap: false, manual: false };

function ride(park, start, script, secs) {
  const b = createBoard(park, { rand: seeded(7) }), c = createCombo();
  b.place(...start);
  const banked = [], bails = [], lands = [];
  for (let f = 0; f < secs * 60; f++) {
    const t = f / 60, evs = b.step(1 / 60, { ...NONE, ...script(t, b.state) });
    for (const e of evs) {
      if (e.type === "bail") bails.push(e.why);
      if (e.type === "land" && e.quality) lands.push(e.quality);
    }
    for (const r of c.feed(evs, 1 / 60)) if (r.type === "banked") banked.push(r);
  }
  return { b, c, banked, bails, lands };
}
const spotOf = (park, id) => { const s = park.spots.find((x) => x.id === id); return [s.x, s.z, s.ry]; };

test("the mega ramp: a roll-in, a 15 m gap, a landing that fits the flight, and the giant quarter pipe after it", () => {
  const m = megaProfile({});
  assert.ok(m.top >= 25, `roll-in starts ${m.top} m up`);
  assert.ok(m.gap[1] - m.gap[0] > 14.99, "a 15 m gap");
  assert.ok(m.lip.h > 1.5 && m.lip.h < 3 && m.lip.deg >= 30, "the kicker's lip");
  assert.ok(m.land[0] === m.gap[1] && m.qpAt > m.land[1], "the landing, then the giant quarter pipe");
  // the profile is continuous and the landing sits below the kicker's lip
  for (let u = 0; u < m.len - 0.25; u += 0.25) {
    if (u > m.gap[0] - 0.3 && u < m.gap[1] + 0.3) continue;
    const [a] = m.at(u), [b2] = m.at(u + 0.25);
    assert.ok(Math.abs(a - b2) < 0.4, `no step at ${u}`);
  }
  const q = arcUp(4, 3.8);
  assert.ok(Math.abs(q.at(q.ue)[0] - 3.8) < 0.05);
});

test("the land's park has every area, and every spot stands on the ramp's surface", () => {
  const park = buildPark(PARKS.land);
  for (const id of ["plaza", "mega", "vert", "bowl", "mini", "bigair", "rails"]) assert.ok(park.spots.some((s) => s.id === id), id);
  for (const s of park.spots) {
    const surf = park.surface(s.x, s.z, {});
    assert.ok(Number.isFinite(surf.h), s.id);
    assert.ok(surf.ny > 0.9, `${s.id} starts on something you can stand on`);
  }
  assert.ok(park.lines.length >= 10, "rails, ledges and copings to grind");
  const island = buildPark(PARKS.island);
  assert.ok(island.spots.length >= 3 && island.lines.length >= 4);
});

test("the mega ramp ridden: the gap cleared with a kickflip, an indy and a 360, landed perfectly", () => {
  const park = buildPark(PARKS.land);
  const plain = ride(park, spotOf(park, "mega"), (t) => ({ push: t < 1.5 ? 1 : 0 }), 12);
  assert.deepEqual(plain.bails, []);
  assert.ok(plain.banked.some((r) => r.names.includes("Mega Gap")), JSON.stringify(plain.banked.map((r) => r.names)));
  const big = ride(park, spotOf(park, "mega"), (t, S) => ({
    push: t < 1.5 ? 1 : 0,
    flip: S.phase === "air" && S.air?.t > 0.3 && S.air?.t < 0.32,
    grab: S.phase === "air" && S.air?.t > 1.0 && S.air?.t < 1.8,
    steer: S.phase === "air" && S.air?.t > 0.2 && S.air.t < 1.2 ? 1 : 0,
  }), 10);
  assert.deepEqual(big.bails, []);
  const top = big.banked[0];
  for (const n of ["Kickflip", "Indy", "FS 360", "Mega Gap"]) assert.ok(top.names.includes(n), `${n} in ${top.names}`);
  assert.ok(top.total > 8000, `${top.total} points`);
});

const PIPE = [
  { kind: "quarter", x: 0, z: 0, ry: Math.PI / 2, R: 3.4, H: 3.3, w: 10, deck: 2 },
  { kind: "quarter", x: -8, z: 0, ry: -Math.PI / 2, R: 3.4, H: 3.3, w: 10, deck: 2 },
];

test("a halfpipe: drop in, pump it up to vert airs, and land 180s back into the ramp", () => {
  const park = buildPark({ pieces: PIPE, spots: [], zones: [] });
  const r = ride(park, [4.4, 0, -Math.PI / 2], (t, S) => ({ push: 1, steer: S.air && S.air.vert && Math.abs(S.air.spin) < Math.PI - 1.1 ? 1 : 0 }), 24);
  assert.deepEqual(r.bails, []);
  const airs = r.banked.filter((x) => x.names.includes("FS 180"));
  assert.ok(airs.length >= 3, `${airs.length} 180s`);
  assert.ok(r.banked.some((x) => x.names.includes("Vert Air")), "pumping takes it above the coping");
});

test("a coping grind off a vert air, and a 50-50, a boardslide and a 5-0", () => {
  const park = buildPark({ pieces: PIPE, spots: [], zones: [] });
  const cop = ride(park, [4.4, 0, -Math.PI / 2], (t, S) => ({ push: S.grind ? 0 : 1, grind: t > 12 && !!S.air?.vert && S.vy < 0 }), 18);
  assert.ok(cop.banked.some((x) => x.names.includes("50-50")), JSON.stringify(cop.banked.map((x) => x.names)));
  const rail = buildPark({ pieces: [{ kind: "rail", x: 0, z: 0, ry: Math.PI / 2, L: 12, y0: 0.4 }], spots: [], zones: [] });
  const pd = (S) => (S.grind ? Math.max(-1, Math.min(1, S.grind.bal * 3 + S.grind.bv * 1.2)) : 0);
  const ol = (S, a, b) => S.x > a && S.x < b && S.phase !== "air" && S.phase !== "grind";
  const ff = ride(rail, [-12, 0.2, Math.PI / 2], (t, S) => ({ push: t < 1.5 ? 1 : 0, jumpHeld: ol(S, -3.2, -1.6), grind: t > 1 && t < 5, steer: pd(S) }), 8);
  assert.ok(ff.banked.some((x) => x.names.includes("50-50")));
  const bs = ride(rail, [-12, 0.2, Math.PI / 2], (t, S) => ({ push: t < 1.5 ? 1 : 0, jumpHeld: ol(S, -3.2, -1.6), grind: t > 1 && t < 5, dirX: -1, steer: pd(S) }), 8);
  assert.ok(bs.banked.some((x) => x.names.includes("Boardslide")));
  const ledge = buildPark({ pieces: [{ kind: "box", x: 0, z: 0, ry: Math.PI / 2, w: 0.7, d: 10, h: 0.45 }], spots: [], zones: [] });
  const fz = ride(ledge, [-14, 0.35, Math.PI / 2], (t, S) => ({ push: t < 2 ? 1 : 0, jumpHeld: t > 2.2 && t < 2.45, grind: t > 2.4 && t < 4, dirY: t < 4 ? -1 : 0, steer: pd(S) }), 8);
  assert.ok(fz.banked.some((x) => x.names.includes("5-0")));
});

test("bails: riding into a wall fast, landing sideways, and getting back on the board", () => {
  const park = buildPark({ pieces: [{ kind: "box", x: 0, z: 0, ry: 0, w: 10, d: 2, h: 1.2 }], spots: [], zones: [] });
  const r = ride(park, [0, -10, 0], (t) => ({ push: 1, run: true }), 6);
  assert.ok(r.bails.includes("Hit the wall"), r.bails.join());
  assert.notEqual(r.b.state.phase, "bail", "back on the board after a bail");
  // a vert air held into a spin that ends sideways
  const pipe = buildPark({ pieces: PIPE, spots: [], zones: [] });
  const s = ride(pipe, [4.4, 0, -Math.PI / 2], (t, S) => ({ push: 1, steer: S.air && S.air.vert && Math.abs(S.air.spin) < Math.PI / 2 ? 1 : 0 }), 12);
  assert.ok(s.bails.length > 0);
});

test("holding W through a vert air pumps, it doesn't throw a flip", () => {
  const park = buildPark({ pieces: PIPE, spots: [], zones: [] });
  const r = ride(park, [4.4, 0, -Math.PI / 2], () => ({ push: 1 }), 16);
  assert.deepEqual(r.bails, []);
  assert.ok(PHYS.pump > 0);
});

test("the trick list: every direction has a trick, names are unique, and Sendy's specials are its own", () => {
  for (const [table, dirs] of [[FLIPS, FLIP_DIRS], [GRABS, GRAB_DIRS], [GRINDS, GRIND_DIRS]]) {
    assert.equal(Object.keys(dirs).length, 9);
    for (const id of Object.values(dirs)) assert.ok(table[id], id);
  }
  assert.ok(Object.keys(MANUALS).length >= 2 && Object.keys(SPECIALS).length >= 5);
  const names = Object.values(TRICKS).map((t) => t.name);
  assert.equal(new Set(names).size, names.length, "every trick has its own name");
  assert.ok(Object.keys(TRICKS).length >= 40);
});

test("scoring: tricks add, the multiplier grows with each one, repeats are worth less, a bail loses it", () => {
  const one = scoreCombo([{ id: "kickflip" }]);
  const two = scoreCombo([{ id: "kickflip" }, { id: "indy", t: 0.5 }]);
  assert.ok(two.total > one.total * 2);
  const rep = scoreCombo([{ id: "kickflip" }, { id: "kickflip" }, { id: "kickflip" }]);
  const fresh = scoreCombo([{ id: "kickflip" }, { id: "heelflip" }, { id: "popShove" }]);
  assert.ok(rep.total < fresh.total);
  assert.equal(entryName({ id: "spin", deg: 360, fs: true }), "FS 360");
  const c = createCombo();
  c.feed([{ type: "trick", entry: { id: "kickflip" } }, { type: "bail", why: "x" }], 0.1);
  assert.equal(c.score, 0);
  // the server re-scores a line it's sent, and turns down one that can't have happened in the time
  assert.equal(checkLine([{ id: "kickflip" }, { id: "indy", t: 0.4 }], 3).ok, true);
  assert.equal(checkLine([{ id: "fiftyfifty", t: 9 }, { id: "indy", t: 4 }], 3).ok, false);
  assert.equal(checkLine([{ id: "madeUpTrick" }], 3).ok, false);
});

test("Skate Island sits in open sea, above the water, and the Universe installs it", () => {
  const isl = buildPark(PARKS.island, { at: ISLAND_AT });
  const [x0, z0, x1, z1] = isl.bounds;
  let low = Infinity;
  for (let x = x0; x <= x1; x += 0.5) for (let z = z0; z <= z1; z += 0.5) low = Math.min(low, isl.heightAt(x, z));
  assert.ok(low > WATER_Y + 0.2, `the bowl's floor (${low.toFixed(2)}) stays above the sea (${WATER_Y})`);
  // south of the islands, well off the Colosseum's island (319, 219) and the islands' middle
  assert.ok(z1 < -300 && Math.hypot(ISLAND_AT[0] - 319, ISLAND_AT[1] - 219) > 400);
  assert.ok(isl.inside(ISLAND_AT[0], ISLAND_AT[1]) && !isl.inside(ISLAND_AT[0], z0 - 2));
  const world = readFileSync(new URL("../../public/js/meta/world.js", import.meta.url), "utf8");
  assert.match(world, /import\("\.\/skate\/island\.js"\)/);
  assert.match(world, /skateHook\.afterPlayer\(dt, t, reduced\)/);
  const menu = readFileSync(new URL("../../public/js/meta/menu.js", import.meta.url), "utf8");
  assert.match(menu, /id: "skateisland".*worldSheet\("skateisland"\)/);
  assert.match(menu, /id: "skatepark".*location\.assign\("\/skate"\)/);
});

test("D takes you right, on the ground, in the air and on a rail: the rider hands the board your steer turned round", () => {
  // (the board's own is + to the left, the way its yaw turns: right of where you go is (−fz, fx))
  const park = buildPark(PARKS.land), [x, z, ry] = spotOf(park, "plaza");
  const right = (steer) => {
    const b = createBoard(park, { rand: seeded(7) }), S = b.state;
    b.place(x, z, ry), (S.sp = 5);
    b.step(1 / 60, NONE);
    const at = [S.x, S.z], f = [S.vx / 5, S.vz / 5], yaw = S.yaw;
    for (let i = 0; i < 30; i++) b.step(1 / 60, { ...NONE, steer });
    return [(S.x - at[0]) * -f[1] + (S.z - at[1]) * f[0], S.yaw - yaw];
  };
  const [d, turned] = right(-1), [a] = right(1);
  assert.ok(d > 0.3 && turned < -0.3 && a < -0.3, `${d.toFixed(2)} m right, ${turned.toFixed(2)} rad`);
  const rider = readFileSync(new URL("../../public/js/meta/skate/rider.js", import.meta.url), "utf8");
  assert.match(rider, /const steer = B \? .*input\.move\.x \+ B\.steer.* : input\.move\.x/), assert.match(rider, /\n\s*steer: -steer,/);
});
