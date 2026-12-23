// The other skaters, as you see them (the Send Skate Park and Skate Island): their own ride under them, a board in their
// look, a BMX or a scooter, tilted with the ramp they're on, its wheels turning, its tricks played (a kickflip, a tailwhip,
// a barspin, a backflip, a grab), its rocket lit, and lying by them when they bail. What they're on and doing is their
// animation code (skate/anim.js); the ramp is this page's own copy of the park, so no tilt has to be sent.
// entities.js calls draw() for each of them, every frame, before it poses their Sendling.
import * as THREE from "three";
import { buildBoard, DECK_STAND } from "./scene.js";
import { createSkateWeight } from "./weight.js";
import { holdOn, RIDE_LEAN, RIDE_SEAT, rideModel, standOn, turnParts } from "./rides.js";
import { burn } from "../rocket.js";

const TAU = Math.PI * 2;
const UP = new THREE.Vector3(0, 1, 0);
const pin = (v, a, b) => Math.max(a, Math.min(b, v));

/** A turn that goes round while `on`, then finishes the one it's in (or eases back, barely begun). → the angle, rad */
export function turning(a, on, rate, dt) {
  if (on) return a + rate * dt;
  if (!a) return 0;
  const end = Math.ceil(a / TAU - 0.15) * TAU, step = rate * 1.5 * dt;
  const b = a < end ? Math.min(end, a + step) : Math.max(end, a - step);
  return b === end ? 0 : b;
}

/** o: { park, lookOf(e) → their board's look or null, kickup: the dust and sparks (kickup.js) or null, shadows: whether they cast one } → draw(e, sk, { speed, dt, t, reduced }), sk null once they're off */
export function createSkaters({ park, lookOf = () => null, kickup = null, shadows = false }) {
  const n = new THREE.Vector3(), f = new THREE.Vector3(), r = new THREE.Vector3(), v = new THREE.Vector3(), foot = new THREE.Vector3();
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), qe = new THREE.Quaternion(), eu = new THREE.Euler(0, 0, 0, "YXZ"), surf = {};

  function make(e, ride) {
    const g = new THREE.Group();
    g.name = `skater-${ride}`;
    const deck = ride === "board" ? buildBoard(lookOf(e), { px: 128 }) : null;
    const model = deck?.group ?? rideModel(ride, 0);
    g.add(model);
    e.root.add(g);
    // (the small parts of a BMX or scooter, spokes and pegs, aren't drawn far off)
    const small = [];
    if (!deck) model.traverse((o) => {
      if (!o.isMesh || o.name === "fireCore" || o.name === "fireOuter") return;
      if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
      if (o.geometry.boundingSphere.radius < 0.13) small.push(o);
    });
    return {
      ride, g, model, deck, small, ud: model.userData, look: null, key: "", q: new THREE.Quaternion(), fresh: true, far: false,
      flip: 0, bars: 0, body: 0, way: 1, tumble: 0, lit: false,
      weight: deck ? createSkateWeight(e.root) : null, at: new THREE.Vector3(), P: new THREE.Vector3(), Q: new THREE.Quaternion(), airT: 9, fell: 0, was: null, cast: false, castT: 0, now: {}, S: { n: [0, 1, 0] },
      dispose() {
        g.removeFromParent();
        this.weight?.dispose();
        kickup?.gone(e);
        if (deck) deck.dispose();
        else model.traverse((o) => o.isMesh && !inRocket(o) && o.geometry.dispose());
      },
    };
  }
  // (a rocket's parts are shared by every rocket there is: rocket.js)
  const inRocket = (o) => { for (let p = o; p; p = p.parent) if (p.name === "rockets") return true; return false; };

  /** Their own shadow while they're near (a soft spot under them otherwise). */
  function cast(e, on) {
    e.avatar.setBlob?.(!on);
    e.avatar.root.traverse((m) => { if (m.isMesh && !m.material?.transparent) m.castShadow = on; });
  }

  function off(e) {
    if (e.skate.cast) cast(e, false);
    const mo = e.avatar.motion;
    e.skate.weight?.off(mo);
    e.skate.dispose();
    e.skate = null;
    mo.hips = null;
    mo.jet = 0; mo.jetSeat = null; mo.jetStand = 0; mo.jetPose = null; mo.jetPoseK = 0; mo.touch = null; mo.skiFlip = 0; mo.skiTumble = 0;
    e.avatar.root.quaternion.identity();
  }

  return function draw(e, sk, { speed, dt, t, reduced }) {
    if (!sk) return void (e.skate && off(e));
    if (e.skate && e.skate.ride !== sk.ride) off(e);
    const o = (e.skate ??= make(e, sk.ride)), board = sk.ride === "board", mo = e.avatar.motion, p = e.root.position, yaw = e.root.rotation.y;
    if (o.deck) {
      const l = lookOf(e);
      if (l && l !== o.look) {
        o.look = l;
        const key = JSON.stringify(l);
        if (key !== o.key) (o.key = key), o.deck.setLook(l);
      }
    }
    // where its wheels are: under their feet, out from the ramp on a board; straight down from their hips on the others
    const seat = RIDE_SEAT[sk.ride], bail = sk.pose === "bail", h = board || bail ? DECK_STAND : seat.y;
    foot.set(p.x, p.y - h, p.z);
    n.copy(UP);
    let air = sk.air;
    if (sk.pose === "nitro" && foot.y - park.surface(p.x, p.z, surf).h > 0.45) air = true;
    v.set(e.vx ?? 0, e.vy ?? 0, e.vz ?? 0);
    const V = v.length();
    if (sk.pose === "grind") {
      if (V > 1) n.addScaledVector(v, -v.y / (V * V)).normalize(); // (along the rail)
    } else if (!air && !bail) {
      for (let i = 0; i < 2; i++) {
        park.surface(foot.x, foot.z, surf);
        n.set(surf.nx, surf.ny, surf.nz);
        if (!board) break;
        foot.set(p.x - n.x * h, p.y - n.y * h, p.z - n.z * h);
      }
    }
    // the ride's turn, their heading out of it: its nose the way they face, along the ramp
    f.set(Math.sin(yaw), 0, Math.cos(yaw));
    f.addScaledVector(n, -f.dot(n)).normalize();
    r.crossVectors(n, f).normalize();
    q.setFromRotationMatrix(m4.makeBasis(r, n, f)).premultiply(qe.setFromAxisAngle(UP, -yaw));
    if (air) q.setFromEuler(eu.set(-0.4 * Math.atan2(v.y, Math.max(2, Math.hypot(v.x, v.z))), 0, 0));
    if (sk.pose === "manual" && !board) q.multiply(qe.setFromEuler(eu.set(-0.38, 0, 0)));
    if (o.fresh) o.q.copy(q), (o.fresh = false);
    else o.q.slerp(q, 1 - Math.exp(-dt * (air ? 9 : 18))); // (eased over a lip and onto a landing)
    const falling = Math.max(0, -v.y), landed = o.was === "air" && !air && !bail;
    if (air) (o.airT = o.was === "air" ? o.airT + dt : 0), (o.fell = falling);
    // the tricks
    if (sk.pose === "back" || sk.pose === "front") o.way = sk.pose === "back" ? 1 : -1;
    o.body = turning(o.body, sk.pose === "back" || sk.pose === "front", 6.4, dt);
    o.flip = turning(o.flip, sk.pose === "flip", TAU / 0.42, dt);
    o.bars = turning(o.bars, sk.pose === "bars", TAU / 0.42, dt);
    const body = o.body * o.way;
    q.copy(o.q);
    if (body) q.multiply(qe.setFromEuler(eu.set(-body, 0, 0)));
    const g = o.g;
    g.position.copy(foot).sub(p).applyAxisAngle(UP, -yaw);
    const steer = air ? 0 : pin(-e.turn * 0.5, -1, 1);
    mo.speed = 0;
    if (bail) {
      // off it: the ride on its side by them, them tumbling
      o.tumble += dt * 7;
      g.position.x += board ? 0.5 : 0.75;
      g.quaternion.setFromEuler(eu.set(0, 0.5, board ? 2.6 : 1.42));
      g.position.y += board ? 0.12 : 0.1;
      o.weight?.off(mo);
      Object.assign(mo, { jet: 0, jetSeat: null, jetStand: 0, jetPose: null, touch: null, board: false, ski: 3, skiTumble: o.tumble, skiFlip: 0, hips: o.at.set(0, -0.5 * Math.abs(Math.sin(o.tumble)), 0) });
      e.avatar.root.quaternion.identity();
    } else if (board) {
      // on a board: their own weight on it, as yours is (weight.js); a flip of them both goes round their middle
      o.tumble = 0;
      if (mo.hips === o.at) mo.hips = null;
      const now = o.now, trick = o.flip || o.bars, k = trick ? (trick % TAU) / TAU : 0;
      o.at.copy(g.position);
      foot.set(0, 0, 0);
      if (body) foot.set(0, 0.8, 0).applyQuaternion(o.q).sub(r.set(0, 0.8, 0).applyQuaternion(q)), o.at.add(foot);
      now.at = o.at, now.q = q;
      now.P = o.P.copy(o.at).applyAxisAngle(UP, yaw).add(p), now.Q = o.Q.setFromAxisAngle(UP, yaw).multiply(q);
      now.speed = speed, now.phase = air ? "air" : sk.pose === "grind" ? "grind" : sk.pose === "manual" ? "manual" : "ride";
      now.t = o.airT, now.pop = air && n.y > 0.94 && !body, now.crouch = 0, now.kick = 0, now.bal = reduced ? 0 : 0.35 * Math.sin(t * 5.1 + p.x);
      now.flip = trick ? ((now.trick ??= {}).k = k, (now.trick.roll = o.flip ? 1 : 0), now.trick) : null;
      now.grab = sk.pose === "grab" ? "indy" : null, now.grind = "fiftyfifty", now.hard = landed ? o.fell * n.y : 0;
      const w = o.weight.step(now, dt, t, reduced);
      g.position.copy(w.stand.position);
      g.quaternion.copy(w.stand.quaternion);
      if (trick) (g.position.y += w.float), g.quaternion.multiply(qe.setFromEuler(eu.set(0, o.bars, o.flip)));
      Object.assign(mo, { jet: 0, jetSeat: null, jetStand: 0, jetPose: null, board: true, ski: air ? 2 : 1, skiPush: 0, skiFlip: 0, skiTumble: 0, skiEdge: 0 });
      w.wear(mo, now);
      if (body) mo.hips.add(foot.applyQuaternion(qe.copy(q).invert()));
      e.avatar.root.quaternion.copy(q);
    } else {
      o.tumble = 0;
      g.quaternion.copy(q);
      e.avatar.root.quaternion.identity();
      const hold = sk.pose === "grab" ? "superman" : sk.pose === "nohands" || sk.pose === "cancan" ? sk.pose : null;
      holdOn(mo, o.ud, { whip: o.flip, bars: o.bars, hold });
      standOn(mo, seat, q, { air, hold, lean: RIDE_LEAN[sk.ride] + Math.min(1, speed / 12) * 0.12, steer, dt, reduced });
      turnParts(o.ud, { whip: o.flip, bars: o.bars, steer, roll: (speed / ((o.ud.R ?? 0.25) * o.model.scale.x)) * dt, pedal: !air && speed > 0.3 });
    }
    o.was = air ? "air" : sk.pose;
    if (kickup && e.lod !== 1 && !bail) {
      const S = o.S;
      (S.phase = air ? "air" : sk.pose === "grind" ? "grind" : "ride"), (S.x = o.P.x || p.x), (S.y = p.y - h), (S.z = o.P.z || p.z), (S.vx = v.x), (S.vy = v.y), (S.vz = v.z), (S.yaw = yaw), (S.n[1] = n.y);
      if (!board) (S.x = p.x), (S.z = p.z);
      kickup.ride(e, S, V, { ride: sk.ride, dt, reduced });
      if (landed && o.fell > 2) kickup.land(S, Math.min(1.5, o.fell / 5));
    }
    // (again now and then: what they wear comes in later than they do)
    const near = shadows && e.lod !== 1;
    if (near !== o.cast || (near && (o.castT -= dt) < 0)) (o.cast = near), (o.castT = 3), cast(e, near);
    const lit = sk.pose === "nitro";
    if (lit || o.lit) burn(o.ud.rocket, lit ? 1 : 0, t, reduced), (o.lit = lit);
    if (o.far !== (e.lod === 1)) {
      o.far = e.lod === 1;
      for (const s of o.small) s.visible = !o.far;
    }
  };
}
