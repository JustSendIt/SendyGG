// Send Golf by hand, in VR: the club's in your hand and its head is where your arm puts it. The ball goes as the head
// meets it: how fast the head is going is how far, the way it's going and the way its face looks are the line and the
// curve. The shot it answers is one the swing meter could have made (physics.js plays it, on the server as always).
// Pure but for three.js's vectors (golf-hands.test.mjs).
import * as THREE from "three";
import { CLUB, G, GRASS } from "./physics.js";

const RAD = Math.PI / 180, LONGEST = 1.5, SHORTEST = 0.5; // m from your hand to the club's head
const REACH = { full: 0.2, putt: 0.13 }, HIGH = 0.22, LOW = 0.32; // m the head may pass beside, over and under the ball's middle: a club weighs nothing in a headset
const LEAST = { full: 1.5, putt: 0.25 }, TRIED = { full: 3, putt: 0.5 }; // m/s: slower is a nudge at the ball, or no practice swing
const DRAWN = { full: 0.22, putt: 0.05 }; // m it's drawn back first: a head only set down by the ball never hits it
const LOOK = 0.03, REST = 0.15, LOST = 16; // s its pace is measured over; s it rests by the ball to be lined up; m/s no hand goes at: the headset lost it and found it again
const PACE = Math.sqrt(2 * GRASS.green.mu * G * 32), SMASH = 1.35; // m/s the longest putt starts at (physics.js); how much faster a putter's ball goes than its head
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
/** An angle with some forgiveness: nothing for the first few degrees, a part of the rest, and never more than `most`. */
const tame = (a, give, keep, most) => Math.sign(a) * Math.min(most, Math.max(0, Math.abs(a) - give * RAD) * keep);

/** How fast the head goes in a full swing (m/s): an easy arm's in a living room, not a tour player's. */
export const fullOf = (id) => 15 * Math.sqrt((CLUB.get(id)?.speed || 47) / 62.9);
/** How far from the ball you stand (m, your eyes'): over a putt, back for a driver. */
export const standOf = (id) => (id === "P" ? 0.55 : id === "D" ? 1.02 : clamp(0.72 + ((CLUB.get(id)?.speed ?? 47) - 31) * 0.009, 0.72, 0.98));

/**
 * What the club did to the ball. v: the head's m/s as they met; aim: the line (rad, physics.js's: 0 is +z, + turns left);
 * face: where the face looked (rad off the aim, + left; null: nobody knows); off: m from the middle of the face, + toward
 * the toe. Answers { power, aim, shape, how, pure }.
 */
export function strike(club, v, aim, face = null, off = 0) {
  const flat = Math.hypot(v.x, v.z), path = wrap(Math.atan2(v.x, v.z) - aim), look = face ?? path * 0.5;
  const q = 1 - 0.3 * Math.min(1, Math.max(0, Math.abs(off) - 0.04) / 0.16) ** 2; // (off the middle, it gives less)
  let line, shape = 0, power;
  if (club === "P") (line = tame(0.6 * path + 0.4 * look, 1, 0.5, 9 * RAD)), (power = clamp((SMASH * flat * q) / PACE, 0.02, 1));
  else {
    // (a ball starts mostly where the face looks, and curves away from the way the club was going)
    const P = tame(path, 4, 0.4, 12 * RAD), F = tame(look, 3, 0.4, 12 * RAD);
    (line = 0.75 * F + 0.25 * P), (shape = clamp((F - P) / 0.14, -1, 1));
    // (physics.js: a third of a club's pace is its softest shot)
    power = clamp(((Math.hypot(flat, v.y) / fullOf(club)) * q - 0.3) / 0.7, 0.05, 1);
  }
  const how = Math.abs(off) > 0.12 ? (off > 0 ? "Off the toe" : "Off the heel") : Math.abs(shape) > 0.55 ? (shape > 0 ? "Hooked it left" : "Sliced it right") : Math.abs(line) < 0.02 ? "Pure!" : line > 0 ? "A touch left" : "A touch right";
  // (a drawn ball starts a little right of its line in physics.js)
  return { power, aim: aim + line + shape * 0.035, shape, how, pure: how === "Pure!" && Math.abs(shape) < 0.3 && q > 0.93 };
}

/**
 * Your club, frame by frame. Over the ball its shaft is as long as it takes for the head to lie on the grass, however tall
 * you are, and the head lies flat there with its face square to your line, however you hold it; it keeps both as you swing.
 * Your trigger held is your grip on it: without it a swing is for practice, and goes through the ball.
 */
export function createClubhead() {
  const head = new THREE.Vector3(), was = new THREE.Vector3(), hand = new THREE.Vector3(), down = new THREE.Vector3(), V = new THREE.Vector3(), F = new THREE.Vector3();
  const lie = new THREE.Quaternion(), wasQ = new THREE.Quaternion(), Q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), past = [];
  let long = 0.95, set = false, known = false, there = false, held = false, still = 0, drawn = 0;
  const me = {
    head,
    /** m from your hand to the head. */
    get long() { return long; },
    /** How the head sits on the shaft, as your hand sees it (its face +x, its sole down -y); null till you've stood over a ball. */
    get lie() { return known ? lie : null; },
    /** Another ball, or no swing now: what was before is no part of the next one. */
    rest() { (past.length = still = drawn = 0), (set = there = false); },
    /** The head's way over the last tenth of a second, `n` points of it, the oldest first (none while it's slow). */
    sweep(n = 24) {
      if (past.length < 2 || V.copy(past[0].p).sub(past[1].p).length() / past[0].dt < 5) return [];
      const out = [];
      for (let i = 0; i < n; i++) {
        const at = (past.length - 1) * (1 - i / (n - 1)), k = Math.min(past.length - 2, Math.floor(at)), a = past[k], b = past[k + 1], f = at - k;
        // (round the hand, not straight from one picture to the next)
        F.set(0, 0, -a.long).applyQuaternion(Q.slerpQuaternions(a.q, b.q, f)).add(V.lerpVectors(a.h, b.h, f)), out.push(F.toArray());
      }
      return out;
    },
    /**
     * h: your main hand (vr/motion.js); o: { ball (the world's), aim, club, can (it's yours to hit), left (left-handed) }.
     * Answers { hit } (strike's), { tried } (a practice swing: the same), { miss: true }, { near: true } (the head came to
     * the ball), or null.
     */
    step(dt, h, { ball, aim, club, can = true, left = false }) {
      if (!h?.on || !(dt > 0)) return me.rest(), null;
      const kind = club === "P" ? "putt" : "full", ax = Math.sin(aim), az = Math.cos(aim);
      if (set && V.copy(h.p).sub(hand).length() / dt > LOST) me.rest();
      hand.copy(h.p), down.set(0, 0, -1).applyQuaternion(h.q);
      // standing over it: as long as it takes to reach the grass
      const pace = h.v.length(), t = down.y < -0.2 ? (h.p.y - ball.y) / -down.y : Infinity;
      if (pace < 0.9 && h.w.length() < 2.5 && Math.hypot(h.p.x + down.x * t - ball.x, h.p.z + down.z * t - ball.z) < 0.5) long += (clamp(t, SHORTEST, LONGEST) - long) * (1 - Math.exp(-dt * 12));
      head.copy(h.p).addScaledVector(down, long);
      const by = Math.hypot(head.x - ball.x, head.z - ball.z) < 0.3 && Math.abs(head.y - ball.y) < 0.2;
      still = by && pace < 0.3 && h.w.length() < 1 ? still + dt : 0;
      let out = null;
      if (still > REST) {
        // lined up: the head flat on the grass, its face down your line
        lie.copy(Q.copy(h.q).invert()).multiply(Q.setFromAxisAngle(UP, aim - Math.PI / 2)), (known = true);
        if (!there) out = { near: true };
      }
      there = by && (there || still > REST);
      if (set) {
        // through the ball's line, toward the target, between the last picture and this one
        const a = (was.x - ball.x) * ax + (was.z - ball.z) * az, b = (head.x - ball.x) * ax + (head.z - ball.z) * az, back = drawn;
        drawn = Math.max(drawn - dt * 0.05, -b);
        if (a < 0 && b >= 0) {
          drawn = 0;
          const k = a / (a - b), x = was.x + (head.x - was.x) * k - ball.x, y = was.y + (head.y - was.y) * k - ball.y, z = was.z + (head.z - was.z) * k - ball.z;
          // (how fast, over the last few pictures; which way, as it went through)
          let from = past[0], s = dt;
          for (const p of past) if (((from = p), s >= LOOK)) break; else s += p.dt;
          const fast = V.copy(head).sub(from.p).length() / s, v = V.copy(head).sub(was).setLength(fast);
          // (+: beyond the ball, as you see it: the toe's side. You stand on the line's left, a left-hander on its right)
          const side = (z * ax - x * az) * (left ? -1 : 1);
          // (the stick turning you is no swing: your arm has to have done it)
          if (fast >= LEAST[kind] && v.x * ax + v.z * az > 0.4 * fast && back >= DRAWN[kind] && h.velocityAt(head, F).length() > 0.5 * LEAST[kind]) {
            const close = Math.abs(side) < REACH[kind] && y < HIGH && y > -LOW;
            let face = null;
            if (known) F.set(1, 0, 0).applyQuaternion(lie).applyQuaternion(Q.slerpQuaternions(wasQ, h.q, k)), (face = Math.hypot(F.x, F.z) > 0.3 ? wrap(Math.atan2(F.x, F.z) - aim) : null);
            if (face != null && Math.abs(face) > 1.2) face = null; // (rolled right over: no face to speak of)
            const shot = strike(club, v, aim, face, close ? side : 0);
            if (held && can && close) out = { hit: shot };
            else if (fast > TRIED[kind] && Math.abs(side) < 1.2) out = held && can ? { miss: true } : { tried: shot };
          }
        }
      }
      past.unshift({ dt, p: head.clone(), h: h.p.clone(), q: h.q.clone(), long });
      while (past.length > 3 && past.reduce((n, p) => n + p.dt, 0) > 0.11) past.pop();
      was.copy(head), wasQ.copy(h.q), (set = true);
      held = !h.ui && h.trigger > (held ? 0.35 : 0.55);
      return out;
    },
  };
  return me;
}
