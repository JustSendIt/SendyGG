// Send Sports' sound (owner, 2026-12-01: "the generative 3D spatial audio … with realistic sound reactions to what is
// happening in the game"). Everything is heard from where it happens (3D sound: sfx.js Space through meta/sounds.js Chip;
// the ears ride the broadcast camera, pulled to your athlete): every touch of the ball (a kick, a stick on the puck, a
// racket, a bat, a dribble), louder the harder it was hit, and each bounce; the rim, the posts, the net, the boards, the
// pins; the officials' whistles and the horns and buzzers; the players' calls (a quarterback's "hut", a mate calling
// for it, a grunt on a big serve); the stadium PA's organ; and the crowd, four beds round the stands that swell as an
// attack builds, then roar, groan, gasp and boo with what happens, with claps and chants of their own.
// Generative: every voice is built fresh with its pitch, timing and layers varied, so nothing repeats exactly. Every
// envelope rises from silence and falls back to it (game/tools/click-steps.js renders each sound here and listens).
//
//   const snd = createSportsSound({ sport, view, field, stadium: ST });
//   snd.push(snap)  each snapshot (the ball's touches and bounces)    snd.events(ev)  the match's events
//   snd.update(dt)  each frame (the crowd)                            snd.stop()
import { Chip } from "../sounds.js";
import { bed } from "../ambience.js";
import { fieldOf, fieldToWorld } from "./stadiums.js";
import { between as rand, pick } from "../../helpers.js";

const noiseBufs = new WeakMap();
function noiseBuf(ctx) {
  let b = noiseBufs.get(ctx);
  if (!b) {
    b = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    noiseBufs.set(ctx, b);
  }
  return b;
}
/** A click-free envelope on a gain: a linear rise from 0, a hold, an exponential fall, then exactly 0. Returns its end. */
function env(g, t, peak, rise, hold, fall) {
  const r = Math.max(0.006, rise), top = t + r + Math.max(0, hold), end = top + Math.max(0.02, fall);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(peak, t + r);
  if (hold > 0) g.gain.setValueAtTime(peak, top);
  g.gain.exponentialRampToValueAtTime(0.0001, end);
  g.gain.linearRampToValueAtTime(0, end + 0.006);
  return end + 0.03;
}
/** A pitched voice: an oscillator (its pitch gliding f0 → f1), through an optional band or low pass. */
function tone(ctx, out, { type = "triangle", f0, f1 = f0, at = 0, rise = 0.006, hold = 0, d = 0.1, g = 0.04, bp = 0, lp = 0, q = 1, vib = 0 }) {
  const t = ctx.currentTime + 0.005 + at, o = ctx.createOscillator(), v = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + rise + hold + d);
  let head = o;
  if (vib) {
    const l = ctx.createOscillator(), lg = ctx.createGain();
    l.frequency.value = vib;
    lg.gain.value = f0 * 0.012;
    l.connect(lg).connect(o.frequency);
    l.start(t);
    l.stop(t + rise + hold + d + 0.05);
  }
  for (const [kind, f] of [["bandpass", bp], ["lowpass", lp]]) {
    if (!f) continue;
    const fl = ctx.createBiquadFilter();
    fl.type = kind;
    fl.frequency.value = f;
    fl.Q.value = q;
    head.connect(fl);
    head = fl;
  }
  head.connect(v).connect(out);
  const end = env(v, t, g, rise, hold, d);
  o.start(t);
  o.stop(end);
}
/** Filtered noise: a slap, a swish, a rumble, a roar (its filter gliding f → f1). */
function hiss(ctx, out, { at = 0, rise = 0.006, hold = 0, d = 0.08, g = 0.03, type = "bandpass", f = 1000, f1 = f, q = 0.8 }) {
  const t = ctx.currentTime + 0.005 + at, s = ctx.createBufferSource(), fl = ctx.createBiquadFilter(), v = ctx.createGain();
  s.buffer = noiseBuf(ctx);
  s.loop = true;
  fl.type = type;
  fl.Q.value = q;
  fl.frequency.setValueAtTime(f, t);
  if (f1 !== f) fl.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + rise + hold + d);
  s.connect(fl).connect(v).connect(out);
  const end = env(v, t, g, rise, hold, d);
  s.start(t, Math.random() * 1.5);
  s.stop(end);
}
/** A pea whistle's trill: a high tone shivered by a fast flutter, inside one envelope. */
function trill(ctx, out, { at = 0, f = 2900, d = 0.3, g = 0.03 }) {
  const t = ctx.currentTime + 0.005 + at, o = ctx.createOscillator(), am = ctx.createGain(), l = ctx.createOscillator(), lg = ctx.createGain(), v = ctx.createGain();
  o.type = "sine";
  o.frequency.setValueAtTime(f, t);
  o.frequency.linearRampToValueAtTime(f * 1.03, t + d * 0.3);
  am.gain.value = 0.65;
  l.frequency.value = rand(24, 32);
  lg.gain.value = 0.35;
  l.connect(lg).connect(am.gain);
  o.connect(am).connect(v).connect(out);
  const end = env(v, t, g, 0.012, d * 0.6, d * 0.4);
  o.start(t);
  l.start(t);
  o.stop(end);
  l.stop(end);
}
// a voice's vowels: the two formants that make it ("hut", "hey", "ooh", "boo", "out")
const VOWEL = { a: [730, 1090], e: [530, 1840], u: [320, 870], o: [500, 900], ə: [600, 1250] };
function shout(ctx, out, { at = 0, vowel = "a", f0 = 200, f1 = f0, d = 0.18, g = 0.03, rise = 0.015 }) {
  const [a, b] = VOWEL[vowel];
  tone(ctx, out, { type: "sawtooth", f0, f1, at, rise, d, g, bp: a, q: 4 });
  tone(ctx, out, { type: "sawtooth", f0, f1, at, rise, d, g: g * 0.6, bp: b, q: 6 });
  hiss(ctx, out, { at, rise: 0.008, d: 0.04, g: g * 0.25, type: "highpass", f: 2500 }); // the breath of the consonant
}

// --- the sounds (Chip: heard from where they happen; every one listed for the click check) ------------------------------
const k01 = (o) => Math.max(0.15, Math.min(1, o?.k ?? 0.6));
const SOUNDS = {
  // a boot on a ball: the leather's slap over a thud, both harder with the kick
  spKick: (c, o, p) => {
    const k = k01(p);
    tone(c, o, { type: "sine", f0: rand(105, 135) + k * 30, f1: 50, d: 0.08 + k * 0.05, g: 0.05 + k * 0.08 });
    hiss(c, o, { d: 0.025 + k * 0.02, g: 0.02 + k * 0.05, type: "highpass", f: rand(1300, 1900) });
  },
  // a stick on the puck: a hard clack
  spClack: (c, o, p) => {
    const k = k01(p);
    tone(c, o, { f0: rand(1900, 2400), f1: 1500, d: 0.02 + k * 0.015, g: 0.02 + k * 0.04 });
    hiss(c, o, { d: 0.02, g: 0.015 + k * 0.035, type: "highpass", f: 2600 });
    tone(c, o, { type: "sine", f0: 220, f1: 140, d: 0.04, g: 0.01 + k * 0.02 });
  },
  // a racket on a tennis ball: the strings' pock
  spPock: (c, o, p) => {
    const k = k01(p);
    tone(c, o, { f0: rand(820, 980) + k * 120, f1: 560, d: 0.03, g: 0.03 + k * 0.05 });
    hiss(c, o, { d: 0.018, g: 0.012 + k * 0.03, type: "bandpass", f: rand(2600, 3400), q: 1.2 });
  },
  // a hand on a volleyball: a slap (a spike's is a crack)
  spSlap: (c, o, p) => {
    const k = k01(p);
    hiss(c, o, { d: 0.03 + k * 0.03, g: 0.02 + k * 0.06, type: "bandpass", f: rand(1100, 1600), q: 0.7 });
    tone(c, o, { type: "sine", f0: rand(200, 240), f1: 120, d: 0.06, g: 0.015 + k * 0.03 });
  },
  // a bat on a ball: the crack (good wood: brighter and longer), or a bunt's dull tock
  spCrack: (c, o, p) => {
    const k = k01(p);
    if (p?.bunt) return tone(c, o, { f0: 700, f1: 420, d: 0.04, g: 0.04 });
    hiss(c, o, { d: 0.03 + k * 0.03, g: 0.04 + k * 0.07, type: "highpass", f: 1800 + k * 900 });
    tone(c, o, { f0: rand(1500, 1900) + k * 300, f1: 1100, d: 0.05 + k * 0.05, g: 0.02 + k * 0.04 });
    tone(c, o, { type: "sine", f0: 320, f1: 170, d: 0.06, g: 0.03 });
  },
  // a ball into a glove: the mitt's pop
  spMitt: (c, o, p) => {
    const k = k01(p);
    hiss(c, o, { d: 0.04, g: 0.03 + k * 0.04, type: "bandpass", f: rand(700, 950), q: 0.9 });
    tone(c, o, { type: "sine", f0: 190, f1: 110, d: 0.05, g: 0.02 + k * 0.03 });
  },
  // a bat through the air: a rush that rises and is gone
  spWhoosh: (c, o, p) => {
    const k = k01(p);
    hiss(c, o, { rise: 0.06, d: 0.13, g: 0.02 + k * 0.03, type: "bandpass", f: 520 + k * 200, f1: 1500 + k * 500, q: 0.7 });
  },
  // a ball on the ground: a bounce (the court's, the turf's, the floor's)
  spBounce: (c, o, p) => {
    const k = k01(p), hi = p?.hi ?? 1;
    tone(c, o, { type: "sine", f0: rand(140, 175) * hi, f1: 80 * hi, d: 0.06 + k * 0.03, g: 0.02 + k * 0.05 });
    hiss(c, o, { d: 0.015, g: 0.008 + k * 0.015, type: "bandpass", f: 900 * hi, q: 1.4 });
  },
  // the rim: a steel clang that rings
  spRim: (c, o, p) => {
    const k = k01(p), f = rand(1150, 1350);
    tone(c, o, { f0: f, d: 0.35 + k * 0.2, g: 0.02 + k * 0.03 });
    tone(c, o, { type: "sine", f0: f * 1.52, d: 0.25, g: 0.012 + k * 0.015 });
    tone(c, o, { type: "sine", f0: f * 2.31, d: 0.15, g: 0.008 });
    hiss(c, o, { d: 0.02, g: 0.02, type: "highpass", f: 3000 });
  },
  // the post or the crossbar: a lower ping
  spPost: (c, o) => {
    const f = rand(620, 760);
    tone(c, o, { f0: f, d: 0.6, g: 0.04 });
    tone(c, o, { type: "sine", f0: f * 2.7, d: 0.3, g: 0.015 });
    tone(c, o, { type: "sine", f0: 120, f1: 70, d: 0.08, g: 0.04 });
  },
  // the net: a basket's swish, a tennis net's soft thud
  spSwish: (c, o) => hiss(c, o, { rise: 0.03, d: 0.28, g: 0.04, type: "bandpass", f: rand(3200, 4200), f1: 1800, q: 0.6 }),
  spNetThud: (c, o) => (tone(c, o, { type: "sine", f0: 110, f1: 60, d: 0.12, g: 0.04 }), hiss(c, o, { d: 0.12, g: 0.015, type: "lowpass", f: 600 })),
  // the boards: a hollow thump
  spBoards: (c, o, p) => {
    const k = k01(p);
    tone(c, o, { type: "sine", f0: rand(85, 100), f1: 48, d: 0.18, g: 0.04 + k * 0.05 });
    hiss(c, o, { d: 0.1, g: 0.015 + k * 0.02, type: "lowpass", f: 900, f1: 300 });
  },
  // bodies colliding: pads, a tackle, a check
  spThud: (c, o, p) => {
    const k = k01(p);
    tone(c, o, { type: "sine", f0: rand(80, 95), f1: 42, d: 0.14 + k * 0.08, g: 0.05 + k * 0.07 });
    hiss(c, o, { d: 0.08, g: 0.02 + k * 0.03, type: "lowpass", f: 700, f1: 200 });
  },
  // pins: a scatter of wooden tocks over a crash
  spPins: (c, o, p) => {
    const n = Math.round(4 + k01(p) * 8);
    for (let i = 0; i < n; i++) tone(c, o, { f0: rand(650, 1150), f1: rand(400, 600), at: rand(0, 0.32), d: rand(0.03, 0.07), g: rand(0.015, 0.035) });
    hiss(c, o, { d: 0.25, g: 0.03, type: "bandpass", f: 1400, f1: 700, q: 0.6 });
  },
  // a heavy ball let go on a lane, rolling away
  spRoll: (c, o) => (tone(c, o, { type: "sine", f0: 70, f1: 55, rise: 0.08, hold: 0.9, d: 0.8, g: 0.035 }), hiss(c, o, { rise: 0.1, hold: 0.9, d: 0.8, g: 0.02, type: "lowpass", f: 260, q: 0.5 })),
  // the officials: a whistle (a short blast, or a long one at the end), a horn, a buzzer
  spWhistle: (c, o, p) => {
    const f = rand(2750, 3100);
    if (p?.long) return trill(c, o, { f, d: 0.75, g: 0.035 }), trill(c, o, { f, at: 0.95, d: 0.5, g: 0.03 });
    trill(c, o, { f, d: rand(0.22, 0.32), g: 0.03 });
  },
  spHorn: (c, o) => [175, 220, 262].forEach((f) => tone(c, o, { type: "sawtooth", f0: f * rand(0.99, 1.01), rise: 0.05, hold: 1.4, d: 0.5, g: 0.02, lp: 1400 })),
  spBuzzer: (c, o) => tone(c, o, { type: "square", f0: rand(170, 190), rise: 0.02, hold: 0.8, d: 0.15, g: 0.025, lp: 2200 }),
  // the players: a call for it, a quarterback's cadence, a grunt on a big hit
  spCall: (c, o, p) => shout(c, o, { vowel: p?.vowel ?? pick(["e", "a"]), f0: rand(170, 260), f1: rand(150, 300), d: rand(0.14, 0.22), g: 0.028 }),
  spHut: (c, o) => {
    const f = rand(150, 200);
    shout(c, o, { vowel: "ə", f0: f, f1: f * 0.9, d: 0.12, g: 0.032 });
    shout(c, o, { vowel: "ə", f0: f * 1.05, f1: f * 0.92, at: rand(0.32, 0.42), d: 0.13, g: 0.036 });
  },
  spGrunt: (c, o) => shout(c, o, { vowel: "a", f0: rand(140, 190), f1: 110, d: 0.16, g: 0.025, rise: 0.01 }),
  spOut: (c, o) => shout(c, o, { vowel: "o", f0: rand(180, 230), f1: 150, d: 0.3, g: 0.035, rise: 0.02 }),
  // the stadium PA's organ: a rising call to the crowd in a fresh key each time, or a held triumphant chord
  spOrgan: (c, o, p) => {
    const root = 220 * 2 ** (Math.floor(rand(0, 8)) / 12), steps = p?.chord ? [0, 4, 7, 12] : pick([[0, 4, 7, 12, 7, 12], [0, 7, 12, 16, 12, 16], [0, 4, 7, 9, 7, 12]]);
    steps.forEach((st, i) => {
      const f = root * 2 ** (st / 12), at = p?.chord ? i * 0.02 : i * 0.17, last = i === steps.length - 1;
      const d = p?.chord ? 1.4 : last ? 0.7 : 0.14;
      tone(c, o, { type: "square", f0: f, at, rise: 0.012, hold: d * 0.6, d: d * 0.4, g: 0.012, lp: 2400 });
      tone(c, o, { type: "sine", f0: f * 2, at, rise: 0.012, hold: d * 0.6, d: d * 0.4, g: 0.01 });
    });
  },
  // the crowd: a roar (a swell of voices and whoops over applause), a groan, a gasp, a boo, applause
  spRoar: (c, o, p) => {
    const k = k01(p), len = 1.2 + k * 1.6;
    for (let i = 0; i < 3; i++) hiss(c, o, { at: rand(0, 0.15), rise: rand(0.15, 0.3), hold: len * rand(0.5, 0.8), d: rand(0.8, 1.3), g: (0.03 + k * 0.04) / 2, f: rand(450, 900), f1: rand(500, 700), q: rand(0.5, 0.9) });
    for (let i = 0; i < 3 + Math.round(k * 5); i++) shout(c, o, { vowel: pick(["u", "o", "e"]), f0: rand(220, 420), f1: rand(380, 620), at: rand(0.05, len), d: rand(0.25, 0.5), g: rand(0.006, 0.012), rise: 0.06 });
    claps(c, o, len + 0.6, 0.6 + k * 0.4);
  },
  spGroan: (c, o) => {
    for (let i = 0; i < 6; i++) {
      const f = rand(130, 220);
      shout(c, o, { vowel: pick(["o", "u"]), f0: f, f1: f * rand(0.62, 0.75), at: rand(0, 0.2), d: rand(0.7, 1.1), g: rand(0.006, 0.01), rise: 0.12 });
    }
    hiss(c, o, { rise: 0.15, d: 0.9, g: 0.02, f: 500, f1: 350, q: 0.6 });
  },
  spGasp: (c, o) => {
    for (let i = 0; i < 6; i++) {
      const f = rand(200, 320);
      shout(c, o, { vowel: "u", f0: f, f1: f * rand(1.15, 1.4), at: rand(0, 0.12), d: rand(0.45, 0.7), g: rand(0.006, 0.01), rise: 0.08 });
    }
    hiss(c, o, { rise: 0.1, d: 0.6, g: 0.02, f: 800, f1: 1100, q: 0.7 });
  },
  spBoo: (c, o) => {
    for (let i = 0; i < 7; i++) tone(c, o, { type: "sawtooth", f0: rand(105, 165), at: rand(0, 0.25), rise: 0.12, hold: rand(0.5, 0.9), d: 0.4, g: rand(0.006, 0.01), bp: 330, q: 3, vib: rand(4, 6) });
    hiss(c, o, { rise: 0.15, hold: 0.6, d: 0.4, g: 0.012, f: 400, q: 0.8 });
  },
  spApplause: (c, o, p) => claps(c, o, 1 + k01(p), 0.4 + k01(p) * 0.4),
  // a section's chant: claps on a rhythm (clap, clap, clap-clap-clap), a few times round
  spChant: (c, o) => {
    const beat = rand(0.24, 0.3), pat = pick([[0, 2, 4, 5, 6], [0, 1, 2, 4, 6], [0, 2, 3, 4]]);
    for (let r = 0; r < 3; r++) for (const b of pat) clap(c, o, (r * 8 + b) * beat, 0.03);
  },
};
function clap(c, o, at, g) {
  hiss(c, o, { at: at + rand(-0.01, 0.01), d: rand(0.02, 0.04), g: g * rand(0.6, 1), type: "bandpass", f: rand(1100, 2200), q: rand(0.8, 1.6) });
}
function claps(c, o, len, dense) {
  for (let i = 0, n = Math.round(len * 22 * dense); i < n; i++) clap(c, o, rand(0, len) * (0.4 + 0.6 * Math.random()), 0.012);
}
for (const [name, make] of Object.entries(SOUNDS)) Chip.define(name, make);
/** Every sports sound's name (the click check renders them all). */
export const SPORT_SOUNDS = Object.keys(SOUNDS);

// --- what makes which sound -----------------------------------------------------------------------------------------
// a ball's touch, by sport (and how fast it leaves the foot for full loudness, m/s)
const TOUCH = { soccer: ["spKick", 28], hockey: ["spClack", 34], tennis: ["spPock", 40], volley: ["spSlap", 22], hoops: ["spBounce", 10], football: ["spKick", 26], slugger: ["spMitt", 35], bowling: ["spRoll", 9] };
// the half-length to each end (how near a goal the ball is: the crowd's rising tension)
const HALF = { soccer: 52, hockey: 26, hoops: 12.4, football: 45.7 };

export function createSportsSound({ sport, view, field, stadium: ST }) {
  const F = fieldOf(field);
  let prev = null, last = 0, excite = 0, tension = 0, lastEvt = 0, nextChant = 4 + Math.random() * 8, nextOrgan = 20;
  // the crowd: four beds round the bowl, so the stands are all round you
  const stands = [0, 1, 2, 3].map((k) => {
    const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
    return { at: { x: ST.at[0] + Math.sin(a) * ST.R * 0.82, y: 9, z: ST.at[1] + Math.cos(a) * ST.R * 0.82 }, bed: null, wob: Math.random() * 6 };
  });
  for (const s of stands) s.bed = bed("crowd", { at: s.at, ref: ST.R * 0.35, range: ST.R * 2.2 + 60 });
  const pa = { x: ST.at[0], y: 26, z: ST.at[1] };
  const play = (name, at, opts = {}) => Chip.play(name, { at, ref: 7, range: 220, tap: false, id: opts.id ?? name + Math.random(), ...opts });
  const crowd = (name, k = 0.7, opts = {}) => {
    // from two or three sections at once (a stadium's width), a beat apart
    const n = 2 + (k > 0.7 ? 1 : 0);
    for (let i = 0; i < n; i++) setTimeout(() => play(name, pick(stands).at, { k, ref: ST.R * 0.5, range: ST.R * 3 + 80, secs: 4.5, ...opts }), i * rand(40, 120));
    excite = Math.max(excite, k);
  };
  const ballAt = (s) => (s?.b ? { ...fieldToWorld(F, s.b[0], s.b[2]), y: Math.max(0.1, s.b[1]) } : pa);
  const athAt = (s, i) => (i >= 0 && s?.a?.[i * 5] !== undefined ? { ...fieldToWorld(F, s.a[i * 5], s.a[i * 5 + 1]), y: 1.6 } : ballAt(s));
  let snapNow = null, dribble = -1;

  /** Each snapshot: the ball's touches (a sharp change of velocity) and its bounces (falling, then rising, low). */
  function push(s) {
    const now = performance.now() / 1000;
    // a football play's end: the whistle, and the pile's thud
    if (sport === "football" && snapNow?.ph === "play" && s?.ph === "dead") play("spWhistle", ballAt(s)), play("spThud", ballAt(s), { k: 0.6 });
    snapNow = s;
    if (!s?.b) return;
    // a dribble: a bounce each time the server's phase passes the floor (a multiple of π), at the hand's pace
    if (sport === "hoops" && s.ph === "play" && s.o >= 0 && s.dp != null) {
      const n = Math.floor(s.dp / Math.PI);
      if (dribble >= 0 && n > dribble && n - dribble < 4) play("spBounce", { ...ballAt(s), y: 0.1 }, { k: 0.45, hi: 0.9 });
      dribble = n;
    } else dribble = -1;
    const b = s.b, dt = prev ? Math.max(0.03, now - last) : 0;
    if (prev && dt < 0.3) {
      const v = [(b[0] - prev.b[0]) / dt, (b[1] - prev.b[1]) / dt, (b[2] - prev.b[2]) / dt];
      if (prev.v) {
        const dv = Math.hypot(v[0] - prev.v[0], v[2] - prev.v[2]), sp = Math.hypot(v[0], v[2]);
        const [name, full] = TOUCH[sport] ?? TOUCH.soccer;
        const carried = sport === "football" || sport === "slugger"; // (baseball's are all told by its events)
        // a touch: the ball took off (or changed course hard) near the ground or a player, not just carried along
        if (!carried && now > quiet && dv > 3.5 && sp > 2.5 && now - lastEvt > 0.12 && sport !== "hoops" && sport !== "bowling") play(name, ballAt(s), { k: Math.min(1, sp / full) });
        // a bounce: coming down, now going up, near the ground (a dribble, a tennis bounce, a puck off the ice)
        if (prev.v[1] < -1.5 && v[1] > 0.4 && b[1] < 0.9) play("spBounce", ballAt(s), { k: Math.min(1, -prev.v[1] / 9), hi: sport === "tennis" ? 1.7 : sport === "hoops" ? 0.9 : 1.2 });
      }
      prev = { b, v };
    } else prev = { b, v: null };
    last = now;
    // the tension: the ball nearing either end
    const half = HALF[sport];
    if (half) tension = Math.max(0, Math.min(1, (Math.abs(b[2]) / half - 0.55) / 0.4));
    else tension = Math.min(1, Math.hypot(...(prev?.v ?? [0, 0, 0])) / 30) * 0.6;
  }
  /** The match's events: what the officials, the players, the PA and the crowd do about them. */
  function events(ev) {
    const s = snapNow;
    for (const e of ev) {
      const at = ballAt(s), by = e.by ?? e.to ?? -1;
      lastEvt = performance.now() / 1000;
      switch (e.e) {
        case "whistle":
          play("spWhistle", at);
          break;
        case "period":
        case "overtime":
        case "over":
          if (sport === "hockey") play("spHorn", pa, { ref: 30, secs: 3 });
          else if (sport === "hoops") play("spBuzzer", pa, { ref: 30, secs: 2 });
          else if (sport === "slugger") play("spOrgan", pa, { ref: 30, secs: 3 });
          else play("spWhistle", at, { long: true, secs: 2.5 });
          crowd(e.e === "over" ? "spRoar" : "spApplause", e.e === "over" ? 0.8 : 0.5);
          break;
        case "goal":
        case "td":
        case "homer":
          if (sport === "hockey") play("spHorn", pa, { ref: 30, secs: 3 });
          crowd("spRoar", 1);
          setTimeout(() => play("spOrgan", pa, { chord: true, ref: 30, secs: 2.5 }), 600);
          break;
        case "score":
          play("spSwish", at);
          crowd(e.value === 3 ? "spRoar" : "spApplause", e.value === 3 ? 0.8 : 0.45);
          break;
        case "strike":
          if (sport === "bowling") play("spPins", at, { k: 1 }), crowd("spRoar", 0.85);
          else play("spMitt", at, { k: 0.8 });
          break;
        case "spare":
          play("spPins", at, { k: 0.8 }), crowd("spApplause", 0.6);
          break;
        case "pin":
          play("spPins", at, { k: 0.5 });
          break;
        case "bowl":
          play("spThud", athAt(s, by), { k: 0.4 }), play("spRoll", at);
          break;
        case "gutter":
          crowd("spGroan", 0.5);
          break;
        case "point":
        case "first":
          crowd("spApplause", 0.5);
          break;
        case "game":
          crowd("spRoar", 0.6);
          break;
        case "set":
          play("spSlap", at, { k: 0.35 });
          break;
        case "save":
          play(sport === "hockey" ? "spThud" : "spSlap", at, { k: 0.7 }), crowd("spGasp", 0.6);
          break;
        case "block":
          play("spSlap", at, { k: 0.9 }), crowd("spGasp", 0.6);
          break;
        case "post":
          play("spPost", at), crowd("spGasp", 0.7);
          break;
        case "rim":
          play("spRim", at, { k: 0.7 });
          break;
        case "net":
          play(sport === "hoops" ? "spSwish" : "spNetThud", at);
          break;
        case "boards":
          play("spBoards", at, { k: 0.6 });
          break;
        case "shot":
          if (sport !== "hoops") play(TOUCH[sport]?.[0] ?? "spKick", at, { k: Math.min(1, 0.5 + (e.power ?? 0.5) * 0.5) });
          break;
        case "pass":
          if (e.to >= 0 && Math.random() < 0.5) play("spCall", athAt(s, e.to), { secs: 0.8 });
          break;
        case "serve":
        case "hit":
          if (sport === "slugger") break; // (a ball in the gap: the bounce is heard as it lands)
          play(sport === "volley" ? "spSlap" : "spPock", at, { k: e.kind === "spike" || e.kind === "smash" ? 1 : 0.7 });
          if (sport === "tennis" && Math.random() < 0.35) play("spGrunt", athAt(s, by));
          break;
        case "fault":
          play("spOut", { ...at, y: 1.6 }), crowd("spGroan", 0.3);
          break;
        case "contact":
          play("spCrack", at, { k: e.q ?? 0.6, bunt: e.bunt }), e.q > 0.75 && crowd("spGasp", 0.6);
          break;
        case "swingMiss":
        case "ball":
        case "mitt":
          play("spMitt", at, { k: e.e === "mitt" ? 0.55 : 0.8 });
          break;
        case "bobble":
        case "hbp":
          play("spThud", at, { k: 0.35 }), crowd("spGasp", 0.4);
          break;
        case "pitch":
          if (Math.random() < 0.3) play("spGrunt", at);
          break;
        case "catch":
          play(sport === "football" ? "spSlap" : "spMitt", at, { k: 0.6 });
          break;
        case "out":
        case "thrownOut":
          crowd("spApplause", 0.4);
          break;
        case "walk":
          crowd("spApplause", 0.3);
          break;
        case "snap":
          play("spHut", at, { secs: 1.2 });
          setTimeout(() => play("spThud", ballAt(snapNow), { k: 0.8 }), 450);
          break;
        case "kick":
        case "punt":
          play("spKick", at, { k: 1 });
          break;
        case "fg":
          play("spKick", at, { k: 1 }), setTimeout(() => crowd(e.good ? "spRoar" : "spGroan", e.good ? 0.8 : 0.6), 1200);
          break;
        case "xp":
          play("spKick", at, { k: 0.9 });
          break;
        case "sack":
          play("spThud", at, { k: 1 }), crowd("spRoar", 0.6);
          break;
        case "int":
        case "fumble":
        case "steal":
        case "turnover":
          crowd("spGasp", 0.8);
          break;
        case "incomplete":
          crowd("spGroan", 0.4);
          break;
        case "safety":
          play("spThud", at, { k: 1 }), crowd("spRoar", 0.7);
          break;
        case "downs":
          crowd("spGroan", 0.6);
          break;
        case "juke":
        case "crossover":
          crowd("spGasp", 0.35);
          break;
        case "airball":
          crowd("spGroan", 0.5);
          break;
        case "board":
          play("spBoards", at, { k: 0.8 }), play("spRim", at, { k: 0.4 });
          break;
        case "foul":
        case "offside":
        case "icing":
          if (sport === "slugger") break; // (no whistle in baseball: the umpire's word)
          if (sport === "bowling") play("spBuzzer", athAt(s, e.by), { k: 0.8 }), crowd("spGroan", 0.4); // (the foul line's eye)
          else play("spWhistle", at), crowd("spBoo", 0.6);
          break;
        case "check":
        case "tackle":
          play("spThud", at, { k: 0.8 });
          break;
      }
    }
  }
  /** Each frame: the crowd's beds (a murmur that swells as an attack builds), its own claps and chants, the PA. */
  function update(dt) {
    const live = Boolean(snapNow);
    excite = Math.max(0, excite - dt * 0.18);
    const level = Math.min(1, 0.22 + tension * 0.5 + excite * 0.7);
    for (const s of stands) (s.wob += dt * 0.3), s.bed.update(Math.max(0, level + Math.sin(s.wob) * 0.06));
    if (!live) return;
    nextChant -= dt * (0.4 + tension);
    if (nextChant <= 0) (nextChant = rand(10, 22)), play("spChant", pick(stands).at, { ref: ST.R * 0.4, range: ST.R * 3, secs: 7 });
    nextOrgan -= dt;
    if (nextOrgan <= 0 && tension > 0.6) (nextOrgan = rand(25, 45)), play("spOrgan", pa, { ref: 30, secs: 3 });
  }
  /** The ball off your own hands (VR): heard now, where they are; the same one in the snapshots a moment later isn't heard twice. */
  let quiet = 0;
  function mine(name, at, k) {
    quiet = performance.now() / 1000 + 0.7;
    if (name) play(name, { x: at.x, y: at.y, z: at.z }, { k });
  }
  function stop() {
    for (const s of stands) s.bed.stop();
    snapNow = prev = null;
  }
  return { push, events, mine, update, stop, reset: () => ((snapNow = prev = null), (tension = 0)) };
}
