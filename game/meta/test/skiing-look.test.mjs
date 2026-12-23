// Send Skiing's look and feel (UNIVERSE.md §4 "Send Skiing"), the parts that are maths: every hill builds whole at each
// quality with nothing on it that isn't a number or is far bigger than it should be, the sleds are sound, a skier's weight
// settles instead of shaking itself apart, and a pack of computer racers never goes through one another.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
// (a page's few things a course asks for as it is built: pictures come out blank)
const ctx = new Proxy({}, { get: (t, k) => k in t ? t[k] : k === "measureText" ? () => ({ width: 50 }) : k === "getImageData" || k === "createImageData" ? (...a) => { const [w, h] = a.slice(-2); return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h }; } : () => ({ addColorStop() {} }), set: (t, k, v) => ((t[k] = v), true) });
const el = () => ({ getContext: () => ctx, style: {}, addEventListener() {}, removeEventListener() {}, setAttribute() {}, append() {}, width: 1, height: 1 });
globalThis.document ??= { addEventListener() {}, createElement: el, createElementNS: el, hidden: false, fonts: { ready: Promise.resolve(), load: async () => [] } };
globalThis.window ??= globalThis;
globalThis.addEventListener ??= () => {};
globalThis.requestAnimationFrame ??= () => 0;
globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {} });
globalThis.location ??= { search: "", href: "http://localhost/" };
const { courseOf, COURSE_IDS } = await import("../../public/js/skiing/courses.js");
const { buildSkiScene } = await import("../../public/js/skiing/scene.js");
const { RUNNERS, SEAT, sledMesh } = await import("../../public/js/skiing/sledview.js");
const { leanOf, spring } = await import("../../public/js/skiing/weight.js");
const { ROOM, createSkier, flank, makeRoom, shoulders, skateInput, skierInput } = await import("../../public/js/skiing/npc.js");
const { createMotor, motorInput } = await import("../../public/js/skiing/motor.js");
const { createSkate } = await import("../../public/js/skiing/skate.js");
const { createRide } = await import("../../public/js/meta/ski/ride.js");

const stage = () => {
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog("#ffffff", 1, 100);
  const E = { scene, camera: new THREE.PerspectiveCamera(), renderer: { capabilities: { getMaxAnisotropy: () => 4 }, info: { render: {} }, initTexture() {}, getPixelRatio: () => 1 } };
  return { E, light: { dir: new THREE.Vector3(0.4, 0.7, 0.3).normalize(), setMood() {}, key: new THREE.DirectionalLight(), hemi: new THREE.HemisphereLight(), mood: { sun: [40, 30, "#fff1d8", 3.2], sky: ["#cfe4ff", "#6b7a58", 1] } } };
};
const finite = (a) => { for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) return false; return true; };

for (const id of COURSE_IDS) test(`skiing look: ${id} builds at low and high quality, every piece a sound size`, () => {
  for (const tier of [1, 3]) {
    const { E, light } = stage(), m = new THREE.Matrix4(), s = new THREE.Vector3(), K = courseOf(id);
    const w = buildSkiScene({ E: Object.assign(E, { tier }), light, K });
    let meshes = 0;
    E.scene.traverse((o) => {
      if (!o.geometry) return;
      meshes++;
      assert.ok(finite(o.geometry.attributes.position?.array ?? []), `${o.name || o.type}: a corner that is no number (quality ${tier})`);
      if (o.isInstancedMesh) for (let i = 0; i < o.count; i++) o.getMatrixAt(i, m), s.setFromMatrixScale(m), assert.ok(finite(m.elements) && Math.max(s.x, s.y, s.z) < 60, `${o.name || o.material?.name}: a piece ${Math.round(Math.max(s.x, s.y, s.z))} times its size`);
    });
    assert.ok(meshes > 8, `${meshes} pieces`);
    // what you stand on is what you see: the drawn snow is never far off the snow that's skied (a mogul's troughs aside)
    for (let z = K.z0 + 20; z < K.z1 - 20; z += 37) assert.ok(Math.abs(w.surfaceAt(K.cx(z), z) - (K.heightAt(K.cx(z), z) - (K.track ? 0 : K.digAt(K.cx(z), z)))) < 0.6, `z ${Math.round(z)}`);
    w.dispose?.();
  }
});

test("skiing look: each sled is whole, and its rider and runners have their places", () => {
  for (const kind of ["bob", "skeleton", "luge"]) {
    const g = sledMesh(kind, { color: "#101418", trim: "#c6f000" }), box = new THREE.Box3().setFromObject(g), size = box.getSize(new THREE.Vector3());
    g.traverse((o) => o.geometry && assert.ok(finite(o.geometry.attributes.position.array) && finite(o.geometry.attributes.normal.array), kind));
    assert.ok(box.min.y > -0.05 && box.min.y < 0.08 && size.z > 1 && size.z < 4.2 && size.y < 1.6, `${kind}: ${size.toArray().map((v) => v.toFixed(2))}`);
    assert.ok(SEAT[kind] && RUNNERS[kind] * 2 < size.x + 0.05, kind);
    g.userData.dispose();
  }
});

test("skiing feel: a skier's weight settles, and leans into the turn", () => {
  for (const dt of [1 / 120, 1 / 60, 1 / 20, 1 / 8]) {
    const s = [0, 0];
    for (let t = 0; t < 4; t += dt) spring(s, 1, 14, 0.7, dt), assert.ok(Number.isFinite(s[0]) && Math.abs(s[0]) < 2.2, `dt ${dt}`);
    assert.ok(Math.abs(s[0] - 1) < 0.03, `dt ${dt}: ${s[0]}`);
  }
  assert.ok(Math.abs(leanOf(0, 1)) < 0.05 && Math.abs(leanOf(20, 0)) < 1e-9, "upright standing still, or straight down");
  assert.equal(Math.sign(leanOf(18, 0.8)), -Math.sign(leanOf(18, -0.8)));
  assert.ok(Math.abs(leanOf(40, 6)) < 1.3, "never past lying down");
});

/** Seven racers down a course as the server drives them: how close two ever came (0 … 1 of a body), gates missed, falls. */
function pack(id, secs) {
  let seed = 11;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647, K = courseOf(id), dt = 1 / 30;
  const xs = K.slots.slice(0, 7).map((g) => {
    const ride = K.motor ? createMotor({ K }) : K.rink ? createSkate({ K }) : createRide({ heightAt: K.heightAt, normalAt: K.normalAt, treeAt: K.treeAt, railAt: K.railAt, pipeAt: K.pipeAt });
    ride.place(g.x, K.heightAt(g.x, g.z), g.z, g.heading ?? 0, 0);
    return { ride, d: createSkier("hard", random), inp: {} };
  });
  const all = xs.map((x) => x.ride.s);
  let least = 9, falls = 0;
  for (let t = 0; t < secs; t += dt) {
    for (const x of xs) makeRoom(x.d, x.ride.s, K, all, dt);
    for (const x of xs) {
      if (t < x.d.react) continue;
      const s = x.ride.s, i = K.motor ? motorInput(x.d, s, K, dt, x.inp) : K.rink ? skateInput(x.d, s, K, dt, x.inp) : skierInput(x.d, s, K, dt, x.inp);
      for (const e of (K.rink && !K.motor ? x.ride.step(dt, i, x.d.legs, i.sprint) : x.ride.step(dt, i)) ?? []) if (e.type === "crash") falls++;
    }
    for (let i = 0; i < 7; i++) for (let j = i + 1; j < 7; j++) {
      if (!K.motor) shoulders(all[i], all[j]);
      else {
        const p = flank(all[i], all[j]);
        if (p) xs[i].ride.nudge(p.x * 0.5, p.z * 0.5), xs[j].ride.nudge(-p.x * 0.5, -p.z * 0.5);
      }
      if (t < 3) continue;
      const p = K.motor ? flank(all[i], all[j]) : null;
      least = Math.min(least, K.motor ? 1 - (p ? p.over / 1.2 : 0) : Math.hypot(all[i].x - all[j].x, all[i].z - all[j].z) / ROOM.body);
    }
  }
  return { least, falls, far: Math.min(...all.map((s) => s.z)) };
}
for (const id of ["slalom", "bunny", "snowcross", "snowbike", "shorttrack"]) test(`skiing feel: a pack on ${id} never goes through itself`, () => {
  const r = pack(id, 24);
  assert.ok(r.least > 0.55, `two came to ${(r.least * 100).toFixed(0)}% of a body apart`);
  assert.equal(r.falls, 0);
});
