// The zen garden score (owner, 2026-11-30: "samurai garden zen music … always hearing something new … fresh but
// familiar"). Pure: no Web Audio and no DOM, seeded, so Node can test it; engine/zen.js plays what it writes.
//
// One tonic (D, the shakuhachi's home note) and five-note Japanese modes everywhere, so the whole game shares one
// voice. Five leitmotifs, written for this game in scale degrees so they fit every mode, come back varied (moved
// along the scale, stretched, cut short, turned upside down, finished another way). Everything between them is
// composed phrase by phrase from the mood (the place), the intensity (calm 0 … combat 2), the daylight and the
// player's depth (how long they have listened: the motifs come back more whole and the duets more often), from a
// per-session seed, with silence (ma) between phrases. Interactions get gestures in the mode that is playing.
// Since the owner's "more peaceful and down tempo" (2026-11-30): about a quarter slower, sparser, a long silence
// after every phrase, lower registers, and the tonic follows the chakra journey (engine/zen.js sets `tonic`).
// Since the owner's "more symphonic … on a low tempo downbeat … more quiet and subtle … the binaural beats
// seamlessly into the music" (2026-12-06): every phrase fills whole bars, and under the garden a small orchestra
// plays in the same mode: strings holding chords that move by the smallest steps (their ground, the tonic an octave
// down, is the binaural pair), low horns swelling in, a woodwind line answering, harp rolls at the changes and, in the
// quiet places, the celesta; and a downbeat that comes and goes with the arc: a soft kick (the taiko where there are
// drums), brushes on two and four, a warm sub under the chords.
import { rng, hashStr } from "./theory.js";
import { clamp } from "../../helpers.js";

export const TONIC = 62; // D4

/** Five-note modes, semitones over the tonic; all keep the tonic and (but iwato) the fifth. */
export const MODES = {
  yo: [0, 2, 5, 7, 9], // open and bright: day, meadows, festivals
  minyo: [0, 3, 5, 7, 10], // folk song: castles, the dunes
  kumoi: [0, 2, 3, 7, 9], // water and sky: lakes, reefs, peaks
  in: [0, 1, 5, 7, 8], // dusk and night: the moon, the ruins, the mire
  hira: [0, 2, 3, 7, 8], // drawn steel: forges, duels, combat
  iwato: [0, 1, 5, 6, 10], // the void
};

/** Scale degree (any integer; 5 = the octave) to MIDI in a mode, from a base note. */
export function deg(mode, d, base = TONIC) {
  const m = MODES[mode] ?? MODES.yo;
  const o = Math.floor(d / 5);
  return base + 12 * o + m[((d % 5) + 5) % 5];
}

/** The leitmotifs: [degree, beats]. "breath" is the game's own theme, the tie through every place. */
export const MOTIFS = {
  breath: [[3, 1.5], [4, 0.5], [3, 1], [1, 1], [2, 2], [0, 3]],
  path: [[0, 1], [1, 1], [2, 2], [1, 1], [3, 3]],
  leaf: [[5, 0.5], [4, 0.5], [3, 1], [2, 0.5], [1, 0.5], [0, 2]],
  call: [[0, 2], [3, 3], [2, 1], [3, 4]],
  home: [[2, 1], [1, 1], [1, 0.5], [0, 2.5]],
};
export const MOTIF_NAMES = Object.keys(MOTIFS);

// A mood: its mode (night and fight override it unless set), tempo range, who leads, how busy (density), how much
// silence (ma), the beds (water, wind 0..1), the temple bell's chance per phrase, the taiko's base level, how much of
// the orchestra it wants (orch, where its arc settles), how strong its downbeat (pulse) and the celesta's chance (cel);
// and the world round it (engine/zen.js plays that with the game's sounds): birds by day and an owl by night (0..1).
const mood = (mode, bpm, lead, o = {}) => ({ mode, bpm, lead, density: 0.5, ma: 1, water: 0.3, wind: 0.2, bell: 0.3, taiko: 0, reg: 0, orch: 0.5, pulse: 0.5, cel: 0, birds: 0.3, owl: 0, ...o });
export const MOODS = {
  garden: mood("yo", [43, 50], { koto: 5, flute: 4, shamisen: 1 }, { water: 0.6, bell: 0.35, tok: 0.18, orch: 0.45, pulse: 0.65 }),
  castle: mood("minyo", [46, 53], { koto: 5, shamisen: 3, flute: 2 }, { taiko: 0.3, wind: 0.25, orch: 0.6, pulse: 0.6 }),
  meadow: mood("yo", [47, 55], { flute: 5, koto: 5 }, { wind: 0.5, water: 0.2, bell: 0.2, orch: 0.55, pulse: 0.65 }),
  stone: mood("hira", [49, 56], { shamisen: 5, koto: 3, flute: 2 }, { taiko: 0.45, wind: 0.3, water: 0.1, pulse: 0.65 }),
  dojo: mood("hira", [53, 64], { shamisen: 6, koto: 3, flute: 1 }, { taiko: 0.7, density: 0.75, ma: 0.6, water: 0, wind: 0.2, bell: 0.15, orch: 0.6, pulse: 0.8 }),
  teahouse: mood("yo", [44, 50], { koto: 7, flute: 2, shamisen: 1 }, { density: 0.5, water: 0.3, bell: 0.2, tok: 0.12, orch: 0.35, pulse: 0.45 }),
  moonlit: mood("in", [38, 44], { flute: 6, koto: 4 }, { wind: 0.3, water: 0.2, bell: 0.45, ma: 1.3, pulse: 0.35, cel: 0.35 }),
  festival: mood("yo", [55, 64], { shamisen: 4, koto: 4, flute: 2 }, { taiko: 0.5, density: 0.75, ma: 0.7, water: 0.1, orch: 0.6, pulse: 0.8 }),
  lake: mood("kumoi", [41, 47], { koto: 5, flute: 5 }, { water: 0.9, wind: 0.2, tok: 0.08, pulse: 0.45, cel: 0.25 }),
  bamboo: mood("kumoi", [41, 47], { flute: 7, koto: 3 }, { wind: 0.6, water: 0.3, ma: 1.2, orch: 0.4, pulse: 0.4 }),
  dunes: mood("minyo", [44, 50], { flute: 5, shamisen: 3, koto: 2 }, { wind: 0.8, water: 0, orch: 0.55, pulse: 0.55 }),
  peaks: mood("kumoi", [43, 49], { flute: 6, koto: 2, shamisen: 2 }, { wind: 0.9, water: 0, taiko: 0.35, reg: 12, orch: 0.65, pulse: 0.45 }),
  reef: mood("kumoi", [41, 47], { koto: 6, flute: 4 }, { water: 0.9, wind: 0.1, cel: 0.2 }),
  ruins: mood("in", [40, 46], { flute: 5, koto: 5 }, { wind: 0.4, bell: 0.4, ma: 1.2, pulse: 0.35 }),
  mire: mood("in", [38, 44], { flute: 4, koto: 6 }, { water: 0.4, ma: 1.2, orch: 0.4, pulse: 0.35 }),
  void: mood("iwato", [35, 41], { flute: 5, koto: 5 }, { wind: 0.5, water: 0, bell: 0.6, ma: 1.5, night: "iwato", fight: "iwato", orch: 0.35, pulse: 0.15, cel: 0.3 }),
  cave: mood("in", [38, 44], { koto: 6, flute: 4 }, { water: 0.5, wind: 0.1, bell: 0.3, drip: 0.5, ma: 1.3, orch: 0.35, pulse: 0.3, cel: 0.15 }),
  snow: mood("yo", [44, 50], { flute: 5, koto: 5 }, { wind: 0.7, water: 0, bell: 0.25, reg: 12, orch: 0.55, pulse: 0.4, cel: 0.4, birds: 0.1 }),
  // the games' own (owner, 2026-12-06: "music … in all of the games"): the Colosseum's arena drums, Send Racing's driving
  // downtempo, the stadiums' (their crowds are the sports pages' own), the bowling lanes, and Send Golf's calm green
  colosseum: mood("hira", [56, 64], { shamisen: 6, koto: 3, flute: 1 }, { taiko: 0.75, density: 0.7, ma: 0.6, water: 0, wind: 0.2, bell: 0.15, orch: 0.7, pulse: 0.9, birds: 0 }),
  circuit: mood("minyo", [60, 64], { shamisen: 5, koto: 4, flute: 1 }, { density: 0.65, ma: 0.6, water: 0, wind: 0.3, bell: 0.1, orch: 0.65, pulse: 1, birds: 0 }),
  stadium: mood("yo", [54, 60], { koto: 4, shamisen: 4, flute: 2 }, { taiko: 0.3, density: 0.6, ma: 0.8, water: 0, wind: 0.15, bell: 0.15, orch: 0.6, pulse: 0.75, birds: 0.1 }),
  lanes: mood("minyo", [50, 56], { koto: 5, shamisen: 4, flute: 1 }, { density: 0.55, ma: 0.9, water: 0, wind: 0, bell: 0.1, orch: 0.45, pulse: 0.8, birds: 0 }),
  green: mood("yo", [42, 48], { flute: 5, koto: 5 }, { water: 0.3, wind: 0.4, bell: 0.2, orch: 0.4, pulse: 0.35, birds: 0.9 }),
};
for (const [k, b] of Object.entries({ garden: 0.6, meadow: 0.8, teahouse: 0.4, bamboo: 0.6, lake: 0.5, castle: 0.3, festival: 0.2, stone: 0.2, dunes: 0.1, peaks: 0.15 })) MOODS[k].birds = b;
for (const k of ["dojo", "moonlit", "ruins", "mire", "void", "cave", "reef"]) MOODS[k].birds = 0;
for (const [k, o] of Object.entries({ moonlit: 0.5, ruins: 0.4, bamboo: 0.3, mire: 0.4, garden: 0.2 })) MOODS[k].owl = o;
for (const m of [MOODS.moonlit, MOODS.ruins, MOODS.mire, MOODS.cave]) m.night = "in";
export const MOOD_NAMES = Object.keys(MOODS);

// The chakra journey: the traditional notes (C for the root … B for the crown), the binaural beat for each (Hz), and
// how long each lasts. The score's tonic is the chakra's note between G3 and F4; the drone sits an octave under it.
export const CHAKRAS = [
  { name: "root", pc: 0, beat: 4 },
  { name: "sacral", pc: 2, beat: 4.5 },
  { name: "solar plexus", pc: 4, beat: 5.5 },
  { name: "heart", pc: 5, beat: 6 },
  { name: "throat", pc: 7, beat: 6.5 },
  { name: "third eye", pc: 9, beat: 7 },
  { name: "crown", pc: 11, beat: 7.83 },
];
const STAGE = 240; // seconds per chakra (the crown holds one and a half)
const JOURNEY = STAGE * 7.5;
const tonicOf = (c) => 55 + ((((c.pc - 7) % 12) + 12) % 12); // G3 55 … F#4 66
/** Where the journey is `secs` in: { i, chakra, tonic }. */
export function chakraAt(secs) {
  const t = ((secs % JOURNEY) + JOURNEY) % JOURNEY;
  const i = Math.min(6, Math.floor(t / STAGE));
  return { i, chakra: CHAKRAS[i], tonic: tonicOf(CHAKRAS[i]) };
}

// --- the orchestra's harmony and the binaural ground ----------------------------------------------------------------

const pcOf = (m) => ((m % 12) + 12) % 12;
const ic = (a, b) => Math.min(pcOf(a - b), pcOf(b - a));
/**
 * The chords each mode allows (semitones over the tonic): three of its notes with no semitone or tritone between any
 * two of them or the tonic, so the strings never rub against their ground (the tonic, under everything).
 */
export const CHORDS = Object.fromEntries(
  Object.entries(MODES).map(([name, m]) => {
    const out = [];
    for (let i = 0; i < 5; i++)
      for (let j = i + 1; j < 5; j++)
        for (let k = j + 1; k < 5; k++) {
          const c = [m[i], m[j], m[k]];
          if ([0, ...c].every((a, x, all) => all.every((b, y) => y <= x || (ic(a, b) !== 1 && ic(a, b) !== 6)))) out.push(c);
        }
    return [name, out];
  }),
);
const hasThird = (c) => c.some((a) => c.some((b) => ic(a, b) === 3 || ic(a, b) === 4));
/** A chord's root: the note with the most of its fifth and third above it in the chord (the tonic, if it ties). */
export const rootOf = (c) => {
  let best = c[0];
  let most = -1;
  for (const p of c) {
    const n = [7, 3, 4].filter((x) => c.includes(pcOf(p + x))).length + (p === 0 ? 0.5 : 0);
    if (n > most) (most = n), (best = p);
  }
  return best;
};

/** Where the strings may sit: a fifth under the tonic up to a tenth over it, so never on the ground (T − 12). */
export const PAD_LO = -7;
export const PAD_HI = 10;
/**
 * The strings' notes for a chord (semitones over the tonic T): four (three when the range holds no more), every chord
 * note sounding, no two voices closer than a whole tone (nor a third at the bottom), each moving as little as it can
 * from `prev`.
 */
export function voicing(pcs, T, prev, r) {
  const tones = [];
  for (let m = T + PAD_LO; m <= T + PAD_HI; m++) if (pcs.includes(pcOf(m - T))) tones.push(m);
  const want = Math.min(4, tones.length);
  let best = null;
  let bestCost = Infinity;
  const pick = [];
  const rec = (i) => {
    if (pick.length === want) {
      if (!pcs.every((p) => pick.some((m) => pcOf(m - T) === p))) return;
      let cost = 0;
      if (prev?.length) for (let k = 0; k < want; k++) cost += Math.abs(pick[k] - prev[Math.min(k, prev.length - 1)]);
      else cost = Math.abs(pick.reduce((s, m) => s + m, 0) / want - (T + 2)) * 2;
      cost += (pick[want - 1] - pick[0] < 9 ? 3 : 0) + (want > 1 && pick[1] - pick[0] < 3 ? 2 : 0) + (r ? r.next() * 1.5 : 0); // open, not muddy at the bottom
      if (cost < bestCost) (bestCost = cost), (best = pick.slice());
      return;
    }
    for (let k = i; k < tones.length; k++) {
      if (pick.length && tones[k] - pick[pick.length - 1] < 2) continue;
      pick.push(tones[k]);
      rec(k + 1);
      pick.pop();
    }
  };
  rec(0);
  return best ?? tones.slice(0, want);
}

/** The strings' ground (MIDI): the tonic an octave down, where the chakra drone used to sit. */
export const groundOf = (T) => T - 12;
/**
 * The binaural pair on the ground, in Hz: the left ear `beat`/2 under the ground's pitch and the right `beat`/2 over
 * it, so the two together sound the ground itself, in tune with the key, and beat `beat` times a second between the
 * ears. Off, both ears hear the ground (the strings keep their low note; nothing switches in or out).
 */
export function binaural(ground, beat, on = true) {
  const f = 440 * Math.pow(2, (ground - 69) / 12);
  const h = on ? beat / 2 : 0;
  return [f - h, f + h];
}

// Every name the game plays (the old soundtrack's themes, Universe regions, realm areas, the Sendlands' regions).
const ALIAS = {
  title: "garden", forge: "stone", kingdom: "castle", valley: "meadow", battle: "dojo", shop: "teahouse", night: "moonlit", victory: "festival",
  town: "garden", frontier: "dunes", sendlings: "festival", moon: "moonlit", holomoon: "moonlit", sea: "lake", ski: "snow", hub: "garden",
  citadel: "castle", whisperwood: "bamboo", lakes: "lake", meadows: "meadow", hashrock: "stone", gorge: "dojo", spires: "stone",
  wood: "bamboo", hills: "stone", // the Sendlands' catalogue music names (land mode)
  fields: "meadow", woods: "bamboo", docks: "lake", city: "castle", workshop: "teahouse", arena: "colosseum", stands: "colosseum", clubhouse: "teahouse", monsterlair: "cave",
  // the games' pages (routes.js words): the sports, Send Racing, Send Skiing, Send Surfing, Send Climbing, Send Golf
  racing: "circuit", skiing: "snow", surfing: "reef", climbing: "stone", soccer: "stadium", hockey: "stadium", tennis: "stadium", volley: "stadium", volleyball: "stadium", hoops: "stadium", basketball: "stadium",
  slugger: "stadium", baseball: "stadium", football: "stadium", bowling: "lanes", golf: "green", launch: "garden", worlds: "garden",
  royale: "dojo", // Send Royale (js/meta/land/royale.js)
  skate: "festival", // the Send Skate Park (js/meta/land/skate.js)
};
/** A mood name for anything the game passes (unknown names are the garden). */
export const moodOf = (name) => (MOODS[name] ? name : ALIAS[name] ?? "garden");
/** A place the score knows (a Sendlands region, a realm area) wins over the theme name it was given. */
export const moodFor = (name, place) => (place && (MOODS[place] || ALIAS[place]) ? moodOf(place) : moodOf(name));

// --- interactions -> gestures ------------------------------------------------------------------------------------

// The game's sound names (sfx.js, its palette, meta/sounds.js and the realm's sfx.js) by the gesture they get. Sounds
// that run continuously (engines, footsteps, typing) get none; hits only raise the combat heat.
const KIND = {
  touch: "tap select click tab toggle menu blip boop pop tile hodlPress shutter jump doubleJump bump quack meow squeak purr lock unlock",
  open: "open notify toast reveal door portal warp presentOpen partyNews encounterOpen",
  close: "close back clamShut cloudHush flyOff zipOff",
  gather: "coin coins gem purse harvest pour found bling star skyStar partyCatch ringNew caught vend save chest purchase gift-burst secret shard",
  build: "hammer stamp mill plant cut swap tossBuild",
  triumph: "levelup achievement powerup success streak rare ringWin skiSend cashout spRoar",
  rush: "launch boost blast nitro flyOn whoosh padGo skiGo zipOn dive dashWater squidJet skiTrick fly dash",
  doubt: "error error-soft spGroan spBoo notReady ringLost derp sad faint lowAir outOfAir spill bonk crash",
  alarm: "alarm alert encounter battle thunder raid",
  water: "splash bubble whale dolphin scuba",
  region: "region gong",
  quest: "quest quest-complete",
  strike: "hit hitBig hitWeak crit sword block ko kick ouch zap boom swing heavy hurt pound slam parry tell",
};
const KIND_OF = {};
for (const [k, names] of Object.entries(KIND)) for (const n of names.split(" ")) KIND_OF[n] = k;
/** Which gesture a sound name gets (null: none). */
export const kindOf = (name) => KIND_OF[name] ?? null;
/** The old soundtrack's stings, by gesture. */
export const STING_KIND = { levelup: "triumph", achievement: "triumph", chapter: "chapter", build: "build", victory: "victory", defeat: "defeat", chest: "gather", rocket: "rush", raid: "alarm", quest: "quest" };
/** The shortest gap between two gestures of a kind, ms. */
export const GESTURE_GAP = { touch: 180, open: 260, close: 260, gather: 260, build: 300, triumph: 900, rush: 350, doubt: 300, alarm: 2500, water: 600, region: 3000, quest: 1500, chapter: 3000, victory: 3000, defeat: 3000 };

// --- the composer ------------------------------------------------------------------------------------------------

const BEATS_KOTO = { 0.5: 1, 1: 3, 1.5: 2, 2: 3, 3: 2 };
const BEATS_FLUTE = { 1: 1, 2: 3, 3: 3, 4: 3 };
const STEP = { "-1": 3, 1: 3, "-2": 1.2, 2: 1.2, 0: 0.6, 3: 0.4, "-3": 0.4 };

export class ZenComposer {
  constructor({ seed = 1, mood: name = "garden", place = "" } = {}) {
    this.seed = seed >>> 0;
    this.tonic = TONIC; // the chakra journey moves it (engine/zen.js)
    this.r = rng(this.seed);
    this.intensity = 0;
    this.daylight = 1;
    this.depth = 0;
    this.phrases = 0;
    this.sinceBreath = 0;
    this.breathDue = 3 + this.r.int(4);
    this.drift = this.r.next();
    this.walk = this.r.int(5);
    this.lastMotif = null;
    this.beat = CHAKRAS[0].beat; // the binaural beat between the ears, Hz (engine/zen.js sets it with the tonic)
    this.arc = 0.2; // how much of the orchestra and the downbeat is in (0..1): it starts sparse and wanders
    this.voices = null; // the strings' last chord, as notes
    this.chordAt = -1;
    this.chordMode = "";
    this.chords = [];
    this.setMood(name, place);
  }

  setMood(name, place = "") {
    this.mood = moodFor(name, place);
    this.place = place || name || "";
    // each place colours its mood a little its own way: who leads and how high, the same every visit
    const pr = rng(hashStr(`${this.mood}:${this.place}`));
    const M = MOODS[this.mood];
    this.lead = Object.fromEntries(Object.entries(M.lead).map(([k, w]) => [k, w * (0.7 + 0.6 * pr.next())]));
    this.lift = 0; // (was an octave up for some places: kept low and soft now)
  }

  get M() {
    return MOODS[this.mood];
  }
  get heat() {
    return clamp(this.intensity / 2, 0, 1);
  }
  get mode() {
    const M = this.M;
    if (this.heat > 0.55) return M.fight ?? "hira";
    if (this.daylight < 0.35) return M.night ?? { yo: "kumoi", minyo: "in", kumoi: "in" }[M.mode] ?? M.mode;
    return M.mode;
  }
  get bpm() {
    const [lo, hi] = this.M.bpm;
    return (lo + (hi - lo) * this.drift) * (1 + 0.2 * this.heat) * (this.daylight < 0.35 ? 0.92 : 1);
  }

  /**
   * The next phrase: { secs, kind, mode, bpm, motif, tonic, arc, groove, events }. Event times are seconds from the
   * phrase start; secs includes the silence after it and fills whole bars of four beats (the downbeat runs on). Events:
   * { t, inst, midi, vel, dur, pan, bend?, notes?, chord? } — a flute or woodwind line is one event with notes:
   * [{ t, midi, dur, vel }] (one breath, one voice); the strings ("pad") and the horns hold a chord: [midi…], and the
   * strings carry their ground and the binaural beat on it ({ ground, beat, swell }).
   */
  phrase() {
    const r = this.r;
    const M = this.M;
    const heat = this.heat;
    this.drift = clamp(this.drift + r.range(-0.18, 0.18), 0, 1);
    const mode = this.mode;
    const bpm = this.bpm;
    const beat = 60 / bpm;
    const ev = [];
    this.phrases++;
    this.sinceBreath++;

    const w = {
      motif: 0.26 + 0.15 * this.depth + (this.sinceBreath >= this.breathDue ? 0.5 : 0),
      wander: 0.3,
      arp: 0.1 + 0.06 * (this.lead.koto ? 1 : 0),
      duet: (this.lead.flute ? 0.18 : 0.06) * (1 + this.depth),
      still: 0.2 * (1 - heat) * M.ma,
      drive: heat > 0.45 ? 0.35 + heat : 0,
    };
    const kind = r.weighted(w);
    let motif = null;
    let len = 0; // beats of music

    const leadInst = () => r.weighted(heat > 0.5 ? { ...this.lead, shamisen: (this.lead.shamisen ?? 0) + 4 * heat, flute: (this.lead.flute ?? 0) * (1 - heat * 0.6) } : this.lead);
    const T = this.tonic;
    const baseOf = (inst) => T + (inst === "koto" ? this.lift : 0) + Math.min(M.reg, 0); // the flute too: its low, breathy register

    if (kind === "motif" || kind === "duet") {
      motif = this.pickMotif();
      const inst = kind === "duet" ? "flute" : leadInst();
      const notes = this.vary(MOTIFS[motif], inst);
      len = this.write(ev, inst, notes, 0, beat, mode, baseOf(inst));
      if (kind === "duet") {
        // the koto answers: the motif's head, moved along the scale, after a breath
        const ans = this.vary(MOTIFS[motif].slice(0, 3 + r.int(2)), "koto").map(([d, b]) => [Math.min(6, d + r.pick([1, 2, -1])), b]);
        const at = len * (r.chance(0.5) ? 0.6 : 1) + r.pick([0.5, 1, 1.5]);
        len = Math.max(len, at + this.write(ev, "koto", ans, at, beat, mode, baseOf("koto")));
      }
    } else if (kind === "wander") {
      const inst = leadInst();
      len = this.write(ev, inst, this.wander(inst, 3 + r.int(3 + Math.round(M.density * 2))), 0, beat, mode, baseOf(inst));
    } else if (kind === "arp") {
      len = this.arp(ev, beat, mode, baseOf("koto"));
    } else if (kind === "drive") {
      len = this.drive(ev, beat, mode);
    } else {
      len = 4 + r.int(5);
      if (r.chance(0.6)) ev.push({ t: r.range(0.5, 2) * beat, inst: "koto", midi: deg(mode, r.pick([3, 5, 6]), T), vel: 0.25, dur: 4 * beat, pan: r.range(-0.5, 0.5), harmonic: true });
    }

    // the silence after it (ma), then the phrase rounded up to whole bars, so the downbeat runs on through it
    const ma = (kind === "drive" ? r.range(0.5, 1.5) : r.range(3, 7)) * M.ma * (1 - 0.5 * heat) * (0.8 + 0.4 * (1 - this.daylight));
    const bars = Math.max(1, Math.ceil((len + ma) / 4 - 0.05));
    this.arc = clamp(this.arc + 0.25 * (M.orch - this.arc) + r.range(-0.17, 0.19) + 0.2 * heat, 0, 1);
    this.orchestra(ev, kind, len, bars, beat, mode);

    // under it: a low string on the chord's root (never the ground's own note), the temple bell, the taiko, the garden
    if (kind !== "still" && r.chance(0.55)) ev.push({ t: 0, inst: "bass", midi: T - 12 + (rootOf(this.chords[0].pcs) || (MODES[mode].includes(7) ? 7 : 12)), vel: 0.45 + 0.15 * heat, dur: Math.min(len, 6) * beat, pan: 0 });
    let bi;
    if (r.chance((kind === "still" ? 0.9 : M.bell) * (1 - heat * 0.5))) ev.push({ t: r.chance(0.7) ? 0 : len * beat * 0.5, inst: (bi = r.chance(0.65) ? "bell" : "rin"), midi: deg(mode, r.chance(0.8) ? 0 : 3, bi === "bell" ? T - 12 : T), vel: 0.5 + r.range(0, 0.3), dur: 7, pan: r.range(-0.3, 0.3) });
    const tk = M.taiko + heat * 0.9;
    const taiko = kind === "drive" || tk > 0.6;
    if (kind !== "drive" && taiko) this.taiko(ev, len, beat, tk);
    const groove = this.groove(ev, kind, bars, beat, taiko);
    if (M.tok && r.chance(M.tok * (1 - heat))) ev.push({ t: r.range(0.3, 0.9) * len * beat, inst: "tok", midi: 0, vel: 0.6, dur: 0.4, pan: r.range(-0.7, 0.7) });
    if (M.drip && r.chance(M.drip)) for (let i = 0, n = 1 + r.int(3); i < n; i++) ev.push({ t: r.range(0, len * beat), inst: "drip", midi: deg(mode, 2 + r.int(4), T), vel: 0.35, dur: 0.2, pan: r.range(-0.8, 0.8) });

    if (motif === "breath") {
      this.sinceBreath = 0;
      this.breathDue = 3 + r.int(5);
    }
    ev.sort((a, b) => a.t - b.t);
    return { secs: bars * 4 * beat, kind, mode, bpm, motif, tonic: T, arc: +this.arc.toFixed(2), groove, events: ev };
  }

  /**
   * The orchestra under a phrase, in its mode: the strings' chords (a new one every two bars, every bar in a fight),
   * each swelling and settling, their ground the tonic an octave down; the horns swelling in under them as the arc
   * rises; harp rolls at the changes; a woodwind line answering the garden; and in the quiet places, the celesta.
   */
  orchestra(ev, kind, len, bars, beat, mode) {
    const r = this.r;
    const M = this.M;
    const T = this.tonic;
    const heat = this.heat;
    const arc = this.arc;
    const end = bars * 4 * beat;
    const step = heat > 0.55 ? 1 : 2;
    this.chords = [];
    let harp = r.chance((0.25 + 0.4 * arc) * (1 - 0.6 * heat)); // one harp roll at most, at one of the changes
    for (let b = 0; b < bars; b += step) {
      const pcs = this.nextChord(mode, b === 0 && (kind === "still" || this.lastMotif === "home" || this.lastMotif === "breath"));
      const v = (this.voices = voicing(pcs, T, this.voices, r));
      const t = b * 4 * beat;
      const dur = Math.min(step, bars - b) * 4 * beat;
      this.chords.push({ t, dur, pcs, v });
      ev.push({ t, inst: "pad", midi: v[0], chord: v, vel: clamp(0.3 + 0.45 * arc + 0.15 * heat + r.range(-0.05, 0.05), 0.2, 0.95), dur, pan: 0, ground: groundOf(T), beat: this.beat, swell: r.range(0.25, 0.85) });
      if (r.chance(clamp((arc - 0.4) * 1.1 + heat * 0.45, 0, 0.8))) {
        // the horns: two of the chord's lower notes a third to a sixth apart (or one), swelling in from nothing
        let pair = [v[0]];
        for (let i = 0; i < v.length && pair.length < 2; i++) for (let k = i + 1; k < v.length; k++) if (v[k] - v[i] >= 3 && v[k] - v[i] <= 9) { pair = [v[i], v[k]]; break; }
        const at = t + r.pick([0, 0, 1, 2]) * beat;
        ev.push({ t: at, inst: "horn", midi: pair[0], chord: pair, vel: clamp(0.35 + 0.35 * arc + 0.2 * heat, 0, 1), dur: Math.min(end - at, dur * r.range(0.7, 1)), pan: r.range(-0.15, 0.15) });
      }
      if (harp && (b + step >= bars || r.chance(0.5))) {
        harp = false;
        // the harp: the chord rolled upward, softly
        const notes = v[1] + 12 <= 86 ? v.concat(v[1] + 12) : v;
        const at = t + r.pick([0, 0.5, 1]) * beat;
        const roll = r.pick([0.13, 0.17, 0.22]);
        notes.forEach((m, i) => ev.push({ t: at + i * roll, inst: "harp", midi: m, vel: 0.3 + r.range(0, 0.12) - 0.02 * i, dur: 3, pan: -0.35 + 0.15 * i }));
      }
    }
    if (kind !== "drive" && kind !== "duet" && r.chance(0.12 + 0.4 * arc)) this.reed(ev, kind, len, bars, beat, mode);
    if (r.chance(M.cel * (this.daylight < 0.35 ? 1.4 : 1) * (1 - heat))) {
      // the celesta: a few chord notes, high and soft, in the silence after the garden's phrase
      const pcs = this.chords[this.chords.length - 1].pcs;
      const top = [];
      for (let m = T + 12; m <= Math.min(86, T + 19); m++) if (pcs.includes(pcOf(m - T))) top.push(m);
      let at = (len + r.range(0.5, 2)) * beat;
      for (let i = 0, n = 2 + r.int(3); i < n && at < end - 0.5 && top.length; i++, at += r.pick([1, 1.5]) * beat) ev.push({ t: at, inst: "celesta", midi: r.pick(top), vel: 0.25 + r.range(0, 0.15), dur: 2.4, pan: r.range(-0.5, 0.5) });
    }
  }

  /** The strings' next chord: mostly a new one, a home one (with the tonic) to begin a still or homeward phrase. */
  nextChord(mode, home) {
    const r = this.r;
    const list = CHORDS[mode];
    const w = {};
    list.forEach((c, i) => {
      w[i] = (1 + (hasThird(c) ? 1 : 0) + (c.includes(0) ? 0.6 : 0) + (home && c.includes(0) ? 4 : 0)) * (i === this.chordAt && mode === this.chordMode ? 0.25 : 1);
    });
    this.chordAt = Number(r.weighted(w));
    this.chordMode = mode;
    return list[this.chordAt];
  }

  /** The chord sounding `t` seconds into this phrase. */
  chordOf(t) {
    let c = this.chords[0];
    for (const x of this.chords) if (x.t <= t + 1e-6) c = x;
    return c;
  }

  /** A woodwind line (a clarinet's low, soft register): long notes walking the mode, from a chord note to a chord note. */
  reed(ev, kind, len, bars, beat, mode) {
    const r = this.r;
    const T = this.tonic;
    const start = kind === "still" ? r.pick([1, 2]) : Math.max(1, Math.round(len * r.pick([0.4, 0.6]) * 2) / 2);
    const stop = Math.min(len + 3, bars * 4 - 3);
    if (stop - start < 3) return;
    const near = (t, d) => {
      // the chord note nearest degree d at time t (as a degree)
      const pcs = this.chordOf(t).pcs;
      let best = d;
      for (let k = 0; k < 6; k++) for (const x of [d - k, d + k]) if (x >= -3 && x <= 4 && pcs.includes(pcOf(deg(mode, x, T) - T))) return x;
      return best;
    };
    let d = near(start * beat, r.pick([0, 1, 2, 3]));
    const line = [];
    let b = start;
    while (b < stop) {
      let len1 = Number(r.weighted({ 1.5: 1, 2: 3, 3: 2, 4: 1.5 }));
      if (b + len1 > stop) len1 = stop - b;
      if (len1 < 1) break;
      line.push({ t: (b - start) * beat, midi: deg(mode, d, T), dur: len1 * beat, vel: 0.5 + r.range(0, 0.25) });
      b += len1;
      d = clamp(d + Number(r.weighted({ "-1": 3, 1: 3, "-2": 1, 2: 1, 0: 0.4 })), -3, 4);
    }
    if (line.length < 2) return;
    const last = line[line.length - 1];
    const ld = near(start * beat + last.t, d);
    last.midi = deg(mode, ld, T);
    ev.push({ t: start * beat, inst: "reed", midi: line[0].midi, vel: 0.6, dur: (b - start) * beat, pan: r.pick([-1, 1]) * r.range(0.15, 0.35), notes: line });
  }

  /**
   * The downbeat, over the whole phrase and its silence: how strong comes from the mood and the arc (none, a
   * heartbeat, or the groove), and now and then it drops out. A soft kick on the one (the taiko where there are drums)
   * and sometimes a ghost later in the bar; brushes on two and four with a few soft off-beat strokes; a warm sub on
   * each chord's root two octaves down, touched again on the bar lines. Returns the level it played.
   */
  groove(ev, kind, bars, beat, taken) {
    const r = this.r;
    const M = this.M;
    const T = this.tonic;
    const heat = this.heat;
    let g = M.pulse * (0.3 + 0.7 * this.arc) * (this.daylight < 0.35 ? 0.75 : 1);
    if (kind === "still") g *= 0.55;
    if (r.chance(0.1)) g *= 0.35; // a breakdown
    const beatOn = g >= 0.16 && !taken;
    const full = g >= 0.34 && heat < 0.55;
    // the sub (never on the ground's own note: it would beat against the binaural pair)
    for (const c of this.chords) {
      const root = rootOf(c.pcs);
      const midi = T - 24 + root;
      ev.push({ t: c.t, inst: "sub", midi, vel: 0.45 + 0.3 * g, dur: c.dur - 0.25 * beat, pan: 0 });
      if (full) for (let b = 4; b < c.dur / beat - 0.5; b += 4) ev.push({ t: c.t + b * beat, inst: "sub", midi, vel: 0.35 + 0.3 * g, dur: c.dur - b * beat - 0.25 * beat, pan: 0 });
    }
    if (!beatOn && !full) return g < 0.16 ? "none" : "sub";
    const kick = M.taiko >= 0.3 ? "taiko" : "kick";
    let ghost = r.pick([null, 2.5, 1.5]);
    for (let bar = 0; bar < bars; bar++) {
      const b0 = bar * 4;
      const fill = bar === bars - 1 && bars > 1 && full && r.chance(0.3);
      if (beatOn && (g >= 0.25 || bar % 2 === 0)) ev.push({ t: b0 * beat, inst: kick, midi: 0, vel: (kick === "taiko" ? 0.35 : 0.55) + 0.25 * g + r.range(-0.04, 0.04), dur: 0.8, pan: 0 });
      if (!full) continue;
      if (r.chance(0.25)) ghost = r.pick([null, 2.5, 1.5, 2.5]);
      if (ghost !== null && beatOn && !fill) ev.push({ t: (b0 + ghost) * beat, inst: kick, midi: 0, vel: (kick === "taiko" ? 0.22 : 0.35) + 0.15 * g, dur: 0.6, pan: 0 });
      for (const bb of [1, 3]) if (!(fill && bb === 3) && !(bb === 3 && r.chance(0.08))) ev.push({ t: (b0 + bb) * beat + r.range(0, 0.012), inst: "brush", midi: 0, vel: 0.42 + 0.2 * g + r.range(-0.05, 0.05), dur: 0.4, pan: 0.1, accent: 1 });
      for (let s = 0.5; s < 4; s += 1) if (r.chance(0.22 * g)) ev.push({ t: (b0 + s) * beat + r.range(0, 0.015), inst: "brush", midi: 0, vel: 0.16 + r.range(0, 0.08), dur: 0.2, pan: r.range(-0.3, 0.3), accent: 0 });
      if (fill) for (let s = 3; s < 4; s += 0.25) ev.push({ t: (b0 + s) * beat, inst: "brush", midi: 0, vel: 0.12 + (s - 3) * 0.25, dur: 0.15, pan: -0.2 + (s - 3) * 0.4, accent: 0 });
    }
    return full ? "groove" : "heartbeat";
  }

  pickMotif() {
    const r = this.r;
    if (this.sinceBreath >= this.breathDue) return (this.lastMotif = "breath");
    let m;
    do m = r.weighted({ breath: 0.4, path: 1, leaf: 1, call: this.lead.flute ? 1.2 : 0.4, home: 0.8 });
    while (m === this.lastMotif && r.chance(0.8));
    return (this.lastMotif = m);
  }

  /** A motif, varied: moved along the scale, stretched, cut and continued, inverted, reversed or finished home. */
  vary(src, inst) {
    const r = this.r;
    let n = src.map(([d, b]) => [d, b]);
    const whole = r.chance(0.45 + 0.45 * this.depth);
    if (!whole && n.length > 3) n = n.slice(0, 3 + r.int(n.length - 3)).concat(this.wander(inst, 1 + r.int(3), n[n.length - 1][0]));
    if (r.chance(0.35)) {
      const s = r.pick([1, -1, 2, -2, 3]);
      n = n.map(([d, b]) => [d + s, b]);
    }
    if (r.chance(0.12)) {
      const d0 = n[0][0];
      n = n.map(([d, b]) => [d0 - (d - d0), b]);
    } else if (r.chance(0.06)) n = n.slice().reverse();
    const k = r.weighted({ 1: 5, 0.75: 1.5, 1.5: 1.5, 2: inst === "flute" ? 1 : 0.3 });
    n = n.map(([d, b]) => [d, b * Number(k)]);
    if (r.chance(0.2)) n = n.concat(MOTIFS.home.map(([d, b]) => [d, b]).slice(1));
    if (r.chance(0.2)) n = n.map(([d, b]) => [d + 5 * (n[0][0] > 4 ? -1 : 1), b]);
    return n.map(([d, b]) => [clamp(d, -3, 7), b]);
  }

  /** A melody that walks the scale (mostly steps, a few leaps) and comes to rest on the tonic or the fifth. */
  wander(inst, count, from) {
    const r = this.r;
    let d = from ?? r.pick([0, 2, 3, 4, 5]);
    const out = [];
    for (let i = 0; i < count; i++) {
      if (i || from != null) d += Number(r.weighted(STEP));
      if (d > 6) d -= 2;
      if (d < -2) d += 2;
      out.push([d, Number(r.weighted(inst === "flute" ? BEATS_FLUTE : BEATS_KOTO))]);
    }
    if (r.chance(0.7)) out.push([r.pick([0, 3, 5]), inst === "flute" ? r.pick([3, 4]) : r.pick([2, 3])]);
    return out;
  }

  /** Writes [degree, beats] notes for an instrument; returns their length in beats. */
  write(ev, inst, notes, at, beat, mode, base) {
    const r = this.r;
    const pan = inst === "flute" ? r.range(-0.2, 0.2) : r.range(-0.45, 0.45);
    let b = 0;
    if (inst === "flute") {
      const line = [];
      for (const [d, len] of notes) {
        line.push({ t: b * beat, midi: deg(mode, d, base), dur: len * beat, vel: 0.6 + r.range(-0.1, 0.25) });
        b += len;
      }
      ev.push({ t: at * beat, inst, midi: line[0].midi, vel: 0.7, dur: b * beat, pan, notes: line });
      return b;
    }
    for (const [d, len] of notes) {
      const midi = deg(mode, d, base);
      const e = { t: (at + b) * beat + r.range(0, 0.02), inst, midi, vel: (inst === "shamisen" ? 0.6 : 0.55) + r.range(-0.12, 0.2), dur: Math.max(0.3, len * beat), pan };
      if (inst === "koto" && len >= 1.5 && r.chance(0.25)) {
        const up = deg(mode, d + 1, base) - midi;
        if (up <= 2) e.bend = up; // oshide: press the string behind the bridge up to the next note
      }
      if (inst === "koto" && b > 0 && r.chance(0.12)) ev.push({ t: e.t - 0.07, inst, midi: deg(mode, d + 1, base), vel: e.vel * 0.5, dur: 0.15, pan });
      ev.push(e);
      b += len;
    }
    return b;
  }

  /** Koto broken chords and the odd glissando, over a low string. */
  arp(ev, beat, mode, base) {
    const r = this.r;
    const shapes = [[0, 2, 3, 5], [0, 3, 4, 5], [-1, 1, 3, 4], [1, 3, 5, 6], [0, 1, 3, 5]];
    const bars = 2 + r.int(2);
    const pan = r.range(-0.4, 0.4);
    let b = 0;
    for (let i = 0; i < bars; i++) {
      const s = r.pick(shapes);
      const up = r.chance(0.7);
      const order = up ? s : s.slice().reverse();
      const step = r.pick([1, 1, 1.5]);
      for (const d of order) {
        ev.push({ t: b * beat, inst: "koto", midi: deg(mode, d, base), vel: 0.42 + r.range(0, 0.18), dur: 2 * beat, pan });
        b += step;
      }
      if (r.chance(0.1)) {
        // a slow glissando across the strings (sararin)
        const top = 4 + r.int(3);
        for (let k = 0; k < 6; k++) ev.push({ t: b * beat + k * 0.1, inst: "koto", midi: deg(mode, top - 5 + k, base), vel: 0.26 + k * 0.03, dur: 1.2, pan: pan + (k - 3) * 0.06 });
        b += 1;
      }
      b += r.pick([0, 1, 2]);
    }
    return b;
  }

  /** Combat: a shamisen ostinato that changes on every pass, taiko under it, a long flute cry over it. */
  drive(ev, beat, mode) {
    const r = this.r;
    const cell = Array.from({ length: 4 }, () => r.pick([0, 0, 1, 2, 3, -1]));
    const reps = 2 + r.int(3);
    let b = 0;
    for (let k = 0; k < reps; k++) {
      if (k && r.chance(0.5)) cell[r.int(4)] = r.pick([0, 1, 2, 3, 4, -1]);
      for (let i = 0; i < 4; i++) {
        if (i === 3 && r.chance(0.25)) continue;
        ev.push({ t: (b + i * 0.5) * beat, inst: "shamisen", midi: deg(mode, cell[i], this.tonic), vel: 0.42 + (i === 0 ? 0.15 : 0) + r.range(0, 0.08), dur: 0.5 * beat, pan: -0.15 });
      }
      b += 2;
    }
    if (r.chance(0.55)) ev.push({ t: 0, inst: "flute", midi: deg(mode, 5, this.tonic), vel: 0.6, dur: b * beat, pan: 0.15, notes: [{ t: 0, midi: deg(mode, r.pick([3, 5]), this.tonic), dur: b * beat * 0.6, vel: 0.65 }, { t: b * beat * 0.6, midi: deg(mode, r.pick([2, 4]), this.tonic), dur: b * beat * 0.4, vel: 0.5 }] });
    this.taiko(ev, b, beat, 0.6 + this.heat);
    return b;
  }

  /** Taiko under a phrase: the big drum on the strong beats, more (and the small shime) as the heat rises. */
  taiko(ev, len, beat, level) {
    const r = this.r;
    const lv = clamp(level, 0, 1.6);
    for (let b = 0; b < len; b += 0.5) {
      const strong = b % 4 === 0;
      if (strong && (lv > 0.5 || b === 0)) ev.push({ t: b * beat, inst: "taiko", midi: 0, vel: 0.45 + 0.3 * Math.min(1, lv), dur: 0.8, pan: 0 });
      else if (b % 1 === 0 && r.chance(0.18 * lv)) ev.push({ t: b * beat, inst: "taiko", midi: 0, vel: 0.3 + 0.2 * Math.min(1, lv), dur: 0.6, pan: 0 });
      else if (lv > 1 && r.chance(0.35 * (lv - 1))) ev.push({ t: b * beat, inst: "shime", midi: 0, vel: 0.3 + r.range(0, 0.15), dur: 0.15, pan: 0.25 });
    }
  }

  /** A gesture for an interaction, in the mode playing now: events with t in seconds from now. */
  gesture(kind) {
    const r = this.r;
    const mode = this.mode;
    const T = this.tonic;
    const hi = T;
    const k = (d, t, vel = 0.45, dur = 0.9, inst = "koto") => ({ t, inst, midi: deg(mode, d, hi), vel, dur, pan: r.range(-0.4, 0.4) });
    // successive touches walk the scale, so a run of clicks is a melody, never the same one
    this.walk = clamp(this.walk + Number(r.weighted({ 1: 3, "-1": 2, 2: 1, "-2": 1 })), -1, 6);
    if (this.walk >= 6 || this.walk <= -1) this.walk = r.pick([0, 2, 3]);
    const w = this.walk;
    switch (kind) {
      case "touch":
        return [k(w, 0, 0.26, 0.8)];
      case "open":
        return [k(w, 0, 0.26, 0.6), k(w + 2, 0.14, 0.28, 1.2)];
      case "close":
        return [k(w + 1, 0, 0.24, 0.5), k(w - 1, 0.14, 0.24, 1)];
      case "gather":
        return [k(w, 0, 0.28, 0.6), k(w + 1, 0.13, 0.3, 0.8), k(w + 3, 0.26, 0.32, 1.4), { t: 0.26, inst: "rin", midi: deg(mode, 0, T + 12), vel: 0.22, dur: 3, pan: 0.3 }];
      case "build":
        return [{ t: 0, inst: "wood", midi: 0, vel: 0.45, dur: 0.2, pan: -0.2 }, { t: 0.22, inst: "wood", midi: 0, vel: 0.35, dur: 0.2, pan: 0.2 }, k(r.pick([0, 3]), 0.22, 0.3, 1.2)];
      case "triumph": {
        const ev = Array.from({ length: 5 }, (_, i) => k(i - 2, i * 0.13, 0.26 + i * 0.02, 1.8));
        ev.push({ t: 0.5, inst: "bell", midi: deg(mode, 0, T - 12), vel: 0.55, dur: 6, pan: 0 }, { t: 0, inst: "taiko", midi: 0, vel: 0.3, dur: 0.8, pan: 0 });
        return ev;
      }
      case "quest":
      case "victory": {
        const ev = this.vary(MOTIFS.breath, "koto").map(([d, b], i, a) => k(d, a.slice(0, i).reduce((s, [, bb]) => s + bb, 0) * 0.3, 0.32, 1.5));
        ev.push({ t: 0, inst: "taiko", midi: 0, vel: 0.5, dur: 0.8, pan: 0 }, { t: 0.6, inst: "taiko", midi: 0, vel: 0.4, dur: 0.8, pan: 0 }, { t: 0.3, inst: "bell", midi: deg(mode, 0, T - 12), vel: 0.55, dur: 6, pan: 0 });
        return ev;
      }
      case "chapter": {
        const line = MOTIFS.call.map(([d, b], i, a) => ({ t: a.slice(0, i).reduce((s, [, bb]) => s + bb, 0) * 0.6, midi: deg(mode, d, T < 59 ? T + 12 : T), dur: b * 0.6, vel: 0.6 }));
        return [{ t: 0, inst: "bell", midi: deg(mode, 0, T - 12), vel: 0.65, dur: 8, pan: 0 }, { t: 0.4, inst: "flute", midi: line[0].midi, vel: 0.7, dur: line.reduce((s, n) => s + n.dur, 0), pan: 0.1, notes: line.map((n) => ({ ...n })) }];
      }
      case "defeat":
        return [5, 4, 3, 1, 0].map((d, i) => k(d - 5, i * 0.4, 0.32, 1.8)).concat({ t: 1.2, inst: "bell", midi: deg(mode, 0, T - 12), vel: 0.45, dur: 7, pan: 0 });
      case "rush":
        return [k(w, 0, 0.22, 0.6), k(w + 1, 0.1, 0.24, 0.6), k(w + 2, 0.2, 0.26, 1.1)];
      case "doubt":
        return [{ ...k(1, 0, 0.26, 0.6), midi: deg(mode, 1, T) }, { ...k(0, 0.2, 0.26, 1), midi: deg(mode, 0, T), bend: -1 }];
      case "alarm":
        return Array.from({ length: 4 }, (_, i) => ({ t: i * 0.22, inst: "taiko", midi: 0, vel: 0.3 + i * 0.06, dur: 0.6, pan: 0 }));
      case "water":
        return [{ t: 0, inst: "drip", midi: deg(mode, 2 + r.int(4), T), vel: 0.3, dur: 0.2, pan: r.range(-0.6, 0.6) }];
      case "region":
        return [{ t: 0, inst: "rin", midi: deg(mode, 0, T), vel: 0.35, dur: 5, pan: 0 }].concat(MOTIFS.breath.slice(0, 3).map(([d, b], i) => k(d, 0.4 + i * 0.36, 0.28, 1.6)));
      default:
        return [];
    }
  }
}
