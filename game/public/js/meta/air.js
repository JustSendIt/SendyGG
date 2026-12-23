// A vehicle in the air (UNIVERSE.md §4 "In the air on a vehicle"): the same on every one you ride (the snowmobiles, the
// jet skis, the mountain bikes, the motorbikes, the ATVs), as pure maths (no three.js, no DOM: the vehicles' physics and
// the tests share it). Nothing turns by itself: the machine goes round only as far and as fast as you turn it.
//
//   A / D        spin it (about its upright axis)
//   W / S        flip it: W back (a backflip), S forward. The throttle (or brake) still held on from the ground only
//                eases the nose a little (so a jump taken on the gas isn't a flip); let go and press it again to flip
//   Z / X        roll it (a barrel roll); or hold the grab and steer
//   C (held)     a grab: off the seat, hanging on to the grab bar (it scores by how long you hold it)
//
// Let go and it stops turning where it is. How you come down is how well it's lined up: square it rides on clean; a
// little off, or sideways, it's sketchy (half the points; the wheels swing it straight); nose first, on its back or on
// its side you're off. A landing is named and scored by what it really turned: whole flips, spins and rolls, the grab,
// the air and the height (`airScore`).
//
//   airReset(h, gasHeld)             at take-off: no turn yet; gasHeld: the throttle (or brake) is on as it leaves
//   airTurn(h, dt, inp, R)           inp { spin, flip, roll, grab } (-1..1; grab a boolean), R the machine's rates (FREE's)
//   airTally(h, R)                   what it has turned: whole turns, which way, and how far off square each axis is
//   airScore({ spins, flips, flipDir, rolls, grab, air, height, clean })  → { pts, label, send }
//   airKeys(input, steer)            what the controls ask of the air (controls.js's state): { spin, roll, grab }
//   airShow(h)                       what others should see it doing now: 0 rolling right, 1 flipping back, 2 rolling
//                                    left, 3 flipping forward, 4 a grab; -1 none (added to a ride's first air code)
//   airHint                          the keys, for a ride's first-time hint
// It keeps on the hull h: spin, flip, twist (the turns so far, rad: about its upright, its side-to-side and its
// front-to-back axis), spinV, flipV, twistV (rad/s), grab (s held), grabbing, gasHeld.
import { clamp, wrapAngle as wrap } from "../helpers.js";

const TAU = Math.PI * 2;

export const FREE = {
  spin: 5.4, // rad/s at full lock (A/D): a 360 in a little over a second
  flip: 5.2, // rad/s (W/S pressed in the air)
  roll: 5.8, // rad/s (Z/X)
  take: 8, // 1/s: how fast the turning takes up what you ask, and stops when you let go
  hold: [0.35, 0.22], // the throttle held on from the ground: rad/s it eases the nose, and how far (rad) at most
  grab: 0.3, // s a grab is held before it counts
  land: { clean: [0.42, 0.45, 0.5], ok: [0.85, 1.15] }, // rad off square: a clean landing's flip, roll and spin at most; a crash past this flip, this roll
};

/** At take-off: nothing turned yet. gasHeld: the throttle (or the brake) is on as it leaves the ground. */
export function airReset(h, gasHeld = false) {
  return Object.assign(h, { spin: 0, flip: 0, twist: 0, spinV: 0, flipV: 0, twistV: 0, grab: 0, grabbing: false, gasHeld: Boolean(gasHeld) });
}

/**
 * One step in the air: the turning follows what's asked (and only that). Returns the yaw it turned this step (the
 * caller adds it to the hull's heading).
 */
export function airTurn(h, dt, inp = {}, R = FREE) {
  const spin = clamp(inp.spin ?? 0, -1, 1), flip = clamp(inp.flip ?? 0, -1, 1), roll = clamp(inp.roll ?? 0, -1, 1);
  // (the gas or the brake held on from the ground: only a little of the nose, never a flip; let go and it's free)
  if (h.gasHeld && Math.abs(flip) < 0.15) h.gasHeld = false;
  let flipWant = flip * (h.gasHeld ? R.hold[0] : R.flip);
  if (h.gasHeld && Math.abs(h.flip) >= R.hold[1] && flipWant * h.flip > 0) flipWant = 0;
  const k = Math.min(1, dt * R.take);
  h.spinV += (spin * R.spin - h.spinV) * k;
  h.flipV += (flipWant - h.flipV) * k;
  h.twistV += (roll * R.roll - h.twistV) * k;
  h.spin += h.spinV * dt;
  h.flip += h.flipV * dt;
  h.twist += h.twistV * dt;
  h.grabbing = Boolean(inp.grab);
  if (h.grabbing) h.grab += dt;
  return h.spinV * dt;
}

const off = (a) => Math.abs(wrap(a - Math.round(a / TAU) * TAU));
/**
 * What it has turned so far: whole flips (and which way: flipDir -1 back, 1 forward), spins and rolls, how far off
 * square each is (rad), and the grab (s, 0 if it wasn't held long enough to count). A turn counts when it's all the
 * way round: one landed short (off by more than a clean landing allows) counts only its whole turns.
 */
export function airTally(h, R = FREE) {
  const L = R.land, spinOff = off(h.spin), flipOff = off(h.flip), rollOff = off(h.twist);
  const whole = (a, o, ok) => (o > ok ? Math.floor : Math.round)(Math.abs(a) / TAU);
  return {
    spins: whole(h.spin, spinOff, L.clean[2]),
    flips: whole(h.flip, flipOff, L.clean[0]),
    flipDir: h.flip >= 0 ? -1 : 1,
    rolls: whole(h.twist, rollOff, L.clean[1]),
    spinOff,
    flipOff,
    rollOff,
    grab: h.grab >= R.grab ? h.grab : 0,
  };
}

/** A landing's points and name, from what it really turned: flips, spins, rolls, the grab, the air and the height. */
export function airScore({ spins = 0, flips = 0, flipDir = -1, rolls = 0, grab = 0, air = 0, height = 0, clean = true } = {}) {
  const parts = [], many = (n) => (n === 2 ? "Double " : n > 2 ? `${n}× ` : "");
  let pts = 0, n = 0;
  if (flips > 0) {
    pts += (flipDir < 0 ? 600 : 800) * flips + 500 * (flips - 1);
    parts.push(`${many(flips)}${flipDir < 0 ? "Backflip" : "Frontflip"}`);
    n++;
  }
  if (rolls > 0) {
    pts += 500 * rolls + 400 * (rolls - 1);
    parts.push(`${many(rolls)}Barrel Roll`);
    n++;
  }
  if (spins > 0) {
    pts += 320 * spins + 200 * (spins - 1);
    parts.push(`${spins * 360}`);
    n++;
  }
  if (grab > 0) {
    pts += Math.round(120 + 160 * Math.min(grab, 4));
    parts.push("Seat Grab");
    n++;
  }
  if (air >= 0.6) pts += Math.round(50 * Math.min(air, 5));
  if (height >= 2) pts += Math.round(25 * Math.min(height, 20));
  if (n > 1) pts = Math.round(pts * (1 + 0.3 * (n - 1)));
  if (!clean) pts = Math.round(pts / 2);
  if (!parts.length) parts.push(air >= 1.4 ? "Huge air" : air >= 0.6 ? "Big air" : "Air");
  return { pts, label: parts.join(" "), send: air >= 1.2 || pts >= 400 };
}

/**
 * How a landing goes, from how it's lined up: nose (rad its pitch, with what it has flipped, is off the ground's), side
 * (the same for its roll, with what it has rolled), and what it has turned (airTally). Returns { why } for a crash
 * ("nose": on its nose or its back; "side": on its side), or { clean, sketchy, sideways } (sideways: come down across
 * the way it's going: the caller swings it straight) with the tally and the score's inputs.
 */
export function airLanding(h, nose, side, R = FREE) {
  const L = R.land, t = airTally(h, R);
  if (nose > L.ok[0]) return { why: "nose", ...t };
  if (side > L.ok[1]) return { why: "side", ...t };
  const sideways = t.spinOff > L.clean[2];
  const clean = !sideways && nose < L.clean[0] && side < L.clean[1];
  return { why: null, clean, sketchy: !clean, sideways, ...t };
}

/**
 * What the controls ask of the air on any ride (controls.js's state, and the ride's own steer -1..1): the roll keys
 * (Z/X), or the grab held with a steer (so a thumb stick or a gamepad rolls too: then that steer isn't a spin).
 */
export function airKeys(input, steer = 0) {
  const grab = Boolean(input.descendHeld), key = clamp(input.roll ?? 0, -1, 1);
  const lean = !key && grab && Math.abs(steer) > 0.5;
  return { steer: lean ? 0 : steer, roll: key || (lean ? Math.sign(steer) : 0), grab };
}
/** What others should see it doing now, from how it's turning (the faster of a roll and a flip; else a held grab). */
export function airShow(h) {
  const f = Math.abs(h.flipV ?? 0), r = Math.abs(h.twistV ?? 0);
  if (r > 1.2 && r >= f) return h.twistV > 0 ? 0 : 2;
  if (f > 1.2) return h.flipV > 0 ? 1 : 3;
  return h.grabbing ? 4 : -1;
}
/** How a code's air show turns a ride drawn for someone else: rad/s of flip and of roll, and the grab. */
export const AIR_SHOWN = [{ roll: 1 }, { flip: 1 }, { roll: -1 }, { flip: -1 }, { grab: true }];
export const airHint = "in the air: A/D spin · W backflip, S front flip · Z/X roll (or grab + steer) · hold C to grab";
