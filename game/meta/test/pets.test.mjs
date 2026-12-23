// Pets as companions: every pet piece moves as one (pets/kinds.js), the follow-steering maths (pets/steer.js), the
// fight rules (pets/rules.js) and the server's judge (pets.mjs): a pet's blow is the server's, small, on a cooldown,
// never the last point, and the same for every pet against a player. (Each place's own use of it: citadel.test.mjs,
// realm.test.mjs, colosseum.test.mjs.)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PET_KINDS, petKind } from "../../public/js/meta/pets/kinds.js";
import { ACT_S, FOLLOW, catchUp, clearOfView, hash01, idleAct, restSpot, springStep, stuckFor, turnTo } from "../../public/js/meta/pets/steer.js";
import { PET, petBlow, petDamage, petReady, wearsPet } from "../../public/js/meta/pets/rules.js";
import { createPets } from "../pets.mjs";
import { clockAt } from "./helpers.mjs";

const MAN = JSON.parse(readFileSync(new URL("../../public/models/wardrobe/manifest.json", import.meta.url), "utf8"));
const PETS = Object.entries(MAN.items).filter(([, it]) => it.slot === "pet");

test("every pet piece moves as a companion of a kind: flying, hopping, walking or gliding, at a pet's size", () => {
  assert.ok(PETS.length >= 30, "the wardrobe's pets");
  for (const [id, it] of PETS) {
    const k = PET_KINDS[id];
    assert.ok(k, `${id} ${it.name} needs an entry in pets/kinds.js`);
    assert.ok(["fly", "hop", "walk", "glide"].includes(k.move), `${it.name}: ${k.move}`);
    assert.ok(k.size >= 0.5 && k.size <= 1.1, `${it.name} stands ${k.size} m: a pet's size by a 1.8 m Sendling`);
  }
  assert.equal(petKind(99999, { floats: true }).move, "fly", "a new piece off the ground flies");
  assert.equal(petKind(99999).move, "hop");
});

test("a winged pet's wings flap: its GLB has Wing_L and Wing_R, and its Idle loop turns them (the parrot's were part of its body)", () => {
  // the GLB's JSON chunk: its nodes and its Idle clip's channels
  const gltf = (file) => {
    const b = readFileSync(new URL(`../../public/${file}`, import.meta.url));
    return JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString("utf8"));
  };
  const winged = PETS.filter(([id, it]) => it.file && (PET_KINDS[id]?.bird || PET_KINDS[id]?.flutter));
  assert.ok(winged.some(([id]) => id === "339"), "the Parrot Pal");
  for (const [, it] of winged) {
    const g = gltf(it.file);
    const idle = (g.animations ?? []).find((a) => a.name === "Idle");
    for (const side of ["L", "R"]) {
      const n = g.nodes.findIndex((o) => o.name === `${it.root}_Wing_${side}`);
      assert.ok(n >= 0, `${it.name} has its own Wing_${side}`);
      assert.ok(idle?.channels.some((c) => c.target.node === n && c.target.path === "rotation"), `${it.name}'s Idle flaps Wing_${side}`);
    }
  }
});

test("the spot it keeps: on its Sendling's right, in front while it stands, falling back as it speeds up; a flyer at the shoulder", () => {
  const o = {};
  restSpot(o, 10, 2, 10, 0, 0, false);
  assert.ok(Math.abs(o.x - (10 + FOLLOW.side)) < 1e-9 && o.x < 10, "facing +z, its right is -x");
  assert.ok(o.z > 10, "in front while it stands");
  assert.equal(o.y, 2, "a ground pet: at its feet' height (the ground is the world's)");
  restSpot(o, 10, 2, 10, 0, 8, false);
  assert.ok(o.z < 10 - 1, "behind once it runs");
  const run = o.z;
  restSpot(o, 10, 2, 10, 0, 40, false);
  assert.ok(o.z >= 10 - FOLLOW.trailMax - 1e-9 && o.z <= run, "never further back than trailMax");
  restSpot(o, 10, 2, 10, Math.PI / 2, 0, false);
  assert.ok(o.z > 10 && Math.abs(o.x - 10 - FOLLOW.ahead) < 1e-9, "turned to face +x, its right is +z");
  restSpot(o, 0, 0, 0, 0, 0, true);
  assert.equal(o.y, FOLLOW.flyY, "a flyer by its shoulder");
  restSpot(o, 0, 5, 0, 0, 20, true, true);
  assert.ok(o.y - 5 < 1, "flying with you: at your side");
});

test("the spring: it closes on its spot without overshooting, steady at any frame time, never faster than its top speed", () => {
  for (const dt of [1 / 144, 1 / 60, 1 / 20, 0.25]) {
    const p = { x: 0, y: 0, z: 0 }, v = { x: 0, y: 0, z: 0 };
    let last = 0;
    for (let i = 0; i < Math.ceil(4 / dt); i++) {
      springStep(p, v, 3, 0, 0, dt, FOLLOW.w, 100);
      assert.ok(p.x <= 3 + 1e-9, `no overshoot (dt ${dt}): ${p.x}`);
      assert.ok(p.x >= last - 1e-9, "it only ever closes in");
      last = p.x;
    }
    assert.ok(Math.abs(p.x - 3) < 0.01, `there within 4 s at dt ${dt}`);
  }
  const p = { x: 0, y: 0, z: 0 }, v = { x: 0, y: 0, z: 0 };
  springStep(p, v, 100, 0, 0, 0.1, FOLLOW.wFar, 11);
  assert.ok(p.x <= 1.1 + 1e-9, "at most 11 m/s for a ground pet");
  assert.ok(Math.hypot(v.x, v.y, v.z) <= 11 + 1e-9);
  // following someone walking at 3 m/s: it settles a steady way behind its spot, never lost
  const q = { x: 0, y: 0, z: 0 }, u = { x: 0, y: 0, z: 0 };
  for (let i = 0; i < 600; i++) springStep(q, u, 3 * (i / 60), 0, 0, 1 / 60, FOLLOW.w, FOLLOW.vmax.walk);
  const lag = 3 * (599 / 60) - q.x;
  assert.ok(lag > 0.5 && lag < FOLLOW.far, `walking: ${lag.toFixed(2)} m behind its spot, short of hurrying`);
});

test("keeping up: it hurries when behind and pops back in when lost or when its Sendling warps", () => {
  assert.equal(catchUp(1), "follow");
  assert.equal(catchUp(FOLLOW.far + 0.1), "hurry");
  assert.equal(catchUp(FOLLOW.pop + 0.1), "pop");
  assert.equal(catchUp(0.5, FOLLOW.warp + 1), "pop", "a warp, a portal, a gondola's top");
  // held behind a railing its Sendling jumped: back by its side in FOLLOW.stuck s, never left FOLLOW.pop m behind
  let t = 0, frames = 0;
  while (catchUp(FOLLOW.far, 0, t) !== "pop" && frames < 600) (t = stuckFor(t, 1 / 60, 0.2, FOLLOW.far)), frames++;
  assert.ok(Math.abs(frames / 60 - FOLLOW.stuck) < 0.05, `popped after ${(frames / 60).toFixed(2)} s held back`);
  assert.equal(stuckFor(1, 1 / 60, 0.2, 1), 1 - 1 / 60, "a wall nudging it by your side: not stuck");
  assert.equal(stuckFor(1, 1 / 60, 0, FOLLOW.far * 2), 1 - 1 / 60, "behind but moving freely: hurrying, not stuck");
  assert.equal(stuckFor(0, 0.5, 0, 9), 0);
});

test("out of the camera's view: a pet in the line from the camera to its Sendling's head steps aside", () => {
  const c = { x: 0, y: 2, z: -5 }, h = { x: 0, y: 1.3, z: 0 };
  const p = { x: 0.1, y: 1.7, z: -2.5 };
  assert.equal(clearOfView(p, c, h, 0.9), true);
  // its distance from the line is now 0.9
  const sx = h.x - c.x, sy = h.y - c.y, sz = h.z - c.z, L2 = sx * sx + sy * sy + sz * sz;
  const k = ((p.x - c.x) * sx + (p.y - c.y) * sy + (p.z - c.z) * sz) / L2;
  const d = Math.hypot(p.x - (c.x + sx * k), p.y - (c.y + sy * k), p.z - (c.z + sz * k));
  assert.ok(Math.abs(d - 0.9) < 1e-6);
  assert.equal(clearOfView({ x: 2, y: 1.3, z: -2 }, c, h, 0.9), false, "well to the side: left be");
  assert.equal(clearOfView({ x: 0, y: 1.3, z: 0.2 }, c, h, 0.9), false, "by the head itself: left be");
  const on = { x: 0, y: 2 + (1.3 - 2) * 0.5, z: -2.5 };
  assert.equal(clearOfView(on, c, h, 0.9), true, "right on the line: out to the side");
  assert.ok(Math.abs(on.x) > 0.8);
});

test("idle acts come from the seed and the wall clock: the same on every page, different pets different", () => {
  const a = idleAct(42, 1_765_000_000.2), b = idleAct(42, 1_765_000_000.2);
  assert.deepEqual(a, b);
  const seen = new Set();
  for (let n = 0; n < 200; n++) seen.add(idleAct(42, n * ACT_S + 0.1).act);
  assert.deepEqual([...seen].sort(), ["groom", "look", "perch", "sit", "trick", "wander"]);
  let differ = 0;
  for (let n = 0; n < 50; n++) differ += idleAct(1, n * ACT_S).act !== idleAct(2, n * ACT_S).act ? 1 : 0;
  assert.ok(differ > 10, "two pets don't idle in step");
  assert.ok(hash01(1, 2, 3) >= 0 && hash01(1, 2, 3) < 1);
  assert.ok(Math.abs(turnTo(3, -3) - (2 * Math.PI - 6)) < 1e-9, "the short way round");
});

test("a pet's blow: small, from the server's numbers, never the last point, and the same for every pet on a player", () => {
  assert.equal(petDamage("pvp"), PET.pvp);
  assert.equal(petDamage("pve", 200), 10);
  assert.equal(petDamage("pve", 10), PET.pve.min);
  assert.equal(petDamage("pve", 1e6), PET.pve.max);
  assert.equal(petBlow(100, 6), 6);
  assert.equal(petBlow(4, 6), 3, "it leaves the last point");
  assert.equal(petBlow(1, 6), 0, "never a knockout");
  assert.equal(petBlow(0, 6), 0);
  assert.equal(petReady(1000, 1000 + PET.cooldownMs - 1), false);
  assert.equal(petReady(1000, 1000 + PET.cooldownMs), true);
  assert.equal(wearsPet({ worn: Array(16).fill("0") }), false);
  const w = Array(16).fill("0");
  w[8] = "77";
  assert.equal(wearsPet({ worn: w }), true);
});

test("the server's judge: a pet worn, then one blow a cooldown; every pet hits a player the same, whatever its rarity", async () => {
  const clock = clockAt();
  const looks = new Map();
  const wear = (a, ledger) => {
    const w = Array(16).fill("0");
    w[8] = String(ledger);
    looks.set(a, { id: String(a), worn: w });
  };
  const pets = createPets({ lookOf: async (a) => looks.get(a) ?? null, clock });
  assert.match((await pets.pve(1, 100)).why, /no pet/, "no Sendling look: no pet");
  wear(2, 5);
  pets.forget(2);
  assert.equal((await pets.pve(2, 100)).dmg, petDamage("pve", 100));
  const again = await pets.pve(2, 100);
  assert.match(again.why, /breath/);
  assert.ok(again.wait > 0 && again.wait <= PET.cooldownMs);
  clock.advance(PET.cooldownMs);
  assert.equal((await pets.pve(2, 100)).dmg, petDamage("pve", 100));
  // PvP: the look read once (a room's join), then the same blow for every pet in the wardrobe, common to cosmic
  const blows = new Set();
  for (const [i, [id]] of PETS.entries()) {
    const a = 100 + i;
    wear(a, id);
    pets.warm(a);
    await new Promise((r) => setTimeout(r, 0));
    blows.add(pets.pvp(a));
    assert.equal(pets.pvp(a), 0, "then its cooldown");
  }
  assert.deepEqual([...blows], [PET.pvp], "rarity is looks only");
  assert.equal(pets.pvp(999), 0, "an unread Send ID: no blow (its look is being read)");
  assert.equal(pets.pvp(0), 0);
});

test("on show (the launch pad's card, no world) a pet stands by its Sendling, never up on its head; out in a world a light one perches there now and then", async () => {
  const THREE = await import("three");
  const { createCompanion, setPetWorld } = await import("../../public/js/meta/pets/companion.js");
  // (a wall-clock moment the seed's idle act is a perch: the card frames the pet by you, and one hopping up after it
  // framed went out of the card's top)
  const seed = 7;
  let sec = 1.7e9;
  while (idleAct(seed, sec).act !== "perch") sec += ACT_S;
  const make = () => {
    const root = new THREE.Group(), body = new THREE.Group(), head = new THREE.Group();
    head.position.y = 1.6;
    body.add(head);
    root.add(body);
    const c = createCompanion({ root, body, spots: () => ({ head, seatY: 0.4, hatTop: 0 }), motion: () => ({ speed: 0 }) });
    c.api.seed = seed;
    return { root, c, wear: () => c.wear("w8", new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5)), { typeId: 251 }) }; // (Puff Cloud: it perches)
  };
  const stand = (c, s) => {
    for (let i = 0; i < s * 60; i++) c.update(1 / 60, i / 60);
  };
  const realNow = Date.now;
  const card = make(), out = make();
  try {
    Date.now = () => (sec + 0.5) * 1000;
    card.wear();
    stand(card.c, 5);
    assert.equal(card.c.api.riding, null, "on the card it stands by you");
    assert.ok(card.root.children.some((o) => o.name === "pet"), "beside you, on your root, where the card frames it");
    const scene = new THREE.Scene();
    scene.add(out.root);
    setPetWorld({ scene });
    out.wear();
    stand(out.c, 5);
    assert.equal(out.c.api.riding, "head", "out in a world it hops up on your head for its perch");
  } finally {
    Date.now = realNow;
    card.c.drop();
    out.c.drop();
    setPetWorld(null);
  }
});
