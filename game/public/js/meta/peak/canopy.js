// Flying a BASE canopy (UNIVERSE.md §4 "The Send Spire"): a 9-cell ram-air wing of about 21 m² (230 sq ft), pure
// physics, no three.js and no DOM (game/meta/test/peak.test.mjs flies and lands it).
//
// Its numbers are a real canopy's: in full flight 11 m/s forward and 4.6 m/s down (a 2.4 glide); the brakes (both
// toggles pulled) slow it and flatten its glide down to 4 m/s forward at full brakes, and held there too long at too
// little speed it stalls (it falls out from under you at 7.5 m/s down). The toggles steer: one side pulled turns you
// that way, and a turn dives (more sink, the harder you turn).
//
// The flare: brakes pulled from full flight trade the speed you had for lift. The faster you were going and the
// deeper you pull, the more your sink falls away (to nothing, or a little climb: a balloon, if you flare high); the
// speed runs out in a second or two and the sink comes back. Flare at the right height (2–3 m) and you touch down at a
// walk; too early and you drop in from the top of it; too late, or not at all, and it's a hard landing.
//
//   const K = createCanopy({ x, y, z, heading, vx, vy, vz });  stepCanopy(K, dt, { left, right }) → events
//   touchdown(K) → { sink, speed, verdict: stand | plf | hard | injured }
import { pin as clamp, lerp } from "../../helpers.js";

export const CANOPY = {
  name: "Send Prowler 230",
  area: 21.4, // m²
  span: 7.3, chord: 2.9, cells: 9, lines: 3.1, // m: its shape (the 3D model), its lines to the risers
  V: [11, 8.2, 4.2], // m/s forward: no brakes, half, full
  W: [4.6, 3.4, 4.1], // m/s down: the same
  tauDown: 1.4, tauUp: 1.7, // s: the speed falling off under brakes, coming back as you let up
  flare: 0.045, // m/s less sink for each m²/s² of speed over the brakes' own (the deeper angle of attack lifts more)
  balloon: 1.6, // m/s: the most a flare climbs
  stall: { b: 0.86, V: 4.6, t: 0.8, W: 7.5, out: 0.45 }, // brakes past b under V m/s for t s: stalled until under `out`
  turn: 1.3, // rad/s at one full toggle in full flight
  turnSink: 4.5, // m/s more sink in a full one-toggle turn
  toggle: 3.2, // /s: how fast the toggles move
  land: { stand: 2.5, plf: 4.4, hard: 6.5, run: 9 }, // m/s down at touchdown (stand needs under `run` forward too)
};
/** The steady forward speed and sink at symmetric brakes b (0..1). */
export function steady(b) {
  const T = CANOPY;
  return b <= 0.5 ? { V: lerp(T.V[0], T.V[1], b / 0.5), W: lerp(T.W[0], T.W[1], b / 0.5) } : { V: lerp(T.V[1], T.V[2], (b - 0.5) / 0.5), W: lerp(T.W[1], T.W[2], (b - 0.5) / 0.5) };
}

/** A canopy just opened over a jumper moving at (vx, vy, vz), flying `heading` (rad). */
export function createCanopy({ x, y, z, heading = 0, vx = 0, vy = -5, vz = 0 }) {
  return { p: { x, y, z }, heading, V: Math.max(4, Math.hypot(vx, vz) * 0.4 + 6), W: Math.max(4.6, -vy * 0.3), bL: 0, bR: 0, stalled: false, stallT: 0, t: 0, yawRate: 0, flareK: 0 };
}

/** One step under the canopy. input: { left, right } (0..1, the toggles you want). Events: stall, recover. */
export function stepCanopy(K, dt, inp = {}) {
  const ev = [];
  const T = CANOPY;
  K.t += dt;
  K.bL += clamp((inp.left ?? 0) - K.bL, -T.toggle * dt, T.toggle * dt);
  K.bR += clamp((inp.right ?? 0) - K.bR, -T.toggle * dt, T.toggle * dt);
  const b = (K.bL + K.bR) / 2, diff = K.bR - K.bL;
  const st = steady(b);
  // the stall: deep brakes, too slow, too long
  if (!K.stalled && b > T.stall.b && K.V < T.stall.V) {
    K.stallT += dt;
    if (K.stallT > T.stall.t) (K.stalled = true), ev.push("stall");
  } else if (!K.stalled) K.stallT = Math.max(0, K.stallT - dt);
  if (K.stalled && b < T.stall.out) {
    K.stalled = false;
    K.stallT = 0;
    ev.push("recover");
  }
  const tgtV = K.stalled ? 2 : st.V;
  const tau = tgtV < K.V ? T.tauDown : T.tauUp;
  K.V += ((tgtV - K.V) / tau) * dt;
  // the flare: with the brakes down the wing flies at a deeper angle, and the speed it still carries over what those
  // brakes would fly it at lifts you (it runs out as the speed does)
  K.flareK = K.stalled ? 0 : T.flare * Math.max(0, K.V * K.V - st.V * st.V) * Math.min(1, b * 1.6);
  // the turn, and the dive in it
  K.yawRate = T.turn * diff * clamp(K.V / T.V[0], 0.3, 1.2);
  K.heading += K.yawRate * dt;
  let W = K.stalled ? T.stall.W : st.W + T.turnSink * Math.abs(diff) * (1 - b * 0.7);
  W -= K.flareK;
  K.W += (W - K.W) * Math.min(1, dt * 6); // (the body swings under the wing: no instant change)
  K.W = Math.max(-T.balloon, K.W);
  K.p.x += Math.sin(K.heading) * K.V * dt;
  K.p.z += Math.cos(K.heading) * K.V * dt;
  K.p.y -= K.W * dt;
  return ev;
}

/** Landing: how hard you came down. */
export function touchdown(K) {
  const L = CANOPY.land, sink = Math.max(0, K.W), speed = K.V;
  const verdict = sink <= L.stand && speed <= L.run ? "stand" : sink <= L.plf ? "plf" : sink <= L.hard ? "hard" : "injured";
  return { sink, speed, verdict, safe: verdict === "stand" || verdict === "plf" };
}
