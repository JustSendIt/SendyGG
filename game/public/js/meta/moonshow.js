// The Holo Moon's club night as maths (UNIVERSE.md §4 "The Holo Moon"): the beat, the set and the light show at
// any moment, from the server's clock alone, so every screen in the club hits the same beat, the same drop and the
// same laser pattern without a word over the network (holomoon.js draws it, holomoon-sound.js plays it). Pure
// maths, no three.js, no DOM: node tests import it.
//
//   const s = showAt(serverMs)      // { beat, phase, bar, barIn, cycle, section, energy, build, drop, sinceDrop,
//                                   //   chord, laser, floor, dome, hue }
//   flashAt(s, calm)                // the strobe's 0..1 now: never more than FLASH_LIMIT flashes a second, none calm
//   pulseAt(s, calm)                // the beat's glow on everything 0..1: a quick pulse, or a slow swell when calm
//
// One set is SET_BARS bars at BPM: a groove, a build, the drop, a breakdown, another build and the last drop; the
// patterns change every 8 bars, picked from the set's number so no two sets in a row look the same.

export const BPM = 126;
export const BEAT_MS = 60_000 / BPM;
export const SET_BARS = 64; // about two minutes
/** The most flashes in any one second (WCAG 2.3.1's general flash threshold), in party lights too. */
export const FLASH_LIMIT = 3;
export const LASER_PATTERNS = 5; // fan, tunnel, cross, scan, star
export const FLOOR_PATTERNS = 4; // rings, chase, checker, spiral
export const DOME_PATTERNS = 4; // tunnel, petals, waves, starfield
/** The set: [first bar, name, energy at its start, energy at its end]. */
export const SECTIONS = [
  [0, "groove", 0.55, 0.6],
  [16, "build", 0.6, 1],
  [24, "drop", 1, 1],
  [40, "break", 0.3, 0.35],
  [48, "build", 0.4, 1],
  [56, "drop", 1, 1],
];
/** The chords (A minor: Am F C G, a bar each), as the roots' MIDI notes and their thirds and fifths. */
export const CHORDS = [
  [57, 60, 64],
  [53, 57, 60],
  [48, 52, 55],
  [55, 59, 62],
];

/** mulberry32's first draw for an integer seed: the same in every browser. */
function hash(n) {
  let t = (n + 0x6d2b79f5) | 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function showAt(ms) {
  const b = ms / BEAT_MS;
  const beat = Math.floor(b);
  const phase = b - beat;
  const bar = Math.floor(beat / 4);
  const beatIn = beat - bar * 4;
  const cycle = Math.floor(bar / SET_BARS);
  const barIn = bar - cycle * SET_BARS;
  let k = SECTIONS.length - 1;
  while (SECTIONS[k][0] > barIn) k--;
  const [start, section, e0, e1] = SECTIONS[k];
  const len = (SECTIONS[k + 1]?.[0] ?? SET_BARS) - start;
  const prog = (barIn - start + (beatIn + phase) / 4) / len;
  const energy = e0 + (e1 - e0) * prog;
  const drop = section === "drop";
  const block = cycle * 8 + Math.floor(barIn / 8); // the patterns change every 8 bars
  return {
    beat,
    phase,
    beatIn,
    bar,
    barIn,
    cycle,
    section,
    energy,
    build: section === "build" ? prog : 0,
    drop,
    sinceDrop: drop ? (barIn - start) * 4 * (BEAT_MS / 1000) + (beatIn + phase) * (BEAT_MS / 1000) : -1,
    chord: CHORDS[bar % 4],
    laser: Math.floor(hash(block * 3 + 1) * LASER_PATTERNS),
    floor: Math.floor(hash(block * 3 + 2) * FLOOR_PATTERNS),
    dome: Math.floor(hash(cycle * 5 + Math.floor(barIn / 16)) * DOME_PATTERNS),
    hue: (hash(block * 7 + 3) + beat / (4 * SET_BARS)) % 1,
  };
}

/**
 * The strobe: a short white flash on the beat in the drops and the last two bars of a build, at most one a beat
 * (BPM / 60 = 2.1 a second, under FLASH_LIMIT). Calm lights: never.
 */
export function flashAt(s, calm) {
  if (calm) return 0;
  const on = s.drop ? s.beatIn % 2 === 0 || s.energy > 0.95 : s.section === "build" && s.build > 0.75;
  return on && s.phase < 0.12 ? 1 - s.phase / 0.12 : 0;
}

/** The beat's glow: a pulse that falls away through the beat, or (calm) a slow swell over the bar. */
export function pulseAt(s, calm) {
  if (calm) return 0.5 + 0.5 * Math.cos(((s.beatIn + s.phase) / 4) * Math.PI * 2);
  return Math.exp(-s.phase * 5);
}
