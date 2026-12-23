// 3D sound (public/js/engine/audio/space.js): the distance law and its range, the listener riding the camera (and
// pulled to within a few metres of your head), where a source sits for it (left, right, ahead, behind), the equal-power
// pan law, the panner pool's choices (free, new, stolen from the farthest, dropped) and the live pool on a stand-in
// AudioContext: culling past hearing, never more than 24 panners, equal power on low quality, centred with 3D off.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { HEAR, RING, bearing, createSpace, distGain, equalPower, listenerPose, pickSlot, rangeOf, ringGains, whereOf } from "../../public/js/engine/audio/space.js";

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} ≈ ${b}`);
/** A camera at `pos` turned `yaw` (radians, three.js rotation.y) and pitched `pitch`. */
function camAt(pos, yaw = 0, pitch = 0) {
  const c = new THREE.PerspectiveCamera();
  c.position.set(...pos);
  c.rotation.set(pitch, yaw, 0, "YXZ");
  c.updateMatrixWorld();
  return c;
}

test("the distance law: full loudness inside ref, the inverse law past it, nothing past the range", () => {
  near(distGain(0), 1);
  near(distGain(HEAR.ref), 1);
  near(distGain(HEAR.ref * 3), HEAR.ref / (HEAR.ref + HEAR.rolloff * HEAR.ref * 2));
  let prev = 2;
  for (let d = 0; d < 130; d += 5) {
    const g = distGain(d);
    assert.ok(g <= prev, `quieter further off (${d} m)`);
    prev = g;
  }
  assert.equal(distGain(HEAR.max + 1), 0);
  assert.equal(distGain(50, { range: 40 }), 0);
  assert.equal(distGain(NaN), 0);
  // a loud source (a car: ref 14) is louder at the same distance
  assert.ok(distGain(40, { ref: 14 }) > distGain(40));
});

test("a sound's range is where the law drops under the floor, never past HEAR.max", () => {
  for (const [ref, rolloff] of [[2, 1.1], [4, 1.1], [3, 2]]) {
    const r = rangeOf(ref, rolloff);
    assert.ok(r <= HEAR.max);
    if (r < HEAR.max) near(distGain(r, { ref, rolloff, range: Infinity }), HEAR.floor, 1e-9);
  }
  assert.equal(rangeOf(14, 0.7), HEAR.max);
});

test("the listener rides the camera: its facing, its up, and its place in first person", () => {
  const L = listenerPose(camAt([3, 2, 1]).matrixWorld.elements);
  near(L.x, 3), near(L.y, 2), near(L.z, 1);
  near(L.fx, 0), near(L.fy, 0), near(L.fz, -1); // a three.js camera looks down −Z
  near(L.ux, 0), near(L.uy, 1), near(L.uz, 0);
  // turned a quarter left (yaw +90°): it faces −X
  const T = listenerPose(camAt([0, 0, 0], Math.PI / 2).matrixWorld.elements);
  near(T.fx, -1), near(T.fz, 0);
  // pitched down 30°: forward dips, up leans forward, both unit length
  const D = listenerPose(camAt([0, 0, 0], 0, -Math.PI / 6).matrixWorld.elements);
  near(D.fy, -0.5), near(Math.hypot(D.fx, D.fy, D.fz), 1), near(Math.hypot(D.ux, D.uy, D.uz), 1);
  near(D.fx * D.ux + D.fy * D.uy + D.fz * D.uz, 0);
});

test("the third-person camera's ears are pulled to within a few metres of your head", () => {
  const head = { x: 0, y: 1.4, z: 0 };
  const cam = camAt([0, 4, 8]); // behind and above you
  const L = listenerPose(cam.matrixWorld.elements, head);
  near(Math.hypot(L.x - head.x, L.y - head.y, L.z - head.z), HEAR.near);
  // on the line from your head to the camera
  const d = Math.hypot(0, 4 - 1.4, 8);
  near(L.y, 1.4 + (2.6 / d) * HEAR.near), near(L.z, (8 / d) * HEAR.near);
  // first person (the camera at your eyes) stays where it is
  const F = listenerPose(camAt([0, 1.5, 0]).matrixWorld.elements, head);
  near(F.y, 1.5);
});

test("where a source sits: left of the camera is left, behind is behind, whichever way it faces", () => {
  const L = listenerPose(camAt([0, 0, 0]).matrixWorld.elements);
  assert.ok(bearing(L, { x: -5, y: 0, z: 0 }).right < -0.99, "−X is left of a camera facing −Z");
  assert.ok(bearing(L, { x: 5, y: 0, z: 0 }).right > 0.99);
  assert.ok(bearing(L, { x: 0, y: 0, z: -5 }).ahead > 0.99);
  assert.ok(bearing(L, { x: 0, y: 0, z: 5 }).ahead < -0.99);
  near(bearing(L, { x: 0, y: 0, z: -5 }).d, 5);
  // turned a quarter left (facing −X), +Z is now on its left and −Z on its right
  const T = listenerPose(camAt([0, 0, 0], Math.PI / 2).matrixWorld.elements);
  assert.ok(bearing(T, { x: 0, y: 0, z: 6 }).right < -0.99);
  assert.ok(bearing(T, { x: 0, y: 0, z: -6 }).right > 0.99);
  assert.ok(bearing(T, { x: -6, y: 0, z: 0 }).ahead > 0.99);
  // a source at the ears: no direction
  assert.deepEqual(bearing(T, { x: 0, y: 0, z: 0 }), { d: 0, right: 0, ahead: 0 });
});

test("the equal-power pan law: centred is −3 dB each side, hard left is all left", () => {
  const c = equalPower(0);
  near(c.l, Math.SQRT1_2), near(c.r, Math.SQRT1_2);
  near(equalPower(-1).l, 1), near(equalPower(-1).r, 0, 1e-12);
  near(equalPower(1).r, 1);
  for (const x of [-1, -0.4, 0.3, 1]) near(equalPower(x).l ** 2 + equalPower(x).r ** 2, 1); // constant power
  assert.ok(equalPower(-0.5).l > equalPower(-0.5).r);
});

test("the pool: a free slot first, a new one under the cap, the farthest stolen, else dropped", () => {
  const busy = (d, pin = false) => ({ until: 10, d, pin });
  assert.deepEqual(pickSlot([busy(5), { until: 1, d: 9, pin: false }], 2, 3), { i: 1, steal: false });
  assert.deepEqual(pickSlot([busy(5)], 2, 3, 4), { i: 1, steal: false });
  const full = [busy(5), busy(40), busy(12), busy(80, true)];
  assert.deepEqual(pickSlot(full, 2, 3, 4), { i: 1, steal: true }, "the farthest one-shot (not the pinned emitter)");
  assert.equal(pickSlot(full, 2, 50, 4), null, "every one-shot nearer: dropped");
  assert.equal(pickSlot([busy(1, true), busy(2, true)], 2, 0.5, 2), null, "emitters are never stolen");
  // a pinned slot is never free, whatever its time
  assert.deepEqual(pickSlot([{ until: 0, d: 1, pin: true }], 2, 3, 1), null);
});

test("whereOf: a point as given, an Object3D's world position, a function's answer", () => {
  const p = { x: 1, y: 2, z: 3 };
  assert.equal(whereOf(p), p);
  const g = new THREE.Group();
  g.position.set(4, 5, 6);
  const o = new THREE.Object3D();
  o.position.set(1, 0, 0);
  g.add(o);
  g.updateMatrixWorld();
  assert.deepEqual({ ...whereOf(o) }, { x: 5, y: 5, z: 6 });
  assert.deepEqual(whereOf(() => ({ x: 7, y: 8, z: 9 })), { x: 7, y: 8, z: 9 });
  assert.equal(whereOf(null), null);
});

// --- the live pool on a stand-in AudioContext ---------------------------------------------------------------------
function param(v = 0) {
  return { value: v, setTargetAtTime(x) { this.value = x; }, setValueAtTime(x) { this.value = x; } };
}
const settle = () => new Promise((r) => setTimeout(r, 200)); // (a faded route is disconnected 150 ms on)
/** Where a sound's input goes: through its fading route (a gain) to the panner (or the bus). */
const via = (n) => [...[...n.out][0].out][0];
function fakeCtx({ hrtf = true } = {}) {
  const made = { panners: [], gains: [] };
  const node = () => ({ out: new Set(), connect(n) { this.out.add(n); return n; }, disconnect(n) { n ? this.out.delete(n) : this.out.clear(); } });
  const ctx = {
    currentTime: 0,
    state: "running",
    listener: { positionX: param(), positionY: param(), positionZ: param(), forwardX: param(), forwardY: param(), forwardZ: param(-1), upX: param(), upY: param(1), upZ: param() },
    createPanner() {
      let model = "equalpower";
      const p = Object.assign(node(), { positionX: param(), positionY: param(), positionZ: param(), refDistance: 1, rolloffFactor: 1, maxDistance: 10000, distanceModel: "inverse" });
      Object.defineProperty(p, "panningModel", { get: () => model, set: (v) => (model = hrtf || v !== "HRTF" ? v : model) });
      made.panners.push(p);
      return p;
    },
    createBiquadFilter() {
      return Object.assign(node(), { type: "lowpass", frequency: param(350), Q: param(1) });
    },
    createGain() {
      const g = Object.assign(node(), { gain: param(1) });
      made.gains.push(g);
      return g;
    },
  };
  return { ctx, made, out: node() };
}

// a voice's gains into the ring (its door → its muffle → one gain per speaker)
const shares = (input) => {
  const door = [...input.out][0], lp = [...door.out][0];
  return [...lp.out].map((g) => g.gain.value);
};
const muffle = (input) => [...[...input.out][0].out][0].frequency.value;
const top = (a) => a.indexOf(Math.max(...a));

test("the ring's pan law: a bearing's share of the speakers either side of it, equal power, all the way round", () => {
  near(ringGains({ right: 0, ahead: 1 })[0], 1);
  near(ringGains({ right: 1, ahead: 0 })[RING / 4], 1);
  near(ringGains({ right: 0, ahead: -1 })[RING / 2], 1);
  near(ringGains({ right: -1, ahead: 0 })[(3 * RING) / 4], 1);
  for (let a = -Math.PI; a < Math.PI; a += 0.1) {
    const g = ringGains({ right: Math.sin(a), ahead: Math.cos(a) });
    near(g.reduce((s, x) => s + x * x, 0), 1, 1e-9); // the same power wherever it is
    assert.ok(g.filter((x) => x > 1e-9).length <= 2);
  }
});

test("the live pool: still speakers round a still listener; the ears ride the camera; sounds past hearing never play", () => {
  const { ctx, made, out } = fakeCtx();
  const space = createSpace(() => ({ ctx, out }));
  space.listen(camAt([10, 2, 0], Math.PI / 2), { x: 10, y: 1.4, z: 0 }); // facing −X
  near(space.pose().x, 10), near(space.pose().fx, -1);
  assert.equal(space.out({ x: 10 + HEAR.max + 5, y: 2, z: 0 }), null, "out of hearing");
  assert.equal(space.out({ x: 10, y: 2, z: 30 }, { range: 20 }), null, "past its own range");
  const g = space.out({ x: 10, y: 2, z: 6 }, { ref: 5 }); // to the left
  assert.ok(g, "in hearing: a destination");
  const sh = shares(g);
  assert.equal(sh.length, RING);
  assert.equal(top(sh), (3 * RING) / 4, "the left speaker");
  near(sh[(3 * RING) / 4], distGain(6, { ref: 5 }));
  // the ring: RING HRTF and RING equal-power panners, 1 m round the listener, never moved; the listener never set
  assert.equal(made.panners.length, RING * 2);
  assert.deepEqual([...new Set(made.panners.map((p) => p.panningModel))].sort(), ["HRTF", "equalpower"]);
  const left = made.panners[(3 * RING) / 4];
  near(left.positionX.value, -1), near(left.positionZ.value, 0, 1e-9);
  near(ctx.listener.forwardZ.value, -1), near(ctx.listener.positionX.value, 0);
  // you turn round: the same sound moves to the other side by its gains alone
  space.listen(camAt([10, 2, 0], -Math.PI / 2), { x: 10, y: 1.4, z: 0 });
  assert.equal(top(shares(g)), RING / 4, "now on the right");
  assert.equal(made.panners.length, RING * 2);
  near(left.positionX.value, -1);
});

test("the live pool never holds more than 24 sounds at once; a finished one lets go", async () => {
  const { ctx, out } = fakeCtx();
  const space = createSpace(() => ({ ctx, out }));
  space.listen(camAt([0, 0, 0]));
  let played = 0;
  for (let i = 0; i < 60; i++) if (space.out({ x: Math.sin(i) * 20, y: 0, z: Math.cos(i) * 20 + i * 0.5 }, { secs: 5 })) played++;
  assert.ok(space.stats().voices <= HEAR.cap);
  assert.ok(played >= HEAR.cap, "a nearer sound takes the farthest one's place");
  // once they've played they close (faded) and let go of the ring
  ctx.currentTime = 10;
  space.listen(camAt([0, 0, 0]));
  assert.equal(space.stats().voices, 0);
  await settle();
  assert.equal(space.stats().panners, RING * 2, "the ring stays: only voices come and go");
});

test("HRTF, or equal power at low quality (crossfaded, the HRTF ring unplugged) with a sound behind you muffled; 3D sound off is centred and still quieter with distance", async () => {
  const { ctx, made, out } = fakeCtx();
  const space = createSpace(() => ({ ctx, out }));
  space.listen(camAt([0, 0, 0])); // facing −Z
  const behind = space.out({ x: 0, y: 0, z: 6 }, { secs: 30 });
  assert.equal(space.panning, "HRTF");
  near(muffle(behind), 20000, 1);
  const [H, E] = made.gains.filter((g) => g.out.has(out)); // the two rings' gains
  near(H.gain.value, 1), near(E.gain.value, 0);
  space.lite(true);
  assert.equal(space.panning, "equalpower");
  near(H.gain.value, 0), near(E.gain.value, 1);
  space.listen(camAt([0, 0, 0.0001]));
  assert.ok(muffle(behind) < 4000, `behind, muffled: ${muffle(behind)} Hz`);
  await new Promise((r) => setTimeout(r, 700));
  assert.ok(made.panners.filter((p) => p.panningModel === "HRTF").every((p) => ![...made.gains].some((g) => g.out.has(p))), "the HRTF ring unplugged");
  space.lite(false);
  assert.equal(space.panning, "HRTF");
  near(H.gain.value, 1);
  assert.ok(made.panners.filter((p) => p.panningModel === "HRTF").every((p) => made.gains.some((g) => g.out.has(p))), "and plugged back in");
  // a browser without HRTF hears the equal-power ring
  const f2 = fakeCtx({ hrtf: false });
  const s2 = createSpace(() => ({ ctx: f2.ctx, out: f2.out }));
  s2.listen(camAt([0, 0, 0]));
  s2.out({ x: -3, y: 0, z: 0 });
  assert.equal(s2.panning, "equalpower");
  // off: no voice, the law's loudness by hand, straight to the bus through its fading route
  space.set(false);
  const n = space.stats().voices;
  const g = space.out({ x: 0, y: 0, z: -40 });
  assert.equal(space.stats().voices, n);
  near(g.gain.value, distGain(40));
  assert.ok([...g.out][0].out.has(out), "straight to the SFX bus (through its fading route)");
  assert.equal(space.panning, "off");
});

test("an emitter holds a voice while in hearing, follows its source round the ring and lets go past its range", async () => {
  const { ctx, out } = fakeCtx();
  const space = createSpace(() => ({ ctx, out }));
  space.listen(camAt([0, 0, 0]));
  const em = space.emitter({ ref: 14, rolloff: 0.7, range: 170 });
  assert.equal(em.move({ x: 20, y: 0, z: 0 }), true);
  assert.equal(top(shares(em.input)), RING / 4, "on the right");
  near(Math.max(...shares(em.input)), distGain(20, { ref: 14, rolloff: 0.7, range: 170 }));
  assert.equal(space.stats().pinned, 1);
  em.move({ x: -30, y: 0, z: 0 });
  assert.equal(top(shares(em.input)), (3 * RING) / 4, "round to the left");
  assert.equal(em.move({ x: 400, y: 0, z: 0 }), false, "past its range");
  assert.equal(space.stats().pinned, 0);
  await settle(); // it faded out of hearing, then let go
  assert.equal(em.input.out.size, 0);
  // a pinned emitter is never stolen by one-shots
  em.move({ x: 50, y: 0, z: 0 });
  for (let i = 0; i < 40; i++) space.out({ x: 1, y: 0, z: i * 0.1 }, { secs: 5 });
  assert.equal(space.stats().pinned, 1);
  assert.ok(space.stats().voices <= HEAR.cap);
  em.stop();
  assert.equal(space.stats().emitters, 0);
});
