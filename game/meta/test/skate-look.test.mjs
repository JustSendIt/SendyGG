// Sendy Skate's look and feel (UNIVERSE.md §4 "Sendy Skate"), the parts that are maths: the concrete lies under everything
// you ride and nothing grows on it, the fence and the lawn hold and slow a board, every high deck has its rail, the park
// builds whole, and a skater's weight settles instead of shaking itself apart.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import * as THREE from "three";
// (a page's few things the park asks for as it is built: pictures come out blank)
const ctx = new Proxy({}, { get: (t, k) => k in t ? t[k] : k === "measureText" ? () => ({ width: 50 }) : k === "getImageData" || k === "createImageData" ? (...a) => { const [w, h] = a.slice(-2); return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h }; } : () => ({ addColorStop() {} }), set: (t, k, v) => ((t[k] = v), true) });
const el = () => ({ getContext: () => ctx, style: {}, addEventListener() {}, removeEventListener() {}, setAttribute() {}, append() {}, width: 1, height: 1 });
globalThis.document ??= { addEventListener() {}, createElement: el, createElementNS: el, hidden: false, fonts: { ready: Promise.resolve(), load: async () => [] } };
globalThis.window ??= globalThis;
globalThis.addEventListener ??= () => {};
globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {} });
globalThis.location ??= { search: "", href: "http://localhost/" };
const { buildPark, PARKS, LAND_SIZE, slabOver } = await import("../../public/js/meta/skate/park.js");
const { maskOf } = await import("../../public/js/meta/skate/setting.js");
const { atOnce } = await import("../../public/js/engine/breath.js");
const { createBoard, PHYS, seeded, INPUT } = await import("../../public/js/meta/skate/physics.js");
const { buildParkMeshes } = await import("../../public/js/meta/skate/scene.js");
const { createSkateWeight, GRAB_AT, GRIND_AT, pushFoot, SKATE_STANCE } = await import("../../public/js/meta/skate/weight.js");
const { floodTower } = await import("../../public/js/engine/floodtower.js");
const { GRABS, GRINDS } = await import("../../public/js/meta/skate/tricks.js");

const land = buildPark(PARKS.land), island = buildPark(PARKS.island), NONE = { ...INPUT };
const finite = (a) => { for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) return false; return true; };

test("skate look: where the slab ends is worked out only along its edge, and every dot is what it was dot by dot", () => {
  const [W, H] = LAND_SIZE, n = 384, half = THREE.DataUtils.toHalfFloat, deep = (i, j, n, m) => land.slabAt(((i + 0.5) / n) * W, ((j + 0.5) / m) * H);
  const { data } = atOnce(maskOf(land, n)).map.image;
  let off = 0, edge = 0;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const k = Math.min(1, Math.max(0, 0.5 + deep(i, j, n, n) / 4)); (off += data[j * n + i] !== half(k)), (edge += k > 0 && k < 1); }
  assert.equal(off, 0), assert.ok(edge > 2000 && data.length === n * n, `${edge} dots by the edge`);
  // the map's picture: which side each dot is on, each told once (a size no square fits, too)
  for (const [a, b] of [[300, 300], [97, 61]]) {
    const told = new Uint8Array(a * b), asked = { slabAt: (x, z) => (asked.n++, land.slabAt(x, z)), n: 0 };
    let wrong = 0;
    for (const _ of slabOver(asked, a, b, 0, (i, j, d) => (told[j * a + i]++, (wrong += d > 0 !== deep(i, j, a, b) > 0)))) void _;
    assert.equal(wrong, 0), assert.ok(told.every((k) => k === 1)), assert.ok(asked.n < a * b * 0.45, `${asked.n} asked of ${a * b}`);
  }
});

test("skate look: the concrete is under every feature and every drop-in spot, and nothing grows on it", () => {
  for (const s of land.spots) assert.ok(land.slabAt(s.x, s.z) > 1, `${s.name}: ${land.slabAt(s.x, s.z).toFixed(1)} m`);
  for (const q of land.pieces) {
    if (q.p.hide || q.p.guard != null) continue;
    const [x0, z0, x1, z1] = q.box;
    for (const [x, z] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1], [(x0 + x1) / 2, (z0 + z1) / 2]]) assert.ok(land.slabAt(x, z) > 0, `${q.p.name ?? q.p.kind} at ${x.toFixed(0)}, ${z.toFixed(0)}: ${land.slabAt(x, z).toFixed(1)} m`);
  }
  const g = land.garden, F = land.fence;
  assert.ok(g.trees.length > 60 && g.lamps.length > 12 && g.benches.length > 6, `${g.trees.length} trees, ${g.lamps.length} lamps, ${g.benches.length} benches`);
  for (const t of g.trees) assert.ok(land.slabAt(t.x, t.z) < -0.8, `a tree ${land.slabAt(t.x, t.z).toFixed(1)} m from the concrete's edge`);
  for (const o of [...g.lamps, ...g.benches]) assert.ok(land.slabAt(o.x, o.z) < 0.4 && o.x > F[0] && o.x < F[2] && o.z > F[1] && o.z < F[3], JSON.stringify(o));
});

test("skate look: the fence holds a board, rolling and in the air, from every side", () => {
  const F = land.fence;
  for (const [x, z, ry] of [[200, F[3] - 14, 0], [F[2] - 12, 330, Math.PI / 2], [F[0] + 12, 330, -Math.PI / 2], [300, F[1] + 12, Math.PI]]) for (const jump of [false, true]) {
    const b = createBoard(land, { rand: seeded(5) });
    b.place(x, z, ry), (b.state.sp = 13);
    const S = b.state;
    (S.vx = 13 * S.d[0]), (S.vz = 13 * S.d[2]);
    for (let i = 0; i < 240; i++) {
      b.step(1 / 60, { ...NONE, jumpHeld: jump && i > 4 && i < 26 });
      assert.ok(S.x > F[0] - 0.05 && S.x < F[2] + 0.05 && S.z > F[1] - 0.05 && S.z < F[3] + 0.05, `out at ${S.x.toFixed(1)}, ${S.z.toFixed(1)} (${jump ? "jumped" : "rolled"})`);
    }
  }
});

test("skate look: grass slows you, concrete doesn't, and the island has no lawn", () => {
  const far = (park, x, z, ry) => { const b = createBoard(park, { rand: seeded(5) }); b.place(x, z, ry); const S = b.state; S.sp = 8; for (let i = 0; i < 60; i++) b.step(1 / 60, NONE); return [S.sp, S.lawn]; };
  let lawn = null;
  for (let x = 150; x < 430 && !lawn; x += 6) for (let z = 160; z < 400 && !lawn; z += 6) if ([0, 2, 4, 6, 8].every((d) => land.slabAt(x, z + d) < -1.5) && !land.garden.trees.some((t) => Math.hypot(t.x - x, t.z - z - 4) < 6)) lawn = [x, z];
  const [slow, on] = far(land, ...lawn, 0), [fast, off] = far(land, 240, 398, Math.PI), [isle, sand] = far(island, 0, 0, 0);
  assert.ok(on && slow < 6.6, `on the grass ${slow.toFixed(1)} m/s`);
  assert.ok(!off && fast > 7.4, `on the concrete ${fast.toFixed(1)} m/s`);
  assert.ok(!sand && isle > 7, `on the island ${isle.toFixed(1)} m/s`);
});

test("skate look: every deck a fall from would hurt has its rail, and you still drop in the other way", () => {
  for (const park of [land, island]) for (const q of park.pieces) if ((q.p.kind === "quarter" && q.p.H >= 1.6) || q.p.kind === "profile") {
    const top = q.p.kind === "profile" ? q.p.prof.top : q.p.H;
    assert.ok(park.pieces.some((g) => g.p.guard != null && Math.abs(g.p.guard - top) < 0.06 && Math.hypot(g.p.x - q.p.x, g.p.z - q.p.z) < 14), `${q.p.name ?? q.p.kind} ${top} m`);
  }
  const vert = land.spots.find((s) => s.id === "vert"), b = createBoard(land, { rand: seeded(5) });
  b.place(vert.x, vert.z, vert.ry, vert.y);
  for (let i = 0; i < 150; i++) b.step(1 / 60, { ...NONE, push: i < 60 ? 1 : 0 });
  assert.ok(b.state.y < 1.5, `still up at ${b.state.y.toFixed(1)} m`);
});

test("skate look: both parks build whole at low and high quality, every corner a number", () => {
  for (const park of [land, island]) for (const low of [true, false]) {
    const root = buildParkMeshes(park, { size: LAND_SIZE, look: { low, mask: null, art: null } }), m = new THREE.Matrix4();
    let meshes = 0, tris = 0;
    root.traverse((o) => {
      if (!o.geometry) return;
      meshes++;
      const P = o.geometry.attributes.position, N = o.geometry.attributes.normal, U = o.geometry.attributes.uv;
      assert.ok(finite(P.array) && (!N || finite(N.array)) && (!U || finite(U.array)), o.name || o.material?.name);
      tris += ((o.geometry.index?.count ?? P.count) / 3) * (o.count ?? 1);
      if (o.isInstancedMesh) for (let i = 0; i < o.count; i++) o.getMatrixAt(i, m), assert.ok(finite(m.elements), o.name);
    });
    assert.ok(meshes >= 5 && meshes < 60 && tris < 400_000, `${meshes} meshes, ${Math.round(tris)} triangles`);
    root.dispose();
  }
});

test("skate look: every grab and grind has its own hold on the board", () => {
  assert.deepEqual(Object.keys(GRAB_AT).sort(), Object.keys(GRABS).sort());
  assert.deepEqual(Object.keys(GRIND_AT).sort(), Object.keys(GRINDS).sort());
});

const at = () => ({ at: new THREE.Vector3(), q: new THREE.Quaternion(), P: new THREE.Vector3(), Q: new THREE.Quaternion(), speed: 0, crouch: 0, phase: "ride", t: 0, pop: false, flip: null, grab: null, grind: null, bal: 0, kick: 0, hard: 0 });
const put = (s, x, y, z, yaw = 0) => { s.at.set(x, y, z), s.P.copy(s.at), s.q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), s.Q.copy(s.q); };

test("skate look: the knees give on a landing and stand back up, at any frame rate", () => {
  for (const fps of [20, 60, 144]) {
    const w = createSkateWeight(new THREE.Group()), s = at(), dt = 1 / fps;
    let low = 9, last = 0;
    for (let t = 0; t < 3; t += dt) {
      const air = t < 0.6;
      put(s, 0, air ? 1.2 * Math.sin((t / 0.6) * Math.PI) : 0, t * 6), (s.speed = 6), (s.phase = air ? "air" : "ride"), (s.t = t), (s.pop = true), (s.hard = air ? 0 : 6);
      w.step(s, dt, t);
      if (!air) low = Math.min(low, w.hips.y);
      last = w.hips.y;
      assert.ok(finite([w.hips.x, w.hips.y, w.hips.z, w.lean, w.nod, w.twist, w.stand.position.y]), `at ${t.toFixed(2)} s`);
      assert.ok(w.hips.y >= SKATE_STANCE.legs[0] - 1e-6 && w.hips.y < 0.45, `hips ${w.hips.y}`);
    }
    assert.ok(low < -0.13 && last > -0.07, `${fps} fps: down to ${low.toFixed(2)}, settled at ${last.toFixed(2)}`);
  }
});

test("skate look: a skater leans into the turn, both ways, with their feet still on the deck", () => {
  const lean = (dir) => {
    const w = createSkateWeight(new THREE.Group()), s = at();
    let x = 0, z = 0, yaw = 0;
    for (let i = 0; i < 90; i++) (yaw += (dir * 1.4) / 60), (x += (Math.sin(yaw) * 7) / 60), (z += (Math.cos(yaw) * 7) / 60), put(s, x, 0, z, yaw), (s.speed = 7), w.step(s, 1 / 60, i / 60);
    for (const k of ["Leg_L", "Leg_R"]) assert.ok(Math.abs(w.touch[k].at.y - SKATE_STANCE.deck) < 0.01 && Math.abs(Math.abs(w.touch[k].at.z) - SKATE_STANCE.feet) < 0.01, k);
    return [w.lean, w.hips.x];
  };
  const [l, lx] = lean(1), [r, rx] = lean(-1);
  assert.ok(l < -0.2 && r > 0.2 && Math.abs(l + r) < 0.02 && lx > 0 && rx < 0, `${l.toFixed(2)} ${r.toFixed(2)}`);
});

test("skate look: a push steps down, sweeps back along the ground and climbs home; a flip clears the feet", () => {
  assert.ok(pushFoot(0).on === 0 && pushFoot(1).on < 1e-9);
  let prev = 9;
  for (let k = 0.26; k < 0.7; k += 0.04) { const f = pushFoot(k); assert.ok(f.down === 1 && f.on > 0.99 && f.lift < 1e-9 && f.z < prev, `${k}`); prev = f.z; }
  const w = createSkateWeight(new THREE.Group()), s = at();
  for (let i = 0; i <= 30; i++) {
    put(s, 0, 1, i * 0.1), (s.speed = 6), (s.phase = "air"), (s.t = i / 60), (s.flip = { k: i / 30, roll: 1 });
    w.step(s, 1 / 60, i / 60);
    const gap = Math.min(w.touch.Leg_L.at.y, w.touch.Leg_R.at.y) - SKATE_STANCE.deck - w.float;
    if (i === 15) assert.ok(gap > 0.14, `${gap.toFixed(2)} m over the board`); // (half its width, as it goes round)
    if (i === 0 || i === 30) assert.ok(Math.abs(gap) < 0.03, "the catch");
  }
});

test("skate look: a grab's hand is the one it's named for, and it lets go on the ground", () => {
  for (const [id, hand] of [["indy", "Shoulder_L"], ["melon", "Shoulder_R"], ["tailgrab", "Shoulder_L"], ["nosegrab", "Shoulder_R"]]) {
    const w = createSkateWeight(new THREE.Group()), s = at();
    for (let i = 0; i < 30; i++) put(s, 0, 2, i * 0.1), (s.phase = "air"), (s.t = i / 60), (s.grab = id), w.step(s, 1 / 60, i / 60);
    assert.ok(w.touch[hand]?.w > 0.9 && !w.touch[hand === "Shoulder_L" ? "Shoulder_R" : "Shoulder_L"], id);
    (s.phase = "ride"), (s.grab = null), w.step(s, 1 / 60, 1);
    assert.ok(!w.touch.Shoulder_L && !w.touch.Shoulder_R, id);
    const mo = {};
    w.wear(mo, s), w.off(mo);
    assert.ok(mo.touch === null && mo.hips === null && mo.boardLean === undefined);
  }
});

test("skate look: the stands' seats and a floodlight tower stay cheap, and stand where they're put", async () => {
  const src = await readFile(new URL("../../public/js/engine/grandstand.js", import.meta.url), "utf8");
  assert.ok(/for \(let b = 0; b < blocks; b\+\+\)/.test(src), "each stand's seats are their own mesh, so the ones behind you aren't drawn");
  const T = floodTower(14, { cols: 4, wide: 0.45 }), size = (l) => l.reduce((a, g) => (g.computeBoundingBox(), a.union(g.boundingBox)), new THREE.Box3());
  const f = size(T.frame), l = size(T.lamps), tris = [...T.frame, ...T.lamps].reduce((a, g) => a + (g.index?.count ?? g.attributes.position.count) / 3, 0);
  assert.equal(T.lamps.length, 8);
  assert.ok(Math.abs(f.min.y) < 0.05 && l.min.y > 13.5 && l.max.y < 16, `${f.min.y} ${l.min.y} ${l.max.y}`);
  assert.ok(tris < 9000, `${tris} triangles`);
});
