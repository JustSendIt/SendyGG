// Music theory helpers for the procedural soundtrack: note and chord parsing,
// scales, a seeded random source and the notation the themes are written in.
// Pure (no Web Audio, no DOM), so the composer can also run in Node for tests.
export { hzOf as hz } from "../../helpers.js";

const LETTER = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };

/** "c#5" → 73 (C4 = 60). */
export function midi(name) {
  const m = /^([a-g])(#|b)?(-?\d)$/i.exec(String(name).trim());
  if (!m) throw new Error(`bad note "${name}"`);
  return 12 * (Number(m[3]) + 1) + LETTER[m[1].toLowerCase()] + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0);
}

export const pcOf = (m) => ((m % 12) + 12) % 12;

export const SCALES = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
};

/** Semitones from the mode's tonic down to its parent major (ionian) tonic. */
export const PARENT = { major: 0, lydian: 5, mixolydian: 7, dorian: 2, minor: 9 };

const QUALITY = {
  "": [0, 4, 7],
  m: [0, 3, 7],
  5: [0, 7],
  6: [0, 4, 7, 9],
  m6: [0, 3, 7, 9],
  7: [0, 4, 7, 10],
  9: [0, 4, 7, 10, 14],
  maj7: [0, 4, 7, 11],
  maj9: [0, 4, 7, 11, 14],
  "maj7#11": [0, 4, 7, 11, 18],
  m7: [0, 3, 7, 10],
  m9: [0, 3, 7, 10, 14],
  m7b5: [0, 3, 6, 10],
  add9: [0, 4, 7, 14],
  madd9: [0, 3, 7, 14],
  sus2: [0, 2, 7],
  sus4: [0, 5, 7],
  "7sus4": [0, 5, 7, 10],
  dim: [0, 3, 6],
};

const chordCache = new Map();
/** "F#m7/C#" → { sym, root, bass, iv (intervals), pcs, triad (root, 3rd/sus, 5th pcs) }. */
export function chord(sym) {
  if (chordCache.has(sym)) return chordCache.get(sym);
  const m = /^([A-G])(#|b)?([^/]*)(?:\/([A-G])(#|b)?)?$/.exec(sym);
  if (!m || !(m[3] in QUALITY)) throw new Error(`bad chord "${sym}"`);
  const acc = (a) => (a === "#" ? 1 : a === "b" ? -1 : 0);
  const root = pcOf(LETTER[m[1].toLowerCase()] + acc(m[2]));
  const iv = QUALITY[m[3]];
  const pcs = [...new Set(iv.map((i) => pcOf(root + i)))];
  const bass = m[4] ? pcOf(LETTER[m[4].toLowerCase()] + acc(m[5])) : root;
  const c = { sym, root, bass, iv, pcs, triad: iv.filter((i) => i < 12).map((i) => pcOf(root + i)), minor: iv.includes(3) && !iv.includes(4) };
  chordCache.set(sym, c);
  return c;
}

/** Mulberry32: small, fast, seedable; every choice the composer makes comes from here. */
export function rng(seed) {
  let a = seed >>> 0 || 0x9e3779b9;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const r = {
    next,
    range: (lo, hi) => lo + (hi - lo) * next(),
    int: (n) => Math.floor(next() * n),
    chance: (p) => next() < p,
    pick: (arr) => arr[Math.floor(next() * arr.length)],
    weighted(obj) {
      const items = Object.entries(obj).filter(([, w]) => w > 0);
      let x = next() * items.reduce((s, [, w]) => s + w, 0);
      for (const [k, w] of items) if ((x -= w) < 0) return k;
      return items[items.length - 1][0];
    },
  };
  return r;
}

export function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * Melody notation: space-separated tokens, "|" between bars (checked: every bar
 * must add up to 16 sixteenths). A token is a note ("e5", "c#5", "bb4") or "r"
 * (rest), with ":len" in sixteenths; the length carries over to later tokens.
 * Returns [{ step, len, midi }] with steps counted from the start of the line.
 */
export function melody(str, bars) {
  const out = [];
  let step = 0;
  let len = 4;
  const barSums = [];
  let barStart = 0;
  for (const tok of str.trim().split(/\s+/)) {
    if (tok === "|") {
      barSums.push(step - barStart);
      barStart = step;
      continue;
    }
    const [p, l] = tok.split(":");
    if (l) len = Number(l);
    if (!(len > 0)) throw new Error(`bad length in "${tok}"`);
    if (p !== "r") out.push({ step, len, midi: midi(p) });
    step += len;
  }
  barSums.push(step - barStart);
  if (barSums.some((s) => s !== 16) || (bars && barSums.length !== bars)) {
    throw new Error(`melody bars must be 16 sixteenths each (got ${barSums.join(",")}): ${str.slice(0, 60)}…`);
  }
  return out;
}

/** Drum/stab pattern: 16 characters; "x" hit, "X" accent, "-" ghost, "o" open (hats), "." rest. */
export function pattern(str) {
  const s = str.replace(/\s+/g, "");
  if (s.length !== 16) throw new Error(`pattern needs 16 steps: "${str}"`);
  const vel = { x: 0.8, X: 1, "-": 0.38, o: 0.8, O: 1 };
  const hits = [];
  for (let i = 0; i < 16; i++) if (s[i] in vel) hits.push({ step: i, vel: vel[s[i]], open: s[i] === "o" || s[i] === "O" });
  return hits;
}

/** Diatonic helpers bound to a key: degree ↔ MIDI, and snapping into the scale. */
export function keyOf(tonic, mode) {
  const sc = SCALES[mode];
  const toDeg = (m) => {
    const rel = m - tonic;
    const oct = Math.floor(rel / 12);
    const pc = rel - oct * 12;
    let i = sc.length - 1;
    while (i > 0 && sc[i] > pc) i--;
    return oct * sc.length + i;
  };
  const fromDeg = (d) => {
    const oct = Math.floor(d / sc.length);
    return tonic + oct * 12 + sc[d - oct * sc.length];
  };
  const inScale = (m) => sc.includes(pcOf(m - tonic));
  return { tonic, mode, scale: sc, toDeg, fromDeg, inScale };
}

/** True when pc sits a semitone above a chord tone without being one (a "b9" clash). */
export function clashes(pc, ch) {
  if (ch.pcs.includes(pc)) return false;
  return ch.pcs.some((ct) => pcOf(pc - ct) === 1);
}

/** The chord tone nearest to m (ties go down). */
export function nearestChordTone(m, ch) {
  for (let d = 0; d < 7; d++) {
    if (ch.pcs.includes(pcOf(m - d))) return m - d;
    if (ch.pcs.includes(pcOf(m + d))) return m + d;
  }
  return m;
}
