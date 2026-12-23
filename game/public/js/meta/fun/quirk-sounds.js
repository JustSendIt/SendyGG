// The quirks' chiptune sounds, added to the world's (../sounds.js Chip.define):
// the same two voices and a breath of noise, every melody our own. A sound may
// take { v } (0..1, how loud: the quirk's distance from you) and its own options.
// They share sfx.js's mixer, so the sound switch, the sliders and the motion
// pause all apply.
import { Chip } from "../sounds.js";
import { hzOf as N } from "../../helpers.js";

const { voice, noise } = Chip;
const V = (o) => Math.max(0.05, Math.min(1, o?.v ?? 1));

const SOUNDS = {
  // the Boing Shroom: a wobbly spring up; the super one climbs higher with a sparkle on top
  boing: (c, o, opt) => {
    const v = V(opt);
    voice(c, o, { type: "triangle", f0: 130, f1: 620, d: 0.32, g: 0.09 * v });
    voice(c, o, { f0: 260, f1: 1040, at: 0.02, d: 0.26, g: 0.03 * v });
    for (let i = 0; i < 4; i++) voice(c, o, { type: "triangle", f0: 520 + i * 60, f1: 560 + i * 60, at: 0.3 + i * 0.05, d: 0.05, g: 0.02 * v });
  },
  superBoing: (c, o, opt) => {
    const v = V(opt);
    voice(c, o, { type: "triangle", f0: 110, f1: 990, d: 0.5, g: 0.1 * v });
    voice(c, o, { f0: 220, f1: 1760, at: 0.04, d: 0.45, g: 0.035 * v });
    [84, 88, 91, 96, 100].forEach((n, i) => voice(c, o, { type: "triangle", f0: N(n), at: 0.42 + i * 0.05, d: 0.12, g: 0.03 * v }));
  },
  // the HODL Button: a press, then a big brassy chord that rises
  hodlPress: (c, o, opt) => {
    const v = V(opt);
    noise(c, o, { d: 0.06, g: 0.04 * v, hp: 700 });
    voice(c, o, { type: "triangle", f0: 220, f1: 110, d: 0.1, g: 0.08 * v });
    for (const [n, at] of [[60, 0.12], [64, 0.12], [67, 0.12], [72, 0.36], [76, 0.36], [79, 0.36], [84, 0.6]]) voice(c, o, { f0: N(n), at, d: at > 0.5 ? 0.6 : 0.24, g: 0.028 * v });
    voice(c, o, { type: "triangle", f0: N(48), at: 0.12, d: 0.9, g: 0.07 * v });
  },
  // the Hat-o-Matic: whirr, clunk, and a little "ta-da"
  vend: (c, o, opt) => {
    const v = V(opt);
    for (let i = 0; i < 10; i++) voice(c, o, { f0: 180 + (i % 2) * 40, at: i * 0.05, d: 0.04, g: 0.03 * v });
    noise(c, o, { at: 0.55, d: 0.1, g: 0.07 * v, hp: 300 });
    voice(c, o, { type: "triangle", f0: 140, f1: 70, at: 0.55, d: 0.16, g: 0.09 * v });
    [79, 84, 88].forEach((n, i) => voice(c, o, { type: "triangle", f0: N(n), at: 0.78 + i * 0.08, d: 0.18, g: 0.04 * v }));
  },
  // Pebble talking: a gravelly blip, pitched per syllable
  rockTalk: (c, o, opt) => {
    const v = V(opt), n = opt?.n ?? 0;
    voice(c, o, { type: "triangle", f0: 150 + (n % 5) * 22, f1: 120 + (n % 3) * 15, d: 0.07, g: 0.07 * v });
    noise(c, o, { d: 0.04, g: 0.01 * v, hp: 1800 });
  },
  // a disco tile: one note of a bright pentatonic scale
  tile: (c, o, opt) => {
    const v = V(opt), n = [72, 74, 76, 79, 81, 84, 86, 88][(opt?.n ?? 0) % 8];
    voice(c, o, { f0: N(n), d: 0.16, g: 0.03 * v });
    voice(c, o, { type: "triangle", f0: N(n + 12), at: 0.01, d: 0.12, g: 0.02 * v });
  },
  // one bar of the Disco Floor's beat (four of these are "dropping the beat"): kick, hat, bass and a stab
  beat: (c, o, opt) => {
    const v = V(opt), bar = opt?.bar ?? 0;
    const bass = [[45, 45, 52, 45], [41, 41, 48, 41], [43, 43, 50, 43], [40, 40, 47, 52]][bar % 4];
    for (let i = 0; i < 4; i++) {
      const at = i * 0.25;
      voice(c, o, { type: "triangle", f0: 150, f1: 45, at, d: 0.12, g: 0.11 * v });
      noise(c, o, { at: at + 0.125, d: 0.03, g: 0.025 * v, hp: 6000 });
      voice(c, o, { f0: N(bass[i]), at: at + 0.125, d: 0.1, g: 0.03 * v });
    }
    for (const n of [[69, 72, 76], [65, 69, 72], [67, 71, 74], [64, 67, 71]][bar % 4]) voice(c, o, { f0: N(n), at: 0.5, d: 0.08, g: 0.018 * v });
  },
  // Glitch-a-Mole: a head pops up; a bonk; a golden bonk; the round's end
  moleUp: (c, o, opt) => voice(c, o, { type: "triangle", f0: 400, f1: 900, d: 0.07, g: 0.035 * V(opt) }),
  bonk2: (c, o, opt) => {
    const v = V(opt);
    noise(c, o, { d: 0.05, g: 0.06 * v, hp: 900 });
    voice(c, o, { f0: 700, f1: 220, d: 0.1, g: 0.05 * v });
  },
  goldBonk: (c, o, opt) => {
    const v = V(opt);
    noise(c, o, { d: 0.05, g: 0.06 * v, hp: 900 });
    [88, 93, 96, 100].forEach((n, i) => voice(c, o, { type: "triangle", f0: N(n), at: 0.04 + i * 0.05, d: 0.1, g: 0.04 * v }));
  },
  moleEnd: (c, o, opt) => {
    const v = V(opt);
    [72, 76, 79, 84].forEach((n, i) => voice(c, o, { f0: N(n), at: i * 0.1, d: 0.14, g: 0.035 * v }));
    voice(c, o, { type: "triangle", f0: N(60), at: 0.4, d: 0.5, g: 0.06 * v });
  },
  // the Confetti Cannon: a deep boom and a fizz of paper
  boom: (c, o, opt) => {
    const v = V(opt);
    voice(c, o, { type: "triangle", f0: 120, f1: 38, d: 0.4, g: 0.14 * v });
    noise(c, o, { d: 0.35, g: 0.08 * v, hp: 200 });
    noise(c, o, { at: 0.12, d: 0.6, g: 0.02 * v, hp: 4200 });
  },
  // a rubber duck: a squeak (the cannon's, the button's) and Quackers' honk
  squeak: (c, o, opt) => {
    const v = V(opt);
    voice(c, o, { f0: 1100, f1: 1500, d: 0.06, g: 0.03 * v });
    voice(c, o, { f0: 1500, f1: 1000, at: 0.06, d: 0.08, g: 0.03 * v });
  },
  quack: (c, o, opt) => {
    const v = V(opt);
    for (let i = 0; i < 2; i++) {
      voice(c, o, { f0: 520, f1: 330, at: i * 0.17, d: 0.12, g: 0.05 * v });
      voice(c, o, { type: "triangle", f0: 1040, f1: 700, at: i * 0.17, d: 0.1, g: 0.03 * v });
      noise(c, o, { at: i * 0.17, d: 0.08, g: 0.02 * v, hp: 1500 });
    }
  },
  // the Wishing Well: a coin's flip, its plink and a shimmer
  coin: (c, o, opt) => {
    const v = V(opt);
    voice(c, o, { f0: N(93), d: 0.05, g: 0.03 * v });
    voice(c, o, { f0: N(98), at: 0.05, d: 0.2, g: 0.03 * v });
    voice(c, o, { type: "triangle", f0: N(91), at: 0.55, d: 0.1, g: 0.04 * v });
    noise(c, o, { at: 0.55, d: 0.16, g: 0.02 * v, hp: 2500 });
    [96, 100, 103, 108].forEach((n, i) => voice(c, o, { type: "triangle", f0: N(n), at: 0.75 + i * 0.07, d: 0.18, g: 0.018 * v }));
  },
  // the Neon Zipline: the clip-on, the whine of the wheel, the drop-off
  zipOn: (c, o, opt) => {
    const v = V(opt);
    noise(c, o, { d: 0.05, g: 0.05 * v, hp: 2500 });
    voice(c, o, { f0: 600, f1: 1200, at: 0.04, d: 0.12, g: 0.03 * v });
  },
  zipWhir: (c, o, opt) => {
    const v = V(opt), k = opt?.k ?? 0.5;
    voice(c, o, { type: "triangle", f0: 300 + k * 500, f1: 320 + k * 520, d: 0.22, g: 0.025 * v });
    noise(c, o, { d: 0.2, g: 0.012 * v, hp: 3000 });
  },
  zipOff: (c, o, opt) => {
    const v = V(opt);
    voice(c, o, { f0: 1000, f1: 400, d: 0.18, g: 0.03 * v });
    noise(c, o, { at: 0.1, d: 0.1, g: 0.03 * v, hp: 900 });
  },
  // the Mega Beach Ball: a soft thwump
  kick: (c, o, opt) => {
    const v = V(opt);
    voice(c, o, { type: "triangle", f0: 200, f1: 90, d: 0.12, g: 0.09 * v });
    noise(c, o, { d: 0.05, g: 0.03 * v, hp: 500 });
  },
  // the Big Gong: a long shimmering bwong (and, out of tune, a quack instead)
  gong: (c, o, opt) => {
    const v = V(opt);
    noise(c, o, { d: 0.12, g: 0.06 * v, hp: 300 });
    for (const [f, g, d] of [[98, 0.11, 2.2], [147, 0.05, 1.8], [196, 0.04, 1.5], [262, 0.025, 1.2], [370, 0.015, 0.9]]) voice(c, o, { type: "triangle", f0: f * 1.02, f1: f, d, g: g * v });
    voice(c, o, { f0: 523, f1: 494, d: 1.1, g: 0.008 * v });
    noise(c, o, { at: 0.05, d: 1.0, g: 0.008 * v, hp: 5000 });
  },
  // the Selfie Spot: the countdown's beeps and the shutter
  tick3: (c, o, opt) => voice(c, o, { f0: N(opt?.last ? 96 : 84), d: opt?.last ? 0.2 : 0.08, g: 0.03 * V(opt) }),
  shutter: (c, o, opt) => {
    const v = V(opt);
    noise(c, o, { d: 0.03, g: 0.08 * v, hp: 2000 });
    noise(c, o, { at: 0.06, d: 0.04, g: 0.06 * v, hp: 1200 });
  },
  // Biscuit: a startled mrrow, and a purr
  meow: (c, o, opt) => {
    const v = V(opt);
    voice(c, o, { f0: 600, f1: 950, d: 0.12, g: 0.04 * v });
    voice(c, o, { f0: 950, f1: 420, at: 0.12, d: 0.24, g: 0.04 * v });
    voice(c, o, { type: "triangle", f0: 1200, f1: 840, at: 0.12, d: 0.2, g: 0.02 * v });
  },
  purr: (c, o, opt) => {
    const v = V(opt);
    for (let i = 0; i < 14; i++) voice(c, o, { type: "triangle", f0: 70, f1: 62, at: i * 0.07, d: 0.06, g: 0.06 * v });
  },
  // DO NOT PRESS: a buzzer, an alarm, a tiny pop, and the sad trombone (our own four notes)
  buzz: (c, o, opt) => {
    const v = V(opt);
    voice(c, o, { f0: 110, d: 0.3, g: 0.05 * v });
    voice(c, o, { f0: 116, d: 0.3, g: 0.04 * v });
  },
  alarm: (c, o, opt) => {
    const v = V(opt);
    for (let i = 0; i < 3; i++) voice(c, o, { f0: 660, f1: 990, at: i * 0.3, d: 0.25, g: 0.035 * v });
  },
  pop: (c, o, opt) => {
    const v = V(opt);
    voice(c, o, { f0: 900, f1: 1800, d: 0.04, g: 0.04 * v });
    noise(c, o, { at: 0.02, d: 0.05, g: 0.03 * v, hp: 2000 });
  },
  sad: (c, o, opt) => {
    const v = V(opt);
    [[62, 0], [61, 0.32], [60, 0.64], [59, 0.96]].forEach(([n, at], i) => voice(c, o, { type: "triangle", f0: N(n), f1: i === 3 ? N(n - 2) : N(n), at, d: i === 3 ? 0.9 : 0.3, g: 0.07 * v }));
  },
  // the Wobble Portal: a warbling slide
  portal: (c, o, opt) => {
    const v = V(opt);
    for (let i = 0; i < 6; i++) voice(c, o, { type: "triangle", f0: 300 + i * 120, f1: 500 + i * 160, at: i * 0.06, d: 0.12, g: 0.035 * v });
    voice(c, o, { f0: 1600, f1: 200, at: 0.36, d: 0.3, g: 0.025 * v });
  },
  // the Grumpy Cloud: a rumble, and the drizzle's ticks; the happy one sings
  thunder: (c, o, opt) => {
    const v = V(opt);
    noise(c, o, { d: 0.9, g: 0.07 * v, hp: 60 });
    voice(c, o, { type: "triangle", f0: 70, f1: 40, d: 0.8, g: 0.08 * v });
  },
  drip: (c, o, opt) => voice(c, o, { type: "triangle", f0: 1400 + Math.random() * 600, f1: 600, d: 0.04, g: 0.012 * V(opt) }),
  sunny: (c, o, opt) => {
    const v = V(opt);
    [76, 79, 84, 88, 91].forEach((n, i) => voice(c, o, { type: "triangle", f0: N(n), at: i * 0.08, d: 0.2, g: 0.035 * v }));
  },
  // the door-side toys (front-kinds.js): a bell's ding-ding (its `rate` its pitch), a pup's yip
  ding: (c, o, opt) => {
    const v = V(opt), r = opt?.rate ?? 1;
    for (const at of [0, 0.32]) {
      voice(c, o, { type: "triangle", f0: 1320 * r, f1: 1310 * r, at, d: 0.55, g: 0.05 * v });
      voice(c, o, { f0: 2640 * r, at, d: 0.25, g: 0.01 * v });
    }
  },
  woof: (c, o, opt) => {
    const v = V(opt);
    voice(c, o, { f0: 520, f1: 300, d: 0.09, g: 0.05 * v });
    voice(c, o, { f0: 560, f1: 320, at: 0.16, d: 0.08, g: 0.04 * v });
    noise(c, o, { d: 0.05, g: 0.015 * v, hp: 1200 });
  },
  // --- the door-side toys (front-kinds.js) ---
  // one note of a door chime (opt.note: MIDI), a struck bell: the note and a quiet partial an octave and a fifth up
  chime: (c, o, opt) => {
    const v = V(opt), f = N(opt?.note ?? 76);
    voice(c, o, { type: "triangle", f0: f, f1: f * 0.997, d: 1.1, g: 0.055 * v });
    voice(c, o, { f0: f * 3, d: 0.3, g: 0.008 * v });
  },
  // a sparrow: two quick chirps
  tweet: (c, o, opt) => {
    const v = V(opt), f = 3200 + Math.random() * 900;
    voice(c, o, { f0: f, f1: f * 1.35, d: 0.05, g: 0.016 * v });
    voice(c, o, { f0: f * 1.1, f1: f * 0.8, at: 0.09, d: 0.06, g: 0.014 * v });
  },
  // something heavy knocked (a stuck kiosk, a pup's ball landing)
  clunk: (c, o, opt) => {
    const v = V(opt);
    voice(c, o, { type: "triangle", f0: 140, f1: 70, d: 0.14, g: 0.07 * v });
    noise(c, o, { d: 0.06, g: 0.03 * v, hp: 300 });
  },
  // a throw
  whoosh: (c, o, opt) => noise(c, o, { d: 0.22, g: 0.02 * V(opt), hp: 900 }),
  // a busker's finale: up the scale and a held top
  fanfare: (c, o, opt) => {
    const v = V(opt);
    [67, 71, 74, 79, 83].forEach((n, i) => voice(c, o, { type: "square", f0: N(n), at: i * 0.09, d: i === 4 ? 0.5 : 0.12, g: 0.03 * v }));
    voice(c, o, { type: "triangle", f0: N(55), at: 0.36, d: 0.5, g: 0.04 * v });
  },
  // a gauge's step
  tick: (c, o, opt) => voice(c, o, { type: "square", f0: 900 + (opt?.step ?? 0) * 140, d: 0.025, g: 0.012 * V(opt) }),
  // a plucked string (opt.note: MIDI)
  pluck: (c, o, opt) => {
    const v = V(opt), f = N(opt?.note ?? 69);
    voice(c, o, { type: "triangle", f0: f * 1.004, f1: f, d: 0.32, g: 0.045 * v });
    voice(c, o, { type: "square", f0: f * 2, d: 0.05, g: 0.006 * v });
  },
  // a quirk found for the first time
  found: (c, o, opt) => {
    const v = V(opt);
    [79, 83, 86, 91].forEach((n, i) => voice(c, o, { type: i % 2 ? "triangle" : "square", f0: N(n), at: i * 0.07, d: 0.16, g: 0.035 * v }));
  },
};

for (const [name, make] of Object.entries(SOUNDS)) Chip.define(`q_${name}`, make);

/** Plays one of the quirks' sounds at volume v (0..1). */
export const qplay = (name, opts) => Chip.play(`q_${name}`, opts);
