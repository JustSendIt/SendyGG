// The NPC surfers of Send Surfing: what each one does with the same controls you have (rider.js's input). Pure: the server
// surfs them (game/meta/surfing.mjs), the tests do, and the page's lobby shows one riding the wave behind it.
//
//   const n = createSurfer("normal", random);   surferInput(n, rider.state, dir, dt) → { steer, push, jump, grab }
import { V } from "./wave.js";
import { pin as clamp, wrapAngle as wrap } from "../helpers.js";

/**
 * high/low: how far up the wall and down it they turn; sharp: how hard; tube: how often they look for it; air: how often
 * they go for one, spin: half turns in it at most; slip: how often a move goes wrong; pop: how late or early they stand up (s).
 */
export const SURFER_LEVELS = {
  easy: { name: "Easy", high: 0.7, low: 0.32, sharp: 0.62, tube: 0.12, air: 0, spin: 0, slip: 0.2, pop: 0.6 },
  normal: { name: "Normal", high: 0.86, low: 0.24, sharp: 0.82, tube: 0.4, air: 0.16, spin: 1, slip: 0.1, pop: 0.35 },
  hard: { name: "Hard", high: 0.97, low: 0.18, sharp: 1, tube: 0.65, air: 0.34, spin: 2, slip: 0.045, pop: 0.14 },
};
export const SURFER_LEVEL_IDS = Object.keys(SURFER_LEVELS);

export function createSurfer(level = "normal", random = Math.random) {
  const L = SURFER_LEVELS[level] ?? SURFER_LEVELS.normal;
  return { L, level, random, plan: "down", t: 0, wave: -1, popAt: 1.05, spin: 0, slipT: 0, tube: 0, deep: 0.5, goal: 2, side: 1, over: false, air: false, high: L.high };
}
/** What surfer n presses this frame. s: rider.js's state; dir: the break's. */
export function surferInput(n, s, dir, dt, out = {}) {
  const L = n.L, rnd = n.random;
  out.steer = out.push = 0;
  out.jump = out.grab = out.skip = false;
  if (s.j !== n.wave && s.phase === "paddle") {
    n.wave = s.j;
    n.popAt = 1.05 + (rnd() - 0.5) * 2 * L.pop;
    n.plan = "down";
    n.t = 0;
    n.tube = 0;
  }
  if (s.phase === "paddle") {
    out.jump = s.T >= n.popAt;
    return out;
  }
  if (s.phase === "air") {
    if (s.fell) return out;
    // round, and stop in time
    const left = n.spin * Math.PI - Math.abs(s.spin);
    out.steer = n.over || (left > 0.35 && s.T < 1.1) ? n.side : 0; // (now and then it doesn't stop in time)
    out.grab = n.spin > 0 && s.T > 0.2 && s.T < 0.9;
    n.plan = "down";
    n.t = 0;
    return out;
  }
  if (s.phase !== "ride") return out;
  n.t += dt;
  const w = s.wave, len = w.len, end = (5 + w.tube) * len, q = s.q;
  let want = null; // the heading it wants (psi)
  const behind = q > end * 0.75 && !(n.tube > 0 && n.deep > 0.8), far = q < -17 * len;
  if (behind) {
    // the tube's closing, or the foam's on it: low on the wall, straight down the line, pumping
    out.push = 1;
    want = s.h > 0.42 ? -0.75 : -0.35;
  } else if (n.tube > 0 || s.tube > 0) {
    // set up for the tube: a low line, slowing till the lip's over it, then speed
    n.tube -= dt;
    want = s.h > 0.52 ? -0.8 : s.h < 0.28 ? -0.1 : -0.5;
    const out_ = n.tube <= 0 || s.tube > n.goal;
    if (out_) n.tube = 0;
    out.push = out_ || q > end * n.deep ? 1 : q < 3.5 * len ? -1 : 0;
    if (q > end * (n.deep + 0.15)) n.tube = 0;
  } else if (n.plan === "down") {
    // down to the bottom, and round off it
    want = far ? -2.4 : -1.05;
    out.push = 0.6;
    if (s.h < L.low || n.t > (far ? 2.2 : 1.5)) {
      n.plan = "up";
      n.t = 0;
      n.air = rnd() < L.air && !far && s.V > 8;
      if (rnd() < L.tube * 0.45 && w.tube > 4 && !far) (n.tube = 5.5), (n.plan = "down"), (n.goal = 1 + 3 * rnd() * L.high), (n.deep = 0.3 + 0.22 * rnd() + (rnd() < L.slip * 2.5 ? 0.5 : 0));
      n.high = L.high * (0.86 + 0.16 * rnd());
    }
  } else {
    want = s.psi < -1.9 ? -0.8 : 0.95 + 0.25 * L.sharp; // (out of a cutback the way it came, not all the way round)
    if (n.air && s.h > 0.72) {
      out.jump = true;
      n.spin = Math.floor(rnd() * (L.spin + 1));
      n.side = rnd() < 0.5 ? -1 : 1;
      n.over = rnd() < L.slip * 2.2;
    }
    if (s.h > n.high || n.t > 1.4) (n.plan = "down"), (n.t = 0);
    if (behind) n.plan = "down";
  }
  if (want != null) {
    const off = wrap(want - s.psi);
    out.steer = clamp(off * 2.2, -L.sharp, L.sharp) * -dir;
  }
  // now and then it loses the plot a moment
  if (n.slipT > 0) (n.slipT -= dt), (out.steer *= -0.6), (out.push = 0);
  else if (rnd() < L.slip * dt * 0.5) n.slipT = 0.6;
  return out;
}
export { V as SECTION };
