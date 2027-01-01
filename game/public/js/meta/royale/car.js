// Send Royale's cars (the owner, 2026-12-15: "Add in all of our vehicles for users to ride around on in the Battle
// Royal"): the Send Sky Circuit's Send Driftline, driven on the Circuit's own physics (circuit/physics.js stepCar, its
// nitro too) but on open ground: the island's height under it is its deck, a building's wall or the sea's edge stops
// it, and it's held to the speed the match allows a car (meta/royale-match.mjs RIDE.car). E gets in and out; you sit
// out of sight in it (world.js hides you, entities.js draws others the same way: their anim, CAR_ANIM). Its driver
// shoots out of the window: over the shoulder or first person, the crosshair works as on foot (leanout.js). On a headset's
// own chip one that's further off is drawn from copies of its parts with fewer triangles (far.js): all 48,000 of them, for
// both eyes, were a good deal for something the size of a thumbnail.
//
//   const cars = await createCars({ meta, map, spots, free, groundAt, wallAt, ui, lean })   lean: leanout.js; spots: [{ id, x, y, z, yaw }] (kept live)
//   cars.update(dt, t, reduced)   every frame;   hullAt(i), rideIndex(), getOff(), dispose()   as the other rides' (rides.js)
import * as THREE from "three";
import { createCar, placeCar, speeds, steerKeys, stepCar, wearOff } from "../circuit/physics.js";
import { carModel } from "../circuit/model.js";
import { CAR_ANIM, CAR_SEAT, PAINTS, carById } from "../circuit/cars.js";
import { createCarSound } from "../circuit/sound.js";
import { openDeck } from "./deck.js";
import { nitroStep } from "../rocket.js";
import { mountWrap, unmountWrap } from "../wrap.js";
import { hash01 } from "../layout.js";
import { at as copyAt, copies } from "./far.js";
import { standalone } from "../../vr/see.js";
import { breath } from "../../engine/breath.js";
import { pin as clamp } from "../../helpers.js";

/** The car's top speed here (m/s): a little under the match's own cap for one (RIDE.car 45), so the server never balks. */
export const CAR_TOP = 43;
const REACH = 3.4, FAR = 420;
/** How fine its copies for afar are, in meters: from 36, 72 and 180 m on. */
export const CELLS = [0.05, 0.1, 0.25];
/** A copy of a part (far.js) as its material wants it. */
function shapeOf(c) {
  const g = new THREE.BufferGeometry().setIndex(new THREE.BufferAttribute(c.index, 1));
  for (const [name, a, n] of [["position", c.position, 3], ["normal", c.normal, 3], ["color", c.color, 3], ["aFinish", c.finish, 2]]) if (a) g.setAttribute(name, new THREE.BufferAttribute(a, n));
  return g;
}

/** (a car at a time: engine/breath.js) */
export async function createCars({ meta, map, spots, free = () => true, groundAt, wallAt = () => false, ui = null, lean = null, lite = standalone() }) {
  const { player, bus, interact, scene } = meta;
  const pos = player.pos, vel = player.vel, s = player.state;
  const group = new THREE.Group();
  group.name = "royale-cars";
  scene.add(group);
  const spec = carById("driftline");
  // the open ground as the Circuit's physics asks of a track: all of it deck, its slope its grade (deck.js); no barriers
  // (walls: wallAt, below)
  const T = openDeck(groundAt);
  const cars = [], shapes = new Map(); // (a part's own shape → it and its copies, finest first; all cars have the same)
  let gone = false;
  function partsOf(root) {
    const parts = [];
    root.traverse((o) => {
      const g = o.geometry;
      if (!/^baked-/.test(o.name) || !g.attributes.normal) return;
      parts.push([o, g]);
      if (shapes.has(g)) return;
      shapes.set(g, [g]);
      // (its skin a step later: the stickers lie on it, closer than the first copy is fine)
      const skin = o.material.name === "CarPaint" ? [g] : [];
      copies(g, CELLS.slice(skin.length)).then((list) => {
        if (!list || gone) return;
        shapes.set(g, [g, ...skin, ...list.map(shapeOf)]);
        for (const k of cars) k.far = null;
      });
    });
    return parts;
  }
  for (const [i, m] of spots.entries()) {
    await breath();
    const paint = Math.floor(hash01(m.id, 3) * PAINTS.length) % PAINTS.length; // (carModel takes its index)
    const root = carModel("driftline", paint);
    root.userData.color = paint; // (its inside, painted as it is: leanout.js)
    root.rotation.order = "YXZ";
    group.add(root);
    const c = createCar(spec, { x: m.x, y: groundAt(m.x, m.z), z: m.z, yaw: m.yaw });
    cars.push({ i, m, root, c, off: null, parts: lite ? partsOf(root) : null, far: null });
  }
  const snd = createCarSound();
  let ride = null, told = false;
  const set = new THREE.Vector3();
  function prompt(k) {
    k.off?.();
    const on = ride === k;
    k.off = interact.add({
      id: `car:${k.i}`,
      at: () => k.root.position,
      radius: REACH,
      verb: on ? "Get out" : "Drive",
      leave: on,
      label: spec.name,
      priority: on ? 6 : 0.4,
      enabled: () => (ride ? ride === k : free(k.i) && !s.frozen && !s.ride),
      onInteract: () => (ride === k ? getOut() : getIn(k)),
    });
  }
  for (const k of cars) prompt(k);

  function getIn(k) {
    if (ride || s.frozen || s.ride) return;
    if (s.flying) (s.flying = s.boost = s.sinking = false), (s.climb = 0), bus.emit("flyStop", { landed: true, p: pos });
    s.floating = s.roof = false;
    ride = k;
    mountWrap(k.root); // (your Vehicle wrap, if you wear one: wrap.js)
    const c = k.c;
    placeCar(c, { x: c.x, y: groundAt(c.x, c.z), z: c.z, yaw: c.yaw });
    s.ride = CAR_ANIM.drive;
    s.inCar = true;
    prompt(k);
    place(k);
    pose(k);
    lean?.ride(k.root, spec);
    if (!told) ui?.flash?.("🚗 W drive · S brake (reverse at a stop) · A/D steer · Space handbrake · W W (or ⚡) nitro · E gets out");
    told = true;
    bus.emit("rideStart", { p: pos, car: k.i });
  }
  /** Out of the driver's door (the left), onto the ground beside it; the car rolls to a stop. */
  function getOut() {
    const k = ride;
    if (!k) return;
    ride = null;
    lean?.off();
    unmountWrap(k.root);
    s.ride = 0;
    s.inCar = false;
    snd.stop();
    prompt(k);
    const c = k.c, fx = Math.sin(c.yaw), fz = Math.cos(c.yaw), lx = fz, lz = -fx, w = spec.look.W / 2 + 0.7;
    let x = c.x + lx * w, z = c.z + lz * w;
    if (wallAt(x, z) || groundAt(x, z) < map.SEA_Y) (x = c.x - lx * w), (z = c.z - lz * w); // (the other side, if that's a wall)
    pos.set(x, Math.max(groundAt(x, z), map.SEA_Y), z);
    vel.set(0, 0, 0);
    s.grounded = true;
    s.groundY = pos.y;
    bus.emit("rideStop", { p: pos, car: k.i });
  }
  function lostRide() {
    const k = ride;
    ride = null;
    lean?.off();
    unmountWrap(k.root);
    s.ride = 0;
    s.inCar = false;
    snd.stop();
    prompt(k);
  }
  function place(k) {
    const c = k.c;
    pos.set(c.x, c.y + CAR_SEAT.y, c.z);
    vel.set(c.vx, c.vy, c.vz);
    s.yaw = c.yaw;
    s.speed = 0;
    s.grounded = true;
    s.swim = 0;
    set.copy(pos);
  }
  /** After a step: through a wall or into the sea it doesn't go (back where it was, stopped dead), and never past CAR_TOP. */
  function hold(c, from) {
    if (wallAt(c.x, c.z) || groundAt(c.x, c.z) < map.SEA_Y + 0.25) {
      const hit = Math.hypot(c.vx, c.vz);
      Object.assign(c, { x: from.x, z: from.z, y: from.y, vx: 0, vz: 0, r: 0, drift: 0 });
      return hit;
    }
    const v = Math.hypot(c.vx, c.vz);
    if (v > CAR_TOP) (c.vx *= CAR_TOP / v), (c.vz *= CAR_TOP / v);
    return 0;
  }
  const inp = { thr: 0, brake: 0, steer: 0, handbrake: false, boost: false, hold: false }, from = { x: 0, y: 0, z: 0 };
  /** player.hooks.car: true while it moves you this frame. */
  function update(dt, input) {
    if (!ride) return false;
    const k = ride, c = k.c;
    if (pos.distanceToSquared(set) > 9) return lostRide(), false; // (a warp, the server's correction: out of it)
    const mv = input.move;
    inp.thr = clamp(mv.y, 0, 1);
    inp.brake = clamp(-mv.y, 0, 1);
    inp.steer = steerKeys(inp.steer, clamp(mv.x, -1, 1), dt, Math.abs(speeds(c).u));
    inp.handbrake = Boolean(input.jumpHeld ?? input.jump);
    input.jump = false;
    inp.boost = nitroStep(s, input, dt, bus, pos);
    wearOff(c, dt);
    Object.assign(from, { x: c.x, y: c.y, z: c.z });
    stepCar(c, dt, inp, T);
    const hit = hold(c, from);
    if (hit > 6) meta.cam?.shake?.(Math.min(0.5, hit * 0.03));
    const sp = speeds(c), slide = Math.abs(Math.atan2(sp.v, Math.max(Math.abs(sp.u), 1))) * 57.3;
    s.ride = c.air ? CAR_ANIM.air : c.boost ? CAR_ANIM.nitro : slide > 14 && Math.abs(sp.u) > 8 ? CAR_ANIM.drift : CAR_ANIM.drive;
    place(k);
    pose(k);
    lean?.drive(dt, inp, c); // (your eyes, before the camera looks through them)
    return true;
  }
  player.hooks.car = update;

  const fwd = new THREE.Vector3();
  /** A car's model where its body is, on the ground's slope: nose up a rise, leant across a bank. */
  function pose({ c, root: r }) {
    r.position.set(c.x, c.y, c.z);
    fwd.set(Math.sin(c.yaw), 0, Math.cos(c.yaw));
    const L = spec.look.L / 2, W = spec.look.W / 2;
    const pitch = Math.atan2(groundAt(c.x + fwd.x * L, c.z + fwd.z * L) - groundAt(c.x - fwd.x * L, c.z - fwd.z * L), 2 * L);
    const bank = Math.atan2(groundAt(c.x - fwd.z * W, c.z + fwd.x * W) - groundAt(c.x + fwd.z * W, c.z - fwd.x * W), 2 * W);
    r.rotation.set(c.air ? 0 : -pitch, c.yaw, c.air ? 0 : bank);
  }
  return {
    hullAt: (i) => cars[i]?.c ?? null,
    rideIndex: () => (ride ? ride.i : -1),
    getOff: () => void (ride && getOut()),
    update(dt, t, reduced) {
      if (ride && pos.distanceToSquared(set) > 9) lostRide();
      const cam = meta.camera?.position ?? pos;
      for (const k of cars) {
        const c = k.c, r = k.root, ud = r.userData;
        r.visible = (cam.x - c.x) ** 2 + (cam.z - c.z) ** 2 < FAR * FAR && c.x > -1e4;
        if (!r.visible && k !== ride) continue;
        if (k.parts) {
          const n = k === ride ? -1 : copyAt(Math.hypot(cam.x - c.x, cam.y - c.y, cam.z - c.z) - spec.look.L / 2, CELLS);
          if (n !== k.far) for (const [o, g] of ((k.far = n), k.parts)) o.geometry = shapes.get(g)[n + 1] ?? g;
        }
        if (k !== ride && (Math.hypot(c.vx, c.vz) > 0.05 || c.air)) {
          Object.assign(from, { x: c.x, y: c.y, z: c.z });
          stepCar(c, Math.min(dt, 0.05), { brake: 0.4 }, T); // (let go of moving: it rolls to a stop)
          hold(c, from);
        }
        if (k !== ride) pose(k); // (yours is there already: update)
        if (ud.body) ud.body.rotation.set(reduced ? 0 : c.pitch, 0, reduced ? 0 : -c.roll);
        const sp = speeds(c);
        (ud.wheels ?? []).forEach((w, j) => w && (w.rotation.x += (sp.u / spec.look.rimR[j < 2 ? 0 : 1]) * dt));
        for (const st of ud.steer ?? []) if (st) st.rotation.y = -c.steer;
        if (k === ride) snd.drive(spec, { rpm: c.rpm, thr: c.thr, kmh: sp.kmh, slip: (c.slipR ?? 0) + (c.slipF ?? 0), boost: c.boostP, cut: c.shiftT > 0 });
      }
    },
    dispose() {
      if (ride) lostRide();
      if (player.hooks.car === update) player.hooks.car = null;
      gone = true;
      for (const k of cars) k.off?.();
      for (const [own, ...list] of shapes.values()) for (const g of list) if (g !== own) g.dispose();
      snd.dispose?.();
      group.removeFromParent();
    },
  };
}
