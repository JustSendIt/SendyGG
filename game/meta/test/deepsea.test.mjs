// The deep sea (UNIVERSE.md §4 "The sea"): the floor dropping away past the islands' shelf and back up before the
// mountains (public/js/meta/sea/deep.js), when scuba gear goes on and off, the dolphins that come to help
// (sea/dolphins.js), the 19 creatures' depth bands and homes (sea/species.js), and swimming deep with a tank and with
// the dolphins at 3× (swim.js) over a toy world: one round island 50 m across at the middle, the floor from deep.js.
import { test } from "node:test";
import assert from "node:assert/strict";
import { LIMITS } from "../world.mjs";
import { SEA } from "../sea.mjs";
import { createColliders } from "../../public/js/meta/collide.js";
import { createPlayer, TUNE } from "../../public/js/meta/player.js";
import { createSwim, SWIM } from "../../public/js/meta/swim.js";
import { SEABED_Y, WATER_Y, rockLevel, seabedAt } from "../../public/js/meta/waves.js";
import { DEEP, SCUBA, deepK, deepMap, floorAt, scubaNext } from "../../public/js/meta/sea/deep.js";
import { DOLPHIN, createDolphinHelp } from "../../public/js/meta/sea/dolphins.js";
import { SPECIES, bandOver, countOn, homeFits } from "../../public/js/meta/sea/species.js";
import { createReefs } from "../../public/js/meta/sea/reefs.js";
import * as THREE from "three";

const R = 25; // the toy island's radius
const island = (x, z) => Math.hypot(x, z) < R;
const map = deepMap([-700, -700, 700, 700], island, [0, 0]);

test("deep: the shelf stays by the islands, the floor drops to about 118 m past it and comes back up before the mountains", () => {
  assert.equal(deepK(0, 0), 0);
  assert.equal(deepK(DEEP.shelf, 100), 0, "the shelf");
  assert.equal(deepK(DEEP.shelf + DEEP.slope, 300), 1, "the deep");
  assert.equal(deepK(400, DEEP.ringOut), 0, "back on the shelf by the mountains' shore");
  for (const [x, z] of [[3, 4], [-120, 50], [400, -300]]) assert.equal(floorAt(x, z, 0), seabedAt(x, z), "k 0 is the old sand");
  // the distance map: within a few per cent of the true distance to the island
  for (const [x, z] of [[60, 0], [0, -140], [100, 100], [-260, 30]]) {
    const off = Math.hypot(x, z) - R;
    assert.ok(Math.abs(map.offAt(x, z) - off) < off * 0.09 + DEEP.res, `off at ${x},${z}: ${map.offAt(x, z).toFixed(1)} for ${off.toFixed(1)}`);
  }
  assert.ok(Math.abs(map.bedAt(R + 12, 0) - seabedAt(R + 12, 0)) < 0.01, "on the shelf, just off the island: the old sand");
  const deepest = map.bedAt(R + 260, 0);
  assert.ok(deepest < -110 && deepest > -135, `out in the deep: ${deepest.toFixed(1)}`);
  assert.ok(Math.abs(map.bedAt(DEEP.ringOut + 20, 0) - seabedAt(DEEP.ringOut + 20, 0)) < 0.5, "back up by the mountains");
  // everywhere: inside the world's bounds (the server's -200), never over the shelf, and no cliffs (it's a slope)
  let lo = 0, hi = -999, steep = 0;
  for (let x = -650; x <= 650; x += 6)
    for (let z = -650; z <= 650; z += 6) {
      const b = map.bedAt(x, z);
      lo = Math.min(lo, b);
      hi = Math.max(hi, b);
      steep = Math.max(steep, Math.abs(map.bedAt(x + 2, z) - b) / 2, Math.abs(map.bedAt(x, z + 2) - b) / 2);
    }
  assert.ok(lo > -140 && lo > TUNE.killY - 200, `the lowest floor ${lo.toFixed(1)}`);
  assert.ok(hi < SEABED_Y + 2, `the highest ${hi.toFixed(1)}: the islands' rock (to -16.8) always has water under it`);
  assert.ok(steep < 1.6, `the steepest slope ${steep.toFixed(2)} m per m`);
  assert.equal(rockLevel(-30), null, "nothing solid down in the deep but the floor");
});

test("scuba: on below 3.2 m, off again above 1.4 m or out of the water", () => {
  assert.equal(scubaNext(false, true, 2), false);
  assert.equal(scubaNext(false, true, SCUBA.on + 0.1), true);
  assert.equal(scubaNext(true, true, 2), true, "on until you're nearly up");
  assert.equal(scubaNext(true, true, SCUBA.off - 0.1), false);
  assert.equal(scubaNext(true, false, 40), false, "out of the water: off");
});

test("dolphins: far out they come and ask; yes is 3× speed; no and dismiss send them off; they can be called any time", () => {
  let offers = true;
  const h = createDolphinHelp({ offers: () => offers });
  const run = (secs, s) => {
    const all = [];
    for (let t = 0; t < secs; t += 0.1) all.push(...h.step(0.1, s));
    return all.map((e) => e.type);
  };
  assert.deepEqual(run(3, { swimming: true, off: 30 }), [], "not near the shore");
  assert.deepEqual(run(0.2, { swimming: true, off: DOLPHIN.far + 5 }), ["come"]);
  assert.equal(h.speedK, 1, "not until you say yes");
  assert.deepEqual(run(DOLPHIN.arrive, { swimming: true, off: 120 }), ["ask"]);
  assert.ok(h.asking);
  assert.ok(h.accept());
  assert.deepEqual(run(0.1, { swimming: true, off: 120 }), ["help"]);
  assert.equal(h.speedK, DOLPHIN.speedK);
  assert.equal(DOLPHIN.speedK, 3);
  // dismissed: off they go, and they don't ask again out here
  assert.ok(h.dismiss());
  assert.equal(h.speedK, 1);
  assert.deepEqual(run(DOLPHIN.leave + 0.2, { swimming: true, off: 120 }), ["bye", "gone"]);
  assert.deepEqual(run(10, { swimming: true, off: 150 }), [], "no offer again this trip");
  // called back: they help as soon as they're here, no question
  assert.ok(h.call(true));
  assert.deepEqual(run(DOLPHIN.arrive + 0.2, { swimming: true, off: 150 }), ["come", "help"]);
  assert.ok(h.helping);
  // out of the water (onto a jet ski, up onto an island): they swim off
  assert.deepEqual(run(DOLPHIN.leave + 0.2, { swimming: false, off: 150 }), ["bye", "gone"]);
  // declined: they leave you be until you've been back near an island
  run(0.2, { swimming: true, off: 30 });
  run(DOLPHIN.arrive + 0.2, { swimming: true, off: 100 });
  assert.ok(h.asking);
  assert.ok(h.decline());
  assert.deepEqual(run(DOLPHIN.leave + 5, { swimming: true, off: 100 }), ["bye", "gone"]);
  assert.ok(h.declined);
  run(0.2, { swimming: true, off: DOLPHIN.near - 5 });
  assert.deepEqual(run(0.2, { swimming: true, off: 100 }), ["come"], "back by the shore and out again: they offer again");
  // no answer: they swim off after a while
  run(DOLPHIN.arrive + 0.2, { swimming: true, off: 100 });
  assert.deepEqual(run(DOLPHIN.wait + 0.2, { swimming: true, off: 100 }), ["bye"]);
  run(DOLPHIN.leave + 0.2, { swimming: true, off: 100 });
  // offers turned off (the Menu): they never come on their own, but still come when called
  offers = false;
  run(0.2, { swimming: true, off: 10 });
  assert.deepEqual(run(10, { swimming: true, off: 200 }), []);
  assert.equal(h.call(false), false, "only to swimmers");
  assert.ok(h.call(true));
  assert.ok(run(DOLPHIN.arrive + 0.2, { swimming: true, off: 200 }).includes("help"));
});

test("species: the 19 best-known sea creatures, each in its own depth band from the surface to the deep floor, each with homes", () => {
  assert.equal(SPECIES.length, 19);
  const ids = SPECIES.map((s) => s.id);
  assert.equal(new Set(ids).size, 19);
  for (const id of ["dolphin", "turtle", "clownfish", "octopus", "jelly", "manta", "greatwhite", "whaleshark", "humpback", "seahorse", "starfish", "crab", "squid", "angler", "orca", "puffer", "stingray", "lobster", "hammerhead"]) assert.ok(ids.includes(id), id);
  const shelf = WATER_Y - SEABED_Y; // about 18.8 m
  for (const s of SPECIES) {
    const [top, bot] = s.band;
    assert.ok(top >= 0 && top < bot && bot <= 126, `${s.id}: ${top}–${bot}`);
    if (s.where === "reef") assert.ok(bot <= shelf + 1, `${s.id} lives on the shelf's reefs`);
    if (s.bed) assert.ok(bot > shelf - 2, `${s.id} lives on the floor`);
    assert.ok(countOn(s, 1) >= s.group && countOn(s, 1) <= countOn(s, 3), `${s.id}: fewer on phones`);
    // a home somewhere in the toy sea
    let homes = 0;
    for (let x = R + 2; x < 520; x += 3) if (homeFits(s, map.offAt(x, 7), map.depthAt(x, 7))) homes++;
    assert.ok(homes > 0, `${s.id} has somewhere to live`);
    // and the band it swims in over its home holds it off the floor
    const [bt, bb] = bandOver(s, 60);
    assert.ok(s.bed ? bt === 60 : bb <= 60 - 0.6 && bt <= bb, `${s.id} over a 60 m floor: ${bt}–${bb}`);
  }
  // the depths really vary: something at the surface, on the reefs, down the slope and in the abyss
  assert.ok(SPECIES.some((s) => s.band[0] < 1) && SPECIES.some((s) => s.band[1] > 110) && SPECIES.some((s) => s.band[0] >= 40 && s.band[1] <= 110));
});

// --- swimming deep with a tank, and with the dolphins ---------------------------------------------------------------------
const DT = 1 / 60;
function rig() {
  const layout = { islandAt: (x, z) => (island(x, z) ? "town" : null), field: (r, x, z) => Math.hypot(x, z) - R, bounds: [-R, -R, R, R], regionIds: ["town"] };
  const colliders = createColliders(layout);
  const events = [];
  const bus = { emit: (name) => events.push(name) };
  const player = createPlayer({ colliders, layout, bus });
  const fieldMin = (x, z) => layout.field("town", x, z);
  const ocean = { surfaceAt: () => WATER_Y, seabedAt: map.bedAt, fieldMin, rockAt: (x, y, z, pad = 0) => (rockLevel(y) !== null ? fieldMin(x, z) < rockLevel(y) + pad : false) };
  let tankOn = false, K = 1;
  const swim = createSwim({ player, ocean, colliders, layout, bus, tank: () => tankOn, speedK: () => K });
  const input = { move: { x: 0, y: 0 }, runNow: false, jump: false, jumpHeld: false, pound: false, descendHeld: false, nitro: false };
  const run = (secs, held = {}) => {
    Object.assign(input, held);
    let maxH = 0;
    for (let i = 0; i < Math.round(secs / DT); i++) {
      player.update(DT, input, 0);
      input.jump = input.nitro = false;
      maxH = Math.max(maxH, Math.hypot(player.vel.x, player.vel.z));
    }
    return maxH;
  };
  return { player, swim, run, input, events, setTank: (v) => (tankOn = v), setK: (v) => (K = v) };
}

test("swim: down to the deep floor on a tank (the air never runs out), and the dolphins' 3× (under the server's limit)", () => {
  const w = rig();
  w.player.place(R + 230, WATER_Y - 1, 0, Math.PI / 2);
  w.run(0.5);
  assert.ok(w.swim.swimming);
  // diving on held breath: past 3.2 m the gear goes on (ocean.js asks scubaNext each frame) and the breath holds
  let deepest = 0, wearing = false;
  for (let i = 0; i < 60 * 45; i++) {
    w.run(DT, { descendHeld: true });
    w.setTank((wearing = scubaNext(wearing, w.swim.swimming, w.swim.depth)));
    deepest = Math.max(deepest, w.swim.depth);
  }
  assert.ok(wearing, "the gear is on");
  const floor = map.bedAt(w.player.pos.x, w.player.pos.z);
  assert.ok(w.player.pos.y + SWIM.centre <= floor + SWIM.floorPad + 0.05, `on the deep floor (${w.player.pos.y.toFixed(1)} over ${floor.toFixed(1)})`);
  assert.ok(deepest > 100, `${deepest.toFixed(1)} m down`);
  assert.ok(w.swim.breath > 0.95 && !w.swim.outOfBreath, "the tank's air");
  assert.ok(!w.events.includes("breathOut"));
  // without the tank, the same dive would run out
  const v = rig();
  v.player.place(R + 230, WATER_Y - 1, 0, Math.PI / 2);
  v.run(0.5);
  v.run(40, { descendHeld: true });
  assert.ok(v.events.includes("breathOut"), "no tank: out of breath on the way down");
  // the dolphins: 3× a sprint under, and the server lets it through
  const d = rig();
  d.player.place(R + 230, WATER_Y - 8, 0, Math.PI / 2);
  d.setTank(true);
  d.run(0.5);
  const alone = d.run(6, { move: { x: 0, y: 1 }, runNow: true });
  d.setK(3);
  const towed = d.run(6, { move: { x: 0, y: 1 }, runNow: true });
  assert.ok(towed > alone * 2.6 && towed < alone * 3.2, `3× (${alone.toFixed(2)} → ${towed.toFixed(2)} m/s)`);
  assert.ok(towed < SEA.maxSwim, `under the server's ${SEA.maxSwim} m/s`);
  assert.ok(SEA.maxSwim * 1 + LIMITS.slack < 40, "still tighter than the world's limit");
  // a dash never slows them down
  d.input.nitro = true;
  const dashed = d.run(1);
  assert.ok(dashed > alone * 2.6 && dashed < SEA.maxSwim, `a dash with the dolphins holds their speed (${dashed.toFixed(2)})`);
});

test("reefs: coral patches on the shelf and down the slope, glowing corals on the deep floor, fish round them all, drawn only near you and under", () => {
  const layout = { bounds: [-R, -R, R, R], bridges: [] };
  const ocean = { WATER_Y, fieldMin: (x, z) => Math.hypot(x, z) - R, surfaceAt: () => WATER_Y };
  const camera = new THREE.PerspectiveCamera();
  const reefs = createReefs({ scene: new THREE.Group(), eng: { tier: 3 }, ocean, deep: map, layout, camera });
  const s = reefs.stats();
  assert.ok(s.patches > 40 && s.corals > 1000 && s.schools > 100 && s.fish > 1000, JSON.stringify(s));
  for (const p of reefs.patches) {
    const d = map.depthAt(p.x, p.z);
    if (p.kind === "reef") assert.ok(d >= 14 && d <= 70, `a reef ${d.toFixed(0)} m down`);
    if (p.kind === "deep") assert.ok(d >= 85, `deep corals ${d.toFixed(0)} m down`);
    for (const it of p.items) assert.ok(Math.abs(it.y + 0.05 - map.bedAt(it.x, it.z)) < 0.01, "on the floor");
  }
  assert.ok(reefs.patches.some((p) => p.kind === "deep") && reefs.patches.some((p) => p.kind === "open"), "the deep's and open water's own");
  // near a reef, under: its corals and fish are drawn; over the water, nothing
  const p = reefs.patches.find((q) => q.kind === "reef");
  camera.position.set(p.x, map.bedAt(p.x, p.z) + 3, p.z);
  const me = camera.position.clone();
  reefs.update(1 / 60, 10, { under: true, me, reduced: false });
  assert.ok(reefs.stats().shownCorals >= p.items.length && reefs.stats().shownFish > 0);
  reefs.update(1 / 60, 10, { under: false, me, reduced: false });
  assert.equal(reefs.group.visible, false);
});
