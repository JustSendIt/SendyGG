// Something put up in the room for you to read: it comes where you look, and there it stays. Your head never moves it, and
// the stick, which turns the room about you, turns it along with the room. Only once you've been turned well away from it,
// or stepped off, for a while does it come round to you again.
import * as THREE from "three";

export const AWAY = 1.4, OFF = 0.7, LONG = 0.7; // rad you've turned from it, or m you've stepped off, and for how many s
const F = new THREE.Vector3(), D = new THREE.Vector3(), E = new THREE.Euler(0, 0, 0, "YXZ");

/** obj: what stands there, in the rig's space. A head is { p, q, yaw, pitch } in that space too. */
export function createStand(obj) {
  const seat = new THREE.Vector3(); // your head as it was put there
  let set = false, away = 0;
  /** How far you've turned from it: rad. */
  const turned = (head) => Math.acos(Math.max(-1, Math.min(1, F.set(0, 0, -1).applyQuaternion(obj.quaternion).dot(D.set(0, 0, -1).applyQuaternion(head.q)))));
  return {
    get set() {
      return set;
    },
    turned,
    /** Puts it where you look now: tip: how far up it leans, near and down: m closer to you, and under your eyes. */
    place(head, { tip = 0, near = 0, down = 0 } = {}) {
      obj.quaternion.setFromEuler(E.set(tip, head.yaw, 0));
      obj.position.set(0, -down, near).applyQuaternion(obj.quaternion).add(head.p);
      seat.copy(head.p);
      (set = true), (away = 0);
    },
    /** Each frame: is it time to put it where you look? (not up yet, or you've been away from it long enough) */
    due(dt, head) {
      away = turned(head) > AWAY || seat.distanceTo(head.p) > OFF ? away + dt : 0;
      return !set || away > LONG;
    },
    /** The stick has turned the room by that (view.js turn): it stays where it was in the world. */
    turn(m) {
      obj.applyMatrix4(m), seat.applyMatrix4(m);
      obj.quaternion.normalize(), obj.scale.setScalar(1);
    },
    /** Next time it's asked about, it comes where you look. */
    again() {
      set = false;
    },
  };
}
