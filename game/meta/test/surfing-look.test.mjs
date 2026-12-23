// Send Surfing's look and feel (UNIVERSE.md §4 "Send Surfing"), the parts that are maths: every shore builds whole at each
// quality with nothing on it that isn't a number or is far bigger than it should be, the land leaves the sea its room, a
// surfer's weight settles instead of shaking itself apart, and two surfers on one wave never go through each other.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
// (a page's few things a shore asks for as it is built: pictures come out blank)
const ctx = new Proxy({}, { get: (t, k) => k in t ? t[k] : k === "measureText" ? () => ({ width: 50 }) : k === "getImageData" || k === "createImageData" ? (...a) => { const [w, h] = a.slice(-2); return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h }; } : k.startsWith?.("create") ? () => ({ addColorStop() {} }) : () => {}, set: (t, k, v) => ((t[k] = v), true) });
const el = () => ({ getContext: () => ctx, style: {}, addEventListener() {}, removeEventListener() {}, setAttribute() {}, append() {}, width: 1, height: 1 });
globalThis.document ??= { addEventListener() {}, createElement: el, createElementNS: el, hidden: false, fonts: { ready: Promise.resolve(), load: async () => [] } };
globalThis.window ??= globalThis;
globalThis.Image ??= class { addEventListener() {} decode() { return Promise.resolve(); } };
globalThis.addEventListener ??= () => {};
globalThis.requestAnimationFrame ??= () => 0;
globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {} });
globalThis.location ??= { search: "", href: "http://localhost/" };
const { SPOT_IDS, spotOf } = await import("../../public/js/surfing/spots.js");
const { LOOKS, moodOf } = await import("../../public/js/surfing/looks.js");
const { createShore } = await import("../../public/js/surfing/shore.js");
const { shoreOf } = await import("../../public/js/surfing/scene.js");
const { MOODS } = await import("../../public/js/engine/cinema.js");
const { STAND, createSurfWeight } = await import("../../public/js/surfing/weight.js");
const { RIDE, createRider } = await import("../../public/js/surfing/rider.js");
const { createSurfer, surferInput } = await import("../../public/js/surfing/npc.js");
const { createTrain } = await import("../../public/js/surfing/wave.js");
const { mulberry } = await import("../../public/js/helpers.js");

const stage = () => {
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog("#ffffff", 1, 100);
  const E = { scene, camera: new THREE.PerspectiveCamera(), renderer: { capabilities: { getMaxAnisotropy: () => 4 }, info: { render: {} }, initTexture() {}, getPixelRatio: () => 1 } };
  return { E, light: { dir: new THREE.Vector3(0.4, 0.7, 0.3).normalize(), setMood() {}, key: new THREE.DirectionalLight(), hemi: new THREE.HemisphereLight(), mood: { sun: [40, 30, "#fff1d8", 3.2] } } };
};
const finite = (a) => { for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) return false; return true; };

for (const id of SPOT_IDS) test(`surfing look: ${id} builds at low and high quality, every piece a sound size, the water clear of it`, () => {
  const spot = spotOf(id), L = LOOKS[id];
  assert.ok(L && MOODS[moodOf(spot)[0]], "its light");
  assert.ok(moodOf(spot)[1].sun.slice(0, 2).every(Number.isFinite), "its sun");
  for (const tier of [1, 3]) {
    const { E, light } = stage(), m = new THREE.Matrix4(), s = new THREE.Vector3(), { z0, span } = shoreOf(spot);
    const S = createShore({ E: Object.assign(E, { tier }), light, spot, L, z0, span });
    let meshes = 0;
    S.group.traverse((o) => {
      if (!o.geometry) return;
      meshes++;
      assert.ok(finite(o.geometry.attributes.position?.array ?? []), `${o.name || o.type}: a corner that is no number (quality ${tier})`);
      if (o.isInstancedMesh) for (let i = 0; i < o.count; i++) o.getMatrixAt(i, m), s.setFromMatrixScale(m), assert.ok(finite(m.elements) && Math.max(s.x, s.y, s.z) < 260, `${o.name || o.material?.name}: ${s.toArray()}`);
    });
    assert.ok(meshes > 8, `${meshes} pieces`);
    // the break itself, where they surf, is open water the whole length of it
    for (let x = 0; x < span; x += 23) for (let z = -40; z < z0 - 30; z += 31) assert.ok(S.heightAt(spot.dir * x, z) < 0, `land in the break at ${x}, ${z}`);
    S.cull(new THREE.Vector3(0, 3, 0)), S.update(0.03, 1, E.camera), S.dispose();
  }
});

test("surfing feel: a surfer's weight stays in bounds through a whole wave, feet over the deck", () => {
  const spot = spotOf("sunrise"), train = createTrain(spot, 7), r = createRider({ train, dir: spot.dir, g: spot.g, random: mulberry(3) }), brain = createSurfer("hard", mulberry(5));
  const root = new THREE.Group(), deck = new THREE.Group();
  root.add(deck);
  const w = createSurfWeight(root, deck, 1);
  assert.equal(w.pads.length, 2);
  assert.ok(Math.abs(w.pads[0].position.z - w.pads[1].position.z) > 0.5, "a stance apart");
  let stood = 0, most = 0;
  for (let k = 0, t = 0; k < 60 * 60; k++, t += 1 / 60) {
    r.step(1 / 60, t, surferInput(brain, r.state, spot.dir, 1 / 60));
    const s = r.state;
    root.position.set(spot.dir * s.X, s.y, s.z);
    const o = w.step({ x: root.position.x, phase: s.phase, psi: s.psi, lean: s.lean, crouch: s.crouch, V: s.V, dir: spot.dir, tube: s.tube }, -s.lean * spot.dir, 1 / 60, t);
    if (k % 700 === 350) w.knock(1, 1);
    assert.ok([o.lean, o.lift, o.twist, o.nod, o.wob, o.chop, o.up].every(Number.isFinite), `at ${t.toFixed(1)} s`);
    assert.ok(o.lift >= STAND.legs[0] - 1e-9 && o.lift <= STAND.legs[1] + 1e-9 && Math.abs(o.lean) < 2.2 && Math.abs(o.twist) < 1.8, `lean ${o.lean}, twist ${o.twist}`);
    if (s.phase === "ride" && s.rideT > 1) (stood += o.touch.Leg_L.w > 0.9 && o.touch.Leg_R.w > 0.9 ? 1 : 0), most++;
  }
  assert.ok(most > 600 && stood / most > 0.97, `planted ${stood} of ${most}`);
});

test("surfing: surfers on one wave are pushed apart, slowed no more than a nudge, and fall no more for it", () => {
  const spot = spotOf("sunrise"), train = createTrain(spot, 7);
  const heat = (bumps) => {
    const rs = [0, 1, 2].map((i) => createRider({ train, dir: spot.dir, g: spot.g, slot: 0, random: mulberry(9 + i) })), brains = rs.map((_, i) => createSurfer("medium", mulberry(20 + i)));
    const all = rs.map((r) => r.state), out = { met: 0, long: 0, falls: 0 };
    for (let k = 0, t = 0, run = 0; k < 30 * 240; k++, t += 1 / 30) {
      rs.forEach((r, i) => (out.falls += r.step(1 / 30, t, surferInput(brains[i], r.state, spot.dir, 1 / 30)).filter((e) => e.type === "wipe").length));
      for (const r of bumps ? rs : []) {
        const v = r.state.V, hits = r.bump(all, 1 / 30, t).length;
        out.met += hits;
        assert.ok(Math.abs(r.state.V - v) <= 3 * Math.max(1, hits), "a nudge");
        assert.ok([r.state.X, r.state.y, r.state.z, r.state.v, r.state.V, r.state.psi].every(Number.isFinite));
      }
      let d = 9;
      for (let i = 0; i < 3; i++) for (let j = 0; j < i; j++) { const a = all[i], b = all[j]; if (a.phase === "ride" && b.phase === "ride" && a.j === b.j && Math.min(a.rideT, b.rideT) > 1.2) d = Math.min(d, Math.hypot(a.X - b.X, a.y - b.y, a.z - b.z)); }
      run = d < RIDE.body * 0.6 ? run + 1 / 30 : 0;
      out.long = Math.max(out.long, run);
    }
    return out;
  };
  const free = heat(false), solid = heat(true);
  assert.ok(solid.met > 10, `they met (${solid.met})`);
  assert.ok(solid.long < 0.7 && solid.long < free.long, `inside each other for ${solid.long.toFixed(2)} s (${free.long.toFixed(2)} s with nothing between them)`);
  assert.ok(solid.falls <= free.falls + 3, `${solid.falls} falls (${free.falls})`);
  if (process.env.SHOW) console.log({ free, solid });
});
