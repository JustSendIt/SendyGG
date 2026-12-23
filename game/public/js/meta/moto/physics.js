// A Send Motocross bike's numbers (UNIVERSE.md §4 "Motorbikes"): a 450 four-stroke and its rider on the bike's own
// physics (bike/physics.js: createBike({ spec: MOTO }), stepBike). Pure data, no three.js, so the tests ride it in Node.
//
// An engine instead of legs: the throttle (W) puts out up to ~24 kW at the back wheel (Shift pins it: ~38 kW), as
// much as the rear tyre can put down (~0.9 g off the line), up to top gear's redline (~130 km/h); shut, the engine
// brakes it a little. 190 kg with the rider, a 1.48 m wheelbase, long-travel suspension that takes a 20 m/s landing,
// knobbly tyres that grip on dirt and tarmac, less on grass and next to nothing on snow. Pinned from low down it lifts
// its front wheel (a wheelie). Its long suspension keeps it planted over rough ground; off a jump the turning is yours
// (air.js: A/D spin, W back and S forward flips, Z/X rolls, C grabs: slower than a mountain bike's, it's a big machine);
// the gas or the brake still held on from the ground only eases the nose. Nitro (W W, ⚡) lights the rocket on its
// tail: a push of its own on the ground and in the air (past the redline too, up to vMax), the landings as ever.

import { BIKE } from "../bike/physics.js";
import { FREE } from "../air.js";

export const MOTO = {
  ...BIKE,
  mass: 190, // kg: a 450 motocrosser (~110 kg fuelled) and its rider
  power: [24000, 38000], // W at the back wheel: the throttle open, and pinned (Shift)
  spinOut: 36, // m/s: top gear's redline (~130 km/h)
  push: 1650, // N the rear tyre puts down at most (~0.9 g: past it, it spins up or loops out)
  crr: { trail: 0.02, road: 0.015, grass: 0.04, rough: 0.06, snow: 0.09 }, // rolling: dirt, tarmac, grass, rock, snow
  aero: 0.42, // N per (m/s)²: a rider sat up in the wind
  engineBrake: 160, // N: the engine, shut, holding it back
  brake: 0.95, // × its weight at most, both discs
  back: [140, 1], // N and m/s: paddling it backwards (S at a standstill)
  wheelbase: 1.48,
  bars: 0.55,
  barsFade: 7,
  lean: [1.0, 4], // rad at most into a turn (~57°), and how fast you lean in and out
  grip: [1.15, 0.8], // dirt, grass (gripOn has the rest)
  gripOn: { road: 1.2, trail: 1.1, grass: 0.8, rough: 0.9, snow: 0.35 },
  latK: 2200,
  hop: 2.4, // m/s: a preload pop off the suspension
  vMax: 38, // m/s across at most, the rocket and all (the server allows 40)
  rocket: 1900, // N from the rocket on its tail while nitro burns (~1 g more)
  airDrag: 0.42,
  free: { ...FREE, spin: 4.4, flip: 4.2, roll: 4.6 }, // how fast it turns in the air (air.js): slower than a mountain bike, it's 190 kg
  stick: 1.7, // × g: its long suspension draws it back onto ground that falls away (bike/physics.js)
  pitchK: [9, 0.8],
  lift: 0.35,
  front: 0.74,
  rear: -0.74,
  half: 0.34,
  land: { hard: 22 },
  wheelie: [0.42, 15], // rad the front comes up pinned from low down, and the speed (m/s) by which it's back down
  curbs: true, // (the islands' ground has steps: a curb, a deck's edge)
};
