// What the sports played by hand share (hands.js: the racket, the bat, the bowling ball; hands-ball.js: the games with a
// ball in your hands, a stick or your legs): where a point of your hand is, a ball tossed up to be struck, a ball let go
// of, a stroke at its fastest, a hand on the ball.
import * as THREE from "three";

const V = new THREE.Vector3(), Q = new THREE.Quaternion();
/** Where a point of the hand's (along its handle, `d` m ahead) is. */
export const ahead = (h, d, out = new THREE.Vector3()) => out.set(0, 0, -d).applyQuaternion(h.q).add(h.p);
/** A point as the hand sees it. */
export const local = (at, h, out) => out.copy(at).sub(h.p).applyQuaternion(Q.copy(h.q).invert());

const FLOAT = 8.2; // m/s²: a tossed ball hangs a little longer than a real one
/**
 * A ball tossed up to be served. `st` keeps it; palm() says where your hand has it, `to` is where it should come down
 * (both the world's). It goes up when your other hand lets go of it on its way up, or when your main one squeezes. Answers
 * it in the air: { p, was, v }, or null while it's in your hand.
 */
export function toss(st, T, dt, main, off, palm, to) {
  if (!st.up) {
    T.hold(() => T.toField(st.up ? st.up.p : palm()));
    const threw = off.on && st.had && !off.squeeze, ask = main.squeeze && !st.asked && !main.ui;
    (st.had = off.on && off.squeeze && !off.ui), (st.asked = main.squeeze);
    if (T.age < 0.4 || (!threw && !ask)) return null;
    const v = threw ? off.fling() : new THREE.Vector3();
    if (threw && v.y < 1.2) return null; // (put down again, not tossed)
    const p = palm();
    v.y = threw ? Math.min(5.6, Math.max(4, v.y * 1.25)) : 4.8;
    // (it goes up where a server's should: most of the way to where it's best struck)
    const t = (2 * v.y) / FLOAT;
    v.x = (v.x * 0.3 + ((to.x - p.x) / t) * 1.2) / 1.5, v.z = (v.z * 0.3 + ((to.z - p.z) / t) * 1.2) / 1.5;
    st.up = { p, v, was: p.clone() };
    (off.on ? off : main).buzz("loose", 0.7);
    return null;
  }
  const u = st.up;
  u.was.copy(u.p);
  u.v.y -= FLOAT * dt;
  u.p.addScaledVector(u.v, dt);
  if (T.toField(u.p)[1] < 0.4) return (st.up = null); // (it came down: once more)
  return u;
}

/**
 * A ball in your hands: squeezed by one or by both, thrown when a hand lets go. Answers { held (which hands have it), let
 * (how it left: the world's m/s, or null) }.
 */
export function inHand(st, main, off) {
  const held = [main, off].filter((h) => h.on && h.squeeze && !h.ui), had = st.held ?? [];
  const gone = had.filter((h) => !held.includes(h));
  st.held = held;
  if (!gone.length) return { held, let: null };
  // (thrown with both, it goes as both went)
  const v = new THREE.Vector3();
  for (const h of had) v.addScaledVector(h.fling(V), 1 / had.length);
  st.held = [];
  return { held: [], let: v, from: gone[0] };
}

/** A stroke, told at its fastest: step(dt, v (the field's), min m/s) → that v as it slows again, or null. */
export function createStroke() {
  let top = 0, best = null, late = 0;
  return {
    get fast() { return top; },
    step(dt, v, min) {
      const s = Math.hypot(v[0], v[1], v[2]);
      if (s > top) return (top = s), (best = v), (late = 0), null;
      late += dt;
      if (top >= min && best && (s < top * 0.84 || late > 0.06)) {
        const out = best;
        (top = Infinity), (best = null); // (one a stroke: till the arm's slow again)
        return out;
      }
      if (s < min * 0.55) (top = 0), (best = null), (late = 0);
      return null;
    },
    reset() { (top = 0), (best = null), (late = 0); },
  };
}

const A = new THREE.Vector3(), B = new THREE.Vector3();
/** How near a ball that went from `was` to `now` came to a point that went from `p0` to `p1` meanwhile (the world's, m). */
export function nearest(was, now, p0, p1) {
  A.copy(was).sub(p0), B.copy(now).sub(p1).sub(A);
  const d = B.lengthSq(), k = d > 1e-9 ? Math.min(1, Math.max(0, -A.dot(B) / d)) : 0;
  return A.addScaledVector(B, k).length();
}
