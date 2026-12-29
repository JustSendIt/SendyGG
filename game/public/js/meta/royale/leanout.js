// You, shooting from a car in Send Royale: the window drops, your head and shoulders go out over the sill, the gun comes up
// in your outside mitten and the other stays on the wheel; a moment after your last shot you're back in the seat, and the
// glass goes up. Where out is, and what your car is in the way of, is lean.js (the match's own rules); how it looks from
// outside, leanpose.js. In a headset your own hand goes out of the window with the gun, or the trigger takes you out there.
//
//   const lean = createLeanOut({ meta, W, cockpit })     W: trace.js worldOf; cockpit(): the module that draws a car's inside, once it's asked for
//   lean.ride(car, spec) / lean.off()     into a car (its model's root) and out of it                    (car.js)
//   lean.drive(dt, inp)                   every frame you drive, the car placed and the camera still to move   (car.js)
//   lean.want(on, dir)                    you'd shoot, or aim (game.js, every frame)
//   lean.call(now)  lean.due(now)         a pull of the trigger before you're out: it's shot as soon as you are
//   lean.ready  .k  .eye  .out            out and up; how far; where from (the world's); what the match is told ([yaw, pitch] or null)
//   lean.clear(dir)                       a shot's line, lifted over your own car; null: it can't be
//   lean.show(dt, first)                  after the camera: your Sendling, the car's inside, the window
import { SEE } from "../../vr/see.js";
import { SFX, audioCore } from "../../sfx.js";
import * as THREE from "three";
import { LEAN, SEAT, SILL, carDir, clearDir, leanSpot, overRoof } from "./lean.js";
import { createLeanPose, windowOpen } from "./leanpose.js";
import { createCarHands } from "./carhands.js";
import { haptic } from "./haptics.js";
import { pin, reducedMotion, wrapAngle } from "../../helpers.js";

const ease = (k) => k * k * (3 - 2 * k);
const REST = { k: 60, c: 9 }; // your body's own spring against the car's (a bump, a corner, the gun's kick)

export function createLeanOut({ meta, W, cockpit = () => null, low = false }) {
  const { player, cam } = meta;
  const eye = new THREE.Vector3(), aim = new THREE.Vector3(0, 0, 1), D = { x: 0, y: 0, z: 1 }, spot = { x: 1.18, y: 1.34, z: 0 }, S0 = { ...SEAT };
  const e0 = new THREE.Vector3(), e1 = new THREE.Vector3(), v = new THREE.Vector3(), qg = new THREE.Quaternion(), EYES = { x: 0, y: 0, z: 0, roll: 0, nod: 0 };
  const push = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 }; // m your head is off its place
  let wantOut = false, car = null, spec = null, k = 0, glass = 0, idle = 9, wanted = false, dueAt = 0, shut = false, wasV = null, wasYaw = null, pit = null, asked = null, pose = null, hands = null, byHand = false, wasOut = false, near = false;
  const inp0 = { steer: 0, speed: 0, rpm: 0, gear: 1, gas: 0, brake: 0, nitro: 0, night: 0 };

  // ---- the wind past your ears: made the first time you're out in it ----
  let wind = null;
  function windy(g, speed, t) {
    if (!wind && g > 0.02) {
      const A = audioCore();
      if (!A?.ctx) return;
      const c = A.ctx, buf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = buf.getChannelData(0), src = c.createBufferSource(), lo = c.createBiquadFilter(), out = c.createGain();
      for (let i = 0, a = 0; i < d.length; i++) d[i] = a = a * 0.6 + (Math.random() * 2 - 1) * 0.4;
      (src.buffer = buf), (src.loop = true), (lo.type = "bandpass"), (lo.Q.value = 0.5), (out.gain.value = 0);
      src.connect(lo).connect(out).connect(A.sfx), src.start();
      wind = { c, src, lo, out };
    }
    if (!wind) return;
    const s = Math.min(1, speed / 40), on = SFX.on && !document.hidden, gust = 0.8 + 0.2 * Math.sin(t * 3.1) * Math.sin(t * 1.7 + 1);
    wind.out.gain.setTargetAtTime(on ? g * (0.02 + 0.5 * s * s) * gust : 0, wind.c.currentTime, 0.06);
    wind.lo.frequency.setTargetAtTime(420 + 900 * s * gust, wind.c.currentTime, 0.1);
  }

  /** Where you'd be, out: the aim's own spot, or as near it as a wall beside the car lets you. */
  function place(dt) {
    carDir(aim, yaw(), D);
    const s = leanSpot(D, S1), f = Math.min(1, dt * 14);
    e0.set(S0.x, S0.y, S0.z).applyMatrix4(car.matrixWorld);
    shut = false;
    if (wanted || k > 0) {
      // (up over the roof if there's a wall at the door, and not at all if that's shut too)
      let ok = free(s);
      if (!ok) (s.x = 0.86), (s.y = 1.78), (ok = free(s));
      shut = !ok;
    }
    (spot.x += (s.x - spot.x) * f), (spot.y += (s.y - spot.y) * f), (spot.z += (s.z - spot.z) * f);
  }
  const S1 = {};
  const free = (s) => W.clear(e0, e1.set(s.x + 0.24, s.y, s.z).applyMatrix4(car.matrixWorld));
  const yaw = () => car.rotation.y;

  function wantsCockpit() {
    if (asked === car) return;
    const of = (asked = car);
    pit?.dispose(), (pit = null); // (another car's)
    Promise.resolve(cockpit()).then((M) => {
      if (!M || car !== of || pit) return;
      hands ??= createCarHands();
      pit = M.createCockpit(spec.id, { paint: car.userData.color ?? null, mods: car.userData.mods ?? null, low, hands: hands.color(meta) });
      car.add(pit.root), pit.show(false);
      S0.x = pit.eye.x, S0.y = pit.eye.y, S0.z = pit.eye.z;
    }, () => {}); // (without it you still drive, and shoot)
  }

  const me = {
    get on() { return Boolean(car); },
    get car() { return car; },
    get k() { return k; },
    get glass() { return glass; },
    /** Out, the gun up: a shot goes. */
    get ready() { return Boolean(car) && !shut && (byHand || k >= 1); },
    /** A wall's too near for you to lean out. */
    get shut() { return shut; },
    get byHand() { return byHand; },
    eye,
    /** What the match is told: the way you aim while you're out of the window ([yaw, pitch]), or null. */
    get out() { return car && (wanted || byHand || k > 0.35) && !shut ? [Math.round(Math.atan2(aim.x, aim.z) * 1000) / 1000, Math.round(Math.asin(pin(aim.y, -1, 1)) * 1000) / 1000] : null; },
    ride(root, s) {
      (car = root), (spec = s), (k = glass = 0), (idle = 9), (wanted = false), (dueAt = 0), (wasV = wasYaw = null);
      Object.assign(spot, { x: 1.18, y: 1.34, z: 0 }), Object.assign(push, { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 });
      if (pit && asked === car) car.add(pit.root);
      else asked = null;
    },
    off() {
      if (!car) return;
      windowOpen(car, 0);
      pose?.off();
      hands?.gun(null);
      pit?.show(false), pit?.root.removeFromParent();
      cam.eyes(null);
      meta.inside = false;
      windy(0, 0, 0);
      (car = null), (k = 0), (byHand = false);
    },
    /** You'd shoot, or aim (dir: where, a unit vector of the world's). */
    want(on, dir) {
      wanted = on;
      aim.copy(dir);
    },
    call(now) { dueAt = now + 0.7; },
    due(now, done = false) { const d = dueAt > now; if (done) dueAt = 0; return d; },
    /** The gun's kick throws your shoulders back. */
    kick(n = 1) {
      carDir(aim, yaw(), D);
      (push.vx -= D.x * 0.5 * n), (push.vy += 0.22 * n), (push.vz -= D.z * 0.5 * n);
    },
    clear(dir) {
      carDir(dir, yaw(), D);
      v.copy(eye).applyMatrix4(INV.copy(car.matrixWorld).invert());
      const c = clearDir(byHand ? v : { x: Math.max(v.x, SILL.x + 0.1), y: v.y, z: v.z }, D);
      if (c === D) return dir;
      if (!c || SEE.gun) return null; // (in your own hand it goes where it points)
      const a = yaw(), co = Math.cos(a), si = Math.sin(a);
      return new THREE.Vector3(c.x * co + c.z * si, c.y, -c.x * si + c.z * co);
    },
    drive(dt, inp, c) {
      car.updateMatrixWorld();
      if (SEE.gun || cam.view === "first") wantsCockpit();
      place(dt);
      // in a headset: is your own hand out of the window with the gun?
      byHand = false;
      if (SEE.gun) {
        v.copy(SEE.gun.o).applyMatrix4(INV.copy(car.matrixWorld).invert());
        const by = v.x > SILL.x - 0.3 && v.y > SILL.y - 0.25 && v.y < 2.2 && Math.abs(v.z) < 1.1;
        byHand = k < 0.02 && v.x > SILL.x + 0.02 && v.x < 2 && by && !wantOut;
        if (by && !near) SEE.feel?.("royaleHatch", { k: 0.5 }); // (the glass drops for your hand)
        near = by;
      } else near = false;
      wantOut = wanted && !shut && !byHand;
      idle = wanted || byHand || near ? 0 : idle + dt;
      glass = pin(glass + (idle < LEAN.up || k > 0 ? dt / LEAN.glass : -dt / 0.7), 0, 1);
      k = pin(k + (wantOut ? dt / LEAN.out : -dt / LEAN.back), 0, 1);
      const isOut = k > 0.5 || byHand;
      if (isOut !== wasOut) (wasOut = isOut), haptic("step", 0.8);
      // the car throws you about: a corner, the brakes, a bump
      const b = push, h = Math.min(dt, 0.04);
      if (wasV && dt > 0) {
        const ax = (c.vx - wasV.x) / dt, ay = (c.vy - wasV.y) / dt, az = (c.vz - wasV.z) / dt, si = Math.sin(c.yaw), co = Math.cos(c.yaw), g = 0.05 + 0.05 * k;
        b.vx -= pin(ax * co - az * si, -30, 30) * g * h, b.vy -= pin(ay, -60, 60) * g * h, b.vz -= pin(ax * si + az * co, -30, 30) * g * h;
      }
      (wasV ??= {}), (wasV.x = c.vx), (wasV.y = c.vy), (wasV.z = c.vz);
      for (const a of ["x", "y", "z"]) (b[`v${a}`] += (-REST.k * b[a] - REST.c * b[`v${a}`]) * h), (b[a] = pin(b[a] + b[`v${a}`] * h, -0.12, 0.12));
      const calm = SEE.on || reducedMotion() ? 0 : 1; // (never in a headset: your own neck does that)
      // your eyes: out of the seat, low under the roof's edge, over the sill
      const e = ease(k), a = 1 - e, over = overRoof(D), shake = calm * k * Math.min(1, Math.hypot(c.vx, c.vz) / 40) * 0.006, t = performance.now() / 1000;
      const cx = 0.88, cy = 1.06 + 0.24 * over, cz = -0.04;
      eye.set(
        a * a * S0.x + 2 * a * e * cx + e * e * spot.x + b.x * calm,
        a * a * S0.y + 2 * a * e * cy + e * e * spot.y + b.y * calm + shake * Math.sin(t * 47),
        a * a * S0.z + 2 * a * e * cz + e * e * spot.z + b.z * calm + shake * Math.sin(t * 39 + 1),
      ).applyMatrix4(car.matrixWorld);
      // (your head tips the way you go, most in the middle of it; seen along the car: to the side you look, a nod)
      const tip = calm * (Math.sin(k * Math.PI) * 0.16 + 0.05 * e), rel = wrapAngle(cam.state.yaw + Math.PI - yaw());
      EYES.x = eye.x, EYES.y = eye.y, EYES.z = eye.z;
      EYES.roll = tip * Math.cos(rel) - calm * car.rotation.z * 0.5 * Math.cos(rel), EYES.nod = -tip * Math.sin(rel) * 0.6;
      cam.eyes(EYES, k > 0.2);
      if (byHand) eye.copy(SEE.gun.o);
      if (SEE.hum && (k > 0.3 || byHand)) SEE.hum("wind", Math.min(1, Math.hypot(c.vx, c.vz) / 40), byHand ? true : undefined);
      Object.assign(inp0, { steer: inp.steer, speed: Math.hypot(c.vx, c.vz) * 3.6, rpm: c.rpm, gear: c.gear, gas: inp.thr, brake: inp.brake, nitro: c.boost ? 1 : 0 });
      windy(byHand ? 0.6 : e * 0.9 + (1 - e) * glass * 0.18, inp0.speed / 3.6, t);
    },
    show(dt, first, g3) {
      if (!car) return;
      meta.inside = Boolean(first && pit);
      if (pit) {
        pit.show(first), pit.glass(glass);
        if (first) pit.update(dt, inp0);
      }
      windowOpen(car, first && pit ? 0 : ease(glass));
      // your mittens on the wheel, and the one that lets go of it (in a headset they're your own)
      const mine = first && pit && !SEE.on;
      if (mine) hands.wheel(pit, k);
      else if (first && pit) for (const h of pit.hands) h.visible = false;
      hands?.gun(mine ? g3.viewed : null, k, hands.color(meta));
      // your Sendling out of the window, seen from outside
      const seen = !first && k > 0.02;
      if (seen) {
        pose ??= createLeanPose(meta.avatar);
        carDir(aim, yaw(), D);
        meta.avatar.root.visible = pose.set(car, k, D);
        g3.aim(meta.avatar, 1, 0, pose.gun(qg));
      } else pose?.off();
      g3.side(meta.avatar, seen ? "hand" : null);
    },
    dispose() {
      me.off();
      hands?.dispose();
      pit?.dispose();
      wind?.src.stop();
      wind = null;
    },
  };
  return me;
}
const INV = new THREE.Matrix4();
