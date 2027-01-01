// The trails (public/js/meta/social/trails.js): every Season Hall trail has a style of its own (none borrows a Season 1
// week's by accident), each draws the shapes its name says (run behind a walking, running and flying Sendling here),
// no two look alike, ground marks stay on the ground, things that fall land, and the pool keeps to its budget.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { CELL, MODE, TRAIL_STYLES, createTrails, hasStyle, styleFor } from "../../public/js/meta/social/trails.js";

const PUB = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "public");
const index = JSON.parse(readFileSync(path.join(PUB, "meta", "seasons", "index.json"), "utf8"));
const TRAILS = [
  ...Object.keys(index.seasons).flatMap((n) =>
    Object.values(JSON.parse(readFileSync(path.join(PUB, "meta", "seasons", `${n}.json`), "utf8")).items)
      .filter((e) => e.slot === "trail")
      .map((e) => ({ ...e, season: Number(n) })),
  ),
  // and the wardrobe's trail pieces (a map find: the Falling Leaves), richer by tier as wardrobeTrailOf has it
  ...JSON.parse(readFileSync(path.join(PUB, "..", "..", "lib", "seeds", "wardrobe-catalogue.json"), "utf8"))
    .fits.filter((t) => t.slot === "trail")
    .map((t) => ({ key: t.trail, name: t.name, week: 1 + 3 * t.tier, typeId: t.id })),
];

const k = (mode, cell) => `${mode}:${cell}`;
const { sprite, ground, seg, column } = MODE;
const FLAMES = [CELL.flame0, CELL.flame1, CELL.flame2];
const GLYPHS = Array.from({ length: 10 }, (_, i) => CELL.glyph + i);
const PUFFS = [CELL.puff0, CELL.puff1];
/** What each trail must draw while you walk and run (each entry: one of these mode:cell kinds), from its name. */
const LOOKS = {
  chalkDust: [[k(ground, CELL.smudge)], [k(sprite, CELL.dot)]], // chalk marks on the grid and puffs of dust
  bubbles: [[k(sprite, CELL.bubble)], [k(sprite, CELL.shock)]], // soap bubbles, and each pops
  confetti: [[k(sprite, CELL.paper)], [k(ground, CELL.paper)]], // scraps of paper that land flat
  musicNotes: [[k(sprite, CELL.note), k(sprite, CELL.notes)]],
  sparks: [[k(seg, CELL.streak)], [k(sprite, CELL.burst)]], // streaking sparks and a crackle at the heel
  rainbow: [[k(seg, CELL.band)], [k(sprite, CELL.cloud)]], // a banded ribbon from little clouds
  glitch: [[k(sprite, CELL.pixel)], [k(sprite, CELL.scan)]],
  comet: [[k(seg, CELL.tail)], [k(sprite, CELL.glow)]], // a tail and a head
  codeRain: [GLYPHS.map((c) => k(sprite, c))],
  flame: [FLAMES.map((c) => k(sprite, c))],
  starfield: [[k(sprite, CELL.cross)], [k(sprite, CELL.star)]], // spiked points of light and five-pointed stars
  aurora: [[k(column, CELL.aurora)]], // rays standing up
  supernova: [[k(ground, CELL.shock)], [k(sprite, CELL.shock)], [k(seg, CELL.streak)]], // ring, shell, rays
  sandPuffs: [[k(sprite, CELL.grain)], [k(sprite, CELL.sandcloud)]], // grains and a dust puff
  seaSpray: [[k(seg, CELL.drop)], PUFFS.map((c) => k(sprite, c))], // flung drops and mist
  seaFoam: [[k(ground, CELL.foam)], [k(sprite, CELL.fizz)]], // foam on the ground, fizzing
  waveWake: [[k(seg, CELL.crest)]],
  planktonGlow: [[k(sprite, CELL.plankton)]],
  doubloons: [[k(sprite, CELL.coin)], [k(ground, CELL.coin)]], // coins that land flat
  sonarRings: [[k(ground, CELL.ping)]], // pings across the ground
  inkCloud: [[k(sprite, CELL.ink)], [k(sprite, CELL.sparkle)]],
  seaGlass: [[k(sprite, CELL.chip0), k(sprite, CELL.chip1)], [k(ground, CELL.chip0), k(ground, CELL.chip1)]],
  moonlitRipples: [[k(ground, CELL.ripple)], [k(sprite, CELL.sparkle)]],
  rocketSmoke: [[k(sprite, CELL.jet)], PUFFS.map((c) => k(sprite, c))], // an exhaust jet over smoke
  stardust: [[k(sprite, CELL.flake)], [k(sprite, CELL.sparkle)]], // glitter flakes
  moonbeam: [[k(column, CELL.beam)], [k(ground, CELL.dot)], [k(sprite, CELL.crescent)]],
  fallingLeaves: [[k(sprite, CELL.leaf0), k(sprite, CELL.leaf1)], [k(ground, CELL.leaf0), k(ground, CELL.leaf1)]], // leaves that land flat
  firecracker: [[k(sprite, CELL.firework)], [k(seg, CELL.streak)], [k(sprite, CELL.sparkle)]], // little fireworks, what they rise on and their sparks
  // the element sets' trails (contracts/sendlings/ELEMENTS.md)
  emberTrail: [[k(ground, CELL.coal)], [k(sprite, CELL.dot)]], // coals in the footprints, embers rising
  dropletTrail: [[k(sprite, CELL.splash)], [k(ground, CELL.shock)]], // a splash at each step, a ring where it landed
  dustTrail: [[k(sprite, CELL.pebble), k(ground, CELL.pebble)], PUFFS.map((c) => k(sprite, c))], // pebbles kicked back, dust
  wispTrail: [[k(sprite, CELL.wisp)]], // curls of wind
  sparkTrail: [[k(sprite, CELL.bolt)], [k(seg, CELL.streak)]], // a bolt at the heel, charged sparks
  snowfallTrail: [[k(sprite, CELL.crystal)]], // ice crystals falling
};
/** Drawn on the ground at your feet: never while you fly. */
const GROUND_MARKS = { chalkDust: k(ground, CELL.smudge), seaFoam: k(ground, CELL.foam), moonlitRipples: null, sandPuffs: null, emberTrail: k(ground, CELL.coal) };

/** Runs `key` behind a Sendling for `secs` (walking 3 m/s, running 7.5, or flying 12 m/s 4 m up); every kind drawn. */
function run(key, { speed = 3, fly = false, secs = 3, opts = {}, n = 1, week } = {}) {
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(50, 1.5, 0.1, 200);
  const tr = createTrails(scene, { atlas: false, phone: false, ...opts });
  const wk = week ?? TRAILS.find((e) => e.key === key)?.week ?? 1;
  const bodies = Array.from({ length: n }, (_, i) => {
    const o = new THREE.Object3D();
    o.position.set(0, fly ? 4 : 0, i * 2);
    o.rotation.y = Math.PI / 2;
    scene.add(o);
    const motion = { grounded: !fly, fly, float: false };
    tr.follow(i ? `p:${i}` : "you", o, undefined, () => motion);
    tr.set(i ? `p:${i}` : "you", { key, week: wk });
    return o;
  });
  const seen = new Set(), rise = {};
  let peak = 0;
  const dt = 1 / 60;
  for (let f = 0; f < secs * 60; f++) {
    for (const o of bodies) {
      o.position.x += speed * dt;
      o.updateMatrixWorld();
    }
    cam.position.set(bodies[0].position.x - 3, (fly ? 4 : 0) + 2.5, 7);
    cam.lookAt(bodies[0].position);
    cam.updateMatrixWorld();
    tr.update(dt, f * dt, cam, 600, false);
    if (f % 5 === 0) {
      const c = tr.census();
      peak = Math.max(peak, c.total);
      for (const kk of Object.keys(c.kinds)) seen.add(kk);
      for (const [kk, v] of Object.entries(c.rise)) (rise[kk] ??= []).push(v);
    }
  }
  return { seen, peak, tr, rise: Object.fromEntries(Object.entries(rise).map(([kk, v]) => [kk, v.reduce((a, b) => a + b, 0) / v.length])) };
}
const shapes = (seen) => new Set([...seen].map((x) => Number(x.split(":")[1])));

test("every Season Hall trail has a style of its own: none falls back to a Season 1 week's by accident", () => {
  assert.ok(TRAILS.length >= 27, `${TRAILS.length} trails catalogued`);
  for (const e of TRAILS) {
    assert.ok(hasStyle(e.key), `${e.key} (season ${e.season} week ${e.week}) has no style of its own`);
    assert.equal(styleFor(e.key, e.week), styleFor(e.key, (e.week % 13) + 1), `${e.key}: its style doesn't depend on its week`);
  }
  // and every style belongs to a catalogued trail (no orphans)
  assert.deepEqual([...TRAIL_STYLES].sort(), [...new Set(TRAILS.map((e) => e.key))].sort());
  // a future season's trail without a style still draws: its week's Season 1 style
  assert.equal(styleFor("someFutureTrail", 3), styleFor("confetti"));
  assert.equal(hasStyle("someFutureTrail"), false);
});

test("each trail draws what its name says, walking and running", () => {
  for (const e of TRAILS) {
    const want = LOOKS[e.key];
    assert.ok(want, `${e.key}: no look in this test's table`);
    const seen = new Set([...run(e.key, { speed: 3 }).seen, ...run(e.key, { speed: 7.5 }).seen]);
    for (const anyOf of want) assert.ok(anyOf.some((x) => seen.has(x)), `${e.key}: draws none of ${anyOf.join(" ")} (it drew ${[...seen].join(" ")})`);
  }
});

test("no two trails look alike", () => {
  const sig = new Map();
  for (const e of TRAILS) {
    const s = [...run(e.key, { speed: 6 }).seen].sort().join(" ");
    assert.ok(s, `${e.key} drew nothing`);
    assert.ok(!sig.has(s), `${e.key} draws just what ${sig.get(s)} does: ${s}`);
    sig.set(s, e.key);
  }
});

test("every trail has a shape of its own, not a recolour of another's", () => {
  const drawn = new Map(TRAILS.map((e) => [e.key, shapes(new Set([...run(e.key, { speed: 3 }).seen, ...run(e.key, { speed: 7.5 }).seen, ...run(e.key, { speed: 12, fly: true }).seen]))]));
  for (const [key, mine] of drawn) {
    const own = [...mine].filter((c) => [...drawn].every(([other, theirs]) => other === key || !theirs.has(c)));
    assert.ok(own.length > 0, `${key} draws only shapes other trails draw too (${[...mine].join(" ")})`);
  }
});

test("each trail moves as its name says: flames, bubbles and smoke rise, confetti falls, code is written in place", () => {
  const rises = (key, mode, cells, speed = 3) => {
    const { rise } = run(key, { speed });
    const v = cells.map((c) => rise[k(mode, c)]).filter((x) => x != null);
    assert.ok(v.length, `${key}: none of ${cells.join(" ")} moving`);
    return v.reduce((a, b) => a + b, 0) / v.length;
  };
  assert.ok(rises("flame", sprite, FLAMES) > 0.3, "flames lick upward");
  assert.ok(rises("bubbles", sprite, [CELL.bubble]) > 0.1, "bubbles float up");
  assert.ok(rises("rocketSmoke", sprite, PUFFS) > 0.1, "launch smoke billows up");
  assert.ok(rises("confetti", sprite, [CELL.paper]) < -0.1, "confetti flutters down");
  assert.ok(rises("doubloons", sprite, [CELL.coin], 7.5) < 0, "coins fall");
  assert.equal(rises("codeRain", sprite, GLYPHS), 0, "glyphs are written where they stand");
  assert.ok(rises("fallingLeaves", sprite, [CELL.leaf0, CELL.leaf1]) < -0.2, "leaves sway down");
});

test("a wardrobe trail worn in the trail slot draws its own trail (the Falling Leaves, a map find)", async () => {
  const { wardrobeLedgerId, seasonLedgerId, wardrobeTrailOf } = await import("../../public/js/meta/sendlings/data.js");
  const man = JSON.parse(readFileSync(path.join(PUB, "models", "wardrobe", "manifest.json"), "utf8"));
  const leaves = TRAILS.find((e) => e.key === "fallingLeaves");
  const worn = Array(16).fill(0n);
  assert.equal(wardrobeTrailOf(worn, man), null, "nothing worn: none");
  worn[7] = wardrobeLedgerId(leaves.typeId);
  assert.deepEqual(wardrobeTrailOf(worn, man), { key: "fallingLeaves", week: leaves.week });
  assert.ok(hasStyle(wardrobeTrailOf(worn, man).key));
  worn[7] = seasonLedgerId(65795); // a Season Hall trail there instead: looks.js draws that one
  assert.equal(wardrobeTrailOf(worn, man), null);
  worn[7] = 0n;
  worn[3] = wardrobeLedgerId(leaves.typeId); // only the trail slot draws a trail
  assert.equal(wardrobeTrailOf(worn, man), null);
});

test("every trail shows flying too, and ground marks stay on the ground", () => {
  for (const e of TRAILS) {
    const { seen, peak } = run(e.key, { speed: 12, fly: true });
    assert.ok(peak > 0, `${e.key}: nothing while flying`);
    const mark = GROUND_MARKS[e.key];
    if (mark) assert.ok(!seen.has(mark), `${e.key}: ${mark} drawn in the air`);
  }
});

test("standing still: the rich trails shimmer, the footstep ones rest", () => {
  for (const key of ["aurora", "stardust", "moonbeam", "sonarRings", "starfield"]) assert.ok(run(key, { speed: 0 }).peak > 0, `${key} still at rest`);
  for (const key of ["chalkDust", "sandPuffs", "seaFoam", "musicNotes", "confetti"]) assert.equal(run(key, { speed: 0 }).peak, 0, `${key} draws standing still`);
});

test("the pool keeps to its budget: lower graphics tiers, phones, distance and a crowd all emit less", () => {
  const busy = (opts, n = 1) => run("supernova", { speed: 7.5, secs: 4, opts, n }).peak;
  const full = busy({});
  assert.ok(busy({ meta: { engine: { tier: 1 } } }) < full * 0.7, "tier 1 emits less than tier 3");
  assert.ok(busy({ meta: { engine: { tier: 2 } } }) < full * 0.9, "tier 2 emits less than tier 3");
  assert.ok(busy({ phone: true }) < full * 0.85, "a phone emits less");
  assert.equal(createTrails(new THREE.Scene(), { atlas: false, phone: true }).max < createTrails(new THREE.Scene(), { atlas: false, phone: false }).max, true, "a phone's pool is smaller");
  // twenty players running the richest trails never overflow the pool, and each of the others draws less than you
  const crowd = run("supernova", { speed: 7.5, secs: 4, n: 20 });
  assert.ok(crowd.peak <= crowd.tr.max, `${crowd.peak} alive in a pool of ${crowd.tr.max}`);
  assert.ok(crowd.peak < full * 20 * 0.7, "a crowd shares the pool");
});
