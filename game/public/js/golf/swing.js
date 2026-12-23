// A Sendling's golf swing (UNIVERSE.md §4 "Send Golf"): one number (theta: how far the club is from the ball, + back over
// the shoulder, - into the follow-through) gives the whole of it: the club in its plane, the hands ahead of the head, the
// body wound up behind them and let go before them, the weight from the back foot to the front, the front foot planted.
// Pure maths, in the golfer's own frame: the ball at +z (STAND away), the target toward +x (their left: a right-hander).
import * as THREE from "three";

export const STAND = 1.22, TOP = { full: 2.35, putt: 0.55 }, FINISH = { full: 2.45, putt: 0.5 };
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const CHEST = V(0, 1.02, 0.06), GRIP = V(0.02, 0.63, 0.65), HEAD = V(-0.062, 0.055, STAND - 0.035), X = V(1, 0, 0), UP = V(0, 1, 0);
const ARM = GRIP.clone().sub(CHEST), SHAFT = HEAD.clone().sub(GRIP), NA = X.clone().cross(ARM).normalize(), NS = X.clone().cross(SHAFT).normalize();
export const CLUB_LENGTH = SHAFT.length();
SHAFT.normalize();
// the club's own frame: -y down the shaft, +x where its face looks (the target, at the ball)
const SIDE = X.clone().addScaledVector(SHAFT, -X.dot(SHAFT)).normalize();
export const ADDRESS = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(SIDE, SHAFT.clone().negate(), SIDE.clone().cross(SHAFT.clone().negate())));
const TURN = new THREE.Quaternion();
const sat = (u) => Math.max(0, Math.min(1, u)), ease = (u) => ((u = sat(u)), u * u * (3 - 2 * u));

/** The club's angle `t` s after it's let go from `from` (the top of the backswing): down through the ball at HIT s, on into the finish. */
export const HIT = 0.16;
export function swingAt(t, from, putt = false) {
  const end = putt ? FINISH.putt * Math.min(1, 0.35 + from / TOP.putt) : FINISH.full;
  if (t < HIT) return from * (1 - (t / HIT) ** (putt ? 1.6 : 2.4)); // (slow off the top, fastest at the ball)
  return -end * Math.sin(sat((t - HIT) / (putt ? 0.42 : 0.5)) ** 0.75 * (Math.PI / 2));
}

export const newPose = () => ({ grip: V(0, 0, 0), club: new THREE.Quaternion(), turn: 0, lean: 0, tilt: 0, sway: 0, drop: 0, heel: 0 });
/** The golfer at `theta`: the hands' spot, how the club lies, and the body's turn, lean, tilt, sway, drop and back heel. */
export function swingPose(theta, putt, out = newPose()) {
  const back = sat(theta / TOP.full), thru = sat(-theta / FINISH.full), k = putt ? 1 : 0.74;
  // the hands go round the chest, the shaft round the hands: less than it at first (one piece away), the wrists cocked after
  const arm = theta * k - (putt ? 0 : 0.28 * ease(back * 1.3) - 0.22 * ease(thru * 1.2));
  out.grip.copy(ARM).applyAxisAngle(NA, arm).add(CHEST);
  out.club.copy(TURN.setFromAxisAngle(NS, theta)).multiply(ADDRESS);
  const turn = putt ? -0.05 * theta : -0.82 * ease(back) + 1.25 * ease(thru);
  if (!putt) {
    // (carried round with the chest, not only up its plane)
    const c = Math.cos(turn * 0.45), s = Math.sin(turn * 0.45), { x, z } = out.grip;
    out.grip.x = x * c + z * s;
    out.grip.z = z * c - x * s;
    out.club.premultiply(TURN.setFromAxisAngle(UP, turn * 0.45));
  }
  out.turn = turn;
  out.lean = (putt ? 0.24 : 0.17) * (1 - ease(thru)) - 0.08 * ease(thru);
  out.tilt = putt ? 0 : 0.07 * ease(back) - 0.1 * ease(thru);
  out.sway = putt ? 0 : -0.045 * ease(back) + 0.13 * ease(thru);
  out.drop = putt ? 0.03 : 0.035 + 0.03 * ease(back) - 0.05 * ease(thru);
  out.heel = putt ? 0 : ease((thru - 0.25) / 0.6); // the back heel comes up, the toe stays
  return out;
}
