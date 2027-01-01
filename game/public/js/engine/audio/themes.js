// The soundtrack's themes, written out: tempo, key and mode, the chord
// progression of every section, the melodies (sixteenth-note notation, see
// theory.js), bass lines, drum grooves and the instruments of each layer.
// The composer plays these as written the first time through and varies them
// on every repeat. Every key sits inside the C-major collection or next to it
// (C, F, G major and their modes), so the SFX palette (C major pentatonic)
// always agrees with whatever is playing.
//
// Layers and the intensity they enter at: pad, lead and texture from 0; bass
// and light percussion at 0.5; the full groove at 1; arpeggios at 1.5; the
// counter-melody, full drums with fills and octave lifts at 1.75.

const D = (o) => o; // keeps the data readable

export const THEMES = {
  // Title: the Send anthem. A minor synthwave, i–VI–III–VII.
  title: D({
    bpm: 96,
    tonic: 57,
    mode: "minor",
    sections: {
      A: {
        chords: ["Am", "F", "C", "G", "Am", "F", "G", "Esus4"],
        melody: "e5:4 a5:4 g5:2 e5:2 d5:2 e5:2 | c5:6 a4:2 c5:4 f5:4 | e5:4 g5:4 e5:2 d5:2 c5:2 d5:2 | d5:8 b4:4 g4:4 | e5:4 a5:4 b5:2 c6:2 b5:2 a5:2 | c6:6 a5:2 f5:4 a5:4 | g5:4 d5:4 g5:2 a5:2 b5:4 | a5:8 b5:4 e5:4",
      },
      B: {
        chords: ["F", "G", "Em7", "Am", "Dm7", "G", "Cmaj7", "Esus4"],
        melody: "a4:2 c5:2 f5:4 e5:2 f5:2 a5:4 | g5:6 d5:2 b4:4 d5:4 | e5:4 g5:2 b5:2 a5:4 g5:4 | e5:12 r:4 | f5:4 a5:4 c6:2 a5:2 f5:4 | d6:4 b5:4 g5:4 d5:4 | e5:4 g5:4 b5:4 c6:4 | b5:12 r:4",
      },
      C: { chords: ["Am", "Am", "F", "F", "C", "C", "G", "Esus4"], breakdown: true },
    },
    form: { A: { A: 1, B: 2 }, B: { A: 2, C: 1 }, C: { A: 1 } },
    lead: { inst: "pulse", width: 0.25, low: 64, high: 91, vib: 12, glide: 0.035, alt: { inst: "pulse", width: 0.125 }, delay: 0.3, rev: 0.25 },
    counter: { inst: "pulse", width: 0.5, interval: -2 },
    bass: {
      inst: "saw", low: 33, gate: 0.7, cutoff: 900,
      light: ["R-------R-------", "R-------R-----O-"],
      main: ["R.R.R.R.R.R.R.O.", "R.R.R.R.R.RO.R.a"],
      full: ["RRO.RRO.RRO.RRa.", "RR.ORR.ORR.ORRO."],
    },
    pad: { low: 52, high: 74, cutoff: [700, 3200], attack: 0.35 },
    arp: { inst: "pulse", width: 0.125, low: 69, oct: 2, rate: 1, pats: ["up", "updown", [0, 1, 2, 3, 2, 1, 2, 3]] },
    tex: { inst: "bell", low: 84, prob: 0.5, max: 1, ratio: 2 },
    drums: {
      light: [{ k: "x...............", h: "..x...x...x...x." }],
      main: [
        { k: "x.......x.......", s: "....x.......x...", h: "..x...x...x...x." },
        { k: "x.......x..x....", s: "....x.......x...", h: "..x...x...x.x.x." },
      ],
      full: [
        { k: "x.......x.x.....", s: "....X.......X...", c: "....x.......x...", h: "x-x-x-x-x-x-x-o-" },
        { k: "x......xx.......", s: "....X.......X..-", c: "....x.......x...", h: "x-xox-x-x-xox-x-" },
      ],
      fills: [
        { k: "x.......x.......", s: "....x...x.x.xxxx" },
        { k: "x.......x.......", t1: "........x.x.....", t2: "............x.x.", t3: "..............xx", s: "....x..........." },
      ],
    },
    mix: { lead: 1, counter: 0.5, bass: 1, pad: 1.1, arp: 0.8, tex: 0.9, drums: 1 },
    pump: 0.45,
    delay: { div: 3, fb: 0.38 },
  }),

  // Forge Peak: mysterious and crystalline. An E-minor ostinato (i–bVI with a lydian #11), glass and bells.
  forge: D({
    bpm: 84,
    tonic: 52,
    mode: "minor",
    sections: {
      A: {
        chords: ["Em9", "Cmaj7#11", "Em9", "Cmaj7#11", "Am9", "Bsus4", "Em9", "Em9"],
        melody: "b4:6 f#5:2 g5:4 b5:4 | f#5:8 e5:4 b4:4 | e5:4 g5:4 b5:6 a5:2 | g5:12 r:4 | c6:6 b5:2 a5:4 e5:4 | f#5:4 e5:4 b4:8 | e5:4 g5:4 f#5:4 d5:4 | e5:12 r:4",
      },
      B: {
        chords: ["Cmaj7#11", "D6", "Bm7", "Em9", "Am9", "D", "Gmaj7", "Bsus4"],
        melody: "e5:4 g5:4 f#5:8 | a5:4 b5:4 d6:4 a5:4 | f#5:6 d5:2 b4:8 | g5:4 f#5:4 e5:8 | e5:2 a5:2 b5:2 c6:2 b5:4 a5:4 | f#5:4 a5:4 d6:8 | d6:4 b5:4 g5:4 f#5:4 | e5:8 f#5:8",
      },
      C: { chords: ["Em9", "Em9", "Cmaj7#11", "Cmaj7#11", "Am9", "Am9", "Bsus4", "Bm7"], breakdown: true },
    },
    form: { A: { A: 1, B: 2 }, B: { A: 2, C: 1 }, C: { A: 1 } },
    lead: { inst: "glass", low: 62, high: 91, vib: 9, alt: { inst: "bell", ratio: 2 }, delay: 0.38, rev: 0.45 },
    counter: { inst: "glass", interval: -2 },
    bass: {
      inst: "sub", low: 28, gate: 0.95,
      light: ["T---------------"],
      main: ["R-----------R-O-", "R-------R---5---", "T-------R---5---"],
      full: ["R--.R--.R-.R.O.5", "R--.R--.RR.R..O."],
    },
    pad: { low: 52, high: 76, cutoff: [500, 2200], attack: 0.7, wave: "triangle", level: 1.6 },
    arp: { inst: "bell", ratio: 2, low: 76, oct: 2, rate: 1, at: 1, pats: [[0, 2, 1, 3, 2, 4, 3, 1], "up", "updown"] },
    tex: { inst: "bell", low: 84, prob: 0.55, max: 3, ratio: 3.5 },
    drums: {
      light: [{ sh: "x-x-x-x-x-x-x-x-", r: "........x......." }],
      main: [
        { k: "x.........x.....", s: "........x.......", h: "..x...x...x...x.", sh: "x-x-x-x-x-x-x-x-" },
        { k: "x.........x..x..", s: "........x.......", h: "..x...x...x..xx.", sh: "x-x-x-x-x-x-x-x-" },
      ],
      full: [
        { k: "x.........x.....", s: "........X.......", c: "........x.......", h: "x-xxx-xxx-xxx-xo" },
        { k: "x.....x...x..x..", s: "........X......-", c: "........x.......", h: "x-xxx-xox-xxx-xx" },
      ],
      fills: [
        { k: "x.........x.....", t1: "........x.x.....", t2: "............x.x.", t3: "..............xx" },
        { k: "x.........x.....", s: "........x..x.xxx", sh: "x-x-x-x-x-x-x-x-" },
      ],
    },
    mix: { lead: 1, counter: 0.45, bass: 1.1, pad: 1, arp: 0.7, tex: 0.9, drums: 0.85 },
    pump: 0,
    delay: { div: 3, fb: 0.45 },
    rev: 1.4,
  }),

  // The Kingdom: heroic and adventurous. G major, chip brass, march drums, triangle bass.
  kingdom: D({
    bpm: 128,
    tonic: 55,
    mode: "major",
    sections: {
      A: {
        chords: ["G", "D/F#", "Em", "C D", "G", "Bm", "C", "D G"],
        melody: "d5:3 d5:1 g5:4 b5:4 a5:2 g5:2 | f#5:6 e5:2 d5:4 a4:4 | b4:3 b4:1 e5:4 g5:4 f#5:2 e5:2 | e5:4 c5:4 d5:8 | d5:3 d5:1 g5:4 b5:4 d6:4 | d6:6 b5:2 f#5:8 | e6:4 d6:2 c6:2 b5:4 a5:2 g5:2 | a5:6 f#5:2 g5:8",
      },
      B: {
        chords: ["Em", "C", "G", "D", "Em", "C", "Am7", "D"],
        melody: "g5:4 f#5:2 e5:2 b4:8 | c5:4 e5:4 g5:4 e5:4 | d5:4 g5:4 b5:6 a5:2 | a5:8 f#5:4 d5:4 | e5:2 f#5:2 g5:2 a5:2 b5:4 e6:4 | e6:4 d6:2 c6:2 g5:8 | c6:4 b5:2 a5:2 e5:8 | f#5:4 a5:4 d6:8",
      },
      C: { chords: ["C", "D", "Em", "Em", "C", "D", "G/B", "D"], breakdown: true },
    },
    form: { A: { A: 1, B: 2 }, B: { A: 2, C: 1 }, C: { A: 1 } },
    lead: { inst: "pulse", width: 0.5, low: 62, high: 91, vib: 10, alt: { inst: "brass" }, delay: 0.18, rev: 0.2, lift: true },
    counter: { inst: "pulse", width: 0.25, interval: -2 },
    bass: {
      inst: "tri", low: 31, gate: 0.7,
      light: ["R.......5.......", "R.......R......."],
      main: ["R.R.5.R.R.R.5.O.", "R.R.R.5.R.R.O.5a"],
      full: ["R.RR5.R.R.RR5.O.", "RRR.5.R.RRR.O.5a"],
    },
    pad: { low: 55, high: 74, cutoff: [900, 3400], attack: 0.18, stabs: { full: "x..x..x...x.x..." }, stabInst: "brass" },
    arp: { inst: "pulse", width: 0.125, low: 67, oct: 2, rate: 1, pats: ["up", "updown", [0, 2, 1, 3]] },
    tex: { inst: "bell", low: 79, prob: 0.35, max: 0.75 },
    drums: {
      light: [{ k: "x.......x.......", h: "..x...x...x...x.", s: "..............-." }],
      main: [
        { k: "x.......x.......", s: "....x.......x...", h: "x.x.x.x.x.x.x.x." },
        { k: "x.......x.x.....", s: "....x.......x..-", h: "x.x.x.x.x.x.x.x." },
      ],
      full: [
        { k: "x.....x.x.......", s: "....X..-....X.--", h: "xxx.xxx.xxx.xxx.", c: "....x.......x..." },
        { k: "x.......x.x...x.", s: "....X.-.....X.-.", h: "x.xxx.xxx.xxx.xo", c: "....x.......x..." },
      ],
      fills: [
        { k: "x.......x.......", s: "....x...xxxxXXXX" },
        { k: "x.......x.......", t1: "....x.x.........", t2: "........x.x.....", t3: "............x.x.", s: "..............XX" },
      ],
    },
    mix: { lead: 0.9, counter: 0.5, bass: 1.2, pad: 1, arp: 0.75, tex: 0.8, drums: 1 },
    pump: 0.25,
    delay: { div: 3, fb: 0.3 },
  }),

  // Send Valley: sunny farm-funk. D dorian vamp (Dm7–G7), swung sixteenths, clav stabs, cowbell.
  valley: D({
    bpm: 104,
    tonic: 50,
    mode: "dorian",
    swing: { unit: 16, amount: 0.16 },
    sections: {
      A: {
        chords: ["Dm7", "G7", "Dm7", "G7", "Fmaj7", "Em7", "Dm7", "G7"],
        melody: "r:2 a4:1 c5:1 d5:2 f5:2 r:2 e5:1 d5:1 c5:2 a4:2 | b4:3 d5:3 g5:2 f5:2 d5:2 b4:2 g4:2 | r:2 a4:1 c5:1 d5:2 f5:2 a5:3 g5:1 f5:2 d5:2 | g5:2 f5:1 d5:1 b4:4 r:2 c5:2 b4:2 a4:2 | c5:2 a4:2 c5:2 e5:4 f5:2 e5:2 c5:2 | b4:3 d5:3 e5:2 g5:4 r:4 | a5:2 g5:1 f5:1 d5:2 f5:2 r:2 c5:2 d5:4 | r:2 b4:2 d5:2 f5:2 g5:6 r:2",
      },
      B: {
        chords: ["Fmaj7", "G7", "Am7", "Dm7", "Fmaj7", "G7", "Em7", "A7sus4"],
        melody: "a5:4 g5:2 f5:2 e5:4 c5:4 | d5:2 b4:2 d5:2 f5:2 g5:6 r:2 | e5:3 g5:3 a5:2 c6:4 a5:4 | f5:6 e5:2 d5:4 r:4 | c6:2 a5:2 f5:2 a5:2 c6:4 e6:4 | d6:3 b5:3 g5:2 f5:4 d5:4 | e5:2 g5:2 b5:4 a5:2 g5:2 e5:4 | d5:4 e5:4 g5:2 a5:6",
      },
      C: { chords: ["Dm7", "G7", "Dm7", "G7", "Dm7", "G7", "Fmaj7", "A7sus4"], breakdown: true },
    },
    form: { A: { A: 1, B: 2 }, B: { A: 2, C: 1 }, C: { A: 1 } },
    lead: { inst: "pulse", width: 0.25, low: 62, high: 91, cutoff: 3600, alt: { inst: "saw", cutoff: 3000 }, delay: 0.15, rev: 0.15 },
    counter: { inst: "pulse", width: 0.125, interval: -2 },
    bass: {
      inst: "funk", low: 38, gate: 0.55,
      light: ["R.......R.......", "R.......R.....a."],
      main: ["R..R..O...R.5.R.", "R..R..O.R..5.aR."],
      full: ["R.RR..O..aR.5RO.", "R..R.RO..R.5RR.a"],
    },
    pad: { low: 55, high: 74, cutoff: [800, 2600], attack: 0.3, stabs: { main: "..x..x....x..x..", full: ".x.x..x..x.x..x." }, stabInst: "pluck" },
    arp: { inst: "pulse", width: 0.125, low: 74, oct: 1, rate: 2, pats: ["updown", [0, 2, 1, 2]] },
    tex: { inst: "musicbox", low: 81, prob: 0.3, max: 0.75 },
    drums: {
      light: [{ sh: "x-x-x-x-x-x-x-x-", b: "..x.....x..x...." }],
      main: [
        { k: "x..x....x.x.....", s: "....x..-.-..x...", h: "x-x-x-x-x-x-x-x-" },
        { k: "x..x....x..x..x.", s: "....x..-.-..x..-", h: "x-x-x-xox-x-x-x-" },
      ],
      full: [
        { k: "x..x....x.x.....", s: "....X..-.-..X...", h: "x-x-x-xox-x-x-x-", cg: "..x...x.x..x..x.", cb: "x.......x......." },
        { k: "x..x..x.x..x....", s: "....X..-.-..X.-.", h: "x-x-x-x-x-xox-x-", cg: ".x..x.x...x.x.x.", sh: "x-x-x-x-x-x-x-x-" },
      ],
      fills: [
        { k: "x..x....x.......", s: "....x..-.-x.xXxX" },
        { k: "x..x....x.......", cg: "....x.x.x.xxx.xx", s: "............X..X" },
      ],
    },
    mix: { lead: 0.95, counter: 0.45, bass: 1.15, pad: 1.3, arp: 0.7, tex: 0.8, drums: 1 },
    pump: 0,
    delay: { div: 3, fb: 0.28 },
  }),

  // Arena and monsters: driving. A minor, 152 BPM, four on the floor, sixteenth-note bass, saw lead.
  battle: D({
    bpm: 152,
    tonic: 57,
    mode: "minor",
    sections: {
      A: {
        chords: ["Am", "F G", "Am", "F G", "Dm", "F", "G", "Esus4 E"],
        melody: "a4:2 a4:1 a4:1 c5:2 e5:2 a5:4 g5:2 e5:2 | f5:4 e5:2 c5:2 d5:4 b4:4 | a4:2 a4:1 a4:1 c5:2 e5:2 a5:2 b5:2 c6:4 | a5:4 g5:2 f5:2 g5:4 d5:4 | f5:3 e5:1 d5:2 f5:2 a5:4 d6:4 | c6:4 a5:2 f5:2 c6:4 a5:4 | b5:2 a5:2 g5:2 d5:2 g5:4 b5:4 | a5:8 g#5:8",
      },
      B: {
        chords: ["F", "G", "Em", "Am", "F", "G", "Am", "Am"],
        melody: "c6:6 a5:2 f5:4 c6:4 | d6:6 b5:2 g5:4 d6:4 | e6:4 d6:2 b5:2 g5:4 b5:4 | a5:12 e5:4 | f5:2 g5:2 a5:2 c6:2 a5:2 f5:2 a5:4 | b5:2 a5:2 g5:2 d5:2 g5:2 a5:2 b5:4 | c6:4 b5:2 a5:2 e5:4 a5:4 | a5:8 r:8",
      },
      C: { chords: ["Am", "Am", "F", "F", "Dm", "Dm", "Esus4", "E"], breakdown: true },
    },
    form: { A: { A: 1, B: 2 }, B: { A: 2, C: 1 }, C: { A: 1 } },
    lead: { inst: "saw", low: 64, high: 93, vib: 14, cutoff: 4200, alt: { inst: "pulse", width: 0.25 }, delay: 0.2, rev: 0.15, lift: true },
    counter: { inst: "pulse", width: 0.25, interval: -2 },
    bass: {
      inst: "saw", low: 33, gate: 0.6, cutoff: 1100,
      light: ["R.R.R.R.R.R.R.R."],
      main: ["R.RRR.RRR.RRR.RO", "R.RRR.RRR.RR5.O."],
      full: ["RRRRRRRRRRRRRRRO", "RRORRRORRRORRRO5"],
    },
    pad: { low: 52, high: 72, cutoff: [800, 3000], attack: 0.2, power: true, stabs: { main: "x..x..x...x..x..", full: "x..x..x...x.x.x." }, stabInst: "saw" },
    arp: { inst: "pulse", width: 0.25, low: 69, oct: 2, rate: 1, pats: ["up", "down", [0, 1, 2, 1, 3, 2, 1, 2]] },
    tex: { inst: "bell", low: 76, prob: 0.25, max: 0.5 },
    drums: {
      light: [{ k: "x.......x.......", h: "x.x.x.x.x.x.x.x." }],
      main: [
        { k: "x...x...x...x...", s: "....x.......x...", h: "..x...x...x...x." },
        { k: "x...x...x...x.x.", s: "....x.......x...", h: "..x...x...x...xx" },
      ],
      full: [
        { k: "x...x...x...x...", s: "....X.......X...", c: "....x.......x...", h: "x-X-x-X-x-X-x-X-" },
        { k: "x...x...x.x.x...", s: "....X.......X.-.", c: "....x.......x...", h: "x-X-x-X-x-X-x-Xo" },
      ],
      fills: [
        { k: "x...x...x...x...", s: "....x...x.x.xxxx" },
        { k: "x...x...x.......", t1: "........xx......", t2: "..........xx....", t3: "............xxxx" },
        { k: "x...x...x...x...", s: "x-x-x-x-xxxxXXXX" },
      ],
    },
    mix: { lead: 0.85, counter: 0.45, bass: 0.9, pad: 0.9, arp: 0.6, tex: 0.8, drums: 1.05 },
    pump: 0.35,
    delay: { div: 3, fb: 0.3 },
  }),

  // The shop: cozy. F major, swung eighths, e-piano comping, walking bass, brushes.
  shop: D({
    bpm: 92,
    tonic: 53,
    mode: "major",
    swing: { unit: 8, amount: 0.3 },
    sections: {
      A: {
        chords: ["Fmaj7", "Dm7", "Gm7", "C7", "Fmaj7", "Bbmaj7", "Gm7 C7", "Fmaj7"],
        melody: "c5:2 d5:2 e5:2 f5:2 a5:6 g5:2 | f5:6 d5:2 f5:4 a5:4 | bb5:4 a5:2 g5:2 d5:4 f5:4 | e5:6 d5:2 bb4:4 g4:4 | a4:2 c5:2 f5:2 a5:2 c6:4 a5:4 | d6:6 bb5:2 a5:4 f5:4 | g5:4 bb5:4 e5:4 g5:4 | f5:12 r:4",
      },
      B: {
        chords: ["Bbmaj7", "C7", "Am7", "Dm7", "Gm7", "C7", "Fmaj7", "C7sus4"],
        melody: "f5:4 d5:2 f5:2 a5:8 | g5:4 e5:2 g5:2 bb5:8 | a5:2 g5:2 e5:2 c5:2 e5:8 | f5:6 e5:2 d5:4 a4:4 | bb4:2 d5:2 f5:2 a5:2 g5:4 f5:4 | e5:4 g5:2 bb5:2 a5:4 g5:4 | a5:4 c6:4 e5:4 f5:4 | g5:8 f5:8",
      },
      C: { chords: ["Fmaj7", "Bbmaj7", "Fmaj7", "Bbmaj7", "Am7", "Dm7", "Gm7", "C7sus4"], breakdown: true },
    },
    form: { A: { A: 1, B: 2 }, B: { A: 2, C: 1 }, C: { A: 1 } },
    lead: { inst: "epiano", low: 60, high: 89, alt: { inst: "musicbox" }, delay: 0.2, rev: 0.3 },
    counter: { inst: "epiano", interval: -2 },
    bass: {
      inst: "upright", low: 29, gate: 0.85,
      light: ["R.......5......."],
      main: ["R...5...R...a...", "R...3...5...a..."],
      full: ["R...5...R.5.a...", "R...3...5..Ra..."],
    },
    pad: { low: 55, high: 74, cutoff: [700, 2000], attack: 0.4, wave: "triangle", level: 1.5, stabs: { main: "....x.......x...", full: "....x..x....x.x." }, stabInst: "epiano" },
    arp: { inst: "musicbox", low: 77, oct: 2, rate: 2, pats: ["up", "updown", [0, 2, 1, 3]] },
    tex: { inst: "musicbox", low: 84, prob: 0.3, max: 1 },
    drums: {
      light: [{ sh: "x.x.x.x.x.x.x.x." }],
      main: [
        { k: "x.......x.......", r: "....x.......x...", sh: "x.xxx.xxx.xxx.xx" },
        { k: "x.......x..x....", r: "....x.......x...", sh: "x.xxx.xxx.xxx.xx" },
      ],
      full: [
        { k: "x.....x.x.......", s: "....-.......-...", r: "....x.......x...", sh: "x-xxx-xxx-xxx-xx", h: "..x...x...x...x." },
        { k: "x.......x..x....", s: "....-.......-..-", r: "....x.......x...", sh: "x-xxx-xxx-xxx-xx", h: "..x...x...x...x." },
      ],
      fills: [{ k: "x.......x.......", r: "....x...x.x.x.x." }],
    },
    mix: { lead: 1.1, counter: 0.5, bass: 1.2, pad: 0.9, arp: 0.7, tex: 0.8, drums: 0.8 },
    pump: 0,
    delay: { div: 4, fb: 0.25 },
  }),

  // Night: the calm variant. The title's motif (e–a–g–e) slowed into a C-major
  // nocturne on music box and soft pads.
  night: D({
    bpm: 70,
    tonic: 60,
    mode: "major",
    sections: {
      A: {
        chords: ["Fmaj7", "Em7", "Dm7", "Cmaj7", "Fmaj7", "Em7", "Dm7", "Gsus4 G"],
        melody: "e5:4 a5:4 g5:4 e5:4 | d5:8 b4:8 | c5:4 f5:4 e5:4 d5:4 | e5:12 r:4 | e5:4 a5:4 c6:4 b5:4 | g5:8 e5:8 | f5:4 e5:4 d5:4 a4:4 | c5:8 b4:8",
      },
      B: {
        chords: ["Am7", "Fmaj7", "Cmaj7", "G6", "Am7", "Fmaj7", "Dm9", "Gsus4"],
        melody: "c5:4 e5:4 a5:8 | g5:4 f5:4 e5:4 c5:4 | g5:8 e5:8 | d5:12 r:4 | c6:4 b5:4 a5:4 e5:4 | a5:8 c6:8 | f5:4 e5:4 d5:4 c5:4 | d5:16",
      },
      C: { chords: ["Fmaj7", "Fmaj7", "Em7", "Em7", "Dm7", "Dm7", "Gsus4", "G"], breakdown: true },
    },
    form: { A: { A: 1, B: 2 }, B: { A: 2, C: 1 }, C: { A: 1 } },
    lead: { inst: "musicbox", low: 64, high: 91, alt: { inst: "glass" }, delay: 0.35, rev: 0.5 },
    counter: { inst: "glass", interval: -2 },
    bass: {
      inst: "sub", low: 36, gate: 0.95,
      light: ["R---------------"],
      main: ["R-------5-------"],
      full: ["R-----R-5-----a-"],
    },
    pad: { low: 52, high: 74, cutoff: [600, 1800], attack: 0.9, wave: "triangle", level: 1.7 },
    arp: { inst: "glass", low: 72, oct: 2, rate: 2, pats: ["up", "updown"] },
    tex: { inst: "bell", low: 84, prob: 0.45, max: 3, ratio: 3.5 },
    drums: {
      light: [{ sh: "x...x...x...x..." }],
      main: [{ k: "x.......x.......", r: "........x.......", sh: "x.x.x.x.x.x.x.x." }],
      full: [{ k: "x.......x..x....", r: "....x.......x...", sh: "x-x-x-x-x-x-x-x-" }],
      fills: [{ k: "x.......x.......", r: "........x.x.x.xx" }],
    },
    mix: { lead: 1.05, counter: 0.45, bass: 1, pad: 1, arp: 0.6, tex: 0.9, drums: 0.6 },
    pump: 0,
    delay: { div: 4, fb: 0.42 },
    rev: 1.5,
  }),

  // Victory: a short fanfare loop. C major, I–IV–V, snare rolls, chip brass.
  victory: D({
    bpm: 132,
    tonic: 60,
    mode: "major",
    sections: {
      A: {
        chords: ["C", "F G", "Am F", "G"],
        melody: "g4:2 c5:2 e5:2 g5:6 e5:2 g5:2 | a5:6 f5:2 g5:4 b5:4 | c6:6 b5:2 a5:4 f5:4 | g5:4 d5:2 g5:2 b5:4 d6:4",
      },
      B: {
        chords: ["F", "G", "C", "C"],
        melody: "a5:2 c6:2 f6:4 e6:2 c6:2 a5:4 | b5:2 d6:2 g5:4 b5:4 d6:4 | e6:4 d6:2 c6:2 g5:4 e5:4 | c6:12 r:4",
      },
    },
    form: { A: { A: 1, B: 1 }, B: { A: 1 } },
    lead: { inst: "pulse", width: 0.5, low: 60, high: 93, vib: 10, alt: { inst: "brass" }, delay: 0.15, rev: 0.25 },
    counter: { inst: "pulse", width: 0.25, interval: -2 },
    bass: {
      inst: "tri", low: 36, gate: 0.7,
      light: ["R.......R......."],
      main: ["R.R.5.R.R.R.5.O.", "R.5.R.5.R.5.O.5."],
      full: ["RR5.RR5.RR5.O5R.", "R.RR5.R.R.RRO.5a"],
    },
    pad: { low: 55, high: 76, cutoff: [1000, 3600], attack: 0.12, stabs: { full: "x.....x.x......." }, stabInst: "brass" },
    arp: { inst: "pulse", width: 0.125, low: 72, oct: 2, rate: 1, at: 1.25, pats: ["up", "updown"] },
    tex: { inst: "bell", low: 84, prob: 0.4, max: 1 },
    drums: {
      light: [{ s: "x-x-x-x-x-x-x-x-" }],
      main: [{ k: "x.......x.......", s: "....x.......x.--", h: "x.x.x.x.x.x.x.x." }],
      full: [{ k: "x.....x.x.......", s: "..-.X.-...-.X-xx", c: "....x.......x...", h: "x-x-x-x-x-x-x-x-", t3: "x..............." }],
      fills: [{ k: "x.......x.......", s: "....x...xxxxXXXX" }],
    },
    mix: { lead: 0.9, counter: 0.5, bass: 1.15, pad: 1, arp: 0.7, tex: 0.8, drums: 0.95 },
    pump: 0.2,
    delay: { div: 3, fb: 0.28 },
  }),

  // Auld Lang Syne (a Scots folk tune, in the public domain), for the New Year fireworks (meta/fireworks/): a bar is
  // 2.5 s at this tempo, so its sixteen bars, verse then chorus, are 40 s and the shells open on its beats.
  auld: D({
    bpm: 96,
    tonic: 60,
    mode: "major",
    sections: {
      A: {
        chords: ["C", "G", "C", "F", "C", "G", "F", "C"],
        melody: "c5:6 c5:2 c5:4 e5:4 | d5:6 c5:2 d5:4 e5:4 | c5:6 c5:2 e5:4 g5:4 | a5:12 a5:4 | g5:6 e5:2 e5:4 c5:4 | d5:6 c5:2 d5:4 e5:4 | c5:6 a4:2 a4:4 g4:4 | c5:12 a5:4",
      },
      B: {
        chords: ["C", "G", "C", "F", "C", "G", "F", "C"],
        melody: "g5:6 e5:2 e5:4 c5:4 | d5:6 c5:2 d5:4 a5:4 | g5:6 e5:2 e5:4 g5:4 | a5:12 c6:4 | g5:6 e5:2 e5:4 c5:4 | d5:6 c5:2 d5:4 e5:4 | c5:6 a4:2 a4:4 g4:4 | c5:12 g4:4",
      },
    },
    form: { A: { B: 1 }, B: { A: 1 } },
    lead: { inst: "brass", low: 55, high: 88, vib: 9, alt: { inst: "pulse", width: 0.5 }, delay: 0.2, rev: 0.4 },
    counter: { inst: "pulse", width: 0.25, interval: -2 },
    bass: {
      inst: "tri", low: 36, gate: 0.9,
      light: ["R.......5......."],
      main: ["R...R...5...R...", "R...R...5...O..."],
      full: ["R.R.R.R.5.5.R.O.", "R.R.R.R.5.5.O.5."],
    },
    pad: { low: 52, high: 76, cutoff: [900, 3400], attack: 0.25 },
    arp: { inst: "bell", low: 72, oct: 2, rate: 2, at: 1.25, pats: ["up", "updown"] },
    tex: { inst: "bell", low: 84, prob: 0.6, max: 1, ratio: 2 },
    drums: {
      light: [{ h: "x.......x......." }],
      main: [{ k: "x.......x.......", s: "....x.......x...", h: "x...x...x...x..." }],
      full: [{ k: "x.......x.x.....", s: "....X.......X...", c: "x...............", h: "x.x.x.x.x.x.x.x.", t3: "x..............." }],
      fills: [{ k: "x.......x.......", s: "....x...x.x.xxxX" }],
    },
    mix: { lead: 1, counter: 0.45, bass: 1.1, pad: 1.2, arp: 0.7, tex: 0.9, drums: 0.85 },
    pump: 0.15,
    delay: { div: 3, fb: 0.3 },
  }),
};

export const THEME_NAMES = Object.keys(THEMES);
