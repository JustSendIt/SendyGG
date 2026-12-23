// One-shot musical cues. Each is written in scale degrees (0 = do of the
// major scale, or la of the minor one for the dark cues) and rendered in the
// key of whatever theme is playing: bright cues on its parent major, dark cues
// on its relative minor, so a sting never clashes with the music under it.
// Beats follow the theme's tempo; the engine starts them on its next beat.
import { SCALES, PARENT, pcOf } from "./theory.js";

const N = (beat, deg, len, o = {}) => ({ beat, deg, len, inst: "lead", vel: 1, ...o });
const CH = (beat, degs, len, o = {}) => ({ beat, degs, len, inst: "brass", vel: 1, ...o });
const DR = (beat, name, vel = 1) => ({ beat, inst: "drum", name, vel });
const SPARK = (beat, degs, o = {}) => degs.map((d, i) => ({ beat: beat + i * 0.09, deg: d, len: 1.2, inst: "bell", vel: 0.8 - i * 0.1, ratio: 2, pan: i % 2 ? 0.5 : -0.5, ...o }));

export const STINGS = {
  levelup: {
    beats: 4.5,
    duck: 0.45,
    ev: () => [
      ...[0, 2, 4, 7, 9, 11, 14].map((d, i) => N(i * 0.25, d, 0.3, { vel: 0.75 + i * 0.04 })),
      ...[0, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75].map((b, i) => DR(b, "snare", 0.2 + i * 0.08)),
      CH(2, [0, 2, 4, 7], 2),
      N(2, 14, 1.8, { vib: 12 }),
      ...SPARK(2.05, [14, 16, 18, 21]),
      DR(2, "kick", 1),
      DR(2, "crash", 0.9),
    ],
  },
  achievement: {
    beats: 3.5,
    duck: 0.55,
    ev: () => [
      N(0, 9, 0.25),
      N(0.25, 11, 0.25),
      N(0.5, 14, 1.6, { vib: 10 }),
      CH(0, [3, 5, 7], 0.45),
      CH(0.5, [0, 2, 4, 7], 2),
      DR(0, "snare", 0.5),
      DR(0.5, "kick", 0.9),
      DR(0.5, "crash", 0.7),
      ...SPARK(0.55, [14, 16, 18]),
    ],
  },
  chapter: {
    beats: 7.5,
    duck: 0.35,
    ev: () => [
      DR(0, "tomL", 0.5), DR(0.25, "tomL", 0.6), DR(0.5, "tomM", 0.7), DR(0.75, "tomH", 0.8),
      DR(1, "kick", 1), DR(1, "crash", 0.9), DR(2, "kick", 0.8), DR(2, "tomL", 0.7), DR(3, "kick", 0.8), DR(3, "tomL", 0.8),
      ...[3, 3.25, 3.5, 3.75].map((b, i) => DR(b, "snare", 0.35 + i * 0.15)),
      DR(4, "kick", 1), DR(4, "crash", 1),
      CH(1, [5, 7, 9], 0.95), CH(2, [3, 5, 7], 0.95), CH(3, [4, 6, 8], 0.95), CH(4, [0, 2, 4, 7], 3),
      { beat: 1, degs: [5, 7, 9], len: 3, inst: "pad", vel: 0.8, oct: -1 },
      { beat: 4, degs: [0, 4, 7], len: 3, inst: "pad", vel: 0.9, oct: -1 },
      N(1, 9, 0.95, { double: true }), N(2, 10, 0.45, { double: true }), N(2.5, 9, 0.45, { double: true }), N(3, 8, 0.95, { double: true }), N(4, 7, 3, { double: true, vib: 12 }),
      { beat: 1, deg: -2, len: 0.9, inst: "tri", vel: 1, oct: -1 }, { beat: 2, deg: -4, len: 0.9, inst: "tri", vel: 1, oct: -1 },
      { beat: 3, deg: -3, len: 0.9, inst: "tri", vel: 1, oct: -1 }, { beat: 4, deg: 0, len: 3, inst: "tri", vel: 1, oct: -1 },
      ...SPARK(4.1, [14, 16, 18, 21]),
    ],
  },
  build: {
    beats: 4,
    duck: 0.55,
    ev: () => [
      ...[0, 0.5, 1].map((b) => ({ beat: b, deg: 4, len: 0.4, inst: "bell", ratio: 3.7, vel: 0.9 })),
      ...[0, 0.5, 1].map((b) => DR(b, "block", 0.8)),
      ...[0, 2, 4, 7].map((d, i) => N(1.5 + i * 0.25, d, 0.3, { vel: 0.8 + i * 0.05 })),
      CH(2.5, [0, 2, 4, 7], 1.4),
      N(2.5, 7, 1.3, { vib: 10 }),
      DR(2.5, "kick", 0.9),
      DR(2.5, "ohat", 0.7),
      ...SPARK(2.6, [14, 16, 18]),
    ],
  },
  victory: {
    beats: 6,
    duck: 0.3,
    ev: () => [
      N(0, 4, 0.3, { oct: 1 }), N(1 / 3, 4, 0.3, { oct: 1 }), N(2 / 3, 4, 0.3, { oct: 1 }),
      N(1, 7, 0.95, { oct: 1, vib: 10, double: true }), N(2, 5, 0.45, { oct: 1, double: true }), N(2.5, 6, 0.45, { oct: 1, double: true }), N(3, 7, 2.6, { oct: 1, vib: 12, double: true }),
      CH(0, [0, 2, 4, 7], 1.9), CH(2, [3, 5, 7], 0.45), CH(2.5, [4, 6, 8], 0.45), CH(3, [0, 2, 4, 7], 2.6),
      DR(0, "snare", 0.6), DR(1 / 3, "snare", 0.7), DR(2 / 3, "snare", 0.8),
      DR(1, "kick", 1), DR(1, "crash", 0.9), DR(2, "snare", 0.7), DR(2.5, "snare", 0.8), DR(3, "kick", 1), DR(3, "crash", 1), DR(3, "tomL", 0.8),
      { beat: 0, deg: 0, len: 0.9, inst: "tri", vel: 1, oct: -1 }, { beat: 1, deg: 0, len: 0.9, inst: "tri", vel: 1, oct: -1 },
      { beat: 2, deg: 3, len: 0.45, inst: "tri", vel: 1, oct: -1 }, { beat: 2.5, deg: 4, len: 0.45, inst: "tri", vel: 1, oct: -1 }, { beat: 3, deg: 0, len: 2.6, inst: "tri", vel: 1, oct: -1 },
      ...SPARK(3.1, [14, 16, 18, 21]),
    ],
  },
  defeat: {
    minor: true,
    tempo: 0.72,
    beats: 6.5,
    duck: 0.25,
    ev: () => [
      N(0, 4, 0.95, { oct: 1, width: 0.5, vel: 0.85 }), N(1, 3, 0.95, { oct: 1, width: 0.5, vel: 0.8 }), N(2, 2, 0.95, { oct: 1, width: 0.5, vel: 0.78 }), N(3, 1, 0.95, { oct: 1, width: 0.5, vel: 0.76 }), N(4, 0, 2.4, { oct: 1, width: 0.5, vel: 0.8, vib: 18 }),
      { beat: 0, degs: [0, 2, 4], len: 1.9, inst: "pad", vel: 0.9, oct: 0 },
      { beat: 2, degs: [3, 5, 7], len: 0.95, inst: "pad", vel: 0.9, oct: 0 },
      { beat: 3, degs: [4, 6, 8], len: 0.95, inst: "pad", vel: 0.9, oct: 0 },
      { beat: 4, degs: [0, 2, 4], len: 2.4, inst: "pad", vel: 0.9, oct: 0 },
      { beat: 0, deg: 0, len: 1.9, inst: "tri", vel: 1, oct: -1 }, { beat: 2, deg: 3, len: 0.95, inst: "tri", vel: 1, oct: -1 },
      { beat: 3, deg: 4, len: 0.95, inst: "tri", vel: 1, oct: -1 }, { beat: 4, deg: 0, len: 2.4, inst: "tri", vel: 1, oct: -1 },
      DR(0, "tomL", 0.6), DR(4, "tomL", 0.7),
    ],
  },
  chest: {
    beats: 4,
    duck: 0.5,
    ev: () => [
      ...[0, 2, 4, 7, 9, 11, 14, 16].map((d, i) => ({ beat: i / 6, deg: d, len: 0.5, inst: "bell", ratio: 2, vel: 0.8 + i * 0.03, pan: i % 2 ? 0.3 : -0.3 })),
      { beat: 1.5, degs: [0, 4, 7, 9], len: 2, inst: "pad", vel: 1 },
      { beat: 1.5, deg: 14, len: 2, inst: "bell", ratio: 2, vel: 1 },
      CH(1.5, [0, 2, 4, 7], 1.8),
      N(1.5, 7, 1.8, { vib: 10 }),
      DR(1.5, "kick", 0.7),
      DR(1.5, "crash", 0.6),
      ...SPARK(1.6, [16, 18, 21]),
    ],
  },
  rocket: {
    beats: 6,
    duck: 0.35,
    ev: () => [
      { beat: 0, inst: "riser", len: 3, vel: 1 },
      ...[0, 0.5, 0.9, 1.25, 1.55, 1.8, 2.02, 2.22, 2.4, 2.56, 2.7, 2.83].map((b, i) => N(b, [0, 2, 4, 7, 9, 11, 14, 16, 18, 21, 23, 25][i], 0.2, { oct: -1, width: 0.125, vel: 0.6 + i * 0.03 })),
      DR(3, "kick", 1), DR(3, "crash", 1), DR(3, "tomL", 0.9),
      CH(3, [0, 2, 4, 7], 2.5, { oct: 1 }),
      N(3, 7, 2.6, { oct: 1, double: true, vib: 12 }),
      ...SPARK(3.1, [14, 16, 18, 21]),
    ],
  },
  raid: {
    beats: 5,
    duck: 0.3,
    ev: () => [
      ...Array.from({ length: 8 }, (_, i) => N(i * 0.5, i % 2 ? 6 : 3, 0.48, { oct: 1, width: 0.5, glide: 0.12, siren: true, vel: 0.85 })),
      { beat: 0, degs: [5, 7, 9], len: 4, inst: "pad", vel: 0.9, oct: -1 },
      ...[0, 1, 2, 3].map((b) => DR(b, "tomL", 0.85)),
      ...[3, 3.25, 3.5, 3.75].map((b, i) => DR(b, "snare", 0.4 + i * 0.15)),
      DR(4, "kick", 1), DR(4, "crash", 0.8),
      { beat: 4, deg: 5, len: 0.9, inst: "tri", vel: 1, oct: -1 },
    ],
  },
};

export const STING_NAMES = Object.keys(STINGS);

/** The pitch-class of the parent major key of a theme (C when nothing plays). */
export function homeOf(theme) {
  return theme ? pcOf(theme.tonic - PARENT[theme.mode]) : 0;
}

/**
 * A sting as timed events: { t (s from start), inst, midi | midis, dur, vel, ... }.
 * home: parent-major pitch class; bpm: the tempo to sync to.
 */
export function stingEvents(name, { home = 0, bpm = 120 } = {}) {
  const s = STINGS[name];
  if (!s) return null;
  const beat = 60 / (bpm * (s.tempo ?? 1));
  const scale = s.minor ? SCALES.minor : SCALES.major;
  const root = s.minor ? 57 + pcOf(home + 9 - 57) : 60 + pcOf(home - 60);
  const m = (d, oct = 0) => {
    const o = Math.floor(d / 7);
    return root + 12 * (o + oct) + scale[d - 7 * o];
  };
  const out = s.ev().map((e) => {
    const x = { ...e, t: e.beat * beat, dur: (e.len ?? 0.25) * beat };
    if (e.deg !== undefined) x.midi = m(e.deg, e.oct);
    if (e.degs) x.midis = e.degs.map((d) => m(d, e.oct));
    return x;
  });
  return { events: out, secs: s.beats * beat, duck: s.duck ?? 0.5 };
}
