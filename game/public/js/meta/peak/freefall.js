// BASE jumping's freefall and opening (UNIVERSE.md §4 "The Send Spire"), and the heat of a fall from space: pure physics,
// no three.js and no DOM (game/meta/test/peak.test.mjs flies it; the server checks a pull with minOpenAlt).
//
// Freefall: gravity, and the air's force on you, ½ρv²: drag (CdA) against your way through it, and lift (ClA) square to
// it in the plane of your heading, which turns falling into flying forward. Belly to earth (CdA 0.42 m²) you reach about
// 55 m/s; tracking (W: arms back, legs straight) you trade some of it for ~30 m/s across; a wingsuit glides 2:1. The air
// thins with height (ρ = 1.225 e^(−y/8500)). It takes a few seconds off the exit for the air to build: a track needs
// airspeed before it flies.
//
// The pull: your hand to the pilot chute (`PULL.throw`), the pilot chute catches air and stretches the bridle and the
// lines (faster the faster you fall: `PULL.bridle` m at your speed, a hesitation at low speed), then the canopy
// inflates (`inflateT`, slower at low speed) and its drag takes you from freefall to flight. Pull too low and the
// ground comes first. An opening turns you off your heading, more if you weren't flat and still when you pulled
// (`PULL.off`): facing the wall, that's an object strike.
//
//   const J = createJumper({ x, y, z, heading, suit, run });  stepFreefall(J, dt, { track, turn, pull }) → events
//   J.phase: freefall | pilot | bridle | inflate | open (canopy.js takes over)
//   minOpenAlt(v): m an opening from v m/s needs;  heatOf(speed, agl): 0..1 the fire of a fall from space
import { pin as clamp, smooth, lerp } from "../../helpers.js";

export const AIR = { rho0: 1.225, scale: 8500, g: 9.81 };
export const rhoAt = (y) => AIR.rho0 * Math.exp(-Math.max(0, y) / AIR.scale);
/** Suits: drag and lift areas (m²) belly to earth and fully tracking. */
export const SUITS = {
  track: { id: "track", name: "Tracking suit", belly: { CdA: 0.42, ClA: 0 }, flat: { CdA: 0.5, ClA: 0 }, track: { CdA: 0.385, ClA: 0.335 } },
  wingsuit: { id: "wingsuit", name: "Wingsuit", belly: { CdA: 0.55, ClA: 0.12 }, flat: { CdA: 0.66, ClA: 0.05 }, track: { CdA: 0.4, ClA: 0.88 } },
};
export const JUMPER = { mass: 80, push: 2.6, runPush: 4.4, hop: 0.6, turn: 1.15, trackIn: 1.2, sideDamp: 1.6, vMaxH: 38 };
export const PULL = { throw: 0.5, bridle: 7, hesitate: 0.3, inflate: [0.9, 22], canopyCdA: 13, off: [10, 55] };
/** s for the canopy to inflate from line stretch at v m/s (slower at low speed). */
export const inflateT = (v) => PULL.inflate[0] + PULL.inflate[1] / Math.max(v, 12);

/** A jumper off the exit at (x, y, z) facing `heading` (rad: atan2 of the way out's x, z); `run`: a running exit. */
export function createJumper({ x, y, z, heading = 0, suit = "track", run = false, rand = Math.random }) {
  const push = run ? JUMPER.runPush : JUMPER.push;
  return {
    phase: "freefall",
    p: { x, y, z },
    v: { x: Math.sin(heading) * push, y: JUMPER.hop, z: Math.cos(heading) * push },
    heading,
    suit: SUITS[suit] ? suit : "track",
    track: 0, // -1 flat (spread, slowest), 0 belly, 1 a full track
    t: 0, // s since the exit
    pullAt: null, // { t, y, v }
    pt: 0, // s into the opening's phase
    open: 0, // 0..1 how far the canopy has inflated
    offHeading: 0,
    asym: 0,
    rand,
  };
}

const L = { x: 0, y: 0, z: 0 };
/** One step of freefall (or the opening). input: { track: -1..1, turn: -1..1, pull }. Events: pull, lineStretch, open. */
export function stepFreefall(J, dt, inp = {}) {
  const ev = [];
  J.t += dt;
  const S = SUITS[J.suit];
  const want = J.phase === "freefall" ? clamp(inp.track ?? 0, -1, 1) : 0;
  J.track += clamp(want - J.track, -dt / JUMPER.trackIn, dt / JUMPER.trackIn);
  if (J.phase === "freefall") J.heading += (inp.turn ?? 0) * JUMPER.turn * dt;
  // the air's force
  const v = J.v, V = Math.hypot(v.x, v.y, v.z) || 1e-6, rho = rhoAt(J.p.y);
  const k = J.track, A = k >= 0 ? { CdA: lerp(S.belly.CdA, S.track.CdA, k), ClA: lerp(S.belly.ClA, S.track.ClA, k) } : { CdA: lerp(S.belly.CdA, S.flat.CdA, -k), ClA: lerp(S.belly.ClA, S.flat.ClA, -k) };
  let CdA = A.CdA, ClA = A.ClA;
  // the opening: the canopy's drag grows as it inflates (its lift: canopy.js, once it's open)
  if (J.phase === "inflate") {
    CdA += PULL.canopyCdA * Math.pow(J.open, 1.5);
    ClA *= 1 - J.open;
  }
  const q = 0.5 * rho * V * V, m = JUMPER.mass;
  const hx = Math.sin(J.heading), hz = Math.cos(J.heading);
  // lift: square to the airflow, in the plane of the heading (s = the body's side, s × v̂)
  const sx = -hz, sz = hx; // ĥ × ŷ
  const vx = v.x / V, vy = v.y / V, vz = v.z / V;
  L.x = 0 * vz - sz * vy; // s × v̂ with s = (sx, 0, sz)
  L.y = sz * vx - sx * vz;
  L.z = sx * vy - 0 * vx;
  if (L.y < 0) (L.x = -L.x), (L.y = -L.y), (L.z = -L.z);
  const ax = (-CdA * q * vx + ClA * q * L.x) / m, ay = (-CdA * q * vy + ClA * q * L.y) / m - AIR.g, az = (-CdA * q * vz + ClA * q * L.z) / m;
  v.x += ax * dt;
  v.y += ay * dt;
  v.z += az * dt;
  // a body weathervanes into its heading: sideways drift dies away
  const side = v.x * sx + v.z * sz, kd = Math.min(1, JUMPER.sideDamp * dt);
  v.x -= sx * side * kd;
  v.z -= sz * side * kd;
  const vh = Math.hypot(v.x, v.z);
  if (vh > JUMPER.vMaxH) (v.x *= JUMPER.vMaxH / vh), (v.z *= JUMPER.vMaxH / vh);
  J.p.x += v.x * dt;
  J.p.y += v.y * dt;
  J.p.z += v.z * dt;

  // the opening
  if (J.phase === "freefall" && inp.pull) {
    J.phase = "pilot";
    J.pt = 0;
    J.pullAt = { t: J.t, y: J.p.y, v: Math.hypot(v.x, v.y, v.z) };
    // how far off heading it'll open: more when you weren't flat and still
    J.asym = clamp(Math.abs(inp.turn ?? 0) + Math.abs(J.track) * 0.6, 0, 1.5);
    const span = lerp(PULL.off[0], PULL.off[1], clamp(J.asym, 0, 1)) * (Math.PI / 180);
    J.offHeading = (J.rand() * 2 - 1) * span;
    ev.push("pull");
  } else if (J.phase === "pilot") {
    J.pt += dt;
    if (J.pt >= PULL.throw) (J.phase = "bridle"), (J.pt = 0), (J.bridleT = PULL.bridle / Math.max(6, V) + (V < 15 ? PULL.hesitate : 0));
  } else if (J.phase === "bridle") {
    J.pt += dt;
    if (J.pt >= J.bridleT) {
      J.phase = "inflate";
      J.pt = 0;
      J.inflateT = inflateT(V);
      ev.push("lineStretch");
    }
  } else if (J.phase === "inflate") {
    J.pt += dt;
    J.open = smooth(0, 1, J.pt / J.inflateT);
    // the canopy swings you round to its heading as it opens
    J.heading += (J.offHeading * dt) / J.inflateT;
    if (J.pt >= J.inflateT) {
      J.phase = "open";
      J.open = 1;
      ev.push("open");
    }
  }
  return ev;
}

/** The altitude (m) an opening from v m/s needs, pull to a canopy flying (no margin: the HUD adds one). */
export function minOpenAlt(v) {
  const tB = PULL.bridle / Math.max(6, v) + (v < 15 ? PULL.hesitate : 0);
  // the throw and the bridle at speed (barely slowing), then the inflation (from v down to the canopy's ~5 m/s sink)
  return v * (PULL.throw + tB) + ((v + 5) / 2) * inflateT(v) * 0.85;
}

/** Freefall's terminal speed (m/s) for a drag area at height y. */
export const terminal = (CdA, y = 0) => Math.sqrt((2 * JUMPER.mass * AIR.g) / (rhoAt(y) * CdA));

// --- a fall from space: the ball of fire ---------------------------------------------------------------------------------
// Out of space (over `from` m above the ground) a long fall isn't held to the float: you drop to `speed` m/s (the server
// lets 80 down) until the thicker air near the ground, where the flame's brake takes over again and brings you down to
// the float as it always has (player.js hooks.fall).
export const REENTRY = { from: 250, speed: 72, brakeTop: 280, brakeLow: 70, vMin: 30, vFull: 68, top: 900 };
/** The fastest a fall from space may come down at `agl` m over the ground (float: the flame's gentle speed). */
export const reentrySpeed = (agl, float) => float + (REENTRY.speed - float) * smooth(REENTRY.brakeLow, REENTRY.brakeTop, agl);
/** How fierce the fire round a falling body is (0..1): its speed, and the air it's in (thinner, higher: brighter). */
export const heatOf = (speed, agl) => smooth(REENTRY.vMin, REENTRY.vFull, speed) * (0.35 + 0.65 * smooth(60, REENTRY.top, agl));
