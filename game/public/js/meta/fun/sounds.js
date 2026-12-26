// The fun on the way's chiptune sounds, added to the world's own (../sounds.js):
// square and triangle voices with pitch sweeps, the 8-bit way. Every melody here
// is our own: a bling for a Send Block, a twinkle for a shard, a fanfare for a
// star, a bell for a save crystal, the rustle sting of an encounter, the hits,
// the Capture Cube's throw, wobble and click, and the retro switch. They share
// sfx.js's mixer, so the sound switch, the volume sliders and the motion pause
// all apply (Chip.play checks them).
import { Chip } from "../sounds.js";
import { hzOf as N } from "../../helpers.js";

const { voice, noise } = Chip;
const run = (c, o, notes, { type = "square", step = 0.07, d = 0.1, g = 0.04, at = 0 } = {}) =>
  notes.forEach((n, i) => n && voice(c, o, { type: i % 2 && type === "mix" ? "triangle" : type === "mix" ? "square" : type, f0: N(n), at: at + i * step, d, g }));

const FUN = {
  // a Send Block bopped from below: the bling, two notes up a fourth, then a sparkle
  bling: (c, o) => {
    voice(c, o, { f0: N(83), d: 0.07, g: 0.045 });
    voice(c, o, { f0: N(88), at: 0.07, d: 0.32, g: 0.05 });
    voice(c, o, { type: "triangle", f0: N(100), at: 0.1, d: 0.18, g: 0.03 });
  },
  // an item out of a Send Block: a cork, a slide whistle up, its feet hitting the ground
  popOut: (c, o) => {
    noise(c, o, { d: 0.05, g: 0.05, hp: 700 });
    voice(c, o, { type: "triangle", f0: 260, f1: 900, d: 0.3, g: 0.055 });
    run(c, o, [88, 84, 88, 84], { type: "square", step: 0.05, d: 0.04, g: 0.022, at: 0.5 });
  },
  // it slips past you
  juke: (c, o) => voice(c, o, { type: "triangle", f0: 520, f1: 1500, d: 0.2, g: 0.05 }),
  // out of breath
  puffed: (c, o) => {
    for (let i = 0; i < 3; i++) noise(c, o, { at: i * 0.17, d: 0.1, g: 0.02, hp: 1800 });
    voice(c, o, { type: "triangle", f0: N(79), f1: N(72), d: 0.35, g: 0.035 });
  },
  // caught: up the chord and a shine on top
  caught: (c, o) => {
    run(c, o, [72, 76, 79, 84, 88], { type: "mix", step: 0.06, d: 0.13, g: 0.042 });
    for (const n of [84, 91, 96]) voice(c, o, { type: "triangle", f0: N(n), at: 0.32, d: 0.55, g: 0.026 });
  },
  // a power running out, or an item going home
  powerDown: (c, o) => run(c, o, [84, 79, 76, 72], { type: "triangle", step: 0.09, d: 0.14, g: 0.035 }),
  // the powers' own: a heavy step, a flower, a spring, a hiccup, a drum
  stomp: (c, o) => (voice(c, o, { type: "triangle", f0: 95, f1: 42, d: 0.2, g: 0.09 }), noise(c, o, { d: 0.07, g: 0.012, hp: 300 })),
  bloom: (c, o, { n = 0 } = {}) => voice(c, o, { type: "triangle", f0: N(84 + [0, 2, 4, 7, 9][n % 5]), d: 0.09, g: 0.016 }),
  boing: (c, o, { v = 8 } = {}) => (voice(c, o, { type: "triangle", f0: 150, f1: 300 + v * 34, d: 0.24, g: 0.06 }), voice(c, o, { type: "square", f0: 300, f1: 600 + v * 40, at: 0.02, d: 0.14, g: 0.014 })),
  hic: (c, o) => (voice(c, o, { type: "square", f0: 420, f1: 980, d: 0.08, g: 0.035 }), voice(c, o, { type: "triangle", f0: 980, f1: 620, at: 0.08, d: 0.07, g: 0.03 })),
  march: (c, o) => [0, 0.125, 0.25, 0.3125, 0.375].forEach((at) => noise(c, o, { at, d: 0.035, g: 0.011, hp: 1500 })),
  // a block that's resting: a hollow bonk
  bonk: (c, o) => {
    voice(c, o, { type: "triangle", f0: 180, f1: 90, d: 0.14, g: 0.08 });
    noise(c, o, { d: 0.05, g: 0.02, hp: 900 });
  },
  // shards spilling out of a block, one plink each
  spill: (c, o, { n = 3 } = {}) => {
    for (let i = 0; i < Math.min(6, n); i++) voice(c, o, { type: "triangle", f0: N(84 + ((i * 5) % 12)), at: 0.05 + i * 0.06, d: 0.09, g: 0.03 });
  },
  // a shard picked up: a quick twinkle up the arpeggio
  shard: (c, o) => run(c, o, [88, 91, 95, 100], { type: "mix", step: 0.045, d: 0.12, g: 0.035 }),
  // a hidden shard: the twinkle, then a little secret motif
  secret: (c, o) => {
    run(c, o, [88, 91, 95, 100], { type: "mix", step: 0.045, d: 0.12, g: 0.035 });
    run(c, o, [86, 90, 93, 98, 102], { type: "triangle", step: 0.09, d: 0.16, g: 0.035, at: 0.25 });
  },
  // a star: a rising fanfare and a held chord
  star: (c, o) => {
    run(c, o, [72, 76, 79, 84, 79, 84], { step: 0.09, d: 0.11, g: 0.04 });
    for (const n of [84, 88, 91]) voice(c, o, { type: n === 84 ? "square" : "triangle", f0: N(n), at: 0.56, d: 0.75, g: 0.032 });
    voice(c, o, { type: "triangle", f0: N(60), at: 0.56, d: 0.7, g: 0.06 });
  },
  // a save crystal: a slow bell, then a shimmer
  save: (c, o) => {
    run(c, o, [79, 84, 88, 91], { type: "triangle", step: 0.12, d: 0.5, g: 0.04 });
    for (let i = 0; i < 6; i++) voice(c, o, { type: "triangle", f0: N(96 + (i % 3) * 3), at: 0.5 + i * 0.04, d: 0.08, g: 0.015 });
  },
  // the "!" over your head when the grass stirs
  alert: (c, o) => {
    noise(c, o, { d: 0.16, g: 0.03, hp: 3200 });
    voice(c, o, { f0: N(88), at: 0.02, d: 0.05, g: 0.045 });
    voice(c, o, { f0: N(93), at: 0.08, d: 0.12, g: 0.045 });
  },
  // something stirs in the grass: a rustle, then the sting that starts a battle
  encounter: (c, o) => {
    noise(c, o, { d: 0.25, g: 0.035, hp: 2600 });
    for (let i = 0; i < 6; i++) voice(c, o, { f0: N(i % 2 ? 76 : 81), at: 0.1 + i * 0.05, d: 0.05, g: 0.035 });
    voice(c, o, { type: "triangle", f0: N(57), f1: N(81), at: 0.42, d: 0.35, g: 0.06 });
    voice(c, o, { f0: N(69), at: 0.42, d: 0.35, g: 0.025 });
  },
  // your move lands: neutral, a big send (it beats their type), or a shrug (it doesn't)
  hit: (c, o) => {
    noise(c, o, { d: 0.08, g: 0.05, hp: 800 });
    voice(c, o, { f0: 520, f1: 160, d: 0.12, g: 0.045 });
  },
  hitBig: (c, o) => {
    noise(c, o, { d: 0.12, g: 0.07, hp: 500 });
    voice(c, o, { f0: 880, f1: 120, d: 0.18, g: 0.05 });
    voice(c, o, { type: "triangle", f0: N(84), at: 0.12, d: 0.12, g: 0.04 });
    voice(c, o, { type: "triangle", f0: N(91), at: 0.18, d: 0.16, g: 0.04 });
  },
  hitWeak: (c, o) => {
    noise(c, o, { d: 0.05, g: 0.025, hp: 1600 });
    voice(c, o, { type: "triangle", f0: 300, f1: 240, d: 0.1, g: 0.035 });
  },
  // the Glitchling hits back (lower, buzzier)
  ouch: (c, o) => {
    noise(c, o, { d: 0.1, g: 0.05, hp: 300 });
    voice(c, o, { f0: 260, f1: 70, d: 0.2, g: 0.05 });
  },
  // a move winding up, in its type's colour
  pump: (c, o) => voice(c, o, { f0: 220, f1: 1320, d: 0.22, g: 0.04 }),
  dump: (c, o) => voice(c, o, { f0: 1320, f1: 180, d: 0.22, g: 0.04 }),
  hodl: (c, o) => {
    voice(c, o, { type: "triangle", f0: N(64), d: 0.12, g: 0.06 });
    voice(c, o, { type: "triangle", f0: N(64), at: 0.14, d: 0.18, g: 0.06 });
  },
  // the Capture Cube: thrown, wobbling, locked, or burst open
  toss: (c, o) => {
    voice(c, o, { type: "triangle", f0: 300, f1: 1200, d: 0.3, g: 0.05 });
    noise(c, o, { d: 0.2, g: 0.015, hp: 3000 });
  },
  zap: (c, o) => {
    for (let i = 0; i < 8; i++) voice(c, o, { f0: N(96 - i * 3), at: i * 0.03, d: 0.05, g: 0.03 });
  },
  wobble: (c, o) => {
    voice(c, o, { f0: 190, d: 0.04, g: 0.05 });
    voice(c, o, { type: "triangle", f0: 140, at: 0.05, d: 0.06, g: 0.05 });
  },
  lock: (c, o) => {
    noise(c, o, { d: 0.03, g: 0.06, hp: 1800 });
    voice(c, o, { f0: N(96), at: 0.04, d: 0.06, g: 0.04 });
  },
  caught: (c, o) => {
    run(c, o, [72, 79, 84, 88, 91, 96], { type: "mix", step: 0.08, d: 0.12, g: 0.04 });
    for (const n of [84, 88, 91, 96]) voice(c, o, { type: "triangle", f0: N(n), at: 0.5, d: 0.9, g: 0.028 });
  },
  breakout: (c, o) => {
    noise(c, o, { d: 0.14, g: 0.07, hp: 400 });
    run(c, o, [84, 80, 77, 72], { step: 0.06, d: 0.08, g: 0.035, at: 0.08 });
  },
  // fainting (you or it): a slow slide down
  faint: (c, o) => {
    voice(c, o, { f0: N(76), f1: N(52), d: 0.7, g: 0.045 });
    voice(c, o, { type: "triangle", f0: N(64), f1: N(40), at: 0.1, d: 0.8, g: 0.05 });
  },
  // running back to the path: quick steps down
  flee: (c, o) => run(c, o, [84, 81, 79, 76, 72], { type: "triangle", step: 0.045, d: 0.06, g: 0.04 }),
  // the typewriter's blip in the battle box
  type: (c, o) => voice(c, o, { f0: N(91), d: 0.025, g: 0.018 }),
  // the Konami code: retro mode powering up (and back down)
  retroOn: (c, o) => {
    run(c, o, [60, 64, 67, 72, 76, 79, 84, 88], { step: 0.05, d: 0.07, g: 0.04 });
    voice(c, o, { type: "triangle", f0: N(96), at: 0.42, d: 0.4, g: 0.05 });
  },
  retroOff: (c, o) => run(c, o, [88, 84, 79, 76, 72, 67, 64, 60], { step: 0.045, d: 0.06, g: 0.035 }),
};

for (const [name, make] of Object.entries(FUN)) Chip.define(name, make);

/** Plays one of the fun sounds (or any of the world's). */
export const play = (name, opts) => Chip.play(name, opts);
