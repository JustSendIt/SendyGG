// How your hands move (VR), for the games you play with them: where each is in the world, how fast it goes and turns, and
// how fast it was going as it let go. From its places alone, in the room's own space (your athlete running under you, or
// the stick turning you, is no swing of yours), then turned into the world's.
import * as THREE from "three";

const KEEP = 0.14, SOFT = 0.02, THROW = 0.1, LOST = 16; // (LOST, m/s: no arm goes that fast; the headset lost sight of the hand and found it again)
// s: how long a pose is remembered; how much of a swing's jitter is smoothed; how far back a throw looks
const Q = new THREE.Quaternion(), D = new THREE.Quaternion(), P = new THREE.Vector3();

export function createMotion(side) {
  const past = []; // { t (s ago), p, v }
  const now = { p: new THREE.Vector3(), q: new THREE.Quaternion(), set: false }, vel = new THREE.Vector3(), turn = new THREE.Vector3(), rig = new THREE.Quaternion();
  const h = {
    side, on: false, bare: false, ui: false, trigger: 0, grip: 0, squeeze: false, // squeeze: a finger closed round something
    p: new THREE.Vector3(), q: new THREE.Quaternion(), v: new THREE.Vector3(), w: new THREE.Vector3(), // the grip in the world: place, turn, m/s, rad/s
    to: new THREE.Vector3(0, 0, -1), // the way it points (a controller's own ray), in the world
    d: new THREE.Vector3(), // m your arm alone took it since the last picture, to the hair (nothing's smoothed)
    at: null, // where a page has it drawn (a point of the world's: the hold it has), or null: where your hand is
    /** How fast it was really going as it let go (m/s, the world's): a hand opens a moment after its throw is at its best. */
    fling(out = new THREE.Vector3()) {
      const best = past.filter((r) => r.t <= THROW).sort((a, b) => b.v.lengthSq() - a.v.lengthSq()).slice(0, 3);
      out.set(0, 0, 0);
      for (const r of best) out.addScaledVector(r.v, 1 / best.length);
      return out.applyQuaternion(rig);
    },
    /** The velocity of a point `at` (the world's) that it holds. */
    velocityAt: (at, out = new THREE.Vector3()) => out.copy(h.w).cross(P.copy(at).sub(h.p)).add(h.v),
    buzz() {},
  };
  return {
    h,
    /** Each frame: a hand as the session reads it ({ on, p, q, trigger, squeeze, ui, hand }), and the room's place in the world. */
    step(dt, from, room) {
      h.on = Boolean(from?.on);
      if (!h.on) return this.reset(), h;
      h.d.set(0, 0, 0);
      if (now.set && dt > 0) {
        const k = 1 - Math.exp(-dt / SOFT);
        h.d.copy(from.p).sub(now.p);
        P.copy(h.d).divideScalar(dt);
        if (P.length() > LOST) (past.length = 0), h.d.set(0, 0, 0), P.copy(vel.set(0, 0, 0)), turn.set(0, 0, 0), now.q.copy(from.q);
        for (const r of past) r.t += dt;
        past.push({ t: 0, v: P.clone() });
        while (past.length && past[0].t > KEEP) past.shift();
        vel.lerp(P, k);
        // the shorter way round, as an axis times how fast
        D.copy(from.q).multiply(Q.copy(now.q).invert());
        if (D.w < 0) D.set(-D.x, -D.y, -D.z, -D.w);
        const s = Math.sqrt(Math.max(0, 1 - D.w * D.w)), a = 2 * Math.acos(Math.min(1, D.w));
        P.set(D.x, D.y, D.z).multiplyScalar(s > 1e-5 ? a / s / dt : 0);
        turn.lerp(P, k);
      }
      now.p.copy(from.p), now.q.copy(from.q), (now.set = true);
      rig.setFromRotationMatrix(room.matrixWorld);
      h.p.copy(from.p).applyMatrix4(room.matrixWorld), h.q.copy(rig).multiply(from.q);
      if (from.aim) h.to.copy(from.aim.d).applyQuaternion(rig);
      h.v.copy(vel).applyQuaternion(rig), h.w.copy(turn).applyQuaternion(rig), h.d.applyQuaternion(rig);
      (h.ui = Boolean(from.ui)), (h.bare = Boolean(from.hand)), (h.trigger = from.trigger), (h.grip = from.squeeze ?? from.grip);
      const held = Math.max(h.trigger, h.grip);
      h.squeeze = held > (h.squeeze ? 0.35 : 0.55);
      return h;
    },
    reset() {
      (now.set = false), (past.length = 0), (h.squeeze = false);
      vel.set(0, 0, 0), turn.set(0, 0, 0), h.v.set(0, 0, 0), h.w.set(0, 0, 0), h.d.set(0, 0, 0);
    },
  };
}
